/*
 * 추첨 게임(사다리타기·핀볼·제비뽑기)이 함께 쓰는 작은 도우미 모음입니다.
 * 참가자 이름 파싱, 공정한 난수 셔플, 캔버스 크기·테마 처리를 맡습니다.
 */
(function (global) {
  "use strict";

  const COLORS = {
    ink: ["--ink", "#1b1f1d"],
    soft: ["--ink-soft", "#5f6368"],
    accent: ["--accent", "#34363a"],
    accentSoft: ["--accent-soft", "#e2e3e5"],
    border: ["--border", "#d9dadd"],
    surface: ["--surface", "#ffffff"],
    bg: ["--bg", "#f4f4f4"],
  };

  // "이름1, 이름2" 또는 줄바꿈으로 입력한 참가자를 정리합니다.
  function parseNames(text, min, max) {
    const names = String(text ?? "")
      .split(/[\n,]+/)
      .map((name) => name.trim().replace(/\s+/g, " "))
      .filter(Boolean);
    if (names.length < min) return { error: `참가자를 ${min}명 이상 입력해 주세요.` };
    if (names.length > max) return { error: `참가자는 ${max}명까지 입력할 수 있습니다.` };
    const seen = new Set();
    for (const name of names) {
      if (name.length > 24) return { error: "이름은 한 명당 24자까지 입력할 수 있습니다." };
      if (seen.has(name)) return { error: `같은 이름이 두 번 있습니다: ${name}` };
      seen.add(name);
    }
    return { names };
  }

  // 0 이상 max 미만의 정수를 편향 없이 뽑습니다.
  function randomInt(max) {
    if (max <= 1) return 0;
    const crypto = global.crypto;
    if (crypto?.getRandomValues) {
      const buffer = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / max) * max;
      let value = 0;
      do {
        crypto.getRandomValues(buffer);
        value = buffer[0];
      } while (value >= limit);
      return value % max;
    }
    return Math.floor(Math.random() * max);
  }

  // 원본을 바꾸지 않고 새 배열을 섞습니다.
  function shuffle(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function prefersReducedMotion() {
    return Boolean(global.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  }

  // 현재 테마의 색을 캔버스에서 쓸 수 있는 값으로 읽습니다.
  function themeColors() {
    const style = getComputedStyle(document.documentElement);
    const colors = {};
    for (const [key, [name, fallback]] of Object.entries(COLORS)) {
      colors[key] = style.getPropertyValue(name).trim() || fallback;
    }
    return colors;
  }

  // 캔버스를 화면 폭에 맞추고, 그리기 좌표를 CSS 픽셀(또는 logicalWidth 기준)로 맞춥니다.
  function fitCanvas(canvas, { height = 420, minWidth = 240, maxWidth = 760, logicalWidth = 0 } = {}) {
    const parentWidth = canvas.parentElement?.clientWidth || 0;
    const available = Math.max(parentWidth, canvas.clientWidth || 0, 320);
    const width = Math.max(minWidth, Math.min(maxWidth, available));
    const cssHeight = logicalWidth ? Math.round((width * height) / logicalWidth) : height;
    const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext("2d");
    const scale = (width / (logicalWidth || width)) * dpr;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return { ctx, width, height: cssHeight, logicalWidth: logicalWidth || width };
  }

  // 폭을 넘는 이름은 말줄임표로 줄입니다.
  function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let shortened = String(text);
    while (shortened.length > 1 && ctx.measureText(`${shortened}…`).width > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    return `${shortened}…`;
  }

  // 화면 폭이나 테마가 바뀌면 다시 그리도록 감시합니다.
  function watchCanvas(canvas, redraw) {
    let frame = 0;
    let lastWidth = -1;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(redraw);
    };
    const observer = typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? 0;
        if (Math.abs(width - lastWidth) < 1) return;
        lastWidth = width;
        schedule();
      })
      : null;
    observer?.observe(canvas.parentElement || canvas);
    const themeObserver = new MutationObserver(schedule);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      themeObserver.disconnect();
    };
  }

  global.SapDraw = {
    parseNames,
    randomInt,
    shuffle,
    prefersReducedMotion,
    themeColors,
    fitCanvas,
    fitText,
    watchCanvas,
  };
})(globalThis);
