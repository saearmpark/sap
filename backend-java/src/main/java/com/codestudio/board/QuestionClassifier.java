package com.codestudio.board;

import java.util.List;

/**
 * 사용자의 질문을 읽고 가장 알맞은 질문 분류를 고릅니다.
 */
public interface QuestionClassifier {
    AiCategory classify(String question, List<AiQuestionService.ConversationTurn> history);
}
