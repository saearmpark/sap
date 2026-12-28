package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;

class AiRateLimiterTest {

    @Test
    void slidesTheRateLimitWindow() {
        AtomicLong now = new AtomicLong(0L);
        AiRateLimiter limiter = new AiRateLimiter(2, 1000L, now::get);

        assertTrue(limiter.tryAcquire(1L));
        now.set(500L);
        assertTrue(limiter.tryAcquire(1L));
        assertFalse(limiter.tryAcquire(1L));

        now.set(1000L);
        assertTrue(limiter.tryAcquire(1L));
        assertFalse(limiter.tryAcquire(1L));
        assertTrue(limiter.tryAcquire(2L));
        assertEquals(1000L, now.get());
    }

    @Test
    void refundsTheChargedSlotByTicket() {
        AtomicLong now = new AtomicLong(0L);
        AiRateLimiter limiter = new AiRateLimiter(1, 1000L, now::get);

        long ticket = limiter.tryAcquireTicket(1L);
        assertTrue(ticket >= 0);
        assertFalse(limiter.tryAcquire(1L));

        limiter.refund(1L, ticket);
        now.set(10L);
        long retry = limiter.tryAcquireTicket(1L);
        assertTrue(retry >= 0);

        limiter.refund(1L, -1L);
        assertFalse(limiter.tryAcquire(1L));
        limiter.refund(1L, ticket);
        assertFalse(limiter.tryAcquire(1L));
    }
}
