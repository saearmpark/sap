package com.codestudio.board;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

// 기기별 브라우저 저장소에만 있던 기록(출퇴근 차량 기록, 번역 표현 보정 등)을
// 로그인 계정별로 동기화하기 위한 JSON 저장소입니다.
@Entity
@Table(name = "user_data", uniqueConstraints = {
        @UniqueConstraint(name = "uk_user_data_owner_key", columnNames = {"owner_id", "data_key"})
})
public class UserData {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "owner_id", nullable = false)
    private Long ownerId;

    @Column(name = "data_key", nullable = false, length = 60)
    private String dataKey;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String payload;

    @Column(nullable = false)
    private long updatedAt;

    protected UserData() {
    }

    public UserData(Long ownerId, String dataKey, String payload, long updatedAt) {
        this.ownerId = ownerId;
        this.dataKey = dataKey;
        this.payload = payload;
        this.updatedAt = updatedAt;
    }

    public Long getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public String getDataKey() { return dataKey; }
    public String getPayload() { return payload; }
    public long getUpdatedAt() { return updatedAt; }

    public void update(String payload, long updatedAt) {
        this.payload = payload;
        this.updatedAt = updatedAt;
    }
}
