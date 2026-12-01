(() => {
  const PROGRESS_KEY = "sap-vietnamese-course-progress-v1";
  const speech = window.SapSpeech;
  const TTS_SUPPORTED = Boolean(speech && speech.supported);

  const STEPS = [
    {
      id: "alphabet",
      title: "글자와 발음",
      goal: "베트남어 글자와 한국어에 없는 소리를 익힙니다.",
      blocks: [
        { type: "note", text: "베트남어는 소리 나는 대로 라틴 문자로 적습니다. 글자는 29개이고, f·j·w·z는 쓰지 않습니다." },
        {
          type: "table",
          head: ["글자", "발음", "예"],
          rows: [
            ["ă", "짧은 '아'", "ăn (안) 먹다"],
            ["â", "'으'에서 '아'로", "ân (언) 은혜"],
            ["đ", "'ㄷ'", "đi (디) 가다"],
            ["ê", "'에'", "em (엠) 동생"],
            ["ô", "'오'", "ô (오) 우산"],
            ["ơ", "'어'", "ơi (어이) ~야"],
            ["ư", "'으'", "ưa (으아) 좋아하다"]
          ]
        },
        {
          type: "table",
          head: ["자모", "발음", "예"],
          rows: [
            ["d", "'즈/ㅈ'에 가까움", "da (자) 피부"],
            ["gi", "'ㅈ'", "già (자) 늙은"],
            ["tr", "'ㅉ' (북부)", "trà (짜) 차"],
            ["ch", "'ㅊ'", "chào (짜오) 인사"],
            ["nh", "'냐/니'", "nhà (냐) 집"],
            ["ng", "'응'", "nga (응아) 러시아"],
            ["th", "'ㅌ'", "tháng (탕) 달"],
            ["ph", "'ㅍ'", "phở (퍼) 쌀국수"],
            ["kh", "목에서 긁는 'ㅋ'", "không (콩) 아니요"]
          ]
        },
        {
          type: "list",
          items: [
            "끝에 오는 자음은 거의 들리지 않게 짧게 끊습니다. không은 '콩'처럼 들립니다.",
            "성조 부호가 붙은 글자는 그 자리에서 소리가 올라가거나 내려갑니다.",
            "ă와 â는 짧은 '아'와 '으아'로 구분합니다. 처음에는 단어를 통째로 듣고 따라 하세요."
          ]
        }
      ],
      vocab: [
        { vi: "xin chào", pron: "씬 짜오", ko: "안녕하세요" },
        { vi: "cảm ơn", pron: "깜 언", ko: "감사합니다" },
        { vi: "Việt Nam", pron: "비엣 남", ko: "베트남" },
        { vi: "tiếng Việt", pron: "띠엥 비엣", ko: "베트남어" },
        { vi: "Hàn Quốc", pron: "한 꾸옥", ko: "한국" }
      ],
      quiz: [
        {
          question: "베트남어에서 쓰지 않는 글자는?",
          options: ["đ", "ư", "f", "ă"],
          answer: 2,
          explain: "베트남어는 f·j·w·z를 쓰지 않습니다."
        },
        {
          question: "'đ'는 어떤 소리에 가까울까요?",
          options: ["ㄷ", "ㅈ", "ㅌ", "ㅇ"],
          answer: 0,
          explain: "đ는 'ㄷ', d는 'ㅈ'에 가깝습니다."
        },
        {
          question: "'kh' 발음 설명으로 알맞은 것은?",
          options: ["목에서 긁는 ㅋ", "혀를 굴리는 ㄹ", "입술을 닫는 ㅁ", "코로 내는 ㅇ"],
          answer: 0,
          explain: "kh는 목 뒤에서 공기를 마찰시키는 소리입니다."
        }
      ]
    },
    {
      id: "tones",
      title: "성조 6개",
      goal: "같은 글자도 뜻을 바꾸는 성조를 구분합니다.",
      blocks: [
        { type: "note", text: "베트남어는 성조가 6개입니다. 같은 'ma'라도 성조에 따라 뜻이 완전히 달라집니다." },
        {
          type: "table",
          head: ["성조", "부호", "예", "뜻"],
          rows: [
            ["ngang (평성)", "없음", "ma", "유령"],
            ["huyền (저성)", "`", "mà", "그러나"],
            ["sắc (고성)", "´", "má", "볼·어머니"],
            ["hỏi (질문성)", "̉", "mả", "무덤"],
            ["ngã (꺾임성)", "~", "mã", "말·암호"],
            ["nặng (무거운성)", ".", "mạ", "모내기"]
          ]
        },
        {
          type: "list",
          items: [
            "부호는 모음 위에 붙고, 모음이 여러 개면 발음의 중심이 되는 모음에 붙습니다.",
            "성조를 틀리면 뜻이 달라지므로 단어를 통째로 소리 내어 외우세요.",
            "처음에는 ngang·sắc·huyền 세 가지만 정확히 내도 짧은 대화가 됩니다."
          ]
        }
      ],
      vocab: [
        { vi: "ma", pron: "마", ko: "유령" },
        { vi: "mà", pron: "마 (내려서)", ko: "그러나" },
        { vi: "má", pron: "마 (올려서)", ko: "볼·어머니" },
        { vi: "mả", pron: "마 (내렸다 올려서)", ko: "무덤" },
        { vi: "mã", pron: "마 (꺾어 올려서)", ko: "말·암호" },
        { vi: "mạ", pron: "마 (짧게 끊어서)", ko: "모내기" }
      ],
      quiz: [
        {
          question: "베트남어 성조는 모두 몇 개일까요?",
          options: ["4개", "5개", "6개", "7개"],
          answer: 2,
          explain: "ngang·huyền·sắc·hỏi·ngã·nặng, 모두 6개입니다."
        },
        {
          question: "'má'의 뜻은?",
          options: ["유령", "볼·어머니", "무덤", "모내기"],
          answer: 1,
          explain: "sắc 성조가 붙은 má는 볼이나 어머니를 뜻합니다."
        },
        {
          question: "성조 부호가 없는 성조의 이름은?",
          options: ["sắc", "huyền", "ngang", "nặng"],
          answer: 2,
          explain: "부호가 없는 평성은 ngang이라고 합니다."
        }
      ]
    },
    {
      id: "greetings",
      title: "인사와 예의",
      goal: "처음 만났을 때 바로 쓸 수 있는 인사말을 익힙니다.",
      blocks: [
        { type: "note", text: "베트남어는 상대에 따라 호칭이 달라집니다. 또래에게는 bạn, 윗사람에게는 anh(남)·chị(여), 아랫사람에게는 em을 씁니다." },
        {
          type: "list",
          items: [
            "감사할 때는 cảm ơn, 공손하게 말할 때는 cảm ơn anh/chị를 붙입니다.",
            "사과는 xin lỗi, 가볍게 지나갈 때는 xin lỗi cho tôi hỏi(실례합니다)를 씁니다.",
            "헤어질 때 tạm biệt를 쓰고, 상대가 떠날 때는 안녕히 가세요의 뜻으로도 씁니다."
          ]
        }
      ],
      vocab: [
        { vi: "Xin chào", pron: "씬 짜오", ko: "안녕하세요" },
        { vi: "Chào buổi sáng", pron: "짜오 부오이 상", ko: "좋은 아침이에요" },
        { vi: "Cảm ơn", pron: "깜 언", ko: "감사합니다" },
        { vi: "Xin lỗi", pron: "씬 로이", ko: "죄송합니다·실례합니다" },
        { vi: "Không có gì", pron: "콩 꼬 지", ko: "괜찮아요·별말씀을요" },
        { vi: "Tạm biệt", pron: "땀 비엣", ko: "안녕히 가세요" },
        { vi: "Vâng / Dạ", pron: "벙 / 자", ko: "네 (공손하게)" },
        { vi: "Không", pron: "콩", ko: "아니요" },
        { vi: "Bạn khỏe không?", pron: "반 쾨 콩", ko: "잘 지내요?" },
        { vi: "Tôi khỏe, cảm ơn.", pron: "또이 쾨, 깜 언", ko: "잘 지내요, 고마워요" },
        { vi: "Rất vui được gặp bạn.", pron: "럿 부이 드억 갑 반", ko: "만나서 반가워요" }
      ],
      quiz: [
        {
          question: "'Cảm ơn'의 뜻은?",
          options: ["안녕하세요", "감사합니다", "죄송합니다", "안녕히 가세요"],
          answer: 1,
          explain: "cảm ơn은 '감사합니다'입니다."
        },
        {
          question: "'안녕히 가세요'에 해당하는 말은?",
          options: ["Xin chào", "Tạm biệt", "Xin lỗi", "Vâng"],
          answer: 1,
          explain: "헤어질 때는 tạm biệt를 씁니다."
        },
        {
          question: "'Bạn khỏe không?'에 알맞은 대답은?",
          options: ["Tôi khỏe, cảm ơn.", "Tạm biệt.", "Xin lỗi.", "Không có gì."],
          answer: 0,
          explain: "'잘 지내요, 고마워요'라고 답합니다."
        }
      ]
    },
    {
      id: "numbers",
      title: "숫자와 돈",
      goal: "가격을 묻고 숫자를 말할 수 있게 됩니다.",
      blocks: [
        {
          type: "table",
          head: ["숫자", "베트남어", "발음"],
          rows: [
            ["11", "mười một", "므어이 못"],
            ["20", "hai mươi", "하이 므어이"],
            ["25", "hai mươi lăm", "하이 므어이 람"],
            ["100", "một trăm", "못 짬"],
            ["1,000", "một nghìn", "못 낀"],
            ["1,000,000", "một triệu", "못 찌에우"]
          ]
        },
        { type: "note", text: "10 단위로 끊어 읽습니다. 25처럼 5가 뒤에 오면 năm 대신 lăm으로 읽습니다." },
        {
          type: "list",
          items: [
            "가격을 물을 때는 Bao nhiêu tiền? (얼마예요?)을 씁니다.",
            "동(화폐)은 đồng, 베트남 화폐는 đồng Việt Nam입니다.",
            "너무 비쌀 때는 Đắt quá! (너무 비싸요!)라고 말합니다."
          ]
        }
      ],
      vocab: [
        { vi: "một", pron: "못", ko: "1" },
        { vi: "hai", pron: "하이", ko: "2" },
        { vi: "ba", pron: "바", ko: "3" },
        { vi: "bốn", pron: "본", ko: "4" },
        { vi: "năm", pron: "남", ko: "5" },
        { vi: "sáu", pron: "싸우", ko: "6" },
        { vi: "bảy", pron: "바이", ko: "7" },
        { vi: "tám", pron: "땀", ko: "8" },
        { vi: "chín", pron: "찐", ko: "9" },
        { vi: "mười", pron: "므어이", ko: "10" },
        { vi: "tiền", pron: "띠엔", ko: "돈" },
        { vi: "bao nhiêu", pron: "바오 니에우", ko: "얼마" },
        { vi: "đồng", pron: "동", ko: "동 (화폐 단위)" }
      ],
      quiz: [
        {
          question: "숫자 5는?",
          options: ["năm", "sáu", "bốn", "bảy"],
          answer: 0,
          explain: "5는 năm입니다."
        },
        {
          question: "20은?",
          options: ["hai mươi", "mười hai", "hai trăm", "hai nghìn"],
          answer: 0,
          explain: "20은 hai mươi입니다."
        },
        {
          question: "'Bao nhiêu tiền?'의 뜻은?",
          options: ["몇 시예요?", "얼마예요?", "어디예요?", "무엇이에요?"],
          answer: 1,
          explain: "가격을 물을 때 쓰는 표현입니다."
        }
      ]
    },
    {
      id: "intro",
      title: "자기소개",
      goal: "이름·출신·하는 일을 세 문장으로 말합니다.",
      blocks: [
        { type: "note", text: "tôi는 격식 있는 '나', mình은 친근한 '나'입니다. 처음 만난 자리에서는 tôi가 안전합니다." },
        {
          type: "list",
          items: [
            "이름: Tôi tên là + 이름",
            "출신: Tôi đến từ + 나라",
            "직업: Tôi là + 직업",
            "좋아하는 것: Tôi thích + 명사/동사",
            "~하는 중: đang + 동사"
          ]
        },
        {
          type: "table",
          head: ["나라", "베트남어"],
          rows: [
            ["한국", "Hàn Quốc"],
            ["베트남", "Việt Nam"],
            ["일본", "Nhật Bản"],
            ["중국", "Trung Quốc"]
          ]
        }
      ],
      vocab: [
        { vi: "Tôi tên là Minji.", pron: "또이 뗀 라 민지", ko: "제 이름은 민지예요." },
        { vi: "Tôi đến từ Hàn Quốc.", pron: "또이 덴 트 한 꾸옥", ko: "저는 한국에서 왔어요." },
        { vi: "Tôi là sinh viên.", pron: "또이 라 신 비엔", ko: "저는 대학생이에요." },
        { vi: "Tôi thích uống cà phê.", pron: "또이 틱 우옹 카 페", ko: "저는 커피 마시는 것을 좋아해요." },
        { vi: "Tôi đang học tiếng Việt.", pron: "또이 당 혹 띠엥 비엣", ko: "저는 베트남어를 배우고 있어요." },
        { vi: "Rất vui được gặp bạn.", pron: "럿 부이 드억 갑 반", ko: "만나서 반가워요." }
      ],
      quiz: [
        {
          question: "'Tôi đến từ Hàn Quốc.'의 뜻은?",
          options: ["저는 한국에 살아요.", "저는 한국에서 왔어요.", "저는 한국어를 배워요.", "저는 한국에 가요."],
          answer: 1,
          explain: "đến từ는 '~에서 오다'라는 뜻입니다."
        },
        {
          question: "'저는 대학생이에요.'는?",
          options: ["Tôi là sinh viên.", "Tôi thích sinh viên.", "Tôi đến từ sinh viên.", "Tôi không sinh viên."],
          answer: 0,
          explain: "Tôi là + 직업으로 말합니다."
        },
        {
          question: "현재 '~하고 있다'를 나타내는 말은?",
          options: ["đã", "sẽ", "đang", "không"],
          answer: 2,
          explain: "đang은 진행 중인 동작 앞에 붙습니다."
        }
      ]
    },
    {
      id: "daily",
      title: "일상 회화",
      goal: "카페·식당·길에서 바로 쓰는 문장을 익힙니다.",
      blocks: [
        { type: "note", text: "cho tôi는 '저에게 주세요'라는 뜻으로 가게에서 자주 씁니다. 주문할 때는 Cho tôi + 물건이라고 말하면 됩니다." },
        {
          type: "list",
          items: [
            "모르는 말이 나오면 Tôi không hiểu(이해하지 못했어요)라고 말하세요.",
            "천천히 말해 달라고 할 때는 Bạn có thể nói chậm hơn không?을 씁니다.",
            "계산은 Tính tiền cho tôi, 길을 물을 때는 ... ở đâu? (…이 어디예요?)를 붙입니다."
          ]
        }
      ],
      vocab: [
        { vi: "Cho tôi một ly cà phê.", pron: "쩌 또이 못 리 카 페", ko: "커피 한 잔 주세요." },
        { vi: "Cái này bao nhiêu tiền?", pron: "까이 나이 바오 니에우 띠엔", ko: "이거 얼마예요?" },
        { vi: "Nhà vệ sinh ở đâu?", pron: "냐 베 신 어 더우", ko: "화장실이 어디예요?" },
        { vi: "Tôi không hiểu.", pron: "또이 콩 히에우", ko: "이해하지 못했어요." },
        { vi: "Bạn có thể nói chậm hơn không?", pron: "반 꼬 테 노이 짬 헌 콩", ko: "더 천천히 말해 줄 수 있어요?" },
        { vi: "Tính tiền cho tôi.", pron: "띤 띠엔 쩌 또이", ko: "계산해 주세요." },
        { vi: "Tôi muốn...", pron: "또이 무온", ko: "저는 …을 원해요." },
        { vi: "Ở đâu?", pron: "어 더우", ko: "어디예요?" }
      ],
      quiz: [
        {
          question: "'Cho tôi một ly cà phê.'의 뜻은?",
          options: ["커피 한 잔 주세요.", "커피가 어디예요?", "커피 얼마예요?", "커피 마셨어요."],
          answer: 0,
          explain: "cho tôi + 물건으로 주문합니다."
        },
        {
          question: "'화장실이 어디예요?'는?",
          options: ["Nhà vệ sinh ở đâu?", "Nhà vệ sinh bao nhiêu?", "Nhà vệ sinh là gì?", "Nhà vệ sinh có không?"],
          answer: 0,
          explain: "ở đâu가 '어디'라는 뜻입니다."
        },
        {
          question: "'Tôi không hiểu.'의 뜻은?",
          options: ["배고파요.", "이해하지 못했어요.", "괜찮아요.", "모르는 사람이에요."],
          answer: 1,
          explain: "hiểu는 '이해하다'입니다."
        }
      ]
    },
    {
      id: "grammar",
      title: "문법 기초",
      goal: "어순·부정·의문문의 뼈대를 세웁니다.",
      blocks: [
        {
          type: "table",
          head: ["요소", "베트남어", "한국어"],
          rows: [
            ["주어", "tôi", "나"],
            ["동사", "học", "공부하다"],
            ["목적어", "tiếng Việt", "베트남어"],
            ["문장", "Tôi học tiếng Việt.", "저는 베트남어를 공부해요."]
          ]
        },
        {
          type: "table",
          head: ["대명사", "뜻"],
          rows: [
            ["tôi", "나 (격식)"],
            ["bạn", "너 (또래)"],
            ["anh", "그·형 (남자 윗사람)"],
            ["chị", "그녀·누나 (여자 윗사람)"],
            ["em", "동생·아랫사람"],
            ["chúng tôi", "우리"]
          ]
        },
        {
          type: "table",
          head: ["의문사", "뜻"],
          rows: [
            ["gì", "무엇"],
            ["đâu", "어디"],
            ["ai", "누구"],
            ["bao nhiêu", "얼마나"],
            ["tại sao", "왜"],
            ["như thế nào", "어떻게"]
          ]
        },
        {
          type: "table",
          head: ["시제 표지", "뜻"],
          rows: [
            ["đã", "과거 (~했다)"],
            ["đang", "현재 진행 (~하는 중)"],
            ["sẽ", "미래 (~할 것이다)"]
          ]
        },
        { type: "note", text: "부정문은 동사 앞에 không을 붙입니다. Tôi không ăn. (저는 안 먹어요.)" },
        { type: "note", text: "사물을 셀 때는 분류사를 씁니다. một cái bàn(책상 하나), một con mèo(고양이 한 마리), một người bạn(친구 한 명)." }
      ],
      vocab: [
        { vi: "Tôi học tiếng Việt.", pron: "또이 혹 띠엥 비엣", ko: "저는 베트남어를 공부해요." },
        { vi: "Tôi không ăn.", pron: "또이 콩 안", ko: "저는 안 먹어요." },
        { vi: "Bạn tên là gì?", pron: "반 뗀 라 지", ko: "이름이 뭐예요?" },
        { vi: "Tôi sẽ đi.", pron: "또이 세 디", ko: "저는 갈 거예요." }
      ],
      quiz: [
        {
          question: "베트남어의 기본 어순은?",
          options: ["주어+목적어+동사", "주어+동사+목적어", "동사+주어+목적어", "목적어+주어+동사"],
          answer: 1,
          explain: "영어와 같이 주어 다음에 동사, 그다음 목적어가 옵니다."
        },
        {
          question: "부정문을 만드는 방법은?",
          options: ["동사 뒤에 không", "동사 앞에 không", "문장 끝에 không", "주어 앞에 không"],
          answer: 1,
          explain: "không은 동사 바로 앞에 붙습니다."
        },
        {
          question: "'sẽ'의 뜻은?",
          options: ["과거", "현재 진행", "미래", "부정"],
          answer: 2,
          explain: "sẽ는 미래를 나타냅니다."
        }
      ]
    }
  ];

  const section = document.getElementById("course");
  if (!section) return;

  const navEl = document.getElementById("course-steps");
  const lessonEl = document.getElementById("course-lesson");
  const progressText = document.getElementById("course-progress-text");
  const progressFill = document.getElementById("course-progress-fill");
  const progressTrack = document.getElementById("course-progress");

  let answers = loadAnswers();
  let activeId = pickStartStep();
  let speakToken = 0;

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[character]));
  }

  function loadAnswers() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "null");
      return saved && typeof saved === "object" && saved.answers && typeof saved.answers === "object"
        ? saved.answers
        : {};
    } catch {
      return {};
    }
  }

  function saveAnswers() {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify({ answers }));
    } catch {}
  }

  function stepById(id) {
    return STEPS.find((step) => step.id === id) || STEPS[0];
  }

  function chosenAnswers(stepId) {
    return Array.isArray(answers[stepId]) ? answers[stepId] : [];
  }

  function isComplete(step) {
    const chosen = chosenAnswers(step.id);
    return step.quiz.every((item, index) => chosen[index] === item.answer);
  }

  function completedCount() {
    return STEPS.filter((step) => isComplete(step)).length;
  }

  function pickStartStep() {
    const next = STEPS.find((step) => !isComplete(step));
    return (next || STEPS[STEPS.length - 1]).id;
  }

  function speak(text) {
    if (!TTS_SUPPORTED || !text) return;
    const token = ++speakToken;
    speech.speak(text, {
      lang: "vi-VN",
      rate: 0.85,
      notice: "tts-notice",
      isCurrent: () => token === speakToken
    });
  }

  function blockMarkup(block) {
    if (block.type === "note") {
      return `<p class="course-note">${escapeHtml(block.text)}</p>`;
    }
    if (block.type === "list") {
      return `<ul class="course-list">${block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
    }
    if (block.type === "table") {
      const head = block.head.map((cell) => `<th scope="col">${escapeHtml(cell)}</th>`).join("");
      const rows = block.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("");
      return `<div class="course-table-wrap"><table class="course-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    return "";
  }

  function vocabMarkup(step) {
    const items = step.vocab.map((item) => `
      <div class="course-vocab-item">
        <div class="course-vocab-head">
          <strong lang="vi">${escapeHtml(item.vi)}</strong>
          <button type="button" class="course-speak" data-course-speak="${escapeHtml(item.vi)}"${TTS_SUPPORTED ? "" : " disabled"}>듣기</button>
        </div>
        <span class="course-pron">${escapeHtml(item.pron)}</span>
        <span class="course-ko">${escapeHtml(item.ko)}</span>
      </div>`).join("");
    return `<div class="course-vocab">${items}</div>`;
  }

  function quizMarkup(step) {
    const chosen = chosenAnswers(step.id);
    const questions = step.quiz.map((item, questionIndex) => {
      const picked = chosen[questionIndex];
      const correct = picked === item.answer;
      const options = item.options.map((option, optionIndex) => {
        let state = "";
        if (picked !== undefined) {
          if (optionIndex === item.answer) state = " is-correct";
          else if (optionIndex === picked) state = " is-wrong";
        }
        const locked = picked !== undefined && correct ? " disabled" : "";
        return `<button type="button" class="course-option${state}" data-course-question="${questionIndex}" data-course-option="${optionIndex}"${locked}>${escapeHtml(option)}</button>`;
      }).join("");
      const feedback = picked === undefined
        ? ""
        : `<p class="course-feedback ${correct ? "is-correct" : "is-wrong"}">${correct ? "정답입니다. " : "다시 골라 보세요. "}${escapeHtml(item.explain)}</p>`;
      return `<li class="course-question">
        <p class="course-question-text">${questionIndex + 1}. ${escapeHtml(item.question)}</p>
        <div class="course-options">${options}</div>
        ${feedback}
      </li>`;
    }).join("");
    return `<div class="course-quiz"><h4>확인 문제</h4><ol class="course-question-list">${questions}</ol></div>`;
  }

  function lessonMarkup(step) {
    const index = STEPS.indexOf(step);
    const done = isComplete(step);
    const nextStep = STEPS[index + 1];
    const previousStep = STEPS[index - 1];
    const doneBanner = done
      ? `<p class="course-done" role="status">이 단계를 마쳤습니다.${nextStep ? " 다음 단계로 이어서 학습해 보세요." : " 모든 단계를 마쳤습니다!"}</p>`
      : "";
    const actions = [
      previousStep ? `<button type="button" class="vietnamese-button vietnamese-ghost" data-course-step="${previousStep.id}">← 이전 단계</button>` : "",
      nextStep ? `<button type="button" class="vietnamese-button" data-course-step="${nextStep.id}">다음 단계 →</button>` : "",
      !nextStep && completedCount() === STEPS.length ? `<button type="button" class="vietnamese-button" data-course-exam>모의고사 보러 가기</button>` : ""
    ].join("");
    return `
      <article class="course-card">
        <header class="course-head">
          <span class="course-badge">${index + 1}단계</span>
          <h3>${escapeHtml(step.title)}</h3>
          <p>${escapeHtml(step.goal)}</p>
        </header>
        ${step.blocks.map(blockMarkup).join("")}
        ${vocabMarkup(step)}
        ${quizMarkup(step)}
        ${doneBanner}
        <div class="course-actions">${actions}</div>
      </article>`;
  }

  function renderNav() {
    if (!navEl) return;
    navEl.innerHTML = STEPS.map((step, index) => `
      <button type="button" class="course-step${step.id === activeId ? " is-active" : ""}${isComplete(step) ? " is-done" : ""}"
        data-course-step="${step.id}" aria-current="${step.id === activeId}">
        <span class="course-step-no">${isComplete(step) ? "✓" : index + 1}</span>
        <span>${escapeHtml(step.title)}</span>
      </button>`).join("");
  }

  function renderProgress() {
    const done = completedCount();
    if (progressText) progressText.textContent = `${done} / ${STEPS.length} 단계 완료`;
    if (progressFill) progressFill.style.width = `${Math.round((done / STEPS.length) * 100)}%`;
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(done));
  }

  function render() {
    renderNav();
    renderProgress();
    if (lessonEl) lessonEl.innerHTML = lessonMarkup(stepById(activeId));
  }

  function selectStep(id) {
    activeId = id;
    render();
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    const missions = window.SapMissions;
    if (missions) missions.visit("vietnamese.html#course");
  }

  function chooseOption(step, questionIndex, optionIndex) {
    const chosen = chosenAnswers(step.id).slice();
    chosen[questionIndex] = optionIndex;
    answers[step.id] = chosen;
    saveAnswers();
    render();
    if (isComplete(step)) {
      const missions = window.SapMissions;
      if (missions) missions.record("step", step.id);
    }
  }

  section.addEventListener("click", (event) => {
    const speakButton = event.target.closest("[data-course-speak]");
    if (speakButton) {
      speak(speakButton.dataset.courseSpeak);
      return;
    }
    if (event.target.closest("[data-course-exam]")) {
      document.getElementById("tab-exam")?.click();
      return;
    }
    const option = event.target.closest("[data-course-option]");
    if (option) {
      const step = stepById(activeId);
      chooseOption(step, Number(option.dataset.courseQuestion), Number(option.dataset.courseOption));
      return;
    }
    const stepButton = event.target.closest("[data-course-step]");
    if (stepButton) {
      selectStep(stepButton.dataset.courseStep);
    }
  });

  render();
})();
