package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class SvgIllustrationSanitizerTest {

    @Test
    void rejectsNullEmptyDoctypeAndNonSvgRoots() {
        assertNull(SvgIllustrationSanitizer.sanitize(null));
        assertNull(SvgIllustrationSanitizer.sanitize("   "));
        assertNull(SvgIllustrationSanitizer.sanitize(
                "<!DOCTYPE svg [<!ENTITY xxe SYSTEM \"file:///etc/passwd\">]><svg>&xxe;</svg>"));
        assertNull(SvgIllustrationSanitizer.sanitize("<html><body>hello</body></html>"));
        assertNull(SvgIllustrationSanitizer.sanitize("<svg><rect></svg>"));
        assertNull(SvgIllustrationSanitizer.sanitize("<svg>" + " ".repeat(SvgIllustrationSanitizer.MAX_SVG_CHARS) + "</svg>"));
    }

    @Test
    void keepsAllowedArtElementsAndDropsUnsafeAttributes() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0,0,400,400\" width=\"400\" height=\"400\">"
                        + "<title>노을</title><desc>바다 위 노을</desc>"
                        + "<defs>"
                        + "<linearGradient id=\"sunset\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\" gradientUnits=\"objectBoundingBox\">"
                        + "<stop offset=\"0\" stop-color=\"#ff8800\" stop-opacity=\"0.9\"/>"
                        + "</linearGradient>"
                        + "<clipPath id=\"clip1\"><circle cx=\"200\" cy=\"200\" r=\"150\"/></clipPath>"
                        + "</defs>"
                        + "<g opacity=\"0.9\" clip-path=\"url(#clip1)\">"
                        + "<rect width=\"400\" height=\"400\" fill=\"url(#sunset)\" stroke=\"#000\" stroke-width=\"2\"/>"
                        + "<path d=\"M 0 300 Q 100 250 200 300 T 400 300 L 400 400 L 0 400 Z\" fill=\"#003366\"/>"
                        + "<circle cx=\"200\" cy=\"200\" r=\"50\" fill=\"#ffcc00\" onclick=\"alert(1)\" style=\"opacity:0\"/>"
                        + "</g>"
                        + "<text x=\"20\" y=\"40\" font-size=\"18\" font-family=\"sans-serif\">hello</text>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("xmlns=\"http://www.w3.org/2000/svg\""));
        assertTrue(result.contains("viewBox=\"0 0 400 400\""));
        assertTrue(result.contains("width=\"800\""));
        assertTrue(result.contains("height=\"800\""));
        assertTrue(result.contains("<linearGradient"));
        assertTrue(result.contains("gradientUnits=\"objectBoundingBox\""));
        assertTrue(result.contains("fill=\"url(#sunset)\""));
        assertTrue(result.contains("clip-path=\"url(#clip1)\""));
        assertTrue(result.contains("<path"));
        assertFalse(result.contains("hello"));
        assertFalse(result.contains("<text"));
        assertFalse(result.contains("font-size"));
        assertFalse(result.contains("onclick"));
        assertFalse(result.contains("style="));
    }

    @Test
    void dropsExternalReferencesAndInvalidIds() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\">"
                        + "<defs><linearGradient id=\"bad id\"><stop offset=\"0\" stop-color=\"#fff\"/></linearGradient></defs>"
                        + "<rect width=\"100\" height=\"100\" fill=\"url(https://evil.test/gradient.svg#x)\"/>"
                        + "<rect width=\"100\" height=\"100\" fill=\"url(#ok)\" id=\"ok\"/>"
                        + "<use xlink:href=\"#ok\"/>"
                        + "<a href=\"javascript:alert(1)\"><circle cx=\"10\" cy=\"10\" r=\"5\"/></a>"
                        + "<image href=\"data:image/png;base64,AAAA\"/>"
                        + "<rect width=\"10\" height=\"10\" transform=\"translate(5 5) url(https://evil.test)\"/>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("fill=\"url(#ok)\""));
        assertFalse(result.contains("evil"));
        assertFalse(result.contains("javascript"));
        assertFalse(result.contains("data:"));
        assertFalse(result.contains("xlink"));
        assertFalse(result.contains("<use"));
        assertFalse(result.contains("<image"));
        assertFalse(result.contains("<a"));
        assertFalse(result.contains("bad id"));
        assertFalse(result.contains("url(https"));
    }

    @Test
    void keepsRadialGradientFocusAndRadiusAttributes() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\">"
                        + "<defs><radialGradient id=\"shine\" cx=\"0.4\" cy=\"0.35\" r=\"0.8\" fx=\"0.3\" fy=\"0.25\" fr=\"0.1\">"
                        + "<stop offset=\"0\" stop-color=\"#ffffff\"/>"
                        + "</radialGradient></defs>"
                        + "<circle cx=\"200\" cy=\"200\" r=\"100\" fill=\"url(#shine)\"/>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("cx=\"0.4\""));
        assertTrue(result.contains("cy=\"0.35\""));
        assertTrue(result.contains("r=\"0.8\""));
        assertTrue(result.contains("fx=\"0.3\""));
        assertTrue(result.contains("fy=\"0.25\""));
        assertTrue(result.contains("fr=\"0.1\""));
    }

    @Test
    void dropsDisallowedElementsAndScriptContents() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\">"
                        + "<script>alert('x')</script>"
                        + "<foreignObject><div xmlns=\"http://www.w3.org/1999/xhtml\">bad</div></foreignObject>"
                        + "<style>.x{fill:red}</style>"
                        + "<circle cx=\"50\" cy=\"50\" r=\"20\" fill=\"#abcdef\"><script>alert(1)</script></circle>"
                        + "<rect width=\"10\" height=\"10\"/>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("fill=\"#abcdef\""));
        assertFalse(result.contains("script"));
        assertFalse(result.contains("alert"));
        assertFalse(result.contains("foreignObject"));
        assertFalse(result.contains("style"));
    }

    @Test
    void restoresHashOnBareHexColors() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\">"
                        + "<circle cx=\"50\" cy=\"50\" r=\"20\" fill=\"ffffff\" stroke=\"2b2622\"/>"
                        + "<rect width=\"10\" height=\"10\" fill=\"red\" stroke=\"url(#g1)\"/>"
                        + "<rect x=\"20\" width=\"10\" height=\"10\" fill=\"nope\"/>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("fill=\"#ffffff\""));
        assertTrue(result.contains("stroke=\"#2b2622\""));
        assertTrue(result.contains("fill=\"red\""));
        assertTrue(result.contains("stroke=\"url(#g1)\""));
        assertTrue(result.contains("fill=\"nope\""));
    }

    @Test
    void stripsTextElementsSoArtworkHasNoLabels() {
        String result = SvgIllustrationSanitizer.sanitize(
                "<svg xmlns=\"http://www.w3.org/2000/svg\">"
                        + "<title>제목</title>"
                        + "<text x=\"20\" y=\"40\" font-size=\"18\">라벨 <tspan>설명</tspan></text>"
                        + "<rect width=\"100\" height=\"100\" fill=\"#123456\"/>"
                        + "</svg>");

        assertNotNull(result);
        assertTrue(result.contains("<title>제목</title>"));
        assertTrue(result.contains("fill=\"#123456\""));
        assertFalse(result.contains("<text"));
        assertFalse(result.contains("<tspan"));
        assertFalse(result.contains("라벨"));
        assertFalse(result.contains("설명"));
        assertFalse(result.contains("font-size"));
    }

    @Test
    void truncatesExcessiveNodesInsteadOfFailing() {
        StringBuilder svg = new StringBuilder("<svg xmlns=\"http://www.w3.org/2000/svg\">");
        for (int index = 0; index < SvgIllustrationSanitizer.MAX_NODES + 50; index++) {
            svg.append("<rect width=\"1\" height=\"1\"/>");
        }
        svg.append("</svg>");

        String result = SvgIllustrationSanitizer.sanitize(svg.toString());

        assertNotNull(result);
        assertTrue(result.length() < svg.length());
    }
}
