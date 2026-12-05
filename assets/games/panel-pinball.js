(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 6;
  const FONT = '"Pretendard", "Apple SD Gothic Neo", -apple-system, "Segoe UI", sans-serif';
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5";
  const BALL_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#06b6d4"];
  const MAX_BOARD_WIDTH = 500;
  const MIN_BOARD_WIDTH = 280;
  const BOARD_RATIO = 0.92;
  // 낙하 속도는 판 높이에 비례해 조절합니다. 숫자가 작을수록 천천히 내려옵니다.
  const GRAVITY = 1.3;
  const MAX_SPEED = 1.4;
  const RUSH_AFTER = 4.6;
  const RUSH_FACTOR = 1.7;

  const canvas = document.getElementById("pinball-canvas");
  const namesInput = document.getElementById("pinball-names");
  const startBtn = document.getElementById("pinball-start");
  const resetBtn = document.getElementById("pinball-reset");
  const statusEl = document.getElementById("pinball-status");
  const resultsEl = document.getElementById("pinball-results");

  let board = null;
  let names = [];
  let balls = [];
  let ballPegs = [];
  let funnel = [];
  let appliedText = "";
  let finishCount = 0;
  let running = false;
  let raf = 0;
  let lastTime = 0;
  let stopWatching = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  // 화면 크기에 맞춰 판·핀·깔때기 크기를 다시 계산합니다.
  function resize() {
    const parent = canvas.parentElement;
    const parentStyle = parent ? getComputedStyle(parent) : null;
    const parentPadding = parentStyle
      ? (parseFloat(parentStyle.paddingLeft) || 0) + (parseFloat(parentStyle.paddingRight) || 0)
      : 0;
    const parentWidth = parent ? parent.clientWidth - parentPadding : 0;
    const width = Math.max(MIN_BOARD_WIDTH, Math.min(MAX_BOARD_WIDTH, parentWidth || MAX_BOARD_WIDTH));
    const height = Math.round(width * BOARD_RATIO);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const compact = width < 420;
    board = {
      width,
      height,
      ctx,
      floor: height - 14,
      ballRadius: compact ? 7 : 8.5,
      pegRadius: compact ? 4.5 : 5.4,
    };

    const mouthY = height * 0.14;
    const throatY = height * 0.31;
    const lipY = mouthY - height * 0.06;
    const leftX = width * 0.015;
    const rightX = width * 0.985;
    const throatLeft = width * 0.38;
    const throatRight = width * 0.62;
    funnel = [
      { x1: leftX, y1: lipY, x2: leftX, y2: mouthY },
      { x1: leftX, y1: mouthY, x2: throatLeft, y2: throatY },
      { x1: rightX, y1: lipY, x2: rightX, y2: mouthY },
      { x1: rightX, y1: mouthY, x2: throatRight, y2: throatY },
    ];

    buildPegs(throatY);
    if (running) {
      stopRound();
      resultsEl.replaceChildren();
      setStatus("화면 크기가 바뀌어 순위 뽑기를 처음부터 다시 시작합니다.");
    }
    draw();
  }

  function buildPegs(throatY) {
    ballPegs = [];
    const rows = board.height < 300 ? 4 : board.height > 430 ? 6 : 5;
    const startY = throatY + board.height * 0.04;
    const endY = board.floor - board.height * 0.14;
    const rowGap = (endY - startY) / Math.max(1, rows - 1);
    const spacing = Math.max(40, Math.min(60, board.width / 9.5));
    for (let row = 0; row < rows; row += 1) {
      const offset = row % 2 ? spacing / 2 : 0;
      const y = startY + row * rowGap;
      for (let x = spacing * 0.55 + offset; x <= board.width - board.ballRadius; x += spacing) {
        ballPegs.push({ x, y });
      }
    }
  }

  function draw() {
    if (!board) return;
    const { ctx, width, height, floor } = board;
    const colors = SapDraw.themeColors();
    const dark = document.documentElement.dataset.theme === "dark";
    ctx.clearRect(0, 0, width, height);

    // 결승선 체커
    const cell = 8;
    for (let y = floor; y < height; y += cell) {
      for (let x = 0; x < width; x += cell) {
        const on = (Math.floor((x - 0) / cell) + Math.floor((y - floor) / cell)) % 2 === 0;
        ctx.fillStyle = on ? (dark ? "#3f4146" : "#d8dade") : (dark ? "#26282b" : "#f4f5f6");
        ctx.fillRect(x, y, cell, cell);
      }
    }

    // 깔때기
    ctx.strokeStyle = colors.ink;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const seg of funnel) {
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 핀
    for (const peg of ballPegs) {
      ctx.beginPath();
      ctx.arc(peg.x, peg.y, board.pegRadius, 0, Math.PI * 2);
      ctx.fillStyle = colors.surface;
      ctx.fill();
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 공
    for (const ball of balls) {
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, board.ballRadius + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, board.ballRadius, 0, Math.PI * 2);
      ctx.fillStyle = ball.color;
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // 공의 윤기
      ctx.beginPath();
      ctx.arc(ball.x - board.ballRadius * 0.35, ball.y - board.ballRadius * 0.38,
        board.ballRadius * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
      ctx.fill();
    }

    drawNameTags(ctx, colors, dark);
  }

  // 공 바로 위에 참가자 이름표를 붙여 누가 어떤 공인지 보여 줍니다.
  function drawNameTags(ctx, colors, dark) {
    const active = balls.filter((ball) => !ball.finished);
    if (!active.length) return;
    const fontSize = board.width < 380 ? 9 : 9.5;
    const maxTextWidth = Math.min(86, board.width * 0.24);
    const height = 16;
    const radius = height / 2;
    const placed = [];
    ctx.font = `700 ${fontSize}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const overlaps = (box) => placed.some((other) => (
      Math.abs(other.x - box.x) < (other.w + box.w) / 2 + 2
      && Math.abs(other.y - box.y) < (other.h + box.h) / 2 + 2
    ));

    // 겹치면 위로 쌓고, 화면 위로 넘치면 공 아래쪽에 붙입니다.
    const place = (ball, x, w, direction) => {
      let y = direction < 0
        ? ball.y - board.ballRadius - 4 - height / 2
        : ball.y + board.ballRadius + 4 + height / 2;
      let box = { x, y, w, h: height };
      for (let tries = 0; tries < 6 && overlaps(box); tries += 1) {
        y += direction * (height + 3);
        box = { x, y, w, h: height };
      }
      return box;
    };

    for (const ball of active) {
      const text = SapDraw.fitText(ctx, ball.name, maxTextWidth);
      const w = ctx.measureText(text).width + 14;
      const x = Math.max(w / 2 + 2, Math.min(board.width - w / 2 - 2, ball.x));
      let box = place(ball, x, w, -1);
      if (box.y - height / 2 < 2) {
        const below = place(ball, x, w, 1);
        if (below.y + height / 2 < board.height - 2) box = below;
      }
      if (box.y - height / 2 < 2 || box.y + height / 2 > board.height - 2) continue;
      placed.push(box);

      // 이름표와 공을 잇는 짧은 선
      const belowBall = box.y > ball.y;
      ctx.strokeStyle = ball.color;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(box.x, box.y + (belowBall ? -height / 2 : height / 2));
      ctx.lineTo(ball.x, ball.y + (belowBall ? board.ballRadius : -board.ballRadius));
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(box.x - w / 2, box.y - height / 2, w, height, radius);
      } else {
        ctx.rect(box.x - w / 2, box.y - height / 2, w, height);
      }
      ctx.fillStyle = dark ? "rgba(24, 26, 29, 0.95)" : "rgba(255, 255, 255, 0.96)";
      ctx.fill();
      ctx.strokeStyle = ball.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = colors.ink;
      ctx.fillText(text, box.x, box.y + 0.5);
    }
  }

  function applyNames() {
    const parsed = SapDraw.parseNames(namesInput.value, MIN_PLAYERS, MAX_PLAYERS);
    if (parsed.error) {
      setStatus(parsed.error);
      namesInput.focus();
      return false;
    }
    names = parsed.names;
    appliedText = namesInput.value;
    stopRound();
    resultsEl.replaceChildren();
    setStatus(`참가자 ${names.length}명이 준비되었습니다. 순위 뽑기를 누르세요.`);
    draw();
    return true;
  }

  function spawnBalls() {
    const { width, height, ballRadius } = board;
    const startOrder = SapDraw.shuffle(names.map((_, index) => index));
    balls = names.map((name, index) => {
      const slot = startOrder[index];
      const ratio = names.length === 1 ? 0.5 : (slot + 0.5) / names.length;
      return {
        index,
        name,
        color: BALL_COLORS[index % BALL_COLORS.length],
        x: width * (0.16 + 0.68 * ratio) + (SapDraw.randomInt(17) - 8),
        y: height * 0.06,
        vx: SapDraw.randomInt(61) - 30,
        vy: height * 0.04,
        age: 0,
        finished: false,
        rank: 0,
      };
    });
    finishCount = 0;
  }

  function addResult(ball) {
    const item = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "pinball-dot";
    dot.style.background = ball.color;
    item.append(dot, ball.name);
    resultsEl.append(item);
    if (ball.rank < balls.length) setStatus(`${ball.rank}등: ${ball.name}!`);
  }

  function finishRound() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    startBtn.disabled = false;
    startBtn.textContent = "다시 뽑기";
    const order = [...balls].sort((a, b) => a.rank - b.rank).map((ball) => ball.name).join(" → ");
    setStatus(`도착 순서: ${order}`);
    draw();
  }

  // 결승선에 멈춘 공이 겹치지 않도록 가까운 빈자리로 옮깁니다.
  function placeAtFloor(ball) {
    const { width, floor, ballRadius } = board;
    const gap = ballRadius * 2 + 3;
    const others = balls.filter((other) => other !== ball && other.finished);
    const fits = (x) => x >= ballRadius + 2 && x <= width - ballRadius - 2
      && others.every((other) => Math.abs(other.x - x) >= gap);
    let x = ball.x;
    if (!fits(x)) {
      let found = false;
      for (let step = 1; step <= 60 && !found; step += 1) {
        for (const candidate of [x - step * 4, x + step * 4]) {
          if (fits(candidate)) {
            x = candidate;
            found = true;
            break;
          }
        }
      }
    }
    ball.x = Math.max(ballRadius + 2, Math.min(width - ballRadius - 2, x));
    ball.y = floor - ballRadius;
    ball.vx = 0;
    ball.vy = 0;
  }

  function collideSegment(ball, seg) {
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    const lengthSq = dx * dx + dy * dy;
    if (!lengthSq) return;
    const t = Math.max(0, Math.min(1, ((ball.x - seg.x1) * dx + (ball.y - seg.y1) * dy) / lengthSq));
    const cx = seg.x1 + dx * t;
    const cy = seg.y1 + dy * t;
    const ox = ball.x - cx;
    const oy = ball.y - cy;
    const distance = Math.hypot(ox, oy);
    const min = board.ballRadius + 2.5;
    if (distance >= min) return;
    const nx = distance ? ox / distance : 0;
    const ny = distance ? oy / distance : 1;
    ball.x = cx + nx * min;
    ball.y = cy + ny * min;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) {
      ball.vx -= 1.7 * dot * nx;
      ball.vy -= 1.7 * dot * ny;
      ball.vx += SapDraw.randomInt(41) - 20;
    }
  }

  function step(dt) {
    const { width, height, floor, ballRadius, pegRadius } = board;
    for (const ball of balls) {
      if (ball.finished) continue;
      ball.age += dt;
      // 오래 튕기면 아래로 더 세게 당겨 순위가 늦어지지 않게 합니다.
      const rush = ball.age > RUSH_AFTER ? RUSH_FACTOR : 1;
      ball.vy += height * GRAVITY * rush * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;

      if (ball.x < ballRadius) {
        ball.x = ballRadius;
        ball.vx = Math.abs(ball.vx) * 0.7;
      } else if (ball.x > width - ballRadius) {
        ball.x = width - ballRadius;
        ball.vx = -Math.abs(ball.vx) * 0.7;
      }
      if (ball.y < ballRadius) {
        ball.y = ballRadius;
        ball.vy = Math.abs(ball.vy) * 0.5;
      }

      for (const seg of funnel) collideSegment(ball, seg);

      // 핀 충돌
      for (const peg of ballPegs) {
        const dx = ball.x - peg.x;
        const dy = ball.y - peg.y;
        const min = ballRadius + pegRadius;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq >= min * min || distanceSq === 0) continue;
        const distance = Math.sqrt(distanceSq);
        const nx = dx / distance;
        const ny = dy / distance;
        ball.x = peg.x + nx * min;
        ball.y = peg.y + ny * min;
        const dot = ball.vx * nx + ball.vy * ny;
        if (dot < 0) {
          ball.vx -= 1.6 * dot * nx;
          ball.vy -= 1.6 * dot * ny;
          ball.vx += SapDraw.randomInt(81) - 40;
          ball.vy += SapDraw.randomInt(41) - 20;
        }
      }

      const speed = Math.hypot(ball.vx, ball.vy);
      const maxSpeed = height * (MAX_SPEED * rush);
      if (speed > maxSpeed) {
        ball.vx = (ball.vx / speed) * maxSpeed;
        ball.vy = (ball.vy / speed) * maxSpeed;
      }
    }

    // 공끼리 부딪히며 서로 순서를 바꿉니다.
    for (let i = 0; i < balls.length; i += 1) {
      const a = balls[i];
      if (a.finished) continue;
      for (let j = i + 1; j < balls.length; j += 1) {
        const b = balls[j];
        if (b.finished) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = ballRadius * 2;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq >= min * min || distanceSq === 0) continue;
        const distance = Math.sqrt(distanceSq);
        const nx = dx / distance;
        const ny = dy / distance;
        const overlap = (min - distance) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (relative < 0) {
          const impulse = -(1 + 0.75) * relative / 2;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
        }
      }
    }

    // 바닥에 먼저 닿은 공부터 순위를 기록합니다.
    const landed = balls
      .filter((ball) => !ball.finished && ball.y + ballRadius >= floor)
      .sort((a, b) => b.y - a.y);
    for (const ball of landed) {
      ball.finished = true;
      ball.rank = ++finishCount;
      addResult(ball);
      placeAtFloor(ball);
    }
    if (finishCount >= balls.length) finishRound();
  }

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    for (let i = 0; i < 3 && running; i += 1) step(dt / 3);
    draw();
    if (running) raf = requestAnimationFrame(loop);
    else raf = 0;
  }

  function start() {
    if (running) return;
    if (namesInput.value !== appliedText && !applyNames()) return;
    if (!names.length) return;
    if (raf) cancelAnimationFrame(raf);
    resultsEl.replaceChildren();
    spawnBalls();
    running = true;
    startBtn.disabled = true;
    startBtn.textContent = "떨어지는 중...";
    setStatus("공이 떨어지는 중...");
    if (SapDraw.prefersReducedMotion()) {
      for (let i = 0; i < 1500 && running; i += 1) step(1 / 60);
      if (running) finishRound();
      return;
    }
    lastTime = performance.now();
    draw();
    raf = requestAnimationFrame(loop);
  }

  function stopRound() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = false;
    balls = [];
    finishCount = 0;
    startBtn.disabled = false;
    startBtn.textContent = "순위 뽑기";
  }

  startBtn.addEventListener("click", start);
  resetBtn.addEventListener("click", applyNames);
  namesInput.addEventListener("input", () => {
    if (running) return;
    if (namesInput.value !== appliedText) {
      setStatus("참가자를 바꾸었습니다. ‘참가자 적용’을 누르거나 순위 뽑기를 누르세요.");
    }
  });

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    applyNames();
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (!running) return;
    // 화면을 떠날 때는 남은 공을 현재 높이 순으로 마무리합니다.
    const rest = balls.filter((ball) => !ball.finished).sort((a, b) => b.y - a.y);
    for (const ball of rest) {
      ball.finished = true;
      ball.rank = ++finishCount;
      addResult(ball);
      placeAtFloor(ball);
    }
    finishRound();
  }

  registerGame("panel-pinball", { init, stop });
})();
