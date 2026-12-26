import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// survival.js의 화면 코드는 캔버스가 없으면 건너뛰고, 계산 도우미만 검증합니다.
const source = readFileSync(new URL("../assets/survival.js", import.meta.url), "utf8");
const sandbox = {
  console,
  performance: { now: () => 0 },
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem: () => {} }
};
sandbox.window = sandbox;
createContext(sandbox);
runInContext(source, sandbox);
const S = sandbox.SAPSurvival;

const FAR_LAND = { x: 900, y: 1000 };

function newState() {
  return S.createNewState(world);
}

const world = S.createWorld();

test("fixed daily rhythm constants", () => {
  assert.equal(S.DAY_MINUTES, 1440);
  assert.equal(S.REAL_DAY_SECONDS, 600);
  assert.ok(Math.abs(S.MINUTES_PER_REAL_SECOND - 2.4) < 1e-9);
  assert.equal(S.START_CLOCK, 450);
  assert.equal(S.formatClock(450), "07:30");
  assert.equal(S.formatClock(1441), "00:01");
  assert.equal(S.minuteOfClock(1440 + 450), 450);
  assert.equal(S.dayOfClock(0), 1);
  assert.equal(S.dayOfClock(450), 1);
  assert.equal(S.dayOfClock(1440), 2);
  assert.equal(S.dayOfClock(1440 * 3 + 5), 4);
});

test("night factor and period labels move smoothly through dusk and dawn", () => {
  assert.equal(S.nightFactor(12 * 60), 0);
  assert.equal(S.nightFactor(0), 1);
  assert.equal(S.nightFactor(23 * 60), 1);
  assert.ok(Math.abs(S.nightFactor(18.5 * 60) - 0.5) < 1e-9);
  assert.ok(Math.abs(S.nightFactor(5.5 * 60) - 0.5) < 1e-9);
  assert.equal(S.periodLabel(3 * 60), "밤");
  assert.equal(S.periodLabel(6 * 60), "새벽");
  assert.equal(S.periodLabel(9 * 60), "오전");
  assert.equal(S.periodLabel(14 * 60), "오후");
  assert.equal(S.periodLabel(18 * 60), "해질녘");
  assert.equal(S.periodLabel(21 * 60), "밤");
  assert.equal(S.isNightClock(19 * 60), true);
  assert.equal(S.isNightClock(5 * 60 + 29), true);
  assert.equal(S.isNightClock(5 * 60 + 30), false);
  assert.equal(S.isNightClock(18 * 60 + 59), false);
});

test("world generation is deterministic and places resources on land", () => {
  const again = S.createWorld();
  assert.equal(JSON.stringify(again), JSON.stringify(world));
  assert.ok(world.nodes.length >= 60, `expected enough nodes, got ${world.nodes.length}`);
  const kinds = new Set(world.nodes.map((node) => node.kind));
  for (const kind of ["berry", "grass", "branch", "stone", "flint"]) assert.ok(kinds.has(kind), `${kind} nodes`);
  for (const node of world.nodes) {
    assert.ok(!S.isWaterAt(node.x, node.y, 10), `${node.kind} at ${node.x},${node.y} must be on land`);
    assert.ok(node.x > 15 && node.x < S.WORLD_W - 15 && node.y > 15 && node.y < S.WORLD_H - 15);
  }
  for (const tree of world.trees) {
    assert.ok(!S.isWaterAt(tree.x, tree.y, 8), "trees are on land");
    assert.ok(Math.hypot(tree.x - S.CAMP.x, tree.y - S.CAMP.y) > 100, "trees do not crowd the camp");
  }
  assert.equal(world.hares.length, 5);
  for (const hare of world.hares) {
    assert.ok(!S.isWaterAt(hare.spawnX, hare.spawnY, 15), "hare spawn is dry");
  }
  assert.ok(!S.isWaterAt(world.predatorSpawn.x, world.predatorSpawn.y, 12));
  assert.ok(!S.isWaterAt(world.campLeanTo.x, world.campLeanTo.y, 10));
  assert.ok(!S.isWaterAt(S.SPAWN.x, S.SPAWN.y, 5), "player spawn is walkable");
  const nearCamp = (kind) => world.nodes.some((node) => node.kind === kind
    && Math.hypot(node.x - S.CAMP.x, node.y - S.CAMP.y) <= 250);
  for (const kind of ["grass", "branch", "stone", "berry"]) assert.ok(nearCamp(kind), `starter ${kind} nearby`);
  const flint = world.nodes.filter((node) => node.kind === "flint");
  assert.ok(flint.length >= 6, `flint nodes placed: ${flint.length}`);
});

test("new state starts at the camp with basic survival values and empty bag", () => {
  const state = newState();
  assert.equal(state.version, 1);
  assert.equal(state.clock, S.START_CLOCK);
  assert.deepEqual({ x: state.player.x, y: state.player.y }, { x: S.SPAWN.x, y: S.SPAWN.y });
  assert.equal(state.player.health, 100);
  assert.equal(state.player.bodyTemp, 36.5);
  for (const key of S.ITEM_KEYS) assert.equal(state.inventory[key], 0);
  assert.deepEqual(JSON.parse(JSON.stringify(state.tools)), { knife: null, spear: null });
  assert.deepEqual(JSON.parse(JSON.stringify(state.skills)), { gather: 0, hunt: 0, fire: 0, craft: 0 });
  assert.equal(state.hares.length, world.hares.length);
  assert.equal(state.predator.hp, S.PREDATOR_HP);
});

test("save normalization restores progress, clamps bad values and rejects wrong versions", () => {
  const state = newState();
  state.clock = 1234.5;
  state.player.x = 654;
  state.player.y = 789;
  state.player.dir = "left";
  state.player.health = 61;
  state.player.hunger = 42;
  state.player.thirst = 37;
  state.player.energy = 55;
  state.player.bodyTemp = 36.2;
  state.inventory = { berry: 4, rawMeat: 1, cookedMeat: 2, grass: 3, branch: 5, stone: 6, flint: 1 };
  state.tools.knife = { dur: 7, max: 24 };
  state.skills = { gather: 30, hunt: 12, fire: 5, craft: 90 };
  const def = world.nodes.find((node) => node.kind === "berry");
  state.nodes[def.id] = { left: 1, refillAt: 0 };
  state.fires = [{ x: 900, y: 1000, fuel: 300 }];
  state.leanTos = [{ x: 940, y: 1000 }];
  state.hares[0].x = 800;
  state.hares[0].y = 900;
  state.hares[0].hp = 1;
  state.predator.x = 1200;
  state.predator.y = 400;
  state.poisonUntil = 1300;
  state.milestones = { 3: true, 7: false, 14: false };
  state.stats = { haresHunted: 2, firesMade: 3, toolsCrafted: 1, daysSurvived: 2 };

  const restored = S.normalizeSave(JSON.parse(JSON.stringify(state)), world);
  assert.ok(restored);
  assert.equal(restored.clock, 1234.5);
  assert.equal(restored.player.x, 654);
  assert.equal(restored.player.y, 789);
  assert.equal(restored.player.dir, "left");
  assert.equal(restored.player.health, 61);
  assert.equal(restored.player.bodyTemp, 36.2);
  assert.equal(restored.inventory.cookedMeat, 2);
  assert.equal(restored.inventory.flint, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.tools.knife)), { dur: 7, max: 24 });
  assert.equal(restored.tools.spear, null);
  assert.equal(restored.skills.craft, 90);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.nodes[def.id])), { left: 1, refillAt: 0 });
  assert.equal(restored.fires.length, 1);
  assert.equal(restored.fires[0].fuel, 300);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.leanTos)), [{ x: 940, y: 1000 }]);
  assert.equal(restored.hares[0].x, 800);
  assert.equal(restored.hares[0].hp, 1);
  assert.equal(restored.predator.x, 1200);
  assert.equal(restored.poisonUntil, 1300);
  assert.equal(restored.milestones[3], true);
  assert.equal(restored.stats.firesMade, 3);

  assert.equal(S.normalizeSave(null, world), null);
  assert.equal(S.normalizeSave({ version: 2 }, world), null);
  assert.equal(S.normalizeSave([], world), null);

  const dirty = S.normalizeSave({
    version: 1,
    clock: -50,
    player: { x: S.POND.x, y: S.POND.y, health: 999, hunger: -8, thirst: "nope", energy: 500, bodyTemp: 99, dir: "diagonal" },
    inventory: { berry: -5, branch: "10", stone: 99999 },
    tools: { knife: { dur: 99, max: 10 }, spear: { dur: 0, max: 20 } },
    skills: { gather: -4, hunt: 50000 },
    fires: [{ x: S.POND.x, y: S.POND.y, fuel: 100 }, { x: 100, y: 100, fuel: 50 }, { x: 10, y: 10, fuel: 50 }],
    leanTos: [{ x: S.CAMP.x, y: S.CAMP.y }, { x: "bad", y: 10 }]
  }, world);
  assert.ok(dirty);
  assert.equal(dirty.clock, 0);
  assert.equal(dirty.player.x, S.SPAWN.x);
  assert.equal(dirty.player.y, S.SPAWN.y);
  assert.equal(dirty.player.dir, "up");
  assert.equal(dirty.player.health, 100);
  assert.equal(dirty.player.hunger, 0);
  assert.equal(dirty.player.thirst, 72);
  assert.equal(dirty.player.energy, 100);
  assert.equal(dirty.player.bodyTemp, 38.2);
  assert.equal(dirty.inventory.berry, 0);
  assert.equal(dirty.inventory.branch, 10);
  assert.equal(dirty.inventory.stone, 9999);
  assert.deepEqual(JSON.parse(JSON.stringify(dirty.tools.knife)), { dur: 10, max: 10 });
  assert.equal(dirty.tools.spear, null);
  assert.equal(dirty.skills.gather, 0);
  assert.equal(dirty.skills.hunt, 9999);
  assert.equal(dirty.fires.length, 1);
  assert.equal(dirty.fires[0].x, 100);
  assert.equal(dirty.leanTos.length, 1);
});

test("water, banks, landmarks and drinking distance agree", () => {
  const riverY = 688;
  const cx = S.riverCenterX(riverY);
  assert.equal(S.isWaterAt(cx, riverY), true);
  assert.equal(S.waterEdgeDistance(cx, riverY), 0);
  const bankX = cx + S.riverHalfWidth(riverY) + 20;
  assert.equal(S.isWaterAt(bankX, riverY), false);
  const edge = S.waterEdgeDistance(bankX, riverY);
  assert.ok(edge > 10 && edge <= S.DRINK_RADIUS, `bank should be reachable for drinking: ${edge}`);
  assert.equal(S.isWaterAt(S.POND.x, S.POND.y), true);
  assert.equal(S.isWaterAt(S.POND.x + S.POND.rx + 12, S.POND.y), false);
  assert.ok(S.waterEdgeDistance(S.POND.x + S.POND.rx + 12, S.POND.y) <= S.DRINK_RADIUS);
  assert.equal(S.getPlaceName(S.CAMP.x, S.CAMP.y), "무리의 야영지");
  assert.equal(S.getPlaceName(S.ROCK_ZONE.x, S.ROCK_ZONE.y), "바위 지대");
  assert.equal(S.getPlaceName(S.SHRUB_ZONES[0].x, S.SHRUB_ZONES[0].y), "관목숲");
  assert.equal(S.getPlaceName(bankX, riverY), "강가");
  assert.equal(S.getPlaceName(S.POND.x, S.POND.y + S.POND.ry + 30), "물웅덩이");
  assert.equal(S.getPlaceName(FAR_LAND.x, FAR_LAND.y), "관목숲");
  assert.equal(S.getPlaceName(1200, 600), "사바나 초원");
});

test("skill levels follow thresholds and improve gathering, fire and tools", () => {
  assert.equal(S.skillLevel(0), 1);
  assert.equal(S.skillLevel(11), 1);
  assert.equal(S.skillLevel(12), 2);
  assert.equal(S.skillLevel(29), 2);
  assert.equal(S.skillLevel(30), 3);
  assert.equal(S.skillLevel(54), 3);
  assert.equal(S.skillLevel(55), 4);
  assert.equal(S.skillLevel(89), 4);
  assert.equal(S.skillLevel(90), 5);
  assert.equal(S.skillLevel(999), 5);
  assert.equal(S.skillProgress(0).percent, 0);
  assert.equal(S.skillProgress(12).level, 2);
  assert.equal(S.skillProgress(12).into, 0);
  assert.equal(S.skillProgress(29).percent, 94);
  assert.equal(S.skillProgress(90).percent, 100);
  assert.equal(S.skillProgress(90).maxed, true);
  assert.ok(S.gatherBonusChance(90) > S.gatherBonusChance(12));
  assert.ok(S.gatherBonusChance(0) === 0);
  assert.ok(S.fireFuelFor(90) > S.fireFuelFor(0));
  assert.ok(S.refuelAmountFor(90) > S.refuelAmountFor(0));
  assert.ok(S.toolMaxDurability("knife", 90) > S.toolMaxDurability("knife", 0));
  assert.ok(S.toolMaxDurability("spear", 0) < S.toolMaxDurability("knife", 0));

  const state = newState();
  const gained = S.grantSkillXp(state, "gather", 30);
  assert.equal(state.skills.gather, 30);
  assert.equal(gained.before, 1);
  assert.equal(gained.after, 3);
  assert.equal(gained.levels, 2);
  assert.equal(S.grantSkillXp(state, "missing", 50).levels, 0);
  state.skills.gather = 9990;
  S.grantSkillXp(state, "gather", 500);
  assert.equal(state.skills.gather, 9999);
});

test("camp, fire and lean-to provide warmth, safety, cooking and sleep", () => {
  const state = newState();
  const camp = S.getEnvironment(state, world);
  assert.equal(camp.warm, true);
  assert.equal(camp.safe, true);
  assert.equal(camp.canSleep, true);
  assert.equal(camp.nearCook, true);
  assert.equal(camp.canDrink, false);

  state.fires.push({ x: FAR_LAND.x + 10, y: FAR_LAND.y, fuel: 500 });
  state.player.x = FAR_LAND.x;
  state.player.y = FAR_LAND.y;
  const byFire = S.getEnvironment(state, world);
  assert.equal(byFire.safe, true);
  assert.equal(byFire.warm, true);
  assert.equal(byFire.canSleep, true);
  assert.equal(byFire.nearCook, true);
  assert.equal(byFire.nearestFire, 0);
  assert.ok(byFire.nearestFireDist <= 64);
  assert.equal(S.isSafeAt(state, world, state.player.x, state.player.y), true);
  assert.equal(S.isWarmAt(state, world, state.player.x, state.player.y), true);

  state.fires = [];
  state.leanTos.push({ x: FAR_LAND.x, y: FAR_LAND.y });
  const byLeanTo = S.getEnvironment(state, world);
  assert.equal(byLeanTo.warm, false);
  assert.equal(byLeanTo.safe, false);
  assert.equal(byLeanTo.canSleep, true);
  assert.equal(byLeanTo.nearLeanTo, true);
  assert.equal(byLeanTo.nearCook, false);

  state.player.x = 1200;
  state.player.y = 600;
  const open = S.getEnvironment(state, world);
  assert.equal(open.warm, false);
  assert.equal(open.safe, false);
  assert.equal(open.canSleep, false);
});

test("needs drain at the camp, and zero food, water, energy or warmth hurts health", () => {
  const state = newState();
  const before = { ...state.player };
  const cause = S.applyNeeds(state, world, 10, { sleeping: false });
  assert.equal(cause, null);
  assert.ok(state.player.hunger < before.hunger);
  assert.ok(state.player.thirst < before.thirst);
  assert.ok(state.player.energy < before.energy);
  assert.equal(state.player.health, 100, "full health is kept warm and fed");
  assert.equal(state.player.bodyTemp, 36.5);
  assert.ok(Math.abs((before.hunger - state.player.hunger) - 1) < 1e-9);
  assert.ok(Math.abs((before.thirst - state.player.thirst) - 1.35) < 1e-9);
  assert.ok(Math.abs((before.energy - state.player.energy) - 0.72) < 1e-9);

  const hungry = newState();
  hungry.player.hunger = 0;
  hungry.player.health = 0.4;
  S.applyNeeds(hungry, world, 2);
  assert.equal(hungry.player.health, 0);
  assert.equal(S.applyNeeds(hungry, world, 0.001), "굶주림");

  const thirsty = newState();
  thirsty.player.thirst = 0;
  thirsty.player.health = 0.4;
  assert.equal(S.applyNeeds(thirsty, world, 2), "탈수");

  const tired = newState();
  tired.player.energy = 0;
  tired.player.health = 0.2;
  assert.equal(S.applyNeeds(tired, world, 2), "기력 소진");

  const poisoned = newState();
  poisoned.poisonUntil = poisoned.clock + 100;
  poisoned.player.health = 1;
  poisoned.player.energy = 80;
  const energyBefore = poisoned.player.energy;
  assert.equal(S.applyNeeds(poisoned, world, 5), "생고기 배탈");
  assert.ok(poisoned.player.energy < energyBefore, "poison drains energy too");
  assert.ok(S.RAW_MEAT_POISON_CHANCE === 0.55);
});

test("night cold lowers body temperature and health, while camp warmth restores it", () => {
  const state = newState();
  state.clock = 1440; // 자정
  state.player.x = FAR_LAND.x;
  state.player.y = FAR_LAND.y;
  S.applyNeeds(state, world, 30);
  assert.ok(state.player.bodyTemp < 36.5);
  assert.ok(state.player.bodyTemp > 35.5);
  S.applyNeeds(state, world, 80);
  assert.ok(state.player.bodyTemp < 35, "long exposure at night causes hypothermia");
  const healthBefore = state.player.health;
  S.simulateElapsed(state, world, 60, { sleeping: false });
  assert.ok(state.player.health < healthBefore);
  const low = newState();
  low.player.bodyTemp = 34.2;
  low.player.health = 0.5;
  assert.equal(S.applyNeeds(low, world, 2), "체온 저하");

  const warm = newState();
  warm.player.bodyTemp = 34.8;
  warm.player.health = 70;
  S.applyNeeds(warm, world, 10);
  assert.ok(warm.player.bodyTemp > 35.2);
  assert.equal(warm.player.health, 70, "above 35C no cold damage and health already 70");

  const noon = newState();
  noon.clock = 12 * 60;
  noon.player.x = FAR_LAND.x;
  noon.player.y = FAR_LAND.y;
  noon.player.bodyTemp = 35.2;
  S.applyNeeds(noon, world, 10);
  assert.ok(noon.player.bodyTemp > 35.2, "daytime naturally rewarming toward normal");
});

test("speed factor drops with weakness and stays in a safe range", () => {
  const healthy = newState().player;
  assert.equal(S.speedFactor(healthy), 1);
  const hungry = { ...healthy, hunger: 0 };
  assert.ok(S.speedFactor(hungry) < 0.9);
  const weak = { ...healthy, health: 5, hunger: 0, thirst: 0, energy: 0, bodyTemp: 34 };
  const factor = S.speedFactor(weak);
  assert.ok(factor >= 0.42 && factor < 0.6);
});

test("sleeping simulation restores energy conditions, drains hunger, and makes cold lean-tos risky", () => {
  const warm = newState();
  warm.clock = 20 * 60;
  warm.player.health = 70;
  warm.player.hunger = 80;
  warm.player.thirst = 80;
  warm.player.energy = 100;
  const cause = S.simulateElapsed(warm, world, 600, { sleeping: true, unsheltered: false });
  assert.equal(cause, null);
  assert.equal(S.dayOfClock(warm.clock), 2);
  assert.equal(S.minuteOfClock(warm.clock), 6 * 60);
  assert.ok(warm.player.hunger < 80);
  assert.ok(warm.player.thirst < 80);
  assert.equal(warm.player.bodyTemp, 36.5);
  assert.ok(warm.player.health > 70, "well-fed sleep allows natural recovery");

  const cold = newState();
  cold.clock = 20 * 60;
  cold.player.x = FAR_LAND.x;
  cold.player.y = FAR_LAND.y;
  cold.player.energy = 100;
  const coldCause = S.simulateElapsed(cold, world, 600, { sleeping: true, unsheltered: true });
  assert.equal(coldCause, null);
  assert.ok(cold.player.bodyTemp <= 35, `unsheltered sleep should chill: ${cold.player.bodyTemp}`);
  assert.ok(cold.player.health < 80, "hypothermia during sleep costs health");

  const fragile = newState();
  fragile.clock = 20 * 60;
  fragile.player.x = FAR_LAND.x;
  fragile.player.y = FAR_LAND.y;
  fragile.player.health = 18;
  fragile.player.hunger = 80;
  fragile.player.thirst = 80;
  const fragileCause = S.simulateElapsed(fragile, world, 600, { sleeping: true, unsheltered: true });
  assert.equal(fragileCause, "체온 저하");

  const nap = newState();
  nap.clock = 13 * 60;
  nap.player.energy = 40;
  nap.player.hunger = 80;
  nap.player.thirst = 80;
  assert.equal(S.simulateElapsed(nap, world, 90, { sleeping: true, unsheltered: false }), null);
  assert.ok(Math.abs(S.minuteOfClock(nap.clock) - (13 * 60 + 90)) < 1e-6);
  assert.ok(nap.player.hunger < 80 && nap.player.hunger > 77);
  assert.equal(nap.player.bodyTemp, 36.5);

  const poisonedSleep = newState();
  poisonedSleep.clock = 20 * 60;
  poisonedSleep.poisonUntil = 20 * 60 + 60;
  poisonedSleep.player.health = 90;
  poisonedSleep.player.hunger = 50;
  poisonedSleep.player.thirst = 50;
  S.simulateElapsed(poisonedSleep, world, 600, { sleeping: true, unsheltered: false });
  assert.equal(poisonedSleep.poisonUntil, 0, "poison expires while sleeping");
  assert.ok(poisonedSleep.player.health < 85, "poison still drains health during sleep");
});

test("death penalty halves every item stack and keeps tools untouched", () => {
  const state = newState();
  state.inventory = { berry: 5, rawMeat: 3, cookedMeat: 1, grass: 4, branch: 2, stone: 0, flint: 1 };
  state.tools.knife = { dur: 10, max: 24 };
  const lost = S.halveInventoryOnDeath(state);
  assert.deepEqual(JSON.parse(JSON.stringify(state.inventory)), { berry: 2, rawMeat: 1, cookedMeat: 0, grass: 2, branch: 1, stone: 0, flint: 0 });
  assert.equal(lost.berry, 3);
  assert.equal(lost.flint, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(state.tools.knife)), { dur: 10, max: 24 });
});

test("crafting checks follow materials, flint, tools and placement", () => {
  const state = newState();
  const knife = S.RECIPES.find((recipe) => recipe.id === "knife");
  const fire = S.RECIPES.find((recipe) => recipe.id === "fire");
  const leanTo = S.RECIPES.find((recipe) => recipe.id === "leanTo");
  const spear = S.RECIPES.find((recipe) => recipe.id === "spear");

  assert.equal(S.recipeCheck(state, world, knife).reason, "재료가 부족합니다.");
  let points = S.placementPoints(state, "fire");
  assert.equal(points.length, 2);
  assert.equal(S.canPlaceFireAt(state, S.SPAWN.x, S.SPAWN.y), true);
  assert.equal(S.canPlaceFireAt(state, S.POND.x, S.POND.y), false);
  assert.equal(S.canPlaceLeanToAt(state, world, S.SPAWN.x, S.SPAWN.y), true);
  assert.equal(S.canPlaceLeanToAt(state, world, S.POND.x, S.POND.y), false);

  state.inventory.stone = 1;
  state.inventory.branch = 1;
  state.inventory.grass = 1;
  assert.equal(S.recipeCheck(state, world, knife).ok, true);
  state.tools.knife = { dur: 24, max: 24 };
  assert.equal(S.recipeCheck(state, world, knife).ok, false);
  assert.ok(S.recipeCheck(state, world, knife).reason.includes("이미"));

  assert.equal(S.recipeCheck(state, world, fire).reason, "부싯돌이 필요합니다.");
  state.inventory.flint = 1;
  state.inventory.grass = 2;
  state.inventory.branch = 2;
  assert.equal(S.recipeCheck(state, world, fire).ok, true);
  assert.equal(state.inventory.flint, 1, "checking does not consume flint");

  state.inventory.branch = 3;
  state.inventory.grass = 3;
  assert.equal(S.recipeCheck(state, world, leanTo).ok, true);
  state.inventory.branch = 1;
  assert.equal(S.recipeCheck(state, world, spear).reason, "재료가 부족합니다.");
  state.inventory.branch = 2;
  state.inventory.grass = 1;
  state.inventory.stone = 1;
  assert.equal(S.recipeCheck(state, world, spear).ok, true);

  const blocked = newState();
  blocked.player.x = S.POND.x;
  blocked.player.y = S.POND.y;
  blocked.inventory.flint = 1;
  blocked.inventory.grass = 4;
  blocked.inventory.branch = 4;
  assert.equal(S.recipeCheck(blocked, world, fire).ok, false, "cannot build a fire while standing in water");
});

test("hunt tools, reach and predator activity helpers behave sensibly", () => {
  const state = newState();
  assert.equal(S.activeHuntTool(state), null);
  state.tools.knife = { dur: 5, max: 24 };
  assert.equal(S.activeHuntTool(state), "knife");
  state.tools.spear = { dur: 8, max: 20 };
  assert.equal(S.activeHuntTool(state), "spear");
  assert.ok(S.targetReach("spear", "hare") > S.targetReach("knife", "hare"));
  assert.ok(S.targetReach("knife", "hare") > S.targetReach(null, "hare"));
  assert.ok(S.targetReach("spear", "predator") > S.targetReach("knife", "predator"));
  assert.equal(S.isPredatorActive(state), true);
  state.predator.returnAt = state.clock + 100;
  assert.equal(S.isPredatorActive(state), false);
  state.clock += 101;
  assert.equal(S.isPredatorActive(state), true);
});
