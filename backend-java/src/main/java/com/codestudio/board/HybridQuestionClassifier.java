package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 질문을 AI 라우팅용 카테고리로 분류합니다.
 * 키워드가 뚜렷하면 외부 호출 없이 분류하고, 애매하면 Gemini 초소형 분류 요청을 시도한 뒤
 * 실패하거나 키가 없으면 키워드 결과로 대체합니다.
 */
@Component
public class HybridQuestionClassifier implements QuestionClassifier {

    private static final Logger log = LoggerFactory.getLogger(HybridQuestionClassifier.class);

    static final String DEFAULT_CLASSIFIER_MODEL = "gemini-3.5-flash-lite";
    static final Duration CLASSIFIER_TIMEOUT = Duration.ofSeconds(8);
    static final int MAX_OUTPUT_TOKENS = 64;
    static final int CONFIDENT_KEYWORD_SCORE = 2;
    static final int MAX_CLASSIFIER_INPUT_QUESTION = 500;
    static final int MAX_CLASSIFIER_HISTORY_QUESTION = 300;

    static final String CLASSIFIER_INSTRUCTION =
            "당신은 질문 라우터입니다. 사용자의 질문(과 최근 대화)을 읽고 아래 카테고리 중 가장 알맞은 하나를 고르세요. "
                    + "current_info: 최신 뉴스·날씨·환율·주가·실시간 정보·최근 동향. "
                    + "long_document: 문서·논문·긴 글의 요약과 정리. "
                    + "coding: 프로그래밍·코드·디버깅·기술 구현. "
                    + "reasoning: 수학·계산·논리·추론·분석. "
                    + "writing: 글쓰기·번역·교정·창작. "
                    + "general: 그 밖의 일반 상식·대화. "
                    + "응답은 category 필드 하나만 가진 JSON 객체로 작성하세요.";

    private static final Map<AiCategory, List<String>> KEYWORDS = buildKeywords();

    private final ObjectMapper mapper;
    private final GeminiAiProvider.Transport transport;
    private final String endpoint;
    private final String apiKey;
    private final String model;
    private final Duration timeout;

    @Autowired
    public HybridQuestionClassifier(ObjectMapper mapper,
            @Value("${sap.ai.api-key:}") String apiKey,
            @Value("${sap.ai.router.classifier-model:gemini-3.5-flash-lite}") String model) {
        this(mapper, GeminiAiProvider.httpTransport(), GeminiAiProvider.DEFAULT_ENDPOINT, apiKey, model,
                CLASSIFIER_TIMEOUT);
    }

    HybridQuestionClassifier(ObjectMapper mapper, GeminiAiProvider.Transport transport, String endpoint,
            String apiKey, String model, Duration timeout) {
        this.mapper = mapper;
        this.transport = transport;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_CLASSIFIER_MODEL : model.trim();
        this.timeout = timeout;
    }

    @Override
    public AiCategory classify(String question, List<AiQuestionService.ConversationTurn> history) {
        Heuristic heuristic = keywordHeuristic(question);
        if (heuristic.score() >= CONFIDENT_KEYWORD_SCORE) {
            return heuristic.category();
        }
        AiCategory llmCategory = classifyWithLlm(question, history);
        return llmCategory != null ? llmCategory : heuristic.category();
    }

    record Heuristic(AiCategory category, int score) {
    }

    Heuristic keywordHeuristic(String question) {
        String lowered = question == null ? "" : question.toLowerCase(Locale.ROOT);
        AiCategory best = AiCategory.GENERAL;
        int bestScore = 0;
        for (AiCategory category : List.of(AiCategory.CURRENT_INFO, AiCategory.LONG_DOCUMENT,
                AiCategory.CODING, AiCategory.REASONING, AiCategory.WRITING)) {
            int score = 0;
            for (String keyword : KEYWORDS.getOrDefault(category, List.of())) {
                if (lowered.contains(keyword)) {
                    score++;
                }
            }
            if (score > bestScore) {
                best = category;
                bestScore = score;
            }
        }
        return new Heuristic(best, bestScore);
    }

    private AiCategory classifyWithLlm(String question, List<AiQuestionService.ConversationTurn> history) {
        if (apiKey.isEmpty()) {
            return null;
        }
        try {
            GeminiAiProvider.UpstreamResponse response = transport.send(URI.create(endpoint), headers(),
                    requestBody(question, history), timeout);
            if (response.status() != 200) {
                log.info("AI question classifier returned HTTP {}; using keyword routing.", response.status());
                return null;
            }
            String outputText = GeminiAiProvider.extractOutputText(mapper, response.body());
            if (outputText.isBlank()) {
                return null;
            }
            JsonNode root = mapper.readTree(outputText);
            return AiCategory.fromId(root.path("category").asText("")).orElse(null);
        } catch (HttpTimeoutException error) {
            log.info("AI question classifier timed out; using keyword routing.");
            return null;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        } catch (IOException | RuntimeException error) {
            log.info("AI question classifier failed ({}); using keyword routing.",
                    error.getClass().getSimpleName());
            return null;
        }
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("x-goog-api-key", apiKey);
        headers.put("Api-Revision", GeminiAiProvider.API_REVISION);
        return headers;
    }

    private String requestBody(String question, List<AiQuestionService.ConversationTurn> history) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("input", classifierInput(question, history));
        body.put("system_instruction", CLASSIFIER_INSTRUCTION);
        body.put("store", false);
        body.putObject("generation_config").put("max_output_tokens", MAX_OUTPUT_TOKENS);
        ObjectNode format = body.putObject("response_format");
        format.put("type", "text");
        format.put("mime_type", "application/json");
        ObjectNode schema = format.putObject("schema");
        schema.put("type", "object");
        schema.putObject("properties").putObject("category").put("type", "string");
        schema.putArray("required").add("category");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI classifier request.", error);
        }
    }

    private String classifierInput(String question, List<AiQuestionService.ConversationTurn> history) {
        StringBuilder input = new StringBuilder();
        if (history != null && !history.isEmpty()) {
            AiQuestionService.ConversationTurn last = history.get(history.size() - 1);
            if (last != null && last.question() != null && !last.question().isBlank()) {
                input.append("최근 질문: ")
                        .append(truncate(last.question().trim(), MAX_CLASSIFIER_HISTORY_QUESTION))
                        .append('\n');
            }
        }
        input.append("현재 질문: ")
                .append(truncate(question == null ? "" : question.trim(), MAX_CLASSIFIER_INPUT_QUESTION));
        return input.toString();
    }

    private static String truncate(String value, int maxCodePoints) {
        int count = value.codePointCount(0, value.length());
        if (count <= maxCodePoints) {
            return value;
        }
        return value.substring(0, value.offsetByCodePoints(0, maxCodePoints));
    }

    private static Map<AiCategory, List<String>> buildKeywords() {
        Map<AiCategory, List<String>> keywords = new LinkedHashMap<>();
        keywords.put(AiCategory.CURRENT_INFO, List.of(
                "최신", "최근 소식", "뉴스", "날씨", "기온", "환율", "주가", "시세", "비트코인",
                "실시간", "오늘", "현재", "지금", "출시", "트렌드", "동향", "검색해", "알아봐",
                "2025", "2026", "2027", "news", "weather", "today", "latest", "current",
                "stock", "price", "exchange rate"));
        keywords.put(AiCategory.LONG_DOCUMENT, List.of(
                "요약", "정리해", "문서", "논문", "pdf", "전문", "긴 글", "이 글", "아래 글",
                "위 글", "핵심만", "내용을 정리", "summary", "summarize", "document", "article"));
        keywords.put(AiCategory.CODING, List.of(
                "코드", "코딩", "프로그래밍", "프로그램", "자바", "스프링", "파이썬", "자바스크립트",
                "함수", "클래스", "버그", "디버그", "디버깅", "에러", "오류", "예외", "컴파일",
                "리팩터", "리팩토링", "알고리즘", "테스트", "sql", "html", "css", "api", "git",
                "커밋", "code", "coding", "bug", "debug", "error", "exception", "function",
                "java", "python", "javascript", "spring"));
        keywords.put(AiCategory.REASONING, List.of(
                "계산", "수학", "방정식", "증명", "확률", "통계", "논리", "추론", "퍼즐",
                "수수께끼", "최적화", "경우의 수", "비교 분석", "분석해", "math", "calculate",
                "probability", "logic", "reasoning"));
        keywords.put(AiCategory.WRITING, List.of(
                "글쓰기", "작성", "써줘", "써 줘", "초안", "편지", "이메일", "메일", "번역",
                "영어로", "베트남어로", "한국어로", "일본어로", "문장", "첨삭", "교정", "교열",
                "제목", "블로그", "소설", "시를 써", "카피", "translate", "translation",
                "rewrite", "email", "draft"));
        return keywords;
    }
}
