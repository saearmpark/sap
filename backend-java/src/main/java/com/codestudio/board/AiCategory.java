package com.codestudio.board;

import java.util.Optional;

/**
 * AI 문의 라우팅에 사용하는 질문 분류입니다.
 */
public enum AiCategory {
    CURRENT_INFO("current_info"),
    LONG_DOCUMENT("long_document"),
    CODING("coding"),
    REASONING("reasoning"),
    WRITING("writing"),
    GENERAL("general");

    private final String id;

    AiCategory(String id) {
        this.id = id;
    }

    public String id() {
        return id;
    }

    public static Optional<AiCategory> fromId(String raw) {
        if (raw == null) {
            return Optional.empty();
        }
        String value = raw.trim().toLowerCase();
        for (AiCategory category : values()) {
            if (category.id.equals(value)) {
                return Optional.of(category);
            }
        }
        return Optional.empty();
    }
}
