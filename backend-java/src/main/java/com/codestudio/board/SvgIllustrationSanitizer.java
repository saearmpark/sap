package com.codestudio.board;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NamedNodeMap;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import java.io.StringReader;
import java.io.StringWriter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * AI가 만든 SVG 문자열에서 허용한 도형 요소와 속성만 남겨 안전한 정사각형 일러스트로 정리합니다.
 * 스크립트, 외부 참조, 이벤트 속성, style 태그와 속성 등은 모두 버립니다.
 */
final class SvgIllustrationSanitizer {

    static final int MAX_SVG_CHARS = 80_000;
    static final int MAX_NODES = 2_500;
    static final String DEFAULT_VIEW_BOX = "0 0 800 800";

    private static final String SVG_NS = "http://www.w3.org/2000/svg";
    private static final String XMLNS_NS = "http://www.w3.org/2000/xmlns/";
    private static final int MAX_ATTRIBUTE_VALUE = 20_000;
    private static final int MAX_TEXT_LENGTH = 200;

    private static final Map<String, String> ELEMENTS = lookup(
            "svg", "g", "defs", "title", "desc", "rect", "circle", "ellipse", "line",
            "polyline", "polygon", "path", "linearGradient", "radialGradient", "stop",
            "clipPath", "mask", "pattern");
    private static final Map<String, String> ATTRIBUTES = lookup(
            "viewBox", "width", "height", "preserveAspectRatio",
            "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
            "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
            "stroke-miterlimit", "opacity", "transform", "vector-effect", "paint-order",
            "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr", "d", "points",
            "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
            "spreadMethod", "patternUnits", "patternContentUnits", "patternTransform",
            "clip-path", "clipPathUnits", "mask", "maskUnits", "id",
            "shape-rendering", "color-interpolation");
    private static final List<String> TEXT_PARENTS = List.of("title", "desc");
    private static final Set<String> ARTWORK_ELEMENTS = Set.of(
            "rect", "circle", "ellipse", "line", "polyline", "polygon", "path");

    private static final Pattern BARE_HEX_COLOR =
            Pattern.compile("([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})");
    private static final Set<String> COLOR_ATTRIBUTES = Set.of("fill", "stroke", "stop-color");
    private static final Pattern ID_PATTERN = Pattern.compile("[A-Za-z_][A-Za-z0-9_-]{0,63}");
    private static final Pattern URL_REF_PATTERN =
            Pattern.compile("url\\(\\s*#([A-Za-z_][A-Za-z0-9_-]{0,63})\\s*\\)", Pattern.CASE_INSENSITIVE);
    private static final Pattern TRANSFORM_PATTERN = Pattern.compile("[A-Za-z0-9(),.+%\\-\\s]+");
    private static final Pattern NUMBER_PATTERN = Pattern.compile("-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)");
    private static final List<String> FORBIDDEN_PARTS = List.of(
            "javascript:", "vbscript:", "data:", "expression(", "@import", "http:", "https:",
            "file:", "<", ">", "&", "\\");

    private SvgIllustrationSanitizer() {
    }

    private static Map<String, String> lookup(String... names) {
        Map<String, String> result = new LinkedHashMap<>();
        for (String name : names) {
            result.put(name.toLowerCase(Locale.ROOT), name);
        }
        return Map.copyOf(result);
    }

    /**
     * SVG 문자열을 정리해 안전한 SVG 문자열로 돌려주고, 그림으로 쓸 수 없으면 null을 돌려줍니다.
     */
    static String sanitize(String rawSvg) {
        if (rawSvg == null) {
            return null;
        }
        String sourceText = rawSvg.trim();
        if (sourceText.isEmpty() || sourceText.length() > MAX_SVG_CHARS) {
            return null;
        }
        Element sourceRoot;
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
            factory.setXIncludeAware(false);
            factory.setExpandEntityReferences(false);
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
            DocumentBuilder builder = factory.newDocumentBuilder();
            builder.setEntityResolver((publicId, systemId) -> new InputSource(new StringReader("")));
            Document source = builder.parse(new InputSource(new StringReader(sourceText)));
            sourceRoot = source.getDocumentElement();
        } catch (Exception error) {
            return null;
        }
        if (sourceRoot == null || !"svg".equalsIgnoreCase(localName(sourceRoot))) {
            return null;
        }
        if (sourceRoot.getNamespaceURI() != null && !SVG_NS.equals(sourceRoot.getNamespaceURI())) {
            return null;
        }

        Document target;
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);
            target = factory.newDocumentBuilder().newDocument();
        } catch (Exception error) {
            return null;
        }
        Limits limits = new Limits();
        Element targetRoot = copyElement(target, sourceRoot, true, limits, 0);
        if (targetRoot == null) {
            return null;
        }
        String viewBox = normalizeViewBox(sourceRoot.getAttribute("viewBox"));
        targetRoot.setAttribute("viewBox", viewBox == null ? DEFAULT_VIEW_BOX : viewBox);
        targetRoot.setAttribute("width", "800");
        targetRoot.setAttribute("height", "800");
        target.appendChild(targetRoot);
        if (!hasArtwork(targetRoot)) {
            return null;
        }

        try {
            TransformerFactory factory = TransformerFactory.newInstance();
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
            factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_STYLESHEET, "");
            Transformer transformer = factory.newTransformer();
            transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");
            transformer.setOutputProperty(OutputKeys.ENCODING, "UTF-8");
            StringWriter writer = new StringWriter();
            transformer.transform(new DOMSource(target), new StreamResult(writer));
            String result = writer.toString().trim();
            if (result.isEmpty() || result.length() > MAX_SVG_CHARS || !result.startsWith("<svg")) {
                return null;
            }
            return result;
        } catch (Exception error) {
            return null;
        }
    }

    private static final class Limits {
        int nodes;
    }

    private static Element copyElement(Document target, Element source, boolean root, Limits limits, int depth) {
        if (depth > 32 || ++limits.nodes > MAX_NODES) {
            return null;
        }
        String namespace = source.getNamespaceURI();
        if (namespace != null && !SVG_NS.equals(namespace)) {
            return null;
        }
        String canonical = ELEMENTS.get(localName(source).toLowerCase(Locale.ROOT));
        if (canonical == null || (root && !"svg".equals(canonical))) {
            return null;
        }
        Element copy = target.createElementNS(SVG_NS, canonical);
        NamedNodeMap attributes = source.getAttributes();
        for (int index = 0; index < attributes.getLength(); index++) {
            Node attribute = attributes.item(index);
            String attrNamespace = attribute.getNamespaceURI();
            if (XMLNS_NS.equals(attrNamespace)) {
                continue;
            }
            String rawName = attribute.getLocalName() != null ? attribute.getLocalName() : attribute.getNodeName();
            if (rawName == null) {
                continue;
            }
            String lowerName = rawName.toLowerCase(Locale.ROOT);
            if ("xmlns".equals(lowerName) || lowerName.startsWith("xmlns:")) {
                continue;
            }
            if (attrNamespace != null && !SVG_NS.equals(attrNamespace)) {
                continue;
            }
            String canonicalAttribute = ATTRIBUTES.get(lowerName);
            if (canonicalAttribute == null) {
                continue;
            }
            if (root && ("width".equals(canonicalAttribute) || "height".equals(canonicalAttribute)
                    || "viewBox".equals(canonicalAttribute))) {
                continue;
            }
            String value = attribute.getNodeValue();
            if (!isSafeAttribute(canonicalAttribute, value)) {
                continue;
            }
            copy.setAttribute(canonicalAttribute, normalizeAttributeValue(canonicalAttribute, value));
        }

        NodeList children = source.getChildNodes();
        for (int index = 0; index < children.getLength(); index++) {
            Node child = children.item(index);
            if (child.getNodeType() == Node.ELEMENT_NODE) {
                Element childCopy = copyElement(target, (Element) child, false, limits, depth + 1);
                if (childCopy != null) {
                    copy.appendChild(childCopy);
                }
            } else if (child.getNodeType() == Node.TEXT_NODE || child.getNodeType() == Node.CDATA_SECTION_NODE) {
                if (TEXT_PARENTS.contains(canonical)) {
                    String text = sanitizeText(child.getNodeValue());
                    if (!text.isEmpty()) {
                        copy.appendChild(target.createTextNode(text));
                    }
                }
            }
        }
        return copy;
    }

    private static boolean hasArtwork(Element element) {
        NodeList children = element.getChildNodes();
        for (int index = 0; index < children.getLength(); index++) {
            Node child = children.item(index);
            if (child.getNodeType() != Node.ELEMENT_NODE) {
                continue;
            }
            Element childElement = (Element) child;
            String name = childElement.getLocalName() != null
                    ? childElement.getLocalName()
                    : childElement.getNodeName();
            if ("defs".equals(name) || "title".equals(name) || "desc".equals(name)) {
                continue;
            }
            if (ARTWORK_ELEMENTS.contains(name)) {
                return true;
            }
            if (hasArtwork(childElement)) {
                return true;
            }
        }
        return false;
    }

    private static String localName(Element element) {
        String name = element.getLocalName() != null ? element.getLocalName() : element.getNodeName();
        if (name == null) {
            return "";
        }
        int colon = name.indexOf(':');
        return colon >= 0 ? name.substring(colon + 1) : name;
    }

    private static String normalizeAttributeValue(String name, String rawValue) {
        String value = rawValue.trim();
        if (COLOR_ATTRIBUTES.contains(name) && BARE_HEX_COLOR.matcher(value).matches()) {
            return "#" + value;
        }
        return value;
    }

    private static boolean isSafeAttribute(String name, String rawValue) {
        if (rawValue == null) {
            return false;
        }
        String value = rawValue.trim();
        if (value.isEmpty()) {
            return false;
        }
        int maxLength = "d".equals(name) ? MAX_ATTRIBUTE_VALUE : 2_000;
        if (value.length() > maxLength) {
            return false;
        }
        if ("id".equals(name)) {
            return ID_PATTERN.matcher(value).matches();
        }
        if ("transform".equals(name) || name.endsWith("Transform")) {
            if (!TRANSFORM_PATTERN.matcher(value).matches()) {
                return false;
            }
        }
        String lower = value.toLowerCase(Locale.ROOT);
        for (String forbidden : FORBIDDEN_PARTS) {
            if (lower.contains(forbidden)) {
                return false;
            }
        }
        if (lower.contains("url(")) {
            String remaining = URL_REF_PATTERN.matcher(value).replaceAll("");
            if (remaining.toLowerCase(Locale.ROOT).contains("url(")) {
                return false;
            }
        }
        for (int index = 0; index < value.length(); index++) {
            char character = value.charAt(index);
            if (character < 0x20 && character != '\t' && character != '\n' && character != '\r') {
                return false;
            }
        }
        return true;
    }

    private static String normalizeViewBox(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String[] parts = raw.trim().split("[\\s,]+");
        if (parts.length != 4) {
            return null;
        }
        double[] numbers = new double[4];
        for (int index = 0; index < 4; index++) {
            Matcher matcher = NUMBER_PATTERN.matcher(parts[index]);
            if (!matcher.matches()) {
                return null;
            }
            try {
                numbers[index] = Double.parseDouble(parts[index]);
            } catch (NumberFormatException error) {
                return null;
            }
            if (!Double.isFinite(numbers[index]) || Math.abs(numbers[index]) > 4096) {
                return null;
            }
        }
        if (numbers[2] <= 0 || numbers[3] <= 0 || numbers[2] > 4096 || numbers[3] > 4096) {
            return null;
        }
        return String.join(" ", parts);
    }

    private static String sanitizeText(String raw) {
        if (raw == null) {
            return "";
        }
        StringBuilder result = new StringBuilder();
        int count = 0;
        for (int index = 0; index < raw.length() && count < MAX_TEXT_LENGTH; ) {
            int codePoint = raw.codePointAt(index);
            index += Character.charCount(codePoint);
            if (codePoint == '\n' || codePoint == '\r' || codePoint == '\t' || codePoint >= 0x20) {
                if (Character.isISOControl(codePoint)) {
                    continue;
                }
                result.appendCodePoint(codePoint);
                count++;
            }
        }
        return result.toString().trim();
    }
}
