package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class AiRouterTest {

    private static final class FakeProvider implements AiProvider {
        private final String id;
        private final String displayName;
        private final boolean configured;

        FakeProvider(String id, String displayName, boolean configured) {
            this.id = id;
            this.displayName = displayName;
            this.configured = configured;
        }

        @Override
        public String id() {
            return id;
        }

        @Override
        public String displayName() {
            return displayName;
        }

        @Override
        public boolean isConfigured() {
            return configured;
        }

        @Override
        public Answer answer(String input) {
            throw new UnsupportedOperationException("not used in router tests");
        }
    }

    private final FakeProvider gemini = new FakeProvider("gemini", "Gemini", true);
    private final FakeProvider deepseek = new FakeProvider("deepseek", "DeepSeek", true);
    private final FakeProvider openai = new FakeProvider("openai", "GPT", true);

    private Map<AiCategory, Map<String, Integer>> strengths() {
        return Map.of(
                AiCategory.CODING, Map.of("gemini", 3, "deepseek", 5, "openai", 4),
                AiCategory.CURRENT_INFO, Map.of("gemini", 5, "deepseek", 2, "openai", 3));
    }

    private List<String> ids(AiRouter.Route route) {
        return route.candidates().stream().map(AiProvider::id).toList();
    }

    @Test
    void picksHighestStrengthProviderAndReturnsFallbackOrder() {
        AiRouter router = new AiRouter(List.of(gemini, deepseek, openai), strengths(),
                List.of("gemini", "deepseek", "openai"),
                (question, history) -> AiCategory.CODING);

        AiRouter.Route route = router.route("코드 질문", List.of());

        assertEquals(AiCategory.CODING, route.category());
        assertEquals(List.of("deepseek", "openai", "gemini"), ids(route));
    }

    @Test
    void excludesUnconfiguredProviders() {
        FakeProvider unconfiguredDeepSeek = new FakeProvider("deepseek", "DeepSeek", false);
        AiRouter router = new AiRouter(List.of(gemini, unconfiguredDeepSeek, openai), strengths(),
                List.of("gemini", "deepseek", "openai"),
                (question, history) -> AiCategory.CODING);

        AiRouter.Route route = router.route("코드 질문", List.of());

        assertEquals(List.of("openai", "gemini"), ids(route));
    }

    @Test
    void tiesFollowConfiguredFallbackOrder() {
        Map<AiCategory, Map<String, Integer>> tied = Map.of(
                AiCategory.GENERAL, Map.of("gemini", 4, "deepseek", 4, "openai", 4));
        AiRouter router = new AiRouter(List.of(gemini, deepseek, openai), tied,
                List.of("openai", "gemini", "deepseek"),
                (question, history) -> AiCategory.GENERAL);

        assertEquals(List.of("openai", "gemini", "deepseek"), ids(router.route("질문", List.of())));
    }

    @Test
    void providersNotInStrengthTableFallBackToZeroThenDefaultOrder() {
        AiRouter router = new AiRouter(List.of(gemini, deepseek, openai), Map.of(),
                AiRouter.DEFAULT_FALLBACK_ORDER,
                (question, history) -> null);

        AiRouter.Route route = router.route("질문", List.of());

        assertEquals(AiCategory.GENERAL, route.category());
        assertEquals(List.of("gemini", "deepseek", "openai"), ids(route));
    }

    @Test
    void classifierFailureUsesGeneralCategoryWithoutDroppingProviders() {
        AiRouter router = new AiRouter(List.of(gemini, deepseek), Map.of(
                AiCategory.GENERAL, Map.of("gemini", 5, "deepseek", 4)),
                List.of("gemini", "deepseek"),
                (question, history) -> {
                    throw new IllegalStateException("classifier down");
                });

        AiRouter.Route route = router.route("질문", List.of());

        assertEquals(AiCategory.GENERAL, route.category());
        assertEquals(List.of("gemini", "deepseek"), ids(route));
    }

    @Test
    void reportsWhetherAnyProviderIsConfigured() {
        AiRouter none = new AiRouter(List.of(
                new FakeProvider("gemini", "Gemini", false),
                new FakeProvider("openai", "GPT", false)),
                Map.of(), List.of("gemini", "openai"), (question, history) -> AiCategory.GENERAL);
        AiRouter one = new AiRouter(List.of(
                new FakeProvider("gemini", "Gemini", false),
                new FakeProvider("openai", "GPT", true)),
                Map.of(), List.of("gemini", "openai"), (question, history) -> AiCategory.GENERAL);

        assertFalse(none.hasConfiguredProvider());
        assertTrue(none.route("질문", List.of()).candidates().isEmpty());
        assertTrue(one.hasConfiguredProvider());
        assertEquals(List.of("openai"), ids(one.route("질문", List.of())));
    }

    @Test
    void parsesStrengthTableAndFallbackOrderFromEnvironment() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty("sap.ai.router.fallback-order", "openai, gemini")
                .withProperty("sap.ai.router.strengths.coding",
                        "openai:5, gemini:2, broken, deepseek:x, unknown:7");

        Map<AiCategory, Map<String, Integer>> parsed = AiRouter.parseStrengths(environment);

        assertEquals(Map.of("openai", 5, "gemini", 2, "unknown", 7), parsed.get(AiCategory.CODING));
        assertEquals(5, parsed.get(AiCategory.CURRENT_INFO).get("gemini"));
        assertEquals(5, parsed.get(AiCategory.WRITING).get("openai"));
        assertEquals(List.of("openai", "gemini"), AiRouter.parseFallbackOrder(environment));
        assertEquals(AiRouter.DEFAULT_FALLBACK_ORDER,
                AiRouter.parseFallbackOrder(new MockEnvironment()));
    }
}
