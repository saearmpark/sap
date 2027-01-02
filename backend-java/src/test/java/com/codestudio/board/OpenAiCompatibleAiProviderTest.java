package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class OpenAiCompatibleAiProviderTest {

    private static final String ENDPOINT = "https://api.example.test/v1/chat/completions";
    private final ObjectMapper mapper = new ObjectMapper();

    private OpenAiCompatibleAiProvider provider(OpenAiCompatibleAiProvider.Transport transport, String apiKey) {
        return new OpenAiCompatibleAiProvider(mapper, "openai", "GPT", ENDPOINT, apiKey, "test-model",
                Duration.ofSeconds(9), transport);
    }

    private String chatResponse(String content) throws IOException {
        return mapper.writeValueAsString(Map.of(
                "choices", List.of(Map.of("message", Map.of("role", "assistant", "content", content)))));
    }

    @Test
    void sendsChatCompletionRequestAndParsesJsonAnswer() throws Exception {
        AtomicReference<URI> uri = new AtomicReference<>();
        AtomicReference<Map<String, String>> headers = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicReference<Duration> timeout = new AtomicReference<>();
        String content = mapper.writeValueAsString(Map.of(
                "answer", "안녕하세요", "memory_summary", "사용자는 인사를 좋아합니다"));
        OpenAiCompatibleAiProvider provider = provider((requestUri, requestHeaders, requestBody, requestTimeout) -> {
            uri.set(requestUri);
            headers.set(requestHeaders);
            body.set(requestBody);
            timeout.set(requestTimeout);
            return new OpenAiCompatibleAiProvider.UpstreamResponse(200, chatResponse(content));
        }, "secret-key");

        AiProvider.Answer answer = provider.answer("질문 입력");

        assertEquals("안녕하세요", answer.answer());
        assertEquals("사용자는 인사를 좋아합니다", answer.memorySummary());
        assertEquals("openai", provider.id());
        assertEquals("GPT", provider.displayName());
        assertTrue(provider.isConfigured());
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("application/json", headers.get().get("Content-Type"));
        assertEquals("Bearer secret-key", headers.get().get("Authorization"));
        assertEquals(Duration.ofSeconds(9), timeout.get());
        assertFalse(body.get().contains("secret-key"));

        JsonNode request = mapper.readTree(body.get());
        assertEquals("test-model", request.path("model").asText());
        assertEquals("json_object", request.path("response_format").path("type").asText());
        assertFalse(request.path("stream").asBoolean(true));
        JsonNode messages = request.path("messages");
        assertEquals(2, messages.size());
        assertEquals("system", messages.path(0).path("role").asText());
        assertTrue(messages.path(0).path("content").asText().contains("JSON"));
        assertEquals("user", messages.path(1).path("role").asText());
        assertEquals("질문 입력", messages.path(1).path("content").asText());
    }

    @Test
    void usesShorterOfConfiguredTimeoutAndRemainingBudget() throws Exception {
        AtomicReference<Duration> timeout = new AtomicReference<>();
        OpenAiCompatibleAiProvider provider = provider((uri, headers, body, requestTimeout) -> {
            timeout.set(requestTimeout);
            return new OpenAiCompatibleAiProvider.UpstreamResponse(200, chatResponse("{\"answer\":\"답변\"}"));
        }, "api-key");

        assertEquals("답변", provider.answer("질문", Duration.ofSeconds(3)).answer());
        assertEquals(Duration.ofSeconds(3), timeout.get());

        assertEquals("답변", provider.answer("질문", Duration.ofSeconds(30)).answer());
        assertEquals(Duration.ofSeconds(9), timeout.get());
    }

    @Test
    void rejectsExhaustedBudgetWithoutCallingTransport() {
        AtomicInteger calls = new AtomicInteger();
        OpenAiCompatibleAiProvider provider = provider((uri, headers, body, requestTimeout) -> {
            calls.incrementAndGet();
            return new OpenAiCompatibleAiProvider.UpstreamResponse(200, chatResponse("{\"answer\":\"답변\"}"));
        }, "api-key");

        for (Duration budget : new Duration[] { Duration.ZERO, Duration.ofMillis(-1) }) {
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> provider.answer("질문", budget));
            assertEquals(HttpStatus.GATEWAY_TIMEOUT, error.getStatusCode());
            assertTrue(error.getReason().contains("지연"));
        }
        assertEquals(0, calls.get());
    }

    @Test
    void acceptsPlainTextFencedJsonAndContentParts() throws Exception {
        OpenAiCompatibleAiProvider plain = provider(
                (uri, headers, body, timeout) -> new OpenAiCompatibleAiProvider.UpstreamResponse(
                        200, chatResponse("그냥 텍스트 답변")),
                "api-key");
        assertEquals("그냥 텍스트 답변", plain.answer("질문").answer());
        assertEquals("", plain.answer("질문").memorySummary());

        String fenced = "```json\n" + mapper.writeValueAsString(Map.of(
                "answer", "코드 블록 답변", "memory_summary", "요약")) + "\n```";
        OpenAiCompatibleAiProvider fencedProvider = provider(
                (uri, headers, body, timeout) -> new OpenAiCompatibleAiProvider.UpstreamResponse(
                        200, chatResponse(fenced)),
                "api-key");
        AiProvider.Answer fencedAnswer = fencedProvider.answer("질문");
        assertEquals("코드 블록 답변", fencedAnswer.answer());
        assertEquals("요약", fencedAnswer.memorySummary());

        String partsResponse = mapper.writeValueAsString(Map.of(
                "choices", List.of(Map.of("message", Map.of(
                        "role", "assistant",
                        "content", List.of(
                                Map.of("type", "text", "text", "첫째"),
                                Map.of("type", "text", "text", "둘째")))))));
        OpenAiCompatibleAiProvider partsProvider = provider(
                (uri, headers, body, timeout) -> new OpenAiCompatibleAiProvider.UpstreamResponse(200, partsResponse),
                "api-key");
        assertEquals("첫째\n둘째", partsProvider.answer("질문").answer());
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
            OpenAiCompatibleAiProvider provider = provider(
                    (uri, headers, body, timeout) -> new OpenAiCompatibleAiProvider.UpstreamResponse(
                            item.upstreamStatus(), errorBody),
                    "secret-key");

            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> provider.answer("질문"), "upstream " + item.upstreamStatus());
            assertEquals(item.expectedStatus(), error.getStatusCode(), "upstream " + item.upstreamStatus());
            assertNotNull(error.getReason());
            assertFalse(error.getReason().isBlank());
            assertFalse(error.getReason().contains("secret"));
            assertFalse(error.getReason().contains("detail"));
            assertFalse(error.getReason().contains("UPSTREAM_FAILURE"));
        }
    }

    @Test
    void mapsTimeoutNetworkAndEmptyResponses() throws Exception {
        OpenAiCompatibleAiProvider timeout = provider((uri, headers, body, timeoutValue) -> {
            throw new HttpTimeoutException("slow");
        }, "api-key");
        ResponseStatusException timeoutError = assertThrows(ResponseStatusException.class,
                () -> timeout.answer("질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, timeoutError.getStatusCode());
        assertTrue(timeoutError.getReason().contains("지연"));

        OpenAiCompatibleAiProvider network = provider((uri, headers, body, timeoutValue) -> {
            throw new IOException("connection reset");
        }, "api-key");
        ResponseStatusException networkError = assertThrows(ResponseStatusException.class,
                () -> network.answer("질문"));
        assertEquals(HttpStatus.BAD_GATEWAY, networkError.getStatusCode());
        assertTrue(networkError.getReason().contains("연결"));

        for (String responseBody : List.of("{}", "{\"choices\":[]}", "not-json", chatResponse("   "))) {
            OpenAiCompatibleAiProvider empty = provider(
                    (uri, headers, body, timeoutValue) -> new OpenAiCompatibleAiProvider.UpstreamResponse(
                            200, responseBody),
                    "api-key");
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> empty.answer("질문"), responseBody);
            assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode());
            assertTrue(error.getReason().contains("답변"));
        }
    }

    @Test
    void rejectsUnconfiguredKeyOrModelWithoutCallingNetwork() {
        AtomicInteger calls = new AtomicInteger();
        OpenAiCompatibleAiProvider.Transport transport = (uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new OpenAiCompatibleAiProvider.UpstreamResponse(200, "{}");
        };

        OpenAiCompatibleAiProvider noKey = provider(transport, "   ");
        assertFalse(noKey.isConfigured());
        ResponseStatusException keyError = assertThrows(ResponseStatusException.class,
                () -> noKey.answer("질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, keyError.getStatusCode());
        assertTrue(keyError.getReason().contains("준비"));

        OpenAiCompatibleAiProvider noModel = new OpenAiCompatibleAiProvider(mapper, "deepseek", "DeepSeek",
                ENDPOINT, "api-key", "  ", Duration.ofSeconds(9), transport);
        ResponseStatusException modelError = assertThrows(ResponseStatusException.class,
                () -> noModel.answer("질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, modelError.getStatusCode());
        assertTrue(modelError.getReason().contains("모델"));
        assertEquals(0, calls.get());
    }
}
