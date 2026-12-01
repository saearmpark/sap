package com.codestudio.board;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

// 긴 본문은 목록 조회 때 함께 읽지 않도록 별도 테이블에 둡니다.
@Entity
@Table(name = "reading_book_content")
public class ReadingBookContent {
    @Id
    private Long bookId;

    @Column(nullable = false, length = 8 * 1024 * 1024)
    private byte[] content;

    protected ReadingBookContent() {
    }

    public ReadingBookContent(Long bookId, byte[] content) {
        this.bookId = bookId;
        this.content = content;
    }

    public Long getBookId() { return bookId; }
    public byte[] getContent() { return content; }
}
