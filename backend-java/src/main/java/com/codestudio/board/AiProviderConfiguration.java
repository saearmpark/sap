package com.codestudio.board;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * OpenAI Chat Completions 형식을 쓰는 AI 제공자(DeepSeek, OpenAI GPT)를 등록합니다.
 * Gemini는 {@link GeminiAiProvider}가 빈으로 등록됩니다.
 */
@Configuration
public class AiProviderConfiguration {

    static final String DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
    static final String OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";
    static final String DEFAULT_DEEPSEEK_MODEL = "deepseek-chat";
    static final String DEFAULT_OPENAI_MODEL = "gpt-4o-mini";

    @Bean
    public AiProvider deepSeekAiProvider(ObjectMapper mapper,
            @Value("${sap.ai.deepseek.api-key:}") String apiKey,
            @Value("${sap.ai.deepseek.model:deepseek-chat}") String model,
            @Value("${sap.ai.timeout-seconds:25}") long timeoutSeconds) {
        return new OpenAiCompatibleAiProvider(mapper, "deepseek", "DeepSeek", DEEPSEEK_ENDPOINT,
                apiKey, modelOrDefault(model, DEFAULT_DEEPSEEK_MODEL),
                GeminiAiProvider.configuredTimeout(timeoutSeconds));
    }

    @Bean
    public AiProvider openAiProvider(ObjectMapper mapper,
            @Value("${sap.ai.openai.api-key:}") String apiKey,
            @Value("${sap.ai.openai.model:gpt-4o-mini}") String model,
            @Value("${sap.ai.timeout-seconds:25}") long timeoutSeconds) {
        return new OpenAiCompatibleAiProvider(mapper, "openai", "GPT", OPENAI_ENDPOINT,
                apiKey, modelOrDefault(model, DEFAULT_OPENAI_MODEL),
                GeminiAiProvider.configuredTimeout(timeoutSeconds));
    }

    private static String modelOrDefault(String model, String fallback) {
        return model == null || model.isBlank() ? fallback : model.trim();
    }
}
