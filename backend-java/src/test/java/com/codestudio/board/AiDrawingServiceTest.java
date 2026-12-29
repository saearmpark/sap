package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class AiDrawingServiceTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private static final String SAMPLE_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 800 800\">"
            + "<defs><linearGradient id=\"sky\"><stop offset=\"0\" stop-color=\"#ffffff\"/></linearGradient></defs>"
            + "<rect width=\"800\" height=\"800\" fill=\"#102040\"/>"
            + "<circle cx=\"400\" cy=\"400\" r=\"220\" fill=\"url(#sky)\"/>"
            + "</svg>";
    private final ObjectMapper mapper = new ObjectMapper();

    private AiDrawingService service(AiDrawingService.Transport transport, String apiKey) {
        return new AiDrawingService(mapper, transport, ENDPOINT, apiKey, "test-model",
                Duration.ofSeconds(30), new AiRateLimiter(100, 60_000L, System::currentTimeMillis));
    }

    private static String svgJsonResponse(String svg) throws IOException {
        ObjectMapper json = new ObjectMapper();
        return json.writeValueAsString(Map.of(
                "id", "v1_draw_test",
                "status", "completed",
                "output_text", json.writeValueAsString(Map.of("svg", svg))));
    }

    @Test
    void sendsPromptToGeminiTextModelAndReturnsSvg() throws Exception {
        AtomicReference<URI> uri = new AtomicReference<>();
        AtomicReference<Map<String, String>> headers = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicReference<Duration> timeout = new AtomicReference<>();
        AiDrawingService service = service((requestUri, requestHeaders, requestBody, requestTimeout) -> {
            uri.set(requestUri);
            headers.set(requestHeaders);
            body.set(requestBody);
            timeout.set(requestTimeout);
            return new AiDrawingService.UpstreamResponse(200, svgJsonResponse(SAMPLE_SVG));
        }, "secret-api-key");

        byte[] actual = service.draw(7L, "  별이 쏟아지는 사막 위를 헤엄치는 고래  ");
        String svg = new String(actual, StandardCharsets.UTF_8);

        assertTrue(svg.startsWith("<svg"));
        assertTrue(svg.contains("xmlns=\"http://www.w3.org/2000/svg\""));
        assertTrue(svg.contains("viewBox=\"0 0 800 800\""));
        assertTrue(svg.contains("fill=\"#102040\""));
        assertTrue(svg.contains("fill=\"url(#sky)\""));
        assertTrue(svg.contains("<linearGradient"));
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("application/json", headers.get().get("Content-Type"));
        assertEquals("secret-api-key", headers.get().get("x-goog-api-key"));
        assertEquals(AiDrawingService.API_REVISION, headers.get().get("Api-Revision"));
        assertEquals(Duration.ofSeconds(30), timeout.get());
        assertFalse(body.get().contains("secret-api-key"));

        JsonNode requestJson = mapper.readTree(body.get());
        assertEquals("test-model", requestJson.path("model").asText());
        String input = requestJson.path("input").asText();
        assertTrue(input.contains("별이 쏟아지는 사막 위를 헤엄치는 고래"));
        assertTrue(input.contains("사실적인"));
        assertTrue(input.contains("연필"));
        String instruction = requestJson.path("system_instruction").asText();
        assertFalse(instruction.isBlank());
        assertTrue(instruction.contains("사실적인"));
        assertTrue(instruction.contains("연필"));
        assertTrue(instruction.contains("해칭"));
        assertTrue(instruction.contains("무채색"));
        assertTrue(instruction.contains("50개 이내"));
        assertTrue(instruction.contains("그림자"));
        assertTrue(instruction.contains("외곽선"));
        assertTrue(instruction.contains("여러 버전"));
        assertTrue(instruction.contains("[사람을 그릴 때]"));
        assertTrue(instruction.contains("머리카락이 얼굴이나 눈·코·입을 가리지 않았는가"));
        assertTrue(instruction.contains("접촉 그림자가 대상에 붙어 있는가"));
        assertTrue(instruction.contains("[사람 예시]"));
        assertTrue(instruction.contains("[사람의 행동과 소품]"));
        assertTrue(instruction.contains("우산대가 얼굴을 가리지 않게"));
        assertTrue(instruction.contains("창틀과 유리창"));
        assertTrue(instruction.contains("화분 바닥과 겹치는 접촉 그림자"));
        assertTrue(instruction.contains("얼굴 너비(88)가 어깨 너비의 80% 이상"));
        assertTrue(instruction.contains("프레임을 채운 큰 삼각형 덩어리로 그리지 말고"));
        assertTrue(instruction.contains("[동물을 그릴 때]"));
        assertTrue(instruction.contains("[동물 예시]"));
        assertFalse(instruction.contains("교육용"));
        assertFalse(requestJson.path("store").asBoolean(true));
        assertEquals(AiDrawingService.MAX_OUTPUT_TOKENS,
                requestJson.path("generation_config").path("max_output_tokens").asInt());
        JsonNode format = requestJson.path("response_format");
        assertEquals("text", format.path("type").asText());
        assertEquals("application/json", format.path("mime_type").asText());
        JsonNode schema = format.path("schema");
        assertEquals("object", schema.path("type").asText());
        assertEquals("string", schema.path("properties").path("svg").path("type").asText());
        assertFalse(schema.path("properties").has("scene"));
        assertFalse(schema.path("properties").has("parts"));
        assertFalse(schema.path("properties").has("composition"));
        assertFalse(schema.path("properties").has("lighting"));
        JsonNode required = schema.path("required");
        assertEquals(1, required.size());
        assertEquals("svg", required.path(0).asText());
        assertFalse(format.has("image_size"));
        assertFalse(requestJson.has("image_size"));
    }

    @Test
    void styleExampleIsValidRenderableSvg() {
        String sanitized = SvgIllustrationSanitizer.sanitize(AiDrawingService.STYLE_EXAMPLE);

        assertNotNull(sanitized);
        assertTrue(sanitized.startsWith("<svg"));
        assertTrue(sanitized.contains("viewBox=\"0 0 800 800\""));
        assertTrue(sanitized.contains("fill=\"url(#apple)\""));
        assertTrue(sanitized.contains("transform=\"translate(400 426) scale(1.3)\""));
        assertTrue(sanitized.contains("opacity=\"0.3\""));
        assertSimplePencilSketch(sanitized);
        assertFalse(sanitized.contains("style="));
    }

    @Test
    void personExampleIsValidSymmetricSvg() {
        String sanitized = SvgIllustrationSanitizer.sanitize(AiDrawingService.PERSON_EXAMPLE);

        assertNotNull(sanitized);
        assertTrue(sanitized.startsWith("<svg"));
        assertTrue(sanitized.contains("viewBox=\"0 0 800 800\""));
        assertTrue(sanitized.contains("transform=\"translate(400 0)\""));
        assertTrue(sanitized.contains("transform=\"translate(0 160)\""));
        assertEquals(2, occurrences(sanitized, "rx=\"6.5\""));
        assertEquals(2, occurrences(sanitized, "ry=\"4.2\""));
        assertEquals(4, occurrences(sanitized, "cy=\"-3\""));
        assertEquals(2, occurrences(sanitized, "cx=\"-15\""));
        assertEquals(2, occurrences(sanitized, "cx=\"15\""));
        assertEquals(2, occurrences(sanitized, "r=\"3.1\""));
        assertEquals(2, occurrences(sanitized, "rx=\"8\""));
        assertEquals(2, occurrences(sanitized, "ry=\"13\""));
        assertTrue(sanitized.contains("cx=\"-40\""));
        assertTrue(sanitized.contains("cx=\"40\""));
        assertTrue(sanitized.contains("fill=\"url(#skin)\""));
        assertSimplePencilSketch(sanitized);
        assertFalse(sanitized.contains("style="));
    }

    @Test
    void animalExampleIsValidSymmetricSvg() {
        String sanitized = SvgIllustrationSanitizer.sanitize(AiDrawingService.ANIMAL_EXAMPLE);

        assertNotNull(sanitized);
        assertTrue(sanitized.startsWith("<svg"));
        assertTrue(sanitized.contains("viewBox=\"0 0 800 800\""));
        assertTrue(sanitized.contains("transform=\"translate(400 0)\""));
        assertTrue(sanitized.contains("fill=\"url(#fur)\""));
        assertEquals(2, occurrences(sanitized, "rx=\"19\""));
        assertEquals(2, occurrences(sanitized, "ry=\"17\""));
        assertEquals(2, occurrences(sanitized, "cx=\"-36\""));
        assertEquals(2, occurrences(sanitized, "cx=\"36\""));
        assertEquals(2, occurrences(sanitized, "rx=\"6\""));
        assertEquals(2, occurrences(sanitized, "ry=\"13\""));
        assertTrue(sanitized.contains("fill=\"#b7b0a4\""));
        assertSimplePencilSketch(sanitized);
        assertFalse(sanitized.contains("<text"));
        assertFalse(sanitized.contains("style="));
    }

    private static void assertSimplePencilSketch(String svg) {
        assertGraphitePalette(svg);
        Matcher shapes = Pattern.compile("<(?:path|rect|circle|ellipse|line|polyline|polygon)\\b").matcher(svg);
        int count = 0;
        while (shapes.find()) {
            count++;
        }
        assertTrue(count > 0 && count <= 50, "pencil sketch example should stay simple with at most 50 shapes, was " + count);
    }

    private static void assertGraphitePalette(String svg) {
        Matcher matcher = Pattern.compile("#[0-9a-fA-F]{6}").matcher(svg);
        boolean found = false;
        while (matcher.find()) {
            found = true;
            int rgb = Integer.parseInt(matcher.group().substring(1), 16);
            int red = (rgb >> 16) & 0xff;
            int green = (rgb >> 8) & 0xff;
            int blue = rgb & 0xff;
            int max = Math.max(red, Math.max(green, blue));
            int min = Math.min(red, Math.min(green, blue));
            assertTrue(max - min <= 32, "pencil sketch should stay graphite: " + matcher.group());
        }
        assertTrue(found, "pencil sketch example should contain graphite colors");
    }

    private static int occurrences(String text, String token) {
        int count = 0;
        for (int index = text.indexOf(token); index >= 0; index = text.indexOf(token, index + token.length())) {
            count++;
        }
        return count;
    }

    @Test
    void acceptsStepsOutputAndStripsUnsafeSvgContent() throws Exception {
        String unsafeSvg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\" "
                + "width=\"512\" height=\"512\" onload=\"alert(1)\">"
                + "<script>alert(1)</script>"
                + "<style>rect{fill:url(https://evil.test/x)}</style>"
                + "<defs><linearGradient id=\"g1\"><stop offset=\"0\" stop-color=\"#ffffff\"/></linearGradient></defs>"
                + "<rect width=\"512\" height=\"512\" fill=\"url(#g1)\" onclick=\"alert(2)\" "
                + "style=\"fill:url(https://evil.test)\"/>"
                + "<a href=\"javascript:alert(3)\"><circle cx=\"100\" cy=\"100\" r=\"40\" fill=\"#ff0000\"/></a>"
                + "<image href=\"https://evil.test/a.png\" width=\"10\" height=\"10\"/>"
                + "<foreignObject><div xmlns=\"http://www.w3.org/1999/xhtml\">bad</div></foreignObject>"
                + "<circle cx=\"256\" cy=\"256\" r=\"80\" fill=\"#00aa55\" transform=\"translate(10 20)\"/>"
                + "</svg>";
        String responseBody = mapper.writeValueAsString(Map.of(
                "status", "completed",
                "steps", List.of(Map.of(
                        "type", "model_output",
                        "content", List.of(Map.of(
                                "type", "text",
                                "text", mapper.writeValueAsString(Map.of("svg", unsafeSvg))))))));
        AiDrawingService service = service(
                (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(200, responseBody),
                "api-key");

        String svg = new String(service.draw(1L, "붉은 노을"), StandardCharsets.UTF_8);

        assertTrue(svg.startsWith("<svg"));
        assertTrue(svg.contains("xmlns=\"http://www.w3.org/2000/svg\""));
        assertTrue(svg.contains("viewBox=\"0 0 512 512\""));
        assertTrue(svg.contains("width=\"800\""));
        assertTrue(svg.contains("height=\"800\""));
        assertTrue(svg.contains("fill=\"url(#g1)\""));
        assertTrue(svg.contains("fill=\"#00aa55\""));
        assertTrue(svg.contains("transform=\"translate(10 20)\""));
        assertFalse(svg.contains("script"));
        assertFalse(svg.contains("onload"));
        assertFalse(svg.contains("onclick"));
        assertFalse(svg.contains("style"));
        assertFalse(svg.contains("foreignObject"));
        assertFalse(svg.contains("javascript"));
        assertFalse(svg.contains("https://evil"));
        assertFalse(svg.contains("<image"));
        assertFalse(svg.contains("#ff0000"));
    }

    @Test
    void acceptsPlainSvgWithoutNamespaceAndAddsDefaults() throws Exception {
        String plain = "<svg><rect width=\"100\" height=\"100\" fill=\"#123456\"/></svg>";
        AiDrawingService service = service(
                (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(200,
                        mapper.writeValueAsString(Map.of("status", "completed", "output_text", plain))),
                "api-key");

        String svg = new String(service.draw(1L, "고양이"), StandardCharsets.UTF_8);

        assertTrue(svg.startsWith("<svg"));
        assertTrue(svg.contains("xmlns=\"http://www.w3.org/2000/svg\""));
        assertTrue(svg.contains("viewBox=\"0 0 800 800\""));
        assertTrue(svg.contains("width=\"800\""));
        assertTrue(svg.contains("fill=\"#123456\""));
    }

    @Test
    void acceptsFencedJsonOutput() throws Exception {
        String fenced = "```json\n" + mapper.writeValueAsString(Map.of("svg", SAMPLE_SVG)) + "\n```";
        AiDrawingService service = service(
                (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(200,
                        mapper.writeValueAsString(Map.of("status", "completed", "output_text", fenced))),
                "api-key");

        String svg = new String(service.draw(1L, "밤하늘"), StandardCharsets.UTF_8);

        assertTrue(svg.contains("fill=\"#102040\""));
    }

    @Test
    void validatesPromptBeforeCallingGemini() {
        AtomicInteger calls = new AtomicInteger();
        AiDrawingService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new AiDrawingService.UpstreamResponse(200, "{}");
        }, "api-key");

        ResponseStatusException nullPrompt = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, null));
        assertEquals(HttpStatus.BAD_REQUEST, nullPrompt.getStatusCode());
        assertEquals("어떤 그림을 그릴지 설명을 입력해주세요.", nullPrompt.getReason());

        ResponseStatusException blank = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "   "));
        assertEquals(HttpStatus.BAD_REQUEST, blank.getStatusCode());

        ResponseStatusException tooLong = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "가".repeat(AiDrawingService.MAX_PROMPT_LENGTH + 1)));
        assertEquals(HttpStatus.BAD_REQUEST, tooLong.getStatusCode());
        assertNotNull(tooLong.getReason());
        assertTrue(tooLong.getReason().contains("500"));
        assertEquals(0, calls.get());
    }

    @Test
    void failsFriendlyWhenApiKeyIsMissing() {
        AtomicInteger calls = new AtomicInteger();
        AiDrawingService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new AiDrawingService.UpstreamResponse(200, "{}");
        }, "   ");

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "고양이"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.getStatusCode());
        assertNotNull(error.getReason());
        assertTrue(error.getReason().contains("관리자"));
        assertFalse(error.getReason().contains("GEMINI_API_KEY"));
        assertEquals(0, calls.get());
    }

    @Test
    void mapsUpstreamErrorsToFriendlyMessages() {
        record ErrorCase(int upstreamStatus, HttpStatus expectedStatus) {
        }
        List<ErrorCase> cases = List.of(
                new ErrorCase(400, HttpStatus.BAD_GATEWAY),
                new ErrorCase(401, HttpStatus.SERVICE_UNAVAILABLE),
                new ErrorCase(403, HttpStatus.SERVICE_UNAVAILABLE),
                new ErrorCase(404, HttpStatus.SERVICE_UNAVAILABLE),
                new ErrorCase(429, HttpStatus.TOO_MANY_REQUESTS),
                new ErrorCase(500, HttpStatus.BAD_GATEWAY),
                new ErrorCase(503, HttpStatus.BAD_GATEWAY));
        for (ErrorCase item : cases) {
            String errorBody = "{\"error\":{\"code\":" + item.upstreamStatus()
                    + ",\"status\":\"UPSTREAM_FAILURE\",\"message\":\"secret internal detail\"}}";
            AiDrawingService service = service(
                    (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(
                            item.upstreamStatus(), errorBody),
                    "secret-key");

            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.draw(1L, "고양이"), "upstream " + item.upstreamStatus());
            assertEquals(item.expectedStatus(), error.getStatusCode(), "upstream " + item.upstreamStatus());
            assertNotNull(error.getReason());
            assertFalse(error.getReason().isBlank());
            assertFalse(error.getReason().contains("secret"));
            assertFalse(error.getReason().contains("detail"));
            assertFalse(error.getReason().contains("UPSTREAM_FAILURE"));
        }
    }

    @Test
    void mapsTimeoutNetworkAndInterruptedFailures() {
        AiDrawingService timeoutService = service((uri, headers, body, timeout) -> {
            throw new HttpTimeoutException("slow");
        }, "api-key");
        ResponseStatusException timeoutError = assertThrows(ResponseStatusException.class,
                () -> timeoutService.draw(1L, "고양이"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, timeoutError.getStatusCode());
        assertTrue(timeoutError.getReason().contains("지연"));

        AiDrawingService networkService = service((uri, headers, body, timeout) -> {
            throw new IOException("connection reset");
        }, "api-key");
        ResponseStatusException networkError = assertThrows(ResponseStatusException.class,
                () -> networkService.draw(1L, "고양이"));
        assertEquals(HttpStatus.BAD_GATEWAY, networkError.getStatusCode());
        assertTrue(networkError.getReason().contains("연결"));

        AiDrawingService interruptedService = service((uri, headers, body, timeout) -> {
            throw new InterruptedException("stop");
        }, "api-key");
        try {
            ResponseStatusException interruptedError = assertThrows(ResponseStatusException.class,
                    () -> interruptedService.draw(1L, "고양이"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, interruptedError.getStatusCode());
            assertTrue(Thread.currentThread().isInterrupted());
        } finally {
            Thread.interrupted();
        }
    }

    @Test
    void rejectsFailedEmptyOrInvalidGeminiResponses() {
        List<String> bodies;
        try {
            bodies = List.of(
                    "{\"status\":\"failed\"}",
                    "{\"status\":\"cancelled\"}",
                    "{\"status\":\"completed\",\"steps\":[]}",
                    mapper.writeValueAsString(Map.of("status", "completed",
                            "output_text", mapper.writeValueAsString(Map.of("svg", "not svg")))),
                    mapper.writeValueAsString(Map.of("status", "completed",
                            "output_text", mapper.writeValueAsString(Map.of("svg", "<svg><rect></svg>")))),
                    mapper.writeValueAsString(Map.of("status", "completed",
                            "output_text", mapper.writeValueAsString(Map.of("svg",
                                    "<svg><script>alert(1)</script></svg>")))),
                    mapper.writeValueAsString(Map.of("status", "completed",
                            "output_text", mapper.writeValueAsString(Map.of("svg",
                                    "<html><body>hi</body></html>")))),
                    "not-json");
        } catch (IOException error) {
            throw new AssertionError(error);
        }
        for (String body : bodies) {
            AiDrawingService service = service(
                    (uri, headers, requestBody, timeout) -> new AiDrawingService.UpstreamResponse(200, body),
                    "api-key");
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.draw(1L, "고양이"), body);
            assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode(), body);
            assertNotNull(error.getReason());
            assertTrue(error.getReason().contains("그림"), body);
        }
    }

    @Test
    void rateLimitsEachUserPerMinuteWindow() throws Exception {
        String responseBody = svgJsonResponse(SAMPLE_SVG);
        AtomicLong now = new AtomicLong(1_000_000L);
        AtomicInteger calls = new AtomicInteger();
        AiDrawingService service = new AiDrawingService(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    return new AiDrawingService.UpstreamResponse(200, responseBody);
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(30),
                new AiRateLimiter(AiDrawingService.MAX_REQUESTS_PER_WINDOW,
                        AiDrawingService.RATE_LIMIT_WINDOW_MILLIS, now::get));

        for (int index = 0; index < AiDrawingService.MAX_REQUESTS_PER_WINDOW; index++) {
            byte[] drawing = service.draw(1L, "고양이 " + index);
            assertTrue(new String(drawing, StandardCharsets.UTF_8).startsWith("<svg"));
        }
        ResponseStatusException limited = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "고양이 너무 많아요"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
        assertTrue(limited.getReason().contains("1분"));
        assertTrue(limited.getReason().contains("5번"));
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW, calls.get());

        service.draw(2L, "다른 사용자 고양이");
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW + 1, calls.get());

        now.addAndGet(AiDrawingService.RATE_LIMIT_WINDOW_MILLIS);
        service.draw(1L, "창이 지난 고양이");
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW + 2, calls.get());
    }

    @Test
    void retriesUnusableAndTransientResponsesBeforeGivingUp() throws Exception {
        String validResponse = svgJsonResponse(SAMPLE_SVG);
        AtomicInteger calls = new AtomicInteger();
        AiDrawingService recovering = service((uri, headers, body, timeout) -> {
            int call = calls.incrementAndGet();
            if (call == 1) {
                return new AiDrawingService.UpstreamResponse(200,
                        mapper.writeValueAsString(Map.of("status", "completed", "output_text", "not json")));
            }
            if (call == 2) {
                return new AiDrawingService.UpstreamResponse(503, "{}");
            }
            return new AiDrawingService.UpstreamResponse(200, validResponse);
        }, "api-key");

        String svg = new String(recovering.draw(3L, "고양이"), StandardCharsets.UTF_8);
        assertTrue(svg.startsWith("<svg"));
        assertEquals(3, calls.get());

        AtomicInteger failures = new AtomicInteger();
        AiDrawingService unavailable = service((uri, headers, body, timeout) -> {
            failures.incrementAndGet();
            return new AiDrawingService.UpstreamResponse(503, "{}");
        }, "api-key");
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> unavailable.draw(4L, "고양이"));
        assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode());
        assertEquals(3, failures.get());
    }

    @Test
    void refundsRateLimitSlotForTransientFailuresOnly() throws Exception {
        AtomicLong now = new AtomicLong(1_000_000L);
        AtomicInteger calls = new AtomicInteger();
        AtomicBoolean unavailable = new AtomicBoolean(true);
        String validResponse = svgJsonResponse(SAMPLE_SVG);
        AiDrawingService service = new AiDrawingService(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    if (unavailable.get()) {
                        return new AiDrawingService.UpstreamResponse(503, "{}");
                    }
                    return new AiDrawingService.UpstreamResponse(200, validResponse);
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(30),
                new AiRateLimiter(1, 60_000L, now::get));

        ResponseStatusException transientFailure = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "고양이"));
        assertEquals(HttpStatus.BAD_GATEWAY, transientFailure.getStatusCode());
        assertEquals(3, calls.get());

        unavailable.set(false);
        String svg = new String(service.draw(1L, "고양이"), StandardCharsets.UTF_8);
        assertTrue(svg.startsWith("<svg"));
        assertEquals(4, calls.get());

        ResponseStatusException limited = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "고양이"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());

        AiDrawingService rejecting = new AiDrawingService(mapper,
                (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(400, "{}"),
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(30),
                new AiRateLimiter(1, 60_000L, now::get));
        assertThrows(ResponseStatusException.class, () -> rejecting.draw(2L, "고양이"));
        ResponseStatusException kept = assertThrows(ResponseStatusException.class,
                () -> rejecting.draw(2L, "고양이"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, kept.getStatusCode());
    }
}
