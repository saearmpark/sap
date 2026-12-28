package com.codestudio.board;

import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequestMapping("/api/drawings")
public class DrawingController {
    private final DrawingRepository drawings;

    public DrawingController(DrawingRepository drawings) {
        this.drawings = drawings;
    }

    @GetMapping
    public List<DrawingSummary> getDrawings(Authentication authentication) {
        return drawings.findAllByOwnerIdOrderByIdDesc(ownerId(authentication)).stream()
                .map(DrawingSummary::new)
                .toList();
    }

    @GetMapping(value = "/{id}", produces = MediaType.IMAGE_PNG_VALUE)
    public ResponseEntity<Resource> getDrawing(@PathVariable Long id, Authentication authentication) {
        Drawing drawing = drawings.findByIdAndOwnerId(id, ownerId(authentication))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_PNG)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"drawing.png\"")
                .body(new ByteArrayResource(drawing.getData()));
    }

    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> deleteDrawing(@PathVariable Long id, Authentication authentication) {
        Drawing drawing = drawings.findByIdAndOwnerId(id, ownerId(authentication))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        drawings.delete(drawing);
        return ResponseEntity.noContent().build();
    }

    private static Long ownerId(Authentication authentication) {
        return (Long) authentication.getPrincipal();
    }

}
