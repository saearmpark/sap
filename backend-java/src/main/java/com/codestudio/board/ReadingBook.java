package com.codestudio.board;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "reading_book")
public class ReadingBook {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false, length = 160)
    private String title;

    @Column(nullable = false)
    private int charCount;

    @Column(nullable = false)
    private long sizeBytes;

    @Column(nullable = false)
    private long createdAt;

    @Column(nullable = false)
    private long updatedAt;

    private long lastReadAt;

    // 화면에서 마지막으로 본 문단 번호와 진행률(%). 기기 화면이 달라도 문단 기준으로 이어 읽습니다.
    private int anchor;
    private int percent;

    protected ReadingBook() {
    }

    public ReadingBook(Long ownerId, String title, int charCount, long sizeBytes, long now) {
        this.ownerId = ownerId;
        this.title = title;
        this.charCount = charCount;
        this.sizeBytes = sizeBytes;
        this.createdAt = now;
        this.updatedAt = now;
        this.lastReadAt = 0L;
        this.anchor = 0;
        this.percent = 0;
    }

    public Long getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public String getTitle() { return title; }
    public int getCharCount() { return charCount; }
    public long getSizeBytes() { return sizeBytes; }
    public long getCreatedAt() { return createdAt; }
    public long getUpdatedAt() { return updatedAt; }
    public long getLastReadAt() { return lastReadAt; }
    public int getAnchor() { return anchor; }
    public int getPercent() { return percent; }
}
