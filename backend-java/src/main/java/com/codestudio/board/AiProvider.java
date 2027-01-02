package com.codestudio.board;

import java.time.Duration;

/**
 * AI 문의에 답할 수 있는 외부 AI 제공자입니다.
 * API 키가 없는 제공자는 {@link #isConfigured()}가 false가 되어 라우팅 대상에서 빠집니다.
 */
public interface AiProvider {

    int MAX_OUTPUT_TOKENS = 2048;

    String SYSTEM_INSTRUCTION =
            "당신은 사피엔스 사이트의 친절한 한국어 AI 도우미입니다. "
                    + "사용자의 질문에 정확하고 이해하기 쉽게 답하세요. "
                    + "확실하지 않은 내용은 추측하지 말고 모른다고 답하세요. "
                    + "응답은 answer와 memory_summary를 가진 JSON 객체로 작성하세요. "
                    + "memory_summary에는 기존 요약과 대화에서 앞으로 도움이 될 핵심 정보만 한국어로 최대 1200자 요약하세요. "
                    + "새 정보는 기존 정보와 합치고 사용자가 명시적으로 정정한 정보는 최신 내용으로 바꾸세요. "
                    + "일회성 질문의 세부 내용은 빼고 비밀번호, API 키, 인증 정보는 절대 요약에 넣지 마세요. "
                    + "저장할 만한 정보가 없으면 memory_summary를 빈 문자열로 두세요.";

    String id();

    String displayName();

    boolean isConfigured();

    Answer answer(String input);

    /**
     * 남은 전체 요청 시간 예산을 넘겨 답변을 요청합니다.
     * 예산을 지원하지 않는 구현체는 기본 동작으로 {@link #answer(String)}을 그대로 사용합니다.
     */
    default Answer answer(String input, Duration remainingBudget) {
        return answer(input);
    }

    /**
     * 설정된 제공자 timeout과 남은 전체 요청 예산 중 더 짧은 값을 사용합니다.
     */
    static Duration effectiveTimeout(Duration configuredTimeout, Duration remainingBudget) {
        if (remainingBudget == null) {
            return configuredTimeout;
        }
        if (remainingBudget.isZero() || remainingBudget.isNegative()) {
            return remainingBudget;
        }
        if (configuredTimeout == null) {
            return remainingBudget;
        }
        return remainingBudget.compareTo(configuredTimeout) < 0 ? remainingBudget : configuredTimeout;
    }

    record Answer(String answer, String memorySummary) {
    }
}
