package com.codestudio.board;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;

// txt 파일은 UTF-8이 가장 흔하지만, 예전에 만든 한국어 파일은 CP949(MS949)인 경우가 많습니다.
final class ReadingText {
    static final int MAX_TITLE = 160;
    static final int MAX_CHARS = 1_500_000;

    private ReadingText() {
    }

    static String decode(byte[] bytes) {
        if (bytes == null || bytes.length == 0) return "";
        int offset = hasUtf8Bom(bytes) ? 3 : 0;
        int length = bytes.length - offset;
        if (length <= 0) return "";
        try {
            return StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes, offset, length))
                    .toString();
        } catch (CharacterCodingException ignored) {
            try {
                return new String(bytes, offset, length, Charset.forName("MS949"));
            } catch (RuntimeException unsupported) {
                return new String(bytes, offset, length, StandardCharsets.ISO_8859_1);
            }
        }
    }

    private static boolean hasUtf8Bom(byte[] bytes) {
        return bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xEF
                && (bytes[1] & 0xFF) == 0xBB
                && (bytes[2] & 0xFF) == 0xBF;
    }

    static String normalize(String raw) {
        if (raw == null) return "";
        return raw.replace("\uFEFF", "")
                .replace("\r\n", "\n")
                .replace('\r', '\n')
                .replace("\u0000", "");
    }

    // 확장자만 txt인 이진 파일을 걸러 냅니다.
    static boolean looksBinary(String text) {
        if (text == null || text.isEmpty()) return false;
        int sample = Math.min(text.length(), 20_000);
        int control = 0;
        for (int index = 0; index < sample; index += 1) {
            char value = text.charAt(index);
            if (value == '\u0000') return true;
            if (value < 0x20 && value != '\n' && value != '\r' && value != '\t') control += 1;
        }
        return control * 100 > sample;
    }

    static String title(String requested, String fileName) {
        String title = requested == null ? "" : requested.trim();
        if (title.isEmpty() && fileName != null) {
            title = fileName.replaceAll("(?i)\\.txt$", "").trim();
        }
        if (title.isEmpty()) title = "제목 없는 책";
        return title.length() > MAX_TITLE ? title.substring(0, MAX_TITLE) : title;
    }

    static boolean isTextFile(String fileName, String contentType) {
        if (fileName != null && fileName.toLowerCase().endsWith(".txt")) return true;
        return contentType != null && contentType.toLowerCase().startsWith("text/plain");
    }
}
