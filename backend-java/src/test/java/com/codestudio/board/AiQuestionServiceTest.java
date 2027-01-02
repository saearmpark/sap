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
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiQuestionServiceTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private final ObjectMapper mapper = new ObjectMapper();

    private AiQuestionService service(GeminiAiProvider.Transport transport, String apiKey) {
        return new AiQuestionService(mapper, transport, ENDPOINT, apiKey, "test-model",
                Duration.ofSeconds(12), new AiRateLimiter(100, 60_000L, System::currentTimeMillis));
    }

    @Test
    void sendsQuestionToGeminiAndJoinsTextBlocks() throws Exception {
        AtomicReference<URI> uri = new AtomicReference<>();
        AtomicReference<Map<String, String>> headers = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicReference<Duration> timeout = new AtomicReference<>();
        AiQuestionService service = service((requestUri, requestHeaders, requestBody, requestTimeout) -> {
            uri.set(requestUri);
            headers.set(requestHeaders);
            body.set(requestBody);
            timeout.set(requestTimeout);
            return new GeminiAiProvider.UpstreamResponse(200, """
                    {"id":"v1_test","status":"completed","steps":[
                      {"type":"model_output","content":[
                        {"type":"thought","text":"숨김"},
                        {"type":"text","text":"첫째 문단"},
                        {"type":"text","text":"둘째 문단"}
                      ]}
                    ]}
                    """);
        }, "secret-api-key");

        AiQuestionService.AskResult result = service.ask(7L, "  하노이 날씨는?  ");

        assertEquals("첫째 문단\n둘째 문단", result.answer());
        assertEquals("gemini", result.providerId());
        assertEquals("Gemini", result.providerName());
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("application/json", headers.get().get("Content-Type"));
        assertEquals("secret-api-key", headers.get().get("x-goog-api-key"));
        assertEquals(GeminiAiProvider.API_REVISION, headers.get().get("Api-Revision"));
        assertEquals(Duration.ofSeconds(12), timeout.get());
        assertFalse(body.get().contains("secret-api-key"));

        JsonNode requestJson = mapper.readTree(body.get());
        assertEquals("test-model", requestJson.path("model").asText());
        assertEquals("하노이 날씨는?", requestJson.path("input").asText());
        assertFalse(requestJson.path("system_instruction").asText().isBlank());
        assertFalse(requestJson.path("store").asBoolean(true));
        assertEquals(AiProvider.MAX_OUTPUT_TOKENS,
                requestJson.path("generation_config").path("max_output_tokens").asInt());
        JsonNode format = requestJson.path("response_format");
        assertEquals("text", format.path("type").asText());
        assertEquals("application/json", format.path("mime_type").asText());
        JsonNode schema = format.path("schema");
        assertEquals("object", schema.path("type").asText());
        assertEquals("string", schema.path("properties").path("answer").path("type").asText());
        assertEquals("string", schema.path("properties").path("memory_summary").path("type").asText());
        assertEquals(2, schema.path("required").size());
        assertEquals("answer", schema.path("required").path(0).asText());
        assertEquals("memory_summary", schema.path("required").path(1).asText());
    }

    @Test
    void limitsProviderTimeoutToRemainingRequestBudget() throws Exception {
        AtomicReference<Duration> timeout = new AtomicReference<>();
        AtomicLong clock = new AtomicLong();
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, requestTimeout) -> {
                    timeout.set(requestTimeout);
                    return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"답변\"}");
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(25),
                new AiRateLimiter(1, 60_000L, () -> 0L), null, clock::get, Duration.ofSeconds(5));

        assertEquals("답변", service.ask(1L, "질문").answer());
        assertEquals(Duration.ofSeconds(5), timeout.get());
    }

    @Test
    void rejectsWhenRequestBudgetIsExhaustedAndRefundsSlot() {
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, requestTimeout) -> {
                    calls.incrementAndGet();
                    return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"답변\"}");
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(25),
                new AiRateLimiter(1, 60_000L, () -> 0L), null, () -> 0L, Duration.ZERO);

        ResponseStatusException first = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, first.getStatusCode());
        assertTrue(first.getReason().contains("지연"));
        ResponseStatusException second = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, second.getStatusCode());
        assertEquals(0, calls.get());
    }

    @Test
    void acceptsTopLevelOutputText() {
        AiQuestionService service = service(
                (u, h, b, t) -> new GeminiAiProvider.UpstreamResponse(200,
                        "{\"status\":\"completed\",\"output_text\":\"안녕하세요\"}"),
                "api-key");
        assertEquals("안녕하세요", service.ask(1L, "인사해줘").answer());
    }

    @Test
    void validatesQuestionBeforeCallingGemini() {
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"ok\"}");
        }, "api-key");

        ResponseStatusException nullQuestion = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, null));
        assertEquals(HttpStatus.BAD_REQUEST, nullQuestion.getStatusCode());
        assertEquals("질문을 입력해주세요.", nullQuestion.getReason());

        ResponseStatusException blank = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "   "));
        assertEquals(HttpStatus.BAD_REQUEST, blank.getStatusCode());
        assertEquals("질문을 입력해주세요.", blank.getReason());

        ResponseStatusException tooLong = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "가".repeat(AiQuestionService.MAX_QUESTION_LENGTH + 1)));
        assertEquals(HttpStatus.BAD_REQUEST, tooLong.getStatusCode());
        assertTrue(tooLong.getReason().contains("1000"));
        assertEquals(0, calls.get());

        assertEquals("ok", service.ask(1L, "가".repeat(AiQuestionService.MAX_QUESTION_LENGTH)).answer());
        assertEquals(1, calls.get());
    }

    @Test
    void failsFriendlyWhenApiKeyIsMissing() {
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"ok\"}");
        }, "   ");

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문"));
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
            AiQuestionService service = service(
                    (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(
                            item.upstreamStatus(), errorBody),
                    "secret-key");

            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.ask(1L, "질문"), "upstream " + item.upstreamStatus());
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
        AiQuestionService timeoutService = service((uri, headers, body, timeout) -> {
            throw new HttpTimeoutException("slow");
        }, "api-key");
        ResponseStatusException timeoutError = assertThrows(ResponseStatusException.class,
                () -> timeoutService.ask(1L, "질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, timeoutError.getStatusCode());
        assertTrue(timeoutError.getReason().contains("지연"));

        AiQuestionService networkService = service((uri, headers, body, timeout) -> {
            throw new IOException("connection reset");
        }, "api-key");
        ResponseStatusException networkError = assertThrows(ResponseStatusException.class,
                () -> networkService.ask(1L, "질문"));
        assertEquals(HttpStatus.BAD_GATEWAY, networkError.getStatusCode());
        assertTrue(networkError.getReason().contains("연결"));

        AiQuestionService interruptedService = service((uri, headers, body, timeout) -> {
            throw new InterruptedException("stop");
        }, "api-key");
        try {
            ResponseStatusException interruptedError = assertThrows(ResponseStatusException.class,
                    () -> interruptedService.ask(1L, "질문"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, interruptedError.getStatusCode());
            assertTrue(Thread.currentThread().isInterrupted());
        } finally {
            Thread.interrupted();
        }
    }

    @Test
    void rejectsFailedEmptyOrInvalidGeminiResponses() {
        for (String body : List.of(
                "{\"status\":\"failed\"}",
                "{\"status\":\"completed\",\"steps\":[]}",
                "not-json")) {
            AiQuestionService service = service(
                    (uri, headers, requestBody, timeout) -> new GeminiAiProvider.UpstreamResponse(200, body),
                    "api-key");
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.ask(1L, "질문"), body);
            assertEquals(HttpStatus.BAD_GATEWAY, error.getStatusCode());
            assertTrue(error.getReason().contains("답변"));
        }
    }

    @Test
    void rateLimitsEachUserPerMinuteWindow() {
        AtomicLong now = new AtomicLong(1_000_000L);
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"답변\"}");
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(AiQuestionService.MAX_REQUESTS_PER_WINDOW,
                        AiQuestionService.RATE_LIMIT_WINDOW_MILLIS, now::get));

        for (int index = 0; index < AiQuestionService.MAX_REQUESTS_PER_WINDOW; index++) {
            assertEquals("답변", service.ask(1L, "질문 " + index).answer());
        }
        ResponseStatusException limited = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문이 너무 많아요"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
        assertTrue(limited.getReason().contains("1분"));
        assertTrue(limited.getReason().contains("5번"));
        assertEquals(AiQuestionService.MAX_REQUESTS_PER_WINDOW, calls.get());

        assertEquals("답변", service.ask(2L, "다른 사용자 질문").answer());
        assertEquals(AiQuestionService.MAX_REQUESTS_PER_WINDOW + 1, calls.get());

        now.addAndGet(AiQuestionService.RATE_LIMIT_WINDOW_MILLIS);
        assertEquals("답변", service.ask(1L, "창이 지난 질문").answer());
        assertEquals(AiQuestionService.MAX_REQUESTS_PER_WINDOW + 2, calls.get());
    }

    @Test
    void loadsPreviousSummaryAndPersistsMergedSummary() throws Exception {
        UserDataRepository repository = mock(UserDataRepository.class);
        AtomicReference<UserData> stored = new AtomicReference<>();
        when(repository.findByOwnerIdAndDataKey(9L, AiQuestionService.MEMORY_DATA_KEY))
                .thenAnswer(invocation -> Optional.ofNullable(stored.get()));
        when(repository.save(any(UserData.class))).thenAnswer(invocation -> {
            UserData row = invocation.getArgument(0);
            stored.set(row);
            return row;
        });
        AtomicReference<String> secondInput = new AtomicReference<>();
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> {
                    String input = mapper.readTree(body).path("input").asText();
                    if (calls.incrementAndGet() == 1) {
                        return modelOutput("첫 답변", "기존 상황: 사용자는 자바를 공부 중");
                    }
                    secondInput.set(input);
                    return modelOutput("다음 답변", "기존 상황: 자바 학습 중, 스프링 질문도 진행");
                }, ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        assertEquals("첫 답변", service.ask(9L, "자바를 공부합니다").answer());
        assertEquals("다음 답변", service.ask(9L, "스프링 질문", List.of(
                new AiQuestionService.ConversationTurn("자바를 공부합니다", "첫 답변"))).answer());

        assertTrue(secondInput.get().contains("기존 상황: 사용자는 자바를 공부 중"));
        assertTrue(secondInput.get().contains("스프링 질문"));
        assertTrue(stored.get().getPayload().contains("기존 상황: 자바 학습 중, 스프링 질문도 진행"));
        assertEquals(AiQuestionService.MEMORY_DATA_KEY, stored.get().getDataKey());
        verify(repository, org.mockito.Mockito.times(2)).save(any(UserData.class));
    }

    @Test
    void clearMemoryDeletesOnlyTheAiMemoryRecord() {
        UserDataRepository repository = mock(UserDataRepository.class);
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(200, "{}"),
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        service.clearMemory(27L);

        verify(repository).deleteByOwnerIdAndDataKey(27L, AiQuestionService.MEMORY_DATA_KEY);
    }

    @Test
    void failsFriendlyWhenMemoryOperationsThrow() throws Exception {
        UserDataRepository repository = mock(UserDataRepository.class);
        doThrow(new RuntimeException("db down")).when(repository)
                .deleteByOwnerIdAndDataKey(5L, AiQuestionService.MEMORY_DATA_KEY);
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(200, "{}"),
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        ResponseStatusException clearError = assertThrows(ResponseStatusException.class,
                () -> service.clearMemory(5L));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, clearError.getStatusCode());
        assertTrue(clearError.getReason().contains("지우지 못했습니다"));
        assertFalse(clearError.getReason().contains("db down"));

        when(repository.findByOwnerIdAndDataKey(6L, AiQuestionService.MEMORY_DATA_KEY))
                .thenThrow(new RuntimeException("db down"));
        ResponseStatusException loadError = assertThrows(ResponseStatusException.class,
                () -> service.ask(6L, "질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, loadError.getStatusCode());
        assertTrue(loadError.getReason().contains("읽지 못했습니다"));
    }

    @Test
    void capsStoredMemoryAndRejectsInvalidHistoryBeforeCallingGemini() throws Exception {
        UserDataRepository repository = mock(UserDataRepository.class);
        String longSummary = "가".repeat(AiQuestionService.MAX_MEMORY_SUMMARY_LENGTH + 50);
        when(repository.findByOwnerIdAndDataKey(3L, AiQuestionService.MEMORY_DATA_KEY))
                .thenReturn(Optional.of(new UserData(3L, AiQuestionService.MEMORY_DATA_KEY,
                        mapper.writeValueAsString(Map.of("summary", longSummary)), 1L)));
        AtomicReference<String> input = new AtomicReference<>();
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    input.set(mapper.readTree(body).path("input").asText());
                    return modelOutput("답변", "");
                }, ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        assertEquals("답변", service.ask(3L, "질문").answer());
        assertTrue(input.get().contains("가".repeat(AiQuestionService.MAX_MEMORY_SUMMARY_LENGTH)));
        assertFalse(input.get().contains("가".repeat(AiQuestionService.MAX_MEMORY_SUMMARY_LENGTH + 1)));
        assertTrue(input.get().contains("현재 질문: 질문"));
        verify(repository, never()).save(any(UserData.class));

        List<List<AiQuestionService.ConversationTurn>> invalidHistories = List.of(
                List.of(new AiQuestionService.ConversationTurn("", "답변")),
                List.of(new AiQuestionService.ConversationTurn("질문", " ")),
                List.of(new AiQuestionService.ConversationTurn(
                        "가".repeat(AiQuestionService.MAX_QUESTION_LENGTH + 1), "답변")),
                List.of(new AiQuestionService.ConversationTurn(
                        "질문", "가".repeat(AiQuestionService.MAX_CONTEXT_ANSWER_LENGTH + 1))),
                java.util.Collections.nCopies(AiQuestionService.MAX_CONTEXT_TURNS + 1,
                        new AiQuestionService.ConversationTurn("질문", "답변")));
        for (List<AiQuestionService.ConversationTurn> history : invalidHistories) {
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> service.ask(3L, "질문", history));
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
        ResponseStatusException nullTurn = assertThrows(ResponseStatusException.class,
                () -> service.ask(3L, "질문", java.util.Arrays.asList((AiQuestionService.ConversationTurn) null)));
        assertEquals(HttpStatus.BAD_REQUEST, nullTurn.getStatusCode());
        assertEquals(1, calls.get());
    }

    @Test
    void returnsAnswerEvenWhenMemorySaveFails() throws Exception {
        UserDataRepository repository = mock(UserDataRepository.class);
        when(repository.findByOwnerIdAndDataKey(4L, AiQuestionService.MEMORY_DATA_KEY))
                .thenReturn(Optional.empty());
        when(repository.save(any(UserData.class))).thenThrow(new RuntimeException("db down"));
        AiQuestionService service = new AiQuestionService(mapper,
                (uri, headers, body, timeout) -> modelOutput("답변", "새 요약"),
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        assertEquals("답변", service.ask(4L, "질문").answer());
    }

    private GeminiAiProvider.UpstreamResponse modelOutput(String answer, String summary) throws IOException {
        // Shared Gemini Interactions response fixture.
        String output = mapper.writeValueAsString(Map.of("answer", answer, "memory_summary", summary));
        return new GeminiAiProvider.UpstreamResponse(200,
                mapper.writeValueAsString(Map.of("status", "completed", "output_text", output)));
    }
}
