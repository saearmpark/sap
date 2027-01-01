import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// reading.js의 화면 코드는 건너뛰고, 페이지 나눔·검색 계산만 가져와 검사합니다.
const source = readFileSync(new URL("../assets/reading.js", import.meta.url), "utf8");
const sandbox = {
  console,
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem: () => {} }
};
sandbox.window = sandbox;
createContext(sandbox);
runInContext(source, sandbox);
const {
  paginate,
  pageIndexForAnchor,
  percentOf,
  formatSize,
  snippetOf,
  charsForView,
  formatNumber,
  formatMinutes,
  filterBooks,
  chapterText,
  paginateLines,
  buildPages
} = sandbox.SAPReading;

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

test("formatNumber adds thousands separators", () => {
  assert.equal(formatNumber(0), "0");
  assert.equal(formatNumber(999), "999");
  assert.equal(formatNumber(1234567), "1,234,567");
  assert.equal(formatNumber("2500"), "2,500");
  assert.equal(formatNumber(-30), "0");
});

test("formatMinutes shows minutes and hours", () => {
  assert.equal(formatMinutes(0), "1분 미만");
  assert.equal(formatMinutes(45), "45분");
  assert.equal(formatMinutes(60), "1시간");
  assert.equal(formatMinutes(509), "8시간 29분");
});

test("filterBooks narrows by search words, category, author, and genre", () => {
  const books = [
    { title: "상록수", author: "심훈", year: 1935, genre: "장편소설", category: "한국 문학", blurb: "농촌 운동을 그린 작품" },
    { title: "날개", author: "이상", year: 1936, genre: "단편소설", category: "한국 문학", blurb: "박제가 되어 버린 천재" },
    { title: "사랑의 선물", author: "방정환 (편역)", year: 1922, genre: "세계명작", category: "세계 문학", blurb: "세계 명작 10편 번안집" },
    { title: "털보 장사", author: "오스카 와일드 · 방정환", year: 1922, genre: "동화", category: "세계 문학", blurb: "이기적인 거인 번안작" }
  ];
  const titles = (filters) => Array.from(filterBooks(books, filters), (book) => book.title);
  assert.equal(filterBooks(books, {}).length, 4);
  assert.deepEqual(titles({ query: "번안" }), ["사랑의 선물", "털보 장사"]);
  assert.deepEqual(titles({ query: "이상 날개" }), ["날개"]);
  assert.deepEqual(titles({ category: "세계 문학" }), ["사랑의 선물", "털보 장사"]);
  assert.deepEqual(titles({ category: "한국 문학", author: "심훈" }), ["상록수"]);
  assert.deepEqual(titles({ genre: "장편소설" }), ["상록수"]);
  assert.deepEqual(titles({ author: "심훈", genre: "단편소설" }), []);
  assert.deepEqual(titles({ query: "없는 작품" }), []);
  assert.equal(filterBooks(null, {}).length, 0);
});

test("chapterText joins paragraphs with blank lines", () => {
  assert.equal(chapterText({ paragraphs: ["첫 문단", "둘째 문단"] }), "첫 문단\n\n둘째 문단");
  assert.equal(chapterText({}), "");
  assert.equal(chapterText(null), "");
});

test("paginateLines wraps to columns and rows without gaps", () => {
  const text = Array.from({ length: 14 }, (_, index) => `줄 ${index} ` + "가".repeat(40)).join("\n");
  const pages = paginateLines(text, 30, 5);

  assert.ok(pages.length > 1, "should split into several pages");
  assert.equal(pages[0].start, 0);
  assert.equal(pages.at(-1).end, text.length);
  for (let index = 1; index < pages.length; index += 1) {
    assert.equal(pages[index].start, pages[index - 1].end, `page ${index} must start where the previous ended`);
  }
  for (const page of pages) assert.ok(page.end > page.start, "no empty pages");
});

test("paginateLines reserves first-page rows for a chapter heading", () => {
  const text = "가".repeat(30 * 14);
  const plain = paginateLines(text, 30, 5);
  const headed = paginateLines(text, 30, 5, 2);

  assert.equal(plain.length, 3);
  assert.equal(plain[0].end, 150);
  assert.equal(headed.length, 4);
  assert.equal(headed[0].end, 60);
  assert.equal(headed.at(-1).end, text.length);
});

test("paginateLines keeps surrogate pairs together and handles empty text", () => {
  const text = "😀".repeat(10);
  const pages = paginateLines(text, 3, 2);
  for (const page of pages) {
    const last = text.charCodeAt(page.end - 1);
    assert.ok(!(last >= 0xd800 && last <= 0xdbff), "page must not end in the middle of an emoji");
  }
  assert.equal(pages.at(-1).end, text.length);
  const empty = paginateLines("", 30, 10);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].start, 0);
  assert.equal(empty[0].end, 0);
});

test("buildPages maps chapters to contiguous anchors", () => {
  const book = {
    chapters: [
      { title: "제1장", paragraphs: ["첫 문단입니다. ".repeat(20), "둘째 문단입니다. ".repeat(20)] },
      { title: "", paragraphs: ["둘째 장의 본문입니다. ".repeat(10)] }
    ]
  };
  const built = buildPages(book, 18, 4);
  const firstText = chapterText(book.chapters[0]);
  const secondText = chapterText(book.chapters[1]);

  assert.equal(built.totalChars, firstText.length + secondText.length);
  assert.ok(built.pages.length > 2);
  assert.equal(built.pages[0].chapterIndex, 0);
  assert.equal(built.pages[0].isChapterStart, true);
  assert.equal(built.pages[0].start, 0);
  for (let index = 1; index < built.pages.length; index += 1) {
    assert.equal(built.pages[index].start, built.pages[index - 1].end);
  }
  assert.equal(built.pages.at(-1).end, built.totalChars);

  const firstOfSecond = built.pages.findIndex((page) => page.chapterIndex === 1);
  assert.ok(firstOfSecond > 0);
  assert.equal(built.pages[firstOfSecond].isChapterStart, false);
  assert.equal(built.pages[firstOfSecond].localStart, 0);
  const anchor = built.pages[firstOfSecond].start;
  assert.equal(pageIndexForAnchor(built.pages, anchor), firstOfSecond);
  const emptyBook = buildPages({ chapters: [] }, 20, 5);
  assert.equal(emptyBook.pages.length, 0);
  assert.equal(emptyBook.totalChars, 0);
});

test("paginateLines wraps English text at word boundaries when wordWrap is enabled", () => {
  const text = "It is a truth universally acknowledged that a single man in possession of a good fortune must be in want of a wife.";
  const pages = paginateLines(text, 24, 2, 2, true);
  assert.ok(pages.length > 1);
  assert.equal(pages[0].start, 0);
  assert.equal(pages.at(-1).end, text.length);
  for (let index = 0; index < pages.length - 1; index += 1) {
    assert.equal(pages[index].end, pages[index + 1].start);
    assert.equal(text[pages[index].end - 1], " ", "English line break should fall on whitespace");
  }
});

test("reading catalog entries match their book files", () => {
  const catalog = JSON.parse(readFileSync(new URL("../reading/catalog.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(catalog.books) && catalog.books.length >= 35);
  assert.ok(catalog.notice && catalog.source);
  assert.ok(catalog.books.filter((book) => book.source === "리틀시작").length >= 270,
    "expected all entries from the saved Project Jikji World Classics list");
  for (const volume of [1, 2, 3]) {
    const book = catalog.books.find((item) => item.id === `crime-and-punishment-vol-${volume}`);
    assert.ok(book, `missing Crime and Punishment volume ${volume}`);
    assert.match(book.externalUrl, new RegExp(`^https://books\\.littlesijak\\.com/read/crime-and-punishment-vol-${volume}\\?`));
  }
  const annaKarenina = catalog.books.find((book) => book.id === "anna-karenina");
  assert.equal(annaKarenina?.externalUrl, "https://books.littlesijak.com/read/anna-karenina?lang=ko");
  const capital = catalog.books.find((book) => book.id === "capital-vol-1");
  assert.equal(capital?.externalUrl, "https://books.littlesijak.com/read/capital-vol-1?lang=ko");
  for (const id of ["don-quixote-part-1", "war-and-peace-vol-1", "analects-vol-1"]) {
    const book = catalog.books.find((item) => item.id === id);
    assert.ok(book?.externalUrl, `missing external link for ${id}`);
  }

  const ids = new Set();
  let totalChars = 0;
  for (const book of catalog.books) {
    assert.match(book.id, /^[a-z0-9-]+$/, `unexpected id: ${book.id}`);
    assert.ok(!ids.has(book.id), `duplicate id: ${book.id}`);
    ids.add(book.id);
    assert.ok(book.title && book.author && book.genre && book.blurb, `missing metadata: ${book.id}`);
    assert.ok(Number.isInteger(book.year) && book.year >= -1000 && book.year <= 1950, `odd year: ${book.id}`);
    if (book.externalUrl) {
      assert.match(book.externalUrl, /^https:\/\//, `invalid externalUrl: ${book.id}`);
      assert.equal(book.sourceUrl, book.externalUrl);
      assert.equal(book.language, "ko");
      assert.equal(book.category, "세계 문학");
      continue;
    }
    assert.equal(book.rights, "퍼블릭 도메인");
    assert.match(book.sourceUrl, /^https:\/\/ko\.wikisource\.org\/wiki\//, `unexpected sourceUrl: ${book.id}`);
    assert.equal(book.language, "ko", `expected Korean book: ${book.id}`);
    assert.ok(book.category === "한국 문학" || book.category === "세계 문학", `unexpected category: ${book.id}`);
    assert.ok(Number.isInteger(book.chapterCount) && book.chapterCount > 0);
    assert.ok(Number.isInteger(book.charCount) && book.charCount > 0);
    assert.ok(Number.isInteger(book.minutes) && book.minutes > 0);

    const file = new URL(`../reading/books/${book.id}.json`, import.meta.url);
    assert.ok(existsSync(file), `missing book file for ${book.id}`);
    const payload = JSON.parse(readFileSync(file, "utf8"));
    assert.ok(Array.isArray(payload.chapters), `missing chapters: ${book.id}`);
    assert.equal(payload.chapters.length, book.chapterCount, `chapter mismatch: ${book.id}`);

    let chars = 0;
    for (const chapter of payload.chapters) {
      assert.ok(Array.isArray(chapter.paragraphs) && chapter.paragraphs.length > 0, `empty chapter: ${book.id}`);
      assert.equal(typeof chapter.title, "string");
      for (const paragraph of chapter.paragraphs) {
        assert.equal(typeof paragraph, "string");
        assert.ok(paragraph.trim().length > 0, `blank paragraph: ${book.id}`);
        assert.ok(!/\{\{|\}\}|\[\[|\]\]/.test(paragraph), `wiki markup left in ${book.id}`);
        assert.ok(!/Public domainPublic domainfalsefalse/i.test(paragraph), `license text left in ${book.id}`);
        chars += paragraph.length;
      }
    }
    assert.equal(chars, book.charCount, `charCount mismatch: ${book.id}`);
    totalChars += chars;
  }
  assert.ok(totalChars > 600000, "library should contain Korean and translated world classics");
});
