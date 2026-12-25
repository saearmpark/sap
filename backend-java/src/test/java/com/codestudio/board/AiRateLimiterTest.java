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
}
