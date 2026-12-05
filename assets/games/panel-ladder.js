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
  const orderInput = document.getElementById("ladder-order");
  const buildBtn = document.getElementById("ladder-build");
  const startBtn = document.getElementById("ladder-start");
  const resetBtn = document.getElementById("ladder-reset");
  const statusEl = document.getElementById("ladder-status");
  const summaryEl = document.getElementById("ladder-summary");

  let ladder = null;
  let view = null;
  let stopWatching = null;
  let trace = null;
  let traceRaf = 0;
  let orderBackup = "";

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function traceColor(dark) {
    return dark ? "#60a5fa" : "#2563eb";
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

  function rankPrizes(count) {
    return Array.from({ length: count }, (_, index) => `${index + 1}등`);
  }

  // 참가자 수가 바뀌면 결과 칸도 같은 수로 맞춥니다. 사용자가 적은 이름은 그대로 둡니다.
  function syncPrizes() {
    const count = countNames();
    if (!count) return;
    if (orderInput.checked) {
      prizesInput.value = rankPrizes(count).join("\n");
      return;
    }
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

  // 경로 위 현재 위치를 progress(0~1) 비율로 구합니다.
  function pointAt(points, progress) {
    const lengths = [];
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
      const length = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      lengths.push(length);
      total += length;
    }
    let remaining = total * Math.min(1, Math.max(0, progress));
    for (let i = 1; i < points.length; i += 1) {
      const length = lengths[i - 1];
      if (remaining <= length) {
        const ratio = length ? remaining / length : 0;
        return [
          points[i - 1][0] + (points[i][0] - points[i - 1][0]) * ratio,
          points[i - 1][1] + (points[i][1] - points[i - 1][1]) * ratio,
        ];
      }
      remaining -= length;
    }
    const last = points[points.length - 1];
    return [last[0], last[1]];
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

  // 캔버스에 그리지 않고, 좌표만으로 참가자를 찾습니다.
  function columnAt(event) {
    if (!ladder || !view) return -1;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return -1;
    const x = (event.clientX - rect.left) * (view.width / rect.width);
    const y = (event.clientY - rect.top) * (view.height / rect.height);
    const geo = layout(view.width);
    if (y > geo.top - 6 || y < 0) return -1;
    if (x < geo.pad || x > view.width - geo.pad) return -1;
    const index = Math.floor((x - geo.pad) / geo.colWidth);
    return index >= 0 && index < ladder.names.length ? index : -1;
  }

  function drawTrace(ctx, geo, dark) {
    if (!trace || !ladder) return;
    const points = pathFor(trace.index, geo);
    const color = traceColor(dark);
    const done = trace.progress >= 0.999;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 12;
    drawPartialPath(ctx, points, trace.progress);
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 4.5;
    drawPartialPath(ctx, points, trace.progress);

    if (!done) {
      const [x, y] = pointAt(points, trace.progress);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = dark ? "#111315" : "#ffffff";
      ctx.stroke();
    }
    ctx.restore();
  }

  // 결과 칸을 강조하는 알약 모양 배경과 글자를 그립니다.
  function drawResultChip(ctx, text, x, y, fill, color) {
    const width = ctx.measureText(text).width + 20;
    const height = 24;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x - width / 2, y - height / 2, width, height, height / 2);
    } else {
      ctx.rect(x - width / 2, y - height / 2, width, height);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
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
    const tracedColumn = trace && trace.progress >= 0.999 ? ladder.mapping[trace.index] : -1;
    const accent = traceColor(dark);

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

    // 참가자가 누른 경로는 가림판 위에 그려 어디로 가는지 보여 줍니다.
    drawTrace(ctx, geo, dark);

    // 위쪽 참가자 이름
    ctx.font = `700 ${fontSize}px ${FONT}`;
    for (let i = 0; i < columns; i += 1) {
      const isWinner = revealed && winnerSet.has(ladder.names[i]);
      if (trace?.index === i) ctx.fillStyle = accent;
      else if (isWinner) ctx.fillStyle = dark ? "#fbbf24" : "#d97706";
      else ctx.fillStyle = colors.ink;
      ctx.fillText(SapDraw.fitText(ctx, ladder.names[i], labelWidth), geo.xFor(i), geo.top - 26);
    }

    // 아래쪽 결과는 애니메이션이 끝난 뒤 공개합니다.
    ctx.font = `700 ${Math.max(11, fontSize)}px ${FONT}`;
    for (let i = 0; i < columns; i += 1) {
      const x = geo.xFor(i);
      const label = ladder.prizes[i];
      if (!revealed) {
        if (i === tracedColumn) {
          const text = SapDraw.fitText(ctx, label || "꽝", labelWidth + 12);
          drawResultChip(ctx, text, x, geo.bottom + 30,
            dark ? "rgba(96,165,250,.18)" : "rgba(37,99,235,.12)",
            isPrize(label) ? accent : colors.soft);
        } else {
          ctx.fillStyle = colors.soft;
          ctx.fillText("?", x, geo.bottom + 30);
        }
        continue;
      }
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

  function renderSummary() {
    summaryEl.replaceChildren();
    if (!ladder) return;
    const fragment = document.createDocumentFragment();
    ladder.names.forEach((name, index) => {
      const prize = ladder.prizes[ladder.mapping[index]] || "꽝";
      const item = document.createElement("li");
      const who = document.createElement("strong");
      who.textContent = name;
      const result = document.createElement("span");
      result.className = isPrize(prize) ? "is-prize" : "is-blank";
      result.textContent = prize;
      item.append(who, document.createTextNode(" → "), result);
      fragment.append(item);
    });
    summaryEl.append(fragment);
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

    stopTrace();
    const prizes = labels.map((label) => (label || "꽝"));
    const rungs = makeRungs(names.length);
    const mapping = names.map((_, index) => walkColumn(rungs, names.length, index));
    const winners = names.filter((_, index) => isPrize(prizes[mapping[index]]));

    ladder = {
      names,
      prizes,
      rungs,
      mapping,
      winners,
      order: orderInput.checked,
      reveal: 0,
      cover: 1,
      revealed: false,
      raf: 0,
      startedAt: 0,
    };
    summaryEl.replaceChildren();
    startBtn.disabled = false;
    startBtn.textContent = "결과 보기";
    buildBtn.disabled = false;
    resize();
    setStatus(`사다리 ${names.length}줄을 만들었습니다. 위쪽 이름을 누르면 그 참가자의 경로를 따라가 볼 수 있습니다.`);
    return true;
  }

  function finishReveal() {
    stopTrace();
    ladder.reveal = 1;
    ladder.cover = 0;
    ladder.revealed = true;
    ladder.raf = 0;
    startBtn.disabled = false;
    startBtn.textContent = "다시 보기";
    buildBtn.disabled = false;
    renderSummary();
    const ordered = ladder.order || ladder.prizes.every(isPrize);
    if (ordered) {
      setStatus("순서를 정했습니다. 참가자별 결과는 아래 목록에서 확인하세요.");
    } else {
      setStatus(`당첨자: ${ladder.winners.join(", ")}`);
    }
    draw();
  }

  function runReveal() {
    if (!ladder) return;
    stopTrace();
    summaryEl.replaceChildren();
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

  function stopTrace() {
    if (traceRaf) cancelAnimationFrame(traceRaf);
    traceRaf = 0;
    trace = null;
  }

  function afterTrace() {
    if (!trace || !ladder) return;
    const name = ladder.names[trace.index];
    const prize = ladder.prizes[ladder.mapping[trace.index]] || "꽝";
    setStatus(isPrize(prize) ? `${name} → ${prize}` : `${name} → 꽝 (당첨 아님)`);
    draw();
  }

  // 이름을 누르면 그 참가자만 경로를 따라가 결과를 보여 줍니다.
  function startTrace(index) {
    if (!ladder || ladder.raf) return;
    const name = ladder.names[index];
    if (!name) return;
    if (traceRaf) cancelAnimationFrame(traceRaf);
    traceRaf = 0;
    trace = { index, progress: 0 };
    setStatus(`${name}의 이동 경로를 따라가는 중...`);

    if (SapDraw.prefersReducedMotion()) {
      trace.progress = 1;
      afterTrace();
      return;
    }

    const startedAt = performance.now();
    const duration = 1000;
    const step = (now) => {
      if (!trace) return;
      trace.progress = Math.min(1, (now - startedAt) / duration);
      draw();
      if (trace.progress < 1) {
        traceRaf = requestAnimationFrame(step);
      } else {
        traceRaf = 0;
        afterTrace();
      }
    };
    traceRaf = requestAnimationFrame(step);
  }

  function handleClick(event) {
    const index = columnAt(event);
    if (index >= 0) startTrace(index);
  }

  function handleMove(event) {
    canvas.style.cursor = columnAt(event) >= 0 ? "pointer" : "default";
  }

  function invalidate() {
    cancelAnimationFrame(ladder?.raf);
    stopTrace();
    ladder = null;
    summaryEl.replaceChildren();
    startBtn.disabled = true;
    startBtn.textContent = "결과 보기";
    buildBtn.disabled = false;
    draw();
    setStatus("입력이 바뀌었습니다. ‘사다리 만들기’를 눌러 주세요.");
  }

  function reset() {
    cancelAnimationFrame(ladder?.raf);
    stopTrace();
    ladder = null;
    namesInput.value = "";
    prizesInput.value = "";
    orderInput.checked = false;
    orderBackup = "";
    summaryEl.replaceChildren();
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
  orderInput.addEventListener("change", () => {
    if (orderInput.checked) {
      orderBackup = prizesInput.value;
      syncPrizes();
    } else {
      const count = countNames();
      prizesInput.value = orderBackup.trim() || (count ? defaultPrizes(count).join("\n") : "");
      orderBackup = "";
    }
    if (ladder) invalidate();
  });
  buildBtn.addEventListener("click", build);
  startBtn.addEventListener("click", start);
  resetBtn.addEventListener("click", reset);
  canvas.addEventListener("click", handleClick);
  canvas.addEventListener("pointermove", handleMove);
  canvas.addEventListener("pointerleave", () => { canvas.style.cursor = "default"; });

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    syncPrizes();
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    build();
  }

  function stop() {
    if (traceRaf) cancelAnimationFrame(traceRaf);
    traceRaf = 0;
    trace = null;
    if (!ladder) {
      draw();
      return;
    }
    if (ladder.raf) {
      cancelAnimationFrame(ladder.raf);
      ladder.raf = 0;
    }
    if (ladder.reveal > 0 && !ladder.revealed) finishReveal();
    else draw();
  }

  registerGame("panel-ladder", { init, stop });
})();
