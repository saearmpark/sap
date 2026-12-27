package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import javax.imageio.ImageIO;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class AiDrawingServiceTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private static final byte[] PNG_SIGNATURE = {
            (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
    };
    private final ObjectMapper mapper = new ObjectMapper();

    private AiDrawingService service(AiDrawingService.Transport transport, String apiKey) {
        return new AiDrawingService(mapper, transport, ENDPOINT, apiKey, "test-image-model",
                Duration.ofSeconds(30), new AiRateLimiter(100, 60_000L, System::currentTimeMillis));
    }

    private static byte[] pngBytes(int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        Graphics2D graphics = image.createGraphics();
        try {
            graphics.setColor(new Color(52, 120, 200));
            graphics.fillRect(0, 0, width, height);
        } finally {
            graphics.dispose();
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "png", output));
        return output.toByteArray();
    }

    private static String imageResponse(byte[] image) throws IOException {
        ObjectMapper mapper = new ObjectMapper();
        return mapper.writeValueAsString(Map.of(
                "id", "v1_image_test",
                "status", "completed",
                "steps", List.of(Map.of(
                        "type", "model_output",
                        "content", List.of(
                                Map.of("type", "text", "text", "그림을 그렸습니다."),
                                Map.of("type", "image", "mime_type", "image/png",
                                        "data", Base64.getEncoder().encodeToString(image)))))));
    }

    @Test
    void sendsPromptToGeminiImageModelAndReturnsPng() throws Exception {
        byte[] expected = pngBytes(32, 32);
        AtomicReference<URI> uri = new AtomicReference<>();
        AtomicReference<Map<String, String>> headers = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicReference<Duration> timeout = new AtomicReference<>();
        AiDrawingService service = service((requestUri, requestHeaders, requestBody, requestTimeout) -> {
            uri.set(requestUri);
            headers.set(requestHeaders);
            body.set(requestBody);
            timeout.set(requestTimeout);
            return new AiDrawingService.UpstreamResponse(200, imageResponse(expected));
        }, "secret-api-key");

        byte[] actual = service.draw(7L, "  별이 쏟아지는 사막 위를 헤엄치는 고래  ");

        assertArrayEquals(expected, actual);
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("application/json", headers.get().get("Content-Type"));
        assertEquals("secret-api-key", headers.get().get("x-goog-api-key"));
        assertEquals(AiDrawingService.API_REVISION, headers.get().get("Api-Revision"));
        assertEquals(Duration.ofSeconds(30), timeout.get());
        assertFalse(body.get().contains("secret-api-key"));

        JsonNode requestJson = mapper.readTree(body.get());
        assertEquals("test-image-model", requestJson.path("model").asText());
        assertEquals("text", requestJson.path("input").path(0).path("type").asText());
        assertEquals("별이 쏟아지는 사막 위를 헤엄치는 고래",
                requestJson.path("input").path(0).path("text").asText());
        assertFalse(requestJson.path("store").asBoolean(true));
        JsonNode format = requestJson.path("response_format");
        assertEquals("image", format.path("type").asText());
        assertEquals("image/png", format.path("mime_type").asText());
        assertEquals("1:1", format.path("aspect_ratio").asText());
        assertEquals("1K", format.path("image_size").asText());
    }

    @Test
    void acceptsTopLevelOutputImageAndConvertsOtherFormatsToPng() throws Exception {
        byte[] jpeg = jpegBytes(20, 16);
        AiDrawingService service = service(
                (uri, headers, body, timeout) -> new AiDrawingService.UpstreamResponse(200,
                        mapper.writeValueAsString(Map.of(
                                "status", "completed",
                                "output_image", Map.of(
                                        "type", "image",
                                        "mime_type", "image/jpeg",
                                        "data", Base64.getEncoder().encodeToString(jpeg))))),
                "api-key");

        byte[] result = service.draw(1L, "고양이");

        assertTrue(result.length > PNG_SIGNATURE.length);
        for (int index = 0; index < PNG_SIGNATURE.length; index++) {
            assertEquals(PNG_SIGNATURE[index], result[index]);
        }
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(result));
        assertNotNull(decoded);
        assertEquals(20, decoded.getWidth());
        assertEquals(16, decoded.getHeight());
    }

    private static byte[] jpegBytes(int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "jpeg", output));
        return output.toByteArray();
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
        List<String> bodies = List.of(
                "{\"status\":\"failed\"}",
                "{\"status\":\"cancelled\"}",
                "{\"status\":\"completed\",\"steps\":[]}",
                "{\"status\":\"completed\",\"steps\":[{\"type\":\"model_output\",\"content\":[{\"type\":\"image\",\"data\":\"not-base64\"}]}]}",
                "not-json");
        for (String body : bodies) {
            AiDrawingService service = service(
                    (uri, headers, requestBody, timeout) -> new AiDrawingService.UpstreamResponse(200, body),
                    "api-key");
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.draw(1L, "고양이"), body);
            assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode(), body);
            assertTrue(error.getReason().contains("그림"));
        }
    }

    @Test
    void rateLimitsEachUserPerMinuteWindow() throws Exception {
        byte[] png = pngBytes(8, 8);
        String responseBody = imageResponse(png);
        AtomicLong now = new AtomicLong(1_000_000L);
        AtomicInteger calls = new AtomicInteger();
        AiDrawingService service = new AiDrawingService(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    return new AiDrawingService.UpstreamResponse(200, responseBody);
                },
                ENDPOINT, "api-key", "test-image-model", Duration.ofSeconds(30),
                new AiRateLimiter(AiDrawingService.MAX_REQUESTS_PER_WINDOW,
                        AiDrawingService.RATE_LIMIT_WINDOW_MILLIS, now::get));

        for (int index = 0; index < AiDrawingService.MAX_REQUESTS_PER_WINDOW; index++) {
            assertArrayEquals(png, service.draw(1L, "고양이 " + index));
        }
        ResponseStatusException limited = assertThrows(ResponseStatusException.class,
                () -> service.draw(1L, "고양이 너무 많아요"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
        assertTrue(limited.getReason().contains("1분"));
        assertTrue(limited.getReason().contains("5번"));
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW, calls.get());

        assertArrayEquals(png, service.draw(2L, "다른 사용자 고양이"));
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW + 1, calls.get());

        now.addAndGet(AiDrawingService.RATE_LIMIT_WINDOW_MILLIS);
        assertArrayEquals(png, service.draw(1L, "창이 지난 고양이"));
        assertEquals(AiDrawingService.MAX_REQUESTS_PER_WINDOW + 2, calls.get());
    }
}
