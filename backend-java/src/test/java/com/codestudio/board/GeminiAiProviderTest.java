package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class GeminiAiProviderTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private final ObjectMapper mapper = new ObjectMapper();

    private GeminiAiProvider provider(GeminiAiProvider.Transport transport, Duration timeout) {
        return new GeminiAiProvider(mapper, transport, ENDPOINT, "api-key", "test-model", timeout);
    }

    private GeminiAiProvider.UpstreamResponse okResponse() {
        return new GeminiAiProvider.UpstreamResponse(200, "{\"output_text\":\"답변\"}");
    }

    @Test
    void usesShorterOfConfiguredTimeoutAndRemainingBudget() throws Exception {
        AtomicReference<Duration> timeout = new AtomicReference<>();
        GeminiAiProvider provider = provider((uri, headers, body, requestTimeout) -> {
            timeout.set(requestTimeout);
            return okResponse();
        }, Duration.ofSeconds(25));

        assertEquals("답변", provider.answer("질문", Duration.ofSeconds(7)).answer());
        assertEquals(Duration.ofSeconds(7), timeout.get());

        assertEquals("답변", provider.answer("질문", Duration.ofSeconds(40)).answer());
        assertEquals(Duration.ofSeconds(25), timeout.get());

        assertEquals("답변", provider.answer("질문").answer());
        assertEquals(Duration.ofSeconds(25), timeout.get());
    }

    @Test
    void rejectsExhaustedBudgetWithoutCallingTransport() {
        AtomicInteger calls = new AtomicInteger();
        GeminiAiProvider provider = provider((uri, headers, body, requestTimeout) -> {
            calls.incrementAndGet();
            return okResponse();
        }, Duration.ofSeconds(25));

        for (Duration budget : new Duration[] { Duration.ZERO, Duration.ofMillis(-1) }) {
            ResponseStatusException error = assertThrows(ResponseStatusException.class,
                    () -> provider.answer("질문", budget));
            assertEquals(HttpStatus.GATEWAY_TIMEOUT, error.getStatusCode());
            assertTrue(error.getReason().contains("지연"));
        }
        assertEquals(0, calls.get());
    }
}
