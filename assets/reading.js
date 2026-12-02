/* 독서: txt 책을 계정에 보관하고, 종이책처럼 한 장씩 넘기며 읽습니다.
   페이지 나눔·진행률 계산은 화면 없이도 검사할 수 있도록 window.SAPReading으로 노출합니다. */
(() => {
  const FONT_KEY = "sap-reading-font";
  const FONT_STEPS = [10, 11, 12, 14, 16, 18, 20, 22, 25, 28, 32];
  const DEFAULT_FONT_STEP = FONT_STEPS.indexOf(22);
  const MAX_BYTES = 8 * 1024 * 1024;

  // ---------- 계산만 하는 함수 ----------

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

  // 저장된 글자 위치(anchor)가 몇 번째 장에 속하는지 찾습니다.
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

  window.SAPReading = { paginate, pageIndexForAnchor, percentOf, formatSize, snippetOf, charsForView };

  // ---------- 화면 ----------

  const shelfView = document.getElementById("shelf-view");
  if (!shelfView) return;

  const readerView = document.getElementById("reader-view");
  const bookList = document.getElementById("book-list");
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const uploadForm = document.getElementById("upload-form");
  const titleInput = document.getElementById("book-title");
  const uploadButton = document.getElementById("upload-button");
  const shelfStatus = document.getElementById("shelf-status");
  const shelfCount = document.getElementById("shelf-count");
  const stage = document.getElementById("page-stage");
  const pageEl = document.getElementById("page");
  const pageText = document.getElementById("page-text");
  const pageNumber = document.getElementById("page-number");
  const pagePercent = document.getElementById("page-percent");
  const pageIndicator = document.getElementById("page-indicator");
  const progressBar = document.getElementById("progress-bar");
  const progressTrack = document.getElementById("progress-track");
  const readerTitle = document.getElementById("reader-title");
  const readerStatus = document.getElementById("reader-status");
  const bookmarkList = document.getElementById("bookmark-list");
  const bookmarkEmpty = document.getElementById("bookmark-empty");
  const bookmarkPanel = document.getElementById("bookmark-panel");
  const bookmarkCount = document.getElementById("bookmark-count");
  const bookmarkToggle = document.getElementById("bookmark-toggle");
  const fullscreenButton = document.getElementById("reading-fullscreen");
  const measureEl = document.getElementById("reading-measure");

  const escapeHtml = (window.SAPCommon && window.SAPCommon.escapeHtml) || ((value) => String(value));
  const API_ROOT = (window.SAPCommon && window.SAPCommon.API_ROOT) || "";
  const API = `${API_ROOT}/reading`;

  let books = [];
  let current = null;
  let pendingFile = null;
  let fontStep = loadFontStep();
  let saveTimer = 0;
  let resizeTimer = 0;
  let chromeTimer = 0;
  let pointerY = -1;
  let touchStart = null;

  function loadFontStep() {
    try {
      const stored = Number(localStorage.getItem(FONT_KEY));
      if (!stored) return DEFAULT_FONT_STEP;
      const exact = FONT_STEPS.indexOf(stored);
      if (exact >= 0) return exact;
      return FONT_STEPS.reduce(
        (best, size, index) => (Math.abs(size - stored) < Math.abs(FONT_STEPS[best] - stored) ? index : best),
        DEFAULT_FONT_STEP
      );
    } catch {
      return DEFAULT_FONT_STEP;
    }
  }

  function setShelfStatus(message) {
    shelfStatus.textContent = message || "";
  }

  function setReaderStatus(message) {
    readerStatus.textContent = message || "";
  }

  function formatDate(milliseconds) {
    if (!milliseconds) return "";
    try {
      return new Date(milliseconds).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
    } catch {
      return "";
    }
  }

  async function messageOf(response, fallback) {
    try {
      const data = await response.clone().json();
      return data && data.message ? data.message : fallback;
    } catch {
      return fallback;
    }
  }

  function renderBooks() {
    shelfCount.textContent = books.length ? `${books.length}권` : "";
    if (!books.length) {
      bookList.innerHTML = '<li class="reading-empty">아직 올린 책이 없습니다. 위에서 txt 파일을 올려 보세요.</li>';
      return;
    }
    bookList.innerHTML = books.map((book) => {
      const percent = Math.max(0, Math.min(100, Math.round(Number(book.percent) || 0)));
      const meta = [
        `${Number(book.char_count || 0).toLocaleString("ko-KR")}자`,
        formatSize(book.size_bytes),
        book.bookmark_count ? `갈피 ${book.bookmark_count}개` : "",
        book.last_read_at ? `${formatDate(book.last_read_at)} 읽음` : "아직 읽지 않음"
      ].filter(Boolean).join(" · ");
      return `<li class="reading-book" data-id="${book.id}">
        <div class="reading-book-body">
          <h3>${escapeHtml(book.title)}</h3>
          <p class="reading-book-meta">${escapeHtml(meta)}</p>
          <div class="reading-book-progress" role="img" aria-label="진행률 ${percent}%"><span style="width:${percent}%"></span></div>
        </div>
        <div class="reading-book-actions">
          <span class="reading-percent">${percent}%</span>
          <button type="button" data-action="read" data-id="${book.id}">${percent > 0 ? "이어 읽기" : "읽기"}</button>
          <button type="button" class="delete-btn" data-action="delete" data-id="${book.id}">삭제</button>
        </div>
      </li>`;
    }).join("");
  }

  async function loadBooks() {
    setShelfStatus("책장을 불러오는 중...");
    try {
      const response = await SAPAuth.apiFetch(`${API}/books`);
      if (!response.ok) throw new Error(await messageOf(response, "책장을 불러오지 못했습니다."));
      books = await response.json();
      if (!Array.isArray(books)) books = [];
      setShelfStatus("");
      renderBooks();
    } catch (error) {
      setShelfStatus(error.message || "책장을 불러오지 못했습니다.");
    }
  }

  function applyFont() {
    document.documentElement.style.setProperty("--reading-font", `${FONT_STEPS[fontStep]}px`);
    const smaller = document.getElementById("font-smaller");
    const larger = document.getElementById("font-larger");
    smaller.disabled = fontStep === 0;
    larger.disabled = fontStep === FONT_STEPS.length - 1;
    try {
      localStorage.setItem(FONT_KEY, String(FONT_STEPS[fontStep]));
    } catch {}
  }

  function measureTarget() {
    const rect = pageText.getBoundingClientRect();
    const style = getComputedStyle(pageText);
    const fontSize = parseFloat(style.fontSize) || FONT_STEPS[fontStep];
    const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.9;
    const sample = "가나다라마바사아자차카타파하".repeat(2);
    measureEl.textContent = sample;
    const sampleWidth = measureEl.getBoundingClientRect().width;
    const charWidth = sampleWidth > 0 ? sampleWidth / sample.length : fontSize;
    return charsForView(rect.width || 600, rect.height || 480, charWidth, lineHeight);
  }

  function paintPage() {
    const page = current.pages[current.index];
    pageText.textContent = current.content.slice(page.start, page.end);
    pageText.scrollTop = 0;
  }

  function pageOverflows() {
    return pageText.clientHeight > 0 && pageText.scrollHeight > pageText.clientHeight + 2;
  }

  // 화면에 맞게 장을 나눕니다. 글자 수 어림이 빗나가 본문이 넘치면 조금씩 줄여 다시 나눕니다.
  function layoutPages(anchor) {
    let target = measureTarget();
    let pages = paginate(current.content, target);
    current.pages = pages;
    current.index = pageIndexForAnchor(pages, anchor);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      paintPage();
      if (!pageOverflows()) break;
      const pageStart = pages[current.index] ? pages[current.index].start : 0;
      target = Math.max(24, Math.floor(target * 0.78));
      pages = paginate(current.content, target);
      current.pages = pages;
      current.index = pageIndexForAnchor(pages, pageStart);
    }
  }

  function renderPage(save) {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    const total = current.content.length || 1;
    paintPage();
    pageNumber.textContent = `${current.index + 1} / ${current.pages.length}장`;
    const percent = current.index === current.pages.length - 1 ? 100 : percentOf(page.end, total);
    pagePercent.textContent = `${percent}%`;
    progressBar.style.width = `${percent}%`;
    progressTrack.setAttribute("aria-valuenow", String(percent));
    progressTrack.setAttribute("aria-valuetext", `${percent}% 읽음`);
    pageIndicator.textContent = `${current.index + 1} / ${current.pages.length}`;
    document.getElementById("prev-page").disabled = current.index === 0;
    document.getElementById("next-page").disabled = current.index === current.pages.length - 1;
    updateBookmarkMarks();
    if (save) scheduleProgress();
  }

  function turn(delta) {
    if (!current) return;
    const next = Math.max(0, Math.min(current.pages.length - 1, current.index + delta));
    if (next === current.index) return;
    current.index = next;
    renderPage(true);
    pageEl.classList.remove("is-turning");
    void pageEl.offsetWidth;
    pageEl.classList.add("is-turning");
  }

  function progressPayload() {
    if (!current || !current.pages.length) return null;
    const page = current.pages[current.index];
    const total = current.content.length || 1;
    return {
      id: current.book.id,
      anchor: page.start,
      percent: current.index === current.pages.length - 1 ? 100 : percentOf(page.end, total)
    };
  }

  function scheduleProgress() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveProgress();
    }, 700);
  }

  async function saveProgress() {
    const payload = progressPayload();
    if (!payload) return;
    current.book.anchor = payload.anchor;
    current.book.percent = payload.percent;
    current.book.last_read_at = Date.now();
    try {
      await SAPAuth.apiFetch(`${API}/books/${payload.id}/progress`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anchor: payload.anchor, percent: payload.percent })
      });
    } catch {}
  }

  // 창을 닫거나 앱을 전환할 때도 마지막 장을 남깁니다.
  function flushProgress() {
    const payload = progressPayload();
    const token = window.SAPAuth && SAPAuth.getToken();
    if (!payload || !token) return;
    try {
      fetch(`${API}/books/${payload.id}/progress`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ anchor: payload.anchor, percent: payload.percent }),
        keepalive: true
      }).catch(() => {});
    } catch {}
  }

  async function openBook(id, anchor) {
    setShelfStatus("");
    try {
      const response = await SAPAuth.apiFetch(`${API}/books/${id}`);
      if (!response.ok) throw new Error(await messageOf(response, "책을 열지 못했습니다."));
      const payload = await response.json();
      current = {
        book: payload.book,
        content: String(payload.content || ""),
        pages: [],
        index: 0,
        bookmarks: []
      };
      shelfView.hidden = true;
      readerView.hidden = false;
      document.body.classList.add("reading-open");
      readerTitle.textContent = current.book.title;
      document.title = `${current.book.title} — 사피엔스 독서`;
      setReaderStatus("");
      applyFont();
      layoutPages(anchor == null ? current.book.anchor || 0 : anchor);
      renderPage(false);
      loadBookmarks();
      window.scrollTo({ top: 0 });
      pageEl.focus({ preventScroll: true });
    } catch (error) {
      setShelfStatus(error.message || "책을 열지 못했습니다.");
    }
  }

  async function backToShelf() {
    if (!current) return;
    clearTimeout(saveTimer);
    await saveProgress();
    if (fullscreenActive()) {
      setFullscreenMode(false);
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
    current = null;
    readerView.hidden = true;
    shelfView.hidden = false;
    document.body.classList.remove("reading-open");
    bookmarkPanel.hidden = true;
    bookmarkToggle.setAttribute("aria-expanded", "false");
    document.title = "사피엔스 — 독서";
    renderBooks();
    window.scrollTo({ top: 0 });
    loadBooks();
  }

  async function deleteBook(id) {
    const book = books.find((item) => item.id === id);
    const title = book ? book.title : "이 책";
    if (!window.confirm(`"${title}"을(를) 삭제할까요? 읽던 위치와 책갈피도 함께 지워집니다.`)) return;
    try {
      const response = await SAPAuth.apiFetch(`${API}/books/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await messageOf(response, "책을 삭제하지 못했습니다."));
      books = books.filter((item) => item.id !== id);
      renderBooks();
      setShelfStatus("책을 삭제했습니다.");
    } catch (error) {
      setShelfStatus(error.message || "책을 삭제하지 못했습니다.");
    }
  }

  async function loadBookmarks() {
    if (!current) return;
    try {
      const response = await SAPAuth.apiFetch(`${API}/books/${current.book.id}/bookmarks`);
      if (!response.ok) throw new Error();
      const list = await response.json();
      current.bookmarks = Array.isArray(list) ? list : [];
    } catch {
      current.bookmarks = [];
    }
    renderBookmarks();
  }

  function renderBookmarks() {
    const items = current ? current.bookmarks : [];
    bookmarkCount.textContent = String(items.length);
    bookmarkEmpty.hidden = items.length > 0;
    bookmarkList.innerHTML = items.map((bookmark) => `<li>
        <button type="button" class="reading-bookmark-jump" data-jump="${bookmark.anchor}">
          <span class="reading-bookmark-percent">${Math.round(Number(bookmark.percent) || 0)}%</span>
          <span class="reading-bookmark-text">${escapeHtml(bookmark.snippet || "책갈피")}</span>
        </button>
        <button type="button" class="delete-btn" data-remove="${bookmark.id}" aria-label="책갈피 삭제">×</button>
      </li>`).join("");
    updateBookmarkMarks();
  }

  function updateBookmarkMarks() {
    if (!current || !current.pages.length) return;
    const page = current.pages[current.index];
    bookmarkList.querySelectorAll("[data-jump]").forEach((button) => {
      const anchor = Number(button.dataset.jump);
      button.classList.toggle("is-current", anchor >= page.start && anchor < page.end);
    });
  }

  async function addBookmark() {
    if (!current) return;
    const payload = progressPayload();
    const page = current.pages[current.index];
    const snippet = snippetOf(current.content, page.start, page.end);
    try {
      const response = await SAPAuth.apiFetch(`${API}/books/${current.book.id}/bookmarks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anchor: payload.anchor, percent: payload.percent, snippet })
      });
      if (!response.ok) throw new Error(await messageOf(response, "책갈피를 저장하지 못했습니다."));
      const saved = await response.json();
      current.bookmarks.push(saved);
      current.bookmarks.sort((left, right) => left.anchor - right.anchor || left.id - right.id);
      renderBookmarks();
      setReaderStatus(`${current.index + 1}장을 책갈피로 저장했습니다.`);
    } catch (error) {
      setReaderStatus(error.message || "책갈피를 저장하지 못했습니다.");
    }
  }

  async function removeBookmark(id) {
    if (!current) return;
    try {
      const response = await SAPAuth.apiFetch(`${API}/books/${current.book.id}/bookmarks/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await messageOf(response, "책갈피를 지우지 못했습니다."));
      current.bookmarks = current.bookmarks.filter((bookmark) => bookmark.id !== id);
      renderBookmarks();
      setReaderStatus("책갈피를 지웠습니다.");
    } catch (error) {
      setReaderStatus(error.message || "책갈피를 지우지 못했습니다.");
    }
  }

  function jumpTo(anchor) {
    if (!current) return;
    current.index = pageIndexForAnchor(current.pages, anchor);
    renderPage(true);
    pageEl.focus({ preventScroll: true });
  }

  function changeFont(delta) {
    const next = Math.max(0, Math.min(FONT_STEPS.length - 1, fontStep + delta));
    if (next === fontStep) return;
    fontStep = next;
    const anchor = current && current.pages.length ? current.pages[current.index].start : 0;
    applyFont();
    if (current) {
      layoutPages(anchor);
      renderPage(false);
    }
  }

  // 화면 크기가 바뀌면 읽던 자리를 지키며 장을 다시 나눕니다.
  function relayout() {
    if (!current || !current.pages.length) return;
    const anchor = current.pages[current.index].start;
    layoutPages(anchor);
    renderPage(false);
  }

  function fullscreenActive() {
    return document.body.classList.contains("reading-fullscreen");
  }

  function syncFullscreenButton() {
    const active = fullscreenActive();
    fullscreenButton.textContent = active ? "전체화면 끄기" : "전체화면";
    fullscreenButton.setAttribute("aria-pressed", String(active));
  }

  // 전체화면에서는 단추를 잠시 숨기고, 마우스를 위·아래 가장자리에 대면 다시 보여 줍니다.
  function scheduleChromeHide() {
    clearTimeout(chromeTimer);
    chromeTimer = setTimeout(() => {
      if (!fullscreenActive()) return;
      if (!bookmarkPanel.hidden) {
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

  function showChrome() {
    if (!fullscreenActive()) return;
    document.body.classList.remove("reading-chrome-hidden");
    scheduleChromeHide();
  }

  // 화면만 넓히는 방식이라 브라우저 전체화면을 지원하지 않는 기기에서도 동작합니다.
  function setFullscreenMode(active) {
    if (active === fullscreenActive()) return;
    document.body.classList.toggle("reading-fullscreen", active);
    document.body.classList.remove("reading-chrome-hidden");
    clearTimeout(chromeTimer);
    syncFullscreenButton();
    if (active) scheduleChromeHide();
    requestAnimationFrame(() => relayout());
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

  // ---------- 책 올리기 ----------

  function setPendingFile(file) {
    pendingFile = null;
    if (!file) return;
    if (!/\.txt$/i.test(file.name) && file.type !== "text/plain") {
      setShelfStatus("txt 파일만 올릴 수 있습니다.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setShelfStatus("책 파일은 8MB 이하만 올릴 수 있습니다.");
      return;
    }
    pendingFile = file;
    dropZone.textContent = `${file.name} · ${formatSize(file.size)}`;
    dropZone.classList.add("has-file");
    setShelfStatus("");
  }

  function clearPendingFile() {
    pendingFile = null;
    fileInput.value = "";
    dropZone.textContent = "txt 파일을 이곳으로 끌어다 놓거나 눌러서 선택하세요";
    dropZone.classList.remove("has-file");
  }

  async function uploadBook(event) {
    event.preventDefault();
    if (!pendingFile) {
      setShelfStatus("먼저 txt 파일을 선택하세요.");
      fileInput.click();
      return;
    }
    const formData = new FormData();
    formData.append("file", pendingFile);
    const title = titleInput.value.trim();
    if (title) formData.append("title", title);
    uploadButton.disabled = true;
    setShelfStatus("올리는 중...");
    try {
      const response = await SAPAuth.apiFetch(`${API}/books`, { method: "POST", body: formData });
      if (!response.ok) throw new Error(await messageOf(response, "책을 올리지 못했습니다."));
      const created = await response.json();
      clearPendingFile();
      titleInput.value = "";
      setShelfStatus("책을 올렸습니다.");
      books = [created, ...books.filter((book) => book.id !== created.id)];
      renderBooks();
      await openBook(created.id);
    } catch (error) {
      setShelfStatus(error.message || "책을 올리지 못했습니다.");
    } finally {
      uploadButton.disabled = false;
    }
  }

  // ---------- 이벤트 ----------

  applyFont();
  renderBookmarks();

  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", () => setPendingFile(fileInput.files && fileInput.files[0]));
  uploadForm.addEventListener("submit", uploadBook);
  ["dragenter", "dragover"].forEach((type) => {
    dropZone.addEventListener(type, (event) => {
      event.preventDefault();
      dropZone.classList.add("is-over");
    });
  });
  ["dragleave", "drop"].forEach((type) => {
    dropZone.addEventListener(type, (event) => {
      event.preventDefault();
      dropZone.classList.remove("is-over");
    });
  });
  dropZone.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      setPendingFile(file);
      if (fileInput.files !== undefined && window.DataTransfer) {
        try {
          const transfer = new DataTransfer();
          transfer.items.add(file);
          fileInput.files = transfer.files;
        } catch {}
      }
    }
  });

  bookList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const id = Number(button.dataset.id);
    if (button.dataset.action === "read") openBook(id);
    else if (button.dataset.action === "delete") deleteBook(id);
  });
  document.getElementById("shelf-refresh").addEventListener("click", loadBooks);

  document.getElementById("reading-back").addEventListener("click", backToShelf);
  document.getElementById("prev-page").addEventListener("click", () => turn(-1));
  document.getElementById("next-page").addEventListener("click", () => turn(1));
  document.getElementById("font-smaller").addEventListener("click", () => changeFont(-1));
  document.getElementById("font-larger").addEventListener("click", () => changeFont(1));
  fullscreenButton.addEventListener("click", toggleFullscreen);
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
  document.getElementById("bookmark-add").addEventListener("click", addBookmark);
  bookmarkToggle.addEventListener("click", () => {
    const open = bookmarkPanel.hidden;
    bookmarkPanel.hidden = !open;
    bookmarkToggle.setAttribute("aria-expanded", String(open));
    setReaderStatus("");
    if (fullscreenActive()) showChrome();
  });
  bookmarkList.addEventListener("click", (event) => {
    const jump = event.target.closest("[data-jump]");
    if (jump) {
      jumpTo(Number(jump.dataset.jump));
      return;
    }
    const remove = event.target.closest("[data-remove]");
    if (remove) removeBookmark(Number(remove.dataset.remove));
  });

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
      current.index = 0;
      renderPage(true);
    } else if (event.key === "End") {
      event.preventDefault();
      current.index = current.pages.length - 1;
      renderPage(true);
    } else if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleFullscreen();
    } else if (event.key === "Escape" && fullscreenActive()) {
      event.preventDefault();
      toggleFullscreen();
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
    resizeTimer = setTimeout(relayout, 180);
  });

  window.addEventListener("pagehide", flushProgress);

  SAPAuth.requireSession().then((user) => {
    if (!user) return;
    if (user.unavailable) {
      setShelfStatus("인증 서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.");
      return;
    }
    loadBooks();
  });
})();
