package com.codestudio.board;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:ai-auth-test;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "sap.admin.username=admin",
        "sap.admin.password=integration-test-password"
})
class AiAuthIntegrationTest {
    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

    @MockBean
    private AiQuestionService aiQuestionService;

    @MockBean
    private AiDrawingService aiDrawingService;

    private String registerAndLogin(String username, String displayName) throws Exception {
        mvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "username", username,
                                "displayName", displayName,
                                "password", "password123"))))
                .andExpect(status().isCreated());
        String response = mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "username", username,
                                "password", "password123"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return json.readTree(response).get("accessToken").asText();
    }

    @Test
    void requiresLoginForAiQuestions() throws Exception {
        mvc.perform(post("/api/ai/ask")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"안녕하세요\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ai/ask")
                        .header("Authorization", "Bearer invalid-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"안녕하세요\"}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(aiQuestionService);
    }

    @Test
    void requiresLoginToClearAiMemory() throws Exception {
        mvc.perform(delete("/api/ai/memory"))
                .andExpect(status().isUnauthorized());

        String token = registerAndLogin("ai_memory_clear", "AI memory clear");
        mvc.perform(delete("/api/ai/memory")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());

        verify(aiQuestionService).clearMemory(anyLong());
    }

    @Test
    void authenticatedUserReceivesAnswer() throws Exception {
        String token = registerAndLogin("ai_tester", "AI 테스터");
        when(aiQuestionService.ask(anyLong(), eq("하노이는 어느 나라인가요?"))).thenReturn("베트남입니다.");

        mvc.perform(post("/api/ai/ask")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("question", "하노이는 어느 나라인가요?"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("베트남입니다."));
        verify(aiQuestionService).ask(anyLong(), eq("하노이는 어느 나라인가요?"));
    }

    @Test
    void authenticatedUserCanSendFollowUpHistory() throws Exception {
        String token = registerAndLogin("ai_followup", "AI 후속 질문");
        when(aiQuestionService.ask(anyLong(), eq("그 나라의 공식 언어는?"), anyList()))
                .thenReturn("베트남어입니다.");

        mvc.perform(post("/api/ai/ask")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of(
                                "question", "그 나라의 공식 언어는?",
                                "history", List.of(Map.of(
                                        "question", "하노이는 어느 나라 수도인가요?",
                                        "answer", "하노이는 베트남의 수도입니다."))))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("베트남어입니다."));

        verify(aiQuestionService).ask(anyLong(), eq("그 나라의 공식 언어는?"), anyList());
    }

    @Test
    void returnsFriendlyJsonMessageWhenAiRejectsRequest() throws Exception {
        String token = registerAndLogin("ai_limited", "제한 사용자");
        when(aiQuestionService.ask(anyLong(), anyString()))
                .thenThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "질문은 1분에 5번까지 보낼 수 있습니다. 잠시 후 다시 시도해주세요."));

        mvc.perform(post("/api/ai/ask")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"질문\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message")
                        .value("질문은 1분에 5번까지 보낼 수 있습니다. 잠시 후 다시 시도해주세요."));
    }

    @Test
    void missingQuestionIsPassedToValidation() throws Exception {
        String token = registerAndLogin("ai_blank", "빈 질문 사용자");
        when(aiQuestionService.ask(anyLong(), isNull()))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST, "질문을 입력해주세요."));

        mvc.perform(post("/api/ai/ask")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("질문을 입력해주세요."));
    }

    @Test
    void requiresLoginForAiDrawings() throws Exception {
        mvc.perform(post("/api/ai/draw")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"고양이\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/ai/draw")
                        .header("Authorization", "Bearer invalid-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"고양이\"}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(aiDrawingService);
    }

    @Test
    void authenticatedUserReceivesSvgIllustration() throws Exception {
        String token = registerAndLogin("ai_drawer", "AI 그림 사용자");
        byte[] svg = ("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 800 800\">"
                + "<rect width=\"800\" height=\"800\" fill=\"#102040\"/></svg>").getBytes(StandardCharsets.UTF_8);
        when(aiDrawingService.draw(anyLong(), eq("별이 쏟아지는 밤하늘"))).thenReturn(svg);

        mvc.perform(post("/api/ai/draw")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsBytes(Map.of("prompt", "별이 쏟아지는 밤하늘"))))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.parseMediaType("image/svg+xml")))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(content().bytes(svg));
        verify(aiDrawingService).draw(anyLong(), eq("별이 쏟아지는 밤하늘"));
    }

    @Test
    void returnsFriendlyJsonMessageWhenAiDrawingRejectsRequest() throws Exception {
        String token = registerAndLogin("ai_draw_limited", "그림 제한 사용자");
        when(aiDrawingService.draw(anyLong(), anyString()))
                .thenThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "그림은 1분에 5번까지 그릴 수 있습니다. 잠시 후 다시 시도해주세요."));

        mvc.perform(post("/api/ai/draw")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"고양이\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.message")
                        .value("그림은 1분에 5번까지 그릴 수 있습니다. 잠시 후 다시 시도해주세요."));
    }

    @Test
    void missingDrawPromptIsPassedToValidation() throws Exception {
        String token = registerAndLogin("ai_draw_blank", "빈 그림 사용자");
        when(aiDrawingService.draw(anyLong(), isNull()))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST, "어떤 그림을 그릴지 설명을 입력해주세요."));

        mvc.perform(post("/api/ai/draw")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("어떤 그림을 그릴지 설명을 입력해주세요."));
    }

    @Test
    void galleryStoresPromptWithPngAndListsOnlyOwnDrawings() throws Exception {
        byte[] png = { (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 4, 5, 6 };
        String token = registerAndLogin("gallery_owner", "갤러리 주인");
        String otherToken = registerAndLogin("gallery_other", "다른 사용자");

        mvc.perform(get("/api/drawings")).andExpect(status().isUnauthorized());

        mvc.perform(multipart("/api/drawings")
                        .file(new MockMultipartFile("file", "gallery.png", MediaType.IMAGE_PNG_VALUE, png))
                        .param("prompt", "  비 오는 날 호수의 고양이  ")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.prompt").value("비 오는 날 호수의 고양이"))
                .andExpect(jsonPath("$.fileSize").value(png.length));

        mvc.perform(get("/api/drawings").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].prompt").value("비 오는 날 호수의 고양이"));
        mvc.perform(get("/api/drawings").header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0]").doesNotExist());
    }
}
