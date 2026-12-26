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
  const googleMapsRequests = [];
  on("Network.requestWillBeSent", (params) => {
    const url = params.request?.url || "";
    if (url.includes("maps.googleapis.com/maps/api/js")) googleMapsRequests.push(url);
  });
  await send("Network.setBlockedURLs", {
    urls: [
      "*://board-backend-nngx.onrender.com/*",
      "*://api.open-meteo.com/*",
      "*://air-quality-api.open-meteo.com/*",
      "*://maps.googleapis.com/*",
      "*://router.project-osrm.org/*",
      "*://nominatim.openstreetmap.org/*",
      "*://tile.openstreetmap.org/*",
      "*://*.tile.openstreetmap.org/*"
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

  const tripNav = await evaluate(`(() => {
    const group = [...document.querySelectorAll(".nav-menu")]
      .find(menu => menu.querySelector("summary")?.textContent.trim() === "출장");
    return {
      items: [...(group?.querySelectorAll(".nav-submenu a") || [])].map(link => ({
        label: link.textContent.trim(),
        href: link.getAttribute("href")
      }))
    };
  })()`);
  const tripItems = Object.fromEntries(tripNav.items.map(item => [item.label, item.href]));
  check(tripNav.items.length === 5
    && tripItems["출퇴근 기록"] === "vehicle.html"
    && tripItems["호텔"] === "hotel.html"
    && tripItems["호텔 주변 지도"] === "nearby.html"
    && tripItems["한·베 말 번역기"] === "learn.html?app=translator"
    && tripItems["한·영 말 번역기"] === "learn.html?app=translator-en",
    "출장 메뉴에 출퇴근 기록·호텔·호텔 주변 지도와 한·베·한·영 말 번역기가 각각 따로 있습니다", JSON.stringify(tripNav));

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
    localStorage.setItem("sap-air-quality-cache-v1", JSON.stringify({
      savedAt: Date.now(),
      items: [
        { name: "천안", pm10: 20, pm25: 10 },
        { name: "하노이", pm10: 35, pm25: 33 },
        { name: "타이응우옌(SEVT)", pm10: 85, pm25: 40 }
      ]
    }));
  })()`);
  await navigate("news.html", 500);
  const weatherPage = await evaluate(`({
    cards: [...document.querySelectorAll("#weather-grid .weather-city")].map(el => el.textContent),
    hanoiHours: document.querySelectorAll("#weather-hanoi-hourly-strip .weather-hour").length,
    hanoiVisible: document.getElementById("weather-hanoi-hourly-strip").closest(".weather-hourly-block").hidden === false,
    oldHourly: Boolean(document.getElementById("weather-hourly-strip")),
    oldDate: Boolean(document.getElementById("weather-current-date")),
    advice: document.getElementById("weather-advice").textContent,
    airCards: [...document.querySelectorAll("#weather-air-grid .weather-air-city")].map(el => el.textContent),
    airText: document.getElementById("weather-air-grid").textContent,
    airHidden: document.getElementById("weather-air-grid").hidden,
    airStatus: document.getElementById("weather-air-status").textContent,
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
  check(weatherPage.airCards.length === 2
    && weatherPage.airCards[0] === "하노이" && weatherPage.airCards[1] === "타이응우옌(SEVT)"
    && !weatherPage.airHidden
    && weatherPage.airText.includes("보통 35㎍/㎥") && weatherPage.airText.includes("보통 33㎍/㎥")
    && weatherPage.airText.includes("나쁨 85㎍/㎥") && weatherPage.airText.includes("나쁨 40㎍/㎥")
    && !weatherPage.airText.includes("천안")
    && weatherPage.airStatus.includes("미세먼지") && weatherPage.airStatus.includes("ICT"),
    "날씨 페이지는 하노이·타이응우옌(SEVT) 미세먼지·초미세먼지 농도와 등급을 표시합니다", JSON.stringify(weatherPage));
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

  await navigate("hotel.html#rooms", 700);
  const hotel = await evaluate(`({
    open: [...document.querySelectorAll("details.hotel-accordion[open]")].map((el) => el.id),
    sections: document.querySelectorAll("details.hotel-accordion").length,
    rooms: document.querySelectorAll("#rooms table.rooms tbody tr").length,
    officialLinks: document.querySelectorAll('.hotel-quick-links a[href^="https://www.shillahotels.com/"]').length,
    nearbyLinks: document.querySelectorAll('.hotel-quick-links a[href="nearby.html"], #travel a[href="nearby.html"]').length,
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(hotel.open.length === 1 && hotel.open[0] === "rooms" && hotel.sections === 9
    && hotel.rooms === 5 && hotel.officialLinks === 5 && hotel.nearbyLinks === 2 && hotel.overflow <= 1,
    "호텔 안내 페이지가 해시의 객실 섹션을 열고 객실 표·공식 링크·주변 지도 링크를 표시합니다", JSON.stringify(hotel));
  check(pageErrors.length === 0, "호텔 안내 페이지에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("nearby.html", 500);
  let nearbyMapState = {};
  for (let attempt = 0; attempt < 170; attempt += 1) {
    nearbyMapState = await evaluate(`({
      mapReady: Boolean(window.L && document.querySelector("#nearby-map.leaflet-container")),
      mapHidden: document.getElementById("nearby-map")?.hidden === true,
      fallbackHidden: document.getElementById("nearby-map-fallback")?.hidden === true,
      pins: document.querySelectorAll("#nearby-map .nearby-pin").length,
      status: document.getElementById("nearby-status")?.textContent || ""
    })`);
    if (nearbyMapState.mapReady || !nearbyMapState.fallbackHidden) break;
    await sleep(100);
  }
  const nearbyInitial = await evaluate(`({
    heading: document.querySelector("h1")?.textContent || "",
    activeNav: [...document.querySelectorAll(".nav-submenu a.active")].map(link => link.textContent.trim()),
    tripOpen: [...document.querySelectorAll(".nav-menu")]
      .find(menu => menu.querySelector("summary")?.textContent.trim() === "출장")?.open === true,
    itemCount: document.querySelectorAll("#nearby-list .nearby-item").length,
    names: [...document.querySelectorAll("#nearby-list .nearby-item")].map(item => ({
      id: item.dataset.id,
      category: item.dataset.category,
      name: item.querySelector("h3")?.textContent || "",
      distance: item.querySelector(".nearby-distance")?.textContent || "",
      hidden: item.hidden
    })),
    filters: [...document.querySelectorAll("#nearby-filters button[data-category]")].map(button => ({
      category: button.dataset.category,
      text: button.textContent.trim(),
      pressed: button.getAttribute("aria-pressed")
    })),
    count: document.getElementById("nearby-count")?.textContent || "",
    sourceLinks: [...document.querySelectorAll(".nearby-sources a")].map(link => link.href),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  const nearbyFilterTexts = Object.fromEntries(nearbyInitial.filters.map(filter => [filter.category, filter.text]));
  check(nearbyInitial.heading.includes("호텔 주변") && nearbyInitial.itemCount === 13
    && JSON.stringify(nearbyInitial.activeNav) === JSON.stringify(["호텔 주변 지도"]) && nearbyInitial.tripOpen
    && nearbyInitial.names[0].id === "doncook-starlake"
    && nearbyInitial.names[0].distance.includes("270m")
    && nearbyInitial.names[1].id === "gs25-ngoai-giao-doan"
    && nearbyInitial.names[1].distance.includes("420m")
    && nearbyInitial.names[2].id === "gs25-ngoai-giao-doan-2"
    && nearbyInitial.names.every(item => !item.hidden)
    && nearbyInitial.filters.length === 6
    && nearbyInitial.filters.every(filter => filter.pressed === String(filter.category === "all"))
    && nearbyFilterTexts.all === "전체 13" && nearbyFilterTexts.convenience === "편의점 3"
    && nearbyFilterTexts.mart === "마트·쇼핑 3" && nearbyFilterTexts.food === "한식·식당 3"
    && nearbyFilterTexts.care === "병원·약국 3" && nearbyFilterTexts.admin === "영사·행정 1"
    && nearbyInitial.count === "전체 13곳"
    && nearbyInitial.sourceLinks.some(href => href.includes("openstreetmap.org"))
    && nearbyInitial.overflow <= 1,
    "호텔 주변 지도 페이지가 출장 메뉴에서 열리고 거리순 시설 13곳과 분류 버튼·출처 링크를 표시합니다",
    JSON.stringify(nearbyInitial));
  if (nearbyMapState.mapReady) {
    check(nearbyMapState.pins === 14 && nearbyMapState.fallbackHidden && !nearbyMapState.mapHidden
      && nearbyMapState.status.includes("전체 13곳을 지도에 표시"),
      "주변 지도에 호텔과 시설 13곳 마커가 표시되고 상태를 안내합니다", JSON.stringify(nearbyMapState));

    const nearbyWheel = await evaluate(`(async () => {
      const map = document.getElementById("nearby-map");
      const hint = document.getElementById("nearby-map-hint");
      const rect = map.getBoundingClientRect();
      const point = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
      const before = {
        zoom: map.dataset.zoom,
        wheel: map.dataset.wheelZoom,
        hintVisible: Boolean(hint && hint.getClientRects().length > 0)
      };
      const ignored = new WheelEvent("wheel", { deltaY: -120, bubbles: true, cancelable: true, ...point });
      map.dispatchEvent(ignored);
      map.click();
      const active = {
        wheel: map.dataset.wheelZoom,
        activeClass: map.classList.contains("is-wheel-zoom"),
        hintEmphasized: hint ? hint.matches(".nearby-map.is-wheel-zoom ~ .nearby-map-hint") : false
      };
      map.dispatchEvent(new WheelEvent("wheel", { deltaY: -180, bubbles: true, cancelable: true, ...point }));
      await new Promise(resolve => setTimeout(resolve, 800));
      const zoomedIn = map.dataset.zoom;
      map.dispatchEvent(new WheelEvent("wheel", { deltaY: 180, bubbles: true, cancelable: true, ...point }));
      await new Promise(resolve => setTimeout(resolve, 800));
      const zoomedOut = map.dataset.zoom;
      map.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
      const afterLeave = {
        wheel: map.dataset.wheelZoom,
        activeClass: map.classList.contains("is-wheel-zoom")
      };
      return { before, ignoredPrevented: ignored.defaultPrevented, active, zoomedIn, zoomedOut, afterLeave };
    })()`);
    check(Number.isFinite(Number(nearbyWheel.before.zoom)) && nearbyWheel.before.wheel === "off" && nearbyWheel.before.hintVisible
      && !nearbyWheel.ignoredPrevented
      && nearbyWheel.active.wheel === "on" && nearbyWheel.active.activeClass && nearbyWheel.active.hintEmphasized
      && nearbyWheel.zoomedIn === String(Number(nearbyWheel.before.zoom) + 1)
      && nearbyWheel.zoomedOut === nearbyWheel.before.zoom
      && nearbyWheel.afterLeave.wheel === "off" && !nearbyWheel.afterLeave.activeClass,
      "지도를 클릭한 뒤 마우스 휠로 확대·축소하고 지도 밖으로 마우스가 나가면 휠 줌을 끕니다", JSON.stringify(nearbyWheel));
  } else {
    const fallbackHintHidden = await evaluate(`document.getElementById("nearby-map-hint")?.hidden === true`);
    check(nearbyMapState.mapHidden && !nearbyMapState.fallbackHidden && nearbyMapState.status.length > 0
      && fallbackHintHidden,
      "지도 스크립트를 불러오지 못하면 목록과 외부 지도 링크 안내를 표시하고 휠 줌 안내를 숨깁니다", JSON.stringify(nearbyMapState));
  }
  await evaluate(`document.querySelector('#nearby-filters button[data-category="convenience"]').click()`);
  const nearbyConvenience = await evaluate(`({
    visible: [...document.querySelectorAll("#nearby-list .nearby-item")].filter(item => !item.hidden).map(item => item.dataset.id),
    pressed: [...document.querySelectorAll('#nearby-filters button[aria-pressed="true"]')].map(button => button.dataset.category),
    count: document.getElementById("nearby-count")?.textContent || "",
    status: document.getElementById("nearby-status")?.textContent || "",
    pins: document.querySelectorAll("#nearby-map .nearby-pin").length,
    mapReady: Boolean(document.querySelector("#nearby-map.leaflet-container"))
  })`);
  check(nearbyConvenience.visible.length === 3
    && nearbyConvenience.visible.every(id => id.startsWith("gs25-"))
    && nearbyConvenience.pressed.length === 1 && nearbyConvenience.pressed[0] === "convenience"
    && nearbyConvenience.count === "편의점 3곳"
    && (!nearbyConvenience.mapReady
      ? nearbyConvenience.pins === 0
      : nearbyConvenience.pins === 4 && nearbyConvenience.status.includes("편의점 3곳을 지도에 표시")),
    "분류 버튼을 누르면 목록과 지도 마커를 함께 거릅니다", JSON.stringify(nearbyConvenience));
  await evaluate(`document.querySelector('#nearby-filters button[data-category="all"]').click()`);
  const nearbyPopup = await evaluate(`(async () => {
    document.querySelector('#nearby-list button[data-focus="lotte-mall-west-lake"]').click();
    await new Promise(resolve => setTimeout(resolve, 350));
    const popup = document.querySelector("#nearby-map .leaflet-popup .nearby-popup");
    return {
      mapReady: Boolean(document.querySelector("#nearby-map.leaflet-container")),
      active: document.querySelector("#nearby-list .nearby-item.is-active")?.dataset.id || "",
      popupText: popup?.textContent || "",
      directions: [...(popup?.querySelectorAll("a") || [])].some(link => link.href.includes("google.com/maps/dir")),
      osm: [...(popup?.querySelectorAll("a") || [])].some(link => link.href.includes("openstreetmap.org")),
      status: document.getElementById("nearby-status")?.textContent || ""
    };
  })()`);
  if (nearbyPopup.mapReady) {
    check(nearbyPopup.active === "lotte-mall-west-lake"
      && nearbyPopup.popupText.includes("롯데몰 웨스트레이크 하노이")
      && nearbyPopup.popupText.includes("롯데마트")
      && nearbyPopup.directions && nearbyPopup.osm,
      "목록의 지도에서 보기를 누르면 해당 마커 팝업과 길찾기 링크를 엽니다", JSON.stringify(nearbyPopup));
  } else {
    check(nearbyPopup.active === "" && nearbyPopup.status.includes("지도를 아직 불러오지 못했습니다"),
      "지도가 없을 때 지도에서 보기는 목록의 외부 지도 링크를 안내합니다", JSON.stringify(nearbyPopup));
  }
  check(pageErrors.length === 0, "호텔 주변 지도 페이지에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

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
    standalone: document.body.classList.contains("app-standalone"),
    inputLanguage: Boolean(document.getElementById("translator-input-language")),
    memory: Boolean(document.getElementById("translator-memory-form")),
    photo: Boolean(document.getElementById("translator-photo-button")),
    activeNav: [...document.querySelectorAll(".nav-submenu a.active")].map(link => link.textContent.trim()),
    tripOpen: [...document.querySelectorAll(".nav-menu")]
      .find(menu => menu.querySelector("summary")?.textContent.trim() === "출장")?.open === true,
    appEntries: [...document.querySelectorAll("#app-menu [data-app]")].map(button => button.dataset.app)
  })`);
  check(translatorReady.visible && translatorReady.standalone && translatorReady.inputLanguage && translatorReady.memory && !translatorReady.photo
    && JSON.stringify(translatorReady.activeNav) === JSON.stringify(["한·베 말 번역기"])
    && translatorReady.tripOpen
    && translatorReady.appEntries.length === 10
    && !translatorReady.appEntries.includes("translator")
    && !translatorReady.appEntries.includes("translator-en"),
    "출장 메뉴에서 한·베 말 번역기를 바로 열면 번역기와 메뉴가 활성 표시되고 앱 제작 목록에서는 빠집니다", JSON.stringify(translatorReady));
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
    standalone: document.body.classList.contains("app-standalone"),
    input: Boolean(document.getElementById("translator-en-input")),
    activeNav: [...document.querySelectorAll(".nav-submenu a.active")].map(link => link.textContent.trim()),
    tripOpen: [...document.querySelectorAll(".nav-menu")]
      .find(menu => menu.querySelector("summary")?.textContent.trim() === "출장")?.open === true,
    menuVisible: !document.getElementById("app-menu").hidden
  })`);
  check(translatorEnReady.visible && translatorEnReady.standalone && translatorEnReady.input
    && JSON.stringify(translatorEnReady.activeNav) === JSON.stringify(["한·영 말 번역기"])
    && translatorEnReady.tripOpen && !translatorEnReady.menuVisible,
    "출장 메뉴에서 한·영 말 번역기를 바로 열면 번역기와 메뉴가 활성 표시됩니다", JSON.stringify(translatorEnReady));
  check(pageErrors.length === 0, "한·영 번역기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("learn.html", 500);
  const learnMenu = await evaluate(`({
    menuVisible: !document.getElementById("app-menu").hidden,
    apps: [...document.querySelectorAll("#app-menu [data-app]")].map(button => button.dataset.app),
    activeNav: [...document.querySelectorAll(".nav-submenu a.active")].map(link => link.textContent.trim())
  })`);
  check(learnMenu.menuVisible && learnMenu.apps.length === 10
    && !learnMenu.apps.includes("translator") && !learnMenu.apps.includes("translator-en")
    && JSON.stringify(learnMenu.activeNav) === JSON.stringify(["앱"]),
    "앱 제작 페이지에는 번역기 항목이 빠지고 제작 메뉴의 앱만 활성 표시됩니다", JSON.stringify(learnMenu));

  await navigate("vehicle.html", 700);
  const vehicleReady = await evaluate(`({
    heading: document.querySelector("h1")?.textContent || "",
    fields: ["vehicle-from", "vehicle-start-time", "vehicle-to", "vehicle-end-time", "vehicle-distance", "vehicle-end-auto"].every(id => Boolean(document.getElementById(id))),
    map: Boolean(document.getElementById("vehicle-map")),
    mapPanel: Boolean(document.getElementById("vehicle-map-panel")),
    mapToggle: document.getElementById("vehicle-map-toggle")?.textContent.trim() || "",
    mapCollapsed: document.getElementById("vehicle-map-panel")?.hidden === true
      && document.getElementById("vehicle-map-toggle")?.getAttribute("aria-expanded") === "false"
      && !document.querySelector("#vehicle-map.leaflet-container"),
    monthPanel: Boolean(document.getElementById("vehicle-monthly-panel")),
    monthToggle: document.getElementById("vehicle-monthly-toggle")?.textContent.trim() || "",
    monthCollapsed: document.getElementById("vehicle-monthly-panel")?.hidden === true
      && document.getElementById("vehicle-monthly-toggle")?.getAttribute("aria-expanded") === "false"
      && document.getElementById("vehicle-month")?.getClientRects().length === 0,
    routeStatus: Boolean(document.getElementById("vehicle-route-status")),
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "",
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(vehicleReady.heading.includes("차량 이동 기록") && vehicleReady.fields && vehicleReady.map && vehicleReady.mapPanel
    && vehicleReady.mapToggle === "지도" && vehicleReady.mapCollapsed && vehicleReady.monthPanel
    && vehicleReady.monthToggle === "월별 요약" && vehicleReady.monthCollapsed && vehicleReady.routeStatus
    && vehicleReady.manifest.includes("manifest-vehicle"),
    "차량 기록 페이지에 간소화 항목과 지도·월별 요약 버튼, 자동 계산 영역, 전용 앱 매니페스트가 있습니다", JSON.stringify(vehicleReady));
  check(vehicleReady.overflow <= 1, "차량 기록 페이지에 가로 스크롤이 없습니다", String(vehicleReady.overflow));
  await evaluate(`document.getElementById("vehicle-monthly-toggle").click()`);
  const vehicleMonthShown = await evaluate(`({
    hidden: document.getElementById("vehicle-monthly-panel").hidden,
    expanded: document.getElementById("vehicle-monthly-toggle").getAttribute("aria-expanded"),
    inputVisible: document.getElementById("vehicle-month").getClientRects().length > 0
  })`);
  await evaluate(`document.getElementById("vehicle-monthly-toggle").click()`);
  const vehicleMonthCollapsed = await evaluate(`({
    hidden: document.getElementById("vehicle-monthly-panel").hidden,
    expanded: document.getElementById("vehicle-monthly-toggle").getAttribute("aria-expanded")
  })`);
  check(!vehicleMonthShown.hidden && vehicleMonthShown.expanded === "true" && vehicleMonthShown.inputVisible
    && vehicleMonthCollapsed.hidden && vehicleMonthCollapsed.expanded === "false",
    "월별 요약 버튼을 누르면 숨겨 두었던 월별 요약을 펼치고 다시 누르면 접습니다",
    JSON.stringify({ shown: vehicleMonthShown, collapsed: vehicleMonthCollapsed }));
  await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
  const vehicleMapShown = await evaluate(`({
    hidden: document.getElementById("vehicle-map-panel").hidden,
    expanded: document.getElementById("vehicle-map-toggle").getAttribute("aria-expanded"),
    height: document.getElementById("vehicle-map").getBoundingClientRect().height
  })`);
  check(!vehicleMapShown.hidden && vehicleMapShown.expanded === "true" && vehicleMapShown.height > 100,
    "지도 버튼을 누르면 숨겨 두었던 지도 영역이 펼쳐집니다", JSON.stringify(vehicleMapShown));

  let vehicleMapReady = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const state = await evaluate(`({
      ready: Boolean(window.L && !document.getElementById("vehicle-map-pick-from").disabled && document.querySelector("#vehicle-map.leaflet-container")),
      unavailable: document.getElementById("vehicle-map").classList.contains("is-unavailable")
    })`);
    if (state.ready) { vehicleMapReady = true; break; }
    if (state.unavailable) break;
    await sleep(100);
  }
  if (vehicleMapReady) {
    await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
    const vehicleMapCollapsedAgain = await evaluate(`({
      hidden: document.getElementById("vehicle-map-panel").hidden,
      expanded: document.getElementById("vehicle-map-toggle").getAttribute("aria-expanded"),
      height: document.getElementById("vehicle-map").getBoundingClientRect().height
    })`);
    await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
    const vehicleMapReopened = await evaluate(`({
      hidden: document.getElementById("vehicle-map-panel").hidden,
      expanded: document.getElementById("vehicle-map-toggle").getAttribute("aria-expanded"),
      height: document.getElementById("vehicle-map").getBoundingClientRect().height,
      ready: Boolean(document.querySelector("#vehicle-map.leaflet-container")) && !document.getElementById("vehicle-map-pick-from").disabled
    })`);
    check(vehicleMapCollapsedAgain.hidden && vehicleMapCollapsedAgain.expanded === "false"
      && vehicleMapCollapsedAgain.height === 0 && !vehicleMapReopened.hidden
      && vehicleMapReopened.expanded === "true" && vehicleMapReopened.height > 100 && vehicleMapReopened.ready,
      "지도 버튼을 다시 누르면 지도를 접고, 펼치면 기존 지도를 유지합니다",
      JSON.stringify({ collapsed: vehicleMapCollapsedAgain, reopened: vehicleMapReopened }));
    await evaluate(`(() => {
      window.__vehicleRealFetch = window.fetch.bind(window);
      window.__vehicleFetchCalls = { nominatim: 0, osrm: 0 };
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input?.url || "";
        if (url.includes("nominatim.openstreetmap.org/reverse")) {
          const call = window.__vehicleFetchCalls.nominatim++;
          const data = call === 0
            ? { name: "Hoan Kiem Lake", address: { road: "Đinh Tiên Hoàng", suburb: "Hàng Trống" } }
            : { name: "Hanoi Opera House", address: { road: "Tràng Tiền", suburb: "Phan Chu Trinh" } };
          return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } }));
        }
        if (url.includes("router.project-osrm.org")) {
          window.__vehicleFetchCalls.osrm += 1;
          const match = /driving\\/([\\d.]+),([\\d.]+);([\\d.]+),([\\d.]+)/.exec(url);
          const first = [Number(match?.[1]), Number(match?.[2])];
          const second = [Number(match?.[3]), Number(match?.[4])];
          const mid = [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2];
          return Promise.resolve(new Response(JSON.stringify({
            code: "Ok",
            routes: [{ distance: 12345.6, duration: 1234.5, geometry: { type: "LineString", coordinates: [first, mid, second] } }]
          }), { status: 200, headers: { "Content-Type": "application/json" } }));
        }
        return window.__vehicleRealFetch(input, init);
      };
      const start = document.getElementById("vehicle-start-time");
      start.value = "08:00";
      start.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("vehicle-map-pick-from").click();
      document.getElementById("vehicle-map").scrollIntoView({ block: "center" });
    })()`);
    const mapRect = await evaluate(`(() => {
      const rect = document.getElementById("vehicle-map").getBoundingClientRect();
      return { x: rect.left + rect.width * 0.42, y: rect.top + rect.height * 0.5, left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: mapRect.x, y: mapRect.y, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: mapRect.x, y: mapRect.y, button: "left", buttons: 1, clickCount: 1 });
    let vehicleMapFirstPick = {};
    for (let attempt = 0; attempt < 40; attempt += 1) {
      vehicleMapFirstPick = await evaluate(`({
        from: document.getElementById("vehicle-from").value,
        toPressed: document.getElementById("vehicle-map-pick-to").getAttribute("aria-pressed"),
        pins: document.querySelectorAll(".vehicle-pin-from").length
      })`);
      if (vehicleMapFirstPick.from === "Hoan Kiem Lake, Đinh Tiên Hoàng") break;
      await sleep(100);
    }
    const secondX = mapRect.left + mapRect.width * 0.64;
    const secondY = mapRect.top + mapRect.height * 0.58;
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: secondX, y: secondY, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: secondX, y: secondY, button: "left", buttons: 1, clickCount: 1 });
    let vehicleMapPicked = {};
    for (let attempt = 0; attempt < 50; attempt += 1) {
      vehicleMapPicked = await evaluate(`(() => {
        const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
        return {
          from: document.getElementById("vehicle-from").value,
          to: document.getElementById("vehicle-to").value,
          startTime: document.getElementById("vehicle-start-time").value,
          endTime: document.getElementById("vehicle-end-time").value,
          distance: document.getElementById("vehicle-distance").value,
          autoEnd: document.getElementById("vehicle-end-auto").checked,
          status: document.getElementById("vehicle-route-status").textContent,
          hint: document.getElementById("vehicle-map-hint").textContent,
          fromPins: document.querySelectorAll(".vehicle-pin-from").length,
          toPins: document.querySelectorAll(".vehicle-pin-to").length,
          routePaths: document.querySelectorAll("#vehicle-map .leaflet-overlay-pane path").length,
          placeKeys: Object.keys(places),
          fromCoord: places["hoan kiem lake, đinh tiên hoàng"],
          toCoord: places["hanoi opera house, tràng tiền"],
          tempKeys: Object.keys(places).filter(key => /^(지도 선택 위치|현재 위치) \\(/.test(key)),
          calls: window.__vehicleFetchCalls
        };
      })()`);
      if (vehicleMapPicked.to === "Hanoi Opera House, Tràng Tiền" && vehicleMapPicked.distance === "12.3"
        && vehicleMapPicked.status.includes("도로 경로 OSRM")) break;
      await sleep(100);
    }
    check(vehicleMapFirstPick.from === "Hoan Kiem Lake, Đinh Tiên Hoàng" && vehicleMapFirstPick.toPressed === "true"
      && vehicleMapFirstPick.pins === 1 && vehicleMapPicked.to === "Hanoi Opera House, Tràng Tiền"
      && vehicleMapPicked.startTime === "08:00" && vehicleMapPicked.endTime === "08:21" && vehicleMapPicked.distance === "12.3"
      && vehicleMapPicked.autoEnd && vehicleMapPicked.status.includes("도로 경로 OSRM")
      && vehicleMapPicked.status.includes("12.3 km") && vehicleMapPicked.status.includes("약 21분")
      && vehicleMapPicked.fromPins === 1 && vehicleMapPicked.toPins === 1 && vehicleMapPicked.routePaths >= 1
      && vehicleMapPicked.calls.nominatim === 2 && vehicleMapPicked.calls.osrm >= 1,
      "지도에서 출발·도착 위치를 고르면 지명·좌표·도로 경로를 저장하고 거리와 도착 시간을 자동 계산합니다",
      JSON.stringify({ first: vehicleMapFirstPick, picked: vehicleMapPicked }));
    check(vehicleMapPicked.fromCoord && vehicleMapPicked.toCoord
      && Number.isFinite(vehicleMapPicked.fromCoord.lat) && Number.isFinite(vehicleMapPicked.fromCoord.lon)
      && Number.isFinite(vehicleMapPicked.toCoord.lat) && Number.isFinite(vehicleMapPicked.toCoord.lon)
      && vehicleMapPicked.tempKeys.length === 0
      && vehicleMapPicked.placeKeys.includes("hoan kiem lake, đinh tiên hoàng")
      && vehicleMapPicked.placeKeys.includes("hanoi opera house, tràng tiền"),
      "지도에서 고른 위치 좌표를 저장하고 임시 좌표 이름을 남기지 않습니다", JSON.stringify(vehicleMapPicked));
    await evaluate(`(() => {
      if (window.__vehicleRealFetch) window.fetch = window.__vehicleRealFetch;
      delete window.__vehicleRealFetch;
      delete window.__vehicleFetchCalls;
    })()`);
  } else {
    console.log("  skip - Leaflet CDN을 불러오지 못해 지도 클릭 시나리오를 건너뜁니다.");
  }

  await evaluate(`(() => {
    window.__vehicleSearchRealFetch = window.fetch.bind(window);
    window.__vehicleSearchCalls = [];
    window.__vehicleSearchRequests = [];
    window.__vehicleGoogleRequests = [];
    window.__vehicleSearchOsmMode = "ok";
    window.__vehicleGoogleMode = "ok";
    window.__vehicleGooglePlaces = [];
    window.__vehicleGoogleDeferred = [];
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input?.url || "";
      if (url.includes("places.googleapis.com/v1/places:searchText")) {
        const headers = {};
        new Headers(init?.headers || {}).forEach((value, key) => { headers[key] = value; });
        let body = null;
        try { body = JSON.parse(init?.body || "{}"); } catch {}
        window.__vehicleGoogleRequests.push({ url, method: init?.method || "GET", headers, body });
        if (window.__vehicleGoogleMode === "error") {
          return Promise.resolve(new Response(JSON.stringify({ error: { code: 400, message: "API key not valid" } }), { status: 400, headers: { "Content-Type": "application/json" } }));
        }
        const places = typeof window.__vehicleGooglePlaces === "function"
          ? window.__vehicleGooglePlaces(body)
          : window.__vehicleGooglePlaces;
        if (window.__vehicleGoogleMode === "deferred") {
          return new Promise(resolvePromise => {
            window.__vehicleGoogleDeferred.push(() => {
              resolvePromise(new Response(JSON.stringify({ places: places || [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
            });
          });
        }
        return Promise.resolve(new Response(JSON.stringify({ places: places || [] }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      if (url.includes("nominatim.openstreetmap.org/search")) {
        const parsed = new URL(url);
        const query = parsed.searchParams.get("q") || "";
        window.__vehicleSearchCalls.push(query);
        window.__vehicleSearchRequests.push({ q: query, params: Object.fromEntries(parsed.searchParams.entries()) });
        if (window.__vehicleSearchOsmMode === "error") {
          return Promise.resolve(new Response(JSON.stringify({ error: "unavailable" }), { status: 500, headers: { "Content-Type": "application/json" } }));
        }
        const json = data => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } }));
        if (query === "Văn Miếu") return json([]);
        if (query === "Temple of Literature") {
          return json([{ lat: "21.0275", lon: "105.8355", name: "Văn Miếu", display_name: "Văn Miếu, Phố Quốc Tử Giám, Hà Nội, Việt Nam", address: { road: "Phố Quốc Tử Giám", suburb: "Văn Miếu" } }]);
        }
        if (query.toLowerCase().includes("cathedral")) {
          return json([{ lat: "21.02858", lon: "105.85247", name: "성 요셉 성당", display_name: "성 요셉 성당, Phố Nhà Thờ, Phường Hàng Trống, Quận Hoàn Kiếm, Hà Nội, Việt Nam", address: { road: "Phố Nhà Thờ", suburb: "Hàng Trống" } }]);
        }
        if (query.toLowerCase().includes("airport")) {
          return json([{ lat: "21.2212", lon: "105.8072", name: "노이바이국제공항", display_name: "노이바이국제공항, Võ Văn Kiệt, Nội Bài, Hà Nội, Việt Nam", address: { road: "Võ Văn Kiệt", suburb: "Nội Bài" } }]);
        }
        const data = query.includes("Nhà thờ")
          ? [
              { lat: "21.02858", lon: "105.85247", name: "Nhà thờ Lớn Hà Nội", display_name: "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ, Phường Hàng Trống, Quận Hoàn Kiếm, Hà Nội, Việt Nam", address: { road: "Phố Nhà Thờ", suburb: "Hàng Trống" } },
              { lat: "21.0362", lon: "105.8346", name: "Lăng Chủ tịch Hồ Chí Minh", display_name: "Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập, Quận Ba Đình, Hà Nội, Việt Nam", address: { road: "Phố Độc Lập", suburb: "Đội Cấn" } }
            ]
          : [
              { lat: "21.0362", lon: "105.8346", name: "Lăng Chủ tịch Hồ Chí Minh", display_name: "Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập, Quận Ba Đình, Hà Nội, Việt Nam", address: { road: "Phố Độc Lập", suburb: "Đội Cấn" } }
            ];
        return json(data);
      }
      if (url.includes("nominatim.openstreetmap.org/reverse")) {
        return Promise.resolve(new Response(JSON.stringify({
          name: "Cầu Rồng",
          address: { road: "Phạm Văn Đồng", suburb: "An Hải" }
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      if (url.includes("router.project-osrm.org")) {
        window.__vehicleSearchCalls.push("osrm");
        return Promise.resolve(new Response(JSON.stringify({
          code: "Ok",
          routes: [{ distance: 4321, duration: 600, geometry: { type: "LineString", coordinates: [[105.85247, 21.02858], [105.8346, 21.0362]] } }]
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      return window.__vehicleSearchRealFetch(input, init);
    };
    const date = document.getElementById("vehicle-date");
    date.value = "2001-01-04";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    const start = document.getElementById("vehicle-start-time");
    start.value = "08:00";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    const from = document.getElementById("vehicle-from");
    from.focus();
    from.value = "Nhà thờ";
    from.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleSearchFrom = {};
  for (let attempt = 0; attempt < 60; attempt += 1) {
    vehicleSearchFrom = await evaluate(`(() => {
      const panel = document.getElementById("vehicle-from-suggest-panel");
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      const input = document.getElementById("vehicle-from");
      return {
        input: input.value,
        expanded: input.getAttribute("aria-expanded"),
        panelHidden: panel.hidden,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        metas: options.map(option => option.querySelector(".vehicle-suggestion-meta")?.textContent || ""),
        note: document.getElementById("vehicle-from-search-note").textContent,
        distance: document.getElementById("vehicle-distance").value,
        queries: window.__vehicleSearchCalls.filter(item => item !== "osrm")
      };
    })()`);
    if (vehicleSearchFrom.names.length >= 2) break;
    await sleep(100);
  }
  check(vehicleSearchFrom.input === "Nhà thờ" && vehicleSearchFrom.panelHidden === false
    && vehicleSearchFrom.expanded === "true" && vehicleSearchFrom.names[0] === "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"
    && vehicleSearchFrom.names[1] === "Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập"
    && vehicleSearchFrom.metas[0].includes("지도 검색")
    && vehicleSearchFrom.metas[0].includes("Phường Hàng Trống")
    && vehicleSearchFrom.note.includes("검색 결과를 선택하면") && vehicleSearchFrom.distance === ""
    && vehicleSearchFrom.queries.includes("Nhà thờ"),
    "장소 이름을 입력하면 검색 결과를 목록으로 보여 주고 선택하기 전에는 입력값과 좌표를 바꾸지 않습니다", JSON.stringify(vehicleSearchFrom));

  const vehicleSearchKeys = await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    const press = key => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    press("ArrowDown");
    const first = input.getAttribute("aria-activedescendant");
    press("ArrowDown");
    const second = input.getAttribute("aria-activedescendant");
    press("ArrowUp");
    const back = input.getAttribute("aria-activedescendant");
    press("Enter");
    const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
    return {
      first, second, back,
      input: input.value,
      expanded: input.getAttribute("aria-expanded"),
      panelHidden: document.getElementById("vehicle-from-suggest-panel").hidden,
      active: input.getAttribute("aria-activedescendant"),
      coord: places["nhà thờ lớn hà nội, phố nhà thờ"] || null,
      locations: JSON.parse(localStorage.getItem("sap-vietnam-vehicle-locations-v1") || "[]")
    };
  })()`);
  check(vehicleSearchKeys.first === "vehicle-from-suggestion-0" && vehicleSearchKeys.second === "vehicle-from-suggestion-1"
    && vehicleSearchKeys.back === "vehicle-from-suggestion-0"
    && vehicleSearchKeys.input === "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"
    && vehicleSearchKeys.panelHidden && vehicleSearchKeys.expanded === "false" && vehicleSearchKeys.active === null
    && vehicleSearchKeys.coord?.lat === 21.02858 && vehicleSearchKeys.coord?.lon === 105.85247
    && vehicleSearchKeys.locations.includes("Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"),
    "검색 결과를 방향키로 이동하고 Enter로 선택하면 위치 이름·좌표를 저장합니다", JSON.stringify(vehicleSearchKeys));

  await evaluate(`(() => {
    const to = document.getElementById("vehicle-to");
    to.focus();
    to.value = "Lăng";
    to.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleSearchTo = {};
  for (let attempt = 0; attempt < 60; attempt += 1) {
    vehicleSearchTo = await evaluate(`(() => {
      const panel = document.getElementById("vehicle-to-suggest-panel");
      const options = [...document.querySelectorAll("#vehicle-to-suggestions .vehicle-suggestion")];
      let layerOk = false;
      if (options.length) {
        options[0].scrollIntoView({ block: "center" });
        const rect = options[0].getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 14));
        layerOk = Boolean(hit && options[0].contains(hit));
      }
      return {
        input: document.getElementById("vehicle-to").value,
        panelHidden: panel.hidden,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        metas: options.map(option => option.querySelector(".vehicle-suggestion-meta")?.textContent || ""),
        note: document.getElementById("vehicle-to-search-note").textContent,
        layerOk,
        queries: window.__vehicleSearchCalls.filter(item => item !== "osrm")
      };
    })()`);
    if (vehicleSearchTo.names.length >= 1) break;
    await sleep(100);
  }
  check(vehicleSearchTo.names[0] === "Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập" && !vehicleSearchTo.panelHidden
    && vehicleSearchTo.metas[0].includes("지도 검색") && vehicleSearchTo.metas[0].includes("Quận Ba Đình")
    && vehicleSearchTo.note.includes("검색 결과를 선택하면") && vehicleSearchTo.layerOk
    && vehicleSearchTo.queries.length >= 2,
    "두 번째 위치 검색 결과도 입력칸 아래 목록에 표시되고 다른 요소에 가려지지 않습니다", JSON.stringify(vehicleSearchTo));

  await evaluate(`document.querySelector("#vehicle-to-suggestions .vehicle-suggestion")?.click()`);
  let vehicleSearchPicked = {};
  for (let attempt = 0; attempt < 50; attempt += 1) {
    vehicleSearchPicked = await evaluate(`(() => {
      const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
      return {
        from: document.getElementById("vehicle-from").value,
        to: document.getElementById("vehicle-to").value,
        startTime: document.getElementById("vehicle-start-time").value,
        endTime: document.getElementById("vehicle-end-time").value,
        distance: document.getElementById("vehicle-distance").value,
        autoEnd: document.getElementById("vehicle-end-auto").checked,
        status: document.getElementById("vehicle-route-status").textContent,
        panelHidden: document.getElementById("vehicle-to-suggest-panel").hidden,
        expanded: document.getElementById("vehicle-to").getAttribute("aria-expanded"),
        toCoord: places["lăng chủ tịch hồ chí minh, phố độc lập"] || null,
        locations: JSON.parse(localStorage.getItem("sap-vietnam-vehicle-locations-v1") || "[]"),
        options: [...document.querySelectorAll("#vehicle-place-options option")].map(option => option.value),
        osrmCalls: window.__vehicleSearchCalls.filter(item => item === "osrm").length
      };
    })()`);
    if (vehicleSearchPicked.distance === "4.3" && vehicleSearchPicked.status.includes("도로 경로 OSRM")) break;
    await sleep(100);
  }
  check(vehicleSearchPicked.from === "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"
    && vehicleSearchPicked.to === "Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập"
    && vehicleSearchPicked.startTime === "08:00" && vehicleSearchPicked.endTime === "08:10"
    && vehicleSearchPicked.distance === "4.3" && vehicleSearchPicked.autoEnd
    && vehicleSearchPicked.status.includes("도로 경로 OSRM") && vehicleSearchPicked.status.includes("4.3 km")
    && vehicleSearchPicked.status.includes("약 10분") && vehicleSearchPicked.panelHidden
    && vehicleSearchPicked.expanded === "false"
    && vehicleSearchPicked.toCoord?.lat === 21.0362 && vehicleSearchPicked.toCoord?.lon === 105.8346
    && vehicleSearchPicked.locations.includes("Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập")
    && vehicleSearchPicked.options.includes("Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập")
    && vehicleSearchPicked.osrmCalls >= 1,
    "검색 결과를 선택하면 좌표를 저장하고 도로 경로로 거리와 도착 시간을 자동 계산합니다", JSON.stringify(vehicleSearchPicked));

  const vehicleSearchGoogleLinks = await evaluate(`(() => {
    const container = document.getElementById("vehicle-google-map-links");
    const from = document.getElementById("vehicle-from-google-coord-link");
    const to = document.getElementById("vehicle-to-google-coord-link");
    const directions = document.getElementById("vehicle-google-directions-link");
    return {
      containerHidden: container.hidden,
      fromHidden: from.hidden, fromHref: from.href, fromTitle: from.title,
      toHidden: to.hidden, toHref: to.href, toTitle: to.title,
      directionsHidden: directions.hidden, directionsHref: directions.href, directionsTitle: directions.title
    };
  })()`);
  check(!vehicleSearchGoogleLinks.containerHidden && !vehicleSearchGoogleLinks.fromHidden
    && vehicleSearchGoogleLinks.fromHref === "https://www.google.com/maps/search/?api=1&query=21.028580%2C105.852470"
    && vehicleSearchGoogleLinks.fromTitle === "출발 위치: Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"
    && !vehicleSearchGoogleLinks.toHidden
    && vehicleSearchGoogleLinks.toHref === "https://www.google.com/maps/search/?api=1&query=21.036200%2C105.834600"
    && vehicleSearchGoogleLinks.toTitle === "도착 위치: Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập"
    && !vehicleSearchGoogleLinks.directionsHidden
    && vehicleSearchGoogleLinks.directionsHref === "https://www.google.com/maps/dir/?api=1&origin=21.028580%2C105.852470&destination=21.036200%2C105.834600&travelmode=driving"
    && vehicleSearchGoogleLinks.directionsTitle === "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ → Lăng Chủ tịch Hồ Chí Minh, Phố Độc Lập",
    "선택한 출발·도착 좌표의 Google 지도 확인·길찾기 링크를 API 키 없이 표시합니다",
    JSON.stringify(vehicleSearchGoogleLinks));

  const vehicleSearchRequestParams = await evaluate(`(() => {
    const requests = window.__vehicleSearchRequests || [];
    return {
      church: requests.find(item => item.q === "Nhà thờ") || null,
      lang: requests.find(item => item.q === "Lăng") || null
    };
  })()`);
  check(vehicleSearchRequestParams.church?.params?.countrycodes === "vn"
    && vehicleSearchRequestParams.church?.params?.dedupe === "1"
    && vehicleSearchRequestParams.church?.params?.bounded === "0"
    && vehicleSearchRequestParams.church?.params?.viewbox === "102.1,23.5,109.6,8.3"
    && vehicleSearchRequestParams.lang?.params?.countrycodes === "vn",
    "장소 검색은 베트남 전역으로 제한하고 국가 필터와 중복 제거를 적용합니다", JSON.stringify(vehicleSearchRequestParams));

  await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    input.focus();
    input.value = "하노이 대성당";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleKoreanSearch = {};
  for (let attempt = 0; attempt < 80; attempt += 1) {
    vehicleKoreanSearch = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        note: document.getElementById("vehicle-from-search-note").textContent,
        request: (window.__vehicleSearchRequests || []).find(item => item.q === "Hà Nội cathedral") || null
      };
    })()`);
    if (vehicleKoreanSearch.names.length && vehicleKoreanSearch.request) break;
    await sleep(100);
  }
  check(vehicleKoreanSearch.names[0]?.startsWith("성 요셉 성당")
    && vehicleKoreanSearch.request?.params?.countrycodes === "vn"
    && vehicleKoreanSearch.request?.params?.dedupe === "1"
    && vehicleKoreanSearch.request?.params?.viewbox === "105.28,21.39,106.02,20.56"
    && vehicleKoreanSearch.note.includes("검색 결과를 선택하면"),
    "한국어 장소 이름을 베트남어·영어 검색어로 바꿔 하노이 지역 결과를 찾습니다", JSON.stringify(vehicleKoreanSearch));

  await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    input.value = "San bay Noi Bai";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleAirportSearch = {};
  for (let attempt = 0; attempt < 80; attempt += 1) {
    vehicleAirportSearch = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        request: (window.__vehicleSearchRequests || []).find(item => item.q === "Nội Bài airport") || null
      };
    })()`);
    if (vehicleAirportSearch.names.length && vehicleAirportSearch.request) break;
    await sleep(100);
  }
  check(vehicleAirportSearch.names[0]?.startsWith("노이바이국제공항")
    && vehicleAirportSearch.request?.params?.countrycodes === "vn"
    && vehicleAirportSearch.request?.params?.viewbox === "102.1,23.5,109.6,8.3",
    "악센트 없는 공항 검색어도 베트남 전역에서 공항 결과를 찾습니다", JSON.stringify(vehicleAirportSearch));

  await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ Hà Nội";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleCitySuffixSearch = {};
  for (let attempt = 0; attempt < 80; attempt += 1) {
    vehicleCitySuffixSearch = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      const requests = (window.__vehicleSearchRequests || []).filter(item => item.q === "Nhà thờ");
      return {
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        request: requests[requests.length - 1] || null
      };
    })()`);
    if (vehicleCitySuffixSearch.names.length
      && vehicleCitySuffixSearch.request?.params?.viewbox === "105.28,21.39,106.02,20.56") break;
    await sleep(100);
  }
  check(vehicleCitySuffixSearch.names[0] === "Nhà thờ Lớn Hà Nội, Phố Nhà Thờ"
    && vehicleCitySuffixSearch.request?.params?.countrycodes === "vn"
    && vehicleCitySuffixSearch.request?.params?.viewbox === "105.28,21.39,106.02,20.56",
    "도시 이름이 붙은 질의는 도시 이름을 떼고 해당 도시 범위에서 다시 검색합니다", JSON.stringify(vehicleCitySuffixSearch));

  await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    input.value = "Temple of Literature";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleFallbackSearch = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleFallbackSearch = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      const requests = window.__vehicleSearchRequests || [];
      return {
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        primary: requests.find(item => item.q === "Văn Miếu") || null,
        fallback: requests.find(item => item.q === "Temple of Literature") || null,
        note: document.getElementById("vehicle-from-search-note").textContent
      };
    })()`);
    if (vehicleFallbackSearch.names.length && vehicleFallbackSearch.fallback) break;
    await sleep(100);
  }
  check(vehicleFallbackSearch.names[0]?.startsWith("Văn Miếu")
    && vehicleFallbackSearch.primary?.params?.countrycodes === "vn"
    && vehicleFallbackSearch.fallback?.params?.countrycodes === "vn"
    && vehicleFallbackSearch.note.includes("검색 결과를 선택하면"),
    "첫 검색 후보의 결과가 없으면 같은 베트남 범위에서 보조 검색어로 다시 찾습니다", JSON.stringify(vehicleFallbackSearch));

  const vehicleNoGoogleFallback = await evaluate(`(() => {
    const link = document.getElementById("vehicle-from-google-map-link");
    const attribution = document.getElementById("vehicle-from-google-attribution");
    return {
      googleRequests: window.__vehicleGoogleRequests.length,
      storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1"),
      keyStatus: document.getElementById("vehicle-google-key-status").textContent,
      panelOpen: !document.getElementById("vehicle-from-suggest-panel").hidden,
      footerHidden: document.getElementById("vehicle-from-search-footer").hidden,
      linkHidden: link.hidden,
      linkHref: link.href,
      attributionHidden: attribution.hidden
    };
  })()`);
  check(vehicleNoGoogleFallback.googleRequests === 0 && vehicleNoGoogleFallback.storedKey === null
    && vehicleNoGoogleFallback.keyStatus.includes("키가 없어")
    && vehicleNoGoogleFallback.panelOpen && !vehicleNoGoogleFallback.footerHidden
    && !vehicleNoGoogleFallback.linkHidden
    && vehicleNoGoogleFallback.linkHref === "https://www.google.com/maps/search/?api=1&query=Temple%20of%20Literature"
    && vehicleNoGoogleFallback.attributionHidden,
    "Google Places 키가 없으면 Google 요청 없이 OpenStreetMap 검색과 Google 지도에서 열기 링크를 제공합니다",
    JSON.stringify(vehicleNoGoogleFallback));

  await evaluate(`(() => {
    window.__vehicleGoogleMode = "ok";
    window.__vehicleGooglePlaces = [
      { displayName: { text: "Nhà thờ Lớn Hà Nội" }, shortFormattedAddress: "Phố Nhà Thờ, Hoàn Kiếm, Hà Nội", location: { latitude: 21.02858, longitude: 105.85247 } },
      { displayName: { text: "Google Cathedral Cafe" }, shortFormattedAddress: "Phố Nhà Thờ 12, Hà Nội", location: { latitude: 21.0289, longitude: 105.8529 } },
      { displayName: { text: "Bangkok Riverside" }, shortFormattedAddress: "Bangkok", location: { latitude: 13.7563, longitude: 100.5018 } },
      { displayName: { text: "Hà Nội Cathedral Garden" }, shortFormattedAddress: "Hà Nội", location: { latitude: 21.029, longitude: 105.853 } }
    ];
    const keyInput = document.getElementById("vehicle-google-key");
    keyInput.value = "smoke-google-key-123";
    document.getElementById("vehicle-google-key-save").click();
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleGoogleMerged = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleGoogleMerged = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      const attribution = document.getElementById("vehicle-from-google-attribution");
      const link = document.getElementById("vehicle-from-google-map-link");
      return {
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1") || "",
        keyStatus: document.getElementById("vehicle-google-key-status").textContent,
        keyInputCleared: document.getElementById("vehicle-google-key").value === "",
        requests: window.__vehicleGoogleRequests.length,
        request: window.__vehicleGoogleRequests[0] || null,
        entries: options.map(option => ({
          name: option.querySelector(".vehicle-suggestion-name")?.textContent || "",
          meta: option.querySelector(".vehicle-suggestion-meta")?.textContent || "",
          google: option.classList.contains("is-google")
        })),
        note: document.getElementById("vehicle-from-search-note").textContent,
        footerHidden: document.getElementById("vehicle-from-search-footer").hidden,
        linkHidden: link.hidden,
        linkHref: link.href,
        attributionHidden: attribution.hidden,
        attributionText: attribution.textContent.trim(),
        attributionTranslate: attribution.querySelector("[translate]")?.getAttribute("translate") || ""
      };
    })()`);
    if (vehicleGoogleMerged.requests >= 1 && vehicleGoogleMerged.entries.some(entry => entry.google)
      && vehicleGoogleMerged.entries.some(entry => !entry.google && entry.meta.includes("지도 검색"))) break;
    await sleep(100);
  }
  const googleRequest = vehicleGoogleMerged.request || {};
  const googleBody = googleRequest.body || {};
  const googleRectangle = googleBody.locationBias?.rectangle || {};
  const googleEntries = vehicleGoogleMerged.entries.filter(entry => entry.google);
  const osmEntries = vehicleGoogleMerged.entries.filter(entry => !entry.google && entry.meta.includes("지도 검색"));
  check(vehicleGoogleMerged.storedKey === "smoke-google-key-123" && vehicleGoogleMerged.keyInputCleared
    && vehicleGoogleMerged.keyStatus.includes("저장했습니다")
    && googleRequest.url === "https://places.googleapis.com/v1/places:searchText"
    && googleRequest.method === "POST"
    && googleRequest.headers?.["content-type"] === "application/json"
    && googleRequest.headers?.["x-goog-api-key"] === "smoke-google-key-123"
    && String(googleRequest.headers?.["x-goog-fieldmask"] || "").includes("places.displayName")
    && String(googleRequest.headers?.["x-goog-fieldmask"] || "").includes("places.shortFormattedAddress")
    && String(googleRequest.headers?.["x-goog-fieldmask"] || "").includes("places.location")
    && googleBody.textQuery === "Nhà thờ" && googleBody.languageCode === "ko"
    && googleBody.regionCode === "VN" && googleBody.pageSize === 5
    && googleRectangle.low?.latitude === 8.3 && googleRectangle.low?.longitude === 102.1
    && googleRectangle.high?.latitude === 23.5 && googleRectangle.high?.longitude === 109.6
    && googleEntries.length === 3 && googleEntries.every(entry => entry.meta.includes("Google 지도"))
    && googleEntries.some(entry => entry.name === "Google Cathedral Cafe")
    && googleEntries.some(entry => entry.name === "Hà Nội Cathedral Garden")
    && !vehicleGoogleMerged.entries.some(entry => entry.name.includes("Bangkok"))
    && osmEntries.length >= 1
    && vehicleGoogleMerged.note.includes("Google·OpenStreetMap 검색 결과를 선택하면")
    && !vehicleGoogleMerged.footerHidden && !vehicleGoogleMerged.linkHidden
    && vehicleGoogleMerged.linkHref === "https://www.google.com/maps/search/?api=1&query=Nh%C3%A0%20th%E1%BB%9D"
    && !vehicleGoogleMerged.attributionHidden
    && vehicleGoogleMerged.attributionText === "Google Maps"
    && vehicleGoogleMerged.attributionTranslate === "no",
    "Google Places 키를 저장하면 Google 장소 결과를 OpenStreetMap 결과와 함께 표시하고 베트남 밖 결과는 제외합니다",
    JSON.stringify(vehicleGoogleMerged));

  const vehicleGoogleKeyIsolation = await evaluate(`(() => {
    const raw = ["sap-vietnam-vehicle-log-v1", "sap-vietnam-vehicle-places-v1", "sap-vietnam-vehicle-locations-v1", "sap-vietnam-vehicle-deleted-v1"]
      .map(key => localStorage.getItem(key) || "").join("\\n");
    return {
      containsKey: raw.includes("smoke-google-key-123"),
      storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1")
    };
  })()`);
  check(!vehicleGoogleKeyIsolation.containsKey && vehicleGoogleKeyIsolation.storedKey === "smoke-google-key-123",
    "Google Places 키는 차량 기록·저장 위치 데이터와 분리해 보관합니다", JSON.stringify(vehicleGoogleKeyIsolation));

  const googleRequestsBeforeDeferred = vehicleGoogleMerged.requests;
  await evaluate(`(() => {
    window.__vehicleGoogleMode = "deferred";
    window.__vehicleGoogleDeferred = [];
    window.__vehicleGooglePlaces = [
      { displayName: { text: "Google Slow Cathedral" }, shortFormattedAddress: "Hà Nội", location: { latitude: 21.0287, longitude: 105.8526 } }
    ];
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleGooglePending = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleGooglePending = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        requests: window.__vehicleGoogleRequests.length,
        deferred: window.__vehicleGoogleDeferred.length,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        googleOptions: options.filter(option => option.classList.contains("is-google")).length,
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden
      };
    })()`);
    if (vehicleGooglePending.requests > googleRequestsBeforeDeferred
      && vehicleGooglePending.deferred >= 1
      && vehicleGooglePending.note.includes("OpenStreetMap 검색 결과를 표시하고 Google 장소를 검색하는 중입니다")) break;
    await sleep(100);
  }
  check(vehicleGooglePending.requests > googleRequestsBeforeDeferred
    && vehicleGooglePending.deferred >= 1
    && vehicleGooglePending.names.includes("Nhà thờ Lớn Hà Nội, Phố Nhà Thờ")
    && vehicleGooglePending.googleOptions === 0
    && vehicleGooglePending.note.includes("OpenStreetMap 검색 결과를 표시하고 Google 장소를 검색하는 중입니다")
    && vehicleGooglePending.attributionHidden,
    "Google 장소 검색 응답이 늦어도 OpenStreetMap 검색 결과를 먼저 표시합니다",
    JSON.stringify(vehicleGooglePending));
  await evaluate(`(() => {
    const resolveDeferred = window.__vehicleGoogleDeferred.shift();
    if (resolveDeferred) resolveDeferred();
  })()`);
  let vehicleGoogleDeferredFinal = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleGoogleDeferredFinal = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        requests: window.__vehicleGoogleRequests.length,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        googleOptions: options.filter(option => option.classList.contains("is-google")).length,
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden
      };
    })()`);
    if (vehicleGoogleDeferredFinal.names.includes("Google Slow Cathedral")
      && vehicleGoogleDeferredFinal.note.includes("Google·OpenStreetMap 검색 결과를 선택하면")) break;
    await sleep(100);
  }
  check(vehicleGoogleDeferredFinal.names.includes("Google Slow Cathedral")
    && vehicleGoogleDeferredFinal.googleOptions >= 1
    && vehicleGoogleDeferredFinal.note.includes("Google·OpenStreetMap 검색 결과를 선택하면")
    && !vehicleGoogleDeferredFinal.attributionHidden,
    "늦게 도착한 Google 장소 검색 결과를 기존 OpenStreetMap 결과와 합쳐 표시합니다",
    JSON.stringify(vehicleGoogleDeferredFinal));

  const googleRequestsBeforeError = vehicleGoogleDeferredFinal.requests;
  await evaluate(`(() => {
    window.__vehicleGoogleMode = "error";
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleGoogleErrorFallback = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleGoogleErrorFallback = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        googleRequests: window.__vehicleGoogleRequests.length,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        googleOptions: options.filter(option => option.classList.contains("is-google")).length,
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden,
        linkHidden: document.getElementById("vehicle-from-google-map-link").hidden
      };
    })()`);
    if (vehicleGoogleErrorFallback.googleRequests > googleRequestsBeforeError
      && vehicleGoogleErrorFallback.note.includes("Google 장소 검색은 사용할 수 없습니다")) break;
    await sleep(100);
  }
  check(vehicleGoogleErrorFallback.googleRequests > googleRequestsBeforeError
    && vehicleGoogleErrorFallback.names.includes("Nhà thờ Lớn Hà Nội, Phố Nhà Thờ")
    && vehicleGoogleErrorFallback.googleOptions === 0
    && vehicleGoogleErrorFallback.note.includes("OpenStreetMap 검색 결과를 선택하면")
    && vehicleGoogleErrorFallback.note.includes("Google 장소 검색은 사용할 수 없습니다")
    && vehicleGoogleErrorFallback.attributionHidden
    && !vehicleGoogleErrorFallback.linkHidden,
    "Google 장소 검색에 실패하면 OpenStreetMap 검색 결과와 Google 지도 링크를 그대로 사용합니다",
    JSON.stringify(vehicleGoogleErrorFallback));

  const googleRequestsBeforeOsmError = vehicleGoogleErrorFallback.googleRequests;
  await evaluate(`(() => {
    window.__vehicleSearchOsmMode = "error";
    window.__vehicleGoogleMode = "ok";
    window.__vehicleGooglePlaces = [
      { displayName: { text: "Chợ Bến Thành" }, shortFormattedAddress: "Lê Lợi, Quận 1, TP. Hồ Chí Minh", location: { latitude: 10.7725, longitude: 106.698 } },
      { displayName: { text: "Ngoài Việt Nam" }, shortFormattedAddress: "Paris", location: { latitude: 48.8566, longitude: 2.3522 } }
    ];
    const input = document.getElementById("vehicle-from");
    input.value = "Chợ Bến Thành";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleOsmErrorFallback = {};
  for (let attempt = 0; attempt < 120; attempt += 1) {
    vehicleOsmErrorFallback = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        metas: options.map(option => option.querySelector(".vehicle-suggestion-meta")?.textContent || ""),
        googleRequests: window.__vehicleGoogleRequests.length,
        lastGoogleQuery: window.__vehicleGoogleRequests[window.__vehicleGoogleRequests.length - 1]?.body?.textQuery || "",
        osmQueries: window.__vehicleSearchRequests.map(item => item.q),
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden
      };
    })()`);
    if (vehicleOsmErrorFallback.names.includes("Chợ Bến Thành")
      && vehicleOsmErrorFallback.note.includes("OpenStreetMap 검색은 불러오지 못했습니다")) break;
    await sleep(100);
  }
  check(vehicleOsmErrorFallback.googleRequests > googleRequestsBeforeOsmError
    && vehicleOsmErrorFallback.names.length === 1 && vehicleOsmErrorFallback.names[0] === "Chợ Bến Thành"
    && vehicleOsmErrorFallback.metas[0].includes("Google 지도")
    && vehicleOsmErrorFallback.metas[0].includes("Lê Lợi")
    && vehicleOsmErrorFallback.lastGoogleQuery === "Chợ Bến Thành"
    && vehicleOsmErrorFallback.osmQueries.includes("Chợ Bến Thành")
    && vehicleOsmErrorFallback.note === "베트남 지역의 Google 검색 결과를 선택하면 위치 이름과 좌표가 저장됩니다. · OpenStreetMap 검색은 불러오지 못했습니다."
    && !vehicleOsmErrorFallback.attributionHidden,
    "OpenStreetMap 검색이 실패해도 Google 장소 검색 결과와 실패 안내를 함께 표시합니다",
    JSON.stringify(vehicleOsmErrorFallback));

  await evaluate(`document.querySelector("#vehicle-from-suggestions .vehicle-suggestion")?.click()`);
  const vehicleGoogleSelected = await evaluate(`(() => {
    const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
    return {
      value: document.getElementById("vehicle-from").value,
      panelHidden: document.getElementById("vehicle-from-suggest-panel").hidden,
      coord: places["chợ bến thành"] || null,
      locationStored: JSON.parse(localStorage.getItem("sap-vietnam-vehicle-locations-v1") || "[]").includes("Chợ Bến Thành")
    };
  })()`);
  check(vehicleGoogleSelected.value === "Chợ Bến Thành" && vehicleGoogleSelected.panelHidden
    && vehicleGoogleSelected.coord?.lat === 10.7725 && vehicleGoogleSelected.coord?.lon === 106.698
    && vehicleGoogleSelected.locationStored,
    "Google 장소 검색 결과를 선택하면 위치 이름과 좌표를 저장합니다", JSON.stringify(vehicleGoogleSelected));

  const vehicleGooglePasteNamed = await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    const url = "https://www.google.com/maps/place/Ho%C3%A0n+Ki%E1%BA%BFm/@21.028511,105.85247,17z/data=!3m1!4b1!4m6!3m5!1s0x0!8m2!3d21.02858!4d105.85247";
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: type => type === "text/plain" ? url : "" } });
    input.dispatchEvent(event);
    const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
    const fromLink = document.getElementById("vehicle-from-google-coord-link");
    const directions = document.getElementById("vehicle-google-directions-link");
    return {
      prevented: event.defaultPrevented,
      value: input.value,
      coord: places["hoàn kiếm"] || null,
      locations: JSON.parse(localStorage.getItem("sap-vietnam-vehicle-locations-v1") || "[]"),
      panelHidden: document.getElementById("vehicle-from-suggest-panel").hidden,
      status: document.getElementById("vehicle-status").textContent,
      fromHref: fromLink.href,
      directionsHref: directions.href,
      directionsHidden: directions.hidden
    };
  })()`);
  check(vehicleGooglePasteNamed.prevented && vehicleGooglePasteNamed.value === "Hoàn Kiếm"
    && vehicleGooglePasteNamed.coord?.lat === 21.02858 && vehicleGooglePasteNamed.coord?.lon === 105.85247
    && vehicleGooglePasteNamed.locations.includes("Hoàn Kiếm")
    && vehicleGooglePasteNamed.panelHidden
    && vehicleGooglePasteNamed.status.includes("출발 위치로 입력했습니다")
    && vehicleGooglePasteNamed.fromHref === "https://www.google.com/maps/search/?api=1&query=21.028580%2C105.852470"
    && !vehicleGooglePasteNamed.directionsHidden
    && vehicleGooglePasteNamed.directionsHref === "https://www.google.com/maps/dir/?api=1&origin=21.028580%2C105.852470&destination=21.036200%2C105.834600&travelmode=driving",
    "Google 지도 장소 URL을 붙여넣으면 장소 이름과 정확한 좌표를 읽어 위치를 채웁니다", JSON.stringify(vehicleGooglePasteNamed));

  await evaluate(`(() => {
    const input = document.getElementById("vehicle-to");
    const url = "https://www.google.com/maps/search/?api=1&query=16.0611%2C108.2271";
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: type => type === "text/plain" ? url : "" } });
    input.dispatchEvent(event);
  })()`);
  let vehicleGooglePasteReverse = {};
  for (let attempt = 0; attempt < 40; attempt += 1) {
    vehicleGooglePasteReverse = await evaluate(`(() => {
      const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
      const directions = document.getElementById("vehicle-google-directions-link");
      return {
        value: document.getElementById("vehicle-to").value,
        coord: places["cầu rồng, phạm văn đồng"] || null,
        tempKeys: Object.keys(places).filter(key => /^google 지도 위치 \\(/.test(key)),
        directionsHref: directions.href,
        status: document.getElementById("vehicle-status").textContent
      };
    })()`);
    if (vehicleGooglePasteReverse.value === "Cầu Rồng, Phạm Văn Đồng"
      && vehicleGooglePasteReverse.coord?.lat === 16.0611) break;
    await sleep(100);
  }
  check(vehicleGooglePasteReverse.value === "Cầu Rồng, Phạm Văn Đồng"
    && vehicleGooglePasteReverse.coord?.lat === 16.0611 && vehicleGooglePasteReverse.coord?.lon === 108.2271
    && vehicleGooglePasteReverse.tempKeys.length === 0
    && vehicleGooglePasteReverse.status.includes("도착 위치로 입력했습니다")
    && vehicleGooglePasteReverse.directionsHref === "https://www.google.com/maps/dir/?api=1&origin=21.028580%2C105.852470&destination=16.061100%2C108.227100&travelmode=driving",
    "이름 없는 Google 지도 좌표 URL은 임시 좌표 이름을 만든 뒤 지명으로 바꾸고 길찾기 링크를 갱신합니다",
    JSON.stringify(vehicleGooglePasteReverse));

  const vehicleGooglePasteWarnings = await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    const fire = url => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: () => url } });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const before = input.value;
    const shortPrevented = fire("https://maps.app.goo.gl/short-link");
    const shortStatus = document.getElementById("vehicle-status").textContent;
    const shortValue = input.value;
    const missingPrevented = fire("https://www.google.com/maps/place/Hoan+Kiem+Lake/");
    const missingStatus = document.getElementById("vehicle-status").textContent;
    const missingValue = input.value;
    return {
      before, shortPrevented, shortStatus, shortValue,
      missingPrevented, missingStatus, missingValue
    };
  })()`);
  check(vehicleGooglePasteWarnings.shortPrevented && vehicleGooglePasteWarnings.missingPrevented
    && vehicleGooglePasteWarnings.shortValue === vehicleGooglePasteWarnings.before
    && vehicleGooglePasteWarnings.missingValue === vehicleGooglePasteWarnings.before
    && vehicleGooglePasteWarnings.shortStatus.includes("짧은 공유 링크")
    && vehicleGooglePasteWarnings.missingStatus.includes("좌표를 찾지 못했습니다"),
    "짧은 공유 링크나 좌표가 없는 Google 지도 링크는 입력값을 바꾸지 않고 안내합니다",
    JSON.stringify(vehicleGooglePasteWarnings));

  const googleRequestsBeforeClear = vehicleOsmErrorFallback.googleRequests;
  await evaluate(`(() => {
    window.__vehicleSearchOsmMode = "ok";
    window.__vehicleGoogleMode = "ok";
    window.__vehicleGooglePlaces = [];
    document.getElementById("vehicle-google-key-clear").click();
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleGoogleCleared = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleGoogleCleared = await evaluate(`(() => {
      const options = [...document.querySelectorAll("#vehicle-from-suggestions .vehicle-suggestion")];
      return {
        googleRequests: window.__vehicleGoogleRequests.length,
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1"),
        keyStatus: document.getElementById("vehicle-google-key-status").textContent,
        names: options.map(option => option.querySelector(".vehicle-suggestion-name")?.textContent || ""),
        googleOptions: options.filter(option => option.classList.contains("is-google")).length,
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden,
        linkHidden: document.getElementById("vehicle-from-google-map-link").hidden
      };
    })()`);
    if (vehicleGoogleCleared.note.includes("OpenStreetMap 검색 결과를 선택하면")
      && vehicleGoogleCleared.names.includes("Nhà thờ Lớn Hà Nội, Phố Nhà Thờ")) break;
    await sleep(100);
  }
  check(vehicleGoogleCleared.googleRequests === googleRequestsBeforeClear
    && vehicleGoogleCleared.storedKey === null
    && vehicleGoogleCleared.keyStatus.includes("키가 없어")
    && vehicleGoogleCleared.googleOptions === 0
    && vehicleGoogleCleared.names.includes("Nhà thờ Lớn Hà Nội, Phố Nhà Thờ")
    && !vehicleGoogleCleared.note.includes("Google 장소 검색은 사용할 수 없습니다")
    && vehicleGoogleCleared.attributionHidden && !vehicleGoogleCleared.linkHidden,
    "저장한 Google Places 키를 삭제하면 다시 OpenStreetMap 검색과 Google 지도 링크만 사용합니다",
    JSON.stringify(vehicleGoogleCleared));

  await evaluate(`(() => {
    document.querySelector('meta[name="google-places-api-key"]').setAttribute("content", "smoke-meta-key-456");
    document.getElementById("vehicle-google-key-clear").click();
    const input = document.getElementById("vehicle-from");
    input.value = "Nhà thờ";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  let vehicleMetaGoogleKey = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    vehicleMetaGoogleKey = await evaluate(`(() => {
      const requests = window.__vehicleGoogleRequests || [];
      const last = requests[requests.length - 1] || null;
      return {
        requests: requests.length,
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1"),
        keyStatus: document.getElementById("vehicle-google-key-status").textContent,
        apiKey: last?.headers?.["x-goog-api-key"] || "",
        note: document.getElementById("vehicle-from-search-note").textContent,
        attributionHidden: document.getElementById("vehicle-from-google-attribution").hidden
      };
    })()`);
    if (vehicleMetaGoogleKey.requests > googleRequestsBeforeClear
      && vehicleMetaGoogleKey.apiKey === "smoke-meta-key-456"
      && vehicleMetaGoogleKey.note.includes("OpenStreetMap 검색 결과를 선택하면")) break;
    await sleep(100);
  }
  check(vehicleMetaGoogleKey.requests > googleRequestsBeforeClear
    && vehicleMetaGoogleKey.storedKey === null
    && vehicleMetaGoogleKey.keyStatus.includes("페이지에 설정된")
    && vehicleMetaGoogleKey.apiKey === "smoke-meta-key-456"
    && !vehicleMetaGoogleKey.note.includes("Google 장소 검색은 사용할 수 없습니다")
    && vehicleMetaGoogleKey.attributionHidden,
    "페이지 메타 태그에 설정한 Google Places 키도 브라우저 저장소에 남기지 않고 사용합니다",
    JSON.stringify(vehicleMetaGoogleKey));

  await evaluate(`(() => {
    document.querySelector('meta[name="google-places-api-key"]').setAttribute("content", "");
    const keyInput = document.getElementById("vehicle-google-key");
    keyInput.value = "smoke-google-key-123";
    document.getElementById("vehicle-google-key-save").click();
    const input = document.getElementById("vehicle-from");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    if (window.__vehicleSearchRealFetch) window.fetch = window.__vehicleSearchRealFetch;
    delete window.__vehicleSearchRealFetch;
    delete window.__vehicleSearchCalls;
    delete window.__vehicleSearchRequests;
    delete window.__vehicleGoogleRequests;
    delete window.__vehicleSearchOsmMode;
    delete window.__vehicleGoogleMode;
    delete window.__vehicleGooglePlaces;
    delete window.__vehicleGoogleDeferred;
  })()`);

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

  await evaluate(`(() => {
    const date = document.getElementById("vehicle-date");
    date.value = "2001-01-03";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    const setValue = (id, value) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    setValue("vehicle-start-time", "08:00");
    setValue("vehicle-from", "신라모노그램 하노이");
    setValue("vehicle-to", "SEVT 타이응우옌");
  })()`);
  let vehicleFallback = {};
  for (let attempt = 0; attempt < 40; attempt += 1) {
    vehicleFallback = await evaluate(`({
      startTime: document.getElementById("vehicle-start-time").value,
      endTime: document.getElementById("vehicle-end-time").value,
      distance: document.getElementById("vehicle-distance").value,
      autoEnd: document.getElementById("vehicle-end-auto").checked,
      status: document.getElementById("vehicle-route-status").textContent
    })`);
    if (vehicleFallback.distance === "42.7" && vehicleFallback.endTime === "09:04"
      && vehicleFallback.status.includes("도로 경로를 불러오지 못해")) break;
    await sleep(100);
  }
  check(vehicleFallback.startTime === "08:00" && vehicleFallback.endTime === "09:04"
    && vehicleFallback.distance === "42.7" && vehicleFallback.autoEnd
    && vehicleFallback.status.includes("직선거리 기준") && vehicleFallback.status.includes("42.7 km")
    && vehicleFallback.status.includes("약 64분") && vehicleFallback.status.includes("도로 경로를 불러오지 못해"),
    "저장된 좌표로 도로 경로를 불러오지 못하면 직선거리와 평균 40km/h로 거리와 도착 시간을 자동 계산합니다",
    JSON.stringify(vehicleFallback));

  await evaluate(`(() => {
    const start = document.getElementById("vehicle-start-time");
    start.value = "08:10";
    start.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const vehicleStartShift = await evaluate(`({
    endTime: document.getElementById("vehicle-end-time").value,
    autoEnd: document.getElementById("vehicle-end-auto").checked,
    status: document.getElementById("vehicle-route-status").textContent
  })`);
  check(vehicleStartShift.endTime === "09:14" && vehicleStartShift.autoEnd
    && vehicleStartShift.status.includes("08:10 출발 → 09:14 도착 예정"),
    "시작 시간을 바꾸면 예상 이동 시간만큼 도착 시간을 다시 계산합니다", JSON.stringify(vehicleStartShift));

  await evaluate(`(() => {
    const end = document.getElementById("vehicle-end-time");
    end.value = "09:30";
    end.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const vehicleManualEnd = await evaluate(`({
    autoEnd: document.getElementById("vehicle-end-auto").checked,
    endTime: document.getElementById("vehicle-end-time").value,
    distance: document.getElementById("vehicle-distance").value
  })`);
  check(!vehicleManualEnd.autoEnd && vehicleManualEnd.endTime === "09:30" && vehicleManualEnd.distance === "42.7",
    "도착 시간을 직접 바꾸면 자동 계산을 해제하고 입력값을 유지합니다", JSON.stringify(vehicleManualEnd));

  await evaluate(`document.getElementById("vehicle-segment-form").requestSubmit()`);
  const vehicleAutoSaved = await evaluate(`(() => {
    const records = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]");
    const segment = records.find(item => item.date === "2001-01-03")?.segments?.[0] || null;
    return {
      segment,
      summary: document.querySelector("#vehicle-segments li")?.textContent || "",
      count: document.getElementById("vehicle-segment-count").textContent
    };
  })()`);
  check(vehicleAutoSaved.count === "1" && vehicleAutoSaved.summary.includes("08:10 → 09:30")
    && vehicleAutoSaved.summary.includes("42.7 km") && vehicleAutoSaved.segment?.distance === 42.7
    && vehicleAutoSaved.segment?.endTime === "09:30" && vehicleAutoSaved.segment?.autoEnd === false,
    "자동 계산을 해제한 도착 시간과 자동 거리로 차량 기록을 저장합니다", JSON.stringify(vehicleAutoSaved));

  const vehicleSegmentGoogleLink = await evaluate(`(() => {
    const link = document.querySelector("#vehicle-segments a.vehicle-segment-map-link");
    return {
      text: link?.textContent || "",
      href: link?.href || "",
      target: link?.target || "",
      rel: link?.rel || "",
      label: link?.getAttribute("aria-label") || ""
    };
  })()`);
  check(vehicleSegmentGoogleLink.text === "Google 지도 경로"
    && vehicleSegmentGoogleLink.href === "https://www.google.com/maps/dir/?api=1&origin=21.061808%2C105.796774&destination=21.434200%2C105.896200&travelmode=driving"
    && vehicleSegmentGoogleLink.target === "_blank" && vehicleSegmentGoogleLink.rel === "noopener"
    && vehicleSegmentGoogleLink.label.includes("1번 이동 기록 경로"),
    "저장한 이동 구간에서도 Google 지도 경로 링크를 새 탭으로 엽니다", JSON.stringify(vehicleSegmentGoogleLink));

  await evaluate(`document.querySelector("#vehicle-segments button").click()`);
  await sleep(350);
  const vehicleEditPreserved = await evaluate(`({
    from: document.getElementById("vehicle-from").value,
    startTime: document.getElementById("vehicle-start-time").value,
    endTime: document.getElementById("vehicle-end-time").value,
    distance: document.getElementById("vehicle-distance").value,
    autoEnd: document.getElementById("vehicle-end-auto").checked,
    submitLabel: document.querySelector("#vehicle-segment-form button[type=submit]").textContent
  })`);
  check(vehicleEditPreserved.from === "신라모노그램 하노이" && vehicleEditPreserved.startTime === "08:10"
    && vehicleEditPreserved.endTime === "09:30" && vehicleEditPreserved.distance === "42.7" && !vehicleEditPreserved.autoEnd
    && vehicleEditPreserved.submitLabel.includes("수정"),
    "기존 기록을 수정할 때 저장된 거리·도착 시간과 자동 계산 설정을 그대로 불러옵니다", JSON.stringify(vehicleEditPreserved));
  await evaluate(`(() => {
    const auto = document.getElementById("vehicle-end-auto");
    auto.checked = true;
    auto.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  const vehicleAutoRecheck = await evaluate(`({
    endTime: document.getElementById("vehicle-end-time").value,
    autoEnd: document.getElementById("vehicle-end-auto").checked,
    status: document.getElementById("vehicle-route-status").textContent
  })`);
  check(vehicleAutoRecheck.autoEnd && vehicleAutoRecheck.endTime === "09:14"
    && vehicleAutoRecheck.status.includes("도착 예정"),
    "자동 계산을 다시 켜면 저장된 좌표의 예상 이동 시간으로 도착 시간을 다시 계산합니다", JSON.stringify(vehicleAutoRecheck));
  await evaluate(`document.getElementById("vehicle-edit-cancel").click()`);
  const vehicleEditCanceled = await evaluate(`(() => {
    const records = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]");
    const segment = records.find(item => item.date === "2001-01-03")?.segments?.[0] || null;
    return {
      endTime: segment?.endTime || "",
      autoEnd: segment?.autoEnd,
      distance: segment?.distance,
      formEmpty: document.getElementById("vehicle-from").value === ""
    };
  })()`);
  check(vehicleEditCanceled.endTime === "09:30" && vehicleEditCanceled.autoEnd === false
    && vehicleEditCanceled.distance === 42.7 && vehicleEditCanceled.formEmpty,
    "수정을 취소하면 저장된 도착 시간과 자동 계산 설정이 유지됩니다", JSON.stringify(vehicleEditCanceled));

  await evaluate(`(() => {
    window.__vehicleBackupDownloads = [];
    const originalCreate = URL.createObjectURL.bind(URL);
    const originalClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => {
      const url = originalCreate(blob);
      window.__vehicleBackupDownloads.push({ blob, name: "" });
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      const last = window.__vehicleBackupDownloads[window.__vehicleBackupDownloads.length - 1];
      if (last) last.name = this.download;
    };
    document.getElementById("vehicle-export-json").click();
    URL.createObjectURL = originalCreate;
    HTMLAnchorElement.prototype.click = originalClick;
  })()`);
  const vehicleBackup = await evaluate(`(async () => {
    const item = window.__vehicleBackupDownloads[window.__vehicleBackupDownloads.length - 1];
    const text = item ? await item.blob.text() : "";
    const parsed = text ? JSON.parse(text) : null;
    const storedPlaces = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
    return {
      name: item?.name || "",
      version: parsed?.version,
      recordDates: (parsed?.records || []).map(record => record.date),
      places: parsed?.places,
      storedPlaces,
      hasGoogleKey: text.includes("smoke-google-key-123"),
      googleKeyStored: localStorage.getItem("sap-vietnam-google-places-key-v1")
    };
  })()`);
  check(vehicleBackup.name === "베트남-회사차량-기록-백업.json" && vehicleBackup.version === 4
    && vehicleBackup.recordDates.includes("2001-01-03")
    && JSON.stringify(vehicleBackup.places) === JSON.stringify(vehicleBackup.storedPlaces)
    && !vehicleBackup.hasGoogleKey && vehicleBackup.googleKeyStored === "smoke-google-key-123",
    "차량 기록 백업 파일에 기록과 저장한 위치 좌표를 함께 내보내고 Google Places 키는 포함하지 않습니다",
    JSON.stringify({ name: vehicleBackup.name, version: vehicleBackup.version, dates: vehicleBackup.recordDates, places: vehicleBackup.places, hasGoogleKey: vehicleBackup.hasGoogleKey, googleKeyStored: vehicleBackup.googleKeyStored }));
  await evaluate(`localStorage.removeItem("sap-vietnam-google-places-key-v1")`);

  const vehicleImportPayload = '{"version":4,"locations":["차고지"],"records":[{"date":"2001-01-05","updatedAt":1766210000000,"segments":[{"id":"seg-import","from":"차고지","startTime":"10:00","to":"대기 장소","endTime":"10:30","distance":12.5,"autoEnd":false}]}],"places":{"차고지":{"lat":21.0,"lon":105.8},"대기 장소":{"lat":21.1,"lon":105.9},"__proto__":{"lat":1,"lon":2},"constructor":{"lat":1,"lon":2}}}';
  await evaluate(`(() => {
    window.__vehicleConfirmOriginal = window.confirm;
    window.confirm = () => true;
    const input = document.getElementById("vehicle-import-json");
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(vehicleImportPayload)}], "vehicle-v4.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  let vehicleImported = {};
  for (let attempt = 0; attempt < 40; attempt += 1) {
    vehicleImported = await evaluate(`(() => {
      const records = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]");
      const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
      const locations = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-locations-v1") || "[]");
      const imported = records.find(item => item.date === "2001-01-05");
      return {
        status: document.getElementById("vehicle-status").textContent,
        segment: imported?.segments?.[0] || null,
        garage: places["차고지"],
        waiting: places["대기 장소"],
        hasProto: Object.prototype.hasOwnProperty.call(places, "__proto__"),
        hasConstructor: Object.prototype.hasOwnProperty.call(places, "constructor"),
        polluted: ({}).lat !== undefined,
        locations,
        options: [...document.querySelectorAll("#vehicle-place-options option")].map(option => option.value)
      };
    })()`);
    if (vehicleImported.segment && vehicleImported.status.includes("복원")) break;
    await sleep(100);
  }
  check(vehicleImported.status.includes("백업 기록을 복원했습니다") && vehicleImported.segment?.distance === 12.5
    && vehicleImported.segment?.autoEnd === false && vehicleImported.garage?.lat === 21 && vehicleImported.garage?.lon === 105.8
    && vehicleImported.waiting?.lat === 21.1 && vehicleImported.waiting?.lon === 105.9
    && !vehicleImported.hasProto && !vehicleImported.hasConstructor && !vehicleImported.polluted
    && vehicleImported.locations.includes("차고지") && vehicleImported.options.includes("차고지"),
    "버전 4 백업을 복원해 기록·위치 좌표를 합치고 위험한 위치 이름은 무시합니다", JSON.stringify(vehicleImported));

  await evaluate(`(() => {
    const date = document.getElementById("vehicle-date");
    date.value = "2001-01-06";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    const setValue = (id, value) => {
      const input = document.getElementById(id);
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    setValue("vehicle-start-time", "09:00");
    setValue("vehicle-from", "차고지");
    setValue("vehicle-to", "대기 장소");
  })()`);
  let vehicleImportedRoute = {};
  for (let attempt = 0; attempt < 40; attempt += 1) {
    vehicleImportedRoute = await evaluate(`({
      distance: document.getElementById("vehicle-distance").value,
      endTime: document.getElementById("vehicle-end-time").value,
      autoEnd: document.getElementById("vehicle-end-auto").checked,
      status: document.getElementById("vehicle-route-status").textContent
    })`);
    if (vehicleImportedRoute.distance === "15.2" && vehicleImportedRoute.endTime === "09:23"
      && vehicleImportedRoute.status.includes("도로 경로를 불러오지 못해")) break;
    await sleep(100);
  }
  check(vehicleImportedRoute.distance === "15.2" && vehicleImportedRoute.endTime === "09:23"
    && vehicleImportedRoute.autoEnd && vehicleImportedRoute.status.includes("직선거리 기준")
    && vehicleImportedRoute.status.includes("약 23분"),
    "백업으로 복원한 위치 좌표로도 거리와 도착 시간을 자동 계산합니다", JSON.stringify(vehicleImportedRoute));

  const vehicleLegacyPayload = '{"version":3,"locations":["구 백업 위치"],"records":[{"date":"2001-01-07","updatedAt":1700000000000,"segments":[{"id":"legacy-3","from":"숙소","startTime":"07:00","to":"공장","endTime":"08:00","distance":10}]}]}';
  await evaluate(`(() => {
    const input = document.getElementById("vehicle-import-json");
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(vehicleLegacyPayload)}], "vehicle-v3.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  let vehicleLegacyImported = {};
  for (let attempt = 0; attempt < 40; attempt += 1) {
    vehicleLegacyImported = await evaluate(`(() => {
      const records = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-log-v1") || "[]");
      const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
      const legacy = records.find(item => item.date === "2001-01-07");
      return {
        found: Boolean(legacy),
        segment: legacy?.segments?.[0] || null,
        garage: places["차고지"],
        waiting: places["대기 장소"]
      };
    })()`);
    if (vehicleLegacyImported.found) break;
    await sleep(100);
  }
  check(vehicleLegacyImported.found && vehicleLegacyImported.segment?.distance === 10
    && vehicleLegacyImported.segment?.autoEnd === undefined
    && vehicleLegacyImported.garage?.lat === 21 && vehicleLegacyImported.waiting?.lat === 21.1,
    "위치 좌표가 없는 이전 버전 3 백업도 복원하고 기존 좌표를 유지합니다", JSON.stringify(vehicleLegacyImported));
  await evaluate(`(() => {
    const date = document.getElementById("vehicle-date");
    date.value = "2001-01-07";
    date.dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("#vehicle-segments button").click();
  })()`);
  const vehicleLegacyEdit = await evaluate(`({
    endTime: document.getElementById("vehicle-end-time").value,
    distance: document.getElementById("vehicle-distance").value,
    autoEnd: document.getElementById("vehicle-end-auto").checked
  })`);
  check(vehicleLegacyEdit.endTime === "08:00" && vehicleLegacyEdit.distance === "10" && !vehicleLegacyEdit.autoEnd,
    "자동 계산 설정이 없는 기존 기록은 도착 시간을 덮어쓰지 않고 수정 화면에 불러옵니다", JSON.stringify(vehicleLegacyEdit));
  await evaluate(`(() => {
    document.getElementById("vehicle-edit-cancel").click();
    if (window.__vehicleConfirmOriginal) window.confirm = window.__vehicleConfirmOriginal;
    delete window.__vehicleConfirmOriginal;
  })()`);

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
    const addMinutes = (value, minutes) => {
      const [hour, minute] = value.split(":").map(Number);
      const total = ((hour * 60 + minute + minutes) % 1440 + 1440) % 1440;
      return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
    };
    return {
      today,
      date: document.getElementById("vehicle-date").value,
      count: document.getElementById("vehicle-segment-count").textContent,
      titles: [...document.querySelectorAll("#vehicle-segments .vehicle-segment-title")].map(el => el.textContent),
      stored: todayRecord?.segments || [],
      arrivalMatches: (todayRecord?.segments || []).every(item => item.endTime === addMinutes(item.startTime, 64)),
      monthDays: document.getElementById("vehicle-month-days").textContent,
      monthSegments: document.getElementById("vehicle-month-segments").textContent,
      monthKm: document.getElementById("vehicle-month-km").textContent
    };
  })()`);
  check(vehiclePreset.date === vehiclePreset.today && vehiclePreset.count === "2"
    && vehiclePreset.titles.some(title => title.includes("신라모노그램 하노이 → SEVT 타이응우옌"))
    && vehiclePreset.titles.some(title => title.includes("SEVT 타이응우옌 → 신라모노그램 하노이"))
    && vehiclePreset.stored.length === 2
    && vehiclePreset.stored.every(item => /^\d{2}:\d{2}$/.test(item.startTime) && item.startTime !== item.endTime
      && item.from && item.to && item.distance === 42.7 && item.autoEnd === true)
    && vehiclePreset.arrivalMatches
    && vehiclePreset.monthDays === "1일" && vehiclePreset.monthSegments === "2" && vehiclePreset.monthKm === "85.4 km",
    "출근·퇴근 빠른 기록이 저장된 좌표로 거리와 도착 예정 시간을 자동 계산해 두 구간을 추가합니다", JSON.stringify(vehiclePreset));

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

  const fakeGoogleMapsSource = [
    "(() => {",
    "  const state = { maps: [], markers: [], polylines: [] };",
    "  window.__googleMapTest = state;",
    "  class FakeMap {",
    "    constructor(element, options) {",
    "      this.element = element;",
    "      this.options = options || {};",
    "      this.zoom = this.options.zoom || 10;",
    "      this.center = this.options.center || null;",
    "      this.listeners = {};",
    "      state.maps.push(this);",
    "    }",
    "    addListener(name, callback) {",
    "      (this.listeners[name] = this.listeners[name] || []).push(callback);",
    "      return { remove() {} };",
    "    }",
    "    setCenter(center) { this.center = center; }",
    "    setZoom(zoom) { this.zoom = zoom; }",
    "    getZoom() { return this.zoom; }",
    "    fitBounds(bounds, padding) { this.bounds = bounds; this.padding = padding; this.zoom = 13; }",
    "    fireClick(lat, lng) {",
    "      (this.listeners.click || []).forEach(callback => callback({",
    "        latLng: { lat: () => lat, lng: () => lng }",
    "      }));",
    "    }",
    "  }",
    "  class FakeMarker {",
    "    constructor(options) {",
    "      this.content = options.content || null;",
    "      this.title = options.title || '';",
    "      this.position = options.position || null;",
    "      this._map = null;",
    "      state.markers.push(this);",
    "      this.map = options.map || null;",
    "    }",
    "    set map(value) {",
    "      if (this._map && this.content && this.content.parentNode === this._map.element) this._map.element.removeChild(this.content);",
    "      this._map = value || null;",
    "      if (this._map && this.content) this._map.element.append(this.content);",
    "    }",
    "    get map() { return this._map; }",
    "    setMap(value) { this.map = value; }",
    "  }",
    "  class FakePolyline {",
    "    constructor(options) {",
    "      this.options = options || {};",
    "      this._map = this.options.map || null;",
    "      state.polylines.push(this);",
    "    }",
    "    setMap(value) { this._map = value || null; }",
    "    get map() { return this._map; }",
    "  }",
    "  const maps = {",
    "    Map: FakeMap,",
    "    Polyline: FakePolyline,",
    "    Marker: FakeMarker,",
    "    SymbolPath: { CIRCLE: 0 },",
    "    importLibrary: async name => name === 'marker' ? { AdvancedMarkerElement: FakeMarker } : {},",
    "    marker: { AdvancedMarkerElement: FakeMarker }",
    "  };",
    "  window.google = { maps };",
    "})();"
  ].join("\n");
  await evaluate(`localStorage.setItem("sap-vietnam-google-places-key-v1", "smoke-google-map-key-789")`);
  const fakeGoogleMapsScript = await send("Page.addScriptToEvaluateOnNewDocument", { source: fakeGoogleMapsSource });
  await navigate("vehicle.html", 600);
  await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
  let googleMapReady = {};
  for (let attempt = 0; attempt < 80; attempt += 1) {
    googleMapReady = await evaluate(`({
      panelHidden: document.getElementById("vehicle-map-panel").hidden,
      googleMapClass: document.getElementById("vehicle-map").classList.contains("is-google-map"),
      leafletContainer: Boolean(document.querySelector("#vehicle-map.leaflet-container")),
      mapId: window.__googleMapTest?.maps?.[0]?.options?.mapId || "",
      pickDisabled: document.getElementById("vehicle-map-pick-from").disabled,
      hint: document.getElementById("vehicle-map-hint").textContent
    })`);
    if (googleMapReady.googleMapClass && !googleMapReady.pickDisabled) break;
    await sleep(100);
  }
  check(!googleMapReady.panelHidden && googleMapReady.googleMapClass && !googleMapReady.leafletContainer
    && googleMapReady.mapId === "DEMO_MAP_ID" && !googleMapReady.pickDisabled
    && googleMapReady.hint.includes("지도를 클릭해"),
    "지도 버튼으로 펼친 Google 지도가 준비되면 Google 지도로 표시하고 마커·경로·클릭 선택을 사용합니다",
    JSON.stringify(googleMapReady));
  await evaluate(`(() => {
    window.__vehicleGoogleMapRealFetch = window.fetch.bind(window);
    window.__vehicleGoogleMapFetchCalls = { nominatim: 0, osrm: 0 };
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input?.url || "";
      if (url.includes("nominatim.openstreetmap.org/reverse")) {
        const call = window.__vehicleGoogleMapFetchCalls.nominatim++;
        const data = call === 0
          ? { name: "Hoan Kiem Lake", address: { road: "Đinh Tiên Hoàng", suburb: "Hàng Trống" } }
          : { name: "Hanoi Opera House", address: { road: "Tràng Tiền", suburb: "Phan Chu Trinh" } };
        return Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      if (url.includes("router.project-osrm.org")) {
        window.__vehicleGoogleMapFetchCalls.osrm += 1;
        return Promise.resolve(new Response(JSON.stringify({
          code: "Ok",
          routes: [{ distance: 12345.6, duration: 1234.5, geometry: { type: "LineString", coordinates: [[105.85247, 21.02858], [105.8435, 21.0324], [105.8346, 21.0362]] } }]
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      return window.__vehicleGoogleMapRealFetch(input, init);
    };
    const start = document.getElementById("vehicle-start-time");
    start.value = "08:00";
    start.dispatchEvent(new Event("input", { bubbles: true }));
    window.__googleMapTest.maps[0].fireClick(21.02858, 105.85247);
  })()`);
  let googleMapFirstPick = {};
  for (let attempt = 0; attempt < 60; attempt += 1) {
    googleMapFirstPick = await evaluate(`({
      from: document.getElementById("vehicle-from").value,
      fromPins: document.querySelectorAll(".vehicle-pin-from").length,
      mapBounds: Boolean(window.__googleMapTest?.maps?.[0]?.bounds || window.__googleMapTest?.maps?.[0]?.center)
    })`);
    if (googleMapFirstPick.from === "Hoan Kiem Lake, Đinh Tiên Hoàng") break;
    await sleep(100);
  }
  await evaluate(`window.__googleMapTest.maps[0].fireClick(21.0362, 105.8346)`);
  let googleMapPicked = {};
  for (let attempt = 0; attempt < 80; attempt += 1) {
    googleMapPicked = await evaluate(`(() => {
      const state = window.__googleMapTest || { maps: [], markers: [], polylines: [] };
      const places = JSON.parse(localStorage.getItem("sap-vietnam-vehicle-places-v1") || "{}");
      return {
        from: document.getElementById("vehicle-from").value,
        to: document.getElementById("vehicle-to").value,
        startTime: document.getElementById("vehicle-start-time").value,
        endTime: document.getElementById("vehicle-end-time").value,
        distance: document.getElementById("vehicle-distance").value,
        status: document.getElementById("vehicle-route-status").textContent,
        fromPins: document.querySelectorAll(".vehicle-pin-from").length,
        toPins: document.querySelectorAll(".vehicle-pin-to").length,
        activeMarkers: state.markers.filter(marker => marker.map).length,
        activePolylines: state.polylines.filter(polyline => polyline.map).length,
        routePathLength: state.polylines.filter(polyline => polyline.map).at(-1)?.options?.path?.length || 0,
        bounds: state.maps[0]?.bounds || null,
        calls: window.__vehicleGoogleMapFetchCalls,
        fromCoord: places["hoan kiem lake, đinh tiên hoàng"] || null,
        toCoord: places["hanoi opera house, tràng tiền"] || null
      };
    })()`);
    if (googleMapPicked.to === "Hanoi Opera House, Tràng Tiền" && googleMapPicked.status.includes("도로 경로 OSRM")
      && googleMapPicked.activePolylines >= 1) break;
    await sleep(100);
  }
  check(googleMapFirstPick.from === "Hoan Kiem Lake, Đinh Tiên Hoàng" && googleMapFirstPick.fromPins === 1 && googleMapFirstPick.mapBounds
    && googleMapPicked.to === "Hanoi Opera House, Tràng Tiền"
    && googleMapPicked.startTime === "08:00" && googleMapPicked.endTime === "08:21" && googleMapPicked.distance === "12.3"
    && googleMapPicked.status.includes("도로 경로 OSRM") && googleMapPicked.status.includes("약 21분")
    && googleMapPicked.fromPins === 1 && googleMapPicked.toPins === 1
    && googleMapPicked.activeMarkers === 2 && googleMapPicked.activePolylines === 1 && googleMapPicked.routePathLength === 3
    && googleMapPicked.bounds?.north >= 21.0362 && googleMapPicked.bounds?.south <= 21.02858
    && googleMapPicked.calls.nominatim === 2 && googleMapPicked.calls.osrm >= 1
    && googleMapPicked.fromCoord?.lat === 21.02858 && googleMapPicked.toCoord?.lat === 21.0362,
    "Google 지도 클릭으로 출발·도착 위치를 고르면 마커·경로와 거리·도착 시간을 Google 지도에 반영합니다",
    JSON.stringify({ first: googleMapFirstPick, picked: googleMapPicked }));
  check(pageErrors.length === 0, "Google 지도 사용에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`document.getElementById("vehicle-google-key-clear").click()`);
  let googleMapClearedToLeaflet = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    googleMapClearedToLeaflet = await evaluate(`(() => {
      const state = window.__googleMapTest || { maps: [], markers: [], polylines: [] };
      return {
        leafletReady: Boolean(window.L && document.querySelector("#vehicle-map.leaflet-container") && !document.getElementById("vehicle-map-pick-from").disabled),
        googleMapClass: document.getElementById("vehicle-map").classList.contains("is-google-map"),
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1"),
        keyStatus: document.getElementById("vehicle-google-key-status").textContent,
        hint: document.getElementById("vehicle-map-hint").textContent,
        fromPins: document.querySelectorAll(".vehicle-pin-from").length,
        toPins: document.querySelectorAll(".vehicle-pin-to").length,
        routePaths: document.querySelectorAll("#vehicle-map .leaflet-overlay-pane path").length,
        activeMarkers: state.markers.filter(marker => marker.map).length,
        activePolylines: state.polylines.filter(polyline => polyline.map).length,
        routeStatus: document.getElementById("vehicle-route-status").textContent,
        fromValue: document.getElementById("vehicle-from").value,
        toValue: document.getElementById("vehicle-to").value
      };
    })()`);
    if (googleMapClearedToLeaflet.leafletReady && googleMapClearedToLeaflet.routePaths >= 1
      && googleMapClearedToLeaflet.fromPins === 1 && googleMapClearedToLeaflet.toPins === 1) break;
    await sleep(100);
  }
  check(googleMapClearedToLeaflet.leafletReady && !googleMapClearedToLeaflet.googleMapClass
    && googleMapClearedToLeaflet.storedKey === null
    && googleMapClearedToLeaflet.keyStatus.includes("키가 없어")
    && googleMapClearedToLeaflet.hint.includes("지도를 클릭해")
    && googleMapClearedToLeaflet.fromPins === 1 && googleMapClearedToLeaflet.toPins === 1
    && googleMapClearedToLeaflet.routePaths >= 1
    && googleMapClearedToLeaflet.activeMarkers === 0 && googleMapClearedToLeaflet.activePolylines === 0
    && googleMapClearedToLeaflet.routeStatus.includes("도로 경로 OSRM")
    && googleMapClearedToLeaflet.fromValue === "Hoan Kiem Lake, Đinh Tiên Hoàng"
    && googleMapClearedToLeaflet.toValue === "Hanoi Opera House, Tràng Tiền",
    "Google 지도 키를 삭제하면 기존 OpenStreetMap 지도로 바꾸고 마커·경로·입력값을 유지합니다",
    JSON.stringify(googleMapClearedToLeaflet));

  const googleMapCountBeforeResave = await evaluate(`window.__googleMapTest?.maps?.length || 0`);
  await evaluate(`(() => {
    const keyInput = document.getElementById("vehicle-google-key");
    keyInput.value = "smoke-google-map-key-789";
    document.getElementById("vehicle-google-key-save").click();
  })()`);
  let googleMapResaved = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    googleMapResaved = await evaluate(`(() => {
      const state = window.__googleMapTest || { maps: [], markers: [], polylines: [] };
      const maps = state.maps || [];
      const latest = maps[maps.length - 1] || null;
      return {
        mapCount: maps.length,
        googleMapClass: document.getElementById("vehicle-map").classList.contains("is-google-map"),
        leafletContainer: Boolean(document.querySelector("#vehicle-map.leaflet-container")),
        pickDisabled: document.getElementById("vehicle-map-pick-from").disabled,
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1"),
        keyStatus: document.getElementById("vehicle-google-key-status").textContent,
        fromPins: document.querySelectorAll(".vehicle-pin-from").length,
        toPins: document.querySelectorAll(".vehicle-pin-to").length,
        activeMarkers: state.markers.filter(marker => marker.map).length,
        activePolylines: state.polylines.filter(polyline => polyline.map).length,
        routePathLength: state.polylines.filter(polyline => polyline.map).at(-1)?.options?.path?.length || 0,
        latestBounds: latest?.bounds || null,
        routeStatus: document.getElementById("vehicle-route-status").textContent
      };
    })()`);
    if (googleMapResaved.mapCount > googleMapCountBeforeResave && googleMapResaved.googleMapClass
      && !googleMapResaved.pickDisabled && googleMapResaved.activePolylines >= 1) break;
    await sleep(100);
  }
  check(googleMapResaved.mapCount === googleMapCountBeforeResave + 1 && googleMapResaved.googleMapClass
    && !googleMapResaved.leafletContainer && !googleMapResaved.pickDisabled
    && googleMapResaved.storedKey === "smoke-google-map-key-789"
    && googleMapResaved.keyStatus.includes("저장했습니다")
    && googleMapResaved.fromPins === 1 && googleMapResaved.toPins === 1
    && googleMapResaved.activeMarkers === 2 && googleMapResaved.activePolylines === 1
    && googleMapResaved.routePathLength === 3
    && googleMapResaved.latestBounds?.north >= 21.0362 && googleMapResaved.latestBounds?.south <= 21.02858
    && googleMapResaved.routeStatus.includes("도로 경로 OSRM"),
    "OpenStreetMap 지도에서 같은 Google 지도 키를 다시 저장하면 기존 Google 지도로 돌아가 마커·경로를 복원합니다",
    JSON.stringify(googleMapResaved));

  await evaluate(`window.gm_authFailure?.()`);
  let googleMapAuthFallback = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    googleMapAuthFallback = await evaluate(`(() => {
      const state = window.__googleMapTest || { maps: [], markers: [], polylines: [] };
      return {
        leafletReady: Boolean(window.L && document.querySelector("#vehicle-map.leaflet-container") && !document.getElementById("vehicle-map-pick-from").disabled && !document.getElementById("vehicle-map-pick-to").disabled),
        googleMapClass: document.getElementById("vehicle-map").classList.contains("is-google-map"),
        hint: document.getElementById("vehicle-map-hint").textContent,
        fromPins: document.querySelectorAll(".vehicle-pin-from").length,
        toPins: document.querySelectorAll(".vehicle-pin-to").length,
        routePaths: document.querySelectorAll("#vehicle-map .leaflet-overlay-pane path").length,
        activeMarkers: state.markers.filter(marker => marker.map).length,
        activePolylines: state.polylines.filter(polyline => polyline.map).length,
        storedKey: localStorage.getItem("sap-vietnam-google-places-key-v1")
      };
    })()`);
    if (googleMapAuthFallback.leafletReady && googleMapAuthFallback.routePaths >= 1
      && googleMapAuthFallback.hint.includes("Google 지도를 불러오지 못해")) break;
    await sleep(100);
  }
  check(googleMapAuthFallback.leafletReady && !googleMapAuthFallback.googleMapClass
    && googleMapAuthFallback.hint.includes("Google 지도를 불러오지 못해 OpenStreetMap 지도로 표시합니다")
    && googleMapAuthFallback.fromPins === 1 && googleMapAuthFallback.toPins === 1
    && googleMapAuthFallback.routePaths >= 1
    && googleMapAuthFallback.activeMarkers === 0 && googleMapAuthFallback.activePolylines === 0
    && googleMapAuthFallback.storedKey === "smoke-google-map-key-789",
    "Google 지도 인증 오류가 나면 저장한 키는 유지하고 OpenStreetMap 지도로 안내합니다",
    JSON.stringify(googleMapAuthFallback));
  check(pageErrors.length === 0, "Google 지도 설정 변경·인증 대체에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`(() => {
    if (window.__vehicleGoogleMapRealFetch) window.fetch = window.__vehicleGoogleMapRealFetch;
    delete window.__vehicleGoogleMapRealFetch;
    delete window.__vehicleGoogleMapFetchCalls;
    localStorage.removeItem("sap-vietnam-google-places-key-v1");
  })()`);
  await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: fakeGoogleMapsScript.identifier });

  await evaluate(`localStorage.setItem("sap-vietnam-google-places-key-v1", "smoke-google-map-fallback-key")`);
  const googleMapRequestsBeforeFallback = googleMapsRequests.length;
  await navigate("vehicle.html", 600);
  await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
  let googleMapFallback = {};
  for (let attempt = 0; attempt < 100; attempt += 1) {
    googleMapFallback = await evaluate(`({
      panelHidden: document.getElementById("vehicle-map-panel").hidden,
      leafletReady: Boolean(window.L && document.querySelector("#vehicle-map.leaflet-container") && !document.getElementById("vehicle-map-pick-from").disabled),
      googleMapClass: document.getElementById("vehicle-map").classList.contains("is-google-map"),
      hint: document.getElementById("vehicle-map-hint").textContent,
      keyStatus: document.getElementById("vehicle-google-key-status").textContent,
      hasGoogleApi: Boolean(window.google?.maps?.Map)
    })`);
    if (googleMapFallback.leafletReady && googleMapFallback.hint.includes("Google 지도를 불러오지 못해")) break;
    await sleep(100);
  }
  const fallbackMapRequest = googleMapsRequests.slice(googleMapRequestsBeforeFallback)
    .find(url => url.includes("smoke-google-map-fallback-key")) || "";
  check(!googleMapFallback.panelHidden && googleMapFallback.leafletReady && !googleMapFallback.googleMapClass && !googleMapFallback.hasGoogleApi
    && googleMapFallback.hint.includes("Google 지도를 불러오지 못해 OpenStreetMap 지도로 표시합니다")
    && googleMapFallback.hint.includes("Maps JavaScript API")
    && googleMapFallback.keyStatus.includes("Google 지도와 장소 검색 결과")
    && fallbackMapRequest.includes("loading=async") && fallbackMapRequest.includes("libraries=marker")
    && fallbackMapRequest.includes("callback=__sapGoogleMapsReady"),
    "지도 버튼으로 연 뒤 Google 지도를 불러오지 못하면 요금이 발생하지 않는 기존 OpenStreetMap 지도로 대체하고 안내합니다",
    JSON.stringify({ fallback: googleMapFallback, request: fallbackMapRequest }));
  check(pageErrors.length === 0, "Google 지도 대체에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
  await evaluate(`localStorage.removeItem("sap-vietnam-google-places-key-v1")`);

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

  {
    const survivalSaved = () => evaluate(`JSON.parse(localStorage.getItem("sap-survival-save-v1"))`);
    const survivalDom = () => evaluate(`({
      stats: [...document.querySelectorAll("#survival-stats .survival-stat")].map(el => el.querySelector(".survival-stat-top")?.textContent || ""),
      inventory: Object.fromEntries([...document.querySelectorAll("#survival-inventory .survival-item")].map(el => [el.querySelector(".survival-dot").className.replace("survival-dot survival-dot-", "").replace("survival-dot ", ""), Number(el.querySelector("strong").textContent)])),
      tools: [...document.querySelectorAll("#survival-tools .survival-tool")].map(el => el.querySelector(".survival-tool-top span:last-child")?.textContent || ""),
      skills: [...document.querySelectorAll("#survival-skills .survival-skill")].map(el => el.querySelector(".survival-skill-top")?.textContent || ""),
      actions: [...document.querySelectorAll("#survival-actions button")].map(el => ({ id: el.dataset.action, text: el.textContent, disabled: el.disabled })),
      recipes: [...document.querySelectorAll("#survival-recipes button")].map(el => ({ id: el.dataset.recipe, disabled: el.disabled })),
      warnings: [...document.querySelectorAll("#survival-warnings .survival-warning")].map(el => el.textContent),
      log: [...document.querySelectorAll("#survival-log li")].map(el => el.textContent),
      day: document.getElementById("survival-day").textContent,
      clock: document.getElementById("survival-clock").textContent,
      place: document.getElementById("survival-place").textContent,
      save: document.getElementById("survival-save").textContent,
      reset: document.getElementById("survival-reset").textContent,
      overlayHidden: document.getElementById("survival-overlay").hidden,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    })`);
    const clickSurvivalRecipe = async (id, wait = 260) => {
      await evaluate(`document.querySelector('#survival-recipes button[data-recipe="${id}"]').click()`);
      await sleep(wait);
    };
    const clickSurvivalAction = async (id, wait = 280) => {
      await evaluate(`document.querySelector('#survival-actions button[data-action="${id}"]').click()`);
      await sleep(wait);
    };
    const clickSurvivalFood = async (key, wait = 240) => {
      await evaluate(`document.querySelector('#survival-foods button[data-food="${key}"]').click()`);
      await sleep(wait);
    };
    // 생존 RPG는 캔버스가 있는 survival.html에서만 시작하므로, 404 화면에서 계산용 스크립트를 불러와 저장 데이터를 만든 뒤 엽니다.
    const seedSurvival = async (mutator, wait = 420) => {
      await navigate("404.html", 80);
      await evaluate(`(async () => {
        if (!window.SAPSurvival) {
          await new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "assets/survival.js";
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
          });
        }
        const S = window.SAPSurvival;
        const world = S.createWorld();
        let state = null;
        try { state = JSON.parse(localStorage.getItem(S.SAVE_KEY) || "null"); } catch { state = null; }
        if (!state || state.version !== 1) state = S.createNewState(world);
        (${mutator.toString()})(state, S, world);
        localStorage.setItem(S.SAVE_KEY, JSON.stringify(state));
      })()`);
      await navigate("survival.html", wait);
    };

    await navigate("survival.html", 700);
    const survivalStart = await evaluate(`({
      api: Boolean(window.SAPSurvival),
      title: document.title,
      activeNav: [...document.querySelectorAll(".nav-submenu a.active")].map(link => link.textContent.trim()),
      day: document.getElementById("survival-day").textContent,
      clock: document.getElementById("survival-clock").textContent,
      place: document.getElementById("survival-place").textContent,
      stats: document.querySelectorAll("#survival-stats .survival-stat").length,
      items: document.querySelectorAll("#survival-inventory .survival-item").length,
      tools: document.querySelectorAll("#survival-tools .survival-tool").length,
      skills: document.querySelectorAll("#survival-skills .survival-skill").length,
      recipes: document.querySelectorAll("#survival-recipes button").length,
      recipesDisabled: [...document.querySelectorAll("#survival-recipes button")].every(button => button.disabled),
      log: document.querySelectorAll("#survival-log li").length,
      overlayHidden: document.getElementById("survival-overlay").hidden,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      canvas: (() => {
        const canvas = document.getElementById("survival-canvas");
        const pixel = canvas.getContext("2d").getImageData(480, 300, 1, 1).data;
        return { width: canvas.getBoundingClientRect().width, alpha: pixel[3], data: canvas.toDataURL("image/png").length };
      })()
    })`);
    check(survivalStart.api && survivalStart.title.includes("호모 사피엔스")
      && survivalStart.activeNav.includes("생존 RPG")
      && survivalStart.day === "1일차" && /^\d\d:\d\d$/.test(survivalStart.clock) && survivalStart.place.includes("야영지")
      && survivalStart.stats === 5 && survivalStart.items === 7 && survivalStart.tools === 2 && survivalStart.skills === 4
      && survivalStart.recipes === 4 && survivalStart.recipesDisabled && survivalStart.log >= 2
      && survivalStart.overlayHidden && survivalStart.overflow <= 1
      && survivalStart.canvas.width > 500 && survivalStart.canvas.alpha === 255 && survivalStart.canvas.data > 50000,
      "생존 RPG가 야영지와 5개 생존 수치·빈 가방·잠긴 제작 목록으로 시작하고 캔버스가 그려집니다", JSON.stringify(survivalStart));
    check(pageErrors.length === 0, "생존 RPG 첫 화면에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    const survivalSpawn = await evaluate(`window.SAPSurvival.SPAWN`);
    await evaluate(`window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", key: "d", bubbles: true }))`);
    await sleep(420);
    await evaluate(`window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d", bubbles: true })); window.dispatchEvent(new Event("pagehide"))`);
    const survivalMoved = await survivalSaved();
    check(survivalMoved.player.x > survivalSpawn.x + 15 && survivalMoved.player.dir === "right" && survivalMoved.clock > 450.5,
      "생존 RPG에서 키보드로 이동하고 페이지를 떠날 때 자동 저장합니다",
      JSON.stringify({ x: survivalMoved.player.x, spawnX: survivalSpawn.x, dir: survivalMoved.player.dir, clock: survivalMoved.clock }));
    check(pageErrors.length === 0, "생존 RPG 이동·저장에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    await seedSurvival((state, S, world) => {
      const node = world.nodes.filter(item => item.kind === "grass")
        .sort((a, b) => Math.hypot(a.x - S.CAMP.x, a.y - S.CAMP.y) - Math.hypot(b.x - S.CAMP.x, b.y - S.CAMP.y))[0];
      state.clock = 8 * 60;
      state.player.x = node.x; state.player.y = node.y; state.player.dir = "down";
      state.player.health = 100; state.player.hunger = 100; state.player.thirst = 100; state.player.energy = 100; state.player.bodyTemp = 36.5;
      state.tools = { knife: null, spear: null };
      state.inventory = { berry: 0, rawMeat: 0, cookedMeat: 0, grass: 0, branch: 0, stone: 0, flint: 0 };
      state.skills = { gather: 0, hunt: 0, fire: 0, craft: 0 };
      state.fires = []; state.leanTos = []; state.poisonUntil = 0;
    });
    const survivalPrompt = await evaluate(`document.getElementById("survival-action").textContent`);
    await evaluate(`document.getElementById("survival-action").click()`);
    await sleep(280);
    const survivalGathered = await survivalSaved();
    const survivalGatheredDom = await survivalDom();
    check(survivalPrompt.includes("마른풀") && survivalGathered.inventory.grass === 1 && survivalGathered.skills.gather > 0
      && survivalGatheredDom.inventory.grass === 1 && survivalGatheredDom.log[0]?.includes("마른풀"),
      "생존 RPG에서 주변 자원을 E로 채집하고 숙련도가 오릅니다",
      JSON.stringify({ prompt: survivalPrompt, inventory: survivalGathered.inventory, skills: survivalGathered.skills, log: survivalGatheredDom.log[0] }));
    await navigate("survival.html", 320);
    const survivalReloaded = await survivalDom();
    check(survivalReloaded.inventory.grass === 1 && survivalReloaded.skills.some(text => text.includes("Lv 1"))
      && survivalReloaded.save.includes("이어하기"),
      "생존 RPG 진행이 새로고침 뒤에도 이어집니다",
      JSON.stringify({ inventory: survivalReloaded.inventory, skills: survivalReloaded.skills, save: survivalReloaded.save }));
    check(pageErrors.length === 0, "생존 RPG 채집·이어하기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    await seedSurvival((state, S) => {
      state.clock = 13 * 60;
      state.player.x = S.SPAWN.x; state.player.y = S.SPAWN.y; state.player.dir = "up";
      state.player.health = 100; state.player.hunger = 100; state.player.thirst = 100; state.player.energy = 100; state.player.bodyTemp = 36.5;
      state.tools = { knife: null, spear: null };
      state.inventory = { berry: 2, rawMeat: 2, cookedMeat: 0, grass: 7, branch: 9, stone: 2, flint: 1 };
      state.skills = { gather: 0, hunt: 0, fire: 0, craft: 0 };
      state.stats = { haresHunted: 0, firesMade: 0, toolsCrafted: 0, daysSurvived: 0 };
      state.fires = []; state.leanTos = []; state.poisonUntil = 0;
    });
    await clickSurvivalRecipe("leanTo");
    await clickSurvivalRecipe("fire");
    await clickSurvivalRecipe("knife");
    await clickSurvivalRecipe("spear");
    const survivalCrafted = await survivalSaved();
    const survivalCraftedDom = await survivalDom();
    check(survivalCrafted.leanTos.length === 1 && survivalCrafted.fires.length === 1
      && survivalCrafted.tools.knife && survivalCrafted.tools.spear
      && survivalCrafted.tools.knife.dur === survivalCrafted.tools.knife.max
      && survivalCrafted.tools.spear.dur === survivalCrafted.tools.spear.max
      && survivalCrafted.inventory.stone === 0 && survivalCrafted.inventory.grass === 0
      && survivalCrafted.inventory.branch === 1 && survivalCrafted.inventory.flint === 1
      && survivalCrafted.skills.craft === 32 && survivalCrafted.skills.fire > 0
      && survivalCrafted.stats.toolsCrafted === 2 && survivalCrafted.stats.firesMade === 1
      && survivalCraftedDom.tools.every(text => /\d+ \/ \d+/.test(text))
      && survivalCraftedDom.actions.some(action => action.id === "cook" && !action.disabled)
      && survivalCraftedDom.actions.some(action => action.id === "refuel" && !action.disabled)
      && survivalCraftedDom.actions.some(action => action.id === "sleep" && !action.disabled),
      "생존 RPG에서 간이 잠자리·모닥불·돌칼·창을 제작하면 재료가 줄고 도구와 숙련도가 오릅니다",
      JSON.stringify({ tools: survivalCrafted.tools, inventory: survivalCrafted.inventory, skills: survivalCrafted.skills, stats: survivalCrafted.stats }));

    await clickSurvivalAction("cook");
    const survivalCooked = await survivalSaved();
    await clickSurvivalAction("refuel");
    const survivalRefueled = await survivalSaved();
    await clickSurvivalFood("cookedMeat");
    const survivalAteMeat = await survivalSaved();
    await clickSurvivalFood("berry");
    const survivalAteBerry = await survivalSaved();
    await evaluate(`(() => { window.__sapSmokeRandom = Math.random; Math.random = () => 0.01; })()`);
    await clickSurvivalFood("rawMeat");
    await evaluate(`(() => { Math.random = window.__sapSmokeRandom; delete window.__sapSmokeRandom; })()`);
    const survivalPoisoned = await survivalSaved();
    const survivalPoisonedDom = await survivalDom();
    check(survivalCooked.inventory.rawMeat === 1 && survivalCooked.inventory.cookedMeat === 1
      && survivalRefueled.fires[0].fuel > survivalCooked.fires[0].fuel + 170
      && survivalRefueled.skills.fire > survivalCooked.skills.fire
      && survivalRefueled.inventory.branch === 0
      && survivalAteMeat.inventory.cookedMeat === 0 && survivalAteMeat.inventory.berry === 2
      && survivalAteBerry.inventory.berry === 1
      && survivalPoisoned.inventory.rawMeat === 0 && survivalPoisoned.poisonUntil > survivalPoisoned.clock
      && survivalPoisonedDom.warnings.some(text => text.includes("배탈")),
      "생존 RPG에서 고기를 굽고 모닥불에 땔감을 넣고 먹으면 생고기 배탈 위험이 표시됩니다",
      JSON.stringify({ cooked: survivalCooked.inventory, fire: survivalRefueled.fires[0], berries: survivalAteBerry.inventory.berry, poisoned: survivalPoisonedDom.warnings }));
    check(pageErrors.length === 0, "생존 RPG 제작·요리·먹기에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    await seedSurvival((state, S) => {
      state.clock = 20 * 60;
      state.player.x = S.SPAWN.x; state.player.y = S.SPAWN.y; state.player.dir = "up";
      state.player.health = 90; state.player.hunger = 82; state.player.thirst = 84; state.player.energy = 60; state.player.bodyTemp = 36.4;
      state.tools = { knife: null, spear: null };
      state.inventory = { berry: 0, rawMeat: 0, cookedMeat: 0, grass: 0, branch: 0, stone: 0, flint: 0 };
      state.fires = []; state.leanTos = []; state.poisonUntil = 0;
      state.stats = { haresHunted: 0, firesMade: 0, toolsCrafted: 0, daysSurvived: 0 };
    });
    const survivalNightAction = await evaluate(`(() => {
      const button = document.querySelector('#survival-actions button[data-action="sleep"]');
      return { text: button?.textContent || "", disabled: button?.disabled ?? true, overlayHidden: document.getElementById("survival-overlay").hidden };
    })()`);
    await clickSurvivalAction("sleep", 360);
    const survivalSlept = await survivalSaved();
    const survivalSleptDom = await survivalDom();
    check(survivalNightAction.overlayHidden && survivalNightAction.text.includes("밤잠") && !survivalNightAction.disabled
      && survivalSlept.clock === 1800 && survivalSlept.stats.daysSurvived === 1
      && survivalSlept.player.energy === 100 && survivalSlept.player.bodyTemp >= 36.5
      && survivalSleptDom.day === "2일차" && survivalSleptDom.clock.startsWith("06:0"),
      "생존 RPG에서 밤잠을 자면 다음 날 06시에 기력이 회복됩니다",
      JSON.stringify({ action: survivalNightAction, clock: survivalSlept.clock, player: survivalSlept.player, day: survivalSleptDom.day, clockText: survivalSleptDom.clock }));
    check(pageErrors.length === 0, "생존 RPG 밤잠에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    await seedSurvival((state, S) => {
      state.clock = 22 * 60;
      state.player.x = S.SPAWN.x; state.player.y = S.SPAWN.y; state.player.dir = "up";
      state.player.health = 100; state.player.hunger = 90; state.player.thirst = 90; state.player.energy = 90; state.player.bodyTemp = 36.5;
      state.tools = { knife: null, spear: null };
      state.inventory = { berry: 0, rawMeat: 0, cookedMeat: 0, grass: 0, branch: 0, stone: 0, flint: 0 };
      state.fires = []; state.leanTos = []; state.poisonUntil = 0;
      state.predator.x = S.CAMP.x + 185; state.predator.y = S.CAMP.y; state.predator.returnAt = 0;
    }, 750);
    const survivalPredatorDom = await survivalDom();
    check(survivalPredatorDom.warnings.some(text => text.includes("표범")),
      "생존 RPG에서 밤 야영지 근처의 표범 위험을 경고합니다", JSON.stringify(survivalPredatorDom.warnings));
    check(pageErrors.length === 0, "생존 RPG 밤 표범 경고에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

    await seedSurvival((state, S, world) => {
      state.clock = 12 * 60;
      state.player.x = S.SPAWN.x; state.player.y = S.SPAWN.y; state.player.dir = "up";
      state.player.health = 0.08; state.player.hunger = 0; state.player.thirst = 60; state.player.energy = 70; state.player.bodyTemp = 36.5;
      state.inventory = { berry: 5, rawMeat: 3, cookedMeat: 1, grass: 4, branch: 3, stone: 2, flint: 1 };
      state.tools = { knife: { dur: 7, max: 24 }, spear: null };
      state.skills = { gather: 0, hunt: 0, fire: 0, craft: 0 };
      state.fires = [{ x: S.SPAWN.x, y: S.SPAWN.y - 22, fuel: 400 }];
      state.leanTos = [{ x: S.SPAWN.x, y: S.SPAWN.y - 26 }];
      state.poisonUntil = 0;
      state.predator.x = world.predatorSpawn.x; state.predator.y = world.predatorSpawn.y; state.predator.hp = S.PREDATOR_HP; state.predator.returnAt = 0;
      state.stats = { haresHunted: 0, firesMade: 0, toolsCrafted: 0, daysSurvived: 0 };
    }, 320);
    let survivalDeath = { hidden: true, title: "", text: "" };
    for (let attempt = 0; attempt < 30; attempt += 1) {
      survivalDeath = await evaluate(`({
        hidden: document.getElementById("survival-overlay").hidden,
        title: document.getElementById("survival-overlay-title").textContent,
        text: document.getElementById("survival-overlay-text").textContent
      })`);
      if (!survivalDeath.hidden) break;
      await sleep(150);
    }
    const survivalDeadSave = await survivalSaved();
    await evaluate(`document.getElementById("survival-revive").click()`);
    await sleep(320);
    const survivalRevived = await survivalSaved();
    const survivalRevivedDom = await survivalDom();
    check(!survivalDeath.hidden && survivalDeath.title.includes("쓰러졌") && survivalDeath.text.includes("굶주림")
      && survivalDeadSave.player.health > 0,
      "생존 RPG에서 굶주림으로 쓰러지면 사망 안내를 표시하고 기존 저장을 유지합니다",
      JSON.stringify({ overlay: survivalDeath, savedHealth: survivalDeadSave.player.health }));
    check(survivalRevived.clock === 1800 && survivalRevived.stats.daysSurvived === 1
      && survivalRevived.player.x === survivalSpawn.x && survivalRevived.player.y === survivalSpawn.y
      && survivalRevived.player.health === 55 && survivalRevived.player.hunger === 45
      && survivalRevived.player.thirst === 42 && survivalRevived.player.energy === 55 && survivalRevived.player.bodyTemp === 36.5
      && survivalRevived.inventory.berry === 2 && survivalRevived.inventory.rawMeat === 1 && survivalRevived.inventory.cookedMeat === 0
      && survivalRevived.inventory.grass === 2 && survivalRevived.inventory.branch === 1 && survivalRevived.inventory.stone === 1 && survivalRevived.inventory.flint === 0
      && survivalRevived.tools.knife?.dur === 7 && survivalRevived.tools.knife?.max === 24
      && survivalRevived.fires.length === 1 && survivalRevived.leanTos.length === 1
      && survivalRevivedDom.overlayHidden && survivalRevivedDom.day === "2일차" && survivalRevivedDom.clock.startsWith("06:0")
      && survivalRevivedDom.place.includes("야영지"),
      "생존 RPG에서 다음 날 아침 야영지로 부활하며 음식·재료는 절반만 남고 도구·불·잠자리는 유지됩니다",
      JSON.stringify({ player: survivalRevived.player, inventory: survivalRevived.inventory, tools: survivalRevived.tools, day: survivalRevivedDom.day }));

    await evaluate(`document.getElementById("survival-reset").click()`);
    await sleep(180);
    const survivalConfirmDom = await survivalDom();
    const survivalConfirmSave = await survivalSaved();
    check(survivalConfirmDom.reset.includes("정말 초기화") && survivalConfirmSave.player.health === 55
      && survivalConfirmSave.inventory.berry === 2 && survivalConfirmDom.day === "2일차",
      "생존 RPG의 처음부터는 첫 클릭에서 확인을 묻고 진행을 유지합니다",
      JSON.stringify({ reset: survivalConfirmDom.reset, day: survivalConfirmDom.day, health: survivalConfirmSave.player.health }));
    await evaluate(`document.getElementById("survival-reset").click()`);
    await sleep(300);
    const survivalResetSave = await survivalSaved();
    const survivalResetDom = await survivalDom();
    check(survivalResetSave.clock === 450 && survivalResetSave.player.x === survivalSpawn.x && survivalResetSave.player.y === survivalSpawn.y
      && survivalResetSave.player.health === 100 && Object.values(survivalResetSave.inventory).every(value => value === 0)
      && !survivalResetSave.tools.knife && !survivalResetSave.tools.spear
      && survivalResetSave.fires.length === 0 && survivalResetSave.leanTos.length === 0
      && Object.values(survivalResetSave.skills).every(value => value === 0) && survivalResetSave.stats.daysSurvived === 0
      && survivalResetDom.day === "1일차" && /^07:3\d$/.test(survivalResetDom.clock)
      && survivalResetDom.reset === "처음부터" && survivalResetDom.log.length >= 2 && survivalResetDom.overlayHidden,
      "생존 RPG의 처음부터를 한 번 더 누르면 1일차 야영지에서 새로 시작합니다",
      JSON.stringify({ clock: survivalResetSave.clock, inventory: survivalResetSave.inventory, day: survivalResetDom.day, clockText: survivalResetDom.clock, reset: survivalResetDom.reset }));
    check(pageErrors.length === 0, "생존 RPG 사망·부활·초기화에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
  }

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
    mapCollapsed: document.getElementById("vehicle-map-panel")?.hidden === true
      && !document.querySelector("#vehicle-map.leaflet-container"),
    mapToggleVisible: document.getElementById("vehicle-map-toggle")?.getClientRects().length > 0,
    monthCollapsed: document.getElementById("vehicle-monthly-panel")?.hidden === true
      && document.getElementById("vehicle-month").getClientRects().length === 0,
    monthToggleVisible: document.getElementById("vehicle-monthly-toggle")?.getClientRects().length > 0,
    autoEnd: Boolean(document.getElementById("vehicle-end-auto")),
    submitVisible: Boolean(document.querySelector("#vehicle-segment-form button[type=submit]")?.getClientRects().length)
  })`);
  check(mobileVehicle.overflow <= 1 && mobileVehicle.form && mobileVehicle.mapCollapsed && mobileVehicle.mapToggleVisible
    && mobileVehicle.monthCollapsed && mobileVehicle.monthToggleVisible
    && mobileVehicle.autoEnd && mobileVehicle.submitVisible,
    "모바일 차량 기록에서 지도·월별 요약은 접힌 채 버튼·자동 계산 입력 양식과 저장 버튼이 보이고 가로 스크롤이 없습니다", JSON.stringify(mobileVehicle));
  await evaluate(`document.getElementById("vehicle-map-toggle").click()`);
  const mobileVehicleMap = await evaluate(`({
    map: Boolean(document.getElementById("vehicle-map")?.getBoundingClientRect().height > 100),
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(mobileVehicleMap.map && mobileVehicleMap.overflow <= 1,
    "모바일 차량 기록에서 지도 버튼을 누르면 지도가 펼쳐지고 가로 스크롤이 없습니다", JSON.stringify(mobileVehicleMap));
  await evaluate(`document.getElementById("vehicle-monthly-toggle").click()`);
  const mobileVehicleMonth = await evaluate(`({
    visible: document.getElementById("vehicle-monthly-panel").getClientRects().length > 0
      && document.getElementById("vehicle-month").getClientRects().length > 0,
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  check(mobileVehicleMonth.visible && mobileVehicleMonth.overflow <= 1,
    "모바일 차량 기록에서 월별 요약 버튼을 누르면 월별 요약이 펼쳐지고 가로 스크롤이 없습니다", JSON.stringify(mobileVehicleMonth));
  const mobileVehicleSuggest = await evaluate(`(() => {
    const input = document.getElementById("vehicle-from");
    input.scrollIntoView({ block: "center" });
    input.focus();
    input.value = "신라모노그램 하노이";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const panel = document.getElementById("vehicle-from-suggest-panel");
    const option = panel.querySelector(".vehicle-suggestion");
    const rect = option?.getBoundingClientRect();
    const hit = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 12)) : null;
    return {
      expanded: input.getAttribute("aria-expanded"),
      hidden: panel.hidden,
      optionName: option?.querySelector(".vehicle-suggestion-name")?.textContent || "",
      layerOk: Boolean(option && hit && option.contains(hit)),
      overflow: document.documentElement.scrollWidth - window.innerWidth
    };
  })()`);
  check(mobileVehicleSuggest.expanded === "true" && !mobileVehicleSuggest.hidden
    && mobileVehicleSuggest.optionName === "신라모노그램 하노이" && mobileVehicleSuggest.layerOk
    && mobileVehicleSuggest.overflow <= 1,
    "모바일에서도 저장된 위치 추천 목록이 입력칸 아래에 가려지지 않고 표시됩니다", JSON.stringify(mobileVehicleSuggest));
  check(pageErrors.length === 0, "모바일 차량 기록에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await navigate("nearby.html", 600);
  const mobileNearby = await evaluate(`(() => {
    const map = document.getElementById("nearby-map");
    const fallback = document.getElementById("nearby-map-fallback");
    const list = document.getElementById("nearby-list");
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      heading: document.querySelector("h1")?.textContent || "",
      filters: [...document.querySelectorAll("#nearby-filters button")].filter(button => button.getClientRects().length > 0).length,
      items: list?.querySelectorAll(".nearby-item").length || 0,
      columns: getComputedStyle(list).gridTemplateColumns.split(" ").length,
      mapHeight: map ? map.getBoundingClientRect().height : 0,
      fallbackVisible: fallback ? fallback.getClientRects().length > 0 : false
    };
  })()`);
  check(mobileNearby.overflow <= 1 && mobileNearby.heading.includes("호텔 주변")
    && mobileNearby.filters === 6 && mobileNearby.items === 13 && mobileNearby.columns === 1
    && (mobileNearby.mapHeight > 250 || mobileNearby.fallbackVisible),
    "모바일 호텔 주변 지도에서 시설 목록이 한 열로 표시되고 가로 스크롤이 없습니다", JSON.stringify(mobileNearby));
  check(pageErrors.length === 0, "모바일 호텔 주변 지도에서 스크립트 오류가 없습니다", pageErrors.join(" | "));

  await evaluate(`localStorage.removeItem("sap-survival-save-v1")`);
  await navigate("survival.html", 600);
  const mobileSurvival = await evaluate(`({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    day: document.getElementById("survival-day").textContent,
    canvasWidth: document.getElementById("survival-canvas").getBoundingClientRect().width,
    dpad: document.querySelectorAll(".survival-dpad-btn").length,
    actionVisible: document.getElementById("survival-action").getClientRects().length > 0,
    stats: document.querySelectorAll("#survival-stats .survival-stat").length
  })`);
  check(mobileSurvival.overflow <= 1 && mobileSurvival.day === "1일차" && mobileSurvival.canvasWidth > 300
    && mobileSurvival.dpad === 4 && mobileSurvival.actionVisible && mobileSurvival.stats === 5,
    "모바일 생존 RPG에 가로 스크롤이 없고 캔버스와 이동·행동 버튼이 보입니다", JSON.stringify(mobileSurvival));
  const mobileSurvivalSpawnX = await evaluate(`window.SAPSurvival.SPAWN.x`);
  await evaluate(`(() => {
    const button = document.querySelector('.survival-dpad-btn[data-dir="right"]');
    button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", button: 0, bubbles: true, cancelable: true }));
  })()`);
  await sleep(120);
  const mobileSurvivalPressed = await evaluate(`document.querySelector('.survival-dpad-btn[data-dir="right"]').classList.contains("is-pressed")`);
  await sleep(380);
  await evaluate(`(() => {
    const button = document.querySelector('.survival-dpad-btn[data-dir="right"]');
    button.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, pointerType: "touch", button: 0, bubbles: true }));
    window.dispatchEvent(new Event("pagehide"));
  })()`);
  const mobileSurvivalSave = await evaluate(`JSON.parse(localStorage.getItem("sap-survival-save-v1"))`);
  const mobileSurvivalReleased = await evaluate(`!document.querySelector('.survival-dpad-btn[data-dir="right"]').classList.contains("is-pressed")`);
  check(mobileSurvivalPressed && mobileSurvivalReleased
    && mobileSurvivalSave.player.x > mobileSurvivalSpawnX + 15 && mobileSurvivalSave.player.dir === "right",
    "모바일 생존 RPG에서 방향 버튼을 누르는 동안 이동하고 떼면 멈추며 자동 저장됩니다",
    JSON.stringify({ pressed: mobileSurvivalPressed, released: mobileSurvivalReleased, x: mobileSurvivalSave?.player?.x, spawnX: mobileSurvivalSpawnX, dir: mobileSurvivalSave?.player?.dir }));
  check(pageErrors.length === 0, "모바일 생존 RPG에서 스크립트 오류가 없습니다", pageErrors.join(" | "));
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
