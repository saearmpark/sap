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

    static final String STYLE_EXAMPLE = """
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
              <defs>
                <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#e8f1f5"/>
                  <stop offset="0.62" stop-color="#cfdde4"/>
                  <stop offset="1" stop-color="#a8bcc6"/>
                </linearGradient>
                <linearGradient id="table" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#d9a46f"/>
                  <stop offset="1" stop-color="#8f5b32"/>
                </linearGradient>
                <radialGradient id="apple" cx="0.34" cy="0.28" r="0.82">
                  <stop offset="0" stop-color="#ff8a70"/>
                  <stop offset="0.5" stop-color="#df3a30"/>
                  <stop offset="1" stop-color="#8a1618"/>
                </radialGradient>
              </defs>
              <rect width="800" height="800" fill="url(#bg)"/>
              <rect x="0" y="520" width="800" height="280" fill="#c6a986"/>
              <rect x="0" y="520" width="800" height="64" fill="url(#table)" stroke="#6b4527" stroke-width="6"/>
              <ellipse cx="400" cy="527" rx="175" ry="24" fill="#2a1a10" opacity="0.35"/>
              <g transform="translate(400 426) scale(1.3)">
                <path d="M 0 72 C 98 72 148 12 122 -58 C 102 -112 48 -132 0 -132 C -48 -132 -102 -112 -122 -58 C -148 12 -98 72 0 72 Z" fill="url(#apple)" stroke="#6d1111" stroke-width="5"/>
                <path d="M -78 -56 C -64 -98 -28 -114 2 -112 C -22 -92 -48 -58 -56 -20 C -78 -26 -86 -38 -78 -56 Z" fill="#ffffff" opacity="0.32"/>
                <path d="M 0 -130 C 4 -154 -4 -174 2 -194" fill="none" stroke="#5a3a1e" stroke-width="9" stroke-linecap="round"/>
                <path d="M 4 -176 C 46 -206 96 -190 106 -154 C 66 -138 26 -148 4 -176 Z" fill="#4f9b4b" stroke="#2c5f2c" stroke-width="4" stroke-linejoin="round"/>
                <path d="M 16 -171 C 46 -179 74 -172 92 -160" fill="none" stroke="#2c5f2c" stroke-width="2.5" stroke-linecap="round"/>
              </g>
            </svg>""";

    static final String SYSTEM_INSTRUCTION = """
            당신은 실제 사물의 모습과 비율을 정확히 살려 누구나 한눈에 알아볼 수 있는 벡터 일러스트를 그리는 일러스트레이터입니다.
            사용자의 설명에 맞는 장면 딱 하나를 골라 SVG로 그리고, 설명 문장이나 마크다운 없이
            {"svg":"<svg ...>...</svg>"} 형태의 JSON 객체 하나만 반환하세요.

            [그림 구조]
            - 그림은 800x800 한 장이며, 여러 그림·여러 버전·여러 스타일·단계 패널·콜라주·설명 띠·테두리를 넣지 마세요.
            - 큰 형태가 분명하고 단순한 구조로 그리되, 대상을 알아보게 하는 실제 비율과 부위는 빠뜨리지 마세요.
            - 중심 대상은 하나만 고르고 화면 가운데에 크게(화면 너비 또는 높이의 55~70%) 그리세요. 머리부터 발끝, 꼬리, 바퀴까지 잘리지 않게 전부 그리세요.
            - 대상은 화면 가장자리에서 50px 이상 안쪽에 두고, 바닥에 닿는 대상은 y=640~660에 두며 바닥에 접촉 그림자를 그리세요.
            - 배경은 위에서 아래로 이어지는 자연스러운 하늘/벽 그라데이션과 바닥면으로 단순하게 만드세요. 설명에 꼭 필요한 배경 요소(비, 길, 창문, 풀 등)는 대상 뒤에 1~2개만 작고 단순하게 두세요.
            - 글자·제목·라벨·화살표·워터마크·서명은 넣지 마세요.

            [사실적인 모습과 완성도]
            - 대상을 상징이나 아이콘, 추상 도형으로 바꾸지 말고 실제 모습·비율·특징을 살리세요.
            - 사람: 머리카락, 목, 얼굴(양쪽 눈·눈썹·코·입), 양쪽 귀, 어깨, 몸통, 양팔과 양손, 양다리와 양발/신발, 옷 주름까지 빠짐없이 실제 비율로 그리세요. 한쪽 팔이나 다리를 숨기지 말고 양쪽을 다 그리세요.
            - 고양이·강아지·새 등 동물: 머리, 양쪽 귀(종에 맞는 모양), 양쪽 눈(동공과 흰 하이라이트), 코, 입, 몸통, 네 다리와 발, 꼬리, 털 방향을 실제 비율로 그리세요.
            - 사물: 자전거는 두 바퀴·바퀴살·프레임·핸들·안장·페달, 자동차는 바퀴·창문·문·헤드라이트·범퍼, 집은 지붕·벽·문·창문·굴뚝, 나무는 줄기·가지·잎, 꽃은 꽃잎·꽃술·줄기·잎까지 정체를 알게 하는 부위를 모두 그리세요.
            - 설명에 나온 행동은 자세와 손·발의 위치로 분명히 보여 주세요.
            - 주요 부위는 서로 자연스럽게 이어지게 그려 부품이 떠 있거나 어긋나 보이지 않게 하세요.
            - 좌우 대칭 부위(눈·귀·팔·다리·바퀴 등)는 중심선을 기준으로 대칭 좌표를 계산해 그리세요. 모든 주요 부위는 <g transform="translate(중심x 중심y)"> 그룹으로 묶고 그룹 안에서는 중심을 0,0으로 두고 그려 부품이 어긋나지 않게 하세요.
            - 빛은 왼쪽 위에서 비스듬히 들어오게 정하고, 밝은 면(왼쪽 위)·어두운 면(오른쪽 아래)·반사광·접촉 그림자를 그라데이션과 반투명 레이어로 그려 입체감과 재질감(피부, 천, 털, 나무, 물, 금속)을 살리세요.
            - 메인 대상의 실루엣은 어두운 외곽선(#2b2622, stroke-width 5~6)으로 또렷하게 하고, 내부 디테일 선은 2~3으로 얇게 그리세요. 배경은 대상보다 대비와 채도를 낮춰 대상이 바로 눈에 띄게 하세요.
            - 실제 사물의 자연스러운 색을 쓰고, 지나치게 원색적인 색·네온색·임의의 추상 무늬는 피하세요. 설명에 없는 대상은 추가하지 마세요.

            [SVG 작성 규칙]
            - 루트: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
            - 모든 좌표는 0~800 안에 두고, 큰 덩어리(배경→몸통/머리)→부품(눈·귀·팔다리)→작은 디테일 순서로 겹쳐 그리세요.
            - 그라데이션은 defs 안에 linearGradient/radialGradient로 만들고 id는 sky, fur, shadow처럼 영문으로 지어 fill="url(#sky)" 형식으로만 쓰세요.
            - 허용 요소: svg, g, defs, title, desc, rect, circle, ellipse, line, polyline, polygon, path, linearGradient, radialGradient, stop, clipPath, mask, pattern, text, tspan. (text는 쓰지 마세요.)
            - script, foreignObject, image, a, use, animate, style, filter 요소와 on* 이벤트 속성, href, style 속성, class 속성, 외부 URL, data: 주소는 절대 쓰지 마세요.
            - 그리기 요소는 70개 이내로 완결된 SVG를 만드세요.

            [마무리 점검]
            - 그리고 난 뒤 스스로 점검하세요: 중심 대상이 화면 중앙에 크게 있는가, 빠진 주요 부위가 없는가, 대상이 화면 밖으로 잘리지 않았는가, 좌우 부위가 어긋나지 않았는가, 접촉 그림자와 밝고 어두운 면이 있는가, 글자나 설명이 없는가.

            [형식과 완성도 기준 예시]
            아래 예시는 단순한 구도에서도 외곽선·그림자·그라데이션으로 사실적인 느낌과 알아보기 쉬운 형태를 만드는 기준입니다. 사과를 그대로 베끼지 말고 사용자의 설명에 맞는 새 장면을 그리세요.
            """
            + STYLE_EXAMPLE;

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
        body.put("input", requestInput(prompt));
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

    static String requestInput(String prompt) {
        return "아래 설명의 장면 하나를 누구나 알아볼 수 있는 사실적인 느낌의 일러스트로 그려 주세요.\n설명: " + prompt;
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
