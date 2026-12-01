import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// missions.js는 브라우저 전용 코드라, 가짜 시계·저장소로 날짜 넘김과 중복 인정만 검사합니다.
const source = readFileSync(new URL("../assets/missions.js", import.meta.url), "utf8");
const KEY = "sap-missions-v1";
const DAY = 86400000;

function load(nowRef, storage = new Map()) {
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(nowRef.value);
    }
    static now() {
      return nowRef.value;
    }
  }
  const sandbox = {
    Date: FakeDate,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value))
    },
    document: {
      readyState: "complete",
      addEventListener() {},
      getElementById: () => null
    },
    console
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  createContext(sandbox);
  runInContext(source, sandbox);
  return { missions: sandbox.SapMissions, storage };
}

function clock(dateString) {
  return { value: new Date(`${dateString}T09:00:00`).getTime() };
}

function signatures(state) {
  return state.missions.map((mission) => `${mission.kind}:${mission.target}`);
}

function completeAll(missions) {
  missions.state().missions.forEach((mission) => {
    for (let index = 0; index < mission.target; index += 1) {
      missions.record(mission.kind, `${mission.kind}-${index}`);
    }
  });
  return missions.state();
}

test("하루 미션은 세 개이고 같은 날에는 새로고침해도 같습니다", () => {
  const now = clock("2026-03-02");
  const first = load(now).missions.state();
  const second = load(now).missions.state();
  assert.equal(first.missions.length, 3);
  assert.equal(signatures(first).join("|"), signatures(second).join("|"));
  assert.equal(new Set(first.missions.map((mission) => mission.kind)).size, 3);
});

test("날짜가 바뀌면 미션 구성이나 목표가 달라집니다", () => {
  const sets = new Set();
  for (let day = 0; day < 10; day += 1) {
    const now = clock("2026-03-02");
    now.value += day * DAY;
    sets.add(signatures(load(now).missions.state()).join("|"));
  }
  assert.ok(sets.size > 1);
});

test("같은 문장을 다시 들어도 하루 한 번만 인정합니다", () => {
  const { missions } = load(clock("2026-03-02"));
  const kind = missions.state().missions[0].kind;
  missions.record(kind, "같은 문장");
  const once = missions.state().xp;
  const second = missions.record(kind, "같은 문장");
  assert.equal(second, null);
  assert.equal(missions.state().xp, once);
});

test("미션을 모두 채우면 보너스 XP와 연속일이 붙습니다", () => {
  const now = clock("2026-03-02");
  const { missions, storage } = load(now);
  const done = completeAll(missions);
  assert.ok(done.xp >= missions.goal);
  assert.equal(done.streak, 1);
  assert.ok(done.missions.every((mission) => mission.progress >= mission.target));

  // 같은 날 다시 열어도 진행도가 유지됩니다.
  const again = load(now, storage).missions.state();
  assert.equal(signatures(again).join("|"), signatures(done).join("|"));
  assert.equal(again.xp, done.xp);
});

test("다음 날에도 목표를 채우면 연속일이 이어집니다", () => {
  const now = clock("2026-03-02");
  const storage = new Map();
  completeAll(load(now, storage).missions);

  now.value += DAY;
  const next = load(now, storage).missions;
  const fresh = next.state();
  assert.equal(fresh.streak, 1);
  assert.equal(fresh.xp, 0);
  assert.ok(fresh.missions.every((mission) => mission.progress === 0));

  const done = completeAll(next);
  assert.equal(done.streak, 2);
});

test("하루를 건너뛰면 연속일이 0부터 다시 시작합니다", () => {
  const now = clock("2026-03-02");
  const storage = new Map();
  completeAll(load(now, storage).missions);

  now.value += DAY * 2;
  const skipped = load(now, storage).missions;
  assert.equal(skipped.state().streak, 0);
  assert.equal(skipped.state().xp, 0);
});

test("기초 과정 한 단계를 마치면 XP를 주고 같은 단계는 중복 지급하지 않습니다", () => {
  const { missions } = load(clock("2026-03-02"));
  const before = missions.state().xp;
  missions.record("step", "alphabet");
  assert.equal(missions.state().xp, before + 10);
  missions.record("step", "alphabet");
  assert.equal(missions.state().xp, before + 10);
});

test("저장된 값이 깨져 있어도 오늘 미션으로 되살아납니다", () => {
  const storage = new Map([[KEY, "{broken"]]);
  const state = load(clock("2026-03-02"), storage).missions.state();
  assert.equal(state.missions.length, 3);
  assert.equal(state.xp, 0);
  assert.equal(state.streak, 0);
});

test("홈 요약에는 오늘 진행도와 이어서 학습할 위치가 나옵니다", () => {
  const { missions } = load(clock("2026-03-02"));
  missions.visit("english.html#sentences");
  const element = {
    tagName: "A",
    hidden: true,
    innerHTML: "",
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    }
  };
  missions.mountSummary(element);
  assert.equal(element.hidden, false);
  assert.equal(element.attrs.href, "english.html#sentences");
  assert.match(element.innerHTML, /오늘의 미션 0 \/ 3/);
  assert.match(element.innerHTML, /연속/);
});
