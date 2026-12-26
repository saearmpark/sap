/* 호모 사피엔스 — 첫 생존자: 2D 탑다운 생존 RPG.
   지도·시간·숙련도·저장 정리처럼 화면 없이 계산하는 부분은 window.SAPSurvival로 노출합니다. */
(() => {
  "use strict";

  const SAVE_KEY = "sap-survival-save-v1";
  const SAVE_VERSION = 1;
  const TILE = 32;
  const WORLD_COLS = 48;
  const WORLD_ROWS = 36;
  const WORLD_W = TILE * WORLD_COLS;
  const WORLD_H = TILE * WORLD_ROWS;
  const VIEW_W = 960;
  const VIEW_H = 600;
  const DAY_MINUTES = 1440;
  const REAL_DAY_SECONDS = 600;
  const MINUTES_PER_REAL_SECOND = DAY_MINUTES / REAL_DAY_SECONDS;
  const START_CLOCK = 7 * 60 + 30;

  // ---------- 지도 배치 ----------
  const CAMP = Object.freeze({ x: 24 * TILE, y: 21.5 * TILE });
  const SPAWN = Object.freeze({ x: CAMP.x, y: CAMP.y + 72 });
  const POND = Object.freeze({ x: 17 * TILE, y: 19 * TILE, rx: 2.9 * TILE, ry: 2.2 * TILE });
  const CAMP_DIRT = Object.freeze({ x: CAMP.x, y: CAMP.y + 16, rx: 112, ry: 90 });
  const SHRUB_ZONES = Object.freeze([
    Object.freeze({ x: 35 * TILE, y: 10 * TILE, rx: 6.2 * TILE, ry: 4.6 * TILE }),
    Object.freeze({ x: 41.5 * TILE, y: 26 * TILE, rx: 5.5 * TILE, ry: 5.0 * TILE }),
    Object.freeze({ x: 17.5 * TILE, y: 5.5 * TILE, rx: 4.1 * TILE, ry: 3.0 * TILE }),
    Object.freeze({ x: 29 * TILE, y: 31 * TILE, rx: 5.5 * TILE, ry: 3.0 * TILE }),
    Object.freeze({ x: 21 * TILE, y: 12 * TILE, rx: 3.0 * TILE, ry: 2.0 * TILE })
  ]);
  const ROCK_ZONE = Object.freeze({ x: 41.5 * TILE, y: 7 * TILE, rx: 7.0 * TILE, ry: 5.0 * TILE });
  const TREE_SPOTS = Object.freeze([
    [14.5, 6.0], [20.5, 4.5], [25.5, 8.0], [30.0, 15.5], [34.0, 5.0], [42.0, 13.5],
    [44.8, 21.5], [42.5, 30.5], [34.5, 33.5], [24.5, 31.5], [10.8, 12.5], [16.0, 29.5]
  ]);
  const HARE_SPOTS = Object.freeze([[31, 15], [37.5, 25], [16.5, 10.5], [29.5, 29.5], [42.5, 16.5]]);

  // ---------- 생존 규칙 ----------
  const CAMP_SAFE_RADIUS = 150;
  const CAMP_WARM_RADIUS = 160;
  const FIRE_WARM_RADIUS = 86;
  const FIRE_SAFE_RADIUS = 112;
  const LEANTO_SLEEP_RADIUS = 76;
  const GATHER_RADIUS = 50;
  const DRINK_RADIUS = 28;
  const MAX_FIRES = 6;
  const MAX_LEANTOS = 6;
  const HARE_HP = 2;
  const PREDATOR_HP = 12;
  const PREDATOR_FLEE_HP = 5;
  const RAW_MEAT_POISON_CHANCE = 0.55;
  const POISON_MINUTES = 240;
  const FIRE_BASE_FUEL_MIN = 720;
  const FIRE_FUEL_PER_LEVEL = 120;
  const FIRE_REFUEL_MIN = 180;
  const FIRE_REFUEL_PER_LEVEL = 30;
  const SKILL_STEPS = [0, 12, 30, 55, 90];
  const NODE_PICK_XP = 2;

  const ITEMS = Object.freeze({
    berry: { name: "베리", dot: "berry", regrow: 840, max: 3, action: "베리 딸기" },
    rawMeat: { name: "생고기", dot: "rawMeat" },
    cookedMeat: { name: "구운 고기", dot: "cookedMeat" },
    grass: { name: "마른풀", dot: "grass", regrow: 660, max: 2, action: "마른풀 줍기" },
    branch: { name: "나뭇가지", dot: "branch", regrow: 780, max: 2, action: "나뭇가지 줍기" },
    stone: { name: "돌", dot: "stone", regrow: 1080, max: 2, action: "돌 줍기" },
    flint: { name: "부싯돌", dot: "flint", regrow: 1320, max: 1, action: "부싯돌 줍기" }
  });
  const ITEM_KEYS = Object.freeze(["berry", "rawMeat", "cookedMeat", "grass", "branch", "stone", "flint"]);
  const NODE_KINDS = Object.freeze(["berry", "grass", "branch", "stone", "flint"]);
  const RECIPES = Object.freeze([
    Object.freeze({ id: "knife", name: "돌칼", tool: "knife", costs: Object.freeze({ stone: 1, branch: 1, grass: 1 }), desc: "사냥과 해체를 돕는 도구. 쓸 때마다 내구도가 줄어듭니다." }),
    Object.freeze({ id: "spear", name: "창", tool: "spear", costs: Object.freeze({ branch: 2, stone: 1, grass: 1 }), desc: "사거리와 피해가 커 사냥과 포식자 대응에 유리합니다." }),
    Object.freeze({ id: "fire", name: "모닥불", needsFlint: true, costs: Object.freeze({ grass: 2, branch: 2 }), desc: "몸을 녹이고 고기를 굽습니다. 부싯돌이 필요합니다(소모하지 않음)." }),
    Object.freeze({ id: "leanTo", name: "간이 잠자리", costs: Object.freeze({ branch: 3, grass: 3 }), desc: "야영지 밖에서 잠을 잘 수 있는 곳을 만듭니다." })
  ]);
  const SKILL_META = Object.freeze({
    gather: { name: "채집", desc: "채집할 때 보너스 재료를 얻을 확률이 오릅니다." },
    hunt: { name: "사냥", desc: "사냥 명중률이 오르고 Lv 4부터 피해가 1 늘어납니다." },
    fire: { name: "불", desc: "모닥불과 땔감이 더 오래 타오릅니다." },
    craft: { name: "제작", desc: "만드는 도구의 최대 내구도가 늘어납니다." }
  });
  const SKILL_KEYS = Object.freeze(["gather", "hunt", "fire", "craft"]);
  const GOALS = Object.freeze([3, 7, 14]);
  const DIR_VECTORS = Object.freeze({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] });
  const TAU = Math.PI * 2;

  // ---------- 기본 계산 ----------
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function hash2(x, y, seed = 0) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function mulberry32(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value + 0x6d2b79f5) >>> 0;
      let t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function inEllipse(zone, x, y, scale = 1) {
    const dx = (x - zone.x) / (zone.rx * scale);
    const dy = (y - zone.y) / (zone.ry * scale);
    return dx * dx + dy * dy <= 1;
  }

  // ---------- 시간 ----------
  function dayOfClock(clock) {
    return Math.floor(Math.max(0, clock) / DAY_MINUTES) + 1;
  }

  function minuteOfClock(clock) {
    return ((clock % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  }

  function formatClock(minute) {
    const value = ((Math.floor(minute) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return `${pad2(Math.floor(value / 60))}:${pad2(value % 60)}`;
  }

  // 0 = 한낮, 1 = 한밤중. 해질녘과 동트는 시간대는 부드럽게 오갑니다.
  function nightFactor(minute) {
    const m = ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    const duskStart = 17.5 * 60;
    const duskEnd = 19.5 * 60;
    const dawnStart = 4.5 * 60;
    const dawnEnd = 6.5 * 60;
    if (m >= duskStart && m < duskEnd) return (m - duskStart) / (duskEnd - duskStart);
    if (m >= duskEnd || m < dawnStart) return 1;
    if (m >= dawnStart && m < dawnEnd) return 1 - (m - dawnStart) / (dawnEnd - dawnStart);
    return 0;
  }

  function periodLabel(minute) {
    const hour = minute / 60;
    if (hour < 5.5) return "밤";
    if (hour < 7) return "새벽";
    if (hour < 12) return "오전";
    if (hour < 17) return "오후";
    if (hour < 19.5) return "해질녘";
    return "밤";
  }

  function isNightClock(clock) {
    const minute = minuteOfClock(clock);
    return minute >= 19 * 60 || minute < 5 * 60 + 30;
  }

  // ---------- 숙련도 ----------
  function skillLevel(xp) {
    const value = Math.max(0, Number(xp) || 0);
    let level = 1;
    for (let index = 1; index < SKILL_STEPS.length; index += 1) {
      if (value >= SKILL_STEPS[index]) level = index + 1;
    }
    return level;
  }

  function skillProgress(xp) {
    const current = Math.max(0, Number(xp) || 0);
    const level = skillLevel(current);
    if (level >= SKILL_STEPS.length) {
      return { level, into: 1, need: 1, percent: 100, maxed: true, current };
    }
    const start = SKILL_STEPS[level - 1];
    const next = SKILL_STEPS[level];
    const into = current - start;
    const need = next - start;
    return { level, into, need, percent: clamp(Math.round((into / need) * 100), 0, 100), maxed: false, current };
  }

  function gatherBonusChance(xp) {
    return (skillLevel(xp) - 1) * 0.16;
  }

  function toolMaxDurability(kind, craftXp) {
    const base = kind === "spear" ? 20 : 24;
    return base + (skillLevel(craftXp) - 1) * 4;
  }

  function fireFuelFor(fireXp) {
    return FIRE_BASE_FUEL_MIN + (skillLevel(fireXp) - 1) * FIRE_FUEL_PER_LEVEL;
  }

  function refuelAmountFor(fireXp) {
    return FIRE_REFUEL_MIN + (skillLevel(fireXp) - 1) * FIRE_REFUEL_PER_LEVEL;
  }

  // ---------- 물길과 지명 ----------
  function riverCenterX(y) {
    const t = y / TILE;
    return TILE * (7.8 + 2.6 * Math.sin(t * 0.33) + t * 0.09);
  }

  function riverHalfWidth(y) {
    const t = y / TILE;
    return TILE * (1.9 + 0.35 * Math.sin(t * 0.5 + 1));
  }

  function isWaterAt(x, y, margin = 0) {
    if (Math.abs(x - riverCenterX(y)) < riverHalfWidth(y) + margin) return true;
    const dx = (x - POND.x) / (POND.rx + margin);
    const dy = (y - POND.y) / (POND.ry + margin);
    return dx * dx + dy * dy < 1;
  }

  function riverEdgeDistance(x, y) {
    return Math.abs(x - riverCenterX(y)) - riverHalfWidth(y);
  }

  function pondEdgeDistance(x, y) {
    const nx = (x - POND.x) / (POND.rx || 1);
    const ny = (y - POND.y) / (POND.ry || 1);
    return (Math.hypot(nx, ny) - 1) * Math.min(POND.rx, POND.ry);
  }

  // 물가 가장자리까지 남은 거리(px). 물속이면 0입니다.
  function waterEdgeDistance(x, y) {
    const distance = Math.min(riverEdgeDistance(x, y), pondEdgeDistance(x, y));
    return distance <= 0 ? 0 : distance;
  }

  function getPlaceName(x, y) {
    if (Math.hypot(x - CAMP.x, y - CAMP.y) <= CAMP_SAFE_RADIUS + 8) return "무리의 야영지";
    const riverDistance = riverEdgeDistance(x, y);
    const pondDistance = pondEdgeDistance(x, y);
    if (Math.min(riverDistance, pondDistance) <= 46) return riverDistance <= pondDistance ? "강가" : "물웅덩이";
    if (inEllipse(ROCK_ZONE, x, y, 0.97)) return "바위 지대";
    for (const zone of SHRUB_ZONES) {
      if (inEllipse(zone, x, y, 1)) return "관목숲";
    }
    return "사바나 초원";
  }

  // ---------- 월드 생성 ----------
  function createWorld() {
    const trees = TREE_SPOTS.map(([tx, ty], index) => {
      const rng = mulberry32(0x7a11 + index * 131);
      return {
        id: `tree-${index}`,
        x: tx * TILE,
        y: ty * TILE,
        kind: rng() < 0.55 ? "acacia" : "scrub",
        size: 0.86 + rng() * 0.3
      };
    }).filter((tree) => !isWaterAt(tree.x, tree.y, 16)
      && Math.hypot(tree.x - CAMP.x, tree.y - CAMP.y) > 120
      && !inEllipse(CAMP_DIRT, tree.x, tree.y, 1));

    const nodes = [];
    const nodeRng = mulberry32(0x51a7c0de);
    const canPlaceNode = (x, y, gap) => {
      if (x < 24 || y < 24 || x > WORLD_W - 24 || y > WORLD_H - 24) return false;
      if (isWaterAt(x, y, 15) || waterEdgeDistance(x, y) < 7) return false;
      if (Math.hypot(x - CAMP.x, y - CAMP.y) < 115) return false;
      for (const tree of trees) {
        if (Math.hypot(x - tree.x, y - tree.y) < 42) return false;
      }
      for (const node of nodes) {
        if (Math.hypot(x - node.x, y - node.y) < gap) return false;
      }
      return true;
    };
    const placeNode = (kind, x, y, gap = 30) => {
      if (!canPlaceNode(x, y, gap)) return false;
      const info = ITEMS[kind];
      nodes.push({
        id: `n${nodes.length}`,
        kind,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        max: info.max,
        regrow: info.regrow
      });
      return true;
    };
    const scatter = (kind, count, pick, options = {}) => {
      const gap = options.gap ?? 30;
      const tries = options.tries ?? 140;
      let placed = 0;
      for (let attempt = 0; placed < count && attempt < count * tries; attempt += 1) {
        const point = pick(nodeRng);
        if (placeNode(kind, point.x, point.y, gap)) placed += 1;
      }
    };
    const ringAroundCamp = (minRadius, maxRadius) => (rng) => {
      const angle = rng() * Math.PI * 2;
      const radius = minRadius + rng() * (maxRadius - minRadius);
      return { x: CAMP.x + Math.cos(angle) * radius, y: CAMP.y + Math.sin(angle) * radius };
    };
    const placeStarter = (kind, count) => {
      let placed = 0;
      const pick = ringAroundCamp(134, 230);
      for (let attempt = 0; placed < count && attempt < 700; attempt += 1) {
        const point = pick(nodeRng);
        if (placeNode(kind, point.x, point.y, 30)) placed += 1;
      }
    };
    const randomLand = (rng) => ({ x: 46 + rng() * (WORLD_W - 92), y: 46 + rng() * (WORLD_H - 92) });
    const inZone = (rng, zone, inner = 0, outer = 1) => {
      const angle = rng() * Math.PI * 2;
      const radius = inner + rng() * (outer - inner);
      return { x: zone.x + Math.cos(angle) * zone.rx * radius, y: zone.y + Math.sin(angle) * zone.ry * radius };
    };
    const inShrub = (rng, inner, outer) => inZone(rng, SHRUB_ZONES[Math.floor(rng() * SHRUB_ZONES.length)], inner, outer);

    // 야영지 주변에서 바로 시작할 수 있는 기본 재료
    placeStarter("grass", 4);
    placeStarter("branch", 3);
    placeStarter("stone", 2);
    placeStarter("berry", 3);

    // 물웅덩이 기슭의 부싯돌
    let pondFlint = 0;
    for (let attempt = 0; pondFlint < 2 && attempt < 400; attempt += 1) {
      const angle = -1.0 + nodeRng() * 2.3;
      const x = POND.x + Math.cos(angle) * (POND.rx + 30 + nodeRng() * 18);
      const y = POND.y + Math.sin(angle) * (POND.ry + 28 + nodeRng() * 16);
      if (placeNode("flint", x, y, 26)) pondFlint += 1;
    }

    // 강기슭의 부싯돌
    let riverFlint = 0;
    for (let attempt = 0; riverFlint < 3 && attempt < 700; attempt += 1) {
      const y = 90 + nodeRng() * (WORLD_H - 180);
      const side = nodeRng() < 0.5 ? -1 : 1;
      const x = riverCenterX(y) + side * (riverHalfWidth(y) + 22 + nodeRng() * 14);
      if (placeNode("flint", x, y, 28)) riverFlint += 1;
    }

    // 관목숲의 베리·나뭇가지, 초원의 마른풀, 바위 지대의 돌·부싯돌
    scatter("berry", 11, (rng) => {
      let point = inShrub(rng, 0.25, 0.86);
      for (let guard = 0; guard < 12 && inEllipse(ROCK_ZONE, point.x, point.y, 0.9); guard += 1) {
        point = inShrub(rng, 0.25, 0.86);
      }
      return point;
    });
    scatter("branch", 17, (rng) => (rng() < 0.7 ? inShrub(rng, 0.8, 1.28) : randomLand(rng)));
    scatter("grass", 22, (rng) => {
      let point = randomLand(rng);
      for (let guard = 0; guard < 12 && inEllipse(ROCK_ZONE, point.x, point.y, 0.92); guard += 1) {
        point = randomLand(rng);
      }
      return point;
    });
    scatter("stone", 12, (rng) => (rng() < 0.72 ? inZone(rng, ROCK_ZONE, 0, 0.86) : randomLand(rng)));
    scatter("flint", 6, (rng) => inZone(rng, ROCK_ZONE, 0, 0.84));

    const hares = HARE_SPOTS.map(([tx, ty], index) => {
      let x = tx * TILE;
      let y = ty * TILE;
      if (isWaterAt(x, y, 22)) {
        const angle = 0.7 + index * 1.32;
        x = clamp(CAMP.x + Math.cos(angle) * 430, 50, WORLD_W - 50);
        y = clamp(CAMP.y + Math.sin(angle) * 360, 50, WORLD_H - 50);
      }
      return { id: `hare-${index}`, spawnX: Math.round(x), spawnY: Math.round(y) };
    });

    let predatorSpawn = { x: 43 * TILE, y: 6 * TILE };
    if (isWaterAt(predatorSpawn.x, predatorSpawn.y, 20)) predatorSpawn = { x: ROCK_ZONE.x, y: ROCK_ZONE.y };

    return {
      nodes,
      trees,
      hares,
      predatorSpawn,
      npcs: [
        { x: CAMP.x - 56, y: CAMP.y + 22, tone: 0 },
        { x: CAMP.x + 58, y: CAMP.y + 16, tone: 1 }
      ],
      campLeanTo: { x: CAMP.x, y: CAMP.y - 82 }
    };
  }

  function createNewState(world) {
    const inventory = {};
    for (const key of ITEM_KEYS) inventory[key] = 0;
    return {
      version: SAVE_VERSION,
      clock: START_CLOCK,
      player: {
        x: SPAWN.x,
        y: SPAWN.y,
        dir: "up",
        health: 100,
        hunger: 78,
        thirst: 72,
        energy: 86,
        bodyTemp: 36.5
      },
      inventory,
      tools: { knife: null, spear: null },
      skills: { gather: 0, hunt: 0, fire: 0, craft: 0 },
      nodes: {},
      fires: [],
      leanTos: [],
      hares: world.hares.map((hare) => ({
        x: hare.spawnX,
        y: hare.spawnY,
        hp: HARE_HP,
        respawnAt: 0
      })),
      predator: {
        x: world.predatorSpawn.x,
        y: world.predatorSpawn.y,
        hp: PREDATOR_HP,
        returnAt: 0
      },
      poisonUntil: 0,
      milestones: { 3: false, 7: false, 14: false },
      stats: { haresHunted: 0, firesMade: 0, toolsCrafted: 0, daysSurvived: 0 },
      createdAt: Date.now(),
      savedAt: 0
    };
  }

  // ---------- 저장 데이터 정리 ----------
  function normalizeSave(raw, world) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || Number(raw.version) !== SAVE_VERSION) return null;
    const state = createNewState(world);
    const num = (value, fallback, min, max) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
    };
    const int = (value, fallback, min, max) => Math.round(num(value, fallback, min, max));
    const point = (source, fallback, margin = 12) => {
      if (!source || typeof source !== "object") return { ...fallback };
      return {
        x: num(source.x, fallback.x, margin, WORLD_W - margin),
        y: num(source.y, fallback.y, margin, WORLD_H - margin)
      };
    };

    state.clock = num(raw.clock, START_CLOCK, 0, 10000000);
    state.createdAt = num(raw.createdAt, Date.now(), 0, 4102444800000);
    state.savedAt = num(raw.savedAt, 0, 0, 4102444800000);

    if (raw.player && typeof raw.player === "object") {
      const position = point(raw.player, SPAWN);
      if (!isWaterAt(position.x, position.y, 6)) {
        state.player.x = position.x;
        state.player.y = position.y;
      }
      const dir = String(raw.player.dir || "");
      if (Object.prototype.hasOwnProperty.call(DIR_VECTORS, dir)) state.player.dir = dir;
      state.player.health = num(raw.player.health, 100, 0, 100);
      state.player.hunger = num(raw.player.hunger, 78, 0, 100);
      state.player.thirst = num(raw.player.thirst, 72, 0, 100);
      state.player.energy = num(raw.player.energy, 86, 0, 100);
      state.player.bodyTemp = num(raw.player.bodyTemp, 36.5, 33.5, 38.2);
    }

    if (raw.inventory && typeof raw.inventory === "object") {
      for (const key of ITEM_KEYS) state.inventory[key] = int(raw.inventory[key], 0, 0, 9999);
    }

    const parseTool = (value) => {
      if (!value || typeof value !== "object") return null;
      const max = int(value.max, 0, 1, 200);
      const dur = int(value.dur, 0, 0, 200);
      if (max <= 0 || dur <= 0) return null;
      return { dur: Math.min(dur, max), max };
    };
    if (raw.tools && typeof raw.tools === "object") {
      state.tools.knife = parseTool(raw.tools.knife);
      state.tools.spear = parseTool(raw.tools.spear);
    }

    if (raw.skills && typeof raw.skills === "object") {
      for (const key of SKILL_KEYS) state.skills[key] = int(raw.skills[key], 0, 0, 9999);
    }

    if (raw.nodes && typeof raw.nodes === "object" && !Array.isArray(raw.nodes)) {
      const byId = new Map(world.nodes.map((node) => [node.id, node]));
      for (const [id, value] of Object.entries(raw.nodes)) {
        const node = byId.get(id);
        if (!node || !value || typeof value !== "object") continue;
        const left = int(value.left, node.max, 0, node.max);
        const refillAt = num(value.refillAt, 0, 0, 10000000);
        if (left >= node.max && refillAt <= 0) continue;
        if (left <= 0 && refillAt > 0 && refillAt <= state.clock) continue;
        state.nodes[id] = { left, refillAt };
      }
    }

    const validFire = (value) => {
      if (!value || typeof value !== "object") return null;
      const x = Number(value.x);
      const y = Number(value.y);
      const fuel = Number(value.fuel);
      if (![x, y, fuel].every(Number.isFinite)) return null;
      if (x < 18 || y < 18 || x > WORLD_W - 18 || y > WORLD_H - 18) return null;
      if (isWaterAt(x, y, 8) || fuel <= 0) return null;
      return { x, y, fuel: clamp(fuel, 1, 5000) };
    };
    if (Array.isArray(raw.fires)) {
      state.fires = raw.fires.map(validFire).filter(Boolean).slice(0, MAX_FIRES);
    }
    if (Array.isArray(raw.leanTos)) {
      state.leanTos = raw.leanTos.map((value) => {
        if (!value || typeof value !== "object") return null;
        const x = Number(value.x);
        const y = Number(value.y);
        if (![x, y].every(Number.isFinite)) return null;
        if (x < 24 || y < 24 || x > WORLD_W - 24 || y > WORLD_H - 24 || isWaterAt(x, y, 12)) return null;
        return { x, y };
      }).filter(Boolean).slice(0, MAX_LEANTOS);
    }

    if (Array.isArray(raw.hares)) {
      state.hares = world.hares.map((definition, index) => {
        const source = raw.hares[index];
        const fallback = { x: definition.spawnX, y: definition.spawnY };
        if (!source || typeof source !== "object") return { ...fallback, hp: HARE_HP, respawnAt: 0 };
        const position = point(source, fallback, 16);
        if (isWaterAt(position.x, position.y, 8)) {
          position.x = fallback.x;
          position.y = fallback.y;
        }
        const hp = int(source.hp, HARE_HP, 0, HARE_HP);
        let respawnAt = num(source.respawnAt, 0, 0, 10000000);
        if (hp <= 0 && respawnAt <= 0) respawnAt = state.clock + 720;
        return { x: position.x, y: position.y, hp: hp <= 0 ? 0 : hp, respawnAt };
      });
    }

    if (raw.predator && typeof raw.predator === "object") {
      const source = raw.predator;
      const fallback = world.predatorSpawn;
      const position = point(source, fallback, 20);
      if (!isWaterAt(position.x, position.y, 12)) {
        state.predator.x = position.x;
        state.predator.y = position.y;
      }
      state.predator.hp = int(source.hp, PREDATOR_HP, 1, PREDATOR_HP);
      state.predator.returnAt = num(source.returnAt, 0, 0, 10000000);
    }

    state.poisonUntil = num(raw.poisonUntil, 0, 0, 10000000);
    if (state.poisonUntil <= state.clock) state.poisonUntil = 0;

    if (raw.milestones && typeof raw.milestones === "object") {
      for (const goal of GOALS) state.milestones[goal] = Boolean(raw.milestones[goal]);
    }
    if (raw.stats && typeof raw.stats === "object") {
      state.stats.haresHunted = int(raw.stats.haresHunted, 0, 0, 1000000);
      state.stats.firesMade = int(raw.stats.firesMade, 0, 0, 1000000);
      state.stats.toolsCrafted = int(raw.stats.toolsCrafted, 0, 0, 1000000);
      state.stats.daysSurvived = int(raw.stats.daysSurvived, 0, 0, 1000000);
    }
    return state;
  }

  // ---------- 생존 규칙 계산 ----------
  const PLAYER_SPEED = 134;
  const HARE_SPEED = 108;
  const HARE_FLEE_RADIUS = 150;
  const HARE_RESPAWN_MIN = 720;
  const PREDATOR_SPEED_DAY = 110;
  const PREDATOR_SPEED_NIGHT = 133;
  const PREDATOR_WANDER_DAY = 36;
  const PREDATOR_WANDER_NIGHT = 58;
  const PREDATOR_DETECT_DAY = 190;
  const PREDATOR_DETECT_NIGHT = 420;
  const PREDATOR_SMELL_DAY = 140;
  const PREDATOR_SMELL_NIGHT = 210;
  const PREDATOR_ATTACK_RANGE = 28;
  const PREDATOR_ATTACK_COOLDOWN = 1.6;
  const PREDATOR_RETURN_MIN = 1440;
  const PREDATOR_KILL_RETURN_MIN = 2880;
  const FIRE_REFUEL_RADIUS = 64;
  const FIRE_COOK_RADIUS = 90;
  const FIRE_PLACE_GAP = 44;
  const LEANTO_PLACE_GAP = 56;
  const TRACK_EXPIRE = Object.freeze({ hare: 110, predator: 240 });
  const AUTOSAVE_SECONDS = 10;

  function speedFactor(player) {
    if (!player) return 1;
    let factor = 1;
    if (player.health < 35) factor *= 0.78 + 0.22 * clamp(player.health / 35, 0, 1);
    if (player.hunger < 18) factor *= 0.82 + 0.18 * clamp(player.hunger / 18, 0, 1);
    if (player.thirst < 18) factor *= 0.84 + 0.16 * clamp(player.thirst / 18, 0, 1);
    if (player.energy < 14) factor *= 0.84 + 0.16 * clamp(player.energy / 14, 0, 1);
    if (player.bodyTemp < 35.5) factor *= 0.80 + 0.20 * clamp((player.bodyTemp - 34) / 1.5, 0, 1);
    return clamp(factor, 0.42, 1);
  }

  function getEnvironment(state, world, x = state.player.x, y = state.player.y) {
    const campDist = Math.hypot(x - CAMP.x, y - CAMP.y);
    let nearestFire = -1;
    let nearestFireDist = Infinity;
    let nearFireSafe = false;
    let nearFireWarm = false;
    let nearFireCook = false;
    let nearFireRefuel = false;
    for (let index = 0; index < state.fires.length; index += 1) {
      const fire = state.fires[index];
      const dist = Math.hypot(x - fire.x, y - fire.y);
      if (dist < nearestFireDist) {
        nearestFireDist = dist;
        nearestFire = index;
      }
      if (dist <= FIRE_SAFE_RADIUS) nearFireSafe = true;
      if (dist <= FIRE_WARM_RADIUS) nearFireWarm = true;
      if (dist <= FIRE_COOK_RADIUS) nearFireCook = true;
      if (dist <= FIRE_REFUEL_RADIUS) nearFireRefuel = true;
    }
    const nearCampSafe = campDist <= CAMP_SAFE_RADIUS;
    const nearCampWarm = campDist <= CAMP_WARM_RADIUS;
    const nearLeanTo = state.leanTos.some((leanTo) => Math.hypot(x - leanTo.x, y - leanTo.y) <= LEANTO_SLEEP_RADIUS);
    const nearCampLeanTo = world && world.campLeanTo
      ? Math.hypot(x - world.campLeanTo.x, y - world.campLeanTo.y) <= LEANTO_SLEEP_RADIUS
      : false;
    const warm = nearCampWarm || nearFireWarm;
    const safe = nearCampSafe || nearFireSafe;
    return {
      campDist,
      nearCampSafe,
      nearCampWarm,
      nearFireSafe,
      nearFireWarm,
      nearFireCook,
      nearFireRefuel,
      nearLeanTo,
      nearCampLeanTo,
      nearestFire,
      nearestFireDist,
      warm,
      safe,
      nearCook: nearCampWarm || nearFireCook,
      canSleep: nearCampSafe || nearCampLeanTo || nearLeanTo || nearFireWarm,
      canDrink: waterEdgeDistance(x, y) <= DRINK_RADIUS
    };
  }

  function isWarmAt(state, world, x, y) {
    return getEnvironment(state, world, x, y).warm;
  }

  function isSafeAt(state, world, x, y) {
    return getEnvironment(state, world, x, y).safe;
  }

  function isPredatorActive(state) {
    return !(state.predator.returnAt > state.clock);
  }

  function deathCause(state) {
    const player = state.player;
    if (player.bodyTemp < 35) return "체온 저하";
    if (state.poisonUntil > state.clock) return "생고기 배탈";
    if (player.thirst <= 0) return "탈수";
    if (player.hunger <= 0) return "굶주림";
    if (player.energy <= 0) return "기력 소진";
    return "생존 한계";
  }

  function applyNeeds(state, world, realSeconds, options = {}) {
    const seconds = Number(realSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    const player = state.player;
    const sleeping = Boolean(options.sleeping);
    const unsheltered = Boolean(options.unsheltered);
    const warm = unsheltered ? false : isWarmAt(state, world, player.x, player.y);
    const minute = minuteOfClock(options.clock ?? state.clock);
    let night = nightFactor(minute);
    if (unsheltered) night = Math.max(night, 0.85);

    player.hunger = clamp(player.hunger - (sleeping ? 0.05 : 0.10) * seconds, 0, 100);
    player.thirst = clamp(player.thirst - (sleeping ? 0.072 : 0.135) * seconds, 0, 100);
    if (!sleeping) player.energy = clamp(player.energy - 0.072 * seconds, 0, 100);

    const poisoned = state.poisonUntil > state.clock;
    if (poisoned) {
      player.health -= 0.26 * seconds;
      player.energy = clamp(player.energy - 0.16 * seconds, 0, 100);
    }
    if (player.hunger <= 0) player.health -= 0.30 * seconds;
    if (player.thirst <= 0) player.health -= 0.36 * seconds;
    if (player.energy <= 0 && !sleeping) player.health -= 0.16 * seconds;

    if (warm) {
      if (player.bodyTemp < 36.5) {
        player.bodyTemp = Math.min(36.5, player.bodyTemp + 0.055 * seconds);
      } else {
        player.bodyTemp = Math.max(36.5, player.bodyTemp - 0.02 * seconds);
      }
    } else if (night > 0.22) {
      player.bodyTemp -= (0.006 + 0.010 * night) * seconds;
    } else if (player.bodyTemp < 36.5) {
      player.bodyTemp = Math.min(36.5, player.bodyTemp + 0.025 * seconds);
    } else {
      player.bodyTemp = Math.max(36.5, player.bodyTemp - 0.02 * seconds);
    }
    player.bodyTemp = clamp(player.bodyTemp, 33.5, 38.2);

    if (player.bodyTemp < 35) {
      player.health -= 0.26 * seconds;
      if (player.bodyTemp < 34) player.health -= 0.16 * seconds;
    }

    if (player.health > 0 && player.health < 100 && !poisoned
      && player.bodyTemp >= 36 && player.bodyTemp <= 37.4
      && player.hunger > 55 && player.thirst > 55 && player.energy > 35) {
      player.health = Math.min(100, player.health + 0.032 * seconds);
    }

    player.health = clamp(player.health, 0, 100);
    if (player.health <= 0) return deathCause(state);
    return null;
  }

  // 잠자기처럼 한 번에 여러 시간이 지날 때 1초 단위로 생존 수치를 계산합니다.
  function simulateElapsed(state, world, gameMinutes, options = {}) {
    const sleeping = Boolean(options.sleeping);
    const unsheltered = Boolean(options.unsheltered);
    const totalMinutes = Math.max(0, Number(gameMinutes) || 0);
    const startClock = state.clock;
    let remaining = totalMinutes;
    let cause = null;
    while (remaining > 0.0001 && !cause) {
      const stepMinutes = Math.min(remaining, MINUTES_PER_REAL_SECOND);
      state.clock = startClock + (totalMinutes - remaining) + stepMinutes;
      cause = applyNeeds(state, world, stepMinutes / MINUTES_PER_REAL_SECOND, { sleeping, unsheltered });
      if (state.poisonUntil > 0 && state.clock >= state.poisonUntil) state.poisonUntil = 0;
      remaining -= stepMinutes;
    }
    state.clock = startClock + totalMinutes;
    if (unsheltered && sleeping) {
      state.player.bodyTemp = clamp(state.player.bodyTemp - 0.8, 33.5, 38.2);
    }
    return cause;
  }

  function grantSkillXp(state, skill, amount) {
    if (!SKILL_KEYS.includes(skill)) return { before: 1, after: 1, levels: 0 };
    const before = skillLevel(state.skills[skill]);
    const gain = Math.max(0, Number(amount) || 0);
    state.skills[skill] = clamp(Math.round((Number(state.skills[skill]) || 0) + gain), 0, 9999);
    const after = skillLevel(state.skills[skill]);
    return { before, after, levels: Math.max(0, after - before) };
  }

  function halveInventoryOnDeath(state) {
    const lost = {};
    for (const key of ITEM_KEYS) {
      const before = Math.max(0, Math.floor(Number(state.inventory[key]) || 0));
      const after = Math.floor(before / 2);
      state.inventory[key] = after;
      lost[key] = before - after;
    }
    return lost;
  }

  function activeHuntTool(state) {
    if (state.tools.spear) return "spear";
    if (state.tools.knife) return "knife";
    return null;
  }

  function targetReach(tool, targetKind) {
    if (targetKind === "predator") return tool === "spear" ? 96 : tool === "knife" ? 64 : 48;
    return tool === "spear" ? 84 : tool === "knife" ? 52 : 42;
  }

  function canPlaceFireAt(state, x, y) {
    if (x < 20 || y < 20 || x > WORLD_W - 20 || y > WORLD_H - 20) return false;
    if (isWaterAt(x, y, 10)) return false;
    if (Math.hypot(x - CAMP.x, y - CAMP.y) < FIRE_PLACE_GAP) return false;
    for (const fire of state.fires) {
      if (Math.hypot(x - fire.x, y - fire.y) < FIRE_PLACE_GAP) return false;
    }
    return true;
  }

  function canPlaceLeanToAt(state, world, x, y) {
    if (x < 28 || y < 28 || x > WORLD_W - 28 || y > WORLD_H - 28) return false;
    if (isWaterAt(x, y, 10)) return false;
    const campLeanTo = world && world.campLeanTo ? world.campLeanTo : { x: CAMP.x, y: CAMP.y - 82 };
    if (Math.hypot(x - campLeanTo.x, y - campLeanTo.y) < LEANTO_PLACE_GAP) return false;
    for (const leanTo of state.leanTos) {
      if (Math.hypot(x - leanTo.x, y - leanTo.y) < LEANTO_PLACE_GAP) return false;
    }
    if (Math.hypot(x - CAMP.x, y - CAMP.y) < 34) return false;
    for (const fire of state.fires) {
      if (Math.hypot(x - fire.x, y - fire.y) < 34) return false;
    }
    return true;
  }

  function recipeCheck(state, world, recipe) {
    if (recipe.tool && state.tools[recipe.tool]) {
      return { ok: false, reason: `이미 ${recipe.name}이 있습니다.` };
    }
    if (recipe.needsFlint && state.inventory.flint <= 0) {
      return { ok: false, reason: "부싯돌이 필요합니다." };
    }
    for (const [key, qty] of Object.entries(recipe.costs)) {
      if (state.inventory[key] < qty) return { ok: false, reason: "재료가 부족합니다." };
    }
    if (recipe.id === "fire") {
      if (state.fires.length >= MAX_FIRES) return { ok: false, reason: "모닥불은 최대 6개까지 피울 수 있습니다." };
      if (!placementPoints(state, "fire").some((point) => canPlaceFireAt(state, point.x, point.y))) {
        return { ok: false, reason: "여기에는 불을 피우기 어렵습니다. 물가나 다른 불 곁을 피하세요." };
      }
    }
    if (recipe.id === "leanTo") {
      if (state.leanTos.length >= MAX_LEANTOS) return { ok: false, reason: "간이 잠자리는 최대 6개까지 만들 수 있습니다." };
      if (!placementPoints(state, "leanTo").some((point) => canPlaceLeanToAt(state, world, point.x, point.y))) {
        return { ok: false, reason: "여기에는 간이 잠자리를 세우기 어렵습니다. 다른 구조물이나 물가를 피하세요." };
      }
    }
    return { ok: true, reason: "" };
  }

  function placementPoints(state, kind) {
    const player = state.player;
    const dir = DIR_VECTORS[player.dir] || [0, 1];
    const front = kind === "fire" ? 22 : 26;
    return [
      { x: player.x + dir[0] * front, y: player.y + dir[1] * front },
      { x: player.x, y: player.y }
    ];
  }

  const api = {
    SAVE_KEY, TILE, WORLD_COLS, WORLD_ROWS, WORLD_W, WORLD_H, VIEW_W, VIEW_H,
    DAY_MINUTES, REAL_DAY_SECONDS, MINUTES_PER_REAL_SECOND, START_CLOCK,
    CAMP, SPAWN, POND, SHRUB_ZONES, ROCK_ZONE, ITEMS, ITEM_KEYS, RECIPES,
    SKILL_META, SKILL_KEYS, GOALS, HARE_HP, PREDATOR_HP, PREDATOR_FLEE_HP,
    RAW_MEAT_POISON_CHANCE, CAMP_SAFE_RADIUS, CAMP_WARM_RADIUS,
    FIRE_SAFE_RADIUS, FIRE_WARM_RADIUS, GATHER_RADIUS, DRINK_RADIUS,
    MAX_FIRES, MAX_LEANTOS, PLAYER_SPEED,
    clamp, hash2, mulberry32, inEllipse,
    dayOfClock, minuteOfClock, formatClock, nightFactor, periodLabel, isNightClock,
    skillLevel, skillProgress, gatherBonusChance, toolMaxDurability, fireFuelFor, refuelAmountFor,
    riverCenterX, riverHalfWidth, isWaterAt, riverEdgeDistance, pondEdgeDistance, waterEdgeDistance,
    getPlaceName, createWorld, createNewState, normalizeSave,
    speedFactor, getEnvironment, isWarmAt, isSafeAt, isPredatorActive, deathCause,
    applyNeeds, simulateElapsed, grantSkillXp, halveInventoryOnDeath,
    activeHuntTool, targetReach, canPlaceFireAt, canPlaceLeanToAt, recipeCheck, placementPoints
  };
  if (typeof window !== "undefined") window.SAPSurvival = api;
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const survivalCanvas = document.getElementById("survival-canvas");
  if (!survivalCanvas) return;
  startGame(survivalCanvas);

  function startGame(canvas) {
    const ctx = canvas.getContext("2d");
    const world = createWorld();
    const terrainCanvas = buildTerrain(world);
    const lightCanvas = document.createElement("canvas");
    lightCanvas.width = VIEW_W;
    lightCanvas.height = VIEW_H;
    const lightCtx = lightCanvas.getContext("2d");

    const byId = (id) => document.getElementById(id);
    const dayEl = byId("survival-day");
    const clockEl = byId("survival-clock");
    const periodEl = byId("survival-period");
    const placeEl = byId("survival-place");
    const saveEl = byId("survival-save");
    const resetBtn = byId("survival-reset");
    const goalsEl = byId("survival-goals");
    const statsEl = byId("survival-stats");
    const warningsEl = byId("survival-warnings");
    const contextEl = byId("survival-context");
    const overlayEl = byId("survival-overlay");
    const overlayTitleEl = byId("survival-overlay-title");
    const overlayTextEl = byId("survival-overlay-text");
    const overlaySummaryEl = byId("survival-overlay-summary");
    const reviveBtn = byId("survival-revive");
    const actionBtn = byId("survival-action");
    const inventoryEl = byId("survival-inventory");
    const toolsEl = byId("survival-tools");
    const skillsEl = byId("survival-skills");
    const actionsEl = byId("survival-actions");
    const foodsEl = byId("survival-foods");
    const recipesEl = byId("survival-recipes");
    const logEl = byId("survival-log");

    let state;
    let loadedFromSave = false;
    let loadBroken = false;
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const normalized = normalizeSave(JSON.parse(raw), world);
        if (normalized) {
          state = normalized;
          loadedFromSave = true;
        } else {
          state = createNewState(world);
          loadBroken = true;
        }
      } else {
        state = createNewState(world);
      }
    } catch {
      state = createNewState(world);
      loadBroken = true;
    }

    let paused = false;
    let pendingRevive = false;
    let pendingDeathCause = "";
    let resetConfirmUntil = 0;
    let logEntries = [];
    let logDirty = true;
    let autosaveAccumulator = 0;
    let hudAccumulator = 0;
    let contextAccumulator = 0;
    let simTime = 0;
    let playerWalkTime = 0;
    let playerMoving = false;
    let predatorAttackCooldown = 0;
    let hurtFlashUntil = 0;
    let interactLockUntil = 0;
    let tracks = [];
    let hareRuntimes = [];
    let predatorRuntime = { x: 0, y: 0, trackX: 0, trackY: 0, timer: 0 };
    let lastFrame = performance.now();
    const input = { keys: new Set(), pads: new Map() };
    const uiSignatures = { goals: "", warnings: "", actions: "", recipes: "", context: "", reset: "" };

    function formatLocalTime(timestamp) {
      try {
        return new Date(timestamp).toLocaleTimeString("ko-KR", { hour12: false });
      } catch {
        return "--:--:--";
      }
    }

    function saveGame() {
      state.savedAt = Date.now();
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(state));
        saveEl.textContent = `자동 저장 · ${formatLocalTime(state.savedAt)}`;
        return true;
      } catch {
        saveEl.textContent = "저장 불가 — 브라우저 저장소를 확인하세요";
        return false;
      }
    }

    function log(text) {
      logEntries.push({ text: String(text), minute: minuteOfClock(state.clock) });
      if (logEntries.length > 40) logEntries.shift();
      logDirty = true;
    }

    function renderLog() {
      if (!logDirty) return;
      logDirty = false;
      const fragment = document.createDocumentFragment();
      for (let index = logEntries.length - 1; index >= 0; index -= 1) {
        const entry = logEntries[index];
        const item = document.createElement("li");
        const time = document.createElement("span");
        time.className = "survival-log-time";
        time.textContent = formatClock(entry.minute);
        const message = document.createElement("span");
        message.className = "survival-log-list";
        message.textContent = entry.text;
        item.append(time, message);
        fragment.appendChild(item);
      }
      logEl.replaceChildren(fragment);
    }

    // ---------- HUD 뼈대 ----------
    const STAT_DEFS = [
      { key: "health", label: "체력", color: "#c24b3f" },
      { key: "hunger", label: "배고픔", color: "#c48a3c" },
      { key: "thirst", label: "수분", color: "#3d84b8" },
      { key: "energy", label: "기력", color: "#5f9a57" },
      { key: "temp", label: "체온", color: "#c9793a" }
    ];
    const statRefs = {};
    for (const def of STAT_DEFS) {
      const box = document.createElement("div");
      box.className = "survival-stat";
      box.style.setProperty("--bar-color", def.color);
      const top = document.createElement("div");
      top.className = "survival-stat-top";
      const label = document.createElement("span");
      label.textContent = def.label;
      const value = document.createElement("strong");
      value.textContent = "–";
      top.append(label, value);
      const bar = document.createElement("div");
      bar.className = "survival-bar";
      const fill = document.createElement("span");
      bar.appendChild(fill);
      box.append(top, bar);
      statsEl.appendChild(box);
      statRefs[def.key] = { box, value, fill };
    }

    const itemRefs = {};
    for (const key of ITEM_KEYS) {
      const item = document.createElement("div");
      item.className = "survival-item";
      const dot = document.createElement("span");
      dot.className = `survival-dot survival-dot-${ITEMS[key].dot}`;
      const name = document.createElement("span");
      name.textContent = ITEMS[key].name;
      const count = document.createElement("strong");
      count.textContent = "0";
      item.append(dot, name, count);
      inventoryEl.appendChild(item);
      itemRefs[key] = { item, count };
    }

    const TOOL_DEFS = [
      { key: "knife", name: "돌칼", desc: "가까운 사냥감과 표범에게 씁니다. 쓸 때마다 내구도가 1 줄어듭니다." },
      { key: "spear", name: "창", desc: "사거리와 피해가 커 사냥과 포식자 대응에 유리합니다." }
    ];
    const toolRefs = {};
    for (const def of TOOL_DEFS) {
      const box = document.createElement("div");
      box.className = "survival-tool";
      box.style.setProperty("--bar-color", "#a3683a");
      const top = document.createElement("div");
      top.className = "survival-tool-top";
      const name = document.createElement("span");
      name.textContent = def.name;
      const status = document.createElement("span");
      status.textContent = "없음";
      top.append(name, status);
      const bar = document.createElement("div");
      bar.className = "survival-bar";
      const fill = document.createElement("span");
      bar.appendChild(fill);
      const note = document.createElement("small");
      note.textContent = def.desc;
      box.append(top, bar, note);
      toolsEl.appendChild(box);
      toolRefs[def.key] = { box, status, fill };
    }

    const skillRefs = {};
    for (const key of SKILL_KEYS) {
      const meta = SKILL_META[key];
      const box = document.createElement("div");
      box.className = "survival-skill";
      box.style.setProperty("--bar-color", "#7c8d4f");
      const top = document.createElement("div");
      top.className = "survival-skill-top";
      const label = document.createElement("span");
      label.textContent = meta.name;
      const xp = document.createElement("span");
      xp.textContent = "Lv 1";
      top.append(label, xp);
      const bar = document.createElement("div");
      bar.className = "survival-bar";
      const fill = document.createElement("span");
      bar.appendChild(fill);
      const note = document.createElement("small");
      note.textContent = meta.desc;
      box.append(top, bar, note);
      skillsEl.appendChild(box);
      skillRefs[key] = { box, label, xp, fill };
    }

    const FOOD_DEFS = [
      { key: "berry", effect: "배고픔 +9 · 수분 +4", warn: false },
      { key: "rawMeat", effect: "배고픔 +17 · 55% 배탈", warn: true },
      { key: "cookedMeat", effect: "배고픔 +34 · 체력·기력 +6", warn: false }
    ];
    const foodRefs = {};
    for (const def of FOOD_DEFS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `survival-btn survival-food${def.warn ? " is-warn" : ""}`;
      button.dataset.food = def.key;
      const title = document.createElement("strong");
      title.textContent = ITEMS[def.key].name;
      const note = document.createElement("small");
      note.textContent = def.effect;
      button.append(title, note);
      foodsEl.appendChild(button);
      foodRefs[def.key] = { button, title };
    }
    foodsEl.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-food]");
      if (button && !button.disabled) eatItem(button.dataset.food);
    });
    actionsEl.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (button && !button.disabled) runAction(button.dataset.action);
    });
    recipesEl.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-recipe]");
      if (button && !button.disabled) craftRecipe(button.dataset.recipe);
    });

    resetTransient();
    if (loadedFromSave) {
      saveEl.textContent = state.savedAt > 0 ? `이어하기 · ${formatLocalTime(state.savedAt)}` : "자동 저장";
      log(`${dayOfClock(state.clock)}일차 ${formatClock(minuteOfClock(state.clock))} — 저장된 생활을 이어갑니다.`);
    } else if (loadBroken) {
      log("저장 기록을 읽을 수 없어 새로운 생존을 시작합니다.");
      addNewGameLogs();
    } else {
      addNewGameLogs();
    }

    function addNewGameLogs() {
      log("약 30만 년 전, 동아프리카 사바나. 무리의 야영지에서 하루가 시작됩니다.");
      log("WASD·방향키로 이동하고 E로 주변 행동을 합니다. 오른쪽에서 먹기·제작·잠자기를 고르세요.");
    }

    function resetTransient() {
      tracks = [];
      hareRuntimes = world.hares.map((hare, index) => {
        const entity = state.hares[index] || { x: hare.spawnX, y: hare.spawnY };
        return {
          angle: (index * 1.7) % (Math.PI * 2),
          timer: 0.6 + index * 0.4,
          trackX: entity.x,
          trackY: entity.y
        };
      });
      predatorRuntime = {
        x: state.predator.x,
        y: state.predator.y,
        trackX: state.predator.x,
        trackY: state.predator.y,
        timer: 0
      };
      predatorAttackCooldown = 0;
      playerWalkTime = 0;
      playerMoving = false;
      hurtFlashUntil = 0;
      autosaveAccumulator = 0;
      hudAccumulator = 0;
      contextAccumulator = 0;
      input.keys.clear();
      input.pads.clear();
      for (const button of document.querySelectorAll(".survival-dpad-btn")) button.classList.remove("is-pressed");
      uiSignatures.goals = "";
      uiSignatures.warnings = "";
      uiSignatures.actions = "";
      uiSignatures.recipes = "";
      uiSignatures.context = "";
      uiSignatures.reset = "";
    }

    function updateHud(force = false) {
      const player = state.player;
      const day = dayOfClock(state.clock);
      const minute = minuteOfClock(state.clock);
      dayEl.textContent = `${day}일차`;
      clockEl.textContent = formatClock(minute);
      const period = periodLabel(minute);
      periodEl.textContent = period;
      placeEl.textContent = getPlaceName(player.x, player.y);

      const values = {
        health: { value: Math.round(player.health), percent: player.health, low: player.health <= 25 },
        hunger: { value: Math.round(player.hunger), percent: player.hunger, low: player.hunger <= 15 },
        thirst: { value: Math.round(player.thirst), percent: player.thirst, low: player.thirst <= 15 },
        energy: { value: Math.round(player.energy), percent: player.energy, low: player.energy <= 12 },
        temp: {
          value: `${player.bodyTemp.toFixed(1)}°C`,
          percent: clamp(((player.bodyTemp - 33.5) / (38.2 - 33.5)) * 100, 0, 100),
          low: player.bodyTemp < 35.5
        }
      };
      for (const def of STAT_DEFS) {
        const info = values[def.key];
        const ref = statRefs[def.key];
        ref.value.textContent = String(info.value);
        ref.fill.style.width = `${clamp(info.percent, 0, 100).toFixed(1)}%`;
        ref.box.classList.toggle("is-low", info.low);
      }

      for (const key of ITEM_KEYS) {
        const count = Math.max(0, Math.floor(Number(state.inventory[key]) || 0));
        itemRefs[key].count.textContent = String(count);
        itemRefs[key].item.classList.toggle("is-empty", count === 0);
      }
      for (const key of Object.keys(toolRefs)) {
        const tool = state.tools[key];
        const ref = toolRefs[key];
        if (tool) {
          ref.status.textContent = `${tool.dur} / ${tool.max}`;
          ref.fill.style.width = `${clamp((tool.dur / tool.max) * 100, 0, 100).toFixed(1)}%`;
          ref.box.classList.remove("is-missing");
        } else {
          ref.status.textContent = "없음";
          ref.fill.style.width = "0%";
          ref.box.classList.add("is-missing");
        }
      }
      for (const key of SKILL_KEYS) {
        const progress = skillProgress(state.skills[key]);
        const ref = skillRefs[key];
        ref.label.textContent = `${SKILL_META[key].name} Lv ${progress.level}`;
        ref.xp.textContent = progress.maxed ? "최고 Lv" : `${progress.into} / ${progress.need}`;
        ref.fill.style.width = `${progress.percent}%`;
      }

      for (const def of FOOD_DEFS) {
        const count = Math.max(0, Math.floor(Number(state.inventory[def.key]) || 0));
        const ref = foodRefs[def.key];
        ref.title.textContent = `${ITEMS[def.key].name} (${count})`;
        ref.button.disabled = count <= 0;
      }

      renderGoals(day);
      renderWarnings(minute);
      renderActions();
      renderRecipes();

      if (resetConfirmUntil > 0 && performance.now() > resetConfirmUntil) {
        resetConfirmUntil = 0;
        resetBtn.textContent = "처음부터";
      }
      renderLog();
    }

    function renderGoals(day) {
      const signature = GOALS.map((goal) => `${goal}:${state.milestones[goal] || day >= goal ? 1 : 0}`).join("|");
      if (signature === uiSignatures.goals) return;
      uiSignatures.goals = signature;
      const fragment = document.createDocumentFragment();
      for (const goal of GOALS) {
        const done = Boolean(state.milestones[goal] || day >= goal);
        const badge = document.createElement("span");
        badge.className = `survival-goal${done ? " is-done" : ""}`;
        badge.textContent = `${done ? "✓ " : ""}${goal}일차 생존`;
        fragment.appendChild(badge);
      }
      goalsEl.replaceChildren(fragment);
    }

    function warningList(minute) {
      const player = state.player;
      const env = getEnvironment(state, world);
      const list = [];
      if (player.hunger <= 0) list.push({ text: "굶주림 — 체력이 빠르게 닳습니다", danger: true });
      else if (player.hunger <= 15) list.push({ text: "배고픔이 위험합니다", danger: false });
      if (player.thirst <= 0) list.push({ text: "탈수 — 체력이 빠르게 닳습니다", danger: true });
      else if (player.thirst <= 15) list.push({ text: "목이 마릅니다", danger: false });
      if (player.energy <= 0) list.push({ text: "기력 소진 — 체력이 닳습니다", danger: true });
      else if (player.energy <= 12) list.push({ text: "기력이 바닥났습니다", danger: false });
      if (player.bodyTemp < 35) list.push({ text: `저체온 ${player.bodyTemp.toFixed(1)}°C — 불 곁으로 가세요`, danger: true });
      else if (player.bodyTemp < 35.5) list.push({ text: `체온 저하 ${player.bodyTemp.toFixed(1)}°C — 불 곁이 따뜻합니다`, danger: false });
      if (state.poisonUntil > state.clock) list.push({ text: "생고기 배탈 — 체력과 기력이 빠르게 닳습니다", danger: true });
      if (isPredatorActive(state)) {
        const dist = Math.hypot(player.x - state.predator.x, player.y - state.predator.y);
        if (dist <= 280) list.push({ text: `표범이 가깝습니다 (${Math.round(dist)}px) — 불·야영지로 피하세요`, danger: true });
      }
      if (nightFactor(minute) > 0.25 && !env.warm && player.bodyTemp < 36.3) {
        list.push({ text: "밤 추위 — 야영지나 모닥불 곁에서 몸을 녹이세요", danger: player.bodyTemp < 35.5 });
      }
      const foodTotal = state.inventory.berry + state.inventory.rawMeat + state.inventory.cookedMeat;
      if (foodTotal === 0 && player.hunger < 35) list.push({ text: "먹을 것이 없습니다 — 베리나 사냥감을 찾으세요", danger: false });
      return list;
    }

    function renderWarnings(minute) {
      const list = warningList(minute);
      const signature = list.map((warning) => `${warning.danger ? "!" : ""}${warning.text}`).join("|");
      if (signature === uiSignatures.warnings) return;
      uiSignatures.warnings = signature;
      if (!list.length) {
        warningsEl.hidden = true;
        warningsEl.replaceChildren();
        return;
      }
      const fragment = document.createDocumentFragment();
      for (const warning of list) {
        const item = document.createElement("span");
        item.className = `survival-warning${warning.danger ? " is-danger" : ""}`;
        item.textContent = warning.text;
        fragment.appendChild(item);
      }
      warningsEl.replaceChildren(fragment);
      warningsEl.hidden = false;
    }

    function getAvailableActions() {
      const env = getEnvironment(state, world);
      const minute = minuteOfClock(state.clock);
      const night = minute >= 19 * 60 || minute < 6 * 60;
      const list = [];
      if (env.canSleep) {
        const warmNote = env.warm
          ? (env.nearCampWarm ? "야영지 — 따뜻하고 안전합니다." : "모닥불 곁 — 따뜻하고 안전합니다.")
          : "간이 잠자리 — 불이 없어 체온이 조금 내려갑니다.";
        let title;
        if (night) title = minute < 6 * 60 ? "밤잠 마저 자기 (06:00 기상)" : "밤잠자기 (다음 날 06:00 기상)";
        else title = "낮잠자기 (90분 · 기력 +32)";
        list.push({ id: "sleep", title, desc: warmNote, ready: true });
      }
      if (env.nearCook) {
        const hasMeat = state.inventory.rawMeat > 0;
        list.push({
          id: "cook",
          title: "고기 굽기 (생고기 1 → 구운 고기 1)",
          desc: hasMeat ? "불에 구우면 배탈 걱정 없이 안전하고 회복량이 큽니다." : "구울 생고기가 없습니다. 사냥해서 얻으세요.",
          ready: hasMeat
        });
      }
      if (env.nearestFire >= 0 && env.nearestFireDist <= FIRE_REFUEL_RADIUS) {
        const hasBranch = state.inventory.branch > 0;
        list.push({
          id: "refuel",
          title: "모닥불에 나뭇가지 넣기 (나뭇가지 1)",
          desc: hasBranch
            ? `불 숙련도 Lv ${skillLevel(state.skills.fire)} — 연료 +${Math.round(refuelAmountFor(state.skills.fire))}분`
            : "나뭇가지가 없습니다.",
          ready: hasBranch
        });
      }
      if (env.canDrink) {
        list.push({
          id: "drink",
          title: "물 마시기 (수분 +32)",
          desc: state.player.thirst >= 99 ? "이미 수분이 가득합니다." : "가까운 물가에서 물을 마십니다. 물속으로는 들어갈 수 없습니다.",
          ready: true
        });
      }
      return list;
    }

    function renderActions() {
      const list = getAvailableActions();
      const signature = list.map((action) => `${action.id}:${action.ready ? 1 : 0}:${action.title}:${action.desc}`).join("|");
      if (signature === uiSignatures.actions) return;
      uiSignatures.actions = signature;
      const fragment = document.createDocumentFragment();
      if (!list.length) {
        const note = document.createElement("p");
        note.className = "survival-keys";
        note.textContent = "가까이 가면 여기에 행동이 나타납니다. (물 마시기·고기 굽기·불 보충·잠자기)";
        fragment.appendChild(note);
        actionsEl.replaceChildren(fragment);
        return;
      }
      for (const action of list) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `survival-btn survival-action${action.ready ? " is-ready" : ""}`;
        button.dataset.action = action.id;
        button.disabled = !action.ready;
        const title = document.createElement("strong");
        title.textContent = action.title;
        const note = document.createElement("small");
        note.textContent = action.desc;
        button.append(title, note);
        fragment.appendChild(button);
      }
      actionsEl.replaceChildren(fragment);
    }

    function renderRecipes() {
      const entries = RECIPES.map((recipe) => ({ recipe, check: recipeCheck(state, world, recipe) }));
      const signature = entries.map(({ recipe, check }) => `${recipe.id}:${check.ok ? 1 : 0}:${check.reason}`).join("|");
      if (signature === uiSignatures.recipes) return;
      uiSignatures.recipes = signature;
      const fragment = document.createDocumentFragment();
      for (const { recipe, check } of entries) {
        const costText = Object.entries(recipe.costs)
          .map(([key, qty]) => `${ITEMS[key].name} ${qty}`)
          .concat(recipe.needsFlint ? ["부싯돌 소지"] : [])
          .join(" · ");
        const button = document.createElement("button");
        button.type = "button";
        button.className = `survival-btn survival-recipe${check.ok ? " is-ready" : ""}`;
        button.dataset.recipe = recipe.id;
        button.disabled = !check.ok;
        const title = document.createElement("strong");
        title.textContent = `${recipe.name} — ${costText}`;
        const note = document.createElement("small");
        if (check.ok) note.textContent = recipe.desc;
        else if (check.reason === "재료가 부족합니다.") note.textContent = `${recipe.desc} (재료 부족)`;
        else note.textContent = `${check.reason} ${recipe.desc}`;
        button.append(title, note);
        fragment.appendChild(button);
      }
      recipesEl.replaceChildren(fragment);
    }

    function getTarget() {
      const player = state.player;
      const tool = activeHuntTool(state);
      const predatorActive = isPredatorActive(state);
      const predatorDist = predatorActive ? Math.hypot(player.x - state.predator.x, player.y - state.predator.y) : Infinity;
      if (predatorActive && predatorDist <= targetReach(tool, "predator")) {
        const toolName = tool === "spear" ? "창" : "돌칼";
        return {
          kind: "predator",
          label: tool ? `표범 공격 (${toolName})` : "맨손으로 표범에 맞서기",
          available: Boolean(tool),
          predatorActive,
          predatorDist
        };
      }
      let hareIndex = -1;
      let hareDist = Infinity;
      state.hares.forEach((hare, index) => {
        if (hare.hp <= 0) return;
        const dist = Math.hypot(player.x - hare.x, player.y - hare.y);
        if (dist < hareDist) {
          hareDist = dist;
          hareIndex = index;
        }
      });
      if (hareIndex >= 0 && hareDist <= targetReach(tool, "hare")) {
        const toolName = tool === "spear" ? "창" : "돌칼";
        return {
          kind: "hunt",
          index: hareIndex,
          label: tool ? `사냥감 사냥 (${toolName})` : "맨손으로 사냥하기",
          available: Boolean(tool),
          predatorActive,
          predatorDist
        };
      }
      let node = null;
      let nodeDist = GATHER_RADIUS;
      for (const def of world.nodes) {
        const entry = state.nodes[def.id];
        const left = entry ? entry.left : def.max;
        if (left <= 0) continue;
        const dist = Math.hypot(player.x - def.x, player.y - def.y);
        if (dist <= nodeDist) {
          nodeDist = dist;
          node = def;
        }
      }
      if (node) {
        return { kind: "gather", node, label: ITEMS[node.kind].action, available: true, predatorActive, predatorDist };
      }
      if (waterEdgeDistance(player.x, player.y) <= DRINK_RADIUS) {
        return { kind: "drink", label: "물 마시기", available: true, predatorActive, predatorDist };
      }
      return { kind: null, label: "주변 행동", available: false, predatorActive, predatorDist };
    }

    function contextMessage(target, env) {
      if (target.predatorActive && target.predatorDist <= 280) {
        if (target.kind === "predator") {
          return target.available
            ? { text: "표범이 바로 곁에 있습니다! E로 맞서거나 불·야영지로 피하세요.", alert: true }
            : { text: "표범이 덤벼듭니다! 맨손으로는 위험합니다 — 불·야영지로 피하세요.", alert: true };
        }
        return { text: `표범이 가깝습니다 (${Math.round(target.predatorDist)}px). 불이나 야영지로 피하세요.`, alert: true };
      }
      if (target.kind === "hunt") {
        return target.available
          ? { text: "사냥감이 가깝습니다. E로 사냥합니다. 가까이 가면 달아나며 발자국을 남깁니다.", alert: false }
          : { text: "사냥감이 가깝지만 맨손으로는 잡기 어렵습니다. 돌칼이나 창이 필요합니다.", alert: false };
      }
      if (target.kind === "gather") {
        return { text: `${ITEMS[target.node.kind].name} 자원 — E로 채집합니다.`, alert: false };
      }
      if (target.kind === "drink") {
        return { text: "물가입니다. E로 물을 마십니다. (수분 +32)", alert: false };
      }
      if (env.canSleep || env.nearCook) {
        const text = env.nearCampSafe
          ? "무리의 야영지 — 따뜻하고 안전합니다."
          : env.warm ? "모닥불 곁 — 따뜻하고 안전합니다." : "";
        return { text, alert: false };
      }
      return { text: "", alert: false };
    }

    function updateContext(force = false) {
      const target = getTarget();
      const env = getEnvironment(state, world);
      const context = contextMessage(target, env);
      const signature = `${target.kind}|${target.label}|${context.text}|${context.alert ? 1 : 0}`;
      if (!force && signature === uiSignatures.context) return;
      uiSignatures.context = signature;
      actionBtn.textContent = `E · ${target.label}`;
      contextEl.textContent = context.text;
      contextEl.classList.toggle("is-alert", Boolean(context.alert));
    }

    function addSkillXp(skill, amount) {
      const result = grantSkillXp(state, skill, amount);
      if (result.after > result.before) {
        const meta = SKILL_META[skill];
        log(`${meta.name} 숙련도가 Lv ${result.after}이 되었습니다. ${meta.desc}`);
      }
      return result;
    }

    function afterAction(save = true) {
      updateHud(true);
      updateContext(true);
      if (save) saveGame();
    }

    function applyNewDay(day) {
      state.stats.daysSurvived = Math.max(state.stats.daysSurvived, day - 1);
      for (const goal of GOALS) {
        const key = String(goal);
        if (!state.milestones[key] && day >= goal) {
          state.milestones[key] = true;
          const remark = goal === 3
            ? "사흘을 버텼습니다."
            : goal === 7 ? "일주일 가까이 살아남았습니다." : "보름 가까이 사바나에서 살아남았습니다.";
          log(`${goal}일차를 맞이했습니다 — ${remark}`);
        }
      }
    }

    function decrementTool(kind) {
      const tool = state.tools[kind];
      if (!tool) return false;
      tool.dur = Math.max(0, tool.dur - 1);
      if (tool.dur <= 0) {
        state.tools[kind] = null;
        return true;
      }
      return false;
    }

    function gatherNode(def) {
      const entry = state.nodes[def.id];
      const left = entry ? entry.left : def.max;
      if (left <= 0) {
        log("자원이 아직 다시 자라지 않았습니다.");
        afterAction(false);
        return;
      }
      const bonus = Math.random() < gatherBonusChance(state.skills.gather) ? 1 : 0;
      const taken = Math.min(left, 1 + bonus);
      const remaining = left - taken;
      if (remaining <= 0) state.nodes[def.id] = { left: 0, refillAt: state.clock + def.regrow };
      else state.nodes[def.id] = { left: remaining, refillAt: 0 };
      state.inventory[def.kind] = (state.inventory[def.kind] || 0) + taken;
      const exhausted = remaining <= 0 ? " 이 자원은 잠시 후 다시 자랍니다." : "";
      log(`${ITEMS[def.kind].name} ${taken}개를 얻었습니다.${bonus ? " (채집 숙련 보너스)" : ""}${exhausted}`);
      addSkillXp("gather", NODE_PICK_XP);
      afterAction();
    }

    function drinkWater() {
      if (state.player.thirst >= 99) {
        log("이미 수분이 가득합니다.");
        afterAction(false);
        return;
      }
      state.player.thirst = Math.min(100, state.player.thirst + 32);
      log(`물을 마셨습니다. 수분 +32 (현재 ${Math.round(state.player.thirst)})`);
      afterAction();
    }

    function huntHare(index) {
      const hare = state.hares[index];
      if (!hare || hare.hp <= 0) return;
      const toolKind = activeHuntTool(state);
      if (!toolKind) {
        log("맨손으로는 사냥감을 잡기 어렵습니다. 돌칼이나 창을 만드는 것이 좋습니다.");
        afterAction(false);
        return;
      }
      const toolName = toolKind === "spear" ? "창" : "돌칼";
      const dist = Math.hypot(state.player.x - hare.x, state.player.y - hare.y);
      if (dist > targetReach(toolKind, "hare") + 4) {
        log("사냥감이 이미 달아났습니다.");
        afterAction(false);
        return;
      }
      const level = skillLevel(state.skills.hunt);
      const chance = clamp(0.70 + (level - 1) * 0.055 + (toolKind === "spear" ? 0.07 : 0), 0.5, 0.96);
      const damage = 1 + (level >= 4 ? 1 : 0);
      const hit = Math.random() < chance;
      const broken = decrementTool(toolKind);
      if (hit) {
        hare.hp = Math.max(0, hare.hp - damage);
        if (hare.hp <= 0) {
          state.inventory.rawMeat += 1;
          state.stats.haresHunted += 1;
          hare.respawnAt = state.clock + HARE_RESPAWN_MIN;
          log(`${toolName}으로 사냥감을 잡았습니다. 생고기 +1`);
          addSkillXp("hunt", 4);
        } else {
          log(`${toolName}이 사냥감을 맞혔습니다. 사냥감이 놀라 달아납니다.`);
          addSkillXp("hunt", 2);
        }
      } else {
        log(`${toolName}을 휘둘렀지만 빗나갔습니다. 사냥감이 달아납니다.`);
        addSkillXp("hunt", 2);
      }
      if (broken) log(`${toolName}이 부러졌습니다. 다시 만들어야 합니다.`);
      afterAction();
    }

    function retreatPredator(durationMinutes) {
      const predator = state.predator;
      predator.returnAt = state.clock + durationMinutes;
      predator.hp = PREDATOR_HP;
      predator.x = world.predatorSpawn.x;
      predator.y = world.predatorSpawn.y;
      predatorAttackCooldown = 0;
      predatorRuntime.x = predator.x;
      predatorRuntime.y = predator.y;
      predatorRuntime.trackX = predator.x;
      predatorRuntime.trackY = predator.y;
      predatorRuntime.timer = 0;
    }

    function attackPredator() {
      if (!isPredatorActive(state)) return;
      const toolKind = activeHuntTool(state);
      if (!toolKind) {
        log("맨손으로는 표범에 맞설 수 없습니다. 불이나 야영지로 피하세요.");
        afterAction(false);
        return;
      }
      const toolName = toolKind === "spear" ? "창" : "돌칼";
      const predator = state.predator;
      const dist = Math.hypot(state.player.x - predator.x, state.player.y - predator.y);
      if (dist > targetReach(toolKind, "predator") + 4) {
        log("표범이 사정권 밖에 있습니다.");
        afterAction(false);
        return;
      }
      const level = skillLevel(state.skills.hunt);
      const chance = clamp(0.78 + (level - 1) * 0.04 + (toolKind === "spear" ? 0.06 : 0), 0.6, 0.96);
      const damage = (toolKind === "spear" ? 2 : 1) + (level >= 4 ? 1 : 0);
      const hit = Math.random() < chance;
      const broken = decrementTool(toolKind);
      if (hit) {
        predator.hp = Math.max(0, predator.hp - damage);
        if (predator.hp <= 0) {
          state.inventory.rawMeat += 2;
          log(`${toolName}으로 표범을 쓰러뜨렸습니다. 사체에서 생고기 +2를 얻었습니다.`);
          addSkillXp("hunt", 5);
          retreatPredator(PREDATOR_KILL_RETURN_MIN);
        } else if (predator.hp <= PREDATOR_FLEE_HP) {
          log(`${toolName}이 표범에게 깊은 상처를 입혔습니다. 표범이 물러납니다.`);
          addSkillXp("hunt", 3);
          retreatPredator(PREDATOR_RETURN_MIN);
        } else {
          log(`${toolName}으로 표범을 맞혔습니다. (표범 체력 ${predator.hp}/${PREDATOR_HP})`);
          addSkillXp("hunt", 2);
          const safeDist = Math.max(1, dist);
          const nextX = predator.x + ((predator.x - state.player.x) / safeDist) * 22;
          const nextY = predator.y + ((predator.y - state.player.y) / safeDist) * 22;
          if (canPredatorStand(nextX, nextY)) {
            predator.x = nextX;
            predator.y = nextY;
          }
        }
      } else {
        log(`${toolName}을 휘둘렀지만 표범이 피했습니다.`);
        addSkillXp("hunt", 2);
      }
      if (broken) log(`${toolName}이 부러졌습니다. 다시 만들어야 합니다.`);
      afterAction();
    }

    function craftRecipe(id) {
      const recipe = RECIPES.find((entry) => entry.id === id);
      if (!recipe) return;
      const check = recipeCheck(state, world, recipe);
      if (!check.ok) {
        log(check.reason);
        afterAction(false);
        return;
      }
      if (recipe.id === "fire") {
        const point = placementPoints(state, "fire").find((candidate) => canPlaceFireAt(state, candidate.x, candidate.y));
        if (!point) {
          log("여기에는 불을 피우기 어렵습니다. 물가나 다른 불 곁을 피하세요.");
          afterAction(false);
          return;
        }
        for (const [key, qty] of Object.entries(recipe.costs)) state.inventory[key] -= qty;
        const fuel = fireFuelFor(state.skills.fire);
        state.fires.push({ x: point.x, y: point.y, fuel });
        state.stats.firesMade += 1;
        log(`모닥불을 피웠습니다. 연료 ${Math.round(fuel)}분 — 불 숙련도가 높을수록 오래 탑니다.`);
        addSkillXp("fire", 8);
        afterAction();
        return;
      }
      if (recipe.id === "leanTo") {
        const point = placementPoints(state, "leanTo").find((candidate) => canPlaceLeanToAt(state, world, candidate.x, candidate.y));
        if (!point) {
          log("여기에는 간이 잠자리를 세우기 어렵습니다. 다른 구조물이나 물가를 피하세요.");
          afterAction(false);
          return;
        }
        for (const [key, qty] of Object.entries(recipe.costs)) state.inventory[key] -= qty;
        state.leanTos.push({ x: point.x, y: point.y });
        log("간이 잠자리를 만들었습니다. 곁에서 잠을 잘 수 있습니다. 불 곁이 아니면 밤에 체온이 내려갑니다.");
        addSkillXp("craft", 8);
        afterAction();
        return;
      }
      for (const [key, qty] of Object.entries(recipe.costs)) state.inventory[key] -= qty;
      const kind = recipe.tool;
      const max = toolMaxDurability(kind, state.skills.craft);
      state.tools[kind] = { dur: max, max };
      state.stats.toolsCrafted += 1;
      log(`${recipe.name}을 만들었습니다. (내구도 ${max})`);
      addSkillXp("craft", 12);
      afterAction();
    }

    function eatItem(key) {
      if (!["berry", "rawMeat", "cookedMeat"].includes(key)) return;
      if ((state.inventory[key] || 0) <= 0) {
        log("먹을 것이 없습니다.");
        afterAction(false);
        return;
      }
      const player = state.player;
      if (key === "berry") {
        state.inventory.berry -= 1;
        player.hunger = Math.min(100, player.hunger + 9);
        player.thirst = Math.min(100, player.thirst + 4);
        log("베리를 먹었습니다. 배고픔 +9, 수분 +4");
      } else if (key === "rawMeat") {
        state.inventory.rawMeat -= 1;
        player.hunger = Math.min(100, player.hunger + 17);
        if (Math.random() < RAW_MEAT_POISON_CHANCE) {
          state.poisonUntil = Math.max(state.poisonUntil || 0, state.clock + POISON_MINUTES);
          log("날고기를 먹었습니다. 배고픔 +17 — 하지만 배탈이 났습니다! 체력과 기력이 빠르게 닳습니다.");
        } else {
          log("날고기를 먹었습니다. 배고픔 +17 — 이번에는 탈이 나지 않았습니다.");
        }
      } else {
        state.inventory.cookedMeat -= 1;
        player.hunger = Math.min(100, player.hunger + 34);
        player.health = Math.min(100, player.health + 6);
        player.energy = Math.min(100, player.energy + 6);
        log("구운 고기를 먹었습니다. 배고픔 +34, 체력 +6, 기력 +6");
      }
      afterAction();
    }

    function cookMeat() {
      const env = getEnvironment(state, world);
      if (!env.nearCook) {
        log("불 곁에서만 고기를 구울 수 있습니다.");
        afterAction(false);
        return;
      }
      if (state.inventory.rawMeat <= 0) {
        log("구울 생고기가 없습니다.");
        afterAction(false);
        return;
      }
      state.inventory.rawMeat -= 1;
      state.inventory.cookedMeat += 1;
      log("생고기를 불에 구워 구운 고기를 만들었습니다.");
      afterAction();
    }

    function refuelFire() {
      const env = getEnvironment(state, world);
      if (env.nearestFire < 0 || env.nearestFireDist > FIRE_REFUEL_RADIUS || !state.fires[env.nearestFire]) {
        log("가까이에 타오르는 모닥불이 없습니다.");
        afterAction(false);
        return;
      }
      if (state.inventory.branch <= 0) {
        log("넣을 나뭇가지가 없습니다.");
        afterAction(false);
        return;
      }
      const fire = state.fires[env.nearestFire];
      const amount = refuelAmountFor(state.skills.fire);
      state.inventory.branch -= 1;
      fire.fuel = Math.min(5000, fire.fuel + amount);
      log(`모닥불에 나뭇가지를 넣었습니다. 연료 +${Math.round(amount)}분`);
      addSkillXp("fire", 3);
      afterAction();
    }

    function executeSleep() {
      const env = getEnvironment(state, world);
      if (!env.canSleep) {
        log("잠을 잘 수 있는 곳이 아닙니다. 야영지·간이 잠자리·모닥불 곁으로 가세요.");
        afterAction(false);
        return;
      }
      const beforeDay = dayOfClock(state.clock);
      const minute = minuteOfClock(state.clock);
      const dayStart = Math.floor(state.clock / DAY_MINUTES) * DAY_MINUTES;
      const night = minute >= 19 * 60 || minute < 6 * 60;
      const unsheltered = !env.warm;
      if (night) {
        const targetClock = minute < 6 * 60 ? dayStart + 6 * 60 : dayStart + DAY_MINUTES + 6 * 60;
        const gameMinutes = targetClock - state.clock;
        state.player.energy = 100;
        const cause = simulateElapsed(state, world, gameMinutes, { sleeping: true, unsheltered });
        if (cause) {
          die(cause);
          return;
        }
        state.clock = targetClock;
        const afterDay = dayOfClock(state.clock);
        if (afterDay > beforeDay) {
          applyNewDay(afterDay);
          log(`${afterDay}일차 아침 06:00에 잠에서 깼습니다.`);
        } else {
          log("아침 06:00에 잠에서 깼습니다.");
        }
        if (unsheltered) log("불이나 야영지 없이 잠을 자서 몸이 차가워졌습니다.");
      } else {
        state.player.energy = Math.min(100, state.player.energy + 32);
        const cause = simulateElapsed(state, world, 90, { sleeping: true, unsheltered });
        if (cause) {
          die(cause);
          return;
        }
        const afterDay = dayOfClock(state.clock);
        if (afterDay > beforeDay) applyNewDay(afterDay);
        log("90분 낮잠을 자고 일어났습니다. 기력이 회복되었습니다.");
        if (unsheltered) log("잠자리가 불 곁이 아니라 몸이 조금 차가워졌습니다.");
      }
      afterAction();
    }

    function die(cause) {
      if (pendingRevive) return;
      pendingRevive = true;
      pendingDeathCause = cause;
      paused = true;
      input.keys.clear();
      input.pads.clear();
      for (const button of document.querySelectorAll(".survival-dpad-btn")) button.classList.remove("is-pressed");
      playerMoving = false;
      const day = dayOfClock(state.clock);
      overlayTitleEl.textContent = "쓰러졌습니다";
      overlayTextEl.textContent = `원인: ${cause}. ${day}일차 ${formatClock(minuteOfClock(state.clock))}에 생존이 끝났습니다.`;
      overlaySummaryEl.textContent = `기록: 사냥감 ${state.stats.haresHunted}마리 · 모닥불 ${state.stats.firesMade}회 · 도구 ${state.stats.toolsCrafted}개 · 채집 Lv ${skillLevel(state.skills.gather)} · 사냥 Lv ${skillLevel(state.skills.hunt)} · 불 Lv ${skillLevel(state.skills.fire)} · 제작 Lv ${skillLevel(state.skills.craft)}. 음식과 재료의 절반을 잃지만 도구·모닥불·간이 잠자리는 남습니다.`;
      overlayEl.hidden = false;
      updateHud(true);
      updateContext(true);
      try { reviveBtn.focus({ preventScroll: true }); } catch { /* ignore */ }
    }

    function revive() {
      if (!pendingRevive) return;
      pendingRevive = false;
      pendingDeathCause = "";
      const beforeDay = dayOfClock(state.clock);
      const minute = minuteOfClock(state.clock);
      const dayStart = Math.floor(state.clock / DAY_MINUTES) * DAY_MINUTES;
      const targetClock = minute < 6 * 60 ? dayStart + 6 * 60 : dayStart + DAY_MINUTES + 6 * 60;
      state.clock = targetClock;
      const newDay = dayOfClock(state.clock);
      halveInventoryOnDeath(state);
      state.player.x = SPAWN.x;
      state.player.y = SPAWN.y;
      state.player.dir = "up";
      state.player.health = 55;
      state.player.hunger = 45;
      state.player.thirst = 42;
      state.player.energy = 55;
      state.player.bodyTemp = 36.5;
      state.poisonUntil = 0;
      state.predator.returnAt = 0;
      state.predator.hp = PREDATOR_HP;
      state.predator.x = world.predatorSpawn.x;
      state.predator.y = world.predatorSpawn.y;
      if (newDay > beforeDay) applyNewDay(newDay);
      overlayEl.hidden = true;
      paused = false;
      resetTransient();
      log(`무리 곁에서 다시 일어났습니다. (${newDay}일차 06:00) 음식과 재료의 절반을 잃었습니다.`);
      afterAction();
    }

    function resetGame() {
      state = createNewState(world);
      pendingRevive = false;
      pendingDeathCause = "";
      paused = false;
      resetConfirmUntil = 0;
      resetBtn.textContent = "처음부터";
      overlayEl.hidden = true;
      logEntries = [];
      logDirty = true;
      resetTransient();
      addNewGameLogs();
      afterAction();
    }

    function handleResetClick() {
      const now = performance.now();
      if (resetConfirmUntil > 0 && now <= resetConfirmUntil) {
        resetGame();
        return;
      }
      resetConfirmUntil = now + 4000;
      resetBtn.textContent = "정말 초기화할까요?";
    }

    function runAction(id) {
      if (paused) return;
      if (id === "sleep") executeSleep();
      else if (id === "cook") cookMeat();
      else if (id === "refuel") refuelFire();
      else if (id === "drink") drinkWater();
    }

    function interact() {
      if (paused) return;
      const now = performance.now();
      if (now < interactLockUntil) return;
      interactLockUntil = now + 240;
      const target = getTarget();
      if (target.kind === "predator") attackPredator();
      else if (target.kind === "hunt") huntHare(target.index);
      else if (target.kind === "gather") gatherNode(target.node);
      else if (target.kind === "drink") drinkWater();
      else {
        log("주변에 상호작용할 대상이 없습니다. 물가·자원·사냥감을 찾아보세요.");
        afterAction(false);
      }
    }

    function canWalkAt(x, y, margin = 5) {
      return x >= margin && y >= margin && x <= WORLD_W - margin && y <= WORLD_H - margin
        && !isWaterAt(x, y, margin);
    }

    function canPredatorStand(x, y) {
      if (!canWalkAt(x, y, 14)) return false;
      if (Math.hypot(x - CAMP.x, y - CAMP.y) <= CAMP_SAFE_RADIUS + 12) return false;
      for (const fire of state.fires) {
        if (Math.hypot(x - fire.x, y - fire.y) <= FIRE_SAFE_RADIUS + 12) return false;
      }
      return true;
    }

    function moveCreature(entity, dx, dy, canStand) {
      let moved = false;
      if (dx !== 0 && canStand(entity.x + dx, entity.y)) {
        entity.x += dx;
        moved = true;
      }
      if (dy !== 0 && canStand(entity.x, entity.y + dy)) {
        entity.y += dy;
        moved = true;
      }
      return moved;
    }

    function addTrack(kind, x, y, angle) {
      tracks.push({ kind, x, y, angle, expiresAt: state.clock + (TRACK_EXPIRE[kind] || 100) });
      if (tracks.length > 240) tracks.shift();
    }

    function pruneTracks() {
      while (tracks.length && tracks[0].expiresAt <= state.clock) tracks.shift();
    }

    function updatePlayerMovement(dt) {
      const dirs = new Set(input.keys);
      for (const dir of input.pads.values()) dirs.add(dir);
      let dx = 0;
      let dy = 0;
      if (dirs.has("up")) dy -= 1;
      if (dirs.has("down")) dy += 1;
      if (dirs.has("left")) dx -= 1;
      if (dirs.has("right")) dx += 1;
      if (dx === 0 && dy === 0) {
        playerMoving = false;
        playerWalkTime = 0;
        return;
      }
      const length = Math.hypot(dx, dy);
      dx /= length;
      dy /= length;
      if (Math.abs(dx) > Math.abs(dy) + 0.01) state.player.dir = dx < 0 ? "left" : "right";
      else state.player.dir = dy < 0 ? "up" : "down";
      const factor = speedFactor(state.player);
      const step = PLAYER_SPEED * factor * dt;
      const beforeX = state.player.x;
      const beforeY = state.player.y;
      moveCreature(state.player, dx * step, dy * step, (x, y) => canWalkAt(x, y, 5));
      const moved = Math.hypot(state.player.x - beforeX, state.player.y - beforeY) > 0.01;
      playerMoving = moved;
      playerWalkTime = moved ? playerWalkTime + dt * 9 * Math.max(0.55, factor) : 0;
    }

    function updateHares(dt) {
      const player = state.player;
      const predator = state.predator;
      const predatorActive = isPredatorActive(state);
      for (let index = 0; index < state.hares.length; index += 1) {
        const hare = state.hares[index];
        if (hare.hp <= 0) continue;
        const definition = world.hares[index];
        const runtime = hareRuntimes[index];
        const playerDist = Math.hypot(player.x - hare.x, player.y - hare.y);
        const predatorDist = predatorActive ? Math.hypot(predator.x - hare.x, predator.y - hare.y) : Infinity;
        let vx = 0;
        let vy = 0;
        let speed = 0;
        if (playerDist < HARE_FLEE_RADIUS || predatorDist < 130) {
          let ax = 0;
          let ay = 0;
          if (playerDist < HARE_FLEE_RADIUS) {
            const safeDist = Math.max(1, playerDist);
            const weight = 1.5 - (playerDist / HARE_FLEE_RADIUS) * 0.5;
            ax += ((hare.x - player.x) / safeDist) * weight;
            ay += ((hare.y - player.y) / safeDist) * weight;
          }
          if (predatorDist < 130) {
            const safeDist = Math.max(1, predatorDist);
            const weight = 1.5 - (predatorDist / 130) * 0.5;
            ax += ((hare.x - predator.x) / safeDist) * weight;
            ay += ((hare.y - predator.y) / safeDist) * weight;
          }
          const length = Math.hypot(ax, ay) || 1;
          vx = ax / length;
          vy = ay / length;
          speed = HARE_SPEED;
        } else {
          runtime.timer -= dt;
          const homeDist = Math.hypot(hare.x - definition.spawnX, hare.y - definition.spawnY);
          if (homeDist > 66) {
            runtime.angle = Math.atan2(definition.spawnY - hare.y, definition.spawnX - hare.x);
          } else if (runtime.timer <= 0) {
            runtime.timer = 2 + Math.random() * 3.5;
            runtime.angle = Math.random() * Math.PI * 2;
          }
          vx = Math.cos(runtime.angle);
          vy = Math.sin(runtime.angle);
          speed = 20;
        }
        if (speed <= 0) continue;
        let moved = moveCreature(hare, vx * speed * dt, vy * speed * dt, (x, y) => canWalkAt(x, y, 8));
        if (!moved && speed > 50) {
          const stepX = -vy * speed * dt;
          const stepY = vx * speed * dt;
          moved = moveCreature(hare, stepX, stepY, (x, y) => canWalkAt(x, y, 8))
            || moveCreature(hare, -stepX, -stepY, (x, y) => canWalkAt(x, y, 8));
          if (!moved) runtime.angle = Math.random() * Math.PI * 2;
        }
        const trackDist = Math.hypot(hare.x - runtime.trackX, hare.y - runtime.trackY);
        if (trackDist >= 22) {
          addTrack("hare", hare.x, hare.y, Math.atan2(hare.y - runtime.trackY, hare.x - runtime.trackX));
          runtime.trackX = hare.x;
          runtime.trackY = hare.y;
        }
      }
    }

    function updatePredator(dt) {
      const predator = state.predator;
      if (predator.returnAt > state.clock) return;
      if (predatorAttackCooldown > 0) predatorAttackCooldown = Math.max(0, predatorAttackCooldown - dt);
      const player = state.player;
      const env = getEnvironment(state, world);
      const distToPlayer = Math.hypot(player.x - predator.x, player.y - predator.y);
      const night = isNightClock(state.clock);
      const smell = state.inventory.rawMeat > 0;
      const detect = (night ? PREDATOR_DETECT_NIGHT : PREDATOR_DETECT_DAY)
        + (smell ? (night ? PREDATOR_SMELL_NIGHT : PREDATOR_SMELL_DAY) : 0);
      const chasing = !env.safe && distToPlayer <= detect;
      let dx = 0;
      let dy = 0;
      let speed = 0;
      if (chasing) {
        const safeDist = Math.max(1, distToPlayer);
        dx = (player.x - predator.x) / safeDist;
        dy = (player.y - predator.y) / safeDist;
        speed = night ? PREDATOR_SPEED_NIGHT : PREDATOR_SPEED_DAY;
      } else {
        predatorRuntime.timer -= dt;
        const targetDist = Math.hypot(predatorRuntime.x - predator.x, predatorRuntime.y - predator.y);
        if (predatorRuntime.timer <= 0 || targetDist < 14) {
          const angle = Math.random() * Math.PI * 2;
          const radius = 0.35 + Math.random() * 0.85;
          predatorRuntime.x = clamp(ROCK_ZONE.x + Math.cos(angle) * ROCK_ZONE.rx * radius, 40, WORLD_W - 40);
          predatorRuntime.y = clamp(ROCK_ZONE.y + Math.sin(angle) * ROCK_ZONE.ry * radius, 40, WORLD_H - 40);
          predatorRuntime.timer = 3 + Math.random() * 4;
        }
        const tx = predatorRuntime.x - predator.x;
        const ty = predatorRuntime.y - predator.y;
        const safeDist = Math.max(1, Math.hypot(tx, ty));
        dx = tx / safeDist;
        dy = ty / safeDist;
        speed = night ? PREDATOR_WANDER_NIGHT : PREDATOR_WANDER_DAY;
      }
      const moved = moveCreature(predator, dx * speed * dt, dy * speed * dt, canPredatorStand);
      if (!moved && speed > 0) {
        const stepX = -dy * speed * dt;
        const stepY = dx * speed * dt;
        const slid = moveCreature(predator, stepX, stepY, canPredatorStand)
          || moveCreature(predator, -stepX, -stepY, canPredatorStand);
        if (!slid && !chasing) predatorRuntime.timer = 0;
      }
      const trackDist = Math.hypot(predator.x - predatorRuntime.trackX, predator.y - predatorRuntime.trackY);
      if (trackDist >= 24) {
        addTrack("predator", predator.x, predator.y, Math.atan2(predator.y - predatorRuntime.trackY, predator.x - predatorRuntime.trackX));
        predatorRuntime.trackX = predator.x;
        predatorRuntime.trackY = predator.y;
      }
      const afterDist = Math.hypot(player.x - predator.x, player.y - predator.y);
      if (afterDist <= PREDATOR_ATTACK_RANGE && !getEnvironment(state, world).safe && predatorAttackCooldown <= 0) {
        predatorAttackCooldown = PREDATOR_ATTACK_COOLDOWN;
        const damage = 10 + Math.random() * 5;
        player.health = clamp(player.health - damage, 0, 100);
        hurtFlashUntil = simTime + 0.45;
        log(`표범의 발톱에 할퀴었습니다! 체력 -${Math.round(damage)}`);
        if (player.health <= 0) die("표범의 공격");
      }
    }

    function updateSimulation(dt) {
      simTime += dt;
      let dayChanged = false;
      const prevDay = dayOfClock(state.clock);
      state.clock += dt * MINUTES_PER_REAL_SECOND;
      const newDay = dayOfClock(state.clock);
      if (newDay > prevDay) {
        for (let day = prevDay + 1; day <= newDay; day += 1) applyNewDay(day);
        log(`${newDay}일차가 시작되었습니다.`);
        dayChanged = true;
      }

      for (const def of world.nodes) {
        const entry = state.nodes[def.id];
        if (entry && entry.left <= 0 && entry.refillAt > 0 && state.clock >= entry.refillAt) {
          delete state.nodes[def.id];
        }
      }

      for (let index = state.fires.length - 1; index >= 0; index -= 1) {
        const fire = state.fires[index];
        fire.fuel -= dt * MINUTES_PER_REAL_SECOND;
        if (fire.fuel <= 0) {
          state.fires.splice(index, 1);
          log("모닥불이 꺼졌습니다.");
        }
      }

      if (state.poisonUntil > 0 && state.clock >= state.poisonUntil) {
        state.poisonUntil = 0;
        log("배탈이 가라앉았습니다.");
      }

      state.hares.forEach((hare, index) => {
        if (hare.hp > 0) return;
        if (hare.respawnAt > 0 && state.clock >= hare.respawnAt) {
          const definition = world.hares[index];
          hare.x = definition.spawnX;
          hare.y = definition.spawnY;
          hare.hp = HARE_HP;
          hare.respawnAt = 0;
          const runtime = hareRuntimes[index];
          if (runtime) {
            runtime.trackX = hare.x;
            runtime.trackY = hare.y;
            runtime.angle = Math.random() * Math.PI * 2;
            runtime.timer = 1 + Math.random() * 2;
          }
        }
      });

      if (state.predator.returnAt > 0 && state.clock >= state.predator.returnAt) {
        state.predator.returnAt = 0;
        state.predator.hp = PREDATOR_HP;
        state.predator.x = world.predatorSpawn.x;
        state.predator.y = world.predatorSpawn.y;
        predatorRuntime.trackX = state.predator.x;
        predatorRuntime.trackY = state.predator.y;
        log("바위 지대 쪽에서 표범의 기척이 다시 느껴집니다.");
      }

      updatePlayerMovement(dt);
      if (isPredatorActive(state)) {
        updatePredator(dt);
        if (paused) return;
      }
      updateHares(dt);
      pruneTracks();

      const cause = applyNeeds(state, world, dt, { sleeping: false });
      if (cause) {
        die(cause);
        return;
      }

      autosaveAccumulator += dt;
      if (autosaveAccumulator >= AUTOSAVE_SECONDS) {
        autosaveAccumulator = 0;
        saveGame();
      } else if (dayChanged) {
        saveGame();
      }
      hudAccumulator += dt;
      if (hudAccumulator >= 0.12) {
        hudAccumulator = 0;
        updateHud();
      }
      contextAccumulator += dt;
      if (contextAccumulator >= 0.08) {
        contextAccumulator = 0;
        updateContext();
      }
    }

    // ---------- 지형과 화면 그리기 ----------
    function buildTerrain(worldData) {
      const layer = document.createElement("canvas");
      layer.width = WORLD_W;
      layer.height = WORLD_H;
      const g = layer.getContext("2d");

      for (let ty = 0; ty < WORLD_ROWS; ty += 1) {
        for (let tx = 0; tx < WORLD_COLS; tx += 1) {
          const n = hash2(tx, ty, 7);
          const n2 = hash2(tx, ty, 23);
          const r = Math.round(196 + n * 20 - n2 * 6);
          const gr = Math.round(174 + n * 18 - n2 * 5);
          const b = Math.round(103 + n2 * 22);
          g.fillStyle = `rgb(${r}, ${gr}, ${b})`;
          g.fillRect(tx * TILE, ty * TILE, TILE + 1, TILE + 1);
          if (n2 > 0.72) {
            g.fillStyle = n > 0.5 ? "rgba(151, 139, 78, 0.16)" : "rgba(214, 195, 137, 0.16)";
            g.beginPath();
            g.ellipse(tx * TILE + n * 24, ty * TILE + n2 * 20, 24 + n * 12, 14 + n2 * 8, n * 3, 0, TAU);
            g.fill();
          }
        }
      }

      for (let ty = 0; ty < WORLD_ROWS; ty += 1) {
        for (let tx = 0; tx < WORLD_COLS; tx += 1) {
          const count = 1 + Math.floor(hash2(tx, ty, 71) * 2.4);
          for (let i = 0; i < count; i += 1) {
            const h1 = hash2(tx * 7 + i, ty * 13 + i * 3, 101);
            const h2 = hash2(tx * 5 + i * 2, ty * 11 + i, 131);
            const x = tx * TILE + 4 + h1 * (TILE - 8);
            const y = ty * TILE + 6 + h2 * (TILE - 10);
            const len = 4 + hash2(tx + i, ty + i, 151) * 5;
            g.strokeStyle = i % 2 === 0 ? "rgba(126, 120, 62, 0.38)" : "rgba(226, 209, 146, 0.5)";
            g.lineWidth = 1.2;
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + (h1 - 0.5) * 4, y - len * 0.6, x + (h1 - 0.5) * 7, y - len);
            g.stroke();
          }
        }
      }

      for (let zoneIndex = 0; zoneIndex < SHRUB_ZONES.length; zoneIndex += 1) {
        const zone = SHRUB_ZONES[zoneIndex];
        const rng = mulberry32(0x51b0 + zoneIndex * 977);
        g.fillStyle = "rgba(118, 128, 68, 0.26)";
        g.beginPath();
        g.ellipse(zone.x, zone.y, zone.rx, zone.ry, 0, 0, TAU);
        g.fill();
        for (let i = 0; i < 70; i += 1) {
          const angle = rng() * TAU;
          const radius = Math.sqrt(rng());
          const x = zone.x + Math.cos(angle) * zone.rx * radius;
          const y = zone.y + Math.sin(angle) * zone.ry * radius;
          const size = 3 + rng() * 5;
          g.fillStyle = rng() < 0.5 ? "rgba(72, 92, 44, 0.42)" : "rgba(108, 124, 62, 0.4)";
          g.beginPath();
          g.ellipse(x, y, size, size * 0.62, rng() * 3, 0, TAU);
          g.fill();
        }
      }

      g.fillStyle = "rgba(148, 137, 115, 0.48)";
      g.beginPath();
      g.ellipse(ROCK_ZONE.x, ROCK_ZONE.y, ROCK_ZONE.rx, ROCK_ZONE.ry, 0, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(168, 158, 137, 0.36)";
      g.beginPath();
      g.ellipse(ROCK_ZONE.x - 24, ROCK_ZONE.y + 10, ROCK_ZONE.rx * 0.72, ROCK_ZONE.ry * 0.72, 0, 0, TAU);
      g.fill();
      const rockRng = mulberry32(0x9a17);
      for (let i = 0; i < 46; i += 1) {
        const angle = rockRng() * TAU;
        const radius = Math.sqrt(rockRng());
        const x = ROCK_ZONE.x + Math.cos(angle) * ROCK_ZONE.rx * radius * 0.94;
        const y = ROCK_ZONE.y + Math.sin(angle) * ROCK_ZONE.ry * radius * 0.94;
        const size = 3 + rockRng() * 7;
        g.fillStyle = "rgba(104, 98, 88, 0.35)";
        g.beginPath();
        g.ellipse(x + 1.5, y + 2, size, size * 0.55, 0, 0, TAU);
        g.fill();
        g.fillStyle = rockRng() < 0.5 ? "#a5a198" : "#928e85";
        g.beginPath();
        g.moveTo(x - size, y);
        g.lineTo(x - size * 0.4, y - size * 0.7);
        g.lineTo(x + size * 0.5, y - size * 0.5);
        g.lineTo(x + size, y);
        g.lineTo(x + size * 0.3, y + size * 0.3);
        g.closePath();
        g.fill();
      }

      const traceRiver = (extra, innerScale) => {
        g.beginPath();
        for (let y = -24; y <= WORLD_H + 24; y += 8) {
          const half = Math.max(0.1, riverHalfWidth(y) * innerScale + extra);
          const x = riverCenterX(y) - half;
          if (y === -24) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        for (let y = WORLD_H + 24; y >= -24; y -= 8) {
          const half = Math.max(0.1, riverHalfWidth(y) * innerScale + extra);
          g.lineTo(riverCenterX(y) + half, y);
        }
        g.closePath();
      };
      traceRiver(7, 1);
      g.fillStyle = "#907a4f";
      g.fill();
      traceRiver(0, 1);
      g.fillStyle = "#46899b";
      g.fill();
      traceRiver(0, 0.52);
      g.fillStyle = "rgba(112, 178, 190, 0.34)";
      g.fill();

      g.save();
      g.fillStyle = "#907a4f";
      g.beginPath();
      g.ellipse(POND.x, POND.y, POND.rx + 7, POND.ry + 7, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#46899b";
      g.beginPath();
      g.ellipse(POND.x, POND.y, POND.rx, POND.ry, 0, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(112, 178, 190, 0.34)";
      g.beginPath();
      g.ellipse(POND.x, POND.y, POND.rx * 0.8, POND.ry * 0.8, 0, 0, TAU);
      g.fill();
      g.restore();

      const waterRng = mulberry32(0x77aa);
      g.lineWidth = 1.2;
      g.strokeStyle = "rgba(232, 247, 250, 0.25)";
      for (let i = 0; i < 170; i += 1) {
        const y = 10 + waterRng() * (WORLD_H - 20);
        const offset = (waterRng() * 2 - 1) * riverHalfWidth(y) * 0.76;
        const x = riverCenterX(y) + offset;
        const len = 4 + waterRng() * 8;
        g.beginPath();
        g.moveTo(x - len / 2, y);
        g.quadraticCurveTo(x, y - 1.6, x + len / 2, y);
        g.stroke();
      }
      for (let i = 0; i < 26; i += 1) {
        const angle = waterRng() * TAU;
        const radius = Math.sqrt(waterRng()) * 0.78;
        const x = POND.x + Math.cos(angle) * POND.rx * radius;
        const y = POND.y + Math.sin(angle) * POND.ry * radius;
        const len = 4 + waterRng() * 8;
        g.beginPath();
        g.moveTo(x - len / 2, y);
        g.quadraticCurveTo(x, y - 1.6, x + len / 2, y);
        g.stroke();
      }

      g.fillStyle = "rgba(143, 121, 85, 0.5)";
      g.beginPath();
      g.ellipse(CAMP_DIRT.x, CAMP_DIRT.y, CAMP_DIRT.rx + 8, CAMP_DIRT.ry + 8, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#b89a6c";
      g.beginPath();
      g.ellipse(CAMP_DIRT.x, CAMP_DIRT.y, CAMP_DIRT.rx, CAMP_DIRT.ry, 0, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(202, 174, 125, 0.65)";
      g.beginPath();
      g.ellipse(CAMP_DIRT.x - 8, CAMP_DIRT.y - 4, CAMP_DIRT.rx * 0.72, CAMP_DIRT.ry * 0.7, 0, 0, TAU);
      g.fill();
      const dirtRng = mulberry32(0xcafe);
      for (let i = 0; i < 110; i += 1) {
        const angle = dirtRng() * TAU;
        const radius = Math.sqrt(dirtRng());
        const x = CAMP_DIRT.x + Math.cos(angle) * CAMP_DIRT.rx * radius;
        const y = CAMP_DIRT.y + Math.sin(angle) * CAMP_DIRT.ry * radius;
        g.fillStyle = dirtRng() < 0.5 ? "rgba(104, 82, 52, 0.24)" : "rgba(226, 206, 163, 0.36)";
        g.beginPath();
        g.arc(x, y, 1 + dirtRng() * 2.2, 0, TAU);
        g.fill();
      }
      return layer;
    }

    function drawShadow(g, x, y, rx, ry, alpha = 0.24) {
      g.fillStyle = `rgba(36, 27, 14, ${alpha})`;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, TAU);
      g.fill();
    }

    function drawTree(g, tree, now) {
      const s = tree.size;
      const x = tree.x;
      const y = tree.y;
      drawShadow(g, x + 10 * s, y + 2, 30 * s, 11 * s, 0.2);
      const sway = Math.sin(now * 0.8 + tree.x * 0.01) * 1.6 * s;
      g.lineCap = "round";
      g.strokeStyle = "#604429";
      if (tree.kind === "acacia") {
        g.lineWidth = 5 * s;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x - 5 * s, y - 24 * s, x + 3 * s, y - 48 * s);
        g.stroke();
        g.lineWidth = 3 * s;
        g.beginPath();
        g.moveTo(x - 1 * s, y - 34 * s);
        g.lineTo(x - 14 * s + sway * 0.5, y - 48 * s);
        g.moveTo(x + 1 * s, y - 38 * s);
        g.lineTo(x + 16 * s + sway * 0.5, y - 50 * s);
        g.stroke();
        const cx = x + 2 * s + sway;
        const cy = y - 54 * s;
        g.fillStyle = "#55672f";
        g.beginPath();
        g.ellipse(cx - 12 * s, cy + 3 * s, 25 * s, 12 * s, -0.12, 0, TAU);
        g.ellipse(cx + 15 * s, cy + 2 * s, 25 * s, 12 * s, 0.1, 0, TAU);
        g.ellipse(cx, cy - 2 * s, 30 * s, 11 * s, 0, 0, TAU);
        g.fill();
        g.fillStyle = "#72863f";
        g.beginPath();
        g.ellipse(cx - 16 * s, cy - 3 * s, 19 * s, 8 * s, -0.1, 0, TAU);
        g.ellipse(cx + 12 * s, cy - 5 * s, 21 * s, 8 * s, 0.08, 0, TAU);
        g.ellipse(cx - 1 * s, cy - 9 * s, 22 * s, 7 * s, 0, 0, TAU);
        g.fill();
        g.fillStyle = "rgba(154, 171, 86, 0.65)";
        g.beginPath();
        g.ellipse(cx - 6 * s, cy - 11 * s, 13 * s, 4.5 * s, -0.05, 0, TAU);
        g.ellipse(cx + 13 * s, cy - 7 * s, 10 * s, 4 * s, 0.1, 0, TAU);
        g.fill();
      } else {
        g.lineWidth = 4 * s;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 3 * s, y - 14 * s, x - 1 * s, y - 28 * s);
        g.stroke();
        const cx = x - 1 * s + sway;
        const cy = y - 32 * s;
        g.fillStyle = "#5a6f34";
        g.beginPath();
        g.arc(cx - 9 * s, cy + 4 * s, 14 * s, 0, TAU);
        g.arc(cx + 10 * s, cy + 3 * s, 13 * s, 0, TAU);
        g.arc(cx, cy - 5 * s, 16 * s, 0, TAU);
        g.fill();
        g.fillStyle = "#748a42";
        g.beginPath();
        g.arc(cx - 7 * s, cy - 3 * s, 10 * s, 0, TAU);
        g.arc(cx + 8 * s, cy - 4 * s, 10 * s, 0, TAU);
        g.arc(cx + 1 * s, cy - 10 * s, 10 * s, 0, TAU);
        g.fill();
        g.fillStyle = "rgba(158, 175, 92, 0.62)";
        g.beginPath();
        g.ellipse(cx - 3 * s, cy - 12 * s, 9 * s, 4.5 * s, -0.2, 0, TAU);
        g.fill();
      }
    }

    function drawFlame(g, x, y, width, height, color) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x - width / 2, y);
      g.quadraticCurveTo(x - width * 0.62, y - height * 0.52, x + Math.sin(nowSeconds() * 9 + x) * width * 0.16, y - height);
      g.quadraticCurveTo(x + width * 0.62, y - height * 0.52, x + width / 2, y);
      g.closePath();
      g.fill();
    }

    function nowSeconds() {
      return performance.now() / 1000;
    }

    function drawFire(g, x, y, big, fuelRatio, highlight = false) {
      const now = nowSeconds();
      const ringRx = big ? 22 : 15;
      const ringRy = big ? 10 : 7;
      drawShadow(g, x + 2, y + 2, ringRx + 6, ringRy + 2, 0.25);
      if (highlight) {
        g.strokeStyle = "rgba(255, 244, 200, 0.8)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(x, y, ringRx + 8, ringRy + 5, 0, 0, TAU);
        g.stroke();
      }
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * TAU + 0.3;
        const sx = x + Math.cos(angle) * ringRx;
        const sy = y + Math.sin(angle) * ringRy;
        g.fillStyle = i % 2 === 0 ? "#8c8980" : "#77746c";
        g.beginPath();
        g.ellipse(sx, sy, big ? 5.5 : 4.2, big ? 3.8 : 2.8, angle, 0, TAU);
        g.fill();
      }
      g.fillStyle = "#3b2a1a";
      g.beginPath();
      g.ellipse(x, y, ringRx * 0.74, ringRy * 0.74, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "#5a3a20";
      g.lineWidth = big ? 4 : 3;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - ringRx * 0.5, y + 1);
      g.lineTo(x + ringRx * 0.45, y - 3);
      g.moveTo(x - ringRx * 0.35, y - 4);
      g.lineTo(x + ringRx * 0.5, y + 2);
      g.stroke();
      const flicker = 0.88 + Math.sin(now * 11 + x * 0.13) * 0.09 + Math.sin(now * 17.3 + y) * 0.05;
      const scale = (big ? 1.25 : 0.9) * fuelRatio * flicker;
      const baseY = y - 1;
      drawFlame(g, x, baseY, 15 * scale, 28 * scale, "#dd5f27");
      drawFlame(g, x + 1.5 * scale, baseY, 10 * scale, 20 * scale, "#f29a33");
      drawFlame(g, x - 1 * scale, baseY, 6 * scale, 13 * scale, "#ffe08a");
      g.fillStyle = "rgba(255, 196, 96, 0.85)";
      for (let i = 0; i < 3; i += 1) {
        const phase = (now * 1.4 + i * 0.37 + x * 0.01) % 1;
        g.globalAlpha = (1 - phase) * 0.8;
        g.beginPath();
        g.arc(x + Math.sin(now * 4 + i * 2) * 6 * scale, baseY - (12 + phase * 26) * scale, 1.4, 0, TAU);
        g.fill();
      }
      g.globalAlpha = 1;
    }

    function drawLeanTo(g, x, y, big) {
      const w = big ? 31 : 26;
      const h = big ? 34 : 28;
      drawShadow(g, x + 5, y + 3, w * 0.95, 7, 0.24);
      g.fillStyle = "#59452c";
      g.beginPath();
      g.moveTo(x - w, y);
      g.lineTo(x, y - h);
      g.lineTo(x + w, y);
      g.closePath();
      g.fill();
      g.fillStyle = "#6e5738";
      g.beginPath();
      g.moveTo(x - w * 0.55, y);
      g.lineTo(x - 1, y - h * 0.72);
      g.lineTo(x + w * 0.55, y);
      g.closePath();
      g.fill();
      g.strokeStyle = "#b6975c";
      g.lineWidth = 2.4;
      g.lineCap = "round";
      for (let i = 1; i <= 4; i += 1) {
        const ratio = i / 5;
        const yy = y - h * (1 - ratio);
        const half = w * ratio;
        g.strokeStyle = i % 2 === 0 ? "#c4a76a" : "#a98a51";
        g.beginPath();
        g.moveTo(x - half, yy);
        g.quadraticCurveTo(x, yy + 4, x + half, yy);
        g.stroke();
      }
      g.strokeStyle = "#5e4226";
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(x - w - 4, y + 2);
      g.lineTo(x, y - h - 4);
      g.lineTo(x + w + 4, y + 2);
      g.stroke();
      g.beginPath();
      g.moveTo(x - 2, y - h - 3);
      g.lineTo(x + 2, y - h + 3);
      g.stroke();
    }

    function drawNode(g, node, highlighted) {
      const x = node.x;
      const y = node.y;
      const now = nowSeconds();
      drawShadow(g, x + 2, y + 2, 14, 6, 0.2);
      if (node.kind === "berry") {
        g.fillStyle = "#4c6a34";
        g.beginPath();
        g.arc(x - 8, y - 7, 9, 0, TAU);
        g.arc(x + 6, y - 9, 10, 0, TAU);
        g.arc(x, y - 14, 9, 0, TAU);
        g.fill();
        g.fillStyle = "#607e3f";
        g.beginPath();
        g.arc(x - 5, y - 12, 6, 0, TAU);
        g.arc(x + 7, y - 13, 6, 0, TAU);
        g.fill();
        g.fillStyle = "#a83261";
        const berries = [[-9, -13], [2, -18], [9, -10], [-1, -8], [-6, -6], [7, -17]];
        for (const [ox, oy] of berries) {
          g.beginPath();
          g.arc(x + ox, y + oy, 2.2, 0, TAU);
          g.fill();
        }
        g.fillStyle = "rgba(255, 182, 206, 0.65)";
        g.beginPath();
        g.arc(x - 9.5, y - 13.7, 0.9, 0, TAU);
        g.arc(x + 1.2, y - 18.7, 0.9, 0, TAU);
        g.fill();
      } else if (node.kind === "grass") {
        g.lineCap = "round";
        for (let i = 0; i < 9; i += 1) {
          const offset = -12 + i * 3;
          const lean = Math.sin(i * 1.7 + x * 0.04) * 5 + Math.sin(now * 1.6 + i) * 0.9;
          g.strokeStyle = i % 3 === 0 ? "#d9c36c" : i % 3 === 1 ? "#bca04c" : "#a78c42";
          g.lineWidth = 1.8;
          g.beginPath();
          g.moveTo(x + offset, y);
          g.quadraticCurveTo(x + offset + lean * 0.4, y - 8, x + offset + lean, y - 17 - (i % 2) * 3);
          g.stroke();
        }
        g.fillStyle = "#e0cc78";
        for (let i = 0; i < 4; i += 1) {
          const offset = -9 + i * 6;
          g.beginPath();
          g.arc(x + offset + Math.sin(i * 1.7) * 4, y - 17 - (i % 2) * 2, 1.5, 0, TAU);
          g.fill();
        }
      } else if (node.kind === "branch") {
        g.lineCap = "round";
        const sticks = [
          [-12, -2, 10, -8], [-10, -7, 11, -1], [-7, -4, 4, -12], [-11, -1, 6, -4], [2, -2, 12, -6]
        ];
        for (let i = 0; i < sticks.length; i += 1) {
          const [x1, y1, x2, y2] = sticks[i];
          g.strokeStyle = i % 2 === 0 ? "#7b5632" : "#8f683d";
          g.lineWidth = 2.6;
          g.beginPath();
          g.moveTo(x + x1, y + y1);
          g.lineTo(x + x2, y + y2);
          g.stroke();
        }
        g.strokeStyle = "#a27a4b";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x + 4, y - 5);
        g.lineTo(x + 10, y - 9);
        g.stroke();
      } else if (node.kind === "stone") {
        g.fillStyle = "#84878b";
        g.beginPath();
        g.ellipse(x + 6, y - 4, 8, 6, 0.2, 0, TAU);
        g.fill();
        g.fillStyle = "#9a9da1";
        g.beginPath();
        g.ellipse(x - 3, y - 6, 11, 8, -0.15, 0, TAU);
        g.fill();
        g.fillStyle = "#b6b9bc";
        g.beginPath();
        g.ellipse(x - 5, y - 9, 6.5, 3.6, -0.2, 0, TAU);
        g.fill();
        g.fillStyle = "rgba(70, 72, 74, 0.35)";
        g.beginPath();
        g.ellipse(x + 1, y - 1, 14, 4, 0, 0, TAU);
        g.fill();
      } else if (node.kind === "flint") {
        g.fillStyle = "#3d4c59";
        g.beginPath();
        g.moveTo(x - 10, y - 1);
        g.lineTo(x - 4, y - 12);
        g.lineTo(x + 3, y - 8);
        g.lineTo(x + 1, y);
        g.closePath();
        g.fill();
        g.fillStyle = "#576775";
        g.beginPath();
        g.moveTo(x + 1, y - 2);
        g.lineTo(x + 7, y - 11);
        g.lineTo(x + 12, y - 4);
        g.lineTo(x + 6, y + 1);
        g.closePath();
        g.fill();
        g.fillStyle = "rgba(200, 218, 230, 0.55)";
        g.beginPath();
        g.moveTo(x - 6, y - 6);
        g.lineTo(x - 3, y - 10);
        g.lineTo(x - 1, y - 7);
        g.closePath();
        g.fill();
      }
      if (highlighted) {
        g.strokeStyle = "rgba(255, 247, 214, 0.85)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(x, y - 4, 20, 13, 0, 0, TAU);
        g.stroke();
      }
    }

    function drawNpc(g, npc) {
      const now = nowSeconds();
      const x = npc.x;
      const y = npc.y;
      const bob = Math.sin(now * 1.4 + npc.x * 0.02) * 0.7;
      drawShadow(g, x, y, 10, 4.5, 0.26);
      g.lineCap = "round";
      g.strokeStyle = "#593c24";
      g.lineWidth = 3.5;
      g.beginPath();
      g.moveTo(x - 3.5, y - 11);
      g.lineTo(x - 4, y - 1);
      g.moveTo(x + 3.5, y - 11);
      g.lineTo(x + 4, y - 1);
      g.stroke();
      g.fillStyle = npc.tone === 0 ? "#8c6b45" : "#997752";
      g.beginPath();
      g.ellipse(x, y - 18 + bob, 8.5, 10.5, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "#805737";
      g.lineWidth = 3.2;
      g.beginPath();
      g.moveTo(x - 7, y - 21 + bob);
      g.lineTo(x - 10, y - 11 + bob);
      g.moveTo(x + 7, y - 21 + bob);
      g.lineTo(x + 10, y - 12 + bob);
      g.stroke();
      g.fillStyle = "#7a4c2d";
      g.beginPath();
      g.arc(x, y - 31 + bob, 6.2, 0, TAU);
      g.fill();
      g.fillStyle = "#2a1e16";
      g.beginPath();
      g.arc(x, y - 32.5 + bob, 6.3, Math.PI, TAU);
      g.fill();
      g.fillStyle = "rgba(191, 142, 85, 0.5)";
      g.beginPath();
      g.arc(x - 2, y - 28 + bob, 1.8, 0, TAU);
      g.fill();
    }

    function drawHare(g, hare, highlighted) {
      const face = state.player.x >= hare.x ? 1 : -1;
      const x = hare.x;
      const y = hare.y;
      drawShadow(g, x, y + 1, 10, 4, 0.24);
      if (highlighted) {
        g.strokeStyle = "rgba(255, 247, 214, 0.82)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(x, y, 17, 11, 0, 0, TAU);
        g.stroke();
      }
      g.fillStyle = "#9c7d57";
      g.beginPath();
      g.ellipse(x, y - 6, 9.5, 5.8, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#d3bd99";
      g.beginPath();
      g.ellipse(x - face * 7, y - 6, 3, 2.6, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#a58760";
      g.beginPath();
      g.arc(x + face * 7, y - 10, 4.2, 0, TAU);
      g.fill();
      g.strokeStyle = "#b0926a";
      g.lineWidth = 2.1;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x + face * 6, y - 13);
      g.lineTo(x + face * 5, y - 22);
      g.moveTo(x + face * 8, y - 13);
      g.lineTo(x + face * 9.5, y - 21);
      g.stroke();
      g.fillStyle = "#3a2a1d";
      g.beginPath();
      g.arc(x + face * 9.5, y - 10.5, 0.8, 0, TAU);
      g.fill();
      g.strokeStyle = "#7e6445";
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(x - face * 4, y - 1);
      g.lineTo(x - face * 4, y - 3);
      g.moveTo(x + face * 4, y - 1);
      g.lineTo(x + face * 4, y - 3);
      g.stroke();
    }

    function drawPredator(g, predator, highlighted) {
      const face = state.player.x >= predator.x ? 1 : -1;
      const x = predator.x;
      const y = predator.y;
      const now = nowSeconds();
      drawShadow(g, x + 2, y + 2, 25, 8, 0.3);
      if (highlighted) {
        g.strokeStyle = "rgba(255, 196, 150, 0.85)";
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(x, y - 2, 29, 15, 0, 0, TAU);
        g.stroke();
      }
      g.strokeStyle = "#b98a49";
      g.lineWidth = 5;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x - face * 19, y - 12);
      g.quadraticCurveTo(x - face * 30, y - 18 + Math.sin(now * 3) * 2, x - face * 33, y - 8 + Math.sin(now * 2.3) * 2);
      g.stroke();
      g.fillStyle = "#c69652";
      g.beginPath();
      g.ellipse(x, y - 12, 21, 9.5, 0, 0, TAU);
      g.fill();
      g.fillStyle = "#b58443";
      g.beginPath();
      g.ellipse(x - face * 7, y - 12, 12, 7.5, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "#b08043";
      g.lineWidth = 4.6;
      g.beginPath();
      g.moveTo(x - 14, y - 7);
      g.lineTo(x - 15 - Math.sin(now * 8) * 2, y);
      g.moveTo(x - 4, y - 5);
      g.lineTo(x - 2, y + Math.sin(now * 8 + 1) * 2);
      g.moveTo(x + 7, y - 6);
      g.lineTo(x + 8 + Math.sin(now * 8 + 2) * 2, y);
      g.moveTo(x + 15, y - 8);
      g.lineTo(x + 17 + Math.sin(now * 8 + 3) * 2, y - 1);
      g.stroke();
      g.fillStyle = "#c99b58";
      g.beginPath();
      g.arc(x + face * 19, y - 15, 8.5, 0, TAU);
      g.fill();
      g.fillStyle = "#b28243";
      g.beginPath();
      g.arc(x + face * 16, y - 22, 3.2, 0, TAU);
      g.arc(x + face * 22, y - 22, 3.2, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(255, 214, 122, 0.95)";
      g.beginPath();
      g.arc(x + face * 21, y - 16.5, 1.3, 0, TAU);
      g.arc(x + face * 24, y - 16.5, 1.3, 0, TAU);
      g.fill();
      g.fillStyle = "#3a2919";
      g.beginPath();
      g.arc(x + face * 26, y - 13.5, 1.4, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(89, 57, 25, 0.7)";
      const spots = [[-12, -15], [-5, -10], [1, -16], [7, -10], [11, -14], [-2, -13], [5, -13]];
      for (const [ox, oy] of spots) {
        g.beginPath();
        g.ellipse(x + ox, y + oy, 2.3, 1.7, ox * 0.2, 0, TAU);
        g.fill();
      }
    }

    function drawPlayer(g) {
      const player = state.player;
      const x = player.x;
      const y = player.y;
      const dir = player.dir;
      const dirVector = DIR_VECTORS[dir] || [0, 1];
      const bob = playerMoving ? Math.abs(Math.sin(playerWalkTime * 1.2)) * 1.8 : Math.sin(nowSeconds() * 2) * 0.5;
      const legSwing = playerMoving ? Math.sin(playerWalkTime * 1.2) * 4 : 0;
      drawShadow(g, x, y + 1, 12, 5, 0.3);
      g.lineCap = "round";
      g.strokeStyle = "#593b24";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x - 4, y - 12);
      g.lineTo(x - 4 - legSwing * 0.45, y - 1);
      g.moveTo(x + 4, y - 12);
      g.lineTo(x + 4 + legSwing * 0.45, y - 1);
      g.stroke();
      g.fillStyle = "#8c6840";
      g.beginPath();
      g.ellipse(x, y - 19 + bob, 9, 11, 0, 0, TAU);
      g.fill();
      g.fillStyle = "rgba(201, 164, 104, 0.65)";
      g.beginPath();
      g.ellipse(x - 2, y - 21 + bob, 4, 6, 0.3, 0, TAU);
      g.fill();
      g.strokeStyle = "#7b4e2e";
      g.lineWidth = 3.4;
      g.beginPath();
      g.moveTo(x - 7, y - 22 + bob);
      g.lineTo(x - 10 + legSwing * 0.2, y - 12 + bob);
      g.moveTo(x + 7, y - 22 + bob);
      g.lineTo(x + 10 - legSwing * 0.2, y - 13 + bob);
      g.stroke();
      g.fillStyle = "#8a5835";
      g.beginPath();
      g.arc(x, y - 33 + bob, 6.8, 0, TAU);
      g.fill();
      g.fillStyle = "#2b2019";
      g.beginPath();
      if (dir === "up") {
        g.arc(x, y - 33 + bob, 7, 0, TAU);
      } else {
        g.arc(x, y - 34.5 + bob, 6.9, Math.PI, TAU);
        g.ellipse(x - dirVector[0] * 3.2, y - 33.5 + bob, 4.2, 5.2, 0, 0, TAU);
      }
      g.fill();
      if (dir !== "up") {
        const eyeOffset = dir === "left" ? -2.6 : dir === "right" ? 2.6 : 0;
        g.fillStyle = "#1d1511";
        g.beginPath();
        g.arc(x + eyeOffset - 2, y - 32 + bob, 0.9, 0, TAU);
        g.arc(x + eyeOffset + 2, y - 32 + bob, 0.9, 0, TAU);
        g.fill();
      }
      if (state.tools.spear) {
        const sx = x + dirVector[0] * 5;
        const sy = y - 22 + bob;
        const ex = x + dirVector[0] * 27;
        const ey = y - 22 + dirVector[1] * 24 + bob;
        g.strokeStyle = "#7b5a35";
        g.lineWidth = 2.6;
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(ex, ey);
        g.stroke();
        g.fillStyle = "#b8b6ad";
        g.beginPath();
        g.arc(ex, ey, 3, 0, TAU);
        g.fill();
        g.fillStyle = "#e2d7b8";
        g.beginPath();
        g.arc(ex - 1, ey - 1, 1.2, 0, TAU);
        g.fill();
      } else if (state.tools.knife) {
        const hx = x + dirVector[0] * 10 + 5;
        const hy = y - 15 + bob;
        g.strokeStyle = "#7b5a35";
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(hx - 2, hy + 2);
        g.lineTo(hx + 3, hy - 4);
        g.stroke();
        g.fillStyle = "#b8b6ad";
        g.beginPath();
        g.moveTo(hx + 2, hy - 3);
        g.lineTo(hx + 7, hy - 8);
        g.lineTo(hx + 8, hy - 5);
        g.lineTo(hx + 4, hy - 1);
        g.closePath();
        g.fill();
      }
      if (simTime < hurtFlashUntil) {
        g.strokeStyle = `rgba(226, 70, 55, ${(0.55 + Math.sin(nowSeconds() * 30) * 0.25).toFixed(3)})`;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y - 18, 17, 0, TAU);
        g.stroke();
      }
    }

    function drawTracks(g) {
      for (const track of tracks) {
        const total = TRACK_EXPIRE[track.kind] || 100;
        const life = clamp((track.expiresAt - state.clock) / total, 0, 1);
        const alpha = 0.15 + 0.3 * life;
        g.save();
        g.translate(track.x, track.y);
        g.rotate(track.angle);
        if (track.kind === "hare") {
          g.fillStyle = `rgba(84, 64, 38, ${alpha.toFixed(3)})`;
          g.beginPath();
          g.ellipse(0, -3.5, 4.2, 2.1, 0, 0, TAU);
          g.ellipse(0, 3.5, 4.2, 2.1, 0, 0, TAU);
          g.fill();
        } else {
          g.fillStyle = `rgba(52, 37, 24, ${(alpha + 0.12).toFixed(3)})`;
          g.beginPath();
          g.ellipse(0, 0, 6.2, 4.6, 0, 0, TAU);
          g.fill();
          for (let toe = -1; toe <= 1; toe += 1) {
            g.beginPath();
            g.arc(5.2, toe * 3.3, 1.8, 0, TAU);
            g.fill();
          }
        }
        g.restore();
      }
    }

    function drawNight(viewX, viewY) {
      const nf = nightFactor(minuteOfClock(state.clock));
      if (nf <= 0.01) return;
      const now = nowSeconds();
      lightCtx.globalCompositeOperation = "source-over";
      lightCtx.clearRect(0, 0, VIEW_W, VIEW_H);
      lightCtx.fillStyle = `rgba(8, 14, 34, ${(0.76 * nf).toFixed(3)})`;
      lightCtx.fillRect(0, 0, VIEW_W, VIEW_H);
      lightCtx.globalCompositeOperation = "destination-out";
      const lights = [
        { x: CAMP.x, y: CAMP.y, r: 232 + Math.sin(now * 9) * 6, strength: 1 },
        { x: state.player.x, y: state.player.y, r: 86, strength: 0.55 }
      ];
      for (const fire of state.fires) {
        lights.push({ x: fire.x, y: fire.y, r: 148 + Math.sin(now * 11 + fire.x * 0.1) * 5, strength: 0.95 });
      }
      for (const light of lights) {
        const sx = light.x - viewX;
        const sy = light.y - viewY;
        if (sx + light.r < 0 || sx - light.r > VIEW_W || sy + light.r < 0 || sy - light.r > VIEW_H) continue;
        const gradient = lightCtx.createRadialGradient(sx, sy, 4, sx, sy, light.r);
        gradient.addColorStop(0, `rgba(0, 0, 0, ${light.strength})`);
        gradient.addColorStop(0.55, `rgba(0, 0, 0, ${light.strength * 0.6})`);
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
        lightCtx.fillStyle = gradient;
        lightCtx.beginPath();
        lightCtx.arc(sx, sy, light.r, 0, TAU);
        lightCtx.fill();
      }
      lightCtx.globalCompositeOperation = "source-over";
      ctx.drawImage(lightCanvas, 0, 0);

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const light of lights) {
        if (light.r < 100) continue;
        const sx = light.x - viewX;
        const sy = light.y - viewY;
        if (sx + light.r < 0 || sx - light.r > VIEW_W || sy + light.r < 0 || sy - light.r > VIEW_H) continue;
        const flicker = 0.84 + Math.sin(now * 12 + light.x * 0.05) * 0.08;
        const radius = light.r * 0.82;
        const gradient = ctx.createRadialGradient(sx, sy, 4, sx, sy, radius);
        gradient.addColorStop(0, `rgba(255, 154, 62, ${(0.24 * nf * flicker).toFixed(3)})`);
        gradient.addColorStop(0.5, `rgba(255, 118, 38, ${(0.1 * nf * flicker).toFixed(3)})`);
        gradient.addColorStop(1, "rgba(255, 100, 30, 0)");
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    function drawVignettes() {
      const player = state.player;
      const now = nowSeconds();
      let danger = 0;
      if (player.health < 35) danger = Math.max(danger, ((35 - player.health) / 35) * 0.55);
      if (simTime < hurtFlashUntil) danger = Math.max(danger, 0.45);
      if (isPredatorActive(state)) {
        const dist = Math.hypot(player.x - state.predator.x, player.y - state.predator.y);
        if (dist < 260) danger = Math.max(danger, (1 - dist / 260) * 0.28);
      }
      if (danger <= 0.01) return;
      const pulse = 0.85 + Math.sin(now * 5) * 0.15;
      const alpha = clamp(danger * pulse, 0, 0.6);
      const gradient = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.28, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.72);
      gradient.addColorStop(0, "rgba(120, 10, 10, 0)");
      gradient.addColorStop(1, `rgba(150, 16, 12, ${alpha.toFixed(3)})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    function render() {
      const player = state.player;
      const viewX = clamp(player.x - VIEW_W / 2, 0, WORLD_W - VIEW_W);
      const viewY = clamp(player.y - VIEW_H / 2, 0, WORLD_H - VIEW_H);
      const now = nowSeconds();
      const target = getTarget();
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      ctx.save();
      ctx.translate(-Math.round(viewX), -Math.round(viewY));
      ctx.drawImage(terrainCanvas, 0, 0);
      drawTracks(ctx);

      const entities = [];
      for (const tree of world.trees) {
        entities.push({ y: tree.y, order: 1, type: "tree", data: tree });
      }
      for (const node of world.nodes) {
        const entry = state.nodes[node.id];
        const left = entry ? entry.left : node.max;
        if (left <= 0) continue;
        entities.push({
          y: node.y,
          order: 2,
          type: "node",
          data: node,
          highlight: target.kind === "gather" && target.node && target.node.id === node.id
        });
      }
      entities.push({ y: CAMP.y, order: 3, type: "campfire" });
      const env = getEnvironment(state, world);
      for (let index = 0; index < state.fires.length; index += 1) {
        const fire = state.fires[index];
        entities.push({
          y: fire.y,
          order: 3,
          type: "fire",
          data: fire,
          highlight: index === env.nearestFire && env.nearestFireDist <= FIRE_REFUEL_RADIUS
        });
      }
      entities.push({ y: world.campLeanTo.y, order: 1, type: "leanto", data: world.campLeanTo, big: true });
      for (const leanTo of state.leanTos) {
        entities.push({ y: leanTo.y, order: 1, type: "leanto", data: leanTo, big: false });
      }
      for (const npc of world.npcs) {
        entities.push({ y: npc.y, order: 1, type: "npc", data: npc });
      }
      state.hares.forEach((hare, index) => {
        if (hare.hp <= 0) return;
        entities.push({
          y: hare.y,
          order: 4,
          type: "hare",
          data: hare,
          highlight: target.kind === "hunt" && target.index === index
        });
      });
      if (isPredatorActive(state)) {
        entities.push({
          y: state.predator.y,
          order: 4,
          type: "predator",
          data: state.predator,
          highlight: target.kind === "predator"
        });
      }
      entities.push({ y: player.y, order: 5, type: "player" });
      entities.sort((a, b) => a.y - b.y || a.order - b.order);

      for (const entity of entities) {
        if (entity.type === "tree") drawTree(ctx, entity.data, now);
        else if (entity.type === "node") drawNode(ctx, entity.data, entity.highlight);
        else if (entity.type === "campfire") drawFire(ctx, CAMP.x, CAMP.y, true, 1, false);
        else if (entity.type === "fire") {
          const range = Math.max(1, fireFuelFor(state.skills.fire));
          const ratio = clamp(entity.data.fuel / range, 0.3, 1);
          drawFire(ctx, entity.data.x, entity.data.y, false, ratio, entity.highlight);
        } else if (entity.type === "leanto") drawLeanTo(ctx, entity.data.x, entity.data.y, entity.big);
        else if (entity.type === "npc") drawNpc(ctx, entity.data);
        else if (entity.type === "hare") drawHare(ctx, entity.data, entity.highlight);
        else if (entity.type === "predator") drawPredator(ctx, entity.data, entity.highlight);
        else if (entity.type === "player") drawPlayer(ctx);
      }
      ctx.restore();
      drawNight(viewX, viewY);
      drawVignettes();
    }

    // ---------- 입력과 시작 ----------
    const dpadButtons = Array.from(document.querySelectorAll(".survival-dpad-btn"));
    const KEY_DIRS = {
      KeyW: "up", ArrowUp: "up",
      KeyS: "down", ArrowDown: "down",
      KeyA: "left", ArrowLeft: "left",
      KeyD: "right", ArrowRight: "right"
    };

    function syncPadButtons() {
      const active = new Set(input.pads.values());
      for (const button of dpadButtons) {
        button.classList.toggle("is-pressed", active.has(button.dataset.dir));
      }
    }

    function clearHeldInput() {
      input.keys.clear();
      input.pads.clear();
      syncPadButtons();
    }

    function isTypingTarget(target) {
      if (!target || !(target instanceof Element)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    }

    for (const button of dpadButtons) {
      const dir = button.dataset.dir;
      if (!dir) continue;
      button.addEventListener("pointerdown", (event) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        event.preventDefault();
        try { button.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        input.pads.set(event.pointerId, dir);
        syncPadButtons();
      });
      const release = (event) => {
        if (input.pads.delete(event.pointerId)) syncPadButtons();
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
      button.addEventListener("contextmenu", (event) => event.preventDefault());
    }
    window.addEventListener("pointerup", (event) => {
      if (input.pads.delete(event.pointerId)) syncPadButtons();
    });
    window.addEventListener("pointercancel", (event) => {
      if (input.pads.delete(event.pointerId)) syncPadButtons();
    });

    window.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (paused || pendingRevive) return;
      if (event.code === "KeyE") {
        if (event.repeat) return;
        event.preventDefault();
        interact();
        return;
      }
      const dir = KEY_DIRS[event.code];
      if (dir) {
        event.preventDefault();
        input.keys.add(dir);
      }
    });
    window.addEventListener("keyup", (event) => {
      const dir = KEY_DIRS[event.code];
      if (dir) input.keys.delete(dir);
    });
    window.addEventListener("blur", clearHeldInput);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) return;
      clearHeldInput();
      if (!paused && !pendingRevive) saveGame();
    });
    window.addEventListener("pagehide", () => {
      if (!paused && !pendingRevive) saveGame();
    });

    actionBtn.addEventListener("click", interact);
    resetBtn.addEventListener("click", handleResetClick);
    reviveBtn.addEventListener("click", revive);

    updateHud(true);
    updateContext(true);
    render();
    lastFrame = performance.now();
    requestAnimationFrame(frame);

    function frame(now) {
      const rawDelta = (now - lastFrame) / 1000;
      lastFrame = now;
      const dt = clamp(Number.isFinite(rawDelta) ? rawDelta : 0, 0, 0.05);
      if (!paused && !pendingRevive) updateSimulation(dt);
      render();
      requestAnimationFrame(frame);
    }
  }
})();
