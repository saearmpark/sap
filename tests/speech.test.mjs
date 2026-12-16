import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

// speech.js는 브라우저 전용 코드라, 음성 선택·실패 처리만 가짜 음성 목록으로 검사합니다.
const source = readFileSync(new URL("../assets/speech.js", import.meta.url), "utf8");

function load(voices, { onSpeak = () => {}, behavior = "ok", missions = null } = {}) {
  const notice = { hidden: true, scrollIntoView() {} };
  const detail = { textContent: "" };
  const status = { textContent: "" };
  const elements = {
    "tts-notice": notice,
    "tts-notice-detail": detail,
    "tts-notice-status": status
  };
  const sandbox = {
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    clearTimeout: (id) => clearTimeout(id),
    document: {
      hidden: false,
      addEventListener() {},
      getElementById: (id) => elements[id] || null
    },
    SpeechSynthesisUtterance: function SpeechSynthesisUtterance() {}
  };
  sandbox.window = sandbox;
  if (missions) sandbox.SapMissions = missions;
  sandbox.speechSynthesis = {
    paused: false,
    getVoices: () => voices,
    addEventListener() {},
    cancel() {},
    resume() {},
    speak(utterance) {
      onSpeak();
      if (behavior === "silent") return;
      if (behavior === "blocked") {
        utterance.onerror({ error: "not-allowed" });
        return;
      }
      if (behavior === "interrupted") {
        utterance.onerror({ error: "interrupted" });
        return;
      }
      if (utterance.onstart) utterance.onstart();
      if (utterance.onend) utterance.onend();
    }
  };
  createContext(sandbox);
  runInContext(source, sandbox);
  return { speech: sandbox.SapSpeech, notice, detail, status };
}

const korean = { name: "Microsoft Heami - Korean (Korean)", lang: "ko-KR", localService: true };
const vietnamese = { name: "Microsoft An - Vietnamese (Vietnam)", lang: "vi-VN", localService: true };
const googleVietnamese = { name: "Google Tiếng Việt", lang: "vi-VN", localService: false };

test("베트남어 음성이 없으면 한국어 음성을 대신 고르지 않습니다", () => {
  const { speech } = load([korean]);
  assert.equal(speech.pickVoice([korean], "vi-VN"), null);
  assert.equal(speech.hasVoice("vi-VN"), false);
});

test("베트남어 음성이 있으면 지역이 맞는 음성을 고릅니다", () => {
  const { speech } = load([korean, vietnamese]);
  assert.equal(speech.pickVoice([korean, { name: "Tiếng Việt", lang: "vi" }], "vi-VN")?.lang, "vi");
  assert.equal(speech.pickVoice([korean, vietnamese], "vi-VN"), vietnamese);
  assert.equal(speech.hasVoice("vi-VN"), true);
});

test("같은 조건이면 이름에 언어가 있는 자연 음성을 우선합니다", () => {
  const { speech } = load([korean, vietnamese, googleVietnamese]);
  assert.equal(speech.pickVoice([vietnamese, googleVietnamese], "vi-VN"), googleVietnamese);
});

test("영어 음성이 없으면 영어도 읽지 않습니다", () => {
  const { speech } = load([korean]);
  assert.equal(speech.pickVoice([korean], "en-US"), null);
});

test("음성이 없을 때 speak는 no-voice를 돌려주고 설치 안내를 보여 줍니다", async () => {
  let spoken = 0;
  const { speech, notice, detail } = load([korean], { onSpeak: () => { spoken += 1; } });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "no-voice");
  assert.equal(spoken, 0);
  assert.equal(notice.hidden, false);
  assert.match(detail.textContent, /찾지 못했습니다/);
});

test("음성이 있을 때 speak는 그 음성으로 재생합니다", async () => {
  let spoken = 0;
  const { speech } = load([korean, vietnamese], { onSpeak: () => { spoken += 1; } });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "spoken");
  assert.equal(spoken, 1);
});

test("음성 목록이 늦게 채워져도 베트남어 음성을 찾아 읽습니다", async () => {
  const list = [korean];
  let spoken = 0;
  const { speech } = load(list, { onSpeak: () => { spoken += 1; } });
  const pending = speech.speak("Xin chào", { lang: "vi-VN" });
  // 타이머 지연(1ms 대 5ms)에 기대지 않고, speak의 내부 대기 타이머보다 먼저
  // 마이크로태스크에서 음성 목록을 채워 항상 같은 순서로 실행되게 합니다.
  queueMicrotask(() => {
    list.push(vietnamese);
    speech.refresh();
  });
  assert.equal(await pending, "spoken");
  assert.equal(spoken, 1);
});

test("다른 버튼을 누르면 이전 읽기는 취소됩니다", async () => {
  let spoken = 0;
  const { speech } = load([korean, vietnamese], { onSpeak: () => { spoken += 1; } });
  assert.equal(
    await speech.speak("Xin chào", { lang: "vi-VN", isCurrent: () => false }),
    "cancelled"
  );
  assert.equal(spoken, 0);
});

test("음성은 있는데 시작되지 않으면 조용히 넘어가지 않고 안내합니다", async () => {
  const { speech, notice, detail } = load([korean, vietnamese], { behavior: "silent" });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "silent");
  assert.equal(notice.hidden, false);
  assert.match(detail.textContent, /소리가 시작되지 않았습니다/);
});

test("브라우저가 재생을 막으면 새로고침을 안내합니다", async () => {
  const { speech, notice, detail } = load([korean, vietnamese], { behavior: "blocked" });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "blocked");
  assert.equal(notice.hidden, false);
  assert.match(detail.textContent, /새로고침/);
});

test("사용자가 직접 멈춘 경우에는 안내를 띄우지 않습니다", async () => {
  const { speech, notice } = load([korean, vietnamese], { behavior: "interrupted" });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "cancelled");
  assert.equal(notice.hidden, true);
});

test("소리가 실제로 시작된 읽기만 오늘의 미션에 기록합니다", async () => {
  const calls = [];
  const missions = { record: (...args) => calls.push(args) };
  const spoken = load([korean, vietnamese], { missions });
  assert.equal(await spoken.speech.speak("Xin chào", { lang: "vi-VN" }), "spoken");
  assert.deepEqual(calls, [["listen", "Xin chào"]]);

  calls.length = 0;
  const silent = load([korean, vietnamese], { missions, behavior: "silent" });
  assert.equal(await silent.speech.speak("Xin chào", { lang: "vi-VN" }), "silent");
  assert.deepEqual(calls, []);
});

test("음성이 없어 읽지 못한 경우에도 미션에 기록하지 않습니다", async () => {
  const calls = [];
  const { speech } = load([korean], { missions: { record: (...args) => calls.push(args) } });
  assert.equal(await speech.speak("Xin chào", { lang: "vi-VN" }), "no-voice");
  assert.deepEqual(calls, []);
});
