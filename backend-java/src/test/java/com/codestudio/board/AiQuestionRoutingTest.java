package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class AiQuestionRoutingTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private static final class StubProvider implements AiProvider {
        private final String id;
        private final String displayName;
        private final boolean configured;
        private final Function<String, Answer> handler;
        private final AtomicInteger calls = new AtomicInteger();
        private final AtomicReference<String> lastInput = new AtomicReference<>();
        private final AtomicReference<Duration> lastBudget = new AtomicReference<>();

        StubProvider(String id, String displayName, boolean configured, Function<String, Answer> handler) {
            this.id = id;
            this.displayName = displayName;
            this.configured = configured;
            this.handler = handler;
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
            return configured;
        }

        @Override
        public Answer answer(String input) {
            calls.incrementAndGet();
            lastInput.set(input);
            return handler.apply(input);
        }

        @Override
        public Answer answer(String input, Duration remainingBudget) {
            lastBudget.set(remainingBudget);
            return answer(input);
        }
    }

    private AiQuestionService service(AiRouter router, UserDataRepository repository) {
        return new AiQuestionService(router, mapper,
                new AiRateLimiter(100, 60_000L, System::currentTimeMillis), repository);
    }

    @Test
    void routesToHighestStrengthProviderAndReportsProviderAndCategory() {
        StubProvider gemini = new StubProvider("gemini", "Gemini", true,
                input -> new AiProvider.Answer("제미니 답변", ""));
        StubProvider deepseek = new StubProvider("deepseek", "DeepSeek", true,
                input -> new AiProvider.Answer("딥시크 답변", ""));
        StubProvider openai = new StubProvider("openai", "GPT", true,
                input -> new AiProvider.Answer("GPT 답변", ""));
        Map<AiCategory, Map<String, Integer>> strengths = Map.of(
                AiCategory.CODING, Map.of("gemini", 3, "deepseek", 5, "openai", 4));
        AiRouter router = new AiRouter(List.of(gemini, deepseek, openai), strengths,
                List.of("gemini", "deepseek", "openai"),
                (question, history) -> AiCategory.CODING);
        AiQuestionService service = service(router, null);

        AiQuestionService.AskResult result = service.ask(1L, "이 코드를 고쳐줘");

        assertEquals("딥시크 답변", result.answer());
        assertEquals("deepseek", result.providerId());
        assertEquals("DeepSeek", result.providerName());
        assertEquals("coding", result.category());
        assertEquals(0, gemini.calls.get());
        assertEquals(1, deepseek.calls.get());
        assertEquals(0, openai.calls.get());
    }

    @Test
    void fallsBackToNextProviderWhenPrimaryFailsAndSavesMemoryFromFallback() throws Exception {
        StubProvider gemini = new StubProvider("gemini", "Gemini", true, input -> {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Gemini 사용량 초과");
        });
        StubProvider deepseek = new StubProvider("deepseek", "DeepSeek", true,
                input -> new AiProvider.Answer("딥시크 답변", ""));
        StubProvider openai = new StubProvider("openai", "GPT", true,
                input -> new AiProvider.Answer("GPT 답변", "새 요약"));
        Map<AiCategory, Map<String, Integer>> strengths = Map.of(
                AiCategory.CURRENT_INFO, Map.of("gemini", 5, "openai", 3, "deepseek", 2));
        AiRouter router = new AiRouter(List.of(gemini, deepseek, openai), strengths,
                List.of("gemini", "deepseek", "openai"),
                (question, history) -> AiCategory.CURRENT_INFO);
        UserDataRepository repository = mock(UserDataRepository.class);
        when(repository.findByOwnerIdAndDataKey(5L, AiQuestionService.MEMORY_DATA_KEY))
                .thenReturn(Optional.empty());
        AiQuestionService service = service(router, repository);

        AiQuestionService.AskResult result = service.ask(5L, "오늘 날씨 알려줘");

        assertEquals("GPT 답변", result.answer());
        assertEquals("openai", result.providerId());
        assertEquals("GPT", result.providerName());
        assertEquals("current_info", result.category());
        assertEquals(1, gemini.calls.get());
        assertEquals(0, deepseek.calls.get());
        assertEquals(1, openai.calls.get());
        assertTrue(openai.lastInput.get().contains("오늘 날씨 알려줘"));

        ArgumentCaptor<UserData> saved = ArgumentCaptor.forClass(UserData.class);
        verify(repository).save(saved.capture());
        assertEquals(AiQuestionService.MEMORY_DATA_KEY, saved.getValue().getDataKey());
        assertTrue(saved.getValue().getPayload().contains("새 요약"));
    }

    @Test
    void throwsLastProviderErrorWhenAllCandidatesFail() {
        StubProvider gemini = new StubProvider("gemini", "Gemini", true, input -> {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "첫 번째 오류");
        });
        StubProvider openai = new StubProvider("openai", "GPT", true, input -> {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "마지막 오류");
        });
        Map<AiCategory, Map<String, Integer>> strengths = Map.of(
                AiCategory.GENERAL, Map.of("gemini", 5, "openai", 4));
        AiRouter router = new AiRouter(List.of(gemini, openai), strengths,
                List.of("gemini", "openai"),
                (question, history) -> AiCategory.GENERAL);
        AiQuestionService service = service(router, null);

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문"));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.getStatusCode());
        assertEquals("마지막 오류", error.getReason());
        assertEquals(1, gemini.calls.get());
        assertEquals(1, openai.calls.get());
    }

    @Test
    void failsBeforeClassifyingOrRateLimitingWhenNoProviderIsConfigured() {
        AtomicInteger classifications = new AtomicInteger();
        StubProvider gemini = new StubProvider("gemini", "Gemini", false,
                input -> new AiProvider.Answer("답변", ""));
        AiRouter router = new AiRouter(List.of(gemini), Map.of(), List.of("gemini"),
                (question, history) -> {
                    classifications.incrementAndGet();
                    return AiCategory.GENERAL;
                });
        AiQuestionService service = service(router, null);

        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "질문"));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, error.getStatusCode());
        assertTrue(error.getReason().contains("관리자"));
        assertEquals(0, classifications.get());
        assertEquals(0, gemini.calls.get());
    }

    @Test
    void memorySummaryIsNotSavedWhenBlank() {
        StubProvider deepseek = new StubProvider("deepseek", "DeepSeek", true,
                input -> new AiProvider.Answer("답변", "   "));
        AiRouter router = new AiRouter(List.of(deepseek), Map.of(), List.of("deepseek"),
                (question, history) -> AiCategory.GENERAL);
        UserDataRepository repository = mock(UserDataRepository.class);
        when(repository.findByOwnerIdAndDataKey(6L, AiQuestionService.MEMORY_DATA_KEY))
                .thenReturn(Optional.empty());
        AiQuestionService service = service(router, repository);

        assertEquals("답변", service.ask(6L, "질문").answer());
        verify(repository, never()).save(any(UserData.class));
    }

    @Test
    void refundsRateLimitSlotWhenProviderFailsOrReturnsEmptyAnswer() {
        AtomicInteger attempts = new AtomicInteger();
        StubProvider gemini = new StubProvider("gemini", "Gemini", true, input -> {
            if (attempts.incrementAndGet() == 1) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "일시 오류");
            }
            if (attempts.get() == 2) {
                return new AiProvider.Answer("   ", "");
            }
            return new AiProvider.Answer("재시도 답변", "");
        });
        AiRouter router = new AiRouter(List.of(gemini), Map.of(), List.of("gemini"),
                (question, history) -> AiCategory.GENERAL);
        AiQuestionService service = new AiQuestionService(router, mapper,
                new AiRateLimiter(1, 60_000L, () -> 0L), null);

        ResponseStatusException failed = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "첫 질문"));
        assertEquals(HttpStatus.BAD_GATEWAY, failed.getStatusCode());
        ResponseStatusException empty = assertThrows(ResponseStatusException.class,
                () -> service.ask(1L, "둘째 질문"));
        assertEquals(HttpStatus.BAD_GATEWAY, empty.getStatusCode());

        assertEquals("재시도 답변", service.ask(1L, "셋째 질문").answer());
        assertEquals(3, attempts.get());
    }

    @Test
    void refundsRateLimitSlotWhenRoutingProducesNoCandidatesOrThrows() {
        AiRateLimiter limiter = new AiRateLimiter(1, 60_000L, () -> 0L);
        AiRouter emptyRouter = mock(AiRouter.class);
        when(emptyRouter.hasConfiguredProvider()).thenReturn(true);
        when(emptyRouter.route(any(), any())).thenReturn(new AiRouter.Route(AiCategory.GENERAL, List.of()));
        AiQuestionService emptyService = new AiQuestionService(emptyRouter, mapper, limiter, null);

        ResponseStatusException noCandidates = assertThrows(ResponseStatusException.class,
                () -> emptyService.ask(1L, "질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, noCandidates.getStatusCode());
        ResponseStatusException noCandidatesAgain = assertThrows(ResponseStatusException.class,
                () -> emptyService.ask(1L, "질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, noCandidatesAgain.getStatusCode());
        verify(emptyRouter, times(2)).route(any(), any());

        AiRouter brokenRouter = mock(AiRouter.class);
        when(brokenRouter.hasConfiguredProvider()).thenReturn(true);
        when(brokenRouter.route(any(), any())).thenThrow(new IllegalStateException("routing failed"));
        AiQuestionService brokenService = new AiQuestionService(brokenRouter, mapper, limiter, null);

        ResponseStatusException routingFailed = assertThrows(ResponseStatusException.class,
                () -> brokenService.ask(1L, "질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, routingFailed.getStatusCode());
        ResponseStatusException routingFailedAgain = assertThrows(ResponseStatusException.class,
                () -> brokenService.ask(1L, "질문"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, routingFailedAgain.getStatusCode());
        verify(brokenRouter, times(2)).route(any(), any());
    }

    @Test
    void refundsRateLimitSlotWhenRequestIsInterrupted() {
        AtomicInteger attempts = new AtomicInteger();
        StubProvider gemini = new StubProvider("gemini", "Gemini", true, input -> {
            if (attempts.incrementAndGet() == 1) {
                Thread.currentThread().interrupt();
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "중단됨");
            }
            return new AiProvider.Answer("다시 성공", "");
        });
        AiRouter router = new AiRouter(List.of(gemini), Map.of(), List.of("gemini"),
                (question, history) -> AiCategory.GENERAL);
        AiQuestionService service = new AiQuestionService(router, mapper,
                new AiRateLimiter(1, 60_000L, () -> 0L), null);

        try {
            ResponseStatusException interrupted = assertThrows(ResponseStatusException.class,
                    () -> service.ask(1L, "질문"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, interrupted.getStatusCode());
        } finally {
            Thread.interrupted();
        }
        assertEquals("다시 성공", service.ask(1L, "질문").answer());
        assertEquals(2, attempts.get());
    }

    @Test
    void passesRemainingBudgetAfterQuestionClassification() {
        AtomicLong clock = new AtomicLong();
        StubProvider gemini = new StubProvider("gemini", "Gemini", true,
                input -> new AiProvider.Answer("답변", ""));
        AiRouter router = new AiRouter(List.of(gemini), Map.of(), List.of("gemini"),
                (question, history) -> {
                    clock.addAndGet(Duration.ofSeconds(30).toNanos());
                    return AiCategory.GENERAL;
                });
        AiQuestionService service = new AiQuestionService(router, mapper,
                new AiRateLimiter(1, 60_000L, () -> 0L), null, clock::get, Duration.ofSeconds(80));

        assertEquals("답변", service.ask(1L, "질문").answer());
        assertEquals(Duration.ofSeconds(50), gemini.lastBudget.get());
    }

    @Test
    void refundsAndTimesOutWhenBudgetIsExhaustedDuringRoutingOrBetweenProviders() {
        AtomicLong clock = new AtomicLong();
        AtomicInteger classificationCalls = new AtomicInteger();
        StubProvider gemini = new StubProvider("gemini", "Gemini", true,
                input -> new AiProvider.Answer("답변", ""));
        AiRouter routingBudgetRouter = new AiRouter(List.of(gemini), Map.of(), List.of("gemini"),
                (question, history) -> {
                    if (classificationCalls.incrementAndGet() == 1) {
                        clock.addAndGet(Duration.ofSeconds(80).toNanos());
                    }
                    return AiCategory.GENERAL;
                });
        AiQuestionService routingBudgetService = new AiQuestionService(routingBudgetRouter, mapper,
                new AiRateLimiter(1, 60_000L, () -> 0L), null, clock::get, Duration.ofSeconds(80));

        ResponseStatusException routingTimeout = assertThrows(ResponseStatusException.class,
                () -> routingBudgetService.ask(1L, "첫 질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, routingTimeout.getStatusCode());
        assertTrue(routingTimeout.getReason().contains("지연"));
        assertEquals(0, gemini.calls.get());
        assertEquals("답변", routingBudgetService.ask(1L, "둘째 질문").answer());
        assertEquals(1, gemini.calls.get());

        AtomicLong providerClock = new AtomicLong();
        AtomicInteger firstAttempts = new AtomicInteger();
        StubProvider first = new StubProvider("gemini", "Gemini", true, input -> {
            if (firstAttempts.incrementAndGet() == 1) {
                providerClock.addAndGet(Duration.ofSeconds(80).toNanos());
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "첫 제공자 오류");
            }
            return new AiProvider.Answer("재시도 성공", "");
        });
        StubProvider second = new StubProvider("deepseek", "DeepSeek", true,
                input -> new AiProvider.Answer("두 번째 제공자 답변", ""));
        Map<AiCategory, Map<String, Integer>> strengths = Map.of(
                AiCategory.GENERAL, Map.of("gemini", 5, "deepseek", 4));
        AiRouter providerBudgetRouter = new AiRouter(List.of(first, second), strengths,
                List.of("gemini", "deepseek"), (question, history) -> AiCategory.GENERAL);
        AiQuestionService providerBudgetService = new AiQuestionService(providerBudgetRouter, mapper,
                new AiRateLimiter(1, 60_000L, () -> 0L), null, providerClock::get, Duration.ofSeconds(80));

        ResponseStatusException providerTimeout = assertThrows(ResponseStatusException.class,
                () -> providerBudgetService.ask(1L, "첫 질문"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, providerTimeout.getStatusCode());
        assertTrue(providerTimeout.getReason().contains("지연"));
        assertEquals(Duration.ofSeconds(80), first.lastBudget.get());
        assertEquals(0, second.calls.get());
        assertEquals("재시도 성공", providerBudgetService.ask(1L, "둘째 질문").answer());
        assertEquals(2, firstAttempts.get());
        assertEquals(0, second.calls.get());
    }
}
