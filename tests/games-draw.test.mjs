import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// games-draw.js는 브라우저 전용 코드라, 참가자 명단 기억 기능만 가짜 저장소로 검사합니다.
const source = readFileSync(new URL("../assets/games-draw.js", import.meta.url), "utf8");

function createStore(initial = {}, { failRead = false, failWrite = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) {
      if (failRead) throw new Error("denied");
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (failWrite) throw new Error("quota");
      data.set(key, value);
    },
  };
}

function load(store) {
  const sandbox = { localStorage: store };
  createContext(sandbox);
  runInContext(source, sandbox);
  return sandbox.SapDraw;
}

function makeInput(value = "") {
  const listeners = [];
  return {
    value,
    dataset: {},
    addEventListener(type, fn) {
      if (type === "input") listeners.push(fn);
    },
    type(text) {
      this.value = text;
      listeners.forEach((fn) => fn());
    },
    listenerCount() {
      return listeners.length;
    },
  };
}

test("저장된 참가자 명단을 다음에 열 때 다시 채웁니다", () => {
  const store = createStore({ "sap.draw.names.roulette": "김사피\n이엔스" });
  const draw = load(store);
  const input = makeInput();
  draw.rememberNames(input, "roulette");
  assert.equal(input.value, "김사피\n이엔스");
});

test("입력한 명단을 게임별 키에 저장합니다", () => {
  const store = createStore();
  const draw = load(store);
  const input = makeInput();
  draw.rememberNames(input, "ladder");
  input.type("가, 나");
  assert.equal(store.data.get("sap.draw.names.ladder"), "가, 나");
  assert.equal(store.data.has("sap.draw.names.roulette"), false);
});

test("저장소를 쓸 수 없어도 입력한 명단은 그대로 둡니다", () => {
  const store = createStore({}, { failRead: true, failWrite: true });
  const draw = load(store);
  const input = makeInput("기본 명단");
  assert.doesNotThrow(() => draw.rememberNames(input, "pinball"));
  assert.equal(input.value, "기본 명단");
  assert.doesNotThrow(() => input.type("새 명단"));
});

test("같은 입력창에 두 번 연결해도 저장 리스너가 늘지 않습니다", () => {
  const draw = load(createStore());
  const input = makeInput();
  draw.rememberNames(input, "horse");
  draw.rememberNames(input, "horse");
  assert.equal(input.listenerCount(), 1);
});
