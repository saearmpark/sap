package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * OpenAI Chat Completions 호환 API로 답변을 만듭니다.
 * DeepSeek과 OpenAI(GPT)가 같은 요청·응답 형식을 사용하므로 엔드포인트와 모델만 바꿔 재사용합니다.
 */
public class OpenAiCompatibleAiProvider implements AiProvider {

    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleAiProvider.class);

    @FunctionalInterface
    interface Transport {
        UpstreamResponse send(URI uri, Map<String, String> headers, String body, Duration timeout)
                throws IOException, InterruptedException;
    }

    record UpstreamResponse(int status, String body) {
    }

    private final ObjectMapper mapper;
    private final String id;
    private final String displayName;
    private final String endpoint;
    private final String apiKey;
    private final String model;
    private final Duration timeout;
    private final Transport transport;

    public OpenAiCompatibleAiProvider(ObjectMapper mapper, String id, String displayName, String endpoint,
            String apiKey, String model, Duration timeout) {
        this(mapper, id, displayName, endpoint, apiKey, model, timeout, httpTransport());
    }

    OpenAiCompatibleAiProvider(ObjectMapper mapper, String id, String displayName, String endpoint,
            String apiKey, String model, Duration timeout, Transport transport) {
        this.mapper = mapper;
        this.id = id;
        this.displayName = displayName;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? "" : model.trim();
        this.timeout = timeout;
        this.transport = transport;
    }

    @Override
    public String id() {
        return id;
    }

    @Override
    public String displayName() {
        return displayName;
    }

    @Override
    public boolean isConfigured() {
        return !apiKey.isEmpty();
    }

    @Override
    public Answer answer(String input) {
        return answer(input, timeout);
    }

    @Override
    public Answer answer(String input, Duration remainingBudget) {
        if (apiKey.isEmpty()) {
            log.warn("{} answer requested but its API key is not configured.", displayName);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        if (model.isEmpty()) {
            log.warn("{} answer requested but its model is not configured.", displayName);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 모델 설정에 문제가 있습니다. 관리자에게 문의해주세요.");
        }
        Duration requestTimeout = AiProvider.effectiveTimeout(timeout, remainingBudget);
        if (requestTimeout == null || requestTimeout.isZero() || requestTimeout.isNegative()) {
            log.warn("{} request skipped because the request time budget is exhausted.", displayName);
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        }

        UpstreamResponse response;
        try {
            response = transport.send(URI.create(endpoint), headers(), requestBody(input), requestTimeout);
        } catch (HttpTimeoutException error) {
            log.warn("{} request timed out: {}", displayName, error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 요청이 중단되었습니다. 잠시 후 다시 시도해주세요.");
        } catch (IOException | IllegalArgumentException error) {
            log.warn("{} request failed: {}", displayName, error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
        }

        if (response.status() != 200) {
            log.warn("{} request failed with HTTP {} ({})",
                    displayName, response.status(), AiErrors.errorCode(response.body(), mapper));
            throw AiErrors.upstream(response.status(), response.body(), mapper);
        }
        String content = extractContent(response.body());
        if (content.isBlank()) {
            log.warn("{} response did not contain an answer.", displayName);
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 답변을 만들지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
        }
        ModelOutput output = parseOutput(content);
        if (output.answer().isBlank()) {
            log.warn("{} response did not contain an answer.", displayName);
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 답변을 만들지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
        }
        return new Answer(output.answer(), output.memorySummary());
    }

    private record ModelOutput(String answer, String memorySummary) {
    }

    private String extractContent(String responseBody) {
        if (responseBody == null || responseBody.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(responseBody);
            JsonNode choices = root.path("choices");
            if (!choices.isArray() || choices.isEmpty()) {
                return "";
            }
            JsonNode content = choices.get(0).path("message").path("content");
            if (content.isTextual()) {
                return content.asText("").trim();
            }
            if (content.isArray()) {
                StringBuilder text = new StringBuilder();
                for (JsonNode part : content) {
                    String value = part.isTextual() ? part.asText("") : part.path("text").asText("");
                    if (value.isBlank()) {
                        continue;
                    }
                    if (text.length() > 0) {
                        text.append('\n');
                    }
                    text.append(value.trim());
                }
                return text.toString().trim();
            }
            return "";
        } catch (IOException error) {
            log.warn("Could not parse {} response: {}", displayName, error.getClass().getSimpleName());
            return "";
        }
    }

    private ModelOutput parseOutput(String content) {
        String trimmed = content.trim();
        ModelOutput direct = parseJsonOutput(trimmed);
        if (direct != null) {
            return direct;
        }
        String unfenced = stripCodeFence(trimmed);
        if (!unfenced.equals(trimmed)) {
            ModelOutput fenced = parseJsonOutput(unfenced);
            if (fenced != null) {
                return fenced;
            }
        }
        return new ModelOutput(trimmed, "");
    }

    private ModelOutput parseJsonOutput(String text) {
        try {
            JsonNode root = mapper.readTree(text);
            if (root != null && root.isObject() && root.path("answer").isTextual()) {
                String answer = root.path("answer").asText("").trim();
                if (!answer.isBlank()) {
                    return new ModelOutput(answer, root.path("memory_summary").asText("").trim());
                }
            }
        } catch (IOException ignored) {
            // Plain-text or malformed JSON answers fall back to the whole content.
        }
        return null;
    }

    private static String stripCodeFence(String text) {
        String value = text.trim();
        if (!value.startsWith("```")) {
            return value;
        }
        int firstLineEnd = value.indexOf('\n');
        if (firstLineEnd < 0) {
            return value;
        }
        String body = value.substring(firstLineEnd + 1).trim();
        if (body.endsWith("```")) {
            body = body.substring(0, body.length() - 3).trim();
        }
        return body;
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("Authorization", "Bearer " + apiKey);
        return headers;
    }

    private String requestBody(String input) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        ArrayNode messages = body.putArray("messages");
        messages.addObject().put("role", "system").put("content", SYSTEM_INSTRUCTION);
        messages.addObject().put("role", "user").put("content", input);
        body.putObject("response_format").put("type", "json_object");
        body.put("stream", false);
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI request.", error);
        }
    }

    private static Transport httpTransport() {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
        return (uri, headers, body, timeout) -> {
            HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
                    .timeout(timeout)
                    .POST(HttpRequest.BodyPublishers.ofString(body));
            headers.forEach(builder::header);
            HttpResponse<String> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            return new UpstreamResponse(response.statusCode(), response.body());
        };
    }
}
