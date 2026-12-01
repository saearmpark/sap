package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

class ReadingTextTest {

    @Test
    void decodesUtf8AndStripsBom() {
        byte[] plain = "안녕하세요".getBytes(StandardCharsets.UTF_8);
        assertEquals("안녕하세요", ReadingText.decode(plain));

        byte[] withBom = new byte[plain.length + 3];
        withBom[0] = (byte) 0xEF;
        withBom[1] = (byte) 0xBB;
        withBom[2] = (byte) 0xBF;
        System.arraycopy(plain, 0, withBom, 3, plain.length);
        assertEquals("안녕하세요", ReadingText.decode(withBom));
    }

    @Test
    void fallsBackToCp949WhenUtf8IsInvalid() {
        byte[] legacy = "예전 한글 파일".getBytes(Charset.forName("MS949"));
        assertEquals("예전 한글 파일", ReadingText.decode(legacy));
    }

    @Test
    void normalizesLineEndingsAndControlCharacters() {
        assertEquals("가\n나\n다", ReadingText.normalize("가\r\n나\r다"));
        assertEquals("가나", ReadingText.normalize("\uFEFF가\u0000나"));
        assertEquals("", ReadingText.normalize(null));
    }

    @Test
    void detectsBinaryContent() {
        assertTrue(ReadingText.looksBinary("앞부분\u0000뒷부분"));
        assertFalse(ReadingText.looksBinary("정상적인\n텍스트\t파일"));
        assertFalse(ReadingText.looksBinary(""));
    }

    @Test
    void buildsTitleFromFileNameOrRequest() {
        assertEquals("내가 쓴 제목", ReadingText.title("  내가 쓴 제목  ", "book.txt"));
        assertEquals("book", ReadingText.title("", "book.txt"));
        assertEquals("제목 없는 책", ReadingText.title(null, ""));
        assertEquals(ReadingText.MAX_TITLE,
                ReadingText.title("가".repeat(ReadingText.MAX_TITLE + 10), "book.txt").length());
    }

    @Test
    void acceptsOnlyTextFiles() {
        assertTrue(ReadingText.isTextFile("book.TXT", null));
        assertTrue(ReadingText.isTextFile(null, "text/plain;charset=utf-8"));
        assertFalse(ReadingText.isTextFile("book.pdf", "application/pdf"));
        assertFalse(ReadingText.isTextFile(null, null));
    }

    @Test
    void keepsUtf8BytesRoundTrip() {
        String text = "문단 하나\n\n문단 둘";
        assertArrayEquals(text.getBytes(StandardCharsets.UTF_8),
                ReadingText.normalize(text).getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void clampsReadingProgressToWholePercent() {
        assertEquals(0, ReadingController.clampPercent(null));
        assertEquals(0, ReadingController.clampPercent(-10));
        assertEquals(37, ReadingController.clampPercent(37));
        assertEquals(100, ReadingController.clampPercent(140));
    }
}
