package com.codestudio.board;

import java.util.ArrayDeque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/**
 * 사용자별로 짧은 시간 창 안의 AI 질문 횟수를 제한합니다.
 * 프론트엔드 요청을 신뢰하지 않고 백엔드에서 한 번 더 막아 외부 API 사용량을 보호합니다.
 */
final class AiRateLimiter {

    private final int maxRequests;
    private final long windowMillis;
    private final LongSupplier clock;
    private final ConcurrentHashMap<Long, ArrayDeque<Long>> windows = new ConcurrentHashMap<>();

    AiRateLimiter(int maxRequests, long windowMillis, LongSupplier clock) {
        this.maxRequests = maxRequests;
        this.windowMillis = windowMillis;
        this.clock = clock;
    }

    boolean tryAcquire(long userId) {
        long now = clock.getAsLong();
        boolean[] allowed = { false };
        windows.compute(userId, (key, timestamps) -> {
            ArrayDeque<Long> times = timestamps == null ? new ArrayDeque<>() : timestamps;
            while (!times.isEmpty() && now - times.peekFirst() >= windowMillis) {
                times.pollFirst();
            }
            if (times.size() < maxRequests) {
                times.addLast(now);
                allowed[0] = true;
            }
            return times.isEmpty() ? null : times;
        });
        return allowed[0];
    }
}
