package com.codestudio.board;

import java.util.List;
import java.util.Map;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
    private final AiDrawingService drawingService;

    public AiController(AiQuestionService service, AiDrawingService drawingService) {
        this.service = service;
        this.drawingService = drawingService;
    }

    @PostMapping("/ask")
    public ResponseEntity<Map<String, String>> ask(@RequestBody(required = false) AskRequest request,
            Authentication authentication) {
        Long userId = (Long) authentication.getPrincipal();
        String question = request == null ? null : request.question();
        List<AiQuestionService.ConversationTurn> history =
                request == null || request.history() == null ? List.of() : request.history();
        String answer = history.isEmpty()
                ? service.ask(userId, question)
                : service.ask(userId, question, history);
        return ResponseEntity.ok(Map.of("answer", answer));
    }

    @PostMapping("/draw")
    public ResponseEntity<byte[]> draw(@RequestBody(required = false) DrawRequest request,
            Authentication authentication) {
        Long userId = (Long) authentication.getPrincipal();
        byte[] illustration = drawingService.draw(userId, request == null ? null : request.prompt());
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("image/svg+xml"))
                .cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .body(illustration);
    }

    @DeleteMapping("/memory")
    public ResponseEntity<Void> clearMemory(Authentication authentication) {
        service.clearMemory((Long) authentication.getPrincipal());
        return ResponseEntity.status(HttpStatus.NO_CONTENT).build();
    }

    public record AskRequest(String question, List<AiQuestionService.ConversationTurn> history) {
    }

    public record DrawRequest(String prompt) {
    }
}
