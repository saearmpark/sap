(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 20;
  const TAU = Math.PI * 2;
  const SPIN_MS = 3600;
  const FONT = '"Pretendard", "Apple SD Gothic Neo", -apple-system, "Segoe UI", sans-serif';
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5\n참가자 6";
  const SLICE_COLORS = [
    "#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed",
    "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5",
  ];

  const canvas = document.getElementById("roulette-canvas");
  const namesInput = document.getElementById("roulette-names");
  const removeInput = document.getElementById("roulette-remove");
  const startBtn = document.getElementById("roulette-start");
  const resetBtn = document.getElementById("roulette-reset");
  const statusEl = document.getElementById("roulette-status");
  const resultsEl = document.getElementById("roulette-results");

  let board = null;
  let state = null;
  let stopWatching = null;
  let raf = 0;
  let appliedText = "";

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function removeMode() {
    return Boolean(removeInput.checked);
  }

  // 밝은 색 칸에는 어두운 글자를 써서 이름이 잘 보이게 합니다.
  function readable(hex) {
    const value = parseInt(hex.slice(1), 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.62 ? "#1f2937" : "#ffffff";
  }

  function stopAnimation() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function roundRect(ctx, x, y, width, height, radius) {
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, width, height, radius);
      return;
    }
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + width, y, x + width, y + height, radius);
    ctx.arcTo(x + width, y + height, x, y + height, radius);
    ctx.arcTo(x, y + height, x, y, radius);
    ctx.arcTo(x, y, x + width, y, radius);
    ctx.closePath();
  }

  function resize() {
    const parent = canvas.parentElement;
    const parentStyle = parent ? getComputedStyle(parent) : null;
    const padding = parentStyle
      ? (parseFloat(parentStyle.paddingLeft) || 0) + (parseFloat(parentStyle.paddingRight) || 0)
      : 0;
    const available = (parent ? parent.clientWidth : 0) - padding;
    const width = Math.max(300, Math.min(520, available || 520));
    board = SapDraw.fitCanvas(canvas, {
      height: width + 46,
      minWidth: width,
      maxWidth: width,
    });
    drawWheel();
  }

  function drawWheel() {
    if (!board) return;
    const { ctx, width, height } = board;
    const colors = SapDraw.themeColors();
    const dark = document.documentElement.dataset.theme === "dark";
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = width / 2 + 12;
    const radius = width / 2 - 18;
    const wheel = state?.wheel || [];

    // 바늘
    const pointerTop = cy - radius - 22;
    ctx.beginPath();
    ctx.moveTo(cx - 11, pointerTop);
    ctx.lineTo(cx + 11, pointerTop);
    ctx.lineTo(cx, pointerTop + 24);
    ctx.closePath();
    ctx.fillStyle = "#dc2626";
    ctx.fill();
    ctx.strokeStyle = dark ? "rgba(255,255,255,.7)" : "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (!wheel.length) {
      ctx.save();
      ctx.setLineDash([9, 9]);
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = colors.soft;
      ctx.font = `700 14px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("참가자를 적용하면 룰렛이 만들어집니다", cx, cy);
      return;
    }

    const step = TAU / wheel.length;

    // 칸
    wheel.forEach((slice, index) => {
      const start = state.angle + index * step - Math.PI / 2;
      const end = start + step;
      const done = slice.done && index !== state.lastWinner;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = done ? (dark ? "#3b3f45" : "#d6d9de") : slice.color;
      ctx.fill();
      ctx.strokeStyle = dark ? "rgba(17,19,22,.6)" : "rgba(255,255,255,.8)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });

    // 바깥 테두리
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 6;
    ctx.stroke();

    // 당첨 칸 강조
    if (state.lastWinner >= 0 && !state.spin) {
      const mid = state.angle + (state.lastWinner + 0.5) * step - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 4, mid - step / 2 + 0.02, mid + step / 2 - 0.02);
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // 이름
    const fontSize = wheel.length > 14 ? 10 : wheel.length > 9 ? 11 : 12.5;
    wheel.forEach((slice, index) => {
      const mid = state.angle + (index + 0.5) * step - Math.PI / 2;
      const done = slice.done && index !== state.lastWinner;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);
      ctx.translate(radius * 0.64, 0);
      if (Math.cos(mid) < 0) ctx.rotate(Math.PI);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 ${fontSize}px ${FONT}`;
      ctx.fillStyle = done ? (dark ? "#a7adb6" : "#6b7280") : readable(slice.color);
      ctx.fillText(SapDraw.fitText(ctx, slice.name, Math.min(104, radius * 0.56)), 0, 0);
      ctx.restore();
    });

    // 가운데 축
    const hub = Math.max(24, radius * 0.17);
    ctx.beginPath();
    ctx.arc(cx, cy, hub, 0, TAU);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = colors.ink;
    ctx.font = `800 ${Math.max(10, Math.round(hub * 0.4))}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("룰렛", cx, cy + 0.5);

    if (height && width) {
      // 하단 여백에 현재 결과 수를 작게 표시합니다.
      if (state.winners.length) {
        ctx.fillStyle = colors.soft;
        ctx.font = `700 11px ${FONT}`;
        ctx.textAlign = "center";
        ctx.fillText(
          removeMode() ? `뽑힌 순위 ${state.winners.length}명` : `뽑은 횟수 ${state.winners.length}번`,
          cx,
          height - 14,
        );
      }
    }
  }

  function addResult(slice) {
    const order = state.winners.length;
    const item = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "draw-dot";
    dot.style.background = slice.color;
    const strong = document.createElement("strong");
    strong.textContent = slice.name;
    item.append(
      dot,
      document.createTextNode(removeMode() ? `${order}등 ` : `${order}번째 `),
      strong,
    );
    resultsEl.append(item);
  }

  function finishSpin() {
    const spin = state?.spin;
    if (!spin) return;
    state.spin = null;
    state.angle = ((spin.to % TAU) + TAU) % TAU;
    state.lastWinner = spin.index;
    const slice = state.wheel[spin.index];
    const useRemove = removeMode();
    if (useRemove) slice.done = true;
    state.winners.push(slice.name);
    addResult(slice);
    startBtn.disabled = false;

    if (useRemove) {
      const remaining = state.wheel.filter((item) => !item.done);
      if (remaining.length === 1) {
        const last = remaining[0];
        last.done = true;
        state.lastWinner = state.wheel.indexOf(last);
        state.winners.push(last.name);
        addResult(last);
        setStatus(`순위가 모두 정해졌습니다. ${state.winners.length}명의 결과는 아래 목록에서 확인하세요.`);
        startBtn.disabled = true;
      } else if (remaining.length === 0) {
        setStatus(`순위가 모두 정해졌습니다. ${state.winners.length}명의 결과는 아래 목록에서 확인하세요.`);
        startBtn.disabled = true;
      } else {
        setStatus(`당첨: ${slice.name}. 남은 참가자 ${remaining.length}명, ‘룰렛 돌리기’로 다음 순위를 뽑으세요.`);
      }
    } else {
      setStatus(`당첨: ${slice.name}. 다시 돌리면 새로 뽑습니다.`);
    }
    drawWheel();
  }

  function tick(now) {
    raf = 0;
    if (!state?.spin) return;
    const progress = Math.min(1, (now - state.spin.started) / state.spin.duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    state.angle = state.spin.from + (state.spin.to - state.spin.from) * eased;
    drawWheel();
    if (progress < 1) raf = requestAnimationFrame(tick);
    else finishSpin();
  }

  function spin() {
    if (!state || state.spin) return;
    if (namesInput.value !== appliedText && !applyNames()) return;
    const wheel = state.wheel;
    const step = TAU / wheel.length;
    const candidates = wheel
      .map((slice, index) => ({ slice, index }))
      .filter(({ slice }) => !removeMode() || !slice.done);
    if (!candidates.length) {
      setStatus("모든 순위를 뽑았습니다. ‘참가자 적용’을 눌러 새로 시작하세요.");
      return;
    }
    const pick = candidates[SapDraw.randomInt(candidates.length)];
    const turns = 4 + SapDraw.randomInt(4);
    // 칸 경계에 딱 붙지 않도록 안쪽에서 멈춥니다.
    const jitter = (SapDraw.randomInt(61) / 100 - 0.3) * step;
    const desired = -(pick.index + 0.5) * step + jitter;
    const current = state.angle;
    const delta = ((desired - current) % TAU + TAU) % TAU;
    const to = current + turns * TAU + delta;

    state.spin = {
      from: current,
      to,
      index: pick.index,
      started: performance.now(),
      duration: SPIN_MS,
    };
    state.lastWinner = -1;
    startBtn.disabled = true;
    setStatus("룰렛이 돌아가는 중...");

    if (SapDraw.prefersReducedMotion()) {
      state.angle = to;
      finishSpin();
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  function applyNames() {
    const parsed = SapDraw.parseNames(namesInput.value, MIN_PLAYERS, MAX_PLAYERS);
    if (parsed.error) {
      setStatus(parsed.error);
      namesInput.focus();
      return false;
    }
    stopAnimation();
    state = {
      wheel: parsed.names.map((name, index) => ({
        name,
        color: SLICE_COLORS[index % SLICE_COLORS.length],
        done: false,
      })),
      angle: 0,
      spin: null,
      winners: [],
      lastWinner: -1,
    };
    appliedText = namesInput.value;
    resultsEl.replaceChildren();
    startBtn.disabled = false;
    setStatus(`참가자 ${parsed.names.length}명으로 룰렛을 준비했습니다. ‘룰렛 돌리기’를 누르세요.`);
    drawWheel();
    return true;
  }

  function invalidate() {
    if (!state || state.spin) return;
    if (namesInput.value === appliedText) return;
    state = null;
    resultsEl.replaceChildren();
    startBtn.disabled = true;
    setStatus("참가자가 바뀌었습니다. ‘참가자 적용’을 눌러 주세요.");
    drawWheel();
  }

  removeInput.addEventListener("change", () => {
    stopAnimation();
    if (!state) {
      drawWheel();
      return;
    }
    state.wheel.forEach((slice) => { slice.done = false; });
    state.spin = null;
    state.winners = [];
    state.lastWinner = -1;
    resultsEl.replaceChildren();
    startBtn.disabled = false;
    setStatus(removeMode()
      ? "뽑힌 참가자를 제외하고 순위를 정합니다. ‘룰렛 돌리기’를 누르세요."
      : "뽑힌 참가자도 다음 판에 다시 나옵니다. ‘룰렛 돌리기’를 누르세요.");
    drawWheel();
  });

  namesInput.addEventListener("input", invalidate);
  startBtn.addEventListener("click", spin);
  resetBtn.addEventListener("click", applyNames);

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    applyNames();
  }

  function stop() {
    stopAnimation();
    if (!state?.spin) return;
    // 화면을 떠날 때는 돌고 있던 룰렛을 멈춘 자리에서 결과를 확정합니다.
    state.angle = state.spin.to;
    finishSpin();
  }

  registerGame("panel-roulette", { init, stop });
})();
