package com.codestudio.board;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/user-data")
public class UserDataController {
    private static final Pattern KEY_PATTERN = Pattern.compile("^[a-z0-9-]{1,40}$");
    private static final int MAX_PAYLOAD_BYTES = 300_000;

    private final UserDataRepository data;
    private final ObjectMapper mapper;

    public UserDataController(UserDataRepository data, ObjectMapper mapper) {
        this.data = data;
        this.mapper = mapper;
    }

    @GetMapping("/{key}")
    public Map<String, Object> get(Authentication authentication, @PathVariable String key)
            throws JsonProcessingException {
        String dataKey = validateKey(key);
        UserData row = data.findByOwnerIdAndDataKey(ownerId(authentication), dataKey)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "저장된 데이터가 없습니다."));
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("key", dataKey);
        body.put("data", mapper.readTree(row.getPayload()));
        body.put("updatedAt", row.getUpdatedAt());
        return body;
    }

    @PutMapping("/{key}")
    @Transactional
    public ResponseEntity<Map<String, Object>> put(
            Authentication authentication,
            @PathVariable String key,
            @RequestBody JsonNode payload) throws JsonProcessingException {
        String dataKey = validateKey(key);
        if (payload == null || payload.isNull() || !(payload.isObject() || payload.isArray())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "저장할 데이터는 JSON 객체 또는 배열이어야 합니다.");
        }
        byte[] bytes = mapper.writeValueAsBytes(payload);
        if (bytes.length > MAX_PAYLOAD_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "동기화 데이터는 300KB 이하만 저장할 수 있습니다.");
        }
        long ownerId = ownerId(authentication);
        long updatedAt = System.currentTimeMillis();
        String serialized = new String(bytes, StandardCharsets.UTF_8);
        UserData row = data.findByOwnerIdAndDataKey(ownerId, dataKey)
                .orElseGet(() -> new UserData(ownerId, dataKey, serialized, updatedAt));
        row.update(serialized, updatedAt);
        data.save(row);
        return ResponseEntity.ok(Map.of("key", dataKey, "updatedAt", updatedAt));
    }

    private static String validateKey(String key) {
        if (key == null || !KEY_PATTERN.matcher(key).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "동기화 키 형식이 올바르지 않습니다.");
        }
        if (AiQuestionService.MEMORY_DATA_KEY.equals(key)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "AI 문의 요약은 AI 문의 화면에서만 관리할 수 있습니다.");
        }
        return key;
    }

    private static Long ownerId(Authentication authentication) {
        return (Long) authentication.getPrincipal();
    }
}
