package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * AI 문의와 같은 Google Gemini 텍스트 모델로 가벼운 SVG 벡터 일러스트를 그립니다.
 * 이미지 생성 전용 모델을 호출하지 않아 유료 이미지 사용량을 쓰지 않으며, 결과물도 수 KB로 작습니다.
 * API 키는 서버 환경변수에서만 읽으며 응답이나 로그에 남기지 않습니다.
 */
@Service
public class AiDrawingService {

    private static final Logger log = LoggerFactory.getLogger(AiDrawingService.class);

    static final int MAX_PROMPT_LENGTH = 500;
    static final int MAX_REQUESTS_PER_WINDOW = 5;
    static final long RATE_LIMIT_WINDOW_MILLIS = 60_000L;
    static final String DEFAULT_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
    static final String DEFAULT_MODEL = "gemini-3.5-flash-lite";
    static final String API_REVISION = "2026-05-20";
    static final int MAX_OUTPUT_TOKENS = 8192;
    private static final int MAX_TRANSIENT_RETRIES = 1;
    private static final long TRANSIENT_RETRY_DELAY_MILLIS = 300L;

    static final String SYSTEM_INSTRUCTION =
            "당신은 누구나 한눈에 내용을 알아볼 수 있는 교육용 벡터 일러스트를 그립니다. "
                    + "사용자의 설명에서 핵심 대상과 행동을 정확히 골라 정사각형 그림 한 장을 SVG로 만드세요. "
                    + "응답은 svg 필드 하나만 가진 JSON 객체로 작성하고, svg 값에는 마크다운 코드 펜스 없이 "
                    + "완전한 <svg>...</svg> 문자열을 넣으세요. "
                    + "SVG 규칙: 루트는 <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 800 800\" "
                    + "width=\"800\" height=\"800\">로 시작합니다. "
                    + "그림은 추상적으로 꾸미지 말고 설명을 문자 그대로 그리세요. 중심 대상 1개를 크게, 구별하기 쉬운 형태와 동작으로 그리고 "
                    + "보조 대상은 꼭 필요할 때만 2개 이내로 더하세요. 배경은 단순하게 두되, 대상과 동작을 알아보게 하는 세부 표현은 충분히 그리세요. "
                    + "설명이 과정·비교·개념이면 왼쪽에서 오른쪽으로 읽히는 2~4단계 그림으로 그리고 각 단계 사이에 화살표와 짧은 한국어 낱말을 넣으세요. "
                    + "그 외에는 대상과 행동이 바로 보이는 한 장면으로 그리세요. 설명에 없는 상징이나 초현실 요소를 임의로 추가하지 마세요. "
                    + "그림의 아래쪽 y=690~800 영역은 설명 띠로 비우고, 그림 내용을 쉽게 풀어 쓴 12~24자 한국어 문장 하나를 "
                    + "가운데에 큰 글씨와 높은 명암 대비로 표시하세요. 설명 띠에는 다른 장식이나 글자를 추가하지 마세요. "
                    + "색은 서로 잘 구분되게 사용하고, 그림 요소는 총 80개 이내로 제한하세요. "
                    + "사용할 수 있는 요소는 svg, g, defs, title, desc, rect, circle, ellipse, line, polyline, "
                    + "polygon, path, linearGradient, radialGradient, stop, clipPath, mask, pattern, text, tspan 뿐입니다. "
                    + "script, foreignObject, image, a, use, animate, style 요소와 on* 이벤트 속성, href, style 속성, "
                    + "외부 URL, data: 주소는 절대 쓰지 마세요. "
                    + "그라데이션 등 내부 참조는 fill=\"url(#아이디)\" 형식으로만 사용하세요. "
                    + "그림 안의 글자는 위에서 요청한 짧은 한국어 설명과 꼭 필요한 단계 이름만 정확히 쓰세요. "
                    + "설명 문장이나 코드 설명은 넣지 말고 오직 JSON만 반환하세요.";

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
    private final AiRateLimiter rateLimiter;

    @Autowired
    public AiDrawingService(ObjectMapper mapper,
            @Value("${sap.ai.api-key:}") String apiKey,
            @Value("${sap.ai.model:gemini-3.5-flash-lite}") String model,
            @Value("${sap.ai.drawing-timeout-seconds:150}") long timeoutSeconds) {
        this(mapper, httpTransport(), DEFAULT_ENDPOINT, apiKey, model, configuredTimeout(timeoutSeconds),
                new AiRateLimiter(MAX_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MILLIS, System::currentTimeMillis));
    }

    AiDrawingService(ObjectMapper mapper, Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter) {
        this.mapper = mapper;
        this.transport = transport;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.timeout = timeout;
        this.rateLimiter = rateLimiter;
    }

    /**
     * 설명에 맞는 가벼운 SVG 일러스트를 만들어 UTF-8 바이트로 돌려줍니다.
     */
    public byte[] draw(long userId, String rawPrompt) {
        String prompt = rawPrompt == null ? "" : rawPrompt.trim();
        if (prompt.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "어떤 그림을 그릴지 설명을 입력해주세요.");
        }
        if (prompt.length() > MAX_PROMPT_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "그림 설명은 500자 이하로 입력해주세요.");
        }
        if (apiKey.isEmpty()) {
            log.warn("AI drawing requested but GEMINI_API_KEY is not configured.");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        if (!rateLimiter.tryAcquire(userId)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "그림은 1분에 5번까지 그릴 수 있습니다. 잠시 후 다시 시도해주세요.");
        }

        UpstreamResponse response;
        try {
            URI uri = URI.create(endpoint);
            Map<String, String> requestHeaders = headers();
            String body = requestBody(prompt);
            response = null;
            for (int attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
                response = transport.send(uri, requestHeaders, body, timeout);
                if (!isTransientServerError(response.status()) || attempt == MAX_TRANSIENT_RETRIES) {
                    break;
                }
                log.warn("Gemini drawing returned HTTP {}; retrying once after a short delay.", response.status());
                Thread.sleep(TRANSIENT_RETRY_DELAY_MILLIS);
            }
        } catch (HttpTimeoutException error) {
            log.warn("Gemini drawing request timed out: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 그림이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 요청이 중단되었습니다. 잠시 후 다시 시도해주세요.");
        } catch (IOException | IllegalArgumentException error) {
            log.warn("Gemini drawing request failed: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI 그림 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
        }

        if (response.status() != 200) {
            throw upstreamError(response);
        }
        String svg = extractSvg(response.body());
        if (svg == null) {
            log.warn("Gemini drawing response did not contain a usable SVG.");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 그림을 만들지 못했습니다. 설명을 바꿔 다시 시도해주세요.");
        }
        return svg.getBytes(StandardCharsets.UTF_8);
    }

    private boolean isTransientServerError(int status) {
        return status == 500 || status == 502 || status == 503 || status == 504;
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("x-goog-api-key", apiKey);
        headers.put("Api-Revision", API_REVISION);
        return headers;
    }

    private String requestBody(String prompt) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("input", prompt);
        body.put("system_instruction", SYSTEM_INSTRUCTION);
        body.put("store", false);
        body.putObject("generation_config").put("max_output_tokens", MAX_OUTPUT_TOKENS);
        ObjectNode format = body.putObject("response_format");
        format.put("type", "text");
        format.put("mime_type", "application/json");
        ObjectNode schema = format.putObject("schema");
        schema.put("type", "object");
        schema.putObject("properties").putObject("svg").put("type", "string");
        schema.putArray("required").add("svg");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI drawing request.", error);
        }
    }

    String extractSvg(String responseBody) {
        String outputText = extractOutputText(responseBody);
        if (outputText.isBlank()) {
            return null;
        }
        String candidate = null;
        String jsonText = stripCodeFence(outputText);
        try {
            JsonNode root = mapper.readTree(jsonText);
            String value = root.path("svg").asText("");
            if (!value.isBlank()) {
                candidate = value;
            }
        } catch (IOException ignored) {
            // Responses that are not JSON are handled by the <svg> block fallback below.
        }
        if (candidate == null) {
            candidate = extractSvgBlock(outputText);
        }
        return SvgIllustrationSanitizer.sanitize(candidate);
    }

    private String extractOutputText(String responseBody) {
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
            StringBuilder output = new StringBuilder();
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
                        if (output.length() > 0) {
                            output.append('\n');
                        }
                        output.append(text.trim());
                    }
                }
            }
            return output.toString().trim();
        } catch (IOException error) {
            log.warn("Could not parse Gemini drawing response: {}", error.getClass().getSimpleName());
            return "";
        }
    }

    private static String stripCodeFence(String text) {
        String trimmed = text.trim();
        if (!trimmed.startsWith("```")) {
            return trimmed;
        }
        int firstLineEnd = trimmed.indexOf('\n');
        if (firstLineEnd < 0) {
            return trimmed;
        }
        String body = trimmed.substring(firstLineEnd + 1).trim();
        if (body.endsWith("```")) {
            body = body.substring(0, body.length() - 3).trim();
        }
        return body;
    }

    private static String extractSvgBlock(String text) {
        String lower = text.toLowerCase();
        int start = lower.indexOf("<svg");
        int end = lower.lastIndexOf("</svg>");
        if (start < 0 || end < start) {
            return null;
        }
        return text.substring(start, end + "</svg>".length());
    }

    private ResponseStatusException upstreamError(UpstreamResponse response) {
        int status = response.status();
        log.warn("Gemini drawing request failed with HTTP {} ({})", status, errorCode(response.body()));
        return switch (status) {
            case 400 -> new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 그림 요청을 처리하지 못했습니다. 설명을 바꿔 다시 시도해주세요.");
            case 401, 403 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 서비스 인증에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 404 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 모델 설정에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "AI 그림 사용량이 잠시 초과되었습니다. 잠시 후 다시 시도해주세요.");
            default -> status >= 500
                    ? new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 그림 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해주세요.")
                    : new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 그림 요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.");
        };
    }

    private String errorCode(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(body);
            String code = root.path("error").path("status").asText("");
            if (code.isBlank()) {
                code = root.path("error").path("code").asText("");
            }
            code = code.replaceAll("[^A-Za-z0-9_]", "");
            return code.length() > 40 ? code.substring(0, 40) : code;
        } catch (IOException error) {
            return "";
        }
    }

    private static Duration configuredTimeout(long timeoutSeconds) {
        long seconds = timeoutSeconds <= 0 ? 150 : Math.min(timeoutSeconds, 180);
        return Duration.ofSeconds(seconds);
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
