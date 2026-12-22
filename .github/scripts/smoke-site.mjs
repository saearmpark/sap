/* 의존성 없이 Chrome DevTools Protocol로 핵심 페이지를 확인하는 스모크 테스트. */
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { spawn } from "node:child_process";

const root = resolve(process.cwd());
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const failures = [];
let pageErrors = [];

function check(condition, message, detail = "") {
  if (condition) {
    console.log(`  ok - ${message}`);
  } else {
    failures.push(message);
    console.log(`  fail - ${message}${detail ? ` (${detail})` : ""}`);
  }
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

const server = createServer((request, response) => {
  const urlPath = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
  const relative = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const file = normalize(join(root, relative));
  const missing = !file.startsWith(root) || !existsSync(file) || !extname(file);
  if (missing) {
    const fallback = join(root, "404.html");
    if (!existsSync(fallback)) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    response.writeHead(404, { "Content-Type": types[".html"], "Cache-Control": "no-store" });
    createReadStream(fallback).pipe(response);
    return;
  }
  response.writeHead(200, {
    "Content-Type": types[extname(file)] || "application/octet-stream",
    "Cache-Control": "no-store",
    "Service-Worker-Allowed": "/"
  });
  createReadStream(file).pipe(response);
});

const chromePath = findChrome();
if (!chromePath) {
  console.error("Chrome/Chromium을 찾지 못했습니다. CHROME_PATH 환경변수를 지정하세요.");
  process.exit(1);
}

await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sap-smoke-"));
let socket;
let chrome;

try {
  chrome = spawn(chromePath, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank"
  ], { stdio: "ignore" });

  const devtoolsFile = join(profile, "DevToolsActivePort");
  let devtoolsPort = 0;
  for (let i = 0; i < 100; i++) {
    if (existsSync(devtoolsFile)) {
      try {
        const firstLine = readFileSync(devtoolsFile, "utf8").split(/\r?\n/)[0];
        devtoolsPort = Number(firstLine);
      } catch {
        devtoolsPort = 0;
      }
      if (devtoolsPort) break;
    }
    await sleep(100);
  }
  if (!devtoolsPort) throw new Error("Chrome DevTools 포트를 찾지 못했습니다.");

  const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json();
  const target = targets.find((item) => item.type === "page");
  if (!target) throw new Error("브라우저 페이지 대상을 찾지 못했습니다.");

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done);
    socket.addEventListener("error", fail);
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolvePromise, rejectPromise) => {
      pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  function on(event, callback) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(callback);
  }
  function waitForEvent(event, timeout = 20000) {
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => rejectPromise(new Error(`${event} 대기 시간 초과`)), timeout);
      on(event, (params) => {
        clearTimeout(timer);
        resolvePromise(params);
      });
    });
  }
  function evaluate(expression) {
    return send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })
      .then((result) => {
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
        return result.result.value;
      });
  }
  async function navigate(path, wait = 500) {
    pageErrors = [];
    const loaded = waitForEvent("Page.loadEventFired");
    await send("Page.navigate", { url: `${base}/${path}` });
    await loaded;
    await sleep(wait);
  }

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result);
    } else if (message.method) {
      for (const callback of listeners.get(message.method) || []) callback(message.params);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Network.setBlockedURLs", {
    urls: [
      "*://board-backend-nngx.onrender.com/*",
      "*://api.open-meteo.com/*"
    ]
  });
  on("Runtime.exceptionThrown", (params) => {
    const text = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || "unknown";
    pageErrors.push(text);
  });

  console.log("데스크톱 화면");
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate("index.html", 800);
  const home = await evaluate(`({
    title: document.title,
    navLinks: document.querySelectorAll(".nav-submenu a").length,
    skipLink: Boolean(document.querySelector(".skip-link")),
    mainId: document.querySelector("main")?.id || "",
    description: document.querySelector('meta[name="description"]')?.content || "",
    sourceLinks: [...document.querySelectorAll("main a")].map(link => link.href)
      .filter(href => href.includes("open-meteo.com") || href.includes("creativecommons.org/licenses/by/4.0")),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(home.navLinks >= 10, "홈 사이드바가 렌더링됩니다", String(home.navLinks));
  check(home.skipLink && home.mainId === "main-content", "본문 바로가기 링크와 main id가 있습니다");
  check(home.description.length > 20, "홈에 검색 설명 메타데이터가 있습니다");
  check(home.sourceLinks.some(href => href.includes("open-meteo.com"))
    && home.sourceLinks.some(href => href.includes("creativecommons.org/licenses/by/4.0")),
    "홈 날씨에 Open-Meteo와 CC BY 4.0 출처 링크가 있습니다", JSON.stringify(home.sourceLinks));
  check(home.overflow <= 1, "홈에 가로 스크롤이 없습니다", String(home.overflow));
  check(pageErrors.length === 0, "홈에서 처리되지 않은 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`localStorage.setItem("sap-weather-cache-v5", JSON.stringify({
    savedAt: Date.now(),
    items: [
      { name: "하노이", temp: 24, code: 2, high: 28, low: 20, precip: 30 },
      { name: "타이응우옌(SEVT)", temp: 22, code: 2, high: 26, low: 18, precip: 40 }
    ]
  }))`);
  await navigate("index.html", 400);
  const homeWeather = await evaluate(`({
    picker: Boolean(document.getElementById("brief-weather-city")),
    label: document.getElementById("brief-weather-label").textContent,
    main: document.querySelector("#brief-weather [data-brief-main]").textContent,
    sub: document.querySelector("#brief-weather [data-brief-sub]").textContent,
    card: document.getElementById("brief-weather").textContent
  })`);
  check(!homeWeather.picker && homeWeather.label.includes("하노이")
    && /^-?\d+°$/.test(homeWeather.main)
    && homeWeather.sub.includes("강수") && !homeWeather.card.includes("천안")
    && !homeWeather.card.includes("타이응우옌"),
    "홈 브리핑은 하노이 날씨만 표시하고 지역 선택을 두지 않습니다", JSON.stringify(homeWeather));
  check(pageErrors.length === 0, "홈 하노이 날씨 표시에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html", 800);
  const gameMenu = await evaluate(`({
    menuVisible: !document.getElementById("game-menu").hidden,
    games: document.querySelectorAll(".game-list-item").length,
    canvases: [...document.querySelectorAll("canvas")].filter((canvas) => !canvas.getAttribute("aria-label")).length
  })`);
  check(gameMenu.menuVisible, "게임 목록이 기본으로 보입니다");
  check(gameMenu.games === 52, "게임 52개가 렌더링됩니다", String(gameMenu.games));
  check(gameMenu.canvases === 0, "모든 캔버스에 aria-label이 있습니다", String(gameMenu.canvases));
  check(pageErrors.length === 0, "게임 목록에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  const gameMeta = await evaluate(`(() => {
    const sections = [...document.querySelectorAll("#game-menu .game-list")].map((list) => {
      const titles = [...list.querySelectorAll(".game-list-item")].map((button) => button.textContent.replace("NEW", "").trim());
      const sorted = [...titles].sort((a, b) => a.localeCompare(b, "ko"));
      return { count: titles.length, sorted: titles.join("\\n") === sorted.join("\\n") };
    });
    const guides = [...document.querySelectorAll(".game-panel .game-guide")];
    const holdemRanks = document.querySelectorAll("#panel-holdem .holdem-ranks tr");
    return {
      sections,
      newBadges: document.querySelectorAll("#game-menu .game-new").length,
      newTargets: [...document.querySelectorAll("#game-menu .game-list-row")]
        .filter((row) => row.querySelector(".game-new"))
        .map((row) => row.querySelector(".game-list-item").dataset.target),
      guides: guides.length,
      guidePanels: new Set(guides.map((guide) => guide.closest(".game-panel").id)).size,
      minRules: Math.min(...guides.map((guide) => guide.querySelectorAll("li").length)),
      holdemOpen: document.querySelector("#panel-holdem .game-guide")?.open === true,
      holdemRanks: holdemRanks.length - 1,
      holdemTop: holdemRanks[1]?.children[1]?.textContent || ""
    };
  })()`);
  check(gameMeta.sections.length === 3 && gameMeta.sections[0].count === 30
    && gameMeta.sections[1].count === 17 && gameMeta.sections[2].count === 5
    && gameMeta.sections.every((section) => section.sorted),
    "게임 목록이 기록·대전·추첨 게임별로 가나다순입니다", JSON.stringify(gameMeta.sections));
  check(gameMeta.newBadges === 2
    && ["panel-horse", "panel-roulette"].every((id) => gameMeta.newTargets.includes(id)),
    "최근 추가된 추첨 게임 2개에 NEW 표시가 있습니다", JSON.stringify(gameMeta.newTargets));
  check(gameMeta.guides === 52 && gameMeta.guidePanels === 52 && gameMeta.minRules >= 2,
    "모든 게임에 2개 이상의 방법 안내가 있습니다", JSON.stringify(gameMeta));
  check(gameMeta.holdemOpen && gameMeta.holdemRanks === 10 && gameMeta.holdemTop === "로열 플러시",
    "홀덤 족보 10단계가 펼쳐져 있습니다", JSON.stringify({ open: gameMeta.holdemOpen, ranks: gameMeta.holdemRanks, top: gameMeta.holdemTop }));

  await navigate("game.html?smoke=ladder#panel-ladder", 1200);
  const ladderReady = await evaluate(`({
    visible: !document.getElementById("panel-ladder").hidden,
    status: document.getElementById("ladder-status").textContent,
    startDisabled: document.getElementById("ladder-start").disabled,
    canvasWidth: document.getElementById("ladder-canvas").width,
    prizes: document.getElementById("ladder-prizes").value.split("\\n").filter(Boolean)
  })`);
  check(ladderReady.visible && !ladderReady.startDisabled && ladderReady.status.includes("사다리")
    && ladderReady.canvasWidth > 0 && ladderReady.prizes.length === 5
    && ladderReady.prizes.includes("당첨"),
    "사다리타기 화면이 참가자 5명과 결과 칸으로 준비됩니다", JSON.stringify(ladderReady));

  await evaluate(`(() => {
    const canvas = document.getElementById("ladder-canvas");
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent("click", {
      clientX: rect.left + rect.width * 0.13,
      clientY: rect.top + rect.height * 0.08,
      bubbles: true
    }));
  })()`);
  let ladderTrace = { status: "", summary: 0 };
  for (let attempt = 0; attempt < 30; attempt += 1) {
    ladderTrace = await evaluate(`({
      status: document.getElementById("ladder-status").textContent,
      summary: document.querySelectorAll("#ladder-summary li").length
    })`);
    if (ladderTrace.status.includes("→")) break;
    await sleep(100);
  }
  check(ladderTrace.status.includes("→") && ladderTrace.summary === 0,
    "참가자 이름을 누르면 그 참가자의 경로와 결과를 미리 보여 줍니다", JSON.stringify(ladderTrace));

  const ladderCustom = await evaluate(`(() => {
    const prizes = document.getElementById("ladder-prizes");
    prizes.value = "당첨\\n꽝\\n2등\\n꽝\\n꽝";
    prizes.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("ladder-build").click();
    document.getElementById("ladder-start").click();
    return prizes.value;
  })()`);
  await sleep(2600);
  const ladderResult = await evaluate(`document.getElementById("ladder-status").textContent`);
  check(ladderCustom === "당첨\n꽝\n2등\n꽝\n꽝" && /^당첨자: .+/.test(ladderResult),
    "직접 정한 결과 칸으로 사다리타기 당첨자가 공개됩니다", ladderResult);

  await navigate("game.html?smoke=ladder-order#panel-ladder", 1200);
  const orderPrizes = await evaluate(`(() => {
    const order = document.getElementById("ladder-order");
    order.checked = true;
    order.dispatchEvent(new Event("change", { bubbles: true }));
    return document.getElementById("ladder-prizes").value.split("\\n");
  })()`);
  check(orderPrizes.length === 5 && orderPrizes[0] === "1등" && orderPrizes[4] === "5등",
    "순서 정하기를 켜면 결과 칸이 1등~5등으로 채워집니다", JSON.stringify(orderPrizes));

  await evaluate(`(() => {
    document.getElementById("ladder-build").click();
    document.getElementById("ladder-start").click();
  })()`);
  await sleep(2600);
  const orderResult = await evaluate(`({
    summary: document.querySelectorAll("#ladder-summary li").length,
    text: document.getElementById("ladder-summary").textContent,
    status: document.getElementById("ladder-status").textContent
  })`);
  check(orderResult.summary === 5 && orderResult.text.includes("→ 1등")
    && orderResult.status.includes("순서를 정했습니다"),
    "순서 정하기에서 참가자별 1등~5등 결과가 모두 표시됩니다", JSON.stringify(orderResult));

  await navigate("game.html?smoke=raffle#panel-raffle", 1000);
  const raffleReady = await evaluate(`({
    lots: document.querySelectorAll("#raffle-lots .raffle-lot").length,
    status: document.getElementById("raffle-status").textContent
  })`);
  check(raffleReady.lots === 6 && raffleReady.status.includes("섞었습니다"),
    "제비뽑기가 제비 6개를 준비합니다", JSON.stringify(raffleReady));

  await evaluate(`document.getElementById("raffle-draw").click()`);
  await sleep(1000);
  const raffleResult = await evaluate(`({
    open: document.querySelectorAll("#raffle-lots .is-open").length,
    results: document.querySelectorAll("#raffle-results li").length,
    status: document.getElementById("raffle-status").textContent,
    drawDisabled: document.getElementById("raffle-draw").disabled
  })`);
  check(raffleResult.open === 1 && raffleResult.results === 1 && raffleResult.status.startsWith("당첨자:")
    && !raffleResult.drawDisabled,
    "제비뽑기가 첫 번째 제비를 공개합니다", JSON.stringify(raffleResult));

  await evaluate(`document.getElementById("raffle-draw").click()`);
  await sleep(1000);
  const raffleSecond = await evaluate(`({
    open: document.querySelectorAll("#raffle-lots .is-open").length,
    results: document.querySelectorAll("#raffle-results li").length,
    status: document.getElementById("raffle-status").textContent,
    drawDisabled: document.getElementById("raffle-draw").disabled
  })`);
  check(raffleSecond.open === 2 && raffleSecond.results === 2 && raffleSecond.status.startsWith("당첨자:")
    && !raffleSecond.drawDisabled,
    "첫 번째 뽑기 뒤에도 다음 제비를 계속 뽑습니다", JSON.stringify(raffleSecond));

  await navigate("game.html?smoke=pinball#panel-pinball", 1000);
  const pinballReady = await evaluate(`({
    status: document.getElementById("pinball-status").textContent,
    startDisabled: document.getElementById("pinball-start").disabled,
    canvasWidth: document.getElementById("pinball-canvas").width
  })`);
  check(!pinballReady.startDisabled && pinballReady.status.includes("준비되었습니다")
    && pinballReady.canvasWidth > 0,
    "핀볼 화면이 참가자와 함께 준비됩니다", JSON.stringify(pinballReady));

  await evaluate(`document.getElementById("pinball-start").click()`);
  const pinballDropping = await evaluate(`({
    disabled: document.getElementById("pinball-start").disabled,
    status: document.getElementById("pinball-status").textContent
  })`);
  check(pinballDropping.disabled && pinballDropping.status.includes("떨어지는"),
    "핀볼 공이 게임판으로 떨어집니다", JSON.stringify(pinballDropping));
  let pinballResult = { status: "", startDisabled: true, results: 0 };
  for (let attempt = 0; attempt < 150; attempt += 1) {
    pinballResult = await evaluate(`({
      status: document.getElementById("pinball-status").textContent,
      startDisabled: document.getElementById("pinball-start").disabled,
      results: document.querySelectorAll("#pinball-results li").length
    })`);
    if (pinballResult.results === 5 && pinballResult.status.startsWith("도착 순서:")) break;
    await sleep(100);
  }
  check(pinballResult.results === 5 && /^도착 순서: .+/.test(pinballResult.status)
    && !pinballResult.startDisabled,
    "핀볼이 참가자 5명의 도착 순서를 기록합니다", JSON.stringify(pinballResult));

  await navigate("game.html?smoke=roulette#panel-roulette", 1000);
  const rouletteReady = await evaluate(`({
    status: document.getElementById("roulette-status").textContent,
    startDisabled: document.getElementById("roulette-start").disabled,
    canvasWidth: document.getElementById("roulette-canvas").width
  })`);
  check(!rouletteReady.startDisabled && rouletteReady.status.includes("준비했습니다")
    && rouletteReady.canvasWidth > 0,
    "룰렛 화면이 참가자와 함께 준비됩니다", JSON.stringify(rouletteReady));

  const rouletteSpin = await evaluate(`(() => {
    const input = document.getElementById("roulette-names");
    input.value = "가람\\n나래";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("roulette-reset").click();
    document.getElementById("roulette-start").click();
    return {
      status: document.getElementById("roulette-status").textContent,
      disabled: document.getElementById("roulette-start").disabled
    };
  })()`);
  check(rouletteSpin.disabled && rouletteSpin.status.includes("돌아가는"),
    "룰렛이 참가자 2명으로 돌기 시작합니다", JSON.stringify(rouletteSpin));

  let rouletteResult = { status: "", text: "", results: 0, startDisabled: false };
  for (let attempt = 0; attempt < 100; attempt += 1) {
    rouletteResult = await evaluate(`({
      status: document.getElementById("roulette-status").textContent,
      text: document.getElementById("roulette-results").textContent,
      results: document.querySelectorAll("#roulette-results li").length,
      startDisabled: document.getElementById("roulette-start").disabled
    })`);
    if (rouletteResult.results === 2 && rouletteResult.status.includes("순위가 모두")) break;
    await sleep(100);
  }
  check(rouletteResult.results === 2 && rouletteResult.text.includes("1등")
    && rouletteResult.text.includes("2등") && rouletteResult.status.includes("순위가 모두"),
    "룰렛이 1등과 마지막 순위를 모두 기록합니다", JSON.stringify(rouletteResult));

  await navigate("game.html?smoke=roulette-remember#panel-roulette", 1000);
  const rememberedNames = await evaluate(`document.getElementById("roulette-names").value`);
  check(rememberedNames === "가람\n나래",
    "룰렛 참가자 명단이 새로고침 후에도 유지됩니다", JSON.stringify(rememberedNames));

  await navigate("game.html?smoke=horse#panel-horse", 1000);
  const horseReady = await evaluate(`({
    status: document.getElementById("horse-status").textContent,
    startDisabled: document.getElementById("horse-start").disabled,
    canvasWidth: document.getElementById("horse-canvas").width
  })`);
  check(!horseReady.startDisabled && horseReady.status.includes("준비되었습니다")
    && horseReady.canvasWidth > 0,
    "경마 화면이 참가자와 함께 준비됩니다", JSON.stringify(horseReady));

  await evaluate(`document.getElementById("horse-start").click()`);
  const horseRunning = await evaluate(`({
    disabled: document.getElementById("horse-start").disabled,
    status: document.getElementById("horse-status").textContent
  })`);
  check(horseRunning.disabled && horseRunning.status.includes("출발"),
    "경마 말들이 결승선을 향해 출발합니다", JSON.stringify(horseRunning));

  let horseResult = { status: "", results: 0, startDisabled: true };
  for (let attempt = 0; attempt < 200; attempt += 1) {
    horseResult = await evaluate(`({
      status: document.getElementById("horse-status").textContent,
      results: document.querySelectorAll("#horse-results li").length,
      startDisabled: document.getElementById("horse-start").disabled
    })`);
    if (horseResult.results === 5 && horseResult.status.includes("경주가 끝났습니다")) break;
    await sleep(100);
  }
  check(horseResult.results === 5 && /경주가 끝났습니다! 1등 .+/.test(horseResult.status)
    && !horseResult.startDisabled,
    "경마가 참가자 5명의 도착 순위를 기록합니다", JSON.stringify(horseResult));
  check(pageErrors.length === 0, "추첨 게임에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=code", 900);
  await evaluate(`document.querySelector('[data-game-code-view="panel-pinball"]').click()`);
  await sleep(500);
  const drawCode = await evaluate(`({
    open: document.getElementById("game-code-dialog").open,
    title: document.getElementById("game-code-title").textContent,
    loaded: document.getElementById("game-code-content").textContent.includes("registerGame(\\"panel-pinball\\"")
  })`);
  check(drawCode.open && drawCode.title.includes("핀볼") && drawCode.loaded,
    "추첨 게임 코드 보기가 스크립트를 불러옵니다", JSON.stringify(drawCode));
  await evaluate(`document.getElementById("game-code-close").click()`);
  check(pageErrors.length === 0, "추첨 게임 코드 보기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=1#panel-2048", 1200);
  const deepLink = await evaluate(`({
    hash: location.hash,
    panelHidden: document.getElementById("panel-2048").hidden,
    menuHidden: document.getElementById("game-menu").hidden
  })`);
  check(deepLink.hash === "#panel-2048" && !deepLink.panelHidden && deepLink.menuHidden,
    "게임 해시 링크가 해당 게임을 바로 엽니다", JSON.stringify(deepLink));
  check(pageErrors.length === 0, "게임 딥링크에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=baccarat#panel-baccarat", 1200);
  const baccarat = await evaluate(`({
    visible: !document.getElementById("panel-baccarat").hidden,
    sides: document.querySelectorAll("#baccarat-bets [data-bet]").length,
    chips: document.getElementById("baccarat-chips").textContent,
    dealDisabled: document.getElementById("baccarat-deal").disabled
  })`);
  check(baccarat.visible && baccarat.sides === 3 && baccarat.chips === "1,000" && baccarat.dealDisabled,
    "바카라 화면과 베팅 버튼이 준비됩니다", JSON.stringify(baccarat));

  const baccaratBet = await evaluate(`(() => {
    document.querySelector('#baccarat-bets [data-bet="banker"]').click();
    document.querySelector('#baccarat-chip-buttons [data-chip="100"]').click();
    return {
      bet: document.getElementById("baccarat-bet").textContent,
      chips: document.getElementById("baccarat-chips").textContent,
      pressed: document.querySelector('#baccarat-bets [data-bet="banker"]').getAttribute("aria-pressed"),
      dealDisabled: document.getElementById("baccarat-deal").disabled
    };
  })()`);
  check(baccaratBet.bet === "100" && baccaratBet.chips === "1,000" && baccaratBet.pressed === "true"
    && !baccaratBet.dealDisabled,
    "바카라에서 베팅 대상과 칩을 선택합니다", JSON.stringify(baccaratBet));

  await evaluate(`document.getElementById("baccarat-deal").click()`);
  await sleep(200);
  const baccaratDealt = await evaluate(`({
    playerCards: document.querySelectorAll("#baccarat-player-cards .blackjack-card").length,
    bankerCards: document.querySelectorAll("#baccarat-banker-cards .blackjack-card").length,
    playerScore: document.getElementById("baccarat-player-score").textContent,
    bankerScore: document.getElementById("baccarat-banker-score").textContent,
    chips: document.getElementById("baccarat-chips").textContent,
    bet: document.getElementById("baccarat-bet").textContent,
    status: document.getElementById("baccarat-status").textContent
  })`);
  const baccaratChips = Number(baccaratDealt.chips.replace(/[^0-9]/g, ""));
  check(baccaratDealt.playerCards >= 2 && baccaratDealt.bankerCards >= 2
    && /^[0-9]$/.test(baccaratDealt.playerScore) && /^[0-9]$/.test(baccaratDealt.bankerScore)
    && [900, 1000, 1095].includes(baccaratChips) && baccaratDealt.bet === "0"
    && /플레이어 \d : 뱅커 \d/.test(baccaratDealt.status),
    "바카라 카드와 점수, 칩 정산이 반영됩니다", JSON.stringify(baccaratDealt));

  await evaluate(`document.getElementById("baccarat-reset").click()`);
  const baccaratReset = await evaluate(`({
    chips: document.getElementById("baccarat-chips").textContent,
    bet: document.getElementById("baccarat-bet").textContent,
    cards: document.querySelectorAll("#baccarat-player-cards .blackjack-card, #baccarat-banker-cards .blackjack-card").length,
    dealDisabled: document.getElementById("baccarat-deal").disabled
  })`);
  check(baccaratReset.chips === "1,000" && baccaratReset.bet === "0" && baccaratReset.cards === 0
    && baccaratReset.dealDisabled,
    "바카라 새 게임이 칩과 패를 초기화합니다", JSON.stringify(baccaratReset));
  check(pageErrors.length === 0, "바카라 게임에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=2#panel-rhythm", 1200);
  const rhythm = await evaluate(`({
    visible: !document.getElementById("panel-rhythm").hidden,
    keys: document.querySelectorAll(".rhythm-key").length,
    labeled: Boolean(document.getElementById("rhythm-canvas").getAttribute("aria-label"))
  })`);
  check(rhythm.visible && rhythm.keys === 4 && rhythm.labeled,
    "리듬 게임 화면과 판정 버튼이 준비됩니다", JSON.stringify(rhythm));
  await evaluate(`document.getElementById("rhythm-start").click()`);
  await sleep(350);
  const rhythmRunning = await evaluate(`({
    status: document.getElementById("rhythm-status").textContent,
    enabled: [...document.querySelectorAll(".rhythm-key")].filter((key) => !key.disabled).length
  })`);
  check(rhythmRunning.status.includes("D F J K") && rhythmRunning.enabled === 4,
    "리듬 게임을 시작하면 판정 버튼이 활성화됩니다", JSON.stringify(rhythmRunning));
  await sleep(1100);
  const rhythmPlay = await evaluate(`(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "d" }));
    return {
      time: Number(document.getElementById("rhythm-time").textContent),
      flash: document.querySelector('.rhythm-key[data-lane="0"]').classList.contains("is-active")
    };
  })()`);
  check(rhythmPlay.time <= 47 && rhythmPlay.flash,
    "리듬 게임 타이머와 키 입력이 동작합니다", JSON.stringify(rhythmPlay));
  check(pageErrors.length === 0, "리듬 게임에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=3#panel-rhythm?seed=12345", 1200);
  const rhythmSeed = await evaluate(`({
    visible: !document.getElementById("panel-rhythm").hidden,
    seed: document.getElementById("rhythm-seed").textContent,
    levels: document.querySelectorAll("#rhythm-level option").length
  })`);
  check(rhythmSeed.visible && rhythmSeed.seed === "12345" && rhythmSeed.levels === 6,
    "시드 링크가 같은 곡과 6단계 난이도를 불러옵니다", JSON.stringify(rhythmSeed));

  const rhythmLevel = await evaluate(`(() => {
    const select = document.getElementById("rhythm-level");
    select.value = "level6";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return {
      name: document.getElementById("rhythm-level-name").textContent,
      saved: localStorage.getItem("sap-rhythm-level"),
      seed: document.getElementById("rhythm-seed").textContent
    };
  })()`);
  check(rhythmLevel.name === "Level 6" && rhythmLevel.saved === "level6" && rhythmLevel.seed === "12345",
    "난이도를 바꾸면 곡은 유지하고 난이도만 저장합니다", JSON.stringify(rhythmLevel));

  await evaluate(`document.getElementById("rhythm-start").click()`);
  await sleep(300);
  const rhythmLocked = await evaluate(`({
    status: document.getElementById("rhythm-status").textContent,
    locked: document.getElementById("rhythm-level").disabled,
    enabled: [...document.querySelectorAll(".rhythm-key")].filter((key) => !key.disabled).length
  })`);
  check(rhythmLocked.status.includes("시드 12345") && rhythmLocked.status.includes("Level 6")
    && rhythmLocked.locked && rhythmLocked.enabled === 4,
    "시작하면 선택한 난이도로 잠기고 판정 버튼이 켜집니다", JSON.stringify(rhythmLocked));

  await evaluate(`document.getElementById("rhythm-mute").click()`);
  const rhythmMuted = await evaluate(`({
    label: document.getElementById("rhythm-mute").textContent,
    pressed: document.getElementById("rhythm-mute").getAttribute("aria-pressed"),
    saved: localStorage.getItem("sap-rhythm-sound")
  })`);
  check(rhythmMuted.label.includes("꺼짐") && rhythmMuted.pressed === "false" && rhythmMuted.saved === "off",
    "소리 버튼이 음소거 상태를 저장합니다", JSON.stringify(rhythmMuted));

  // 48초를 기다리지 않고 종료 상태를 확인하려고 페이지 시계만 잠시 앞으로 당깁니다.
  await evaluate(`(() => {
    window.__realNow = performance.now.bind(performance);
    const jumped = window.__realNow() + 60000;
    performance.now = () => jumped;
    window.__restoreNow = () => { performance.now = window.__realNow; };
  })()`);
  await sleep(300);
  const rhythmFinished = await evaluate(`(() => {
    window.__restoreNow();
    return {
      replay: !document.getElementById("rhythm-replay").disabled,
      unlocked: !document.getElementById("rhythm-level").disabled,
      time: document.getElementById("rhythm-time").textContent,
      status: document.getElementById("rhythm-status").textContent
    };
  })()`);
  check(rhythmFinished.replay && rhythmFinished.unlocked && rhythmFinished.time === "0"
    && rhythmFinished.status.includes("시드 12345"),
    "리듬 게임이 끝나면 결과와 다시 보기가 열립니다", JSON.stringify(rhythmFinished));

  await evaluate(`document.getElementById("rhythm-replay").click()`);
  await sleep(300);
  const rhythmReplay = await evaluate(`({
    seed: document.getElementById("rhythm-seed").textContent,
    locked: document.getElementById("rhythm-level").disabled,
    enabled: [...document.querySelectorAll(".rhythm-key")].filter((key) => !key.disabled).length,
    status: document.getElementById("rhythm-status").textContent
  })`);
  check(rhythmReplay.seed === "12345" && rhythmReplay.locked && rhythmReplay.enabled === 4
    && rhythmReplay.status.includes("시드 12345"),
    "다시 보기가 같은 시드로 재시작합니다", JSON.stringify(rhythmReplay));
  check(pageErrors.length === 0, "리듬 게임 난이도·시드·다시 보기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("game.html?smoke=games", 900);
  const gameIds = await evaluate(`[...document.querySelectorAll(".game-list-item")].map((button) => button.dataset.target)`);
  const brokenGames = [];
  for (const gameId of gameIds) {
    const before = pageErrors.length;
    await evaluate(`document.querySelector('.game-list-item[data-target="${gameId}"]').click()`);
    const state = await evaluate(`new Promise((resolve) => {
      const started = performance.now();
      const check = () => {
        const panel = document.getElementById("${gameId}");
        const visible = Boolean(panel && !panel.hidden);
        const registered = Boolean(window.gamePanels?.["${gameId}"]);
        const loadFailed = Boolean(panel?.querySelector("[data-game-load-error]"));
        if ((visible && registered) || loadFailed || performance.now() - started >= 2500) {
          resolve({ visible, registered, loadFailed });
          return;
        }
        setTimeout(check, 50);
      };
      check();
    })`);
    if (!state.visible || !state.registered || state.loadFailed || pageErrors.length > before) {
      brokenGames.push(gameId);
    }
    await evaluate(`document.querySelector(".game-panel:not([hidden]) .game-back")?.click()`);
    await sleep(150);
  }
  check(gameIds.length === 52 && brokenGames.length === 0, `${gameIds.length}개 게임이 모두 열립니다`, brokenGames.join(", "));


  await navigate("search.html", 1200);
  const search = await evaluate(`({
    form: Boolean(document.querySelector('input[type="search"], #search-input')),
    navLinks: document.querySelectorAll(".nav-submenu a").length
  })`);
  check(search.form, "검색 입력창이 있습니다");
  check(search.navLinks >= 10, "검색 페이지 사이드바가 렌더링됩니다");
  check(pageErrors.length === 0, "검색 페이지에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`(() => {
    const now = new Date();
    const zoneNow = (timeZone) => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false
      }).formatToParts(now).filter(part => part.type !== "literal").map(part => [part.type, part.value]));
      return { date: parts.year + "-" + parts.month + "-" + parts.day, hour: Number(parts.hour) % 24 };
    };
    const hourly = (timeZone) => {
      const current = zoneNow(timeZone);
      return Array.from({ length: 24 }, (_, index) => {
        const hour = String((current.hour + index) % 24).padStart(2, "0");
        return { iso: current.date + "T" + hour + ":00", h: Number(hour), t: 22 + (index % 4), p: (index * 7) % 100 };
      });
    };
    const base = [["천안", 4]].map(([name, temp], index) => ({
      name, lat: 36.8151, lon: 127.1139,
      temp, code: 1, high: temp + 3, low: temp - 4, precip: 20,
      tomorrowHigh: temp + 4, tomorrowLow: temp - 3, tomorrowPrecip: 40,
      todayMorningPrecip: 20, todayAfternoonPrecip: 30, tomorrowMorningPrecip: 30, tomorrowAfternoonPrecip: 50,
      morning: temp, afternoon: temp + 2
    }));
    base[0].hours = hourly("Asia/Seoul");
    base.push({
      name: "하노이", lat: 21.0278, lon: 105.8342, temp: 24, code: 2, high: 28, low: 20, precip: 35,
      tomorrowHigh: 29, tomorrowLow: 21, tomorrowPrecip: 45,
      todayMorningPrecip: 30, todayAfternoonPrecip: 40, tomorrowMorningPrecip: 35, tomorrowAfternoonPrecip: 55,
      morning: 23, afternoon: 27, hours: hourly("Asia/Ho_Chi_Minh")
    });
    base.push({
      name: "타이응우옌(SEVT)", lat: 21.4342, lon: 105.8962, temp: 22, code: 2, high: 26, low: 18, precip: 40,
      tomorrowHigh: 27, tomorrowLow: 19, tomorrowPrecip: 50,
      todayMorningPrecip: 35, todayAfternoonPrecip: 45, tomorrowMorningPrecip: 40, tomorrowAfternoonPrecip: 60,
      morning: 21, afternoon: 25
    });
    localStorage.setItem("sap-weather-cache-v5", JSON.stringify({ savedAt: Date.now(), items: base }));
  })()`);
  await navigate("news.html", 500);
  const weatherPage = await evaluate(`({
    cards: [...document.querySelectorAll("#weather-grid .weather-city")].map(el => el.textContent),
    hanoiHours: document.querySelectorAll("#weather-hanoi-hourly-strip .weather-hour").length,
    hanoiVisible: document.getElementById("weather-hanoi-hourly-strip").closest(".weather-hourly-block").hidden === false,
    oldHourly: Boolean(document.getElementById("weather-hourly-strip")),
    oldDate: Boolean(document.getElementById("weather-current-date")),
    advice: document.getElementById("weather-advice").textContent,
    date: document.getElementById("weather-hanoi-date").textContent,
    status: document.getElementById("weather-status").textContent,
    mapLabel: document.getElementById("weather-map").getAttribute("aria-label"),
    sourceLinks: [...document.querySelectorAll("main a")].map(link => link.href)
      .filter(href => href.includes("open-meteo.com") || href.includes("creativecommons.org/licenses/by/4.0")),
    koreanText: /천안|서울|부산|대구|인천|광주|대전/.test(document.querySelector("main").textContent),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(weatherPage.cards.length === 2
    && weatherPage.cards[0] === "하노이" && weatherPage.cards[1] === "타이응우옌(SEVT)"
    && weatherPage.hanoiHours === 24 && weatherPage.hanoiVisible
    && !weatherPage.oldHourly && !weatherPage.oldDate
    && weatherPage.advice.includes("하노이") && !weatherPage.advice.includes("천안")
    && weatherPage.date.length > 5 && weatherPage.status.includes("ICT")
    && weatherPage.mapLabel.includes("하노이") && weatherPage.mapLabel.includes("타이응우옌(SEVT)")
    && !weatherPage.koreanText && weatherPage.overflow <= 1,
    "날씨 페이지는 하노이·타이응우옌(SEVT) 날씨와 두 지역 지도를 표시합니다", JSON.stringify(weatherPage));
  check(weatherPage.sourceLinks.some(href => href.includes("open-meteo.com"))
    && weatherPage.sourceLinks.some(href => href.includes("creativecommons.org/licenses/by/4.0")),
    "날씨 페이지에 Open-Meteo와 CC BY 4.0 출처 링크가 있습니다", JSON.stringify(weatherPage.sourceLinks));
  check(pageErrors.length === 0, "날씨 페이지에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`localStorage.setItem("sap-stocks-cache", JSON.stringify({
    updatedAt: Date.now(),
    quotes: [
      { symbol: "VND/KRW", name: "베트남동 (100동)", group: "환율", price: 5.5, change: 0.02, changePercent: 0.36, currency: "KRW", session: "regular", marketState: "open" },
      { symbol: "005930", name: "삼성전자", group: "국내", price: 70000, change: 500, changePercent: 0.72, currency: "KRW", session: "regular", marketState: "open" }
    ]
  }))`);
  await navigate("stocks.html", 500);
  const stocksConverter = await evaluate(`({
    rate: document.getElementById("vnd-converter-rate").textContent,
    krw: document.getElementById("krw-amount").value,
    card: Boolean(document.getElementById("stock-VND/KRW")),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(stocksConverter.rate.includes("5.5") && stocksConverter.rate.includes("1,000 VND = 55원")
    && stocksConverter.krw === "5500" && stocksConverter.card && stocksConverter.overflow <= 1,
    "투자정보에 베트남동 환율 카드와 원 환산 계산기가 표시됩니다", JSON.stringify(stocksConverter));
  await evaluate(`(() => {
    const krw = document.getElementById("krw-amount");
    krw.value = "11000";
    krw.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const stocksReverse = await evaluate(`document.getElementById("vnd-amount").value`);
  check(stocksReverse === "200000", "원화 입력으로 베트남동 금액을 역산합니다", stocksReverse);
  check(pageErrors.length === 0, "투자정보 환산 계산기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  for (const page of ["manual.html", "english.html", "vietnamese.html", "calendar.html"]) {
    await navigate(page, 600);
    const info = await evaluate(`({
      nav: document.querySelectorAll(".nav-submenu a").length,
      h1: document.querySelector("h1")?.textContent || ""
    })`);
    check(info.nav >= 10 && info.h1.length > 0, `${page} 기본 구조가 렌더링됩니다`);
    check(pageErrors.length === 0, `${page}에서 스크립트 오류가 없습니다`, pageErrors.join(" | "));
  }

  await navigate("learn.html?app=translator", 700);
  const translatorReady = await evaluate(`({
    visible: !document.getElementById("app-translator").hidden,
    inputLanguage: Boolean(document.getElementById("translator-input-language")),
    memory: Boolean(document.getElementById("translator-memory-form")),
    photo: Boolean(document.getElementById("translator-photo-button"))
  })`);
  check(translatorReady.visible && translatorReady.inputLanguage && translatorReady.memory && !translatorReady.photo,
    "한·베 번역기에 직접 입력 언어와 표현 보정이 있고 사진 OCR은 없습니다", JSON.stringify(translatorReady));
  await evaluate(`(() => {
    const input = document.getElementById("translator-input");
    input.value = "Xin chào";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#app-translator .translator-personal").open = true;
    document.getElementById("translator-memory-source").value = "Xin chào";
    document.getElementById("translator-memory-target").value = "안녕하세요, 스모크";
    document.getElementById("translator-memory-form").requestSubmit();
  })()`);
  await sleep(800);
  const translatorMemory = await evaluate(`({
    output: document.getElementById("translator-ko-output").textContent,
    status: document.getElementById("translator-status").textContent,
    saved: [...document.querySelectorAll("#translator-memory-list li")].some(item => item.textContent.includes("안녕하세요, 스모크"))
  })`);
  check(translatorMemory.output === "안녕하세요, 스모크" && translatorMemory.status.includes("저장한 표현 보정") && translatorMemory.saved,
    "저장한 표현 보정이 번역 결과에 우선 적용됩니다", JSON.stringify(translatorMemory));
  check(pageErrors.length === 0, "한·베 번역기 표현 보정에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`localStorage.setItem("sap-app-translator-memory-v1", JSON.stringify([
    null, "bad",
    { sourceLang: "fr", source: "Bonjour", target: "안녕" },
    { sourceLang: "vi", source: "", target: "빈 문장" },
    { sourceLang: "vi", source: "Xin chào", target: "" },
    { sourceLang: "vi", source: "Cảm ơn", target: "감사합니다, 스모크", updatedAt: Date.now() },
    { sourceLang: "vi", source: "Cảm ơn", target: "중복 항목", updatedAt: Date.now() }
  ]))`);
  await navigate("learn.html?app=translator", 600);
  const translatorSanitized = await evaluate(`(() => {
    const stored = JSON.parse(localStorage.getItem("sap-app-translator-memory-v1") || "[]");
    return {
      stored,
      items: [...document.querySelectorAll("#translator-memory-list li")].map(el => el.textContent)
    };
  })()`);
  check(translatorSanitized.stored.length === 1 && translatorSanitized.stored[0].source === "Cảm ơn"
    && translatorSanitized.stored[0].target === "감사합니다, 스모크"
    && translatorSanitized.items.length === 1 && translatorSanitized.items[0].includes("감사합니다, 스모크"),
    "형식이 잘못된 번역 표현 보정은 걸러내고 유효한 항목만 유지합니다", JSON.stringify(translatorSanitized));

  await evaluate(`(() => {
    window.__downloads = [];
    const originalCreate = URL.createObjectURL.bind(URL);
    const originalClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => {
      const url = originalCreate(blob);
      window.__downloads.push({ blob, name: "" });
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      const last = window.__downloads[window.__downloads.length - 1];
      if (last) last.name = this.download;
    };
    document.getElementById("translator-memory-export").click();
    URL.createObjectURL = originalCreate;
    HTMLAnchorElement.prototype.click = originalClick;
  })()`);
  const translatorBackup = await evaluate(`(async () => {
    const item = window.__downloads[window.__downloads.length - 1];
    const text = item ? await item.blob.text() : "";
    return {
      name: item?.name || "",
      status: document.getElementById("translator-memory-status").textContent,
      parsed: text ? JSON.parse(text) : null
    };
  })()`);
  check(translatorBackup.name === "한베-표현-보정-백업.json" && translatorBackup.parsed?.version === 1
    && translatorBackup.parsed?.entries?.length === 1
    && translatorBackup.parsed.entries[0].target === "감사합니다, 스모크"
    && translatorBackup.status.includes("JSON 파일로 백업"),
    "번역 표현 보정을 JSON 파일로 백업합니다",
    JSON.stringify({ name: translatorBackup.name, status: translatorBackup.status, entries: translatorBackup.parsed?.entries?.length }));

  await evaluate(`(() => {
    const input = document.getElementById("translator-memory-import");
    const transfer = new DataTransfer();
    transfer.items.add(new File([
      JSON.stringify({ version: 1, entries: [
        { sourceLang: "ko", source: "감사합니다", target: "Cảm ơn nhiều" },
        { sourceLang: "fr", source: "Merci", target: "고마워" }
      ] })
    ], "backup.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await sleep(250);
  const translatorRestore = await evaluate(`(() => {
    const stored = JSON.parse(localStorage.getItem("sap-app-translator-memory-v1") || "[]");
    const input = document.getElementById("translator-input");
    input.value = "감사합니다";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return {
      stored,
      status: document.getElementById("translator-memory-status").textContent,
      list: [...document.querySelectorAll("#translator-memory-list li")].map(el => el.textContent)
    };
  })()`);
  await sleep(700);
  const translatorRestoredOutput = await evaluate(`document.getElementById("translator-vi-output").textContent`);
  check(translatorRestore.stored.length === 2
    && translatorRestore.stored.some(item => item.source === "감사합니다" && item.target === "Cảm ơn nhiều")
    && translatorRestore.status.includes("백업에서 복원")
    && translatorRestore.list.some(text => text.includes("Cảm ơn nhiều"))
    && translatorRestoredOutput === "Cảm ơn nhiều",
    "번역 표현 보정 JSON 백업을 복원하고 저장한 번역을 적용합니다",
    JSON.stringify({ ...translatorRestore, output: translatorRestoredOutput }));

  await evaluate(`(() => {
    const input = document.getElementById("translator-memory-import");
    const transfer = new DataTransfer();
    transfer.items.add(new File([
      JSON.stringify({ version: 1, entries: [{ sourceLang: "fr", source: "Merci", target: "고마워" }] })
    ], "invalid.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await sleep(250);
  const translatorInvalidImport = await evaluate(`({
    status: document.getElementById("translator-memory-status").textContent,
    count: JSON.parse(localStorage.getItem("sap-app-translator-memory-v1") || "[]").length
  })`);
  check(translatorInvalidImport.status.includes("백업을 불러오지 못했습니다") && translatorInvalidImport.count === 2,
    "복원할 표현이 없는 JSON 파일은 기존 표현을 유지하고 안내합니다", JSON.stringify(translatorInvalidImport));

  const translatorGuestSync = await evaluate(`(() => {
    const status = document.getElementById("translator-memory-sync-status");
    const initial = status.textContent;
    document.getElementById("translator-memory-sync").click();
    return { initial, after: status.textContent };
  })()`);
  check(translatorGuestSync.initial.includes("로그인하면") && translatorGuestSync.after.includes("로그인 후 계정 동기화"),
    "로그인하지 않으면 번역 표현 동기화가 안내만 표시합니다", JSON.stringify(translatorGuestSync));

  await evaluate(`localStorage.setItem("sap-user", JSON.stringify({ id: "smoke-admin", username: "smoke-admin", displayName: "스모크 관리자", isAdmin: true })); localStorage.setItem("sap-access-token", "smoke-token");`);
  await navigate("learn.html?app=translator", 800);
  const translatorOfflineSync = await evaluate(`({
    status: document.getElementById("translator-memory-sync-status").textContent,
    stored: JSON.parse(localStorage.getItem("sap-app-translator-memory-v1") || "[]").length
  })`);
  check(translatorOfflineSync.status.includes("계정 동기화에 실패했습니다") && translatorOfflineSync.stored === 2,
    "연결이 끊겨도 번역 표현 동기화가 실패 안내를 표시하고 로컬 표현을 유지합니다", JSON.stringify(translatorOfflineSync));
  check(pageErrors.length === 0, "한·베 번역기 백업·동기화 실패 처리에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
  await evaluate(`localStorage.removeItem("sap-user"); localStorage.removeItem("sap-access-token");`);

  await navigate("learn.html?app=translator-en", 500);
  const translatorEnReady = await evaluate(`({
    visible: !document.getElementById("app-translator-en").hidden,
    input: Boolean(document.getElementById("translator-en-input"))
  })`);
  check(translatorEnReady.visible && translatorEnReady.input, "한·영 번역기가 정상적으로 열립니다", JSON.stringify(translatorEnReady));
  check(pageErrors.length === 0, "한·영 번역기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("vehicle.html", 700);
  const vehicleReady = await evaluate(`({
    heading: document.querySelector("h1")?.textContent || "",
    fields: ["vehicle-from", "vehicle-start-time", "vehicle-to", "vehicle-end-time", "vehicle-distance"].every(id => Boolean(document.getElementById(id))),
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "",
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(vehicleReady.heading.includes("차량 이동 기록") && vehicleReady.fields && vehicleReady.manifest.includes("manifest-vehicle"),
    "차량 기록 페이지에 간소화 항목과 전용 앱 매니페스트가 있습니다", JSON.stringify(vehicleReady));
  check(vehicleReady.overflow <= 1, "차량 기록 페이지에 가로 스크롤이 없습니다", String(vehicleReady.overflow));
  await evaluate(`(() => {
    document.getElementById("vehicle-date").value = "2001-01-01";
    document.getElementById("vehicle-date").dispatchEvent(new Event("change", { bubbles: true }));
    const values = {
      "vehicle-from": "숙소", "vehicle-start-time": "07:00", "vehicle-to": "검수동",
      "vehicle-end-time": "09:00", "vehicle-distance": "25"
    };
    Object.entries(values).forEach(([id, value]) => { document.getElementById(id).value = value; });
    document.getElementById("vehicle-segment-form").requestSubmit();
  })()`);
  const vehicleSaved = await evaluate(`({
    count: document.getElementById("vehicle-segment-count").textContent,
    total: document.getElementById("vehicle-total-km").textContent,
    summary: document.querySelector("#vehicle-segments li")?.textContent || "",
    customLocation: [...document.querySelectorAll("#vehicle-place-options option")].some(option => option.value === "검수동"),
    printControl: Boolean(document.getElementById("vehicle-print-button"))
  })`);
  check(vehicleSaved.count === "1" && vehicleSaved.total === "25 km" && vehicleSaved.summary.includes("07:00 → 09:00")
    && vehicleSaved.customLocation && !vehicleSaved.printControl,
    "차량 기록에서 5개 항목과 새 위치를 저장하고 인쇄 기능이 없습니다", JSON.stringify(vehicleSaved));
  const vehicleGuest = await evaluate(`({
    segmentActions: [...document.querySelectorAll("#vehicle-segments button")].map(button => button.textContent),
    historyOpens: [...document.querySelectorAll("#vehicle-records button")].filter(button => button.textContent === "열기").length,
    historyDeletes: [...document.querySelectorAll("#vehicle-records button")].filter(button => button.textContent === "삭제").length,
    importHidden: document.getElementById("vehicle-import-json").closest("label").hidden
  })`);
  check(vehicleGuest.segmentActions.length === 1 && vehicleGuest.segmentActions[0] === "수정"
    && vehicleGuest.historyOpens === 1 && vehicleGuest.historyDeletes === 0 && !vehicleGuest.importHidden,
    "비관리자도 차량 기록을 보고 수정·복원할 수 있지만 삭제는 할 수 없습니다", JSON.stringify(vehicleGuest));
  await evaluate(`document.querySelector("#vehicle-segments button").click()`);
  await evaluate(`document.getElementById("vehicle-from").value = "공장 입구"; document.getElementById("vehicle-segment-form").requestSubmit()`);
  const vehicleGuestEdited = await evaluate(`({
    count: document.getElementById("vehicle-segment-count").textContent,
    total: document.getElementById("vehicle-total-km").textContent,
    summary: document.querySelector("#vehicle-segments li")?.textContent || "",
    buttons: [...document.querySelectorAll("#vehicle-segments button")].map(button => button.textContent),
    historyDeletes: [...document.querySelectorAll("#vehicle-records button")].filter(button => button.textContent === "삭제").length
  })`);
  check(vehicleGuestEdited.count === "1" && vehicleGuestEdited.total === "25 km"
    && vehicleGuestEdited.summary.includes("공장 입구 → 검수동")
    && vehicleGuestEdited.buttons.length === 1 && vehicleGuestEdited.buttons[0] === "수정"
    && vehicleGuestEdited.historyDeletes === 0,
    "비관리자가 수정한 차량 기록이 저장되고 삭제 버튼은 생기지 않습니다", JSON.stringify(vehicleGuestEdited));
  const vehicleGuestSync = await evaluate(`(() => {
    const status = document.getElementById("vehicle-sync-status");
    const initial = status.textContent;
    document.getElementById("vehicle-sync-now").click();
    return { initial, after: status.textContent };
  })()`);
  check(vehicleGuestSync.initial.includes("로그인하면") && vehicleGuestSync.after.includes("로그인 후 계정 동기화"),
    "로그인하지 않으면 차량 기록 동기화가 안내만 표시합니다", JSON.stringify(vehicleGuestSync));
  await evaluate(`localStorage.setItem("sap-user", JSON.stringify({ id: "smoke-admin", username: "smoke-admin", displayName: "스모크 관리자", isAdmin: true }))`);
  await navigate("vehicle.html", 700);
  await evaluate(`document.getElementById("vehicle-date").value = "2001-01-01"; document.getElementById("vehicle-date").dispatchEvent(new Event("change", { bubbles: true }))`);
  const vehicleAdmin = await evaluate(`({
    actions: document.querySelectorAll("#vehicle-segments button").length,
    historyDeletes: [...document.querySelectorAll("#vehicle-records button")].filter(button => button.textContent === "삭제").length,
    importHidden: document.getElementById("vehicle-import-json").closest("label").hidden
  })`);
  check(vehicleAdmin.actions === 2 && vehicleAdmin.historyDeletes === 1 && !vehicleAdmin.importHidden,
    "관리자는 차량 기록을 수정·삭제하고 백업을 복원할 수 있습니다", JSON.stringify(vehicleAdmin));
  await evaluate(`document.querySelector("#vehicle-segments button").click()`);
  await evaluate(`document.getElementById("vehicle-from").value = "차고지"; document.getElementById("vehicle-segment-form").requestSubmit()`);
  const vehicleEdited = await evaluate(`({
    count: document.getElementById("vehicle-segment-count").textContent,
    summary: document.querySelector("#vehicle-segments li")?.textContent || ""
  })`);
  check(vehicleEdited.count === "1" && vehicleEdited.summary.includes("차고지 → 검수동"),
    "저장한 위치를 수정해도 해당 구간만 갱신됩니다", JSON.stringify(vehicleEdited));
  await evaluate(`document.getElementById("vehicle-date").value = "2001-01-02"; document.getElementById("vehicle-date").dispatchEvent(new Event("change", { bubbles: true })); document.getElementById("vehicle-date").value = "2001-01-01"; document.getElementById("vehicle-date").dispatchEvent(new Event("change", { bubbles: true }));`);
  const vehiclePersisted = await evaluate(`({
    count: document.getElementById("vehicle-segment-count").textContent,
    summary: document.querySelector("#vehicle-segments li")?.textContent || "",
    history: document.querySelector("#vehicle-records li")?.textContent || ""
  })`);
  check(vehiclePersisted.count === "1" && vehiclePersisted.summary.includes("차고지 → 검수동") && vehiclePersisted.history.includes("2001. 01. 01"),
    "날짜를 이동해도 저장 기록이 유지됩니다", JSON.stringify(vehiclePersisted));

  await evaluate(`(() => {
    const month = document.getElementById("vehicle-month");
    month.value = "2001-01";
    month.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  const vehicleMonthly = await evaluate(`({
    days: document.getElementById("vehicle-month-days").textContent,
    segments: document.getElementById("vehicle-month-segments").textContent,
    km: document.getElementById("vehicle-month-km").textContent,
    summary: document.getElementById("vehicle-month-summary").textContent
  })`);
  check(vehicleMonthly.days === "1일" && vehicleMonthly.segments === "1" && vehicleMonthly.km === "25 km"
    && vehicleMonthly.summary.includes("01.01"),
    "차량 기록 월별 요약이 선택한 달의 기록을 집계합니다", JSON.stringify(vehicleMonthly));

  await evaluate(`(() => {
    window.__downloads = [];
    const originalCreate = URL.createObjectURL.bind(URL);
    const originalClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => {
      const url = originalCreate(blob);
      window.__downloads.push({ blob, name: "", url });
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      const last = window.__downloads[window.__downloads.length - 1];
      if (last) last.name = this.download;
    };
    document.getElementById("vehicle-export-month-csv").click();
    URL.createObjectURL = originalCreate;
    HTMLAnchorElement.prototype.click = originalClick;
  })()`);
  const vehicleCsv = await evaluate(`(async () => {
    const item = window.__downloads[window.__downloads.length - 1];
    return { name: item?.name || "", text: item ? await item.blob.text() : "" };
  })()`);
  check(vehicleCsv.name === "베트남-회사차량-이동기록-2001-01.csv"
    && vehicleCsv.text.includes("날짜") && vehicleCsv.text.includes("2001-01-01")
    && vehicleCsv.text.includes("차고지") && vehicleCsv.text.includes("검수동")
    && !vehicleCsv.text.includes("2001-01-02"),
    "차량 기록을 선택한 달의 CSV 파일로 내보냅니다", JSON.stringify({ name: vehicleCsv.name, preview: vehicleCsv.text.slice(0, 160) }));

  await evaluate(`document.getElementById("vehicle-preset-in").click()`);
  await evaluate(`document.getElementById("vehicle-preset-out").click()`);
  const vehiclePreset = await evaluate(`(() => {
    const now = new Date();
    const today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    const month = document.getElementById("vehicle-month");
    month.value = today.slice(0, 7);
    month.dispatchEvent(new Event("change", { bubbles: true }));
    const records = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]");
    const todayRecord = records.find(item => item.date === today);
    return {
      today,
      date: document.getElementById("vehicle-date").value,
      count: document.getElementById("vehicle-segment-count").textContent,
      titles: [...document.querySelectorAll("#vehicle-segments .vehicle-segment-title")].map(el => el.textContent),
      stored: todayRecord?.segments || [],
      monthDays: document.getElementById("vehicle-month-days").textContent,
      monthSegments: document.getElementById("vehicle-month-segments").textContent,
      monthKm: document.getElementById("vehicle-month-km").textContent
    };
  })()`);
  check(vehiclePreset.date === vehiclePreset.today && vehiclePreset.count === "2"
    && vehiclePreset.titles.some(title => title.includes("신라모노그램 하노이 → SEVT 타이응우옌"))
    && vehiclePreset.titles.some(title => title.includes("SEVT 타이응우옌 → 신라모노그램 하노이"))
    && vehiclePreset.stored.length === 2
    && vehiclePreset.stored.every(item => /^\d{2}:\d{2}$/.test(item.startTime) && item.startTime === item.endTime
      && item.from && item.to && item.distance === null)
    && vehiclePreset.monthDays === "1일" && vehiclePreset.monthSegments === "2" && vehiclePreset.monthKm === "0 km",
    "출근·퇴근 빠른 기록이 오늘 날짜에 현재 시각으로 두 구간을 추가합니다", JSON.stringify(vehiclePreset));

  const vehicleNowTime = await evaluate(`(() => {
    const input = document.getElementById("vehicle-start-time");
    input.value = "";
    document.querySelector('[data-now-target="vehicle-start-time"]').click();
    return input.value;
  })()`);
  check(/^\d{2}:\d{2}$/.test(vehicleNowTime), "현재 시각 버튼이 시간 입력을 채웁니다", vehicleNowTime);

  await evaluate(`localStorage.setItem("sap-access-token", "smoke-token")`);
  await navigate("vehicle.html", 700);
  const vehicleOfflineSync = await evaluate(`({
    status: document.getElementById("vehicle-sync-status").textContent,
    stored: JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]").length,
    segments: document.getElementById("vehicle-segment-count").textContent
  })`);
  check(vehicleOfflineSync.status.includes("계정 동기화에 실패했습니다") && vehicleOfflineSync.stored >= 2
    && vehicleOfflineSync.segments === "2",
    "연결이 끊겨도 차량 기록 동기화가 실패 안내를 표시하고 로컬 기록을 유지합니다", JSON.stringify(vehicleOfflineSync));
  check(pageErrors.length === 0, "차량 기록 사용·동기화 실패에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
  await evaluate(`localStorage.removeItem("sap-user"); localStorage.removeItem("sap-access-token");`);

  for (const page of ["english.html", "vietnamese.html"]) {
    await navigate(page, 600);
    const speechLang = page === "english.html" ? "en-US" : "vi-VN";
    const speech = await evaluate(`({
      api: Boolean(window.SapSpeech),
      koreanOnly: window.SapSpeech?.pickVoice([{ name: "Microsoft Heami", lang: "ko-KR", localService: true }], ${JSON.stringify(speechLang)}) === null,
      best: window.SapSpeech?.pickVoice([
        { name: "Microsoft Heami", lang: "ko-KR", localService: true },
        { name: "Google", lang: ${JSON.stringify(speechLang)}, localService: false }
      ], ${JSON.stringify(speechLang)})?.lang || "",
      notice: Boolean(document.getElementById("tts-notice")),
      noticeHidden: document.getElementById("tts-notice")?.hidden === true
    })`);
    check(speech.api && speech.koreanOnly && speech.best === speechLang && speech.notice && speech.noticeHidden,
      `${page} 음성 읽기가 엉뚱한 언어 음성으로 재생되지 않습니다`, JSON.stringify(speech));
    const choices = await evaluate(`document.querySelectorAll("#topic-choices [data-topic-choice]").length`);
    await evaluate(`document.getElementById("start-exam").click()`);
    await sleep(400);
    const exam = await evaluate(`({
      question: document.getElementById("question-text")?.textContent?.trim() || "",
      korean: document.getElementById("question-ko")?.textContent?.trim() || "",
      progress: document.getElementById("exam-progress-label")?.textContent?.trim() || ""
    })`);
    check(choices >= 7 && exam.question.length > 5 && exam.korean.length > 3 && exam.progress.length > 0,
      `${page} 모의고사가 시작됩니다`, JSON.stringify({ choices, ...exam }));
    const sampleAnswer = page === "english.html"
      ? "I live in Seoul. I usually watch movies on weekends because it helps me relax. For example, I watch movies with my family at home."
      : "Mình sống ở Seoul. Mình thường xem phim vào cuối tuần vì nó giúp mình thư giãn. Ví dụ, mình xem phim với gia đình ở nhà.";
    await evaluate(`(() => {
      const input = document.getElementById("answer-input");
      input.value = ${JSON.stringify(sampleAnswer)};
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("submit-answer").click();
    })()`);
    await sleep(400);
    const graded = await evaluate(`({
      visible: !document.getElementById("evaluation").hidden,
      grade: document.querySelector("#evaluation .grade-hero h3")?.textContent?.trim() || "",
      score: document.querySelector("#evaluation .grade-score strong")?.textContent?.trim() || "",
      tailored: document.querySelector("#evaluation .tailored-en")?.textContent?.trim() || ""
    })`);
    check(graded.visible && graded.grade.length > 0 && graded.score.length > 0 && graded.tailored.length > 10,
      `${page} 답변 제출 시 등급과 맞춤 답안이 나옵니다`, JSON.stringify(graded));
    const quest = await evaluate(`({
      card: Boolean(document.querySelector("#missions .missions-list")),
      missions: document.querySelectorAll("#missions .mission").length,
      xp: window.SapMissions?.state().xp || 0,
      label: document.querySelector("#missions .missions-eyebrow")?.textContent?.trim() || ""
    })`);
    check(quest.card && quest.missions === 3 && quest.xp > 0 && quest.label === "DAILY QUEST",
      `${page} 오늘의 미션이 표시되고 학습이 XP로 쌓입니다`, JSON.stringify(quest));
    check(pageErrors.length === 0, `${page} 모의고사 시작에서 스크립트 오류가 없습니다`, pageErrors.join(" | "));
    await evaluate(`document.getElementById("tab-scripts").click()`);
    await sleep(300);
    const scripts = await evaluate(`({
      visible: !document.getElementById("scripts").hidden,
      topics: document.querySelectorAll("#script-list .script-card, #scripts .script-card").length,
      vietnamese: document.querySelector("#scripts .script-en")?.textContent?.trim() || ""
    })`);
    await evaluate(`document.getElementById("tab-sentences").click()`);
    await sleep(300);
    const sentences = await evaluate(`({
      visible: !document.getElementById("sentences").hidden,
      text: document.getElementById("sentence-en")?.textContent?.trim() || "",
      korean: document.getElementById("sentence-ko")?.textContent?.trim() || ""
    })`);
    check(scripts.visible && scripts.topics > 0 && scripts.vietnamese.length > 10,
      `${page} 주제별 스크립트 탭이 표시됩니다`, JSON.stringify(scripts));
    check(sentences.visible && sentences.text.length > 5 && sentences.korean.length > 3,
      `${page} 암기 문장 탭이 표시됩니다`, JSON.stringify(sentences));
    check(pageErrors.length === 0, `${page} 탭 전환에서 스크립트 오류가 없습니다`, pageErrors.join(" | "));
  }

  await navigate("vietnamese.html", 600);
  await evaluate(`document.getElementById("tab-course").click()`);
  await sleep(300);
  const course = await evaluate(`({
    visible: !document.getElementById("course").hidden,
    steps: document.querySelectorAll("#course-steps [data-course-step]").length,
    title: document.querySelector("#course-lesson h3")?.textContent?.trim() || "",
    vocab: document.querySelectorAll("#course-lesson .course-vocab-item").length
  })`);
  check(course.visible && course.steps === 7 && course.vocab >= 4,
    "베트남어 기초 과정 7단계가 표시됩니다", JSON.stringify(course));
  await evaluate(`document.querySelector('#course-lesson [data-course-question="0"][data-course-option="2"]')?.click()`);
  await sleep(300);
  const courseQuiz = await evaluate(`({
    feedback: document.querySelector("#course-lesson .course-feedback")?.textContent?.trim() || "",
    correct: Boolean(document.querySelector("#course-lesson .course-option.is-correct"))
  })`);
  check(courseQuiz.correct && courseQuiz.feedback.includes("정답"),
    "기초 과정 확인 문제가 채점됩니다", JSON.stringify(courseQuiz));
  check(pageErrors.length === 0, "기초 과정에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  const notFoundResponse = await fetch(`${base}/no-such-page`, { redirect: "manual" });
  const notFoundHtml = await notFoundResponse.text();
  check(notFoundResponse.status === 404, "없는 주소가 404 상태를 반환합니다", String(notFoundResponse.status));
  check(notFoundHtml.includes("페이지를 찾을 수 없습니다"), "404 페이지 내용이 표시됩니다");

  await navigate("no-such-page", 800);
  const notFoundPage = await evaluate(`({
    title: document.title,
    nav: document.querySelectorAll(".nav-submenu a").length,
    styled: [...document.styleSheets].some((sheet) => (sheet.href || "").includes("style.css"))
  })`);
  check(notFoundPage.title.includes("페이지를 찾을 수 없습니다"), "404 페이지 제목이 표시됩니다");
  check(notFoundPage.nav >= 10, "404 페이지에서 공용 내비게이션이 렌더링됩니다", String(notFoundPage.nav));
  check(notFoundPage.styled, "404 페이지에서 공용 CSS를 불러옵니다");
  check(pageErrors.length === 0, "404 페이지에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  console.log("모바일 화면");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await navigate("index.html", 600);
  const mobile = await evaluate(`({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    skipLink: Boolean(document.querySelector(".skip-link")),
    sidebar: Boolean(document.querySelector(".sidebar")),
    missionsHome: Boolean(document.getElementById("missions-home")) && !document.getElementById("missions-home").hidden,
    missionsText: document.getElementById("missions-home")?.textContent?.includes("오늘의 미션") || false
  })`);
  check(mobile.overflow <= 1, "모바일에 가로 스크롤이 없습니다", String(mobile.overflow));
  check(mobile.skipLink && mobile.sidebar, "모바일에서도 사이드바와 바로가기가 유지됩니다");
  check(mobile.missionsHome && mobile.missionsText, "홈에 오늘의 미션 요약이 표시됩니다", JSON.stringify(mobile));
  await navigate("vietnamese.html", 600);
  const mobileLearning = await evaluate(`({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    missions: document.querySelectorAll("#missions .mission").length
  })`);
  check(mobileLearning.overflow <= 1 && mobileLearning.missions === 3,
    "모바일 학습 페이지에 가로 스크롤이 없고 오늘의 미션이 보입니다", JSON.stringify(mobileLearning));
  await navigate("vehicle.html", 700);
  const mobileVehicle = await evaluate(`({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    form: Boolean(document.getElementById("vehicle-segment-form")),
    submitVisible: Boolean(document.querySelector("#vehicle-segment-form button[type=submit]")?.getClientRects().length)
  })`);
  check(mobileVehicle.overflow <= 1 && mobileVehicle.form && mobileVehicle.submitVisible,
    "모바일 차량 기록에서 입력 양식과 저장 버튼이 보이고 가로 스크롤이 없습니다", JSON.stringify(mobileVehicle));
  check(pageErrors.length === 0, "모바일 차량 기록에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
  check(pageErrors.length === 0, "모바일 홈에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
} catch (error) {
  console.error(error);
  failures.push(error.message);
} finally {
  try {
    await Promise.race([send("Browser.close"), sleep(1500)]);
  } catch {}
  try { socket?.close(); } catch {}
  chrome?.kill();
  try {
    server.closeAllConnections?.();
    server.close();
  } catch {}
  await sleep(300);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}

if (failures.length) {
  console.error(`\n${failures.length}개 스모크 검사가 실패했습니다.`);
  process.exit(1);
}
console.log("\n브라우저 스모크 검사를 모두 통과했습니다.");
