package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:reading-test;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
class ReadingRepositoryTest {

    @Autowired
    private ReadingBookRepository books;

    @Autowired
    private ReadingBookContentRepository contents;

    @Autowired
    private ReadingBookmarkRepository bookmarks;

    @Test
    void storesContentOutsideTheBookRow() {
        ReadingBook book = books.save(new ReadingBook(1L, "테스트 책", 12, 30L, 100L));
        String text = "첫 문단입니다.";
        contents.save(new ReadingBookContent(book.getId(), text.getBytes(StandardCharsets.UTF_8)));

        String restored = contents.findById(book.getId())
                .map(stored -> new String(stored.getContent(), StandardCharsets.UTF_8))
                .orElseThrow();
        assertEquals(text, restored);
        assertEquals("테스트 책", books.findByIdAndOwnerId(book.getId(), 1L).orElseThrow().getTitle());
    }

    @Test
    void updatesProgressOnlyForTheOwner() {
        ReadingBook book = books.save(new ReadingBook(1L, "책", 10, 10L, 100L));

        assertEquals(0, books.updateProgress(book.getId(), 2L, 5, 50, 200L));
        assertEquals(0, books.findById(book.getId()).orElseThrow().getAnchor());

        assertEquals(1, books.updateProgress(book.getId(), 1L, 5, 40, 300L));
        ReadingBook updated = books.findById(book.getId()).orElseThrow();
        assertEquals(5, updated.getAnchor());
        assertEquals(40, updated.getPercent());
        assertEquals(300L, updated.getLastReadAt());
    }

    @Test
    void listsBooksByRecentReadingAndCountsBookmarks() {
        ReadingBook older = books.save(new ReadingBook(1L, "오래된 책", 10, 10L, 100L));
        ReadingBook newer = books.save(new ReadingBook(1L, "최근 책", 10, 10L, 200L));
        books.save(new ReadingBook(2L, "남의 책", 10, 10L, 300L));
        books.updateProgress(newer.getId(), 1L, 3, 30, 900L);

        bookmarks.save(new ReadingBookmark(1L, newer.getId(), 1, 10, "첫 책갈피", 1000L));
        bookmarks.save(new ReadingBookmark(1L, newer.getId(), 3, 30, "둘째 책갈피", 1100L));
        bookmarks.save(new ReadingBookmark(2L, older.getId(), 0, 0, "남의 책갈피", 1200L));

        List<ReadingBook> owned = books.findAllByOwnerIdOrderByLastReadAtDescUpdatedAtDescIdDesc(1L);
        assertEquals(List.of("최근 책", "오래된 책"),
                owned.stream().map(ReadingBook::getTitle).toList());

        assertEquals(2, bookmarks.countByBookIdAndOwnerId(newer.getId(), 1L));
        assertEquals(0, bookmarks.countByBookIdAndOwnerId(newer.getId(), 2L));

        List<String> snippets = bookmarks.findAllByBookIdAndOwnerIdOrderByAnchorAscIdAsc(newer.getId(), 1L)
                .stream().map(ReadingBookmark::getSnippet).toList();
        assertEquals(List.of("첫 책갈피", "둘째 책갈피"), snippets);

        assertTrue(bookmarks.findByIdAndBookIdAndOwnerId(
                bookmarks.findAllByBookIdAndOwnerIdOrderByAnchorAscIdAsc(newer.getId(), 1L).get(0).getId(),
                newer.getId(), 2L).isEmpty());
    }

    @Test
    void deletesEverythingForTheOwner() {
        ReadingBook book = books.save(new ReadingBook(1L, "책", 10, 10L, 100L));
        contents.save(new ReadingBookContent(book.getId(), "본문".getBytes(StandardCharsets.UTF_8)));
        bookmarks.save(new ReadingBookmark(1L, book.getId(), 0, 0, "책갈피", 200L));

        contents.deleteAllByBookIdIn(List.of(book.getId()));
        bookmarks.deleteAllByOwnerId(1L);
        books.deleteAllByOwnerId(1L);

        assertTrue(books.findAllByOwnerId(1L).isEmpty());
        assertTrue(contents.findById(book.getId()).isEmpty());
        assertEquals(0, bookmarks.countByOwner(1L).size());
    }
}
