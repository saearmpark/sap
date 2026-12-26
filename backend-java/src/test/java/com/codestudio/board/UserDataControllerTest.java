package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.Map;
import java.util.Optional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

class UserDataControllerTest {
    private final UserDataRepository data = mock(UserDataRepository.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final UserDataController controller = new UserDataController(data, mapper);

    private Authentication auth(long userId) {
        Authentication authentication = mock(Authentication.class);
        when(authentication.getPrincipal()).thenReturn(userId);
        return authentication;
    }

    @Test
    void savesAndReadsOwnedJsonData() throws Exception {
        when(data.findByOwnerIdAndDataKey(1L, "vehicle-log")).thenReturn(Optional.empty());
        when(data.save(any(UserData.class))).thenAnswer(invocation -> invocation.getArgument(0));

        JsonNode body = mapper.readTree("{\"records\":[{\"date\":\"2026-12-20\"}]}");
        ResponseEntity<Map<String, Object>> saved = controller.put(auth(1L), "vehicle-log", body);

        ArgumentCaptor<UserData> captor = ArgumentCaptor.forClass(UserData.class);
        org.mockito.Mockito.verify(data).save(captor.capture());
        UserData stored = captor.getValue();
        assertEquals(1L, stored.getOwnerId());
        assertEquals("vehicle-log", stored.getDataKey());
        assertEquals(body, mapper.readTree(stored.getPayload()));
        assertEquals("vehicle-log", saved.getBody().get("key"));

        when(data.findByOwnerIdAndDataKey(1L, "vehicle-log")).thenReturn(Optional.of(stored));
        Map<String, Object> loaded = controller.get(auth(1L), "vehicle-log");
        assertEquals(body, loaded.get("data"));
    }

    @Test
    void rejectsInvalidKeyAndPayload() throws Exception {
        assertThrows(ResponseStatusException.class,
                () -> controller.put(auth(1L), "../secret", mapper.readTree("{}")));
        assertThrows(ResponseStatusException.class,
                () -> controller.put(auth(1L), "vehicle-log", mapper.readTree("\"text\"")));
        assertThrows(ResponseStatusException.class,
                () -> controller.put(auth(1L), "vehicle-log", mapper.readTree("null")));
    }

    @Test
    void rejectsReservedAiMemoryKey() throws Exception {
        ResponseStatusException putError = assertThrows(ResponseStatusException.class,
                () -> controller.put(auth(1L), "ai-memory", mapper.readTree("{\"summary\":\"fake\"}")));
        assertEquals(HttpStatus.BAD_REQUEST, putError.getStatusCode());
        assertTrue(putError.getReason().contains("AI 문의"));

        ResponseStatusException getError = assertThrows(ResponseStatusException.class,
                () -> controller.get(auth(1L), "ai-memory"));
        assertEquals(HttpStatus.BAD_REQUEST, getError.getStatusCode());
        verifyNoInteractions(data);
    }

    @Test
    void returnsNotFoundWhenDataIsMissing() {
        when(data.findByOwnerIdAndDataKey(1L, "vehicle-log")).thenReturn(Optional.empty());
        assertThrows(ResponseStatusException.class, () -> controller.get(auth(1L), "vehicle-log"));
    }
}
