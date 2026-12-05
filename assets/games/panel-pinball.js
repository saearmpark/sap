(function () {
  "use strict";

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 6;
  const FONT = '"Pretendard", "Apple SD Gothic Neo", -apple-system, "Segoe UI", sans-serif';
  const DEFAULT_NAMES = "참가자 1\n참가자 2\n참가자 3\n참가자 4\n참가자 5";

  const canvas = document.getElementById("pinball-canvas");
  const namesInput = document.getElementById("pinball-names");
  const startBtn = document.getElementById("pinball-start");
  const resetBtn = document.getElementById("pinball-reset");
  const statusEl = document.getElementById("pinball-status");

  let board = null;
  let names = [];
  let slotNames = [];
  let appliedText = "";
  let pegs = [];
  let ball = null;
  let result = -1;
  let running = false;
  let raf = 0;
  let lastTime = 0;
  let stopWatching = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function resetRound() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    running = false;
    ball = null;
    result = -1;
    startBtn.disabled = false;
    startBtn.textContent = "공 떨어뜨리기";
  }

  // 화면 크기에 맞춰 판·핀·공 크기를 다시 계산합니다.
  function resize() {
    const parentWidth = canvas.parentElement?.clientWidth || 0;
    const width = Math.max(300, Math.min(680, parentWidth || 640));
    const height = Math.round(width * 0.7);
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
      slotTop: Math.round(height * 0.74),
      ballRadius: compact ? 6 : 8,
      pegRadius: compact ? 4.2 : 5.5,
      labelSize: compact ? 11 : 13,
      labelStrip: compact ? 18 : 22,
    };
    board.floor = height - board.labelStrip - board.ballRadius;
    buildPegs();
    if (running) {
      resetRound();
      setStatus("화면 크기가 바뀌어 공을 처음부터 다시 떨어뜨립니다.");
    }
    draw();
  }

  function buildPegs() {
    pegs = [];
    const rows = board.height < 300 ? 4 : 6;
    const startY = board.height * 0.2;
    const endY = board.slotTop - board.height * 0.06;
    const rowGap = (endY - startY) / Math.max(1, rows - 1);
    const spacing = Math.max(42, Math.min(64, board.width / 9.5));
    for (let row = 0; row < rows; row += 1) {
      const offset = row % 2 ? spacing / 2 : 0;
      const y = startY + row * rowGap;
      for (let x = spacing * 0.55 + offset; x <= board.width - board.ballRadius; x += spacing) {
        pegs.push({ x, y });
      }
    }
  }

  function slotWidth() {
    return board.width / Math.max(1, slotNames.length);
  }

  function draw() {
    if (!board) return;
    const { ctx, width, height } = board;
    const colors = SapDraw.themeColors();
    const dark = document.documentElement.dataset.theme === "dark";
    const slotW = slotWidth();
    const winnerColor = dark ? "#fbbf24" : "#b45309";
    ctx.clearRect(0, 0, width, height);

    // 참가자 칸
    for (let i = 0; i < slotNames.length; i += 1) {
      const x = i * slotW;
      ctx.fillStyle = result === i ? "rgba(245, 158, 11, 0.32)" : (i % 2 ? colors.accentSoft : colors.surface);
      ctx.fillRect(x, board.slotTop, slotW, height - board.slotTop);
    }
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 2;
    for (let i = 1; i < slotNames.length; i += 1) {
      const x = i * slotW;
      ctx.beginPath();
      ctx.moveTo(x, board.slotTop);
      ctx.lineTo(x, board.floor);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, board.floor);
    ctx.lineTo(width, board.floor);
    ctx.stroke();

    // 핀
    for (const peg of pegs) {
      ctx.beginPath();
      ctx.arc(peg.x, peg.y, board.pegRadius, 0, Math.PI * 2);
      ctx.fillStyle = colors.surface;
      ctx.fill();
      ctx.strokeStyle = colors.border;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 참가자 이름
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${board.labelSize}px ${FONT}`;
    for (let i = 0; i < slotNames.length; i += 1) {
      const isWinner = result === i;
      ctx.fillStyle = isWinner ? winnerColor : colors.ink;
      ctx.fillText(
        SapDraw.fitText(ctx, slotNames[i], slotW - 8),
        i * slotW + slotW / 2,
        height - board.labelStrip / 2,
      );
    }

    // 공
    if (ball) {
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, board.ballRadius + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, board.ballRadius, 0, Math.PI * 2);
      ctx.fillStyle = "#f59e0b";
      ctx.fill();
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ball.x - board.ballRadius * 0.3, ball.y - board.ballRadius * 0.35, board.ballRadius * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.fill();
    } else if (!running) {
      ctx.fillStyle = colors.soft;
      ctx.font = `600 ${board.labelSize - 1}px ${FONT}`;
      ctx.fillText("공을 떨어뜨릴 곳을 누르거나 버튼을 누르세요", width / 2, 22);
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
    slotNames = SapDraw.shuffle(names);
    appliedText = namesInput.value;
    resetRound();
    setStatus(`참가자 ${names.length}명이 준비되었습니다. 공을 떨어뜨려 주세요.`);
    draw();
    return true;
  }

  function finish() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    const index = Math.max(0, Math.min(slotNames.length - 1, Math.floor(ball.x / slotWidth())));
    result = index;
    startBtn.disabled = false;
    startBtn.textContent = "한 번 더";
    setStatus(`당첨: ${slotNames[index]}`);
    draw();
  }

  function step(dt) {
    const b = ball;
    const radius = board.ballRadius;
    // 오래 튕기지 않도록 2.2초가 지나면 아래로 가속합니다.
    b.age += dt;
    const rush = b.age > 2.2 ? 3 : 1;
    b.vy += board.height * 3.6 * rush * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.x < radius) {
      b.x = radius;
      b.vx = Math.abs(b.vx) * 0.7;
    } else if (b.x > board.width - radius) {
      b.x = board.width - radius;
      b.vx = -Math.abs(b.vx) * 0.7;
    }

    // 핀에 부딪히면 반사하고, 매번 살짝 다른 방향으로 튕기게 합니다.
    for (const peg of pegs) {
      const dx = b.x - peg.x;
      const dy = b.y - peg.y;
      const min = radius + board.pegRadius;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= min * min || distanceSq === 0) continue;
      const distance = Math.sqrt(distanceSq);
      const nx = dx / distance;
      const ny = dy / distance;
      b.x = peg.x + nx * min;
      b.y = peg.y + ny * min;
      const dot = b.vx * nx + b.vy * ny;
      if (dot < 0) {
        b.vx -= 1.6 * dot * nx;
        b.vy -= 1.6 * dot * ny;
        b.vx += SapDraw.randomInt(81) - 40;
        b.vy += SapDraw.randomInt(41) - 20;
      }
    }

    // 칸막이 벽
    if (b.y + radius > board.slotTop) {
      const slotW = slotWidth();
      for (let i = 1; i < slotNames.length; i += 1) {
        const x = i * slotW;
        if (Math.abs(b.x - x) < radius + 1.5) {
          const side = b.x < x ? -1 : 1;
          b.x = x + side * (radius + 1.5);
          b.vx = side * Math.abs(b.vx) * 0.5;
        }
      }
    }

    const speed = Math.hypot(b.vx, b.vy);
    const maxSpeed = board.height * (b.age > 2.2 ? 4 : 2.9);
    if (speed > maxSpeed) {
      b.vx = (b.vx / speed) * maxSpeed;
      b.vy = (b.vy / speed) * maxSpeed;
    }

    if (b.y >= board.floor) {
      b.y = board.floor;
      finish();
    }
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

  function start(x) {
    if (running) return;
    if (namesInput.value !== appliedText && !applyNames()) return;
    if (!slotNames.length) return;
    result = -1;
    const radius = board.ballRadius;
    const spawnX = Number.isFinite(x)
      ? x
      : board.width / 2 + (SapDraw.randomInt(201) - 100) * (board.width / 640);
    ball = {
      x: Math.max(radius + 2, Math.min(board.width - radius - 2, spawnX)),
      y: board.height * 0.1,
      vx: SapDraw.randomInt(121) - 60,
      vy: board.height * 0.12,
      age: 0,
    };
    running = true;
    startBtn.disabled = true;
    startBtn.textContent = "떨어지는 중...";
    setStatus("공이 내려가는 중...");
    lastTime = performance.now();
    draw();
    raf = requestAnimationFrame(loop);
  }

  canvas.addEventListener("click", (event) => {
    if (running || !board) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * board.width;
    start(x);
  });

  startBtn.addEventListener("click", () => start());
  resetBtn.addEventListener("click", applyNames);
  namesInput.addEventListener("input", () => {
    if (running) return;
    if (namesInput.value !== appliedText) {
      setStatus("참가자를 바꾸었습니다. ‘참가자 적용’을 누르거나 공을 떨어뜨리세요.");
    }
  });

  function init() {
    if (!namesInput.value.trim()) namesInput.value = DEFAULT_NAMES;
    if (!stopWatching) stopWatching = SapDraw.watchCanvas(canvas, resize);
    resize();
    applyNames();
  }

  function stop() {
    resetRound();
    draw();
    if (appliedText) setStatus("공을 떨어뜨리면 당첨자가 정해집니다.");
  }

  registerGame("panel-pinball", { init, stop });
})();
