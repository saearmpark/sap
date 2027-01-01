package com.codestudio.board;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ai")
public class AiController {

    private final AiQuestionService service;

    public AiController(AiQuestionService service) {
        this.service = service;
    }

    @PostMapping("/ask")
    public ResponseEntity<AskResponse> ask(@RequestBody(required = false) AskRequest request,
            Authentication authentication) {
        Long userId = (Long) authentication.getPrincipal();
        String question = request == null ? null : request.question();
        List<AiQuestionService.ConversationTurn> history =
                request == null || request.history() == null ? List.of() : request.history();
        AiQuestionService.AskResult result = history.isEmpty()
                ? service.ask(userId, question)
                : service.ask(userId, question, history);
        return ResponseEntity.ok(new AskResponse(result.answer(), result.providerName(),
                result.providerId(), result.category()));
    }

    @DeleteMapping("/memory")
    public ResponseEntity<Void> clearMemory(Authentication authentication) {
        service.clearMemory((Long) authentication.getPrincipal());
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
    }

    public record AskRequest(String question, List<AiQuestionService.ConversationTurn> history) {
    }

    public record AskResponse(String answer, String provider, String providerId, String category) {
    }
}
