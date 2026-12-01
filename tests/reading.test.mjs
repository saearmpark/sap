import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// reading.js의 화면 코드는 건너뛰고, 페이지 나눔 계산만 가져와 검사합니다.
const source = readFileSync(new URL("../assets/reading.js", import.meta.url), "utf8");
const sandbox = {
  console,
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem: () => {} }
};
sandbox.window = sandbox;
createContext(sandbox);
runInContext(source, sandbox);
const { paginate, pageIndexForAnchor, percentOf, formatSize, snippetOf, charsForView } = sandbox.SAPReading;

function sample(lines, width) {
  return Array.from({ length: lines }, (_, index) => `문단 ${index} ` + "가".repeat(width)).join("\n");
}

test("paginate covers the whole text without gaps", () => {
  const text = sample(40, 30);
  const pages = paginate(text, 200);

  assert.ok(pages.length > 1, "should split a long text");
  assert.equal(pages[0].start, 0);
  assert.equal(pages.at(-1).end, text.length);
  for (let index = 1; index < pages.length; index += 1) {
    assert.equal(pages[index].start, pages[index - 1].end, `page ${index} must start where the previous ended`);
  }
  for (const page of pages) assert.ok(page.end > page.start, "no empty pages");
});

test("paginate prefers line breaks so pages do not cut a sentence", () => {
  const text = sample(40, 30);
  for (const page of paginate(text, 200).slice(0, -1)) {
    assert.equal(text[page.end - 1], "\n");
  }
});

test("paginate breaks a single very long line", () => {
  const text = "가".repeat(1000);
  const pages = paginate(text, 200);
  assert.equal(pages.length, 5);
  assert.equal(pages[0].start, 0);
  assert.equal(pages[0].end, 200);
  assert.equal(pages.at(-1).end, 1000);
});

test("paginate keeps surrogate pairs together", () => {
  const text = "가".repeat(199) + "😀";
  const pages = paginate(text, 200);
  for (const page of pages) {
    const last = text.charCodeAt(page.end - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "page must not end in the middle of an emoji");
  }
  assert.equal(pages.at(-1).end, text.length);
});

test("paginate always returns at least one page", () => {
  const empty = paginate("", 500);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].start, 0);
  assert.equal(empty[0].end, 0);

  const short = paginate("짧은 글", 500);
  assert.equal(short.length, 1);
  assert.equal(short[0].end, 4);
});

test("pageIndexForAnchor finds the page holding a saved position", () => {
  const pages = [{ start: 0, end: 100 }, { start: 100, end: 200 }, { start: 200, end: 260 }];
  assert.equal(pageIndexForAnchor(pages, 0), 0);
  assert.equal(pageIndexForAnchor(pages, 99), 0);
  assert.equal(pageIndexForAnchor(pages, 100), 1);
  assert.equal(pageIndexForAnchor(pages, 259), 2);
  assert.equal(pageIndexForAnchor(pages, 900), 2);
  assert.equal(pageIndexForAnchor(pages, -20), 0);
  assert.equal(pageIndexForAnchor([], 10), 0);
});

test("percentOf clamps to 0-100", () => {
  assert.equal(percentOf(50, 200), 25);
  assert.equal(percentOf(200, 200), 100);
  assert.equal(percentOf(500, 200), 100);
  assert.equal(percentOf(-10, 200), 0);
  assert.equal(percentOf(10, 0), 0);
});

test("formatSize keeps book sizes readable", () => {
  assert.equal(formatSize(0), "0B");
  assert.equal(formatSize(1023), "1023B");
  assert.equal(formatSize(1024), "1.0KB");
  assert.equal(formatSize(1536), "1.5KB");
  assert.equal(formatSize(2 * 1024 * 1024), "2.0MB");
});

test("snippetOf collapses whitespace and limits the preview", () => {
  assert.equal(snippetOf("첫 줄\n\n둘째   줄", 0, 20), "첫 줄 둘째 줄");
  assert.equal(snippetOf("가".repeat(300), 0, 300).length, 80);
  assert.equal(snippetOf(null, 0, 10), "");
});

test("charsForView stays inside safe bounds", () => {
  assert.equal(charsForView(0, 0, 0, 0), 24);
  assert.equal(charsForView(5000, 5000, 1, 1), 8000);
  const normal = charsForView(640, 480, 22, 43);
  assert.ok(normal > 24 && normal < 8000);
});
