package com.codestudio.board;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "reading_bookmark")
public class ReadingBookmark {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false)
    private Long bookId;

    @Column(nullable = false)
    private int anchor;

    @Column(nullable = false)
    private int percent;

    @Column(length = 160)
    private String snippet;

    @Column(nullable = false)
    private long createdAt;

    protected ReadingBookmark() {
    }

    public ReadingBookmark(Long ownerId, Long bookId, int anchor, int percent, String snippet, long now) {
        this.ownerId = ownerId;
        this.bookId = bookId;
        this.anchor = Math.max(0, anchor);
        this.percent = Math.max(0, Math.min(100, percent));
        this.snippet = snippet;
        this.createdAt = now;
    }

    public Long getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public Long getBookId() { return bookId; }
    public int getAnchor() { return anchor; }
    public int getPercent() { return percent; }
    public String getSnippet() { return snippet; }
    public long getCreatedAt() { return createdAt; }
}
