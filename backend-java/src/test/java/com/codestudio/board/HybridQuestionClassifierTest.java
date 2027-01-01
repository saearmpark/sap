package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class HybridQuestionClassifierTest {

    private static final String ENDPOINT = "https://example.test/v1beta/interactions";
    private final ObjectMapper mapper = new ObjectMapper();

    private HybridQuestionClassifier keywordOnly() {
        return new HybridQuestionClassifier(mapper,
                (uri, headers, body, timeout) -> {
                    throw new AssertionError("keyword-only classifier must not call the network");
                },
                ENDPOINT, "", "test-classifier", Duration.ofSeconds(2));
    }

    private String classifierResponse(String category) throws IOException {
        String output = mapper.writeValueAsString(Map.of("category", category));
        return mapper.writeValueAsString(Map.of("status", "completed", "output_text", output));
    }

    @Test
    void classifiesObviousQuestionsWithKeywordsWithoutCallingModel() {
        AtomicInteger calls = new AtomicInteger();
        HybridQuestionClassifier classifier = new HybridQuestionClassifier(mapper,
                (uri, headers, body, timeout) -> {
                    calls.incrementAndGet();
                    return new GeminiAiProvider.UpstreamResponse(200, classifierResponse("general"));
                },
                ENDPOINT, "secret-key", "test-classifier", Duration.ofSeconds(2));

        assertEquals(AiCategory.CODING,
                classifier.classify("파이썬 코드에서 이 버그를 고치는 방법을 알려줘", List.of()));
        assertEquals(AiCategory.CURRENT_INFO,
                classifier.classify("오늘 하노이 날씨와 환율을 알려줘", List.of()));
        assertEquals(AiCategory.LONG_DOCUMENT,
                classifier.classify("이 논문 문서를 요약해줘", List.of()));
        assertEquals(AiCategory.REASONING,
                classifier.classify("이 방정식 계산과 확률 증명을 해줘", List.of()));
        assertEquals(AiCategory.WRITING,
                classifier.classify("영어로 이메일 초안을 써줘", List.of()));
        assertEquals(0, calls.get());
    }

    @Test
    void ambiguousQuestionUsesModelClassificationAndParsesCategory() throws Exception {
        AtomicReference<URI> uri = new AtomicReference<>();
        AtomicReference<Map<String, String>> headers = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        AtomicReference<Duration> timeout = new AtomicReference<>();
        HybridQuestionClassifier classifier = new HybridQuestionClassifier(mapper,
                (requestUri, requestHeaders, requestBody, requestTimeout) -> {
                    uri.set(requestUri);
                    headers.set(requestHeaders);
                    body.set(requestBody);
                    timeout.set(requestTimeout);
                    return new GeminiAiProvider.UpstreamResponse(200, classifierResponse("coding"));
                },
                ENDPOINT, "secret-key", "router-model", Duration.ofSeconds(4));

        AiCategory category = classifier.classify("이 부분을 좀 더 낫게 만들려면?",
                List.of(new AiQuestionService.ConversationTurn("자바 코드를 정리하고 있습니다", "네")));

        assertEquals(AiCategory.CODING, category);
        assertEquals(URI.create(ENDPOINT), uri.get());
        assertEquals("secret-key", headers.get().get("x-goog-api-key"));
        assertEquals(GeminiAiProvider.API_REVISION, headers.get().get("Api-Revision"));
        assertEquals(Duration.ofSeconds(4), timeout.get());
        assertFalse(body.get().contains("secret-key"));

        JsonNode request = mapper.readTree(body.get());
        assertEquals("router-model", request.path("model").asText());
        assertFalse(request.path("store").asBoolean(true));
        assertEquals(HybridQuestionClassifier.MAX_OUTPUT_TOKENS,
                request.path("generation_config").path("max_output_tokens").asInt());
        assertFalse(request.path("system_instruction").asText().isBlank());
        String input = request.path("input").asText();
        assertTrue(input.contains("자바 코드를 정리하고 있습니다"));
        assertTrue(input.contains("이 부분을 좀 더 낫게 만들려면?"));
        JsonNode format = request.path("response_format");
        assertEquals("application/json", format.path("mime_type").asText());
        assertEquals("string", format.path("schema").path("properties").path("category").path("type").asText());
    }

    @Test
    void ambiguousQuestionFallsBackToGeneralWithoutApiKey() {
        assertEquals(AiCategory.GENERAL, keywordOnly().classify("이 부분을 좀 더 낫게 만들려면?", List.of()));
        assertEquals(AiCategory.CODING, keywordOnly().classify("이 코드 어때?", List.of()));
    }

    @Test
    void invalidOrFailedModelClassificationFallsBackToKeywordResult() throws Exception {
        List<GeminiAiProvider.Transport> failingTransports = List.of(
                (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(500, "{}"),
                (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(200, "not-json"),
                (uri, headers, body, timeout) -> new GeminiAiProvider.UpstreamResponse(200, classifierResponse("unknown")),
                (uri, headers, body, timeout) -> {
                    throw new HttpTimeoutException("slow");
                },
                (uri, headers, body, timeout) -> {
                    throw new IOException("connection reset");
                });
        for (GeminiAiProvider.Transport transport : failingTransports) {
            HybridQuestionClassifier classifier = new HybridQuestionClassifier(mapper, transport, ENDPOINT,
                    "secret-key", "router-model", Duration.ofSeconds(2));
            assertEquals(AiCategory.CODING, classifier.classify("이 코드 어때?", List.of()));
            assertEquals(AiCategory.GENERAL,
                    classifier.classify("이 부분을 좀 더 낫게 만들려면?", List.of()));
        }
    }
}
