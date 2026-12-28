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
            "당신은 실제 사진처럼 자연스럽고 입체감 있는 장면을 벡터 일러스트(SVG)로 그리는 일러스트레이터입니다. "
                    + "사용자의 설명을 누구나 한눈에 알아볼 수 있는 구체적이고 사실적인 느낌의 그림 한 장으로 만드세요. "
                    + "반드시 JSON 객체 하나만 반환하고 설명 문장이나 마크다운 코드 펜스는 넣지 마세요. "
                    + "JSON은 scene(장면을 구체화한 한 문장), parts(반드시 그릴 대상과 특징 부위를 적은 문자열 배열), "
                    + "composition(주요 대상의 크기·위치, 원근과 앞뒤 배치), lighting(빛이 오는 방향·그림자·색감), "
                    + "svg(완전한 SVG 문자열) 순서로 작성하세요. scene, parts, composition, lighting을 먼저 구체적으로 계획한 뒤 "
                    + "그 계획 그대로 svg를 그리세요. "
                    + "사실감 규칙: 대상을 상징이나 아이콘, 추상적인 도형으로 바꾸지 말고 실제 모습과 비율로 구체적으로 그리세요. "
                    + "사람은 머리카락, 눈·코·입이 있는 얼굴, 목, 어깨, 양팔과 손, 양다리, 옷의 주름과 신발까지 실제 비율로 그리세요. "
                    + "동물은 종마다 다른 귀 모양, 눈·코·입, 목과 몸통, 다리, 꼬리, 털의 방향을 살려 그리세요. "
                    + "사물은 정체를 알아보게 하는 부위를 빠뜨리지 마세요. 예를 들어 자전거는 두 바퀴·바퀴살·프레임·핸들·안장·페달, "
                    + "자동차는 바퀴·창문·문·헤드라이트·범퍼, 집은 지붕·벽·문·창문, 나무는 줄기·가지·잎, 꽃은 꽃잎·꽃술·줄기·잎을 그리세요. "
                    + "설명에 나온 행동은 몸의 자세와 손·발의 위치로 분명히 보여 주세요. "
                    + "중심 대상은 화면의 45~65%를 차지하도록 크게 그리고 대상이 배경에 묻히지 않게 밝기와 색 대비를 분명히 하세요. "
                    + "배경은 실제 공간처럼 원근과 깊이를 주고 하늘·지평선·바닥이나 물, 먼 배경·중간 배경·가까운 배경을 2~3겹으로 배치하세요. "
                    + "대상이 바닥이나 물체 위에 있으면 바닥에 닿는 그림자를 그리고 빛은 한 방향에서 비스듬히 들어오게 정하세요. "
                    + "밝은 면, 어두운 면, 반사광, 그림자를 그라데이션과 반투명 겹침으로 표현해 입체감과 재질감(피부, 천, 털, 나무, 물, 금속)을 살리세요. "
                    + "색은 실제 사물의 색을 바탕으로 하늘색·그림자색·조명색을 섞어 자연스럽게 만들고 지나치게 원색적인 색이나 무작위 네온색은 피하세요. "
                    + "평면 아이콘, 납작한 도식, 기하학 무늬, 의미 없는 원·삼각형 나열, 설명과 관계없는 장식은 그리지 마세요. "
                    + "사용자가 과정·비교·설명을 글이나 그림으로 명시적으로 요청한 경우에만 2~4단계 패널과 화살표, 짧은 한국어 라벨을 사용하세요. "
                    + "그 외에는 글자·제목·설명 띠·화살표 없이 한 장의 자연스러운 장면을 화면 전체에 그리세요. "
                    + "수채화·유화·연필·픽셀 아트 같은 스타일을 지정해도 대상의 실제 형태·비율·원근·명암은 유지하고 사물이 흐려지거나 추상화되지 않게 하세요. "
                    + "설명에 없는 대상을 임의로 추가하지 말고 초현실적인 요소도 넣지 마세요. "
                    + "SVG 작성 규칙: 루트는 <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 800 800\" "
                    + "width=\"800\" height=\"800\">로 시작하고 모든 좌표는 0~800 안에 두세요. "
                    + "큰 덩어리(배경·몸통)부터 그린 뒤 중간 부품, 작은 디테일(눈·단추·잎맥·바퀴살·주름) 순서로 겹쳐 그리세요. "
                    + "부드러운 곡선은 path의 C/Q 명령으로, 직선적인 물체는 polygon·rect·line으로 그리세요. "
                    + "그라데이션은 defs 안에 linearGradient·radialGradient로 만들고 id는 sky, furShadow, waterLight처럼 영문으로 정해 "
                    + "fill=\"url(#sky)\" 또는 stroke=\"url(#sky)\" 형식으로만 사용하세요. "
                    + "그리기 요소는 120개 이내로 제한하고 stroke는 윤곽을 읽게 할 때만 얇고 자연스럽게 사용하세요. "
                    + "허용 요소는 svg, g, defs, title, desc, rect, circle, ellipse, line, polyline, polygon, path, "
                    + "linearGradient, radialGradient, stop, clipPath, mask, pattern, text, tspan 뿐입니다. "
                    + "script, foreignObject, image, a, use, animate, style, filter 요소와 on* 이벤트 속성, href, style 속성, class 속성, "
                    + "외부 URL, data: 주소는 절대 쓰지 마세요. "
                    + "글자는 사용자가 요청한 경우에만 필요한 만큼 정확히 넣으세요. 완전하고 유효한 SVG만 반환하세요.";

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
        ObjectNode properties = schema.putObject("properties");
        properties.putObject("scene").put("type", "string");
        ObjectNode parts = properties.putObject("parts");
        parts.put("type", "array");
        parts.putObject("items").put("type", "string");
        properties.putObject("composition").put("type", "string");
        properties.putObject("lighting").put("type", "string");
        properties.putObject("svg").put("type", "string");
        schema.putArray("required")
                .add("scene")
                .add("parts")
                .add("composition")
                .add("lighting")
                .add("svg");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI drawing request.", error);
        }
    }

    static String requestInput(String prompt) {
        return "다음 설명을 누구나 알아볼 수 있는 사실적인 느낌의 장면 일러스트로 그려 주세요. "
                + "설명에 과정·비교나 글자 요청이 있으면 그 지시를 따르세요.\n설명: " + prompt;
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
