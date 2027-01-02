package com.codestudio.board;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.LongSupplier;

/**
 * AI 문의의 질문 검증, 분당 횟수 제한, 대화 문맥과 계정 요약을 관리하고
 * {@link AiRouter}가 고른 AI 제공자에게 답변을 요청합니다.
 * 앞선 제공자가 실패하면 다음 순위 제공자로 자동으로 넘어갑니다.
 */
@Service
public class AiQuestionService {

    private static final Logger log = LoggerFactory.getLogger(AiQuestionService.class);

    static final int MAX_QUESTION_LENGTH = 1000;
    static final int MAX_CONTEXT_TURNS = 5;
    static final int MAX_CONTEXT_ANSWER_LENGTH = 12_000;
    static final int MAX_MEMORY_SUMMARY_LENGTH = 1200;
    static final int MAX_REQUESTS_PER_WINDOW = 5;
    static final long RATE_LIMIT_WINDOW_MILLIS = 60_000L;
    static final String MEMORY_DATA_KEY = "ai-memory";
    static final Duration TOTAL_REQUEST_BUDGET = Duration.ofSeconds(80);
    private static final int USER_LOCK_STRIPES = 64;

    public record ConversationTurn(String question, String answer) {
    }

    public record AskResult(String answer, String providerId, String providerName, String category) {
    }

    private final AiRouter router;
    private final ObjectMapper mapper;
    private final AiRateLimiter rateLimiter;
    private final UserDataRepository userDataRepository;
    private final LongSupplier nanoClock;
    private final Duration requestBudget;
    // Bounded lock stripes serialize each account's memory read/merge/write without retaining a lock per account.
    private final ReentrantLock[] userLocks = createUserLocks();

    @Autowired
    public AiQuestionService(AiRouter router, ObjectMapper mapper, UserDataRepository userDataRepository) {
        this(router, mapper,
                new AiRateLimiter(MAX_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MILLIS, System::currentTimeMillis),
                userDataRepository);
    }

    AiQuestionService(AiRouter router, ObjectMapper mapper, AiRateLimiter rateLimiter,
            UserDataRepository userDataRepository) {
        this(router, mapper, rateLimiter, userDataRepository, System::nanoTime, TOTAL_REQUEST_BUDGET);
    }

    AiQuestionService(AiRouter router, ObjectMapper mapper, AiRateLimiter rateLimiter,
            UserDataRepository userDataRepository, LongSupplier nanoClock, Duration requestBudget) {
        this.router = router;
        this.mapper = mapper;
        this.rateLimiter = rateLimiter;
        this.userDataRepository = userDataRepository;
        this.nanoClock = nanoClock == null ? System::nanoTime : nanoClock;
        this.requestBudget = requestBudget == null ? TOTAL_REQUEST_BUDGET : requestBudget;
    }

    AiQuestionService(ObjectMapper mapper, GeminiAiProvider.Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter) {
        this(mapper, transport, endpoint, apiKey, model, timeout, rateLimiter, null);
    }

    AiQuestionService(ObjectMapper mapper, GeminiAiProvider.Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter, UserDataRepository userDataRepository) {
        this(singleGeminiRouter(mapper, transport, endpoint, apiKey, model, timeout),
                mapper, rateLimiter, userDataRepository);
    }

    AiQuestionService(ObjectMapper mapper, GeminiAiProvider.Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter, UserDataRepository userDataRepository,
            LongSupplier nanoClock, Duration requestBudget) {
        this(singleGeminiRouter(mapper, transport, endpoint, apiKey, model, timeout),
                mapper, rateLimiter, userDataRepository, nanoClock, requestBudget);
    }

    private static AiRouter singleGeminiRouter(ObjectMapper mapper, GeminiAiProvider.Transport transport,
            String endpoint, String apiKey, String model, Duration timeout) {
        GeminiAiProvider provider = new GeminiAiProvider(mapper, transport, endpoint, apiKey, model, timeout);
        return new AiRouter(List.of(provider), Map.of(), List.of("gemini"),
                (question, history) -> AiCategory.GENERAL);
    }

    public AskResult ask(long userId, String rawQuestion) {
        return ask(userId, rawQuestion, List.of());
    }

    public AskResult ask(long userId, String rawQuestion, List<ConversationTurn> history) {
        ReentrantLock lock = lockForUser(userId);
        lock.lock();
        try {
            return askLocked(userId, rawQuestion, history);
        } finally {
            lock.unlock();
        }
    }

    private AskResult askLocked(long userId, String rawQuestion, List<ConversationTurn> history) {
        String question = rawQuestion == null ? "" : rawQuestion.trim();
        if (question.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문을 입력해주세요.");
        }
        if (question.length() > MAX_QUESTION_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문은 1000자 이하로 입력해주세요.");
        }
        String previousSummary = loadMemory(userId);
        String input = buildInput(question, history, previousSummary);
        if (!router.hasConfiguredProvider()) {
            log.warn("AI question requested but no AI provider is configured.");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        long ticket = rateLimiter.tryAcquireTicket(userId);
        if (ticket < 0) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "질문은 1분에 5번까지 보낼 수 있습니다. 잠시 후 다시 시도해주세요.");
        }

        boolean answered = false;
        try {
            long startedAtNanos = nanoClock.getAsLong();
            AiRouter.Route route;
            try {
                route = router.route(question, history);
            } catch (ResponseStatusException error) {
                throw error;
            } catch (RuntimeException error) {
                log.warn("AI question routing failed ({}).", error.getClass().getSimpleName());
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
            }
            List<AiProvider> candidates = route == null || route.candidates() == null
                    ? List.of() : route.candidates();
            if (candidates.isEmpty()) {
                log.warn("AI question routing produced no candidates.");
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                        "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
            }

            ResponseStatusException lastError = null;
            for (AiProvider provider : candidates) {
                Duration remaining = remainingBudget(startedAtNanos);
                if (remaining.isZero() || remaining.isNegative()) {
                    log.warn("AI request time budget exhausted before provider {}.", provider.id());
                    lastError = timeoutError();
                    break;
                }
                try {
                    AiProvider.Answer output = provider.answer(input, remaining);
                    String answer = output.answer() == null ? "" : output.answer().trim();
                    if (answer.isEmpty()) {
                        lastError = new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                                "AI가 답변을 만들지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
                        log.warn("AI provider {} returned an empty answer.", provider.id());
                        continue;
                    }
                    if (output.memorySummary() != null && !output.memorySummary().isBlank()) {
                        saveMemory(userId, output.memorySummary());
                    }
                    AskResult result = new AskResult(answer, provider.id(), provider.displayName(),
                            route.category().id());
                    answered = true;
                    return result;
                } catch (ResponseStatusException error) {
                    lastError = error;
                    log.warn("AI provider {} failed with HTTP {}.",
                            provider.id(), error.getStatusCode().value());
                    if (Thread.currentThread().isInterrupted()) {
                        throw error;
                    }
                } catch (RuntimeException error) {
                    lastError = new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
                    log.warn("AI provider {} failed ({}).", provider.id(), error.getClass().getSimpleName());
                    if (Thread.currentThread().isInterrupted()) {
                        throw lastError;
                    }
                }
            }
            if (lastError != null) {
                throw lastError;
            }
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        } finally {
            if (!answered) {
                rateLimiter.refund(userId, ticket);
            }
        }
    }

    private Duration remainingBudget(long startedAtNanos) {
        long elapsedNanos = Math.max(0L, nanoClock.getAsLong() - startedAtNanos);
        return requestBudget.minusNanos(elapsedNanos);
    }

    private static ResponseStatusException timeoutError() {
        return new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
    }

    public void clearMemory(long userId) {
        if (userDataRepository == null) {
            return;
        }
        ReentrantLock lock = lockForUser(userId);
        lock.lock();
        try {
            userDataRepository.deleteByOwnerIdAndDataKey(userId, MEMORY_DATA_KEY);
        } catch (RuntimeException error) {
            log.warn("Could not clear AI memory: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "저장된 AI 요약을 지우지 못했습니다. 잠시 후 다시 시도해주세요.");
        } finally {
            lock.unlock();
        }
    }

    private ReentrantLock lockForUser(long userId) {
        return userLocks[Math.floorMod(Long.hashCode(userId), userLocks.length)];
    }

    private static ReentrantLock[] createUserLocks() {
        ReentrantLock[] locks = new ReentrantLock[USER_LOCK_STRIPES];
        for (int index = 0; index < locks.length; index++) {
            locks[index] = new ReentrantLock();
        }
        return locks;
    }

    private String buildInput(String question, List<ConversationTurn> history, String memorySummary) {
        if (history != null && history.size() > MAX_CONTEXT_TURNS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "이전 대화는 최근 5개까지만 보낼 수 있습니다.");
        }
        boolean hasHistory = history != null && !history.isEmpty();
        if (!hasHistory && (memorySummary == null || memorySummary.isBlank())) {
            return question;
        }

        StringBuilder input = new StringBuilder();
        if (memorySummary != null && !memorySummary.isBlank()) {
            input.append("기존 계정 요약(새 정보와 합쳐 최신 상태로 유지):\n")
                    .append(memorySummary.trim()).append("\n\n");
        }
        if (hasHistory) {
            int start = Math.max(0, history.size() - MAX_CONTEXT_TURNS);
            input.append("최근 대화 내용:\n");
            for (int index = start; index < history.size(); index++) {
                ConversationTurn turn = history.get(index);
                if (turn == null || turn.question() == null || turn.answer() == null) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이전 대화 내용이 올바르지 않습니다.");
                }
                String previousQuestion = turn.question().trim();
                String previousAnswer = turn.answer().trim();
                if (previousQuestion.isEmpty() || previousAnswer.isEmpty()
                        || previousQuestion.length() > MAX_QUESTION_LENGTH
                        || previousAnswer.length() > MAX_CONTEXT_ANSWER_LENGTH) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "이전 대화 내용이 올바르지 않습니다.");
                }
                input.append("\n사용자: ").append(previousQuestion)
                        .append("\nAI: ").append(previousAnswer).append('\n');
            }
        }
        return input.append("\n현재 질문: ").append(question).toString();
    }

    private String loadMemory(long userId) {
        if (userDataRepository == null) {
            return "";
        }
        try {
            return userDataRepository.findByOwnerIdAndDataKey(userId, MEMORY_DATA_KEY)
                    .map(UserData::getPayload)
                    .map(this::summaryFromPayload)
                    .orElse("");
        } catch (RuntimeException error) {
            log.warn("Could not load AI memory: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "저장된 AI 요약을 읽지 못했습니다. 잠시 후 다시 시도해주세요.");
        }
    }

    private String summaryFromPayload(String payload) {
        try {
            String summary = mapper.readTree(payload).path("summary").asText("").trim();
            return limitCodePoints(summary, MAX_MEMORY_SUMMARY_LENGTH);
        } catch (IOException error) {
            return "";
        }
    }

    private void saveMemory(long userId, String rawSummary) {
        if (userDataRepository == null) {
            return;
        }
        String summary = limitCodePoints(rawSummary.trim(), MAX_MEMORY_SUMMARY_LENGTH);
        if (summary.isBlank()) {
            return;
        }
        try {
            long updatedAt = System.currentTimeMillis();
            String payload = mapper.writeValueAsString(Map.of("summary", summary));
            UserData row = userDataRepository.findByOwnerIdAndDataKey(userId, MEMORY_DATA_KEY)
                    .orElseGet(() -> new UserData(userId, MEMORY_DATA_KEY, payload, updatedAt));
            row.update(payload, updatedAt);
            userDataRepository.save(row);
        } catch (IOException | RuntimeException error) {
            // The answer is already available, so keep it even if refreshing the summary fails.
            log.warn("Could not save AI memory: {}", error.getClass().getSimpleName());
        }
    }

    private String limitCodePoints(String value, int maxCodePoints) {
        int count = value.codePointCount(0, value.length());
        if (count <= maxCodePoints) {
            return value;
        }
        return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
    }
}
