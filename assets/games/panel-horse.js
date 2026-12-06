(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 10;
  const FONT = '"Pretendard", "Apple SD Gothic Neo", -apple-system, "Segoe UI", sans-serif';
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5";
  const HORSE_COLORS = [
    "#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed",
    "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5",
  ];

  const canvas = document.getElementById("horse-canvas");
  const namesInput = document.getElementById("horse-names");
  const startBtn = document.getElementById("horse-start");
  const resetBtn = document.getElementById("horse-reset");
  const statusEl = document.getElementById("horse-status");
  const resultsEl = document.getElementById("horse-results");

  let board = null;
  let horses = [];
  let stopWatching = null;
  let raf = 0;
  let running = false;
  let lastTime = 0;
  let raceStart = 0;
  let finishCount = 0;
  let appliedText = "";

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function countNames() {
    return namesInput.value
      .split(/[\n,]+/)
      .map((name) => name.trim())
      .filter(Boolean).length;
  }

  function readable(hex) {
    const value = parseInt(hex.slice(1), 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.62 ? "#1f2937" : "#ffffff";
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

  // 말과 결승선이 놓일 위치를 계산합니다.
  function layout() {
    const width = board?.width || 700;
    const height = board?.height || 320;
    const left = 18;
    const right = width - 26;
    const top = 26;
    const bottom = height - 14;
    const count = Math.max(1, horses.length);
    const laneHeight = (bottom - top) / count;
    const startX = left + 64;
    const finishX = Math.max(startX + 60, right - 34);
    return { width, height, left, right, top, bottom, count, laneHeight, startX, finishX };
  }

  function stopAnimation() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function resize() {
    const parent = canvas.parentElement;
    const parentStyle = parent ? getComputedStyle(parent) : null;
    const padding = parentStyle
      ? (parseFloat(parentStyle.paddingLeft) || 0) + (parseFloat(parentStyle.paddingRight) || 0)
      : 0;
    const available = (parent ? parent.clientWidth : 0) - padding;
    const width = Math.max(300, Math.min(700, available || 700));
    const count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, horses.length || countNames()));
    const laneHeight = count <= 6 ? 52 : 46;
    const height = 30 + count * laneHeight + 18;
    board = SapDraw.fitCanvas(canvas, {
      height,
      minWidth: width,
      maxWidth: width,
    });
    draw();
  }

  function drawHorse(ctx, horse, index, colors, dark) {
    const geo = layout();
    const centerY = geo.top + index * geo.laneHeight + geo.laneHeight / 2;
    const cx = horse.x;
    const bob = horse.finished ? 0 : Math.sin(horse.phase * 2) * 1.1;
    const cy = centerY + bob;
    const moving = !horse.finished;

    ctx.save();

    // 그림자
    ctx.beginPath();
    ctx.ellipse(cx, centerY + 16, 20, 3.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
    ctx.fill();

    ctx.font = `700 ${geo.width < 380 ? 10 : 10.5}px ${FONT}`;
    const text = SapDraw.fitText(ctx, horse.name, Math.min(96, geo.width * 0.24));
    const capsuleWidth = Math.max(56, ctx.measureText(text).width + 24);
    const capsuleHeight = 22;
    const left = Math.max(geo.left + capsuleWidth / 2 + 2,
      Math.min(geo.right - capsuleWidth / 2 - 2, cx));

    // 꼬리
    const swing = moving ? Math.sin(horse.phase * 4) * 2 : 0;
    ctx.strokeStyle = horse.color;
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(left - capsuleWidth / 2 + 2, cy - 2);
    ctx.quadraticCurveTo(left - capsuleWidth / 2 - 12, cy - 8 + swing, left - capsuleWidth / 2 - 10, cy + 4);
    ctx.stroke();

    // 다리
    const stride = moving ? Math.sin(horse.phase * 5) * 4 : 0;
    ctx.strokeStyle = dark ? "rgba(255,255,255,.75)" : "rgba(20,22,25,.7)";
    ctx.lineWidth = 2.2;
    for (const [dx, direction] of [[-12, 1], [-5, -1], [5, 1], [12, -1]]) {
      ctx.beginPath();
      ctx.moveTo(left + dx, cy + 9);
      ctx.lineTo(left + dx + direction * stride, cy + 19);
      ctx.stroke();
    }

    // 이름을 품은 몸통
    ctx.beginPath();
    roundRect(ctx, left - capsuleWidth / 2, cy - capsuleHeight / 2, capsuleWidth, capsuleHeight, capsuleHeight / 2);
    ctx.fillStyle = horse.color;
    ctx.fill();
    ctx.strokeStyle = dark ? "rgba(255,255,255,.45)" : "rgba(0,0,0,.16)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 머리와 귀
    const headX = left + capsuleWidth / 2 - 4;
    const headY = cy - capsuleHeight / 2 - 5;
    ctx.beginPath();
    ctx.moveTo(headX - 5, headY + 4);
    ctx.lineTo(headX - 2, headY - 8);
    ctx.lineTo(headX + 3, headY - 1);
    ctx.closePath();
    ctx.fillStyle = horse.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(headX, headY, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = horse.color;
    ctx.fill();
    ctx.strokeStyle = dark ? "rgba(255,255,255,.5)" : "rgba(0,0,0,.18)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headX + 2, headY - 1, 1.2, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    // 이름
    ctx.fillStyle = readable(horse.color);
    ctx.font = `700 ${geo.width < 380 ? 10 : 10.5}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left, cy + 0.5);

    // 도착 순위 배지
    if (horse.finished) {
      ctx.beginPath();
      ctx.arc(left, cy - 21, 9, 0, Math.PI * 2);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
      ctx.strokeStyle = dark ? "#111317" : "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#1f2937";
      ctx.font = `800 10px ${FONT}`;
      ctx.fillText(String(horse.rank), left, cy - 20.5);
    }

    ctx.restore();
  }

  function draw() {
    if (!board) return;
    const { ctx, width, height } = board;
    const colors = SapDraw.themeColors();
    const dark = document.documentElement.dataset.theme === "dark";
    const geo = layout();
    ctx.clearRect(0, 0, width, height);

    // 트랙
    ctx.beginPath();
    roundRect(ctx, geo.left - 6, geo.top - 8, geo.right - geo.left + 12, geo.bottom - geo.top + 16, 12);
    ctx.fillStyle = dark ? "#22262b" : "#eef1f4";
    ctx.fill();

    for (let index = 0; index < geo.count; index += 1) {
      const y = geo.top + index * geo.laneHeight;
      if (index % 2 === 0) {
        ctx.fillStyle = dark ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.035)";
        ctx.fillRect(geo.left, y, geo.right - geo.left, geo.laneHeight);
      }
      if (index > 0) {
        ctx.save();
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = dark ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.12)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(geo.left, y);
        ctx.lineTo(geo.right, y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 출발선
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = dark ? "rgba(255,255,255,.3)" : "rgba(0,0,0,.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(geo.startX - 20, geo.top);
    ctx.lineTo(geo.startX - 20, geo.bottom);
    ctx.stroke();
    ctx.restore();

    // 결승선 체커
    const finishX = geo.right - 14;
    const cell = 6;
    for (let y = geo.top; y < geo.bottom; y += cell) {
      for (let x = finishX; x < finishX + 12; x += cell) {
        const on = (Math.round((x - finishX) / cell) + Math.round((y - geo.top) / cell)) % 2 === 0;
        ctx.fillStyle = on
          ? (dark ? "#e5e7eb" : "#1f2937")
          : (dark ? "#1f2937" : "#e5e7eb");
        ctx.fillRect(x, y, cell, Math.min(cell, geo.bottom - y));
      }
    }

    ctx.fillStyle = colors.soft;
    ctx.font = `700 10px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("출발", geo.startX, geo.top - 13);
    ctx.fillText("결승", finishX + 6, geo.top - 13);

    if (!horses.length) {
      ctx.fillStyle = colors.soft;
      ctx.font = `700 13px ${FONT}`;
      ctx.fillText("참가자를 적용하면 경주가 준비됩니다", width / 2, height / 2);
      return;
    }

    horses.forEach((horse, index) => drawHorse(ctx, horse, index, colors, dark));
  }

  function addResult(horse) {
    const item = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "draw-dot";
    dot.style.background = horse.color;
    const strong = document.createElement("strong");
    strong.textContent = horse.name;
    const time = document.createElement("span");
    time.className = "horse-time";
    time.textContent = ` — ${horse.time.toFixed(1)}초`;
    item.append(dot, document.createTextNode(`${horse.rank}등 `), strong, time);
    resultsEl.append(item);
  }

  function finishRace() {
    stopAnimation();
    running = false;
    startBtn.disabled = false;
    startBtn.textContent = "다시 경주";
    const first = horses.find((horse) => horse.rank === 1);
    setStatus(`경주가 끝났습니다! 1등 ${first ? first.name : ""}. 결과는 아래 목록에서 확인하세요.`);
    draw();
  }

  function step(dt, now) {
    const { finishX } = layout();
    const crossed = [];
    for (const horse of horses) {
      if (horse.finished) continue;
      horse.phase += dt * 8;
      const surge = Math.sin(horse.phase * 0.75 + horse.seed) > 0.6 ? 1.3 : 1;
      horse.x += horse.speed * surge * dt;
      if (horse.x >= finishX) crossed.push(horse);
    }
    if (crossed.length) {
      crossed.sort((a, b) => b.x - a.x);
      for (const horse of crossed) {
        horse.x = finishX;
        horse.finished = true;
        horse.rank = ++finishCount;
        horse.time = (now - raceStart) / 1000;
        addResult(horse);
      }
      if (finishCount < horses.length) {
        const ordered = horses.filter((horse) => horse.finished).sort((a, b) => a.rank - b.rank);
        const last = ordered[ordered.length - 1];
        setStatus(`경주 중... ${last.rank}등 ${last.name} 도착!`);
      }
    }
    if (finishCount >= horses.length) finishRace();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    step(dt, now);
    draw();
    if (running) raf = requestAnimationFrame(loop);
    else raf = 0;
  }

  function finishInstantly() {
    const { finishX } = layout();
    const order = SapDraw.shuffle(horses.map((horse, index) => index));
    order.forEach((index) => {
      const horse = horses[index];
      horse.x = finishX;
      horse.finished = true;
      horse.rank = ++finishCount;
      horse.time = 6 + SapDraw.randomInt(35) / 10;
      addResult(horse);
    });
    finishRace();
  }

  function start() {
    if (running) return;
    if (namesInput.value !== appliedText && !applyNames()) return;
    if (horses.length < MIN_PLAYERS) {
      setStatus(`참가자를 ${MIN_PLAYERS}명 이상 입력해 주세요.`);
      return;
    }
    stopAnimation();
    resultsEl.replaceChildren();
    finishCount = 0;
    const { startX, finishX } = layout();
    const distance = Math.max(120, finishX - startX);
    horses.forEach((horse) => {
      horse.x = startX;
      horse.finished = false;
      horse.rank = 0;
      horse.time = 0;
      // 화면 폭과 상관없이 한 경주가 약 6~9초 걸리도록 속도를 맞춥니다.
      horse.speed = distance / (6.8 + SapDraw.randomInt(24) / 10);
      horse.phase = SapDraw.randomInt(628) / 100;
      horse.seed = SapDraw.randomInt(628) / 100;
    });
    raceStart = performance.now();
    running = true;
    startBtn.disabled = true;
    startBtn.textContent = "경주 중...";
    setStatus("말들이 출발했습니다!");
    if (SapDraw.prefersReducedMotion()) {
      finishInstantly();
      return;
    }
    lastTime = performance.now();
    draw();
    raf = requestAnimationFrame(loop);
  }

  function applyNames() {
    const parsed = SapDraw.parseNames(namesInput.value, MIN_PLAYERS, MAX_PLAYERS);
    if (parsed.error) {
      setStatus(parsed.error);
      namesInput.focus();
      return false;
    }
    stopAnimation();
    running = false;
    horses = parsed.names.map((name, index) => ({
      name,
      color: HORSE_COLORS[index % HORSE_COLORS.length],
      x: layout().startX,
      speed: 0,
      phase: SapDraw.randomInt(628) / 100,
      seed: SapDraw.randomInt(628) / 100,
      finished: false,
      rank: 0,
      time: 0,
    }));
    appliedText = namesInput.value;
    finishCount = 0;
    resultsEl.replaceChildren();
    startBtn.disabled = false;
    startBtn.textContent = "경주 시작";
    setStatus(`참가자 ${horses.length}명이 준비되었습니다. ‘경주 시작’을 누르세요.`);
    resize();
    return true;
  }

  namesInput.addEventListener("input", () => {
    if (running) return;
    if (namesInput.value !== appliedText) {
      setStatus("참가자를 바꾸었습니다. ‘참가자 적용’을 누르거나 경주 시작을 누르세요.");
    }
  });
  startBtn.addEventListener("click", start);
  resetBtn.addEventListener("click", applyNames);

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    applyNames();
  }

  function stop() {
    stopAnimation();
    if (!running) return;
    // 화면을 떠날 때는 현재 위치가 앞선 말부터 순위를 마무리합니다.
    const rest = horses.filter((horse) => !horse.finished).sort((a, b) => b.x - a.x);
    for (const horse of rest) {
      horse.finished = true;
      horse.rank = ++finishCount;
      horse.time = (performance.now() - raceStart) / 1000;
      horse.x = layout().finishX;
      addResult(horse);
    }
    finishRace();
  }

  registerGame("panel-horse", { init, stop });
})();
