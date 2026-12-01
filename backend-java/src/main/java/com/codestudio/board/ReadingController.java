package com.codestudio.board;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;

@RestController
@RequestMapping("/api/reading")
public class ReadingController {
    private static final long MAX_BYTES = 8L * 1024 * 1024;
    private static final int MAX_BOOKMARKS = 200;
    private static final int MAX_SNIPPET = 160;

    private final ReadingBookRepository books;
    private final ReadingBookContentRepository contents;
    private final ReadingBookmarkRepository bookmarks;

    public ReadingController(ReadingBookRepository books, ReadingBookContentRepository contents,
            ReadingBookmarkRepository bookmarks) {
        this.books = books;
        this.contents = contents;
        this.bookmarks = bookmarks;
    }

    @GetMapping("/books")
    public List<BookView> list(Authentication authentication) {
        Long ownerId = userId(authentication);
        List<ReadingBook> owned = books.findAllByOwnerIdOrderByLastReadAtDescUpdatedAtDescIdDesc(ownerId);
        Map<Long, Long> counts = new HashMap<>();
        for (ReadingBookmarkRepository.BookmarkCount count : bookmarks.countByOwner(ownerId)) {
            counts.put(count.getBookId(), count.getTotal());
        }
        return owned.stream()
                .map(book -> view(book, counts.getOrDefault(book.getId(), 0L)))
                .toList();
    }

    @PostMapping("/books")
    @Transactional
    public ResponseEntity<BookView> upload(@RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "title", required = false) String requestedTitle,
            Authentication authentication) {
        Long ownerId = userId(authentication);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "빈 파일은 올릴 수 없습니다.");
        }
        String fileName = file.getOriginalFilename();
        if (!ReadingText.isTextFile(fileName, file.getContentType())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "txt 파일만 올릴 수 있습니다.");
        }
        if (file.getSize() > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "책 파일은 8MB 이하만 올릴 수 있습니다.");
        }

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "파일을 읽지 못했습니다.");
        }
        String text = ReadingText.normalize(ReadingText.decode(bytes));
        if (text.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "내용이 없는 파일입니다.");
        }
        if (ReadingText.looksBinary(text)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "텍스트 파일이 아닙니다.");
        }
        if (text.length() > ReadingText.MAX_CHARS) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "책은 150만 자 이하만 올릴 수 있습니다.");
        }

        long now = System.currentTimeMillis();
        String title = ReadingText.title(requestedTitle, fileName);
        ReadingBook book = books.save(Objects.requireNonNull(
                new ReadingBook(ownerId, title, text.length(), bytes.length, now)));
        contents.save(new ReadingBookContent(Objects.requireNonNull(book.getId()), text.getBytes(StandardCharsets.UTF_8)));
        return ResponseEntity.status(HttpStatus.CREATED).body(view(book, 0L));
    }

    @GetMapping("/books/{id}")
    public BookDetail detail(@PathVariable Long id, Authentication authentication) {
        ReadingBook book = owned(id, authentication);
        String content = contents.findById(Objects.requireNonNull(book.getId()))
                .map(stored -> new String(stored.getContent(), StandardCharsets.UTF_8))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "책 내용을 찾을 수 없습니다."));
        long count = bookmarks.countByBookIdAndOwnerId(book.getId(), book.getOwnerId());
        return new BookDetail(view(book, count), content);
    }

    @PutMapping("/books/{id}/progress")
    @Transactional
    public ResponseEntity<?> saveProgress(@PathVariable Long id, @RequestBody(required = false) ProgressRequest request,
            Authentication authentication) {
        int anchor = request == null || request.anchor() == null ? 0 : Math.max(0, request.anchor());
        int percent = clampPercent(request == null ? null : request.percent());
        int updated = books.updateProgress(id, userId(authentication), anchor, percent, System.currentTimeMillis());
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "책을 찾을 수 없습니다.");
        }
        return ResponseEntity.ok(Map.of("message", "읽던 위치를 저장했습니다."));
    }

    @DeleteMapping("/books/{id}")
    @Transactional
    public ResponseEntity<?> delete(@PathVariable Long id, Authentication authentication) {
        ReadingBook book = owned(id, authentication);
        contents.deleteAllByBookIdIn(List.of(Objects.requireNonNull(book.getId())));
        bookmarks.deleteAllByBookId(book.getId());
        books.delete(book);
        return ResponseEntity.ok(Map.of("message", "책을 삭제했습니다."));
    }

    @GetMapping("/books/{id}/bookmarks")
    public List<BookmarkView> listBookmarks(@PathVariable Long id, Authentication authentication) {
        ReadingBook book = owned(id, authentication);
        return bookmarks.findAllByBookIdAndOwnerIdOrderByAnchorAscIdAsc(book.getId(), book.getOwnerId())
                .stream().map(ReadingController::bookmarkView).toList();
    }

    @PostMapping("/books/{id}/bookmarks")
    public ResponseEntity<BookmarkView> addBookmark(@PathVariable Long id,
            @RequestBody(required = false) BookmarkRequest request, Authentication authentication) {
        ReadingBook book = owned(id, authentication);
        Long ownerId = book.getOwnerId();
        if (bookmarks.countByBookIdAndOwnerId(book.getId(), ownerId) >= MAX_BOOKMARKS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "책갈피는 책마다 200개까지 저장할 수 있습니다.");
        }
        int anchor = request == null || request.anchor() == null ? 0 : Math.max(0, request.anchor());
        int percent = clampPercent(request == null ? null : request.percent());
        ReadingBookmark saved = bookmarks.save(Objects.requireNonNull(new ReadingBookmark(
                ownerId, book.getId(), anchor, percent, snippet(request == null ? null : request.snippet()),
                System.currentTimeMillis())));
        return ResponseEntity.status(HttpStatus.CREATED).body(bookmarkView(saved));
    }

    @DeleteMapping("/books/{id}/bookmarks/{bookmarkId}")
    public ResponseEntity<?> deleteBookmark(@PathVariable Long id, @PathVariable Long bookmarkId,
            Authentication authentication) {
        Long ownerId = userId(authentication);
        ReadingBookmark bookmark = bookmarks.findByIdAndBookIdAndOwnerId(bookmarkId, id, ownerId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "책갈피를 찾을 수 없습니다."));
        bookmarks.delete(bookmark);
        return ResponseEntity.ok(Map.of("message", "책갈피를 지웠습니다."));
    }

    private String snippet(String raw) {
        if (raw == null) return "";
        String value = raw.replaceAll("[\\p{Cntrl}&&[^\\t]]", " ").replaceAll("\\s+", " ").trim();
        return value.length() > MAX_SNIPPET ? value.substring(0, MAX_SNIPPET) : value;
    }

    private ReadingBook owned(Long id, Authentication authentication) {
        return books.findByIdAndOwnerId(id, userId(authentication))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "책을 찾을 수 없습니다."));
    }

    private Long userId(Authentication authentication) {
        return (Long) authentication.getPrincipal();
    }

    static int clampPercent(Integer percent) {
        if (percent == null) return 0;
        return Math.max(0, Math.min(100, percent));
    }

    private static BookView view(ReadingBook book, long bookmarkCount) {
        return new BookView(book.getId(), book.getTitle(), book.getCharCount(), book.getSizeBytes(),
                book.getCreatedAt(), book.getUpdatedAt(), book.getLastReadAt(), book.getAnchor(), book.getPercent(),
                bookmarkCount);
    }

    private static BookmarkView bookmarkView(ReadingBookmark bookmark) {
        return new BookmarkView(bookmark.getId(), bookmark.getAnchor(), bookmark.getPercent(),
                bookmark.getSnippet(), bookmark.getCreatedAt());
    }

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record BookView(Long id, String title, int charCount, long sizeBytes, long createdAt, long updatedAt,
            long lastReadAt, int anchor, int percent, long bookmarkCount) {
    }

    public record BookDetail(BookView book, String content) {
    }

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record BookmarkView(Long id, int anchor, int percent, String snippet, long createdAt) {
    }

    public record ProgressRequest(Integer anchor, Integer percent) {
    }

    public record BookmarkRequest(Integer anchor, Integer percent, String snippet) {
    }
}
