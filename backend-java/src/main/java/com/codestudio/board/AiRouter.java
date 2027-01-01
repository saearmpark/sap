package com.codestudio.board;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 질문을 분류한 뒤 카테고리별 강점 점수가 가장 높은 AI 제공자를 고릅니다.
 * API 키가 설정되지 않은 제공자는 후보에서 빠지고, 동점이면 fallback 순서를 따릅니다.
 * 후보 목록 전체를 돌려주므로 서비스는 앞선 제공자가 실패하면 다음 제공자로 넘어갈 수 있습니다.
 */
@Component
public class AiRouter {

    private static final Logger log = LoggerFactory.getLogger(AiRouter.class);

    static final String FALLBACK_ORDER_PROPERTY = "sap.ai.router.fallback-order";
    static final String STRENGTHS_PREFIX = "sap.ai.router.strengths.";
    static final List<String> DEFAULT_FALLBACK_ORDER = List.of("gemini", "deepseek", "openai");
    static final Map<AiCategory, String> DEFAULT_STRENGTHS = Map.of(
            AiCategory.CURRENT_INFO, "gemini:5,openai:3,deepseek:2",
            AiCategory.LONG_DOCUMENT, "gemini:5,openai:4,deepseek:3",
            AiCategory.CODING, "deepseek:5,openai:4,gemini:3",
            AiCategory.REASONING, "deepseek:5,openai:4,gemini:4",
            AiCategory.WRITING, "openai:5,gemini:4,deepseek:3",
            AiCategory.GENERAL, "gemini:5,deepseek:4,openai:4");

    private final Map<String, AiProvider> providersById;
    private final Map<AiCategory, Map<String, Integer>> strengths;
    private final List<String> fallbackOrder;
    private final QuestionClassifier classifier;

    @Autowired
    public AiRouter(Environment environment, List<AiProvider> providers, QuestionClassifier classifier) {
        this(providers, parseStrengths(environment), parseFallbackOrder(environment), classifier);
    }

    AiRouter(List<AiProvider> providers, Map<AiCategory, Map<String, Integer>> strengths,
            List<String> fallbackOrder, QuestionClassifier classifier) {
        Map<String, AiProvider> byId = new LinkedHashMap<>();
        if (providers != null) {
            for (AiProvider provider : providers) {
                if (provider != null && provider.id() != null) {
                    byId.putIfAbsent(provider.id(), provider);
                }
            }
        }
        this.providersById = Collections.unmodifiableMap(byId);

        Map<AiCategory, Map<String, Integer>> copiedStrengths = new EnumMap<>(AiCategory.class);
        if (strengths != null) {
            for (Map.Entry<AiCategory, Map<String, Integer>> entry : strengths.entrySet()) {
                if (entry.getKey() != null && entry.getValue() != null) {
                    copiedStrengths.put(entry.getKey(), Collections.unmodifiableMap(
                            new LinkedHashMap<>(entry.getValue())));
                }
            }
        }
        this.strengths = copiedStrengths;
        this.fallbackOrder = fallbackOrder == null ? List.of() : List.copyOf(fallbackOrder);
        this.classifier = classifier == null
                ? (question, history) -> AiCategory.GENERAL
                : classifier;
    }

    public boolean hasConfiguredProvider() {
        for (AiProvider provider : providersById.values()) {
            if (provider.isConfigured()) {
                return true;
            }
        }
        return false;
    }

    public record Route(AiCategory category, List<AiProvider> candidates) {
    }

    public Route route(String question, List<AiQuestionService.ConversationTurn> history) {
        List<AiProvider> configured = new ArrayList<>();
        for (AiProvider provider : providersById.values()) {
            if (provider.isConfigured()) {
                configured.add(provider);
            }
        }
        if (configured.isEmpty()) {
            return new Route(AiCategory.GENERAL, List.of());
        }

        AiCategory category;
        try {
            category = classifier.classify(question, history);
        } catch (RuntimeException error) {
            log.warn("Question classification failed ({}); using the general category.",
                    error.getClass().getSimpleName());
            category = null;
        }
        if (category == null) {
            category = AiCategory.GENERAL;
        }

        Map<String, Integer> categoryStrengths = strengths.getOrDefault(category, Map.of());
        configured.sort((left, right) -> {
            int byScore = Integer.compare(
                    categoryStrengths.getOrDefault(right.id(), 0),
                    categoryStrengths.getOrDefault(left.id(), 0));
            if (byScore != 0) {
                return byScore;
            }
            int byOrder = Integer.compare(fallbackIndex(left.id()), fallbackIndex(right.id()));
            if (byOrder != 0) {
                return byOrder;
            }
            return left.id().compareTo(right.id());
        });
        return new Route(category, List.copyOf(configured));
    }

    private int fallbackIndex(String providerId) {
        int index = fallbackOrder.indexOf(providerId);
        return index >= 0 ? index : fallbackOrder.size();
    }

    static List<String> parseFallbackOrder(Environment environment) {
        String raw = environment.getProperty(FALLBACK_ORDER_PROPERTY);
        if (raw == null || raw.isBlank()) {
            return DEFAULT_FALLBACK_ORDER;
        }
        List<String> order = new ArrayList<>();
        for (String part : raw.split(",")) {
            String value = part.trim();
            if (!value.isEmpty() && !order.contains(value)) {
                order.add(value);
            }
        }
        return order.isEmpty() ? DEFAULT_FALLBACK_ORDER : List.copyOf(order);
    }

    static Map<AiCategory, Map<String, Integer>> parseStrengths(Environment environment) {
        Map<AiCategory, Map<String, Integer>> result = new EnumMap<>(AiCategory.class);
        for (AiCategory category : AiCategory.values()) {
            String raw = environment.getProperty(STRENGTHS_PREFIX + category.id());
            if (raw == null || raw.isBlank()) {
                raw = DEFAULT_STRENGTHS.getOrDefault(category, "");
            }
            result.put(category, parseStrength(raw));
        }
        return result;
    }

    static Map<String, Integer> parseStrength(String raw) {
        Map<String, Integer> scores = new LinkedHashMap<>();
        if (raw == null) {
            return scores;
        }
        for (String part : raw.split(",")) {
            String[] pair = part.split(":", 2);
            if (pair.length != 2) {
                continue;
            }
            String providerId = pair[0].trim();
            if (providerId.isEmpty()) {
                continue;
            }
            try {
                int score = Integer.parseInt(pair[1].trim());
                scores.put(providerId, Math.max(0, Math.min(score, 10)));
            } catch (NumberFormatException ignored) {
                // Ignore malformed strength entries and keep the remaining scores.
            }
        }
        return scores;
    }
}
