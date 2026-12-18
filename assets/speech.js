/* 음성 읽기 공용 도우미.
   브라우저 음성 목록은 첫 호출에 비어 있을 때가 많고, 원하는 언어 음성이 없으면
   시스템 기본 음성(보통 한국어)으로 외국어를 읽어 발음을 망칩니다.
   그래서 (1) 음성 목록이 준비될 때까지 기다리고 (2) 해당 언어 음성이 없으면
   재생하지 않고 설치·재시작 안내를 보여 줍니다.
   (3) 음성은 있는데 소리가 시작되지 않으면 원인을 안내하고 다시 시도할 수 있게 합니다. */
(() => {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
  const supported = Boolean(
    synth && typeof window.SpeechSynthesisUtterance !== "undefined"
  );
  const listeners = new Set();
  let voices = [];
  let lastRequest = null;
  let noticeLang = "vi-VN";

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

  function languageName(lang) {
    return LANGUAGE_NAMES[normalize(lang).split("-")[0]] || "해당 언어";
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

    // 음성을 새로 설치한 뒤 브라우저로 돌아오면 목록을 다시 읽습니다.
    if (typeof window.addEventListener === "function") {
      window.addEventListener("focus", refresh);
    }
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) refresh();
      });
    }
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

  const NOTICE_TEXT = {
    missing: (name) =>
      `${name} 음성을 이 브라우저에서 찾지 못했습니다. 한국어 음성으로 읽으면 발음이 크게 왜곡되어 재생하지 않았습니다.`,
    silent: (name) =>
      `${name} 음성은 찾았지만 소리가 시작되지 않았습니다. Chrome을 완전히 종료했다가 다시 열어 보세요.`,
    blocked: () =>
      "브라우저가 음성 재생을 막았습니다. 페이지를 새로고침한 뒤 다시 눌러 주세요.",
    error: (name) => `${name} 음성을 재생하지 못했습니다. 잠시 뒤 다시 시도해 주세요.`
  };

  function partOf(notice, selector, fallbackId) {
    if (notice && typeof notice.querySelector === "function") {
      const found = notice.querySelector(selector);
      if (found) return found;
    }
    return typeof document !== "undefined" ? document.getElementById(fallbackId) : null;
  }

  function showNotice(id, language, reason) {
    if (typeof document === "undefined") return;
    const notice = document.getElementById(id || "tts-notice");
    if (!notice) return;
    noticeLang = language;
    try {
      if (notice.dataset) notice.dataset.ttsLang = language;
      else notice.ttsLanguage = language;
    } catch {}
    const detail = partOf(notice, "[data-tts-detail]", "tts-notice-detail");
    const build = NOTICE_TEXT[reason] || NOTICE_TEXT.error;
    if (detail) detail.textContent = build(languageName(language));
    const status = partOf(notice, "[data-tts-status]", "tts-notice-status");
    if (status) status.textContent = "";
    notice.hidden = false;
    try {
      notice.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch {}
  }

  /**
   * text를 읽어 줍니다. 결과는 "spoken", "no-voice", "silent", "blocked",
   * "unsupported", "empty", "cancelled", "error" 중 하나입니다.
   * options: { lang, rate, pitch, notice, isCurrent, onStart, onEnd, onError }
   */
  function speak(text, options = {}) {
    if (!supported) return Promise.resolve("unsupported");
    if (!text) return Promise.resolve("empty");
    const lang = options.lang || "en-US";
    const noticeId = options.notice || "tts-notice";
    const current = () => typeof options.isCurrent !== "function" || options.isCurrent();
    lastRequest = { text, options };

    return waitForVoices(options.timeout || 1200)
      .then(() => waitForLanguage(lang, 600))
      .then((voice) => new Promise((resolve) => {
        if (!voice && voices.length) {
          // 음성 목록은 있는데 이 언어만 없을 때, 엉뚱한 음성으로 읽지 않고 안내만 합니다.
          showNotice(noticeId, lang, "missing");
          resolve("no-voice");
          return;
        }
        if (!current()) {
          resolve("cancelled");
          return;
        }

        let settled = false;
        let started = false;
        let watchdog = 0;
        const settle = (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(watchdog);
          resolve(value);
        };

        synth.cancel();
        let utterance;
        try {
          utterance = new window.SpeechSynthesisUtterance(text);
        } catch {
          showNotice(noticeId, lang, "error");
          settle("error");
          return;
        }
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
        utterance.onstart = () => {
          started = true;
          if (typeof options.onStart === "function") options.onStart();
          // 실제로 소리가 시작된 것만 학습 기록으로 남깁니다(같은 문장은 하루 1회).
          const missions = window.SapMissions;
          if (missions) missions.record("listen", text);
        };
        utterance.onend = () => {
          if (typeof options.onEnd === "function") options.onEnd();
          settle("spoken");
        };
        utterance.onerror = (event) => {
          const error = event && event.error;
          if (typeof options.onError === "function") options.onError();
          if (error === "interrupted" || error === "canceled") {
            settle("cancelled");
            return;
          }
          const reason = error === "not-allowed" ? "blocked" : "error";
          if (current()) showNotice(noticeId, lang, reason);
          settle(reason === "blocked" ? "blocked" : "error");
        };
        try {
          synth.speak(utterance);
        } catch {
          showNotice(noticeId, lang, "error");
          settle("error");
          return;
        }
        if (synth.paused) synth.resume();
        // 음성은 골랐는데 시작 신호가 없으면 조용히 실패한 것입니다.
        watchdog = setTimeout(() => {
          if (started || settled) return;
          if (!current()) {
            settle("cancelled");
            return;
          }
          showNotice(noticeId, lang, "silent");
          settle("silent");
        }, 3500);
      }))
      .catch(() => "error");
  }

  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== "function") return;
      const retry = target.closest("[data-tts-retry]");
      if (retry) {
        refresh();
        const notice = retry.closest("[data-tts-notice]");
        const status = partOf(notice, "[data-tts-status]", "tts-notice-status");
        let language = noticeLang;
        if (notice) {
          try {
            language = (notice.dataset && notice.dataset.ttsLang) || notice.ttsLanguage || noticeLang;
          } catch {
            language = noticeLang;
          }
        }
        if (pickVoice(voices, language)) {
          if (notice) notice.hidden = true;
          if (lastRequest) speak(lastRequest.text, lastRequest.options);
          else if (status) status.textContent = "음성을 찾았습니다. 듣기 버튼을 다시 눌러 주세요.";
        } else if (status) {
          status.textContent = "아직 음성 목록에 없습니다. 브라우저를 완전히 종료한 뒤 다시 열어 주세요.";
        }
        return;
      }
      const dismiss = target.closest("[data-tts-dismiss]");
      if (!dismiss) return;
      const notice = dismiss.closest("[data-tts-notice]");
      if (notice) notice.hidden = true;
    });
  }

  window.SapSpeech = {
    supported,
    speak,
    pickVoice,
    languageName,
    voices: () => voices.slice(),
    hasVoice: (language) => Boolean(pickVoice(voices, language)),
    refresh
  };
})();
