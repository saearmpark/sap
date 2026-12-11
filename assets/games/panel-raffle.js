(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 30;
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5\n참가자 6";

  const namesInput = document.getElementById("raffle-names");
  const startBtn = document.getElementById("raffle-start");
  const drawBtn = document.getElementById("raffle-draw");
  const resetBtn = document.getElementById("raffle-reset");
  const lotsEl = document.getElementById("raffle-lots");
  const statusEl = document.getElementById("raffle-status");
  const resultsEl = document.getElementById("raffle-results");

  let state = null;
  let timer = 0;
  let pending = -1;
  let drawing = false;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function remainingCount() {
    if (!state) return 0;
    return state.lots.filter((lot) => !lot.drawn).length;
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = 0;
    }
  }

  function clearFlash() {
    lotsEl.querySelectorAll(".is-flash").forEach((button) => button.classList.remove("is-flash"));
  }

  function renderLots() {
    lotsEl.replaceChildren(...state.lots.map((lot, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "raffle-lot";
      button.textContent = "?";
      button.dataset.raffleLot = String(index);
      button.setAttribute("aria-label", `제비 ${index + 1}`);
      button.addEventListener("click", () => drawLot(index));
      return button;
    }));
  }

  function build() {
    const parsed = SapDraw.parseNames(namesInput.value, MIN_PLAYERS, MAX_PLAYERS);
    if (parsed.error) {
      setStatus(parsed.error);
      namesInput.focus();
      return false;
    }
    stopTimer();
    clearFlash();
    const names = parsed.names;

    state = {
      lots: SapDraw.shuffle(names).map((name) => ({ name, drawn: false })),
      winners: [],
    };
    pending = -1;
    drawing = false;
    resultsEl.replaceChildren();
    renderLots();
    drawBtn.disabled = false;
    startBtn.disabled = false;
    startBtn.textContent = "다시 섞기";
    setStatus(`제비 ${names.length}개를 섞었습니다. 제비를 직접 고르거나 ‘제비 뽑기’를 누르세요.`);
    return true;
  }

  function reveal(index) {
    stopTimer();
    clearFlash();
    if (!state) {
      drawing = false;
      pending = -1;
      return;
    }
    const lot = state.lots[index];
    if (!lot || lot.drawn) {
      drawing = false;
      pending = -1;
      return;
    }
    pending = -1;
    lot.drawn = true;
    const button = lotsEl.children[index];
    if (button) {
      button.textContent = lot.name;
      button.classList.add("is-open", "is-winner");
      button.disabled = true;
      button.setAttribute("aria-label", `${lot.name} 제비`);
    }
    state.winners.push(lot.name);
    const item = document.createElement("li");
    item.textContent = lot.name;
    resultsEl.append(item);

    drawing = false;
    const remaining = remainingCount();
    Array.from(lotsEl.children).forEach((child, childIndex) => {
      child.disabled = state.lots[childIndex].drawn;
    });
    startBtn.disabled = false;

    if (remaining <= 0) {
      drawBtn.disabled = true;
      setStatus(`모든 제비를 뽑았습니다. 순서: ${state.winners.map((name, order) => `${order + 1}번 ${name}`).join(", ")}`);
      return;
    }
    drawBtn.disabled = false;
    setStatus(`당첨자: ${lot.name}. 남은 제비 ${remaining}개. 이어서 다음 제비를 뽑을 수 있습니다.`);
  }

  function drawLot(index) {
    if (drawing || !state) return;
    if (remainingCount() <= 0) return;
    const lot = state.lots[index];
    if (!lot || lot.drawn) return;

    if (SapDraw.prefersReducedMotion()) {
      reveal(index);
      return;
    }

    drawing = true;
    pending = index;
    Array.from(lotsEl.children).forEach((button) => { button.disabled = true; });
    drawBtn.disabled = true;
    startBtn.disabled = true;
    setStatus("제비를 고르는 중...");
    let ticks = 0;
    timer = setInterval(() => {
      const open = Array.from(lotsEl.children).filter((button) => !button.classList.contains("is-open"));
      clearFlash();
      if (open.length) open[SapDraw.randomInt(open.length)].classList.add("is-flash");
      ticks += 1;
      if (ticks >= 9) reveal(index);
    }, 65);
  }

  function drawRandom() {
    if (!state) {
      if (!build()) return;
    }
    const candidates = state.lots
      .map((lot, index) => (lot.drawn ? -1 : index))
      .filter((index) => index >= 0);
    if (!candidates.length) return;
    drawLot(candidates[SapDraw.randomInt(candidates.length)]);
  }

  function invalidate() {
    stopTimer();
    clearFlash();
    drawing = false;
    pending = -1;
    if (!state) return;
    state = null;
    lotsEl.replaceChildren();
    resultsEl.replaceChildren();
    drawBtn.disabled = true;
    startBtn.disabled = false;
    startBtn.textContent = "제비 섞기";
    setStatus("참가자가 바뀌었습니다. ‘제비 섞기’를 다시 눌러 주세요.");
  }

  function reset() {
    stopTimer();
    clearFlash();
    drawing = false;
    pending = -1;
    state = null;
    lotsEl.replaceChildren();
    resultsEl.replaceChildren();
    drawBtn.disabled = true;
    startBtn.disabled = false;
    startBtn.textContent = "제비 섞기";
    setStatus("참가자를 확인하고 ‘제비 섞기’를 누르세요.");
  }

  namesInput.addEventListener("input", invalidate);
  startBtn.addEventListener("click", build);
  drawBtn.addEventListener("click", drawRandom);
  resetBtn.addEventListener("click", reset);

  function init() {
    SapDraw.rememberNames(namesInput, "raffle");
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    build();
  }

  function stop() {
    if (drawing && pending >= 0) {
      reveal(pending);
      return;
    }
    stopTimer();
    clearFlash();
  }

  registerGame("panel-raffle", { init, stop });
})();
