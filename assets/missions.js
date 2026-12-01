/* 하루 미션·XP·연속 학습일.
   영어·베트남어 학습 페이지가 함께 쓰고, 모든 기록은 브라우저에만 저장합니다.
   미션은 날짜를 씨앗으로 만들어 새로고침해도 같은 미션이 나오고, 자정이 지나면 새로 시작합니다. */
(() => {
  const KEY = "sap-missions-v1";
  const DAILY_GOAL = 40;

  // 행동마다 주는 XP. 미션 종류와 같은 이름은 미션 진행도에도 반영됩니다.
  const ACTIONS = {
    listen: 1,
    read: 1,
    answer: 5,
    exam: 12,
    step: 10
  };

  const MISSION_META = {
    listen: { icon: "🎧", min: 6, span: 5, bonus: 15, title: (target) => `단어·문장 ${target}개 듣기` },
    read: { icon: "📖", min: 4, span: 3, bonus: 15, title: (target) => `암기 문장 ${target}개 넘기기` },
    answer: { icon: "✍️", min: 2, span: 3, bonus: 20, title: (target) => `모의고사 답변 ${target}개 제출하기` },
    exam: { icon: "🏁", min: 1, span: 0, bonus: 25, title: () => "모의고사 1회 마치기" }
  };

  // 네 종류 중 하루에 세 개만 나옵니다. 어떤 미션이 빠지는지는 날짜가 정합니다.
  const MISSION_POOL = ["listen", "read", "answer", "exam"];

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function dateKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseKey(key) {
    const parts = String(key || "").split("-").map(Number);
    return new Date(parts[0] || 2000, (parts[1] || 1) - 1, parts[2] || 1);
  }

  function shiftKey(key, days) {
    const date = parseKey(key);
    date.setDate(date.getDate() + days);
    return dateKey(date);
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function dateLabel(key) {
    try {
      return parseKey(key).toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
    } catch {
      return key;
    }
  }

  // 날짜마다 같은 미션이 나오도록 날짜를 씨앗으로 씁니다.
  function seedOf(key) {
    const date = parseKey(key);
    return date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();
  }

  function rand(seed, index) {
    // 이웃한 날짜(seed±1)끼리도 결과가 확 달라지도록 32비트 해시로 섞습니다.
    let value = (seed + index * 7919) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 2246822507) >>> 0;
    value = Math.imul(value ^ (value >>> 13), 3266489909) >>> 0;
    value = (value ^ (value >>> 16)) >>> 0;
    return value / 4294967296;
  }

  function buildMissions(key) {
    const seed = seedOf(key);
    const dropped = Math.floor(rand(seed, 11) * MISSION_POOL.length);
    return MISSION_POOL
      .filter((kind, index) => index !== dropped)
      .map((kind, index) => {
        const meta = MISSION_META[kind];
        return {
          kind,
          target: meta.span ? meta.min + Math.floor(rand(seed, index + 1) * meta.span) : meta.min,
          progress: 0,
          bonus: meta.bonus
        };
      });
  }

  function readMissions(saved, today) {
    if (!Array.isArray(saved) || !saved.length) return buildMissions(today);
    const list = saved.map((mission) => {
      const meta = mission && MISSION_META[mission.kind];
      if (!meta) return null;
      const target = Math.max(1, Number(mission.target) || meta.min);
      return {
        kind: mission.kind,
        target,
        progress: Math.max(0, Math.min(Number(mission.progress) || 0, target)),
        bonus: Number(mission.bonus) || meta.bonus
      };
    }).filter(Boolean);
    return list.length ? list : buildMissions(today);
  }

  function normalize(saved) {
    const today = todayKey();
    const previous = saved && typeof saved === "object" ? saved : null;
    const lastGoal = previous && typeof previous.lastGoal === "string" ? previous.lastGoal : "";
    if (!previous || previous.date !== today) {
      // 어제 목표를 채웠을 때만 연속일을 이어 갑니다. 하루를 건너뛰면 0부터 다시 셉니다.
      const alive = lastGoal === shiftKey(today, -1);
      return {
        v: 1,
        date: today,
        xp: 0,
        streak: alive ? Math.max(0, Number(previous && previous.streak) || 0) : 0,
        lastGoal,
        lastHref: previous && typeof previous.lastHref === "string" ? previous.lastHref : "",
        missions: buildMissions(today),
        seen: {}
      };
    }
    return {
      v: 1,
      date: today,
      xp: Math.max(0, Number(previous.xp) || 0),
      streak: Math.max(0, Number(previous.streak) || 0),
      lastGoal,
      lastHref: typeof previous.lastHref === "string" ? previous.lastHref : "",
      missions: readMissions(previous.missions, today),
      seen: previous.seen && typeof previous.seen === "object" ? previous.seen : {}
    };
  }

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "null");
    } catch {
      return null;
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {}
  }

  function hashText(text) {
    const value = String(text == null ? "" : text).slice(0, 200);
    let hash = 5381;
    for (let index = 0; index < value.length; index += 1) {
      hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
    }
    return hash.toString(36);
  }

  let state = normalize(read());
  const cards = new Set();
  const summaries = new Set();

  function missionDone(mission) {
    return mission.progress >= mission.target;
  }

  function doneCount() {
    return state.missions.filter(missionDone).length;
  }

  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));
  }

  function missionRow(mission) {
    const meta = MISSION_META[mission.kind] || MISSION_META.listen;
    const done = missionDone(mission);
    const percent = Math.round((mission.progress / mission.target) * 100);
    return `<li class="mission${done ? " is-done" : ""}">
      <span class="mission-icon" aria-hidden="true">${done ? "✓" : meta.icon}</span>
      <div class="mission-body">
        <div class="mission-top">
          <strong>${escapeHtml(meta.title(mission.target))}</strong>
          <span class="mission-count">${mission.progress} / ${mission.target}</span>
        </div>
        <div class="mission-track"><span style="width:${percent}%"></span></div>
      </div>
      <span class="mission-xp">+${mission.bonus} XP</span>
    </li>`;
  }

  function renderCard(element) {
    if (!element) return;
    const done = doneCount();
    const percent = Math.min(100, Math.round((state.xp / DAILY_GOAL) * 100));
    const goal = state.xp >= DAILY_GOAL;
    element.innerHTML = `
      <div class="missions-head">
        <div>
          <span class="missions-eyebrow">DAILY QUEST</span>
          <h2>오늘의 미션</h2>
          <p class="missions-note">${escapeHtml(dateLabel(state.date))} · 매일 자정에 새로 시작됩니다</p>
        </div>
        <span class="missions-streak" title="연속 목표 달성일">
          <span aria-hidden="true">🔥</span>
          <strong>${state.streak}일</strong>
          <span class="missions-streak-label">연속</span>
        </span>
      </div>
      <div class="missions-goal">
        <div class="missions-goal-head">
          <span>미션 ${done} / ${state.missions.length}</span>
          <strong>${state.xp} / ${DAILY_GOAL} XP</strong>
        </div>
        <div class="missions-track" role="progressbar" aria-label="오늘 목표 XP"
          aria-valuemin="0" aria-valuemax="${DAILY_GOAL}" aria-valuenow="${Math.min(state.xp, DAILY_GOAL)}">
          <span style="width:${percent}%"></span>
        </div>
      </div>
      <ul class="missions-list">${state.missions.map(missionRow).join("")}</ul>
      ${goal ? `<p class="missions-goal-done" role="status">오늘 목표 달성! 🔥 ${state.streak}일 연속 학습 중입니다.</p>` : ""}
      <p class="missions-status" data-missions-status role="status" aria-live="polite"></p>`;
  }

  function renderSummary(element) {
    if (!element) return;
    const percent = Math.min(100, Math.round((state.xp / DAILY_GOAL) * 100));
    const href = state.lastHref || "vietnamese.html#course";
    if (element.tagName === "A") element.setAttribute("href", href);
    element.innerHTML = `
      <div class="missions-home-main">
        <span class="missions-home-label">DAILY QUEST</span>
        <strong>오늘의 미션 ${doneCount()} / ${state.missions.length}</strong>
        <span class="missions-home-xp">${state.xp} / ${DAILY_GOAL} XP</span>
      </div>
      <div class="missions-home-track" role="progressbar" aria-label="오늘 목표 XP"
        aria-valuemin="0" aria-valuemax="${DAILY_GOAL}" aria-valuenow="${Math.min(state.xp, DAILY_GOAL)}">
        <span style="width:${percent}%"></span>
      </div>
      <div class="missions-home-side">
        <span>🔥 ${state.streak}일 연속</span>
        <span class="missions-home-link">이어서 학습 →</span>
      </div>`;
    element.hidden = false;
  }

  function renderAll() {
    cards.forEach(renderCard);
    summaries.forEach(renderSummary);
  }

  function announce(mission) {
    if (!mission) return;
    const meta = MISSION_META[mission.kind];
    if (!meta) return;
    cards.forEach((element) => {
      const status = element.querySelector("[data-missions-status]");
      if (!status) return;
      status.textContent = `미션 완료 · ${meta.title(mission.target)} +${mission.bonus} XP`;
      clearTimeout(element._missionsTimer);
      element._missionsTimer = setTimeout(() => {
        if (status.isConnected) status.textContent = "";
      }, 6000);
    });
  }

  /**
   * 학습 행동을 기록합니다. 같은 행동(detail)은 하루에 한 번만 인정해
   * 같은 문장을 반복 재생해도 진행도가 부풀지 않습니다.
   * 돌려주는 값: { completed: 완료한 미션 또는 null, reached: 오늘 목표 달성 여부 }
   */
  function record(kind, detail) {
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, kind)) return null;
    state = normalize(read() || state);
    const key = `${kind}:${hashText(detail)}`;
    if (state.seen[key]) return null;
    if (Object.keys(state.seen).length >= 500) return null;
    state.seen[key] = 1;
    state.xp += ACTIONS[kind];

    let completed = null;
    state.missions.forEach((mission) => {
      if (mission.kind !== kind || missionDone(mission)) return;
      mission.progress = Math.min(mission.target, mission.progress + 1);
      if (missionDone(mission)) {
        state.xp += mission.bonus;
        completed = mission;
      }
    });

    const yesterday = shiftKey(state.date, -1);
    const reached = state.xp >= DAILY_GOAL && state.lastGoal !== state.date;
    if (reached) {
      state.streak = state.lastGoal === yesterday ? state.streak + 1 : 1;
      state.lastGoal = state.date;
    }

    save();
    renderAll();
    announce(completed);
    return { completed, reached };
  }

  // 마지막으로 본 학습 위치를 기억해 홈의 "이어서 학습"이 그곳으로 갑니다.
  function visit(href) {
    if (typeof href !== "string" || !href) return;
    if (state.lastHref === href) return;
    state.lastHref = href;
    save();
  }

  function mount(element, options = {}) {
    if (!element || cards.has(element)) return;
    cards.add(element);
    if (typeof options.href === "string" && options.href) visit(options.href);
    renderCard(element);
  }

  function mountSummary(element) {
    if (!element || summaries.has(element)) return;
    summaries.add(element);
    renderSummary(element);
  }

  function autoMount() {
    if (typeof document === "undefined") return;
    const card = document.getElementById("missions");
    if (card) {
      const base = card.getAttribute("data-href") || "";
      let hash = "";
      try {
        hash = decodeURIComponent((location.hash || "").slice(1));
      } catch {}
      const href = hash && base.includes("#") ? `${base.split("#")[0]}#${hash}` : base;
      mount(card, { href });
    }
    const summary = document.getElementById("missions-home");
    if (summary) mountSummary(summary);
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", autoMount);
    } else {
      autoMount();
    }
    // 다른 탭에서 학습해도 진행도가 맞춰지도록 다시 읽습니다.
    window.addEventListener("storage", (event) => {
      if (event.key !== KEY) return;
      state = normalize(read());
      renderAll();
    });
    // 탭을 켜 둔 채 자정을 넘겨도 새 미션으로 바뀌게 합니다.
    setInterval(() => {
      if (state.date === todayKey()) return;
      state = normalize(state);
      renderAll();
    }, 60000);
  }

  window.SapMissions = {
    record,
    visit,
    mount,
    mountSummary,
    state: snapshot,
    goal: DAILY_GOAL,
    dateLabel
  };
})();
