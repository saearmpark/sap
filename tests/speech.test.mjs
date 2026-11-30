import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// speech.js는 브라우저 전용 코드라, 음성 선택 로직만 가짜 음성 목록으로 검사합니다.
const source = readFileSync(new URL("../assets/speech.js", import.meta.url), "utf8");

function load(voices, onSpeak = () => {}) {
  const sandbox = {
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    clearTimeout: (id) => clearTimeout(id),
    document: {
      addEventListener() {},
      getElementById: () => null
    },
    SpeechSynthesisUtterance: function SpeechSynthesisUtterance() {}
  };
  sandbox.window = sandbox;
  sandbox.speechSynthesis = {
    paused: false,
    getVoices: () => voices,
    addEventListener() {},
    cancel() {},
    resume() {},
    speak() {
      onSpeak();
    }
  };
  createContext(sandbox);
  runInContext(source, sandbox);
  return sandbox.SapSpeech;
}

const korean = { name: "Microsoft Heami - Korean (Korean)", lang: "ko-KR", localService: true };
const vietnamese = { name: "Microsoft Linh - Vietnamese (Vietnam)", lang: "vi-VN", localService: true };
const googleVietnamese = { name: "Google Tiếng Việt", lang: "vi-VN", localService: false };

test("베트남어 음성이 없으면 한국어 음성을 대신 고르지 않습니다", () => {
  const speech = load([korean]);
  assert.equal(speech.pickVoice([korean], "vi-VN"), null);
  assert.equal(speech.hasVoice("vi-VN"), false);
});

test("베트남어 음성이 있으면 지역이 맞는 음성을 고릅니다", () => {
  const speech = load([korean, vietnamese]);
  assert.equal(speech.pickVoice([korean, { name: "Tiếng Việt", lang: "vi" }], "vi-VN")?.lang, "vi");
  assert.equal(speech.pickVoice([korean, vietnamese], "vi-VN"), vietnamese);
  assert.equal(speech.hasVoice("vi-VN"), true);
});

test("같은 조건이면 이름에 언어가 있는 자연 음성을 우선합니다", () => {
  const speech = load([korean, vietnamese, googleVietnamese]);
  assert.equal(speech.pickVoice([vietnamese, googleVietnamese], "vi-VN"), googleVietnamese);
});

test("영어 음성이 없으면 영어도 읽지 않습니다", () => {
  const speech = load([korean]);
  assert.equal(speech.pickVoice([korean], "en-US"), null);
});

test("음성이 없을 때 speak는 no-voice를 돌려주고 재생하지 않습니다", async () => {
  let spoken = 0;
  const speech = load([korean], () => {
    spoken += 1;
  });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "no-voice");
  assert.equal(spoken, 0);
});

test("음성이 있을 때 speak는 그 음성으로 재생합니다", async () => {
  let spoken = 0;
  const speech = load([korean, vietnamese], () => {
    spoken += 1;
  });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "spoken");
  assert.equal(spoken, 1);
});

test("음성 목록이 늦게 채워져도 베트남어 음성을 찾아 읽습니다", async () => {
  const list = [korean];
  let spoken = 0;
  const speech = load(list, () => {
    spoken += 1;
  });
  const pending = speech.speak("Xin chào", { lang: "vi-VN" });
  setTimeout(() => {
    list.push(vietnamese);
    speech.refresh();
  }, 1);
  assert.equal(await pending, "spoken");
  assert.equal(spoken, 1);
});

test("다른 버튼을 누르면 이전 읽기는 취소됩니다", async () => {
  let spoken = 0;
  const speech = load([korean, vietnamese], () => {
    spoken += 1;
  });
  let current = false;
  assert.equal(
    await speech.speak("Xin chào", { lang: "vi-VN", isCurrent: () => current }),
    "cancelled"
  );
  assert.equal(spoken, 0);
});
