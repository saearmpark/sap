/* 독서: 한국어 공익 문학 서재와 책처럼 넘겨 읽는 리더.
   페이지 나눔·검색·진행률 계산은 화면 없이도 검사할 수 있도록 window.SAPReading으로 노출합니다. */
(() => {
  const PROGRESS_KEY = "sap-reading-progress-v1";
  const BOOKMARKS_KEY = "sap-reading-bookmarks-v1";
  const SETTINGS_KEY = "sap-reading-settings-v1";
  const LEGACY_FONT_KEY = "sap-reading-font";
  const FONT_STEPS = [14, 16, 18, 20, 22, 24, 26, 29, 32];
  const DEFAULT_FONT_SIZE = 20;
  const LINE_HEIGHTS = [
    { value: 1.7, label: "좁게" },
    { value: 1.95, label: "보통" },
    { value: 2.25, label: "넓게" }
  ];
  const DEFAULT_LINE_INDEX = 1;
  const SCENE_BREAK = "* * *";
  const COVER_TONES = [
    { bg: "#31424e", ink: "#f4efe4", accent: "#d9b36c" },
    { bg: "#5b2f2f", ink: "#f8eee4", accent: "#e1b877" },
    { bg: "#2f4a3c", ink: "#f1f5ec", accent: "#d6c27a" },
    { bg: "#3d3553", ink: "#f3eff8", accent: "#c7b8e6" },
    { bg: "#57432d", ink: "#fbf1df", accent: "#e7c27d" },
    { bg: "#264653", ink: "#f0f4f5", accent: "#e9c46a" },
    { bg: "#4a2f3d", ink: "#f9edf2", accent: "#deb7c8" },
    { bg: "#3d4a2d", ink: "#f5f6ec", accent: "#d6d38a" }
  ];

  // ---------- 계산만 하는 함수 ----------

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
    ));
  }

  // 글자 수 목표에 맞춰 장을 나누되, 가능하면 줄바꿈에서 자릅니다.
  function paginate(text, targetChars) {
    const source = String(text == null ? "" : text);
    const total = source.length;
    const size = Math.max(60, Math.floor(Number(targetChars)) || 800);
    const pages = [];
    let start = 0;
    let guard = 0;
    while (start < total && guard < 500000) {
      guard += 1;
      let end = Math.min(total, start + size);
      if (end < total) {
        const floor = start + Math.floor(size * 0.55);
        for (let index = end - 1; index >= floor; index -= 1) {
          if (source.charCodeAt(index) === 10) {
            end = index + 1;
            break;
          }
        }
        // 이모지처럼 두 칸을 쓰는 글자가 잘리지 않게 합니다.
        const last = source.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end -= 1;
        if (end <= start) end = Math.min(total, start + size);
      }
      pages.push({ start, end });
      start = end;
    }
    return pages.length ? pages : [{ start: 0, end: 0 }];
  }

  // 저장된 글자 위치(anchor)가 몇 번째 쪽에 속하는지 찾습니다.
  function pageIndexForAnchor(pages, anchor) {
    const target = Math.max(0, Math.floor(Number(anchor)) || 0);
    if (!pages || !pages.length) return 0;
    let low = 0;
    let high = pages.length - 1;
    let found = 0;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (pages[middle].start <= target) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  }

  function percentOf(value, total) {
    const whole = Number(total) || 0;
    if (whole <= 0) return 0;
    const ratio = Math.max(0, Number(value) || 0) / whole;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }

  function formatSize(bytes) {
    const units = ["B", "KB", "MB"];
    let size = Math.max(0, Number(bytes) || 0);
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    return unit === 0 ? `${Math.round(size)}B` : `${size.toFixed(1)}${units[unit]}`;
  }

  // 책갈피에 보여 줄 짧은 미리보기 문장.
  function snippetOf(text, start, end) {
    const source = String(text == null ? "" : text);
    const from = Math.max(0, Math.min(source.length, Math.floor(Number(start)) || 0));
    const to = Math.max(from, Math.min(source.length, Math.floor(Number(end)) || from));
    return source.slice(from, to).replace(/\s+/g, " ").trim().slice(0, 80);
  }

  // 화면 크기와 글자 크기로 한 장에 들어갈 글자 수를 어림합니다.
  function charsForView(width, height, charWidth, lineHeight) {
    const perLine = Math.max(6, Math.floor((Number(width) || 0) / Math.max(Number(charWidth) || 4, 4)));
    const rows = Math.max(2, Math.floor((Number(height) || 0) / Math.max(Number(lineHeight) || 8, 8)));
    return Math.max(24, Math.min(8000, Math.round(perLine * rows * 0.94)));
  }

  function formatNumber(value) {
    const rounded = Math.max(0, Math.round(Number(value) || 0));
    return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function formatMinutes(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (total <= 0) return "1분 미만";
    if (total < 60) return `${total}분`;
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${hours}시간 ${rest}분` : `${hours}시간`;
  }

  // 검색어·분류·작가·갈래 조건에 맞는 책만 골라냅니다.
  function filterBooks(books, filters) {
    const list = Array.isArray(books) ? books : [];
    const options = filters || {};
    const query = String(options.query == null ? "" : options.query).trim().toLocaleLowerCase("ko");
    const category = String(options.category == null ? "" : options.category).trim();
    const author = String(options.author == null ? "" : options.author).trim();
    const genre = String(options.genre == null ? "" : options.genre).trim();
    return list.filter((book) => {
      if (!book) return false;
      if (category && (book.category || "한국 문학") !== category) return false;
      if (author && book.author !== author) return false;
      if (genre && book.genre !== genre) return false;
      if (!query) return true;
      const haystack = [book.title, book.author, book.year, book.genre, book.category, book.source, book.blurb]
        .filter((part) => part != null && part !== "")
        .join(" ")
        .toLocaleLowerCase("ko");
      return query.split(/\s+/).every((token) => haystack.includes(token));
    });
  }

  function chapterText(chapter) {
    const paragraphs = chapter && Array.isArray(chapter.paragraphs) ? chapter.paragraphs : [];
    return paragraphs.join("\n\n");
  }

  // 글자 폭(columns)과 줄 수(rows)를 기준으로 실제 책 쪽처럼 페이지 경계를 잡습니다.
  function paginateLines(text, columns, rows, firstRows, wordWrap) {
    const source = String(text == null ? "" : text);
    const cols = Math.max(2, Math.floor(Number(columns)) || 30);
    const maxRows = Math.max(1, Math.floor(Number(rows)) || 12);
    const headRows = Math.max(1, Math.min(maxRows, Math.floor(Number(firstRows)) || maxRows));
    if (!source) return [{ start: 0, end: 0 }];

    const visualLines = [];
    let position = 0;
    while (position <= source.length) {
      const newline = source.indexOf("\n", position);
      const lineEnd = newline === -1 ? source.length : newline;
      const length = lineEnd - position;
      if (length > 0) {
        let offset = 0;
        while (offset < length) {
          let chunk = Math.min(cols, length - offset);
          if (offset + chunk < length) {
            if (wordWrap) {
              const sliceStart = position + offset;
              const maxEnd = sliceStart + chunk;
              let spaceIdx = -1;
              for (let idx = maxEnd; idx > sliceStart + Math.floor(cols * 0.45); idx -= 1) {
                if (source[idx] === " ") {
                  spaceIdx = idx;
                  break;
                }
              }
              if (spaceIdx > sliceStart) chunk = spaceIdx - sliceStart + 1;
            }
            const code = source.charCodeAt(position + offset + chunk - 1);
            if (code >= 0xd800 && code <= 0xdbff) chunk -= 1;
            if (chunk < 1) chunk = 1;
          }
          visualLines.push({ start: position + offset, end: position + offset + chunk });
          offset += chunk;
        }
      }
      if (newline === -1) break;
      position = newline + 1;
      if (position >= source.length) break;
    }
    if (!visualLines.length) return [{ start: 0, end: source.length }];

    const pages = [];
    let lineIndex = 0;
    let pageStart = 0;
    let first = true;
    let guard = 0;
    while (lineIndex < visualLines.length && guard < 1000000) {
      guard += 1;
      const capacity = first ? headRows : maxRows;
      const nextIndex = Math.min(visualLines.length, lineIndex + capacity);
      let pageEnd = nextIndex < visualLines.length ? visualLines[nextIndex].start : source.length;
      if (pageEnd <= pageStart) pageEnd = Math.min(source.length, pageStart + 1);
      pages.push({ start: pageStart, end: pageEnd });
      pageStart = pageEnd;
      lineIndex = nextIndex;
      first = false;
    }
    if (pages.length && pages[pages.length - 1].end < source.length) {
      pages[pages.length - 1].end = source.length;
    }
    return pages.length ? pages : [{ start: 0, end: source.length }];
  }

  // 책 전체를 장별로 나누고 각 쪽에 전체 글자 위치(anchor)를 붙입니다.
  function buildPages(book, columns, rows) {
    const chapters = book && Array.isArray(book.chapters) ? book.chapters : [];
    const wordWrap = Boolean(book && book.language === "en");
    const pages = [];
    let offset = 0;
    for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex += 1) {
      const chapter = chapters[chapterIndex];
      const text = chapterText(chapter);
      const hasTitle = Boolean(chapter && chapter.title);
      const ranges = paginateLines(
        text,
        columns,
        rows,
        hasTitle ? Math.max(1, Math.floor(Number(rows) || 12) - 3) : rows,
        wordWrap
      );
      for (let localIndex = 0; localIndex < ranges.length; localIndex += 1) {
        const range = ranges[localIndex];
        pages.push({
          chapterIndex,
          localStart: range.start,
          localEnd: range.end,
          start: offset + range.start,
          end: offset + range.end,
          isChapterStart: localIndex === 0 && hasTitle
        });
      }
      offset += text.length;
    }
    return { pages, totalChars: offset };
  }

  window.SAPReading = {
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
  };

  // ---------- 화면 ----------

  const app = document.getElementById("reading-app");
  if (!app) return;

  const shelfView = document.getElementById("shelf-view");
  const readerView = document.getElementById("reader-view");
  const bookList = document.getElementById("book-list");
  const librarySearch = document.getElementById("library-search");
  const categoryFilter = document.getElementById("category-filter");
  const authorFilter = document.getElementById("author-filter");
  const genreFilter = document.getElementById("genre-filter");
  const filterReset = document.getElementById("filter-reset");
  const libraryStatus = document.getElementById("library-status");
  const libraryRetry = document.getElementById("library-retry");
  const libraryCount = document.getElementById("library-count");
  const libraryStats = document.getElementById("library-stats");
  const libraryProvenance = document.getElementById("library-provenance");

  const stage = document.getElementById("page-stage");
  const pageEl = document.getElementById("page");
  const pageText = document.getElementById("page-text");
  const pageChapter = document.getElementById("page-chapter");
  const pageNumber = document.getElementById("page-number");
  const pagePercent = document.getElementById("page-percent");
  const pageIndicator = document.getElementById("page-indicator");
  const progressBar = document.getElementById("progress-bar");
  const progressTrack = document.getElementById("progress-track");
  const readerTitle = document.getElementById("reader-title");
  const readerAuthor = document.getElementById("reader-author");
  const readerStatus = document.getElementById("reader-status");
  const prevPage = document.getElementById("prev-page");
  const nextPage = document.getElementById("next-page");
  const fontSmaller = document.getElementById("font-smaller");
  const fontLarger = document.getElementById("font-larger");
  const lineHeightToggle = document.getElementById("line-height-toggle");
  const bookmarkAdd = document.getElementById("bookmark-add");
  const bookmarkList = document.getElementById("bookmark-list");
  const bookmarkEmpty = document.getElementById("bookmark-empty");
  const bookmarkPanel = document.getElementById("bookmark-panel");
  const bookmarkCount = document.getElementById("bookmark-count");
  const bookmarkToggle = document.getElementById("bookmark-toggle");
  const tocPanel = document.getElementById("toc-panel");
  const tocToggle = document.getElementById("toc-toggle");
  const tocInfo = document.getElementById("toc-info");
  const tocList = document.getElementById("toc-list");
  const fullscreenButton = document.getElementById("reading-fullscreen");
  const measureEl = document.getElementById("reading-measure");

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  function loadProgressStore() {
    const stored = readJson(PROGRESS_KEY, {});
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
    return stored;
  }

  function loadBookmarkStore() {
    const stored = readJson(BOOKMARKS_KEY, {});
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
    return stored;
  }

  function nearestFontSize(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return DEFAULT_FONT_SIZE;
    return FONT_STEPS.reduce(
      (best, size) => (Math.abs(size - number) < Math.abs(best - number) ? size : best),
      FONT_STEPS[0]
    );
  }

  function nearestLineHeight(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return LINE_HEIGHTS[DEFAULT_LINE_INDEX].value;
    return LINE_HEIGHTS.reduce(
      (best, item) => (Math.abs(item.value - number) < Math.abs(best.value - number) ? item : best),
      LINE_HEIGHTS[0]
    ).value;
  }

  function loadSettings() {
    const saved = readJson(SETTINGS_KEY, null);
    let fontSize = saved && typeof saved === "object" ? saved.fontSize : null;
    if (!Number.isFinite(Number(fontSize))) {
      try {
        const legacy = Number(localStorage.getItem(LEGACY_FONT_KEY));
        if (Number.isFinite(legacy) && legacy > 0) fontSize = legacy;
      } catch {}
    }
    const lineHeight = saved && typeof saved === "object" ? saved.lineHeight : null;
    return {
      fontSize: nearestFontSize(fontSize),
      lineHeight: nearestLineHeight(lineHeight)
    };
  }

  let progressStore = loadProgressStore();
  let bookmarkStore = loadBookmarkStore();
  let settings = loadSettings();
  let catalog = [];
  let catalogMeta = null;
  let filterState = { query: "", category: "", author: "", genre: "" };
  let current = null;
  let openRequestId = 0;
  let resizeTimer = 0;
  let chromeTimer = 0;
  let pointerY = -1;
  let touchStart = null;

  function setLibraryStatus(message, isError) {
    libraryStatus.textContent = message || "";
    libraryStatus.classList.toggle("is-error", Boolean(isError));
  }

  function setReaderStatus(message) {
    readerStatus.textContent = message || "";
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(String(value || ""), location.href);
      return /^https?:$/.test(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function progressFor(id) {
    const entry = progressStore && progressStore[id];
    if (!entry || typeof entry !== "object") return null;
    const percent = Math.max(0, Math.min(100, Math.round(Number(entry.percent) || 0)));
    const anchor = Math.max(0, Math.floor(Number(entry.anchor) || 0));
    const updatedAt = Number(entry.updatedAt) || 0;
    if (!percent && !anchor) return null;
    return { anchor, percent, updatedAt };
  }

  function coverStyle(book) {
    const text = String(book && book.id ? book.id : book && book.title ? book.title : "");
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
    }
    const tone = COVER_TONES[hash % COVER_TONES.length];
    return `--cover-bg:${tone.bg};--cover-ink:${tone.ink};--cover-accent:${tone.accent};`;
  }

  function isExternalBook(book) {
    return Boolean(book && book.externalUrl);
  }

  function renderStats() {
    if (!catalog.length) {
      libraryStats.textContent = "";
      return;
    }
    const authors = new Set(catalog.map((book) => book.author).filter(Boolean));
    const localBooks = catalog.filter((book) => !isExternalBook(book));
    const externalCount = catalog.length - localBooks.length;
    const chars = localBooks.reduce((sum, book) => sum + (Number(book.charCount) || 0), 0);
    const categories = new Set(catalog.map((book) => book.category || "한국 문학"));
    const parts = [`전체 ${catalog.length}편`];
    if (localBooks.length) parts.push(`서재 수록 ${localBooks.length}편`);
    if (externalCount) parts.push(`외부 읽기 ${externalCount}편`);
    parts.push(`작가 ${authors.size}명`, `${categories.size}개 분류`);
    if (chars) parts.push(`서재 본문 ${formatNumber(chars)}자`);
    libraryStats.textContent = parts.join(" · ");
  }

  function renderProvenance() {
    if (!catalogMeta) return;
    const notice = catalogMeta.notice || "한국 문학과 일부 세계 명작 본문은 한국어 위키문헌 퍼블릭 도메인 자료를 정리했고, 세계 고전 외부 읽기 링크는 리틀시작에서 확인할 수 있습니다.";
    const localCount = catalog.filter((book) => !isExternalBook(book)).length;
    const externalCount = catalog.length - localCount;
    const sources = [
      `<a href="https://ko.wikisource.org/" target="_blank" rel="noopener noreferrer">한국어 위키문헌</a> 퍼블릭 도메인 ${localCount}편`
    ];
    if (externalCount) {
      sources.push(`<a href="https://books.littlesijak.com/" target="_blank" rel="noopener noreferrer">리틀시작</a> 외부 읽기 ${externalCount}편`);
    }
    libraryProvenance.innerHTML = `${escapeHtml(notice)} 본문 출처: ${sources.join(" · ")}.`;
  }

  function setSelectOptions(select, values, allLabel) {
    if (!select) return;
    const previous = select.value;
    select.innerHTML = [
      `<option value="">${escapeHtml(allLabel)}</option>`,
      ...values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
    ].join("");
    if (values.includes(previous)) select.value = previous;
  }

  function updateFilterOptions() {
    const categories = [...new Set(catalog.map((book) => book.category || "한국 문학"))];
    const authors = [...new Set(catalog.map((book) => book.author).filter(Boolean))]
      .sort((left, right) => left.localeCompare(right, "ko"));
    const genres = [...new Set(catalog.map((book) => book.genre).filter(Boolean))];
    setSelectOptions(categoryFilter, categories, "모든 분류");
    setSelectOptions(authorFilter, authors, "모든 작가");
    setSelectOptions(genreFilter, genres, "모든 갈래");
  }

  function renderCatalog() {
    const filtered = filterBooks(catalog, filterState).sort((left, right) => (
      String(left.title || "").localeCompare(String(right.title || ""), "ko")
      || String(left.author || "").localeCompare(String(right.author || ""), "ko")
      || String(left.id || "").localeCompare(String(right.id || ""), "ko")
    ));
    const isFiltered = Boolean(filterState.query || filterState.category || filterState.author || filterState.genre);
    libraryCount.textContent = catalog.length
      ? (isFiltered ? `${filtered.length}편 / 전체 ${catalog.length}편` : `${catalog.length}편`)
      : "";
    filterReset.hidden = !isFiltered;

    if (!catalog.length) {
      bookList.innerHTML = "";
      return;
    }
    if (!filtered.length) {
      bookList.innerHTML = '<li class="reading-empty">조건에 맞는 작품이 없습니다. 검색어나 필터를 바꿔 보세요.</li>';
      return;
    }
    bookList.innerHTML = filtered.map((book) => {
      const progress = progressFor(book.id);
      const percent = progress ? progress.percent : 0;
      const external = isExternalBook(book);
      const externalUrl = external ? safeHttpUrl(book.externalUrl) : "";
      const state = external
        ? "외부 사이트에서 읽기"
        : progress && percent >= 100
        ? "다 읽음"
        : progress && percent > 0
          ? `${percent}% · 이어 읽기`
          : "아직 읽지 않음";
      const genreLabel = book.genre === "장편소설" ? "장편" : book.genre === "단편소설" ? "단편" : (book.genre || "");
      const langBadge = book.language === "en" ? '<span class="reading-book-lang">EN</span>' : "";
      const metaParts = [book.author, `${book.year}년`];
      if (!external) metaParts.push(formatMinutes(book.minutes));
      if (Number(book.chapterCount) > 1) metaParts.push(`${book.chapterCount}장`);
      const href = externalUrl || (external ? "" : `reading.html?book=${encodeURIComponent(book.id)}`);
      if (!href) {
        return `<li class="reading-shelf-item"><span class="reading-book"><span class="reading-book-info"><span class="reading-book-title">${escapeHtml(book.title)}</span><span class="reading-book-meta">외부 읽기 링크가 올바르지 않습니다.</span></span></span></li>`;
      }
      return `<li class="reading-shelf-item">
        <a class="reading-book" href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ` data-book-id="${escapeHtml(book.id)}"`}>
          <span class="reading-cover" style="${coverStyle(book)}" aria-hidden="true">
            <span class="reading-cover-author">${escapeHtml(book.author)}</span>
            <span class="reading-cover-title">${escapeHtml(book.title)}</span>
            <span class="reading-cover-year">${escapeHtml(String(book.year))}</span>
          </span>
          <span class="reading-book-info">
            <span class="reading-book-head">
              <span class="reading-book-title">${escapeHtml(book.title)}</span>
              <span class="reading-book-badges">${langBadge}<span class="reading-book-genre">${escapeHtml(genreLabel)}</span></span>
            </span>
            <span class="reading-book-meta">${escapeHtml(metaParts.join(" · "))}</span>
            <span class="reading-book-blurb">${escapeHtml(book.blurb || "")}</span>
            <span class="reading-book-foot">
              <span class="reading-book-progress" role="img" aria-label="읽은 양 ${percent}%"><span style="width:${percent}%"></span></span>
              <span class="reading-book-state">${escapeHtml(state)}</span>
            </span>
          </span>
        </a>
      </li>`;
    }).join("");
  }

  async function loadCatalog() {
    libraryRetry.hidden = true;
    setLibraryStatus("서재를 불러오는 중...");
    bookList.innerHTML = '<li class="reading-empty">서재를 불러오는 중...</li>';
    try {
      const response = await fetch("reading/catalog.json", { cache: "no-cache" });
      if (!response.ok) throw new Error("서재를 불러오지 못했습니다.");
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.books)) throw new Error("서재 데이터가 올바르지 않습니다.");
      catalog = payload.books.filter((book) => book && typeof book.id === "string" && book.id);
      catalogMeta = payload;
      updateFilterOptions();
      renderStats();
      renderCatalog();
      renderProvenance();
      setLibraryStatus("");
      const initial = new URLSearchParams(location.search).get("book");
      if (initial) {
        if (catalog.some((book) => book.id === initial)) {
          await openBook(initial, { pushHistory: false });
        } else {
          setLibraryStatus("요청한 작품을 찾을 수 없습니다.", true);
        }
      }
    } catch (error) {
      catalog = [];
      catalogMeta = null;
      bookList.innerHTML = "";
      renderStats();
      renderCatalog();
      setLibraryStatus(error && error.message ? error.message : "서재를 불러오지 못했습니다.", true);
      libraryRetry.hidden = false;
    }
  }

  function normalizeBookmark(value) {
    if (!value || typeof value !== "object") return null;
    const anchor = Math.max(0, Math.floor(Number(value.anchor) || 0));
    const percent = Math.max(0, Math.min(100, Math.round(Number(value.percent) || 0)));
    const snippet = String(value.snippet == null ? "" : value.snippet).replace(/\s+/g, " ").trim().slice(0, 80) || "책갈피";
    const id = String(value.id == null || value.id === "" ? `${anchor}-${percent}` : value.id);
    return { id, anchor, percent, snippet };
  }

  function saveBookmarks() {
    if (!current) return;
    bookmarkStore = bookmarkStore && typeof bookmarkStore === "object" && !Array.isArray(bookmarkStore) ? bookmarkStore : {};
    bookmarkStore[current.book.id] = current.bookmarks;
    writeJson(BOOKMARKS_KEY, bookmarkStore);
  }

  function saveProgress() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    const percent = current.index === current.pages.length - 1
      ? 100
      : percentOf(page.end, current.totalChars || 1);
    progressStore[current.book.id] = { anchor: page.start, percent, updatedAt: Date.now() };
    writeJson(PROGRESS_KEY, progressStore);
  }

  function applySettings() {
    const fontIndex = Math.max(0, FONT_STEPS.indexOf(settings.fontSize));
    fontSmaller.disabled = fontIndex <= 0;
    fontLarger.disabled = fontIndex >= FONT_STEPS.length - 1;
    const lineIndex = Math.max(0, LINE_HEIGHTS.findIndex((item) => Math.abs(item.value - settings.lineHeight) < 0.01));
    lineHeightToggle.textContent = `행간 ${LINE_HEIGHTS[lineIndex].label}`;
    lineHeightToggle.setAttribute("aria-label", `줄간격 ${LINE_HEIGHTS[lineIndex].label}, 누르면 바꾸기`);
    document.documentElement.style.setProperty("--reading-font", `${settings.fontSize}px`);
    document.documentElement.style.setProperty("--reading-line-height", String(settings.lineHeight));
  }

  function renderTocPanel() {
    if (!current) return;
    const book = current.book;
    const sourceUrl = safeHttpUrl(book.sourceUrl || "https://ko.wikisource.org/");
    tocInfo.innerHTML = `
      <p class="reading-info-title">${escapeHtml(book.title)}</p>
      <p class="reading-info-meta">${escapeHtml(book.author)} · ${escapeHtml(String(book.year || ""))}년 · ${escapeHtml(book.genre || "")}</p>
      <p class="reading-info-blurb">${escapeHtml(book.blurb || "")}</p>
      <p class="reading-info-source">${escapeHtml(book.rights || "퍼블릭 도메인")} · <a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(book.source || "한국어 위키문헌")} 원문 보기</a></p>`;
    const chapters = Array.isArray(book.chapters) ? book.chapters : [];
    tocList.innerHTML = chapters.map((chapter, index) => `
      <li>
        <button type="button" class="reading-toc-item" data-chapter="${index}">
          <span class="reading-toc-number">${index + 1}</span>
          <span class="reading-toc-label">${escapeHtml(chapter.title || "본문")}</span>
        </button>
      </li>`).join("");
    updateTocActive();
  }

  function updateTocActive() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    tocList.querySelectorAll("[data-chapter]").forEach((button) => {
      const active = Number(button.dataset.chapter) === page.chapterIndex;
      button.classList.toggle("is-current", active);
      if (active) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  }

  function updateBookmarkMarks() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    const isLast = current.index === current.pages.length - 1;
    bookmarkList.querySelectorAll("[data-jump]").forEach((button) => {
      const anchor = Number(button.dataset.jump);
      const currentMark = anchor >= page.start && (anchor < page.end || (isLast && anchor === page.end));
      button.classList.toggle("is-current", currentMark);
    });
  }

  function renderBookmarks() {
    const items = current ? current.bookmarks : [];
    bookmarkCount.textContent = String(items.length);
    bookmarkEmpty.hidden = items.length > 0;
    bookmarkList.innerHTML = items.map((bookmark) => `
      <li class="reading-bookmark-item">
        <button type="button" class="reading-bookmark-jump" data-jump="${bookmark.anchor}">
          <span class="reading-bookmark-percent">${bookmark.percent}%</span>
          <span class="reading-bookmark-text">${escapeHtml(bookmark.snippet || "책갈피")}</span>
        </button>
        <button type="button" class="reading-bookmark-remove" data-remove="${escapeHtml(bookmark.id)}" aria-label="책갈피 삭제">×</button>
      </li>`).join("");
    updateBookmarkMarks();
  }

  function measureGrid() {
    const rect = pageText.getBoundingClientRect();
    const style = getComputedStyle(pageText);
    const fontSize = parseFloat(style.fontSize) || settings.fontSize;
    const lineHeight = parseFloat(style.lineHeight) || fontSize * settings.lineHeight;
    const width = pageText.clientWidth || rect.width || 560;
    const height = pageText.clientHeight || rect.height || 420;
    const isEn = Boolean(current && current.book && current.book.language === "en");
    const sample = isEn
      ? "The quick brown fox jumps over the lazy dog and reads classic tales."
      : "가나다라마바사아자차카타파하".repeat(2);
    measureEl.style.fontFamily = isEn ? 'Georgia, "Times New Roman", "Noto Serif", serif' : "";
    measureEl.textContent = sample;
    const sampleWidth = measureEl.getBoundingClientRect().width;
    const charWidth = sampleWidth > 0 ? sampleWidth / sample.length : fontSize * (isEn ? 0.52 : 1);
    const columns = Math.max(10, Math.floor((width * (isEn ? 0.96 : 0.98)) / Math.max(charWidth, fontSize * 0.35)) - 1);
    const rows = Math.max(4, Math.floor((height * 0.99) / Math.max(lineHeight, fontSize * 0.8)) - 1);
    return { columns, rows };
  }

  function paintPageContent() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    const chapter = current.book.chapters[page.chapterIndex] || { paragraphs: [] };
    const source = chapterText(chapter);
    const raw = source.slice(page.localStart, page.localEnd);
    pageText.textContent = "";
    if (page.isChapterStart && chapter.title) {
      const heading = document.createElement("h3");
      heading.className = "reading-chapter-heading";
      heading.textContent = chapter.title;
      pageText.appendChild(heading);
    }
    const startsAtParagraph = page.localStart === 0
      || source.slice(Math.max(0, page.localStart - 2), page.localStart) === "\n\n";
    const blocks = raw.split(/\n{2,}/);
    blocks.forEach((block, index) => {
      const value = block.replace(/^\n+|\n+$/g, "");
      if (!value.trim()) return;
      const paragraph = document.createElement("p");
      paragraph.className = "reading-paragraph";
      if (index === 0 && !startsAtParagraph) paragraph.classList.add("is-continuation");
      if (/^\*\s*\*\s*\*$/.test(value.trim())) {
        paragraph.classList.add("is-scene-break");
        paragraph.textContent = SCENE_BREAK;
      } else {
        paragraph.textContent = value;
      }
      pageText.appendChild(paragraph);
    });
    if (!pageText.childNodes.length) {
      const empty = document.createElement("p");
      empty.className = "reading-paragraph";
      pageText.appendChild(empty);
    }
  }

  function pageOverflows() {
    return pageText.scrollHeight > pageText.clientHeight + 2 || pageText.scrollWidth > pageText.clientWidth + 2;
  }

  function renderPageUi() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    const chapter = current.book.chapters[page.chapterIndex] || {};
    const chapterLabel = chapter.title || current.book.title;
    const percent = current.index === current.pages.length - 1
      ? 100
      : percentOf(page.end, current.totalChars || 1);
    pageChapter.textContent = chapterLabel;
    pageNumber.textContent = `${current.index + 1} / ${current.pages.length}쪽`;
    pagePercent.textContent = `${percent}%`;
    progressBar.style.width = `${percent}%`;
    progressTrack.setAttribute("aria-valuenow", String(percent));
    progressTrack.setAttribute("aria-valuetext", `${percent}% 읽음`);
    pageIndicator.textContent = `${current.index + 1} / ${current.pages.length}`;
    prevPage.disabled = current.index === 0;
    nextPage.disabled = current.index === current.pages.length - 1;
    pageEl.setAttribute("aria-label", `${current.book.title} ${chapterLabel} ${current.index + 1}쪽`);
    updateTocActive();
    updateBookmarkMarks();
  }

  function layoutBook(anchor) {
    if (!current) return;
    const savedAnchor = Math.max(0, Math.floor(Number(anchor) || 0));
    const grid = measureGrid();
    let columns = grid.columns;
    let rows = grid.rows;
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const built = buildPages(current.book, columns, rows);
      current.pages = built.pages;
      current.totalChars = Math.max(1, built.totalChars);
      current.index = Math.min(
        Math.max(0, current.pages.length - 1),
        pageIndexForAnchor(current.pages, savedAnchor)
      );
      paintPageContent();
      if (!pageOverflows()) break;
      columns = Math.max(8, columns - Math.max(1, Math.round(columns * 0.04)));
      rows = Math.max(3, rows - 1);
    }
    renderPageUi();
  }

  function animatePage() {
    pageEl.classList.remove("is-turning");
    void pageEl.offsetWidth;
    pageEl.classList.add("is-turning");
  }

  function turn(delta) {
    if (!current || !current.pages.length) return;
    const next = Math.max(0, Math.min(current.pages.length - 1, current.index + delta));
    if (next === current.index) return;
    current.index = next;
    paintPageContent();
    renderPageUi();
    saveProgress();
    animatePage();
    if (fullscreenActive()) showChrome();
  }

  function jumpToAnchor(anchor) {
    if (!current || !current.pages.length) return;
    current.index = pageIndexForAnchor(current.pages, anchor);
    paintPageContent();
    renderPageUi();
    saveProgress();
    animatePage();
    pageEl.focus({ preventScroll: true });
  }

  function jumpToChapter(chapterIndex) {
    if (!current || !current.pages.length) return;
    const index = current.pages.findIndex((page) => page.chapterIndex === chapterIndex);
    if (index < 0) return;
    current.index = index;
    paintPageContent();
    renderPageUi();
    saveProgress();
    animatePage();
    pageEl.focus({ preventScroll: true });
  }

  function relayout() {
    if (!current || readerView.hidden || !current.pages.length) return;
    const page = current.pages[current.index];
    layoutBook(page ? page.start : 0);
  }

  function closePanels() {
    tocPanel.hidden = true;
    bookmarkPanel.hidden = true;
    tocToggle.setAttribute("aria-expanded", "false");
    bookmarkToggle.setAttribute("aria-expanded", "false");
  }

  function openPanel(name) {
    const openToc = name === "toc";
    const openBookmarks = name === "bookmarks";
    tocPanel.hidden = !openToc;
    tocToggle.setAttribute("aria-expanded", String(openToc));
    bookmarkPanel.hidden = !openBookmarks;
    bookmarkToggle.setAttribute("aria-expanded", String(openBookmarks));
    setReaderStatus("");
    if (fullscreenActive()) showChrome();
  }

  function addBookmark() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    if (current.bookmarks.some((bookmark) => bookmark.anchor === page.start)) {
      setReaderStatus("현재 쪽에 이미 책갈피가 있습니다.");
      return;
    }
    const chapter = current.book.chapters[page.chapterIndex] || {};
    const percent = current.index === current.pages.length - 1
      ? 100
      : percentOf(page.end, current.totalChars || 1);
    const bookmark = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      anchor: page.start,
      percent,
      snippet: snippetOf(chapterText(chapter), page.localStart, page.localEnd) || "책갈피"
    };
    current.bookmarks.push(bookmark);
    current.bookmarks.sort((left, right) => left.anchor - right.anchor || String(left.id).localeCompare(String(right.id)));
    saveBookmarks();
    renderBookmarks();
    setReaderStatus("현재 쪽을 책갈피로 저장했습니다.");
  }

  function removeBookmark(id) {
    if (!current) return;
    const next = current.bookmarks.filter((bookmark) => String(bookmark.id) !== String(id));
    if (next.length === current.bookmarks.length) return;
    current.bookmarks = next;
    saveBookmarks();
    renderBookmarks();
    setReaderStatus("책갈피를 지웠습니다.");
  }

  function syncFullscreenButton() {
    const active = fullscreenActive();
    fullscreenButton.textContent = active ? "전체화면 끄기" : "전체화면";
    fullscreenButton.setAttribute("aria-pressed", String(active));
  }

  function fullscreenActive() {
    return document.body.classList.contains("reading-fullscreen");
  }

  function showChrome() {
    if (!fullscreenActive()) return;
    document.body.classList.remove("reading-chrome-hidden");
    scheduleChromeHide();
  }

  function scheduleChromeHide() {
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(() => {
      if (!fullscreenActive()) return;
      if (!tocPanel.hidden || !bookmarkPanel.hidden) {
        scheduleChromeHide();
        return;
      }
      if (pointerY >= 0 && (pointerY <= 96 || pointerY >= window.innerHeight - 108)) {
        scheduleChromeHide();
        return;
      }
      document.body.classList.add("reading-chrome-hidden");
    }, 2800);
  }

  function setFullscreenMode(active) {
    if (active === fullscreenActive()) return;
    document.body.classList.toggle("reading-fullscreen", active);
    document.body.classList.remove("reading-chrome-hidden");
    clearTimeout(chromeTimer);
    syncFullscreenButton();
    if (active) scheduleChromeHide();
    requestAnimationFrame(() => {
      if (current) relayout();
    });
  }

  function toggleFullscreen() {
    if (!current) return;
    if (fullscreenActive()) {
      setFullscreenMode(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      return;
    }
    setFullscreenMode(true);
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    }
  }

  async function openBook(id, options) {
    const config = options || {};
    const meta = catalog.find((book) => book.id === id);
    if (!meta) {
      setLibraryStatus("책을 찾을 수 없습니다.", true);
      return;
    }
    if (isExternalBook(meta)) {
      const externalUrl = safeHttpUrl(meta.externalUrl);
      if (!externalUrl) {
        setLibraryStatus("외부 읽기 링크가 올바르지 않습니다.", true);
        return;
      }
      setLibraryStatus(`《${meta.title}》은(는) 외부 사이트에서 읽는 작품입니다. 외부 페이지로 이동합니다.`);
      window.location.assign(externalUrl);
      return;
    }
    const requestId = ++openRequestId;
    setLibraryStatus(`《${meta.title}》 불러오는 중...`);
    try {
      const response = await fetch(`reading/books/${encodeURIComponent(id)}.json`, { cache: "no-cache" });
      if (!response.ok) throw new Error("책 본문을 불러오지 못했습니다.");
      const loaded = await response.json();
      if (requestId !== openRequestId) return;
      if (!loaded || !Array.isArray(loaded.chapters) || !loaded.chapters.length) {
        throw new Error("책 본문이 비어 있습니다.");
      }
      if (current) {
        saveProgress();
        if (fullscreenActive()) setFullscreenMode(false);
      }
      const book = { ...meta, ...loaded, id };
      const storedBookmarks = bookmarkStore && Array.isArray(bookmarkStore[id]) ? bookmarkStore[id] : [];
      current = {
        book,
        pages: [],
        totalChars: 0,
        index: 0,
        bookmarks: storedBookmarks.map(normalizeBookmark).filter(Boolean)
      };
      setLibraryStatus("");
      readerTitle.textContent = book.title;
      readerAuthor.textContent = `${book.author} · ${book.year}년 · ${book.source || "한국어 위키문헌"}`;
      pageText.setAttribute("lang", book.language === "en" ? "en" : "ko");
      document.title = `${book.title} — 사피엔스 독서`;
      shelfView.hidden = true;
      readerView.hidden = false;
      document.body.classList.add("reading-open");
      closePanels();
      renderTocPanel();
      renderBookmarks();
      applySettings();
      const saved = progressFor(id);
      const anchor = config.anchor != null
        ? Number(config.anchor) || 0
        : saved && saved.percent < 100
          ? saved.anchor
          : 0;
      layoutBook(anchor);
      setReaderStatus("");
      window.scrollTo({ top: 0 });
      pageEl.focus({ preventScroll: true });
      if (config.pushHistory) {
        try {
          const url = new URL(location.href);
          url.searchParams.set("book", id);
          history.pushState({ book: id }, "", url.pathname + url.search + url.hash);
        } catch {}
      }
    } catch (error) {
      if (requestId !== openRequestId) return;
      setLibraryStatus(error && error.message ? error.message : "책을 열지 못했습니다.", true);
    }
  }

  function revealShelf() {
    if (current) return;
    const main = document.getElementById("main-content");
    if (main && typeof main.scrollIntoView === "function") {
      main.scrollIntoView({ block: "start" });
    } else {
      window.scrollTo({ top: 0 });
    }
  }

  function showShelf() {
    if (!current) return;
    saveProgress();
    if (fullscreenActive()) {
      setFullscreenMode(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
    current = null;
    closePanels();
    readerView.hidden = true;
    shelfView.hidden = false;
    document.body.classList.remove("reading-open", "reading-chrome-hidden");
    document.title = "사피엔스 — 독서";
    renderCatalog();
    revealShelf();
    // 브라우저가 뒤로 가기 기록의 스크롤 위치를 되돌린 뒤에도 서재 본문이 보이게 합니다.
    requestAnimationFrame(revealShelf);
    setTimeout(revealShelf, 0);
  }

  function closeReader() {
    if (!current) return;
    saveProgress();
    if (history.state && history.state.book) {
      history.back();
      return;
    }
    showShelf();
    try {
      const url = new URL(location.href);
      if (url.searchParams.has("book")) {
        url.searchParams.delete("book");
        history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch {}
  }

  function afterTypographyChange() {
    writeJson(SETTINGS_KEY, settings);
    applySettings();
    if (current && !readerView.hidden) {
      const page = current.pages[current.index];
      layoutBook(page ? page.start : 0);
    }
  }

  function changeFont(delta) {
    const index = Math.max(0, FONT_STEPS.indexOf(settings.fontSize));
    const next = Math.max(0, Math.min(FONT_STEPS.length - 1, index + delta));
    if (next === index) return;
    settings.fontSize = FONT_STEPS[next];
    afterTypographyChange();
  }

  function cycleLineHeight() {
    const index = Math.max(0, LINE_HEIGHTS.findIndex((item) => Math.abs(item.value - settings.lineHeight) < 0.01));
    settings.lineHeight = LINE_HEIGHTS[(index + 1) % LINE_HEIGHTS.length].value;
    afterTypographyChange();
  }

  // ---------- 이벤트 ----------

  applySettings();

  librarySearch.addEventListener("input", () => {
    filterState.query = librarySearch.value;
    renderCatalog();
  });
  if (categoryFilter) {
    categoryFilter.addEventListener("change", () => {
      filterState.category = categoryFilter.value;
      renderCatalog();
    });
  }
  authorFilter.addEventListener("change", () => {
    filterState.author = authorFilter.value;
    renderCatalog();
  });
  genreFilter.addEventListener("change", () => {
    filterState.genre = genreFilter.value;
    renderCatalog();
  });
  filterReset.addEventListener("click", () => {
    filterState = { query: "", category: "", author: "", genre: "" };
    librarySearch.value = "";
    if (categoryFilter) categoryFilter.value = "";
    authorFilter.value = "";
    genreFilter.value = "";
    renderCatalog();
    librarySearch.focus();
  });
  libraryRetry.addEventListener("click", loadCatalog);

  bookList.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-book-id]");
    if (!link) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openBook(link.dataset.bookId, { pushHistory: true });
  });

  document.getElementById("reading-back").addEventListener("click", closeReader);
  prevPage.addEventListener("click", () => turn(-1));
  nextPage.addEventListener("click", () => turn(1));
  fontSmaller.addEventListener("click", () => changeFont(-1));
  fontLarger.addEventListener("click", () => changeFont(1));
  lineHeightToggle.addEventListener("click", cycleLineHeight);
  fullscreenButton.addEventListener("click", toggleFullscreen);
  tocToggle.addEventListener("click", () => openPanel(tocPanel.hidden ? "toc" : ""));
  bookmarkToggle.addEventListener("click", () => openPanel(bookmarkPanel.hidden ? "bookmarks" : ""));
  bookmarkAdd.addEventListener("click", addBookmark);

  tocList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-chapter]");
    if (!button) return;
    jumpToChapter(Number(button.dataset.chapter));
    closePanels();
  });
  bookmarkList.addEventListener("click", (event) => {
    const jump = event.target.closest("[data-jump]");
    if (jump) {
      jumpToAnchor(Number(jump.dataset.jump));
      closePanels();
      return;
    }
    const remove = event.target.closest("[data-remove]");
    if (remove) removeBookmark(remove.dataset.remove);
  });
  document.querySelectorAll("[data-close-panels]").forEach((button) => {
    button.addEventListener("click", closePanels);
  });
  document.addEventListener("click", (event) => {
    if (!current || readerView.hidden) return;
    if (tocPanel.hidden && bookmarkPanel.hidden) return;
    if (event.target.closest("#toc-panel, #bookmark-panel, #toc-toggle, #bookmark-toggle")) return;
    closePanels();
  });

  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) setFullscreenMode(false);
  });
  document.addEventListener("pointermove", (event) => {
    if (!fullscreenActive()) return;
    pointerY = event.clientY;
    if (pointerY <= 96 || pointerY >= window.innerHeight - 108) showChrome();
    else if (!document.body.classList.contains("reading-chrome-hidden")) scheduleChromeHide();
  }, { passive: true });
  document.addEventListener("pointerdown", () => {
    if (fullscreenActive()) showChrome();
  }, { passive: true });
  document.addEventListener("touchstart", () => {
    if (fullscreenActive()) showChrome();
  }, { passive: true });

  document.addEventListener("keydown", (event) => {
    if (!current || readerView.hidden) return;
    const tag = (event.target.tagName || "").toLowerCase();
    if (["input", "textarea", "select"].includes(tag)) return;
    if (event.key === " " && tag === "button") return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (fullscreenActive()) showChrome();
    if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
      event.preventDefault();
      turn(1);
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      turn(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      if (current.pages.length) {
        current.index = 0;
        paintPageContent();
        renderPageUi();
        saveProgress();
        animatePage();
      }
    } else if (event.key === "End") {
      event.preventDefault();
      if (current.pages.length) {
        current.index = current.pages.length - 1;
        paintPageContent();
        renderPageUi();
        saveProgress();
        animatePage();
      }
    } else if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleFullscreen();
    } else if (event.key === "Escape") {
      if (!tocPanel.hidden || !bookmarkPanel.hidden) {
        event.preventDefault();
        closePanels();
      } else if (fullscreenActive()) {
        event.preventDefault();
        toggleFullscreen();
      }
    }
  });

  stage.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: Date.now() };
  }, { passive: true });
  stage.addEventListener("touchend", (event) => {
    if (!touchStart) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStart.x;
    const dy = touch.clientY - touchStart.y;
    const elapsed = Date.now() - touchStart.at;
    touchStart = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6 && elapsed < 900) {
      turn(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  window.addEventListener("resize", () => {
    if (!current || readerView.hidden) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayout, 160);
  });

  window.addEventListener("popstate", () => {
    const id = new URLSearchParams(location.search).get("book");
    if (id) {
      if (!current || current.book.id !== id) {
        if (catalog.some((book) => book.id === id)) openBook(id, { pushHistory: false });
        else {
          if (current) showShelf();
          setLibraryStatus("요청한 작품을 찾을 수 없습니다.", true);
        }
      }
    } else if (current) {
      showShelf();
    }
  });

  window.addEventListener("pagehide", () => {
    if (current) saveProgress();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && current) saveProgress();
  });

  loadCatalog();
})();
