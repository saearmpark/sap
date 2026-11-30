/* 음성 읽기 공용 도우미.
   브라우저 음성 목록은 첫 호출에 비어 있을 때가 많고, 원하는 언어 음성이 없으면
   시스템 기본 음성(보통 한국어)으로 외국어를 읽어 발음을 망칩니다.
   그래서 (1) 음성 목록이 준비될 때까지 기다리고 (2) 해당 언어 음성이 없으면
   재생하지 않고 설치 안내를 보여 줍니다. */
(() => {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
  const supported = Boolean(
    synth && typeof window.SpeechSynthesisUtterance !== "undefined"
  );
  const listeners = new Set();
  let voices = [];

  const LANGUAGE_NAMES = {
    vi: "베트남어",
    en: "영어",
    ko: "한국어",
    ja: "일본어",
    zh: "중국어",
    es: "스페인어",
    fr: "프랑스어",
    de: "독일어"
  };

  function normalize(lang) {
    return String(lang || "").toLowerCase().replace("_", "-");
  }

  function matches(voice, language) {
    const tag = normalize(voice && voice.lang);
    const wanted = normalize(language);
    if (!tag || !wanted) return false;
    const prefix = wanted.split("-")[0];
    return tag === wanted || tag.startsWith(`${prefix}-`) || tag === prefix;
  }

  // 같은 언어 음성이 여러 개면 지역(vi-VN), 음성 이름, 네트워크 여부로 더 나은 쪽을 고릅니다.
  function scoreVoice(voice, language) {
    if (!matches(voice, language)) return -1;
    const tag = normalize(voice.lang);
    const wanted = normalize(language);
    let score = 10;
    if (tag === wanted) score += 4;
    if (/google|tiếng việt|tieng viet|vietnamese|linh|mai|thảo|thao|natural|neural/i.test(voice.name || "")) {
      score += 2;
    }
    // 네트워크 음성(Google 등)은 억양이 자연스러운 편이라 같은 조건이면 우선합니다.
    if (!voice.localService) score += 1;
    return score;
  }

  function pickVoice(list, language) {
    let best = null;
    let bestScore = 0;
    (list || []).forEach((voice) => {
      const score = scoreVoice(voice, language);
      if (score > bestScore) {
        best = voice;
        bestScore = score;
      }
    });
    return best;
  }

  function readVoices() {
    if (!supported) return [];
    try {
      return Array.from(synth.getVoices() || []);
    } catch {
      return [];
    }
  }

  function publish(list) {
    voices = list;
    listeners.forEach((listener) => {
      try {
        listener(voices);
      } catch {}
    });
  }

  function refresh() {
    const list = readVoices();
    // 일부 브라우저는 첫 호출에 빈 배열을 주므로, 이미 받은 목록을 빈 결과로 지우지 않습니다.
    if (!list.length && voices.length) return;
    publish(list);
  }

  if (supported) {
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", refresh);
    } else if ("onvoiceschanged" in synth) {
      synth.onvoiceschanged = refresh;
    }
    refresh();
    // voiceschanged를 늦게 보내는 브라우저를 위해 한 번 더 확인합니다.
    setTimeout(refresh, 300);
  }

  function waitForVoices(timeout) {
    if (!supported || voices.length) return Promise.resolve();
    return new Promise((resolve) => {
      let timer = 0;
      const finish = () => {
        clearTimeout(timer);
        listeners.delete(finish);
        resolve();
      };
      timer = setTimeout(finish, timeout);
      listeners.add(finish);
    });
  }

  function showNotice(id) {
    if (typeof document === "undefined") return;
    const notice = document.getElementById(id || "tts-notice");
    if (notice) notice.hidden = false;
  }

  function waitForLanguage(language, timeout) {
    if (!supported) return Promise.resolve(null);
    const current = () => pickVoice(voices, language);
    const found = current();
    if (found || !voices.length) return Promise.resolve(found);
    // 원격 음성(Google 등)은 페이지 로드 뒤 늦게 도착합니다. 잠깐만 더 기다렸다가 판단합니다.
    return new Promise((resolve) => {
      let timer = 0;
      const finish = () => {
        clearTimeout(timer);
        listeners.delete(finish);
        resolve(current());
      };
      timer = setTimeout(finish, timeout);
      listeners.add(finish);
    });
  }

  /**
   * text를 읽어 줍니다. 결과는 "spoken", "no-voice", "unsupported", "empty", "cancelled" 중 하나입니다.
   * options: { lang, rate, pitch, notice, isCurrent, onStart, onEnd, onError }
   */
  function speak(text, options = {}) {
    if (!supported) return Promise.resolve("unsupported");
    if (!text) return Promise.resolve("empty");
    const lang = options.lang || "en-US";
    const noticeId = options.notice || "tts-notice";
    return waitForVoices(options.timeout || 1200)
      .then(() => waitForLanguage(lang, 600))
      .then((voice) => {
        if (!voice && voices.length) {
          // 음성 목록은 있는데 이 언어만 없을 때, 엉뚱한 음성으로 읽지 않고 안내만 합니다.
          showNotice(noticeId);
          return "no-voice";
        }
        if (typeof options.isCurrent === "function" && !options.isCurrent()) {
          return "cancelled";
        }
        synth.cancel();
        const utterance = new window.SpeechSynthesisUtterance(text);
        // 음성 목록이 비어 있는 브라우저(iOS 등)는 lang만 지정해 플랫폼이 고르게 합니다.
        if (voice) {
          try {
            utterance.voice = voice;
          } catch {
            // 브라우저가 음성 객체를 거부하면 lang만으로 재생을 시도합니다.
          }
        }
        utterance.lang = voice ? voice.lang : lang;
        utterance.rate = Number.isFinite(options.rate) ? options.rate : 0.9;
        utterance.pitch = Number.isFinite(options.pitch) ? options.pitch : 1;
        utterance.onend = () => {
          if (typeof options.onEnd === "function") options.onEnd();
        };
        utterance.onerror = () => {
          if (typeof options.onError === "function") options.onError();
        };
        if (typeof options.onStart === "function") options.onStart();
        synth.speak(utterance);
        if (synth.paused) synth.resume();
        return "spoken";
      })
      .catch(() => "error");
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", (event) => {
      const dismiss = event.target.closest("[data-tts-dismiss]");
      if (!dismiss) return;
      const notice = dismiss.closest("[data-tts-notice]");
      if (notice) notice.hidden = true;
    });
  }

  window.SapSpeech = {
    supported,
    speak,
    pickVoice,
    languageName: (lang) => LANGUAGE_NAMES[normalize(lang).split("-")[0]] || "해당 언어",
    voices: () => voices.slice(),
    hasVoice: (lang) => Boolean(pickVoice(voices, lang)),
    refresh
  };
})();
