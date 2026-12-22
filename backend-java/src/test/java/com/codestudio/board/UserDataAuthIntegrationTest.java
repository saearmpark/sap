package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:user-data-auth-test;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "sap.admin.username=admin",
        "sap.admin.password=integration-test-password"
})
class UserDataAuthIntegrationTest {
    @Autowired
    private MockMvc mvc;

    @Autowired
    private ObjectMapper json;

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
    void authenticatedUserCanSaveAndLoadVehicleData() throws Exception {
        String token = registerAndLogin("driver_one", "운전자");
        String payload = """
                {"version":4,"locations":["신라모노그램 하노이","SEVT 타이응우옌"],"records":[{"date":"2026-12-20","updatedAt":1766210000000,"segments":[{"id":"seg-1","from":"신라모노그램 하노이","startTime":"06:30","to":"SEVT 타이응우옌","endTime":"07:14","distance":50.6,"autoEnd":true}]}],"deleted":{},"places":{"차고지":{"lat":21.0,"lon":105.8}}}""";

        mvc.perform(put("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload.getBytes(StandardCharsets.UTF_8)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.key").value("vehicle-log"))
                .andExpect(jsonPath("$.updatedAt").isNumber());

        String response = mvc.perform(get("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        JsonNode loaded = json.readTree(response);
        assertEquals("vehicle-log", loaded.get("key").asText());
        assertEquals(json.readTree(payload), loaded.get("data"));
    }

    @Test
    void userDataRequiresLoginAndIsIsolatedPerAccount() throws Exception {
        mvc.perform(get("/api/user-data/vehicle-log"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer invalid-token"))
                .andExpect(status().isUnauthorized());

        String first = registerAndLogin("driver_two", "첫 계정");
        String second = registerAndLogin("driver_three", "둘째 계정");
        mvc.perform(get("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + second))
                .andExpect(status().isNotFound());

        String firstPayload = "{\"version\":1,\"records\":[{\"date\":\"2026-12-20\"}]}";
        String secondPayload = "{\"version\":1,\"records\":[]}";
        mvc.perform(put("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + first)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(firstPayload))
                .andExpect(status().isOk());
        mvc.perform(put("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + second)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(secondPayload))
                .andExpect(status().isOk());

        String loaded = mvc.perform(get("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + first))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        assertEquals(json.readTree(firstPayload), json.readTree(loaded).get("data"));

        mvc.perform(post("/api/auth/logout")
                        .header("Authorization", "Bearer " + first))
                .andExpect(status().isOk());
        mvc.perform(get("/api/user-data/vehicle-log")
                        .header("Authorization", "Bearer " + first))
                .andExpect(status().isUnauthorized());
    }
}
