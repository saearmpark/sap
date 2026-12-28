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
        return tryAcquireTicket(userId) >= 0;
    }

    /**
     * 요청 슬롯을 차지하고 되돌릴 때 쓸 시각(티켓)을 돌려줍니다. 한도를 넘으면 -1을 돌려줍니다.
     */
    long tryAcquireTicket(long userId) {
        long now = clock.getAsLong();
        long[] ticket = { -1 };
        windows.compute(userId, (key, timestamps) -> {
            ArrayDeque<Long> times = timestamps == null ? new ArrayDeque<>() : timestamps;
            while (!times.isEmpty() && now - times.peekFirst() >= windowMillis) {
                times.pollFirst();
            }
            if (times.size() < maxRequests) {
                times.addLast(now);
                ticket[0] = now;
            }
            return times.isEmpty() ? null : times;
        });
        return ticket[0];
    }

    /**
     * 외부 서비스의 일시적인 실패처럼 사용자가 책임질 수 없는 요청은 차지한 슬롯을 되돌려 줍니다.
     */
    void refund(long userId, long ticket) {
        if (ticket < 0) {
            return;
        }
        windows.computeIfPresent(userId, (key, times) -> {
            times.remove(ticket);
            return times.isEmpty() ? null : times;
        });
    }
}
