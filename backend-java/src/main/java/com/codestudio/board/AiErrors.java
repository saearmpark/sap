package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;

/**
 * 여러 AI 제공자가 공통으로 쓰는 사용자 안내 오류 변환입니다.
 */
final class AiErrors {

    private AiErrors() {
    }

    static ResponseStatusException upstream(int status, String body, ObjectMapper mapper) {
        return switch (status) {
            case 400 -> new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 질문을 처리하지 못했습니다. 질문을 바꿔 다시 시도해주세요.");
            case 401, 403 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 서비스 인증에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 404 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 모델 설정에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "AI 사용량이 잠시 초과되었습니다. 잠시 후 다시 시도해주세요.");
            default -> status >= 500
                    ? new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해주세요.")
                    : new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.");
        };
    }

    static String errorCode(String body, ObjectMapper mapper) {
        if (body == null || body.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(body);
            String code = root.path("error").path("status").asText("");
            if (code.isBlank()) {
                code = root.path("error").path("code").asText("");
            }
            code = code.replaceAll("[^A-Za-z0-9_]", "");
            return code.length() > 40 ? code.substring(0, 40) : code;
        } catch (IOException error) {
            return "";
        }
    }
}
