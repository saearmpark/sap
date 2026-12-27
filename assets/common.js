(() => {
  const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(location.hostname)
    && ["5500", "8080"].includes(location.port);
  const API_ROOT = isLocalDevelopment
    ? `${location.protocol}//${location.hostname}:8080/api`
    : "https://board-backend-nngx.onrender.com/api";

  const NAV = [
    { href: "index.html", label: "홈" },
    { label: "소식", items: [
      { href: "news.html", label: "날씨" },
      { href: "stocks.html", label: "투자" }
    ] },
    { label: "학습", items: [
      {
        href: "manual.html",
        label: "웹",
        pages: [
          "manual-plan.html",
          "manual-vscode.html",
          "manual-html.html",
          "manual-css.html",
          "manual-javascript.html",
          "manual-python.html",
          "manual-connect.html",
          "manual-server.html",
          "manual-ai-cli.html",
          "manual-finish.html"
        ]
      },
      { href: "english.html", label: "영어" },
      { href: "vietnamese.html", label: "베트남어" },
      { href: "reading.html", label: "독서" }
    ] },
    { label: "제작", items: [
      { href: "learn.html", label: "앱" },
      { href: "game.html", label: "게임" }
    ] },
    { label: "소통", items: [
      { href: "board.html", label: "게시판" },
      { href: "notice.html", label: "공지사항" },
      { href: "chat.html", label: "대화" },
      { href: "ai.html", label: "AI 문의" },
      { href: "learn.html?app=translator", label: "한·베 말 번역기", key: "translator" },
      { href: "learn.html?app=translator-en", label: "한·영 말 번역기", key: "translator-en" }
    ] },
    { label: "자료", items: [
      { href: "files.html", label: "자료실" },
      { href: "apps.html", label: "공용 도구" }
    ] },
    { label: "출장", items: [
      { href: "vehicle.html", label: "출퇴근 기록" }
    ] },
    { label: "숙소", items: [
      { href: "hotel.html", label: "호텔 정보" },
      { href: "nearby.html", label: "호텔 주변 정보" }
    ] },
    { label: "계정", items: [
      { href: "calendar.html", label: "일정" },
      { href: "notifications.html", label: "알림" },
      { href: "profile.html", label: "프로필" },
      { href: "login.html", label: "로그인 / 회원가입", authLink: true }
    ] }
  ];

  const APP_ITEMS = [
    { key: "todo", label: "할 일 관리" },
    { key: "notes", label: "메모장" },
    { key: "expenses", label: "지출 관리" },
    { key: "calculator", label: "간단 계산기" },
    { key: "drawing", label: "그림판" },
    { key: "timer", label: "타이머" },
    { key: "unit", label: "단위 변환기" },
    { key: "password", label: "비밀번호 생성기" },
    { key: "random", label: "랜덤 추첨기" },
    { key: "contacts", label: "연락처 관리" }
  ];

  const ACCOUNT_PAGES = ["admin.html"];
  const NAV_HIDDEN_KEY = "sap-nav-hidden-v1";
  const APP_HIDDEN_KEY = "sap-app-hidden-v1";
  const NAV_SYNC_KEY = "sap-nav-settings-synced-at";
  const NAV_SYNC_INTERVAL = 5 * 60 * 1000;
  let hiddenNavKeys = readHiddenNav();
  let hiddenAppKeys = readHiddenApps();
  let navSettingsRequest = null;
  const NOTIFICATION_CACHE_KEY = "sap-notifications-cache";
  const NOTIFICATION_SEEN_KEY = "sap-notifications-seen-v1";
  const NOTIFICATION_SYNC_KEY = "sap-notifications-synced-at";
  const NOTIFICATION_SYNC_INTERVAL = 5 * 60 * 1000;
  let notificationRefreshPromise = null;

  function currentFile() {
    const name = location.pathname.split("/").pop();
    return (name || "index.html").toLowerCase();
  }

  function navKey(entry) {
    if (entry && typeof entry.key === "string" && entry.key) return entry.key.toLowerCase();
    return String(entry && entry.href || "").replace(/\.html$/i, "").toLowerCase();
  }

  function isNavActive(entry, file) {
    const [pathAndQuery, hash = ""] = String(entry && entry.href || "").split("#");
    const [path, query = ""] = pathAndQuery.split("?");
    const target = path.split("/").pop().toLowerCase();
    const wanted = new URLSearchParams(query);
    const current = new URLSearchParams(location.search);
    if (wanted.toString()) {
      if (target !== file || (hash && location.hash !== `#${hash}`)) return false;
      for (const [key, value] of wanted) {
        const hashMatch = key === "app" && !current.has("app") && location.hash === `#app-${value}`;
        if (current.get(key) !== value && !hashMatch) return false;
      }
      return true;
    }
    if (target === file) {
      if (location.hash.startsWith("#app-")) return false;
      if (hash) return location.hash === `#${hash}`;
      return !current.has("app");
    }
    return (entry && entry.pages || []).includes(file);
  }

  function navItems() {
    return NAV.flatMap(entry => entry.href
      ? [{ key: navKey(entry), label: entry.label, group: "기본" }]
      : entry.items.map(item => ({ key: navKey(item), label: item.label, group: entry.label })));
  }

  function isNavKey(value) {
    return typeof value === "string" && /^[a-z0-9-]{1,40}$/.test(value);
  }

  function readHiddenNav() {
    try {
      const raw = JSON.parse(localStorage.getItem(NAV_HIDDEN_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.filter(isNavKey) : []);
    } catch {
      return new Set();
    }
  }

  function writeHiddenNav(keys) {
    try { localStorage.setItem(NAV_HIDDEN_KEY, JSON.stringify([...keys])); } catch {}
  }

  function applyHiddenNav(keys) {
    const next = new Set((Array.isArray(keys) ? keys : []).filter(isNavKey));
    const changed = next.size !== hiddenNavKeys.size
      || [...next].some(key => !hiddenNavKeys.has(key));
    hiddenNavKeys = next;
    writeHiddenNav(next);
    try { localStorage.setItem(NAV_SYNC_KEY, String(Date.now())); } catch {}
    if (changed) renderSidebar();
    return [...next];
  }

  function readHiddenApps() {
    try {
      const raw = JSON.parse(localStorage.getItem(APP_HIDDEN_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.filter(isNavKey) : []);
    } catch {
      return new Set();
    }
  }

  function writeHiddenApps(keys) {
    try { localStorage.setItem(APP_HIDDEN_KEY, JSON.stringify([...keys])); } catch {}
  }

  function applyHiddenApps(keys) {
    const next = new Set((Array.isArray(keys) ? keys : []).filter(isNavKey));
    const changed = next.size !== hiddenAppKeys.size
      || [...next].some(key => !hiddenAppKeys.has(key));
    hiddenAppKeys = next;
    writeHiddenApps(next);
    if (changed) {
      document.dispatchEvent(new CustomEvent("sap:hidden-apps-changed", { detail: { hidden: [...next] } }));
    }
    return [...next];
  }

  async function fetchUserData(key) {
    if (!window.SAPAuth?.getToken?.()) return null;
    const response = await window.SAPAuth.apiFetch(`${API_ROOT}/user-data/${encodeURIComponent(key)}`, {
      suppressAuthRedirect: true,
      cache: "no-store"
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    if (!body || typeof body !== "object") return null;
    return { data: body.data, updatedAt: Number(body.updatedAt) || 0 };
  }

  async function saveUserData(key, data) {
    if (!window.SAPAuth?.getToken?.()) return null;
    const response = await window.SAPAuth.apiFetch(`${API_ROOT}/user-data/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      suppressAuthRedirect: true
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    return { updatedAt: Number(body?.updatedAt) || Date.now() };
  }

  async function refreshNavSettings({ force = false } = {}) {
    if (navSettingsRequest) return navSettingsRequest;
    if (!force) {
      let syncedAt = 0;
      try { syncedAt = Number(localStorage.getItem(NAV_SYNC_KEY) || 0); } catch {}
      if (Date.now() - syncedAt < NAV_SYNC_INTERVAL) return null;
    }
    navSettingsRequest = (async () => {
      try {
        const response = await fetchWithTimeout(`${API_ROOT}/site/nav`, { cache: "no-store" }, 12000);
        if (!response.ok) return null;
        const data = await response.json();
        const hidden = applyHiddenNav(Array.isArray(data.hidden) ? data.hidden : []);
        if (Array.isArray(data.hiddenApps)) applyHiddenApps(data.hiddenApps);
        return hidden;
      } catch {
        return null;
      } finally {
        navSettingsRequest = null;
      }
    })();
    return navSettingsRequest;
  }

  function navSearch() {
    const form = document.createElement("form");
    form.className = "nav-search";
    form.action = "search.html";
    form.method = "get";
    form.setAttribute("role", "search");
    const input = document.createElement("input");
    input.type = "search";
    input.name = "q";
    input.placeholder = "검색";
    input.setAttribute("aria-label", "사이트 검색");
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "검색";
    form.append(input, button);
    return form;
  }

  function navLink(entry, file) {
    const link = document.createElement("a");
    link.href = entry.href;
    link.textContent = entry.label;
    if (entry.authLink) link.dataset.authLink = "";
    if (entry.href === "notifications.html") {
      const badge = document.createElement("span");
      badge.className = "nav-badge";
      badge.dataset.notificationBadge = "";
      badge.hidden = true;
      link.appendChild(badge);
    }
    if (isNavActive(entry, file)) {
      link.classList.add("active");
      if (String(entry.href || "").split(/[?#]/)[0].split("/").pop().toLowerCase() === file) {
        link.setAttribute("aria-current", "page");
      }
    }
    return link;
  }

  function themeToggle() {
    const button = document.createElement("button");
    button.className = "theme-toggle nav-theme-toggle";
    button.type = "button";
    button.dataset.themeToggle = "";
    button.textContent = "◐ 블랙모드";
    return button;
  }

  function ensureSkipLink() {
    if (document.querySelector(".skip-link")) return;
    const main = document.querySelector("main");
    if (!main) return;
    if (!main.id) main.id = "main-content";
    main.setAttribute("tabindex", "-1");
    const link = document.createElement("a");
    link.className = "skip-link";
    link.href = `#${main.id}`;
    link.textContent = "본문 바로가기";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      main.focus();
      main.scrollIntoView({ block: "start" });
    });
    document.body.prepend(link);
  }

  // 각 페이지에 반복되던 사이드바를 한 곳에서 만들어, 현재 페이지만 active/open 처리합니다.
  function renderSidebar() {
    const nav = document.querySelector("nav.nav-group[data-nav]");
    if (!nav) return;
    const file = currentFile();
    const fragment = document.createDocumentFragment();
    fragment.appendChild(themeToggle());
    for (const entry of NAV) {
      if (entry.href) {
        if (hiddenNavKeys.has(navKey(entry))) continue;
        fragment.appendChild(navLink(entry, file));
        continue;
      }
      const visibleItems = entry.items.filter(item => !hiddenNavKeys.has(navKey(item)));
      if (!visibleItems.length) continue;
      const details = document.createElement("details");
      details.className = "nav-menu";
      const summary = document.createElement("summary");
      summary.textContent = entry.label;
      const submenu = document.createElement("div");
      submenu.className = "nav-submenu";
      let hasActive = false;
      for (const item of visibleItems) {
        const link = navLink(item, file);
        if (link.classList.contains("active")) hasActive = true;
        submenu.appendChild(link);
      }
      if (hasActive || (entry.label === "계정" && ACCOUNT_PAGES.includes(file))) details.open = true;
      details.append(summary, submenu);
      fragment.appendChild(details);
    }
    fragment.appendChild(navSearch());
    nav.replaceChildren(fragment);
    window.SAPAuth?.updateAuthLink?.();
    window.SAPTheme?.refresh?.();
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
    ));
  }

  function readCache(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "null");
      return raw && Array.isArray(raw.items) && raw.items.length ? raw : null;
    } catch { return null; }
  }

  function writeCache(key, items) {
    try { localStorage.setItem(key, JSON.stringify({ items, savedAt: Date.now() })); } catch {}
  }

  function relTime(iso) {
    if (!iso) return "";
    const time = new Date(iso).getTime();
    if (Number.isNaN(time)) return "";
    const seconds = Math.round((Date.now() - time) / 1000);
    if (seconds < 10) return "방금 전";
    if (seconds < 60) return `${seconds}초 전`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes}분 전`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}시간 전`;
    return `${Math.round(hours / 24)}일 전`;
  }

  function localDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function addDays(dateKey, days) {
    const date = new Date(`${dateKey}T00:00:00`);
    date.setDate(date.getDate() + days);
    return localDate(date);
  }

  function addMonths(dateKey, months) {
    const date = new Date(`${dateKey}T00:00:00`);
    const day = date.getDate();
    date.setDate(1);
    date.setMonth(date.getMonth() + months);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(day, lastDay));
    return localDate(date);
  }

  function dayDiff(fromKey, toKey) {
    return Math.round((new Date(`${toKey}T00:00:00`) - new Date(`${fromKey}T00:00:00`)) / 86400000);
  }

  function monthDiff(fromKey, toKey) {
    const from = new Date(`${fromKey}T00:00:00`);
    const to = new Date(`${toKey}T00:00:00`);
    return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  }

  function advanceToRange(start, end, rule, rangeStart) {
    let guard = 0;
    while (start < rangeStart && guard < 120) {
      const steps = rule === "daily"
        ? Math.max(1, dayDiff(start, rangeStart))
        : rule === "weekly"
          ? Math.max(1, Math.floor(dayDiff(start, rangeStart) / 7))
          : Math.max(1, monthDiff(start, rangeStart));
      if (rule === "daily") {
        start = addDays(start, steps);
        end = addDays(end, steps);
      } else if (rule === "weekly") {
        start = addDays(start, steps * 7);
        end = addDays(end, steps * 7);
      } else {
        start = addMonths(start, steps);
        end = addMonths(end, steps);
      }
      guard++;
    }
    return { start, end };
  }

  function expandOccurrences(events, rangeStart, rangeEnd) {
    const occurrences = [];
    events.forEach(event => {
      const rule = event.repeat_rule || "none";
      if (rule === "none") {
        if (event.end_date >= rangeStart && event.start_date <= rangeEnd) occurrences.push(event);
        return;
      }
      const shifted = advanceToRange(event.start_date, event.end_date, rule, rangeStart);
      let start = shifted.start;
      let end = shifted.end;
      let guard = 0;
      while (start <= rangeEnd && guard < 60) {
        if (end >= rangeStart) occurrences.push({ ...event, start_date: start, end_date: end });
        if (rule === "daily") {
          start = addDays(start, 1);
          end = addDays(end, 1);
        } else if (rule === "weekly") {
          start = addDays(start, 7);
          end = addDays(end, 7);
        } else {
          start = addMonths(start, 1);
          end = addMonths(end, 1);
        }
        guard++;
      }
    });
    return occurrences;
  }

  function kstTimestamp(value) {
    if (!value) return 0;
    const match = String(value).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?$/);
    if (match) {
      return new Date(`${match[1]}T${match[2]}:${match[3] || "00"}+09:00`).getTime();
    }
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  function relativeTimestamp(timestamp) {
    if (!timestamp) return "";
    return relTime(new Date(timestamp).toISOString());
  }

  function eventWhen(dateKey) {
    const today = localDate(new Date());
    const days = Math.round((new Date(`${dateKey}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
    if (days <= 0) return "오늘";
    if (days === 1) return "내일";
    return `D-${days}`;
  }

  function eventItems(events) {
    if (!Array.isArray(events)) return [];
    const today = localDate(new Date());
    const horizon = addDays(today, 7);
    const nextOccurrences = new Map();
    expandOccurrences(events, today, horizon)
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id)
      .forEach(event => {
        if (!nextOccurrences.has(event.id)) nextOccurrences.set(event.id, event);
      });
    return [...nextOccurrences.values()]
      .slice(0, 12)
      .map(event => ({
        id: `event-${event.id}-${event.start_date}`,
        kind: "일정",
        kindKey: "calendar",
        title: event.title,
        body: `${event.public_event ? "공개 일정" : "내 일정"}${event.owner_display_name && !event.mine ? ` · ${event.owner_display_name}` : ""}`,
        link: "calendar.html",
        timestamp: new Date(`${event.start_date}T00:00:00+09:00`).getTime(),
        when: eventWhen(event.start_date)
      }));
  }

  function postItems(posts) {
    if (!Array.isArray(posts)) return [];
    return [...posts]
      .sort((a, b) => kstTimestamp(b.created_at) - kstTimestamp(a.created_at) || b.id - a.id)
      .slice(0, 12)
      .map(post => {
        const isNotice = post.category === "공지";
        return {
          id: `post-${post.id}`,
          kind: isNotice ? "공지" : "게시판",
          kindKey: isNotice ? "notice" : "board",
          title: post.title,
          body: `${post.category || "게시판"} · ${post.author_name || "작성자"}`,
          link: isNotice ? "notice.html" : "board.html",
          timestamp: kstTimestamp(post.created_at),
          when: relativeTimestamp(kstTimestamp(post.created_at))
        };
      });
  }

  function fileItems(files) {
    if (!Array.isArray(files)) return [];
    return [...files]
      .sort((a, b) => kstTimestamp(b.uploaded_at) - kstTimestamp(a.uploaded_at) || b.id - a.id)
      .slice(0, 8)
      .map(file => ({
        id: `file-${file.id}`,
        kind: "자료",
        kindKey: "file",
        title: file.original_name,
        body: `자료실 · ${file.author_name || "작성자"}`,
        link: "files.html",
        timestamp: kstTimestamp(file.uploaded_at),
        when: relativeTimestamp(kstTimestamp(file.uploaded_at))
      }));
  }

  function sortNotificationItems(list) {
    return [...list].sort((a, b) => {
      const aEvent = a.kindKey === "calendar";
      const bEvent = b.kindKey === "calendar";
      if (aEvent && bEvent) return a.timestamp - b.timestamp;
      if (aEvent) return -1;
      if (bEvent) return 1;
      return b.timestamp - a.timestamp;
    });
  }

  function buildNotificationItems(events, posts, files) {
    const combined = [...eventItems(events), ...postItems(posts), ...fileItems(files)];
    return sortNotificationItems(combined.filter(item => item.id && item.title)).slice(0, 30);
  }

  function notificationUnreadCount() {
    try {
      if (!localStorage.getItem("sap-access-token")) return 0;
      const cache = JSON.parse(localStorage.getItem(NOTIFICATION_CACHE_KEY) || "null");
      if (!cache || !Array.isArray(cache.items)) return 0;
      const seen = new Set(JSON.parse(localStorage.getItem(NOTIFICATION_SEEN_KEY) || "[]"));
      return cache.items.filter(item => item && item.id && !seen.has(item.id)).length;
    } catch {
      return 0;
    }
  }

  function updateNotificationBadge() {
    const count = notificationUnreadCount();
    document.querySelectorAll("[data-notification-badge]").forEach(badge => {
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.hidden = count === 0;
    });
  }

  function markNotificationSynced() {
    try { localStorage.setItem(NOTIFICATION_SYNC_KEY, String(Date.now())); } catch {}
  }

  function clearNotificationState() {
    try {
      localStorage.removeItem(NOTIFICATION_CACHE_KEY);
      localStorage.removeItem(NOTIFICATION_SEEN_KEY);
      localStorage.removeItem(NOTIFICATION_SYNC_KEY);
    } catch {}
    updateNotificationBadge();
  }

  function withTimeout(promise, ms) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))
    ]);
  }

  // 잠든 서버를 깨우는 동안 요청이 영원히 매달리지 않도록 중단 시한을 둡니다.
  async function fetchWithTimeout(url, options = {}, timeoutMs = 90000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchNotificationSource(path) {
    const response = await withTimeout(
      window.SAPAuth.apiFetch(`${API_ROOT}${path}`, { cache: "no-store", suppressAuthRedirect: true }),
      12000
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async function refreshNotificationCache({ force = false } = {}) {
    if (!window.SAPAuth || !localStorage.getItem("sap-access-token")) return null;
    if (!force) {
      const syncedAt = Number(localStorage.getItem(NOTIFICATION_SYNC_KEY) || 0);
      if (Date.now() - syncedAt < NOTIFICATION_SYNC_INTERVAL) return null;
    }
    if (notificationRefreshPromise) return notificationRefreshPromise;

    notificationRefreshPromise = (async () => {
      const [events, posts, files] = await Promise.allSettled([
        fetchNotificationSource("/events"),
        fetchNotificationSource("/posts"),
        fetchNotificationSource("/files")
      ]);
      if ([events, posts, files].some(result => result.status === "rejected")) return null;
      const items = buildNotificationItems(events.value, posts.value, files.value);
      if (items.length) {
        writeCache(NOTIFICATION_CACHE_KEY, items);
      } else {
        try { localStorage.removeItem(NOTIFICATION_CACHE_KEY); } catch {}
      }
      markNotificationSynced();
      updateNotificationBadge();
      return items;
    })();

    try {
      return await notificationRefreshPromise;
    } finally {
      notificationRefreshPromise = null;
    }
  }

  function scheduleNotificationRefresh() {
    if (currentFile() === "notifications.html") return;
    if (!localStorage.getItem("sap-access-token")) return;
    const syncedAt = Number(localStorage.getItem(NOTIFICATION_SYNC_KEY) || 0);
    if (Date.now() - syncedAt < NOTIFICATION_SYNC_INTERVAL) return;
    const run = () => { refreshNotificationCache().catch(() => {}); };
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(run, { timeout: 3000 });
    } else {
      setTimeout(run, 1500);
    }
  }

  window.addEventListener("storage", event => {
    if (event.key === NAV_HIDDEN_KEY) {
      const next = readHiddenNav();
      const changed = next.size !== hiddenNavKeys.size
        || [...next].some(key => !hiddenNavKeys.has(key));
      hiddenNavKeys = next;
      if (changed) renderSidebar();
    }
    if (event.key === APP_HIDDEN_KEY) {
      const next = readHiddenApps();
      const changed = next.size !== hiddenAppKeys.size
        || [...next].some(key => !hiddenAppKeys.has(key));
      hiddenAppKeys = next;
      if (changed) {
        document.dispatchEvent(new CustomEvent("sap:hidden-apps-changed", { detail: { hidden: [...next] } }));
      }
    }
    if (event.key === NOTIFICATION_CACHE_KEY || event.key === NOTIFICATION_SEEN_KEY) {
      updateNotificationBadge();
    }
  });
  window.addEventListener("load", scheduleNotificationRefresh);
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    updateNotificationBadge();
    scheduleNotificationRefresh();
  });

  window.SAPCommon = {
    API_ROOT, addDays, addMonths, appItems: () => APP_ITEMS.map(item => ({ ...item })), applyHiddenApps, applyHiddenNav,
    buildNotificationItems, clearNotificationState, escapeHtml, expandOccurrences, fetchUserData, fetchWithTimeout,
    hiddenAppKeys: () => [...hiddenAppKeys], hiddenNavKeys: () => [...hiddenNavKeys], localDate, markNotificationSynced,
    navItems, notificationUnreadCount, readCache, refreshNavSettings, refreshNotificationCache, relTime, renderSidebar,
    saveUserData, sortNotificationItems, updateNotificationBadge, withTimeout, writeCache
  };
  ensureSkipLink();
  renderSidebar();
  refreshNavSettings().catch(() => {});
  updateNotificationBadge();
})();
