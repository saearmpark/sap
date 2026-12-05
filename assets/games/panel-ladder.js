(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 16;
  const ROWS = 14;
  const COVER_FROM = 4;
  const COVER_TO = 10;
  const FONT = '"Pretendard", "Apple SD Gothic Neo", -apple-system, "Segoe UI", sans-serif';
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5";

  const canvas = document.getElementById("ladder-canvas");
  const namesInput = document.getElementById("ladder-names");
  const prizesInput = document.getElementById("ladder-prizes");
  const buildBtn = document.getElementById("ladder-build");
  const startBtn = document.getElementById("ladder-start");
  const resetBtn = document.getElementById("ladder-reset");
  const statusEl = document.getElementById("ladder-status");

  let ladder = null;
  let view = null;
  let stopWatching = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function countNames() {
    return namesInput.value
      .split(/[\n,]+/)
      .map((name) => name.trim())
      .filter(Boolean).length;
  }

  function parsePrizes() {
    if (!prizesInput.value.trim()) return [];
    return prizesInput.value
      .split("\n")
      .map((label) => label.trim().replace(/\s+/g, " "));
  }

  function isPrize(label) {
    return Boolean(label) && label !== "꽝";
  }

  function defaultPrizes(count) {
    return Array.from({ length: count }, (_, index) => (index === count - 1 ? "당첨" : "꽝"));
  }

  // 참가자 수가 바뀌면 결과 칸도 같은 수로 맞춥니다. 사용자가 적은 이름은 그대로 둡니다.
  function syncPrizes() {
    const count = countNames();
    if (!count) return;
    let labels = parsePrizes();
    if (!labels.length) labels = defaultPrizes(count);
    while (labels.length < count) labels.push("꽝");
    if (labels.length > count) {
      labels = labels.slice(0, count);
      if (!labels.some(isPrize)) labels[labels.length - 1] = "당첨";
    }
    prizesInput.value = labels.join("\n");
  }

  // 같은 줄에서 이웃한 두 발판이 겹치지 않도록 사다리를 만듭니다.
  function makeRungs(columns) {
    let rungs = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      rungs = [];
      let previous = Array(columns - 1).fill(false);
      let total = 0;
      for (let row = 0; row < ROWS; row += 1) {
        const current = Array(columns - 1).fill(false);
        for (let col = 0; col < columns - 1; col += 1) {
          if (previous[col]) continue;
          if (col > 0 && current[col - 1]) continue;
          if (SapDraw.randomInt(100) < 30) {
            current[col] = true;
            total += 1;
          }
        }
        rungs.push(current);
        previous = current;
      }
      if (total > 0) return rungs;
    }
    return rungs;
  }

  function walkColumn(rungs, columns, start) {
    let col = start;
    for (const row of rungs) {
      if (col > 0 && row[col - 1]) col -= 1;
      else if (col < columns - 1 && row[col]) col += 1;
    }
    return col;
  }

  function layout(width) {
    const columns = ladder.names.length;
    const pad = Math.max(16, Math.min(36, width * 0.05));
    const top = 74;
    const bottom = (view?.height || 470) - 62;
    const colWidth = (width - pad * 2) / columns;
    return {
      pad,
      top,
      bottom,
      colWidth,
      rowGap: (bottom - top) / ROWS,
      xFor: (index) => pad + colWidth * (index + 0.5),
    };
  }

  // 참가자 한 명이 위에서 아래까지 지나는 경로를 꺾은선으로 만듭니다.
  function pathFor(index, geo) {
    const columns = ladder.names.length;
    let col = index;
    const points = [[geo.xFor(col), geo.top]];
    ladder.rungs.forEach((row, r) => {
      const y = geo.top + geo.rowGap * (r + 0.5);
      let next = col;
      if (col > 0 && row[col - 1]) next = col - 1;
      else if (col < columns - 1 && row[col]) next = col + 1;
      if (next !== col) {
        points.push([geo.xFor(col), y], [geo.xFor(next), y]);
        col = next;
      }
    });
    points.push([geo.xFor(col), geo.bottom]);
    return points;
  }

  function drawPartialPath(ctx, points, progress) {
    if (progress <= 0 || points.length < 2) return;
    const lengths = [];
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
      const length = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      lengths.push(length);
      total += length;
    }
    let remaining = total * Math.min(1, progress);
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) {
      const length = lengths[i - 1];
      if (remaining >= length) {
        ctx.lineTo(points[i][0], points[i][1]);
        remaining -= length;
      } else {
        const ratio = length ? remaining / length : 0;
        ctx.lineTo(
          points[i - 1][0] + (points[i][0] - points[i - 1][0]) * ratio,
          points[i - 1][1] + (points[i][1] - points[i - 1][1]) * ratio,
        );
        break;
      }
    }
    ctx.stroke();
  }

  // 가운데 구간을 가리는 판을 그립니다. 결과 보기 전에는 발판이 보이지 않습니다.
  function drawCover(ctx, geo, width) {
    const top = geo.top + geo.rowGap * COVER_FROM;
    const height = geo.rowGap * (COVER_TO - COVER_FROM);
    const left = geo.pad - 8;
    const boxWidth = width - left * 2;
    const dark = document.documentElement.dataset.theme === "dark";

    ctx.save();
    ctx.globalAlpha = ladder.cover;
    ctx.fillStyle = dark ? "#26282b" : "#f1f2f3";
    ctx.fillRect(left, top, boxWidth, height);
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = dark ? "#55585d" : "#c3c5c9";
    ctx.lineWidth = 2;
    ctx.strokeRect(left + 1, top + 1, boxWidth - 2, height - 2);
    ctx.setLineDash([]);
    ctx.fillStyle = dark ? "#b4b6ba" : "#6b6f75";
    ctx.font = `800 ${Math.min(38, height * 0.32)}px ${FONT}`;
    ctx.fillText("?", width / 2, top + height / 2 - 8);
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText("가운데 구간 가림", width / 2, top + height / 2 + 26);
    ctx.restore();
  }

  function draw() {
    if (!view) return;
    const { ctx, width, height } = view;
    const colors = SapDraw.themeColors();
    const dark = document.documentElement.dataset.theme === "dark";
    ctx.clearRect(0, 0, width, height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (!ladder) {
      ctx.fillStyle = colors.soft;
      ctx.font = `600 15px ${FONT}`;
      ctx.fillText("참가자를 입력하고 ‘사다리 만들기’를 눌러 주세요.", width / 2, height / 2);
      return;
    }

    const geo = layout(width);
    const columns = ladder.names.length;
    const fontSize = columns > 13 ? 10 : columns > 9 ? 11 : 13;
    const labelWidth = geo.colWidth - 6;
    const winnerSet = new Set(ladder.winners);
    const revealed = ladder.reveal >= 0.999;

    // 세로 기둥과 가로 발판
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (let i = 0; i < columns; i += 1) {
      const x = geo.xFor(i);
      ctx.beginPath();
      ctx.moveTo(x, geo.top);
      ctx.lineTo(x, geo.bottom);
      ctx.stroke();
    }
    ctx.strokeStyle = colors.ink;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 4;
    for (let r = 0; r < ROWS; r += 1) {
      const y = geo.top + geo.rowGap * (r + 0.5);
      for (let c = 0; c < columns - 1; c += 1) {
        if (!ladder.rungs[r][c]) continue;
        ctx.beginPath();
        ctx.moveTo(geo.xFor(c), y);
        ctx.lineTo(geo.xFor(c + 1), y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 결과를 보는 동안 참가자별 경로를 그립니다. 당첨자 경로는 마지막에 굵게 덧그립니다.
    if (ladder.reveal > 0) {
      const winners = [];
      const others = [];
      for (let i = 0; i < columns; i += 1) {
        (winnerSet.has(ladder.names[i]) ? winners : others).push(i);
      }
      const paint = (index, strong) => {
        const progress = Math.max(0, Math.min(1, (ladder.reveal - index * 0.02) / 0.7));
        if (progress <= 0) return;
        ctx.strokeStyle = strong ? "#f59e0b" : colors.soft;
        ctx.globalAlpha = strong ? 0.95 : 0.35;
        ctx.lineWidth = strong ? 3.5 : 1.5;
        drawPartialPath(ctx, pathFor(index, geo), progress);
      };
      others.forEach((index) => paint(index, false));
      winners.forEach((index) => paint(index, true));
      ctx.globalAlpha = 1;
    }

    // 가운데 결과를 가리는 판
    if (ladder.cover > 0.01) drawCover(ctx, geo, width);

    // 위쪽 참가자 이름
    ctx.font = `700 ${fontSize}px ${FONT}`;
    for (let i = 0; i < columns; i += 1) {
      const isWinner = revealed && winnerSet.has(ladder.names[i]);
      ctx.fillStyle = isWinner ? (dark ? "#fbbf24" : "#d97706") : colors.ink;
      ctx.fillText(SapDraw.fitText(ctx, ladder.names[i], labelWidth), geo.xFor(i), geo.top - 26);
    }

    // 아래쪽 결과는 애니메이션이 끝난 뒤 공개합니다.
    ctx.font = `700 ${Math.max(11, fontSize)}px ${FONT}`;
    for (let i = 0; i < columns; i += 1) {
      const x = geo.xFor(i);
      if (!revealed) {
        ctx.fillStyle = colors.soft;
        ctx.fillText("?", x, geo.bottom + 30);
        continue;
      }
      const label = ladder.prizes[i];
      ctx.fillStyle = isPrize(label) ? (dark ? "#fbbf24" : "#b45309") : colors.soft;
      ctx.fillText(SapDraw.fitText(ctx, label || "꽝", labelWidth), x, geo.bottom + 30);
    }
  }

  function resize() {
    // 참가자가 많을수록 캔버스를 넓게 잡고, 좁은 화면에서는 가로로 스크롤합니다.
    const minWidth = Math.max(320, Math.min(760, countNames() * 54));
    view = SapDraw.fitCanvas(canvas, { height: 470, minWidth, maxWidth: 760 });
    draw();
  }

  function build() {
    const parsed = SapDraw.parseNames(namesInput.value, MIN_PLAYERS, MAX_PLAYERS);
    if (parsed.error) {
      setStatus(parsed.error);
      namesInput.focus();
      return false;
    }
    const names = parsed.names;
    const labels = parsePrizes();
    if (labels.length !== names.length) {
      setStatus(`결과 칸을 참가자 수(${names.length}개)에 맞춰 주세요.`);
      prizesInput.focus();
      return false;
    }
    if (!labels.some(isPrize)) {
      setStatus("결과 칸에 ‘당첨’처럼 꽝이 아닌 칸을 하나 이상 넣어 주세요.");
      prizesInput.focus();
      return false;
    }

    const prizes = labels.map((label) => (label || "꽝"));
    const rungs = makeRungs(names.length);
    const mapping = names.map((_, index) => walkColumn(rungs, names.length, index));
    const winners = names.filter((_, index) => isPrize(prizes[mapping[index]]));

    ladder = { names, prizes, rungs, mapping, winners, reveal: 0, cover: 1, revealed: false, raf: 0, startedAt: 0 };
    startBtn.disabled = false;
    startBtn.textContent = "결과 보기";
    buildBtn.disabled = false;
    resize();
    setStatus(`사다리 ${names.length}줄을 만들었습니다. 결과 칸의 위치와 이름을 확인하고 ‘결과 보기’를 누르세요.`);
    return true;
  }

  function finishReveal() {
    ladder.reveal = 1;
    ladder.cover = 0;
    ladder.revealed = true;
    ladder.raf = 0;
    startBtn.disabled = false;
    startBtn.textContent = "다시 보기";
    buildBtn.disabled = false;
    setStatus(`당첨자: ${ladder.winners.join(", ")}`);
    draw();
  }

  function runReveal() {
    if (!ladder) return;
    cancelAnimationFrame(ladder.raf);
    ladder.reveal = 0;
    ladder.cover = 1;
    ladder.revealed = false;
    startBtn.disabled = true;
    buildBtn.disabled = true;
    setStatus("가림판을 걷고 사다리를 타는 중...");
    if (SapDraw.prefersReducedMotion()) {
      finishReveal();
      return;
    }
    ladder.startedAt = performance.now();
    const duration = 2000;
    const step = (now) => {
      const progress = Math.min(1, (now - ladder.startedAt) / duration);
      ladder.reveal = progress;
      ladder.cover = Math.max(0, 1 - progress / 0.35);
      draw();
      if (progress < 1) {
        ladder.raf = requestAnimationFrame(step);
      } else {
        finishReveal();
      }
    };
    ladder.raf = requestAnimationFrame(step);
  }

  function start() {
    if (!ladder) {
      if (!build()) return;
    }
    runReveal();
  }

  function invalidate() {
    cancelAnimationFrame(ladder?.raf);
    ladder = null;
    startBtn.disabled = true;
    startBtn.textContent = "결과 보기";
    buildBtn.disabled = false;
    draw();
    setStatus("입력이 바뀌었습니다. ‘사다리 만들기’를 눌러 주세요.");
  }

  function reset() {
    cancelAnimationFrame(ladder?.raf);
    ladder = null;
    namesInput.value = "";
    prizesInput.value = "";
    draw();
    startBtn.disabled = true;
    startBtn.textContent = "결과 보기";
    buildBtn.disabled = false;
    setStatus("참가자를 입력하고 사다리 만들기를 누르세요.");
    namesInput.focus();
  }

  namesInput.addEventListener("input", () => {
    syncPrizes();
    if (ladder) invalidate();
  });
  prizesInput.addEventListener("input", () => {
    if (ladder) invalidate();
  });
  buildBtn.addEventListener("click", build);
  startBtn.addEventListener("click", start);
  resetBtn.addEventListener("click", reset);

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    syncPrizes();
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    build();
  }

  function stop() {
    if (!ladder) return;
    if (ladder.raf) {
      cancelAnimationFrame(ladder.raf);
      ladder.raf = 0;
    }
    if (ladder.reveal > 0 && !ladder.revealed) finishReveal();
  }

  registerGame("panel-ladder", { init, stop });
})();
