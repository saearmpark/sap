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
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AiQuestionServiceTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private final ObjectMapper mapper = new ObjectMapper();

    private AiQuestionService service(AiQuestionService.Transport transport, String apiKey) {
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
            return new AiQuestionService.UpstreamResponse(200, """
                    {"id":"v1_test","status":"completed","steps":[
                      {"type":"model_output","content":[
                        {"type":"thought","text":"숨김"},
                        {"type":"text","text":"첫째 문단"},
                        {"type":"text","text":"둘째 문단"}
                      ]}
                    ]}
                    """);
        }, "secret-api-key");

        String answer = service.ask(7L, "  하노이 날씨는?  ");

        assertEquals("첫째 문단\n둘째 문단", answer);
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("application/json", headers.get().get("Content-Type"));
        assertEquals("secret-api-key", headers.get().get("x-goog-api-key"));
        assertEquals(AiQuestionService.API_REVISION, headers.get().get("Api-Revision"));
        assertEquals(Duration.ofSeconds(12), timeout.get());
        assertFalse(body.get().contains("secret-api-key"));

        JsonNode requestJson = mapper.readTree(body.get());
        assertEquals("test-model", requestJson.path("model").asText());
        assertEquals("하노이 날씨는?", requestJson.path("input").asText());
        assertFalse(requestJson.path("system_instruction").asText().isBlank());
        assertFalse(requestJson.path("store").asBoolean(true));
        assertEquals(AiQuestionService.MAX_OUTPUT_TOKENS,
                requestJson.path("generation_config").path("max_output_tokens").asInt());
    }

    @Test
    void acceptsTopLevelOutputText() {
        AiQuestionService service = service(
                (u, h, b, t) -> new AiQuestionService.UpstreamResponse(200,
                        "{\"status\":\"completed\",\"output_text\":\"안녕하세요\"}"),
                "api-key");
        assertEquals("안녕하세요", service.ask(1L, "인사해줘"));
    }

    @Test
    void validatesQuestionBeforeCallingGemini() {
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new AiQuestionService.UpstreamResponse(200, "{\"output_text\":\"ok\"}");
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

        assertEquals("ok", service.ask(1L, "가".repeat(AiQuestionService.MAX_QUESTION_LENGTH)));
        assertEquals(1, calls.get());
    }

    @Test
    void failsFriendlyWhenApiKeyIsMissing() {
        AtomicInteger calls = new AtomicInteger();
        AiQuestionService service = service((uri, headers, body, timeout) -> {
            calls.incrementAndGet();
            return new AiQuestionService.UpstreamResponse(200, "{\"output_text\":\"ok\"}");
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
                    (uri, headers, body, timeout) -> new AiQuestionService.UpstreamResponse(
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
                    (uri, headers, requestBody, timeout) -> new AiQuestionService.UpstreamResponse(200, body),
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
                    return new AiQuestionService.UpstreamResponse(200, "{\"output_text\":\"답변\"}");
                },
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(AiQuestionService.MAX_REQUESTS_PER_WINDOW,
                        AiQuestionService.RATE_LIMIT_WINDOW_MILLIS, now::get));

        for (int index = 0; index < AiQuestionService.MAX_REQUESTS_PER_WINDOW; index++) {
            assertEquals("답변", service.ask(1L, "질문 " + index));
        }
        ResponseStatusException limited = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문이 너무 많아요"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, limited.getStatusCode());
        assertTrue(limited.getReason().contains("1분"));
        assertTrue(limited.getReason().contains("5번"));
        assertEquals(AiQuestionService.MAX_REQUESTS_PER_WINDOW, calls.get());

        assertEquals("답변", service.ask(2L, "다른 사용자 질문"));
        assertEquals(AiQuestionService.MAX_REQUESTS_PER_WINDOW + 1, calls.get());

        now.addAndGet(AiQuestionService.RATE_LIMIT_WINDOW_MILLIS);
        assertEquals("답변", service.ask(1L, "창이 지난 질문"));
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

        assertEquals("첫 답변", service.ask(9L, "자바를 공부합니다"));
        assertEquals("다음 답변", service.ask(9L, "스프링 질문", List.of(
                new AiQuestionService.ConversationTurn("자바를 공부합니다", "첫 답변"))));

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
                (uri, headers, body, timeout) -> new AiQuestionService.UpstreamResponse(200, "{}"),
                ENDPOINT, "api-key", "test-model", Duration.ofSeconds(12),
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);

        service.clearMemory(27L);

        verify(repository).deleteByOwnerIdAndDataKey(27L, AiQuestionService.MEMORY_DATA_KEY);
    }

    private AiQuestionService.UpstreamResponse modelOutput(String answer, String summary) throws IOException {
        String output = mapper.writeValueAsString(Map.of("answer", answer, "memory_summary", summary));
        return new AiQuestionService.UpstreamResponse(200,
                mapper.writeValueAsString(Map.of("status", "completed", "output_text", output)));
    }
}
