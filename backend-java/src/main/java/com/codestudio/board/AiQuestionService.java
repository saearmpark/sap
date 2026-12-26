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
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Google Gemini Interactions API로 로그인한 사용자의 질문과 후속 대화를 처리합니다.
 * API 키는 서버 환경변수에서만 읽으며 응답이나 로그에 남기지 않습니다.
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
    static final String DEFAULT_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
    static final String DEFAULT_MODEL = "gemini-3.5-flash-lite";
    static final String API_REVISION = "2026-05-20";
    static final int MAX_OUTPUT_TOKENS = 2048;
    private static final int USER_LOCK_STRIPES = 64;

    private static final String SYSTEM_INSTRUCTION =
            "당신은 사피엔스 사이트의 친절한 한국어 AI 도우미입니다. "
                    + "사용자의 질문에 정확하고 이해하기 쉽게 답하세요. "
                    + "확실하지 않은 내용은 추측하지 말고 모른다고 답하세요. "
                    + "응답은 answer와 memory_summary를 가진 JSON 객체로 작성하세요. "
                    + "memory_summary에는 기존 요약과 대화에서 앞으로 도움이 될 핵심 정보만 한국어로 최대 1200자 요약하세요. "
                    + "새 정보는 기존 정보와 합치고 사용자가 명시적으로 정정한 정보는 최신 내용으로 바꾸세요. "
                    + "일회성 질문의 세부 내용은 빼고 비밀번호, API 키, 인증 정보는 절대 요약에 넣지 마세요. "
                    + "저장할 만한 정보가 없으면 memory_summary를 빈 문자열로 두세요.";

    @FunctionalInterface
    interface Transport {
        UpstreamResponse send(URI uri, Map<String, String> headers, String body, Duration timeout)
                throws IOException, InterruptedException;
    }

    record UpstreamResponse(int status, String body) {
    }

    public record ConversationTurn(String question, String answer) {
    }

    private final ObjectMapper mapper;
    private final Transport transport;
    private final String endpoint;
    private final String apiKey;
    private final String model;
    private final Duration timeout;
    private final AiRateLimiter rateLimiter;
    private final UserDataRepository userDataRepository;
    // Bounded lock stripes serialize each account's memory read/merge/write without retaining a lock per account.
    private final ReentrantLock[] userLocks = createUserLocks();

    @Autowired
    public AiQuestionService(ObjectMapper mapper,
            @Value("${sap.ai.api-key:}") String apiKey,
            @Value("${sap.ai.model:gemini-3.5-flash-lite}") String model,
            @Value("${sap.ai.timeout-seconds:25}") long timeoutSeconds,
            UserDataRepository userDataRepository) {
        this(mapper, httpTransport(), DEFAULT_ENDPOINT, apiKey, model, configuredTimeout(timeoutSeconds),
                new AiRateLimiter(MAX_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MILLIS, System::currentTimeMillis),
                userDataRepository);
    }

    AiQuestionService(ObjectMapper mapper, Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter) {
        this(mapper, transport, endpoint, apiKey, model, timeout, rateLimiter, null);
    }

    AiQuestionService(ObjectMapper mapper, Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter, UserDataRepository userDataRepository) {
        this.mapper = mapper;
        this.transport = transport;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.timeout = timeout;
        this.rateLimiter = rateLimiter;
        this.userDataRepository = userDataRepository;
    }

    public String ask(long userId, String rawQuestion) {
        return ask(userId, rawQuestion, List.of());
    }

    public String ask(long userId, String rawQuestion, List<ConversationTurn> history) {
        ReentrantLock lock = lockForUser(userId);
        lock.lock();
        try {
            return askLocked(userId, rawQuestion, history);
        } finally {
            lock.unlock();
        }
    }

    private String askLocked(long userId, String rawQuestion, List<ConversationTurn> history) {
        String question = rawQuestion == null ? "" : rawQuestion.trim();
        if (question.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문을 입력해주세요.");
        }
        if (question.length() > MAX_QUESTION_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문은 1000자 이하로 입력해주세요.");
        }
        String previousSummary = loadMemory(userId);
        String input = buildInput(question, history, previousSummary);
        if (apiKey.isEmpty()) {
            log.warn("AI question requested but GEMINI_API_KEY is not configured.");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 문의 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        if (!rateLimiter.tryAcquire(userId)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "질문은 1분에 5번까지 보낼 수 있습니다. 잠시 후 다시 시도해주세요.");
        }

        UpstreamResponse response;
        try {
            response = transport.send(URI.create(endpoint), headers(), requestBody(input), timeout);
        } catch (HttpTimeoutException error) {
            log.warn("Gemini request timed out: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 요청이 중단되었습니다. 잠시 후 다시 시도해주세요.");
        } catch (IOException | IllegalArgumentException error) {
            log.warn("Gemini request failed: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
        }

        if (response.status() != 200) {
            throw upstreamError(response);
        }
        ModelOutput output = extractModelOutput(response.body());
        if (output.answer().isEmpty()) {
            log.warn("Gemini response did not contain an answer.");
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 답변을 만들지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
        }
        if (!output.memorySummary().isBlank()) {
            saveMemory(userId, output.memorySummary());
        }
        return output.answer();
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
            log.warn("Could not save AI memory: {}", error.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 요약을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.");
        }
    }

    private String limitCodePoints(String value, int maxCodePoints) {
        int count = value.codePointCount(0, value.length());
        if (count <= maxCodePoints) {
            return value;
        }
        return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
    }

    private record ModelOutput(String answer, String memorySummary) {
    }

    private ModelOutput extractModelOutput(String responseBody) {
        String outputText = extractAnswer(responseBody);
        if (outputText.isBlank()) {
            return new ModelOutput("", "");
        }
        try {
            JsonNode root = mapper.readTree(outputText);
            String answer = root.path("answer").asText("").trim();
            if (!answer.isBlank()) {
                return new ModelOutput(answer, root.path("memory_summary").asText("").trim());
            }
        } catch (IOException ignored) {
            // Keep compatibility with plain-text responses and older test fixtures.
        }
        return new ModelOutput(outputText, "");
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("x-goog-api-key", apiKey);
        headers.put("Api-Revision", API_REVISION);
        return headers;
    }

    private String requestBody(String question) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("input", question);
        body.put("system_instruction", SYSTEM_INSTRUCTION);
        body.put("store", false);
        body.putObject("generation_config").put("max_output_tokens", MAX_OUTPUT_TOKENS);
        ObjectNode format = body.putObject("response_format");
        format.put("type", "text");
        format.put("mime_type", "application/json");
        ObjectNode schema = format.putObject("schema");
        schema.put("type", "object");
        ObjectNode properties = schema.putObject("properties");
        properties.putObject("answer").put("type", "string");
        properties.putObject("memory_summary").put("type", "string");
        schema.putArray("required").add("answer").add("memory_summary");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI request.", error);
        }
    }

    String extractAnswer(String responseBody) {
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
            StringBuilder answer = new StringBuilder();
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
                        if (answer.length() > 0) {
                            answer.append('\n');
                        }
                        answer.append(text.trim());
                    }
                }
            }
            return answer.toString().trim();
        } catch (IOException error) {
            log.warn("Could not parse Gemini response: {}", error.getClass().getSimpleName());
            return "";
        }
    }

    private ResponseStatusException upstreamError(UpstreamResponse response) {
        int status = response.status();
        log.warn("Gemini request failed with HTTP {} ({})", status, errorCode(response.body()));
        return switch (status) {
            case 400 -> new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 질문을 처리하지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
            case 401, 403 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 서비스 인증에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 404 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 모델 설정에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "AI 사용량이 잠시 초과되었습니다. 잠시 후 다시 시도해주세요.");
            default -> status >= 500
                    ? new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해주세요.")
                    : new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.");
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
        long seconds = timeoutSeconds <= 0 ? 25 : Math.min(timeoutSeconds, 60);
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
