package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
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
 * Google Gemini Interactions API로 AI 문의 답변을 만듭니다.
 * API 키는 서버 환경변수에서만 읽으며 응답이나 로그에 남기지 않습니다.
 */
@Component
public class GeminiAiProvider implements AiProvider {

    private static final Logger log = LoggerFactory.getLogger(GeminiAiProvider.class);

    static final String DEFAULT_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
    static final String DEFAULT_MODEL = "gemini-3.5-flash-lite";
    static final String API_REVISION = "2026-05-20";

    @FunctionalInterface
    interface Transport {
        UpstreamResponse send(URI uri, Map<String, String> headers, String body, Duration timeout)
                throws IOException, InterruptedException;
    }

    record UpstreamResponse(int status, String body) {
    }

    private final ObjectMapper mapper;
    private final Transport transport;
    private final String endpoint;
    private final String apiKey;
    private final String model;
    private final Duration timeout;

    @Autowired
    public GeminiAiProvider(ObjectMapper mapper,
            @Value("${sap.ai.api-key:}") String apiKey,
            @Value("${sap.ai.model:gemini-3.5-flash-lite}") String model,
            @Value("${sap.ai.timeout-seconds:25}") long timeoutSeconds) {
        this(mapper, httpTransport(), DEFAULT_ENDPOINT, apiKey, model, configuredTimeout(timeoutSeconds));
    }

    GeminiAiProvider(ObjectMapper mapper, Transport transport, String endpoint, String apiKey,
            String model, Duration timeout) {
        this.mapper = mapper;
        this.transport = transport;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.timeout = timeout;
    }

    @Override
    public String id() {
        return "gemini";
    }

    @Override
    public String displayName() {
        return "Gemini";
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
            log.warn("Gemini answer requested but GEMINI_API_KEY is not configured.");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        Duration requestTimeout = AiProvider.effectiveTimeout(timeout, remainingBudget);
        if (requestTimeout == null || requestTimeout.isZero() || requestTimeout.isNegative()) {
            log.warn("Gemini request skipped because the request time budget is exhausted.");
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        }

        UpstreamResponse response;
        try {
            response = transport.send(URI.create(endpoint), headers(), requestBody(input), requestTimeout);
        } catch (HttpTimeoutException error) {
            log.warn("Gemini request timed out: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 요청이 중단되었습니다. 잠시 후 다시 시도해주세요.");
        } catch (IOException | IllegalArgumentException error) {
            log.warn("Gemini request failed: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
        }

        if (response.status() != 200) {
            log.warn("Gemini request failed with HTTP {} ({})",
                    response.status(), AiErrors.errorCode(response.body(), mapper));
            throw AiErrors.upstream(response.status(), response.body(), mapper);
        }
        ModelOutput output = extractModelOutput(response.body());
        if (output.answer().isEmpty()) {
            log.warn("Gemini response did not contain an answer.");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 답변을 만들지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
        }
        return new Answer(output.answer(), output.memorySummary());
    }

    private record ModelOutput(String answer, String memorySummary) {
    }

    private ModelOutput extractModelOutput(String responseBody) {
        String outputText = extractOutputText(mapper, responseBody);
        if (outputText.isBlank()) {
            return new ModelOutput("", "");
        }
        try {
            JsonNode root = mapper.readTree(outputText);
            String answer = root.path("answer").asText("").trim();
            if (!answer.isBlank()) {
                return new ModelOutput(answer, root.path("memory_summary").asText("").trim());
            }
        } catch (IOException ignored) {
            // Keep compatibility with plain-text responses and older test fixtures.
        }
        return new ModelOutput(outputText, "");
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("x-goog-api-key", apiKey);
        headers.put("Api-Revision", API_REVISION);
        return headers;
    }

    private String requestBody(String question) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("input", question);
        body.put("system_instruction", SYSTEM_INSTRUCTION);
        body.put("store", false);
        body.putObject("generation_config").put("max_output_tokens", MAX_OUTPUT_TOKENS);
        ObjectNode format = body.putObject("response_format");
        format.put("type", "text");
        format.put("mime_type", "application/json");
        ObjectNode schema = format.putObject("schema");
        schema.put("type", "object");
        ObjectNode properties = schema.putObject("properties");
        properties.putObject("answer").put("type", "string");
        properties.putObject("memory_summary").put("type", "string");
        schema.putArray("required").add("answer").add("memory_summary");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI request.", error);
        }
    }

    static String extractOutputText(ObjectMapper mapper, String responseBody) {
        if (responseBody == null || responseBody.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(responseBody);
            String status = root.path("status").asText("");
            if ("failed".equals(status) || "cancelled".equals(status)) {
                return "";
            }
            String outputText = root.path("output_text").asText("");
            if (!outputText.isBlank()) {
                return outputText.trim();
            }
            StringBuilder answer = new StringBuilder();
            JsonNode steps = root.path("steps");
            if (steps.isArray()) {
                for (JsonNode step : steps) {
                    if (!"model_output".equals(step.path("type").asText(""))) {
                        continue;
                    }
                    JsonNode content = step.path("content");
                    if (!content.isArray()) {
                        continue;
                    }
                    for (JsonNode block : content) {
                        String type = block.path("type").asText("");
                        if (!type.isEmpty() && !"text".equals(type)) {
                            continue;
                        }
                        String text = block.path("text").asText("");
                        if (text.isBlank()) {
                            continue;
                        }
                        if (answer.length() > 0) {
                            answer.append('\n');
                        }
                        answer.append(text.trim());
                    }
                }
            }
            return answer.toString().trim();
        } catch (IOException error) {
            log.warn("Could not parse Gemini response: {}", error.getClass().getSimpleName());
            return "";
        }
    }

    static Duration configuredTimeout(long timeoutSeconds) {
        long seconds = timeoutSeconds <= 0 ? 25 : Math.min(timeoutSeconds, 60);
        return Duration.ofSeconds(seconds);
    }

    static Transport httpTransport() {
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
