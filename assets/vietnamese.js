(() => {
  const SETTINGS_KEY = "sap-vietnamese-opic-settings-v1";
  const HISTORY_KEY = "sap-vietnamese-opic-history-v1";
  const DEFAULT_TOPICS = ["home", "hobby", "travel", "food"];
  const MIN_TOPICS = 3;
  const MAX_TOPICS = 5;
  const QUESTION_COUNT = 6;

  const EXAM_MODES = {
    mixed: { label: "혼합", short: "혼합" },
    related: { label: "관련 주제", short: "관련" },
    unexpected: { label: "돌발 주제", short: "돌발" }
  };

  const TOPIC_META = {
    self: {
      keywords: ["tên", "giới thiệu", "sinh viên", "công việc", "sống", "sở thích", "thời gian rảnh", "seoul"],
      script: {
        full: "Xin chào, mình tên là Jiwon. Mình là sinh viên đại học và đang sống ở Seoul. Mình học ngành kinh doanh và quan tâm đến marketing. Vào thời gian rảnh, mình thường xem phim hoặc gặp bạn bè. Mình là người tích cực và thích dành thời gian với mọi người.",
        ko: "안녕하세요, 제 이름은 지원이에요. 저는 대학생이고 서울에 살아요. 경영학을 공부하고 마케팅에 관심이 있어요. 여가 시간에는 보통 영화를 보거나 친구들을 만나요. 저는 긍정적인 사람이고 사람들과 어울리는 것을 좋아해요."
      }
    },
    home: {
      keywords: ["nhà", "căn hộ", "sống", "phòng", "khu phố", "bếp", "phòng khách", "gần"],
      script: {
        full: "Mình sống trong một căn hộ nhỏ ở Seoul. Căn hộ có hai phòng, một nhà bếp và một phòng khách. Nơi mình thích nhất là phòng khách vì nó sáng và thoải mái. Mình thường đọc sách hoặc xem TV ở đó. Khu phố yên tĩnh và gần tàu điện ngầm nên rất tiện.",
        ko: "저는 서울의 작은 아파트에 살아요. 방 두 개, 주방, 거실이 있어요. 가장 좋아하는 공간은 거실인데 밝고 편안하기 때문이에요. 보통 거기서 책을 읽거나 TV를 봐요. 동네는 조용하고 지하철과 가까워서 편리해요."
      }
    },
    work: {
      keywords: ["công việc", "trường", "học", "lớp", "công ty", "dự án", "văn phòng", "đại học", "sinh viên"],
      script: {
        full: "Mình là sinh viên đại học và học ngành kinh doanh ở Seoul. Một ngày bình thường, mình có ba hoặc bốn tiết học và học ở thư viện sau giờ học. Mình quan tâm đến marketing nên muốn làm việc ở một công ty trong tương lai. Lịch học khá bận nhưng mình thích học những điều mới.",
        ko: "저는 대학생이고 서울에서 경영학을 공부해요. 평소에는 세네 개의 수업을 듣고, 수업이 끝나면 도서관에서 공부해요. 마케팅에 관심이 있어서 앞으로 회사에서 일하고 싶어요. 일정은 바쁘지만 새로운 것을 배우는 것을 즐겨요."
      }
    },
    hobby: {
      keywords: ["sở thích", "thời gian rảnh", "thích", "cuối tuần", "phim", "nhạc", "công viên", "guitar"],
      script: {
        full: "Sở thích yêu thích của mình là xem phim. Mình đặc biệt thích phim hài vì chúng giúp mình thư giãn. Mình thường xem phim ở nhà với gia đình vào cuối tuần. Khi thời tiết đẹp, mình cũng thích đi dạo trong công viên.",
        ko: "제가 가장 좋아하는 취미는 영화 보기예요. 특히 코미디를 좋아하는데 스트레스를 푸는 데 도움이 되기 때문이에요. 보통 주말에 가족과 집에서 영화를 봐요. 날씨가 좋을 때는 공원에서 걷는 것도 좋아해요."
      }
    },
    travel: {
      keywords: ["du lịch", "chuyến đi", "kỳ nghỉ", "thăm", "jeju", "biển", "khách sạn", "đất nước", "mùa hè"],
      script: {
        full: "Mùa hè năm ngoái, mình đi đảo Jeju với gia đình. Chúng mình ở đó bốn ngày và đi biển. Chúng mình cũng thử món ăn địa phương và chụp nhiều ảnh. Thời tiết nắng đẹp nên chuyến đi rất tuyệt. Mình muốn quay lại đó một ngày nào đó.",
        ko: "지난여름에 가족과 제주도에 갔어요. 4일 동안 머물면서 해변에 갔어요. 지역 음식도 먹어 보고 사진도 많이 찍었어요. 날씨가 맑아서 정말 멋진 여행이었어요. 언젠가 다시 가고 싶어요."
      }
    },
    food: {
      keywords: ["món ăn", "ăn", "nhà hàng", "yêu thích", "nấu", "bữa", "trưa", "tối", "phở"],
      script: {
        full: "Mình thích món ăn Hàn Quốc, đặc biệt là canh kim chi. Món đó cay và nóng nên mình thường ăn vào bữa trưa. Mình cũng thích phở và cơm rang. Mình thường ra ngoài ăn với bạn bè hai lần một tuần, nhưng ngày thường mình nấu ăn ở nhà.",
        ko: "저는 한국 음식, 특히 김치찌개를 좋아해요. 맵고 따뜻해서 자주 점심으로 먹어요. 쌀국수와 볶음밥도 좋아해요. 일주일에 두 번 정도 친구들과 외식하지만 평일에는 보통 집에서 요리해요."
      }
    },
    shopping: {
      keywords: ["mua", "mua sắm", "trực tuyến", "cửa hàng", "giá", "quần áo", "giày", "sản phẩm"],
      script: {
        full: "Mình thường mua sắm trực tuyến vì nhanh và tiện. Mình so sánh giá và đọc đánh giá trước khi mua. Với quần áo, thỉnh thoảng mình đến cửa hàng vì muốn thử. Mình không mua sắm thường xuyên nhưng mình mua những thứ mình cần.",
        ko: "저는 빠르고 쉽기 때문에 보통 온라인에서 쇼핑해요. 물건을 사기 전에 가격을 비교하고 후기를 읽어요. 옷은 입어 보고 싶어서 가끔 매장에 가요. 자주 쇼핑하지는 않지만 필요한 것은 사요."
      }
    },
    media: {
      keywords: ["phim", "nhạc", "xem", "nghe", "yêu thích", "rạp", "bài hát", "hài", "ca sĩ"],
      script: {
        full: "Mình thích phim hài và phim hành động. Phim hài làm mình vui, còn phim hành động rất hấp dẫn. Mình thường xem phim ở nhà vào cuối tuần. Mình cũng nghe nhạc pop và nhạc Hàn Quốc khi đi bộ hoặc khi học bài.",
        ko: "저는 코미디와 액션 영화를 좋아해요. 코미디는 저를 행복하게 하고 액션 영화는 흥미진진해요. 보통 주말에 집에서 영화를 봐요. 걸을 때나 공부할 때 팝 음악과 한국 음악도 들어요."
      }
    }
  };

  const TOPIC_SUPPORT = {
    self: {
      reason: "Mình là người tích cực và thích dành thời gian với mọi người nên mình hòa đồng với bạn bè.",
      example: "Vào thời gian rảnh, mình thường xem phim hoặc gặp bạn bè.",
      closing: "Rất vui được gặp bạn."
    },
    home: {
      reason: "Mình thích ngôi nhà của mình vì nó thoải mái và tiện lợi.",
      example: "Ví dụ, mình thường nghỉ ngơi ở phòng mình thích vào cuối tuần.",
      closing: "Nhìn chung, đó là một nơi thoải mái để sống."
    },
    work: {
      reason: "Mình thích công việc của mình vì nó thú vị và có thử thách.",
      example: "Ví dụ, mình thường làm dự án với nhóm trong tuần.",
      closing: "Nhìn chung, mình thích học những điều mới khi làm việc."
    },
    hobby: {
      reason: "Mình thích nó vì nó giúp mình thư giãn sau một ngày bận rộn.",
      example: "Ví dụ, mình thường làm điều đó vào cuối tuần khi có thời gian rảnh.",
      closing: "Nhìn chung, đó là một phần quan trọng trong cuộc sống của mình."
    },
    travel: {
      reason: "Mình thích chuyến đi đó vì mình được trải nghiệm những điều mới.",
      example: "Ví dụ, mình đã đến những nơi địa phương và thử món ăn địa phương.",
      closing: "Mình muốn quay lại đó một ngày nào đó."
    },
    food: {
      reason: "Mình thích nó vì nó ngon và ấm áp.",
      example: "Ví dụ, mình thường ăn nó với bạn bè vào cuối tuần.",
      closing: "Nhìn chung, đó là một trong những thứ mình thích nhất."
    },
    shopping: {
      reason: "Mình thích mua sắm vì nó tiện lợi và vui.",
      example: "Ví dụ, mình thường so sánh giá trước khi mua.",
      closing: "Nhìn chung, mình cố gắng mua những thứ cần thiết với giá tốt."
    },
    media: {
      reason: "Mình thích nó vì nó giúp mình thư giãn và vui vẻ.",
      example: "Ví dụ, mình thường thưởng thức nó ở nhà vào cuối tuần.",
      closing: "Nhìn chung, đó là một phần lớn trong thời gian rảnh của mình."
    }
  };

  const TYPE_SUPPORT = {
    습관: {
      reason: "Mình làm điều đó thường xuyên vì nó là một phần trong thói quen hằng ngày.",
      example: "Ví dụ, mình thường làm điều đó sau giờ làm hoặc vào cuối tuần.",
      closing: "Nhìn chung, đó là một thói quen đơn giản giúp ngày của mình tốt hơn."
    },
    경험: {
      reason: "Kỷ niệm đó đáng nhớ vì mình đã trải nghiệm những điều mới.",
      example: "Ví dụ, mình vẫn nhớ những chi tiết của ngày hôm đó.",
      closing: "Nhìn chung, đó là một trải nghiệm tuyệt vời."
    },
    비교: {
      reason: "Mình thích nó hơn vì nó phù hợp với lối sống của mình hơn.",
      example: "Ví dụ, nó tiện lợi hơn cho mình vào những ngày bận rộn.",
      closing: "Vì những lý do đó, mình sẽ chọn nó lần nữa."
    },
    계획: {
      reason: "Mình đang chuẩn bị cẩn thận vì mình muốn có trải nghiệm mới.",
      example: "Ví dụ, mình sẽ chuẩn bị từng bước vào tháng sau.",
      closing: "Mình hy vọng mọi việc sẽ suôn sẻ."
    },
    선호: {
      reason: "Mình thích nó hơn vì nó hợp với sở thích của mình.",
      example: "Ví dụ, mình thường chọn nó khi có lựa chọn.",
      closing: "Nhìn chung, đó là lựa chọn yêu thích của mình."
    }
  };

  const LEVELS = [
    { min: 95, grade: "AL", desc: "복잡한 주제도 논리적으로 길게 설명할 수 있는 수준" },
    { min: 88, grade: "IH", desc: "다양한 주제를 유창하게 설명하고 근거를 제시하는 수준" },
    { min: 80, grade: "IM3", desc: "경험과 의견을 구체적으로 연결하는 수준" },
    { min: 72, grade: "IM2", desc: "이유와 예시를 들어 자연스럽게 설명하는 수준" },
    { min: 64, grade: "IM1", desc: "익숙한 주제를 3~5문장으로 설명하는 수준" },
    { min: 55, grade: "IL", desc: "일상 주제에 간단한 문장으로 답하는 수준" },
    { min: 45, grade: "NH", desc: "기본 문장은 가능하지만 확장이 부족한 수준" },
    { min: 32, grade: "NM", desc: "짧은 문장과 외운 표현 중심인 수준" },
    { min: 0, grade: "NL", desc: "단어나 아주 짧은 문장 수준" }
  ];

  const STOP_WORDS = new Set([
    "và", "là", "có", "của", "tôi", "mình", "bạn", "anh", "chị", "em", "chúng", "họ",
    "một", "những", "cái", "con", "cho", "với", "ở", "trong", "ngoài", "trên", "dưới",
    "đến", "từ", "về", "thì", "mà", "nhưng", "vì", "nên", "rất", "quá", "cũng", "đã",
    "đang", "sẽ", "không", "chưa", "này", "đó", "kia", "ấy", "khi", "nếu", "để", "bằng",
    "hay", "hoặc", "nhiều", "ít", "hơn", "nhất", "được", "bị", "ra", "vào", "lên",
    "xuống", "đi", "rồi", "vẫn", "còn", "nhé", "ạ", "đây", "thế", "vậy", "các", "mỗi"
  ]);

  const CONNECTORS = [
    "vì", "bởi vì", "cho nên", "vì vậy", "nhưng", "cũng", "ví dụ", "tuy nhiên", "mặc dù",
    "khi", "nếu", "sau khi", "trước khi", "thường", "thỉnh thoảng", "thật ra", "đặc biệt",
    "trong khi", "thay vì", "theo tôi"
  ];

  const COMPLEX_MARKERS = [
    "vì", "mặc dù", "khi", "nếu", "sau khi", "trước khi", "rằng", "mà", "trong khi", "để"
  ];

  const REASON_MARKERS = /(?:^|[^\p{L}])(?:vì|bởi vì|cho nên|vì vậy|giúp (?:tôi|mình)|khiến (?:tôi|mình))(?=[^\p{L}]|$)/iu;
  const EXAMPLE_MARKERS = /(?:^|[^\p{L}])(?:ví dụ|thường|thường xuyên|thỉnh thoảng|vào cuối tuần|mỗi (?:ngày|tuần|tháng|năm)|mùa hè năm ngoái|khi (?:tôi|mình))(?=[^\p{L}]|$)/iu;
  const CLOSING_MARKERS = /(?:^|[^\p{L}])(?:nhìn chung|tóm lại|kết luận|vì vậy (?:tôi|mình)|tôi muốn|mình muốn|tôi hy vọng|mình hy vọng|rất vui được gặp)(?=[^\p{L}]|$)/iu;

  const TOPICS = [
    {
      id: "self",
      title: "자기소개",
      english: "Tự giới thiệu",
      summary: "이름, 하는 일, 사는 곳, 여가 활동을 3~5문장으로 말합니다.",
      questions: [
        {
          type: "소개",
          question: "Hãy giới thiệu về bản thân bạn.",
          questionKo: "자기소개를 해 주세요.",
          answer: "Xin chào, mình tên là Minji. Mình là sinh viên đại học và đang sống ở Seoul. Mình học ngành kinh doanh, và vào thời gian rảnh mình thường nghe nhạc hoặc gặp bạn bè. Rất vui được gặp bạn.",
          answerKo: "안녕하세요, 제 이름은 민지예요. 저는 대학생이고 서울에 살아요. 경영학을 공부하고, 여가 시간에는 보통 음악을 듣거나 친구들을 만나요. 만나서 반가워요.",
          expressions: [
            ["Mình là sinh viên đại học.", "저는 대학생이에요."],
            ["Mình sống ở Seoul.", "저는 서울에 살아요."],
            ["Vào thời gian rảnh, mình thường...", "여가 시간에는 보통 ...해요."]
          ],
          template: "Xin chào, mình tên là ___. Mình là ___ và mình sống ở ___. Vào thời gian rảnh, mình thường ___.",
          followUp: {
            q: "Bạn làm gì?",
            a: "Mình là sinh viên đại học. Mình học ngành kinh doanh ở một trường đại học ở Seoul."
          }
        },
        {
          type: "습관",
          question: "Bạn thường làm gì vào thời gian rảnh?",
          questionKo: "여가 시간에 보통 무엇을 해요?",
          answer: "Vào thời gian rảnh, mình thường xem phim hoặc nghe nhạc ở nhà. Thỉnh thoảng mình gặp bạn bè và chúng mình đi cà phê. Mình thích dành thời gian với họ vì điều đó giúp mình thư giãn.",
          answerKo: "여가 시간에는 보통 집에서 영화를 보거나 음악을 들어요. 가끔 친구들을 만나 카페에 가요. 함께 시간을 보내는 것을 좋아하는데, 스트레스를 푸는 데 도움이 되거든요.",
          expressions: [
            ["Mình thường...", "저는 보통 ...해요."],
            ["Thỉnh thoảng mình...", "가끔 저는 ...해요."],
            ["Điều đó giúp mình thư giãn.", "그게 저를 편안하게 해 줘요."]
          ],
          template: "Vào thời gian rảnh, mình thường ___. Thỉnh thoảng mình ___ vì ___.",
          followUp: {
            q: "Vì sao bạn thích điều đó?",
            a: "Mình thích vì nó giúp mình thư giãn sau một ngày bận rộn."
          }
        },
        {
          type: "경험",
          question: "Hãy kể về một ngày cuối tuần gần đây.",
          questionKo: "최근 주말에 있었던 일을 말해 주세요.",
          answer: "Cuối tuần trước, mình gặp bạn bè ở Hongdae. Chúng mình ăn trưa cùng nhau và đi dạo quanh khu đó. Chúng mình cũng chụp vài tấm ảnh và nói chuyện rất nhiều. Đó là một cuối tuần bình thường nhưng mình rất thích.",
          answerKo: "지난 주말에 홍대에서 친구들을 만났어요. 같이 점심을 먹고 주변을 걸었어요. 사진도 찍고 이야기도 많이 했어요. 평범한 주말이었지만 정말 즐거웠어요.",
          expressions: [
            ["Cuối tuần trước, mình...", "지난 주말에 저는 ...했어요."],
            ["Chúng mình ăn trưa cùng nhau.", "우리는 같이 점심을 먹었어요."],
            ["Mình rất thích.", "정말 즐거웠어요."]
          ],
          template: "Cuối tuần trước, mình ___ với ___. Chúng mình ___ và ___. Đó là ___, nhưng mình rất thích.",
          followUp: {
            q: "Các bạn nói chuyện về gì?",
            a: "Chúng mình nói về lớp học, kế hoạch mùa hè và vài câu chuyện vui."
          }
        }
      ]
    },
    {
      id: "home",
      title: "집과 동네",
      english: "Nhà và khu phố",
      summary: "집 구조, 좋아하는 공간, 동네의 장점을 설명합니다.",
      questions: [
        {
          type: "묘사",
          question: "Hãy mô tả ngôi nhà của bạn.",
          questionKo: "집에 대해 설명해 주세요.",
          answer: "Mình sống trong một căn hộ nhỏ ở Seoul. Căn hộ có hai phòng, một nhà bếp và một phòng khách. Nơi mình thích nhất là phòng khách vì nó sáng và thoải mái. Mình thường đọc sách hoặc xem TV ở đó.",
          answerKo: "저는 서울의 작은 아파트에 살아요. 방 두 개, 주방, 거실이 있어요. 가장 좋아하는 공간은 거실인데 밝고 편안하기 때문이에요. 보통 거기서 책을 읽거나 TV를 봐요.",
          expressions: [
            ["Mình sống trong một căn hộ nhỏ.", "저는 작은 아파트에 살아요."],
            ["Căn hộ có hai phòng.", "방이 두 개 있어요."],
            ["Nơi mình thích nhất là...", "제가 가장 좋아하는 곳은 ...이에요."]
          ],
          template: "Mình sống trong một ___. Căn hộ có ___. Nơi mình thích nhất là ___ vì ___.",
          followUp: {
            q: "Bạn có thích ngôi nhà của mình không?",
            a: "Có, mình thích vì nó gần tàu điện ngầm và nhiều cửa hàng."
          }
        },
        {
          type: "습관",
          question: "Bạn thường làm gì ở nhà?",
          questionKo: "집에서 보통 무엇을 해요?",
          answer: "Sau khi về nhà, mình thường tắm và ăn tối. Sau đó mình nghỉ ngơi trong phòng và xem YouTube hoặc đọc sách. Trước khi đi ngủ, mình dọn phòng một chút.",
          answerKo: "집에 오면 보통 샤워를 하고 저녁을 먹어요. 그다음 방에서 쉬면서 유튜브를 보거나 책을 읽어요. 자기 전에는 방을 조금 정리해요.",
          expressions: [
            ["Sau khi về nhà, mình...", "집에 오면 저는 ...해요."],
            ["Sau đó mình...", "그다음 저는 ...해요."],
            ["Trước khi đi ngủ, mình...", "자기 전에 저는 ...해요."]
          ],
          template: "Sau khi về nhà, mình thường ___. Sau đó mình ___. Trước khi đi ngủ, mình ___.",
          followUp: {
            q: "Bạn có nấu ăn ở nhà không?",
            a: "Có, thỉnh thoảng mình nấu những món đơn giản như mì Ý hoặc trứng."
          }
        },
        {
          type: "비교",
          question: "Bạn thích sống trong nhà riêng hay căn hộ hơn?",
          questionKo: "집과 아파트 중 어디에 사는 것을 더 좋아해요?",
          answer: "Mình thích căn hộ hơn vì nó an toàn và dễ dọn dẹp. Ngoài ra, căn hộ thường gần phương tiện công cộng. Tuy nhiên, nhà riêng sẽ tốt hơn nếu bạn muốn có một khu vườn.",
          answerKo: "저는 아파트를 더 좋아해요. 안전하고 청소하기 쉽기 때문이에요. 또 아파트는 보통 대중교통과 가까워요. 하지만 정원을 원한다면 단독주택이 더 좋아요.",
          expressions: [
            ["Mình thích ... hơn vì...", "저는 ...때문에 ...을 더 좋아해요."],
            ["Nó dễ dọn dẹp.", "청소하기 쉬워요."],
            ["Tuy nhiên, ...", "하지만 ..."]
          ],
          template: "Mình thích ___ hơn vì ___. Ngoài ra, ___. Tuy nhiên, ___.",
          followUp: {
            q: "Bạn có muốn sống trong nhà riêng một ngày nào đó không?",
            a: "Có, có thể một ngày nào đó, nhưng hiện tại căn hộ tiện lợi hơn cho mình."
          }
        }
      ]
    },
    {
      id: "work",
      title: "일과 공부",
      english: "Công việc và học tập",
      summary: "하는 일, 하루 일과, 일이나 공부에서 좋아하는 점을 말합니다.",
      questions: [
        {
          type: "묘사",
          question: "Hãy mô tả công việc hoặc việc học của bạn.",
          questionKo: "하는 일이나 공부에 대해 설명해 주세요.",
          answer: "Mình là sinh viên đại học và học ngành kinh doanh ở Seoul. Mình quan tâm đến marketing nên muốn làm việc ở một công ty trong tương lai. Hiện tại mình học các môn về kinh doanh và tham gia một câu lạc bộ marketing ở trường.",
          answerKo: "저는 대학생이고 서울에서 경영학을 공부해요. 마케팅에 관심이 있어서 앞으로 회사에서 일하고 싶어요. 지금은 경영 관련 수업을 듣고 학교 마케팅 동아리에 참여해요.",
          expressions: [
            ["Mình là sinh viên đại học.", "저는 대학생이에요."],
            ["Mình học ngành kinh doanh.", "저는 경영학을 공부해요."],
            ["Mình muốn làm việc ở...", "저는 ...에서 일하고 싶어요."]
          ],
          template: "Mình là ___ và học ___. Mình quan tâm đến ___ nên muốn ___.",
          followUp: {
            q: "Bạn muốn làm công việc gì trong tương lai?",
            a: "Mình muốn làm việc trong lĩnh vực marketing ở một công ty lớn."
          }
        },
        {
          type: "습관",
          question: "Một ngày bình thường của bạn diễn ra như thế nào?",
          questionKo: "평소 하루 일과는 어떻게 되나요?",
          answer: "Mình thường thức dậy lúc bảy giờ và ăn sáng. Sau đó mình đi học bằng xe buýt. Buổi chiều mình học ở thư viện hoặc làm bài tập nhóm. Buổi tối mình ăn tối với gia đình và nghỉ ngơi.",
          answerKo: "보통 7시에 일어나서 아침을 먹어요. 그다음 버스로 학교에 가요. 오후에는 도서관에서 공부하거나 조별 과제를 해요. 저녁에는 가족과 저녁을 먹고 쉬어요.",
          expressions: [
            ["Mình thường thức dậy lúc...", "저는 보통 ...시에 일어나요."],
            ["Sau đó mình...", "그다음 저는 ...해요."],
            ["Buổi tối mình...", "저녁에는 저는 ...해요."]
          ],
          template: "Mình thường thức dậy lúc ___. Sau đó mình ___. Buổi tối mình ___.",
          followUp: {
            q: "Bạn đi học bằng phương tiện gì?",
            a: "Mình đi học bằng xe buýt vì trường ở gần nhà."
          }
        },
        {
          type: "선호",
          question: "Bạn thích điều gì nhất ở việc học hiện tại?",
          questionKo: "지금 공부에서 가장 좋아하는 점은 무엇인가요?",
          answer: "Mình thích việc học của mình vì nó thú vị và có thử thách. Mình có thể học những điều mới mỗi ngày. Tuy nhiên, lịch học khá bận nên mình phải quản lý thời gian cẩn thận.",
          answerKo: "저는 공부가 재미있고 도전적이라서 좋아요. 매일 새로운 것을 배울 수 있어요. 하지만 수업 일정이 꽤 바빠서 시간을 잘 관리해야 해요.",
          expressions: [
            ["Mình thích ... vì...", "저는 ...해서 ...을 좋아해요."],
            ["Mình có thể học những điều mới.", "새로운 것을 배울 수 있어요."],
            ["Tuy nhiên, ...", "하지만 ..."]
          ],
          template: "Mình thích ___ vì ___. Mình có thể ___. Tuy nhiên, ___.",
          followUp: {
            q: "Bạn quản lý thời gian như thế nào?",
            a: "Mình viết lịch học và bài tập vào ứng dụng ghi chú để không quên."
          }
        }
      ]
    },
    {
      id: "hobby",
      title: "취미",
      english: "Sở thích",
      summary: "좋아하는 취미, 시작한 계기, 달라진 점을 말합니다.",
      questions: [
        {
          type: "선호",
          question: "Sở thích yêu thích của bạn là gì?",
          questionKo: "가장 좋아하는 취미는 무엇인가요?",
          answer: "Sở thích yêu thích của mình là xem phim. Mình đặc biệt thích phim hài vì chúng giúp mình thư giãn. Mình thường xem phim ở nhà với gia đình vào cuối tuần.",
          answerKo: "제가 가장 좋아하는 취미는 영화 보기예요. 특히 코미디를 좋아하는데 스트레스를 푸는 데 도움이 되기 때문이에요. 보통 주말에 가족과 집에서 영화를 봐요.",
          expressions: [
            ["Sở thích của mình là...", "제 취미는 ...이에요."],
            ["Mình đặc biệt thích...", "저는 특히 ...을 좋아해요."],
            ["Nó giúp mình thư giãn.", "그게 저를 편안하게 해 줘요."]
          ],
          template: "Sở thích của mình là ___. Mình đặc biệt thích ___ vì ___. Mình thường ___ vào cuối tuần.",
          followUp: {
            q: "Bạn thường xem phim ở đâu?",
            a: "Mình thường xem phim ở nhà, nhưng thỉnh thoảng mình ra rạp với bạn bè."
          }
        },
        {
          type: "경험",
          question: "Bạn bắt đầu sở thích đó khi nào?",
          questionKo: "그 취미를 언제 시작했나요?",
          answer: "Mình bắt đầu xem phim từ khi còn nhỏ. Hồi đó, bố mình thường thuê phim và cả nhà cùng xem vào tối thứ bảy. Nhờ vậy, mình đã yêu thích phim từ lúc đó.",
          answerKo: "저는 어릴 때부터 영화를 봤어요. 그때 아버지가 자주 영화를 빌려 오셨고 온 가족이 토요일 저녁에 함께 봤어요. 덕분에 그때부터 영화를 좋아하게 됐어요.",
          expressions: [
            ["Mình bắt đầu ... từ khi còn nhỏ.", "저는 어릴 때부터 ...을 시작했어요."],
            ["Hồi đó, ...", "그때 ..."],
            ["Nhờ vậy, ...", "덕분에 ..."]
          ],
          template: "Mình bắt đầu ___ từ khi ___. Hồi đó, ___. Nhờ vậy, mình ___.",
          followUp: {
            q: "Bạn nhớ bộ phim nào nhất?",
            a: "Mình nhớ nhất một bộ phim hoạt hình mà mình xem với bố."
          }
        },
        {
          type: "비교",
          question: "Sở thích của bạn có thay đổi không?",
          questionKo: "취미가 달라진 점이 있나요?",
          answer: "Trước đây mình thích xem phim ở rạp, nhưng bây giờ mình thích xem ở nhà hơn. Ở nhà thoải mái và rẻ hơn. Tuy nhiên, khi có phim mới hay, mình vẫn ra rạp với bạn bè.",
          answerKo: "예전에는 영화관에서 보는 것을 좋아했지만 지금은 집에서 보는 것을 더 좋아해요. 집이 편하고 더 저렴하기 때문이에요. 하지만 좋은 신작이 나오면 여전히 친구들과 영화관에 가요.",
          expressions: [
            ["Trước đây mình thích...", "예전에는 저는 ...을 좋아했어요."],
            ["Bây giờ mình thích ... hơn.", "지금은 ...을 더 좋아해요."],
            ["Tuy nhiên, ...", "하지만 ..."]
          ],
          template: "Trước đây mình thích ___, nhưng bây giờ mình thích ___ hơn. ___ thoải mái hơn. Tuy nhiên, ___.",
          followUp: {
            q: "Bạn có muốn thử một sở thích mới không?",
            a: "Có, mình muốn học chơi guitar vào năm sau."
          }
        }
      ]
    },
    {
      id: "travel",
      title: "여행",
      english: "Du lịch",
      summary: "다녀온 여행, 가고 싶은 곳, 여행 스타일을 말합니다.",
      questions: [
        {
          type: "경험",
          question: "Hãy kể về chuyến du lịch gần đây của bạn.",
          questionKo: "최근 여행에 대해 말해 주세요.",
          answer: "Mùa hè năm ngoái, mình đi đảo Jeju với gia đình. Chúng mình ở đó bốn ngày và đi biển. Chúng mình cũng thử món ăn địa phương và chụp nhiều ảnh. Thời tiết nắng đẹp nên chuyến đi rất tuyệt.",
          answerKo: "지난여름에 가족과 제주도에 갔어요. 4일 동안 머물면서 해변에 갔어요. 지역 음식도 먹어 보고 사진도 많이 찍었어요. 날씨가 맑아서 정말 멋진 여행이었어요.",
          expressions: [
            ["Mùa hè năm ngoái, mình...", "지난여름에 저는 ...했어요."],
            ["Chúng mình ở đó bốn ngày.", "우리는 거기서 4일을 보냈어요."],
            ["Chuyến đi rất tuyệt.", "여행이 정말 멋졌어요."]
          ],
          template: "Mùa hè năm ngoái, mình ___ với ___. Chúng mình ___ và ___. Chuyến đi rất ___.",
          followUp: {
            q: "Bạn thích điều gì nhất trong chuyến đi?",
            a: "Mình thích nhất là đi biển vào buổi sáng vì nước rất trong."
          }
        },
        {
          type: "계획",
          question: "Bạn dự định đi du lịch ở đâu?",
          questionKo: "앞으로 어디로 여행 갈 계획인가요?",
          answer: "Mình dự định đi Đà Nẵng ở Việt Nam vào mùa hè tới. Ở đó có biển đẹp, đồ ăn ngon và giá cả phải chăng. Mình sẽ đặt vé máy bay sớm để có giá tốt và ở đó khoảng năm ngày.",
          answerKo: "내년 여름에 베트남 다낭에 갈 계획이에요. 예쁜 바다와 맛있는 음식이 있고 물가도 저렴해요. 좋은 가격으로 예약하려고 항공권을 일찍 예매할 거고, 약 5일 동안 머물 거예요.",
          expressions: [
            ["Mình dự định...", "저는 ...할 계획이에요."],
            ["Mình sẽ đặt vé sớm.", "항공권을 일찍 예약할 거예요."],
            ["Mình hy vọng...", "저는 ...을 바라요."]
          ],
          template: "Mình dự định đi ___ vào ___. Ở đó có ___. Mình sẽ ___.",
          followUp: {
            q: "Bạn sẽ đi với ai?",
            a: "Mình sẽ đi với bạn thân của mình và chúng mình sẽ ở khách sạn gần biển."
          }
        },
        {
          type: "비교",
          question: "Bạn thích đi du lịch một mình hay với gia đình hơn?",
          questionKo: "혼자 여행하는 것과 가족과 여행하는 것 중 어느 쪽을 더 좋아해요?",
          answer: "Mình thích đi với gia đình hơn vì mình có thể chia sẻ những trải nghiệm. Tuy nhiên, đi một mình cũng thú vị vì mình tự do hơn. Vì vậy, mình chọn tùy theo chuyến đi.",
          answerKo: "저는 가족과 함께 여행하는 것을 더 좋아해요. 경험을 함께 나눌 수 있기 때문이에요. 하지만 혼자 여행하는 것도 자유로워서 재미있어요. 그래서 여행에 따라 선택해요.",
          expressions: [
            ["Mình thích ... hơn vì...", "저는 ...해서 ...을 더 좋아해요."],
            ["Mình có thể chia sẻ trải nghiệm.", "경험을 함께 나눌 수 있어요."],
            ["Mình chọn tùy theo...", "저는 ...에 따라 선택해요."]
          ],
          template: "Mình thích ___ hơn vì ___. Tuy nhiên, ___ cũng thú vị. Vì vậy, mình ___.",
          followUp: {
            q: "Bạn thường đi du lịch bao lâu một lần?",
            a: "Mình thường đi du lịch một hoặc hai lần một năm."
          }
        }
      ]
    },
    {
      id: "food",
      title: "음식",
      english: "Món ăn",
      summary: "좋아하는 음식, 외식 습관, 요리 경험을 말합니다.",
      questions: [
        {
          type: "선호",
          question: "Bạn thích món ăn nào nhất?",
          questionKo: "가장 좋아하는 음식은 무엇인가요?",
          answer: "Mình thích món ăn Hàn Quốc, đặc biệt là canh kim chi. Món đó cay và nóng nên mình thường ăn vào bữa trưa. Mình cũng thích phở và cơm rang.",
          answerKo: "저는 한국 음식, 특히 김치찌개를 좋아해요. 맵고 따뜻해서 자주 점심으로 먹어요. 쌀국수와 볶음밥도 좋아해요.",
          expressions: [
            ["Mình thích món ăn Hàn Quốc.", "저는 한국 음식을 좋아해요."],
            ["Mình thường ăn vào bữa trưa.", "저는 자주 점심으로 먹어요."],
            ["Mình cũng thích...", "저는 ...도 좋아해요."]
          ],
          template: "Mình thích ___, đặc biệt là ___. Món đó ___ nên mình thường ăn vào ___. Mình cũng thích ___.",
          followUp: {
            q: "Bạn có biết nấu món đó không?",
            a: "Mình biết nấu một phiên bản đơn giản, nhưng mẹ mình nấu ngon hơn."
          }
        },
        {
          type: "습관",
          question: "Bạn thường ăn ở nhà hay ra ngoài?",
          questionKo: "보통 집에서 먹나요, 아니면 외식하나요?",
          answer: "Vào ngày thường, mình thường nấu ăn ở nhà vì nhanh và rẻ. Cuối tuần, mình thường ra ngoài ăn với bạn bè. Mình thích thử món mới ở những nhà hàng gần nhà.",
          answerKo: "평일에는 빠르고 저렴해서 보통 집에서 요리해요. 주말에는 친구들과 외식하는 편이에요. 집 근처 식당에서 새로운 음식을 먹어 보는 것을 좋아해요.",
          expressions: [
            ["Vào ngày thường, mình...", "평일에는 저는 ...해요."],
            ["Mình thường ra ngoài ăn.", "저는 자주 외식해요."],
            ["Mình thích thử món mới.", "새로운 음식을 먹어 보는 것을 좋아해요."]
          ],
          template: "Vào ngày thường, mình thường ___ vì ___. Cuối tuần, mình thường ___. Mình thích ___.",
          followUp: {
            q: "Bạn thường đi ăn với ai?",
            a: "Mình thường đi ăn với bạn cùng lớp hoặc với gia đình."
          }
        },
        {
          type: "경험",
          question: "Bạn đã từng nấu món gì?",
          questionKo: "지금까지 어떤 요리를 해 봤나요?",
          answer: "Mình đã nấu những món đơn giản như mì Ý, trứng chiên và cơm rang. Mình học nấu ăn từ mẹ và xem video trên YouTube. Lần đầu mình nấu ăn, món ăn hơi mặn, nhưng bây giờ mình nấu tốt hơn nhiều.",
          answerKo: "저는 파스타, 계란 프라이, 볶음밥 같은 간단한 요리를 해 봤어요. 어머니께 배우고 유튜브 영상도 봐요. 처음 요리했을 때는 음식이 조금 짰지만 지금은 훨씬 잘해요.",
          expressions: [
            ["Mình đã nấu...", "저는 ...을 해 봤어요."],
            ["Mình học nấu ăn từ mẹ.", "저는 어머니께 요리를 배워요."],
            ["Bây giờ mình nấu tốt hơn.", "지금은 요리를 더 잘해요."]
          ],
          template: "Mình đã nấu ___. Mình học nấu ăn từ ___. Lần đầu ___, nhưng bây giờ ___.",
          followUp: {
            q: "Bạn muốn học nấu món gì tiếp theo?",
            a: "Mình muốn học nấu phở vì mình rất thích món Việt Nam."
          }
        }
      ]
    },
    {
      id: "shopping",
      title: "쇼핑",
      english: "Mua sắm",
      summary: "쇼핑 장소, 자주 사는 물건, 온라인과 매장 비교를 말합니다.",
      questions: [
        {
          type: "습관",
          question: "Bạn thường mua sắm ở đâu?",
          questionKo: "보통 어디서 쇼핑하나요?",
          answer: "Mình thường mua sắm trực tuyến vì nhanh và tiện. Trước khi mua, mình so sánh giá và đọc đánh giá. Với quần áo, thỉnh thoảng mình đến cửa hàng để thử.",
          answerKo: "저는 빠르고 편해서 보통 온라인에서 쇼핑해요. 사기 전에 가격을 비교하고 후기를 읽어요. 옷은 가끔 매장에 가서 입어 봐요.",
          expressions: [
            ["Mình thường mua sắm trực tuyến.", "저는 보통 온라인에서 쇼핑해요."],
            ["Mình so sánh giá.", "저는 가격을 비교해요."],
            ["Thỉnh thoảng mình đến cửa hàng.", "가끔 매장에 가요."]
          ],
          template: "Mình thường mua sắm ở ___ vì ___. Trước khi mua, mình ___. Với ___, mình ___.",
          followUp: {
            q: "Bạn thường mua sắm khi nào?",
            a: "Mình thường mua sắm vào cuối tuần hoặc khi có khuyến mãi."
          }
        },
        {
          type: "선호",
          question: "Bạn thích mua gì nhất?",
          questionKo: "무엇을 사는 것을 가장 좋아하나요?",
          answer: "Mình thích mua giày thể thao nhất. Mình có thể mang chúng khi đi học và đi chơi. Gần đây mình mua một đôi giày mới và rất hài lòng với nó.",
          answerKo: "저는 운동화 사는 것을 가장 좋아해요. 학교에 갈 때도 놀러 갈 때도 신을 수 있어요. 최근에 새 운동화를 샀는데 아주 만족해요.",
          expressions: [
            ["Mình thích mua ... nhất.", "저는 ... 사는 것을 가장 좋아해요."],
            ["Mình có thể mang chúng.", "그것들을 신을 수 있어요."],
            ["Mình rất hài lòng.", "아주 만족해요."]
          ],
          template: "Mình thích mua ___ nhất. Mình có thể ___ khi ___. Gần đây mình ___ và ___.",
          followUp: {
            q: "Bạn thường chi bao nhiêu cho giày?",
            a: "Mình thường chi khoảng năm mươi nghìn won cho một đôi giày."
          }
        },
        {
          type: "비교",
          question: "Mua sắm trực tuyến và ở cửa hàng, bạn thích cách nào hơn?",
          questionKo: "온라인 쇼핑과 매장 쇼핑 중 어느 쪽을 더 좋아해요?",
          answer: "Mình thích mua sắm trực tuyến hơn vì tiện lợi. Tuy nhiên, mua ở cửa hàng giúp mình kiểm tra sản phẩm trước. Vì vậy, mình thường mua trực tuyến nhưng vẫn đến cửa hàng khi cần.",
          answerKo: "저는 편리해서 온라인 쇼핑을 더 좋아해요. 하지만 매장에서 사면 제품을 먼저 확인할 수 있어요. 그래서 보통 온라인으로 사지만 필요할 때는 매장에 가요.",
          expressions: [
            ["Mình thích ... hơn vì...", "저는 ...해서 ...을 더 좋아해요."],
            ["Nó giúp mình kiểm tra sản phẩm.", "제품을 확인하는 데 도움이 돼요."],
            ["Mình thường ... nhưng...", "저는 보통 ...하지만 ..."]
          ],
          template: "Mình thích ___ hơn vì ___. Tuy nhiên, ___. Vì vậy, mình thường ___ nhưng ___.",
          followUp: {
            q: "Bạn có từng mua một món đồ mà mình hối hận không?",
            a: "Có, một lần mình mua áo trực tuyến nhưng kích cỡ không vừa."
          }
        }
      ]
    },
    {
      id: "media",
      title: "영화와 음악",
      english: "Phim và âm nhạc",
      summary: "좋아하는 영화 장르, 음악 듣는 습관, 최근 본 작품을 말합니다.",
      questions: [
        {
          type: "선호",
          question: "Bạn thích thể loại phim nào?",
          questionKo: "어떤 장르의 영화를 좋아하나요?",
          answer: "Mình thích phim hài và phim hành động. Phim hài làm mình vui, còn phim hành động rất hấp dẫn. Mình thường xem phim ở nhà vào cuối tuần.",
          answerKo: "저는 코미디와 액션 영화를 좋아해요. 코미디는 저를 웃게 하고 액션 영화는 흥미진진해요. 보통 주말에 집에서 영화를 봐요.",
          expressions: [
            ["Mình thích phim hài.", "저는 코미디 영화를 좋아해요."],
            ["Phim hành động rất hấp dẫn.", "액션 영화는 아주 흥미진진해요."],
            ["Mình thường xem phim ở nhà.", "저는 보통 집에서 영화를 봐요."]
          ],
          template: "Mình thích ___ và ___. ___ làm mình ___, còn ___ rất ___. Mình thường ___.",
          followUp: {
            q: "Bạn có thích phim kinh dị không?",
            a: "Không, mình không thích phim kinh dị vì mình sợ."
          }
        },
        {
          type: "습관",
          question: "Bạn thường nghe nhạc khi nào?",
          questionKo: "보통 언제 음악을 들어요?",
          answer: "Mình thường nghe nhạc khi đi bộ hoặc khi học bài. Mình thích nhạc pop và nhạc Hàn Quốc. Âm nhạc giúp mình tập trung và thư giãn.",
          answerKo: "저는 걸을 때나 공부할 때 음악을 들어요. 팝 음악과 한국 음악을 좋아해요. 음악은 집중과 휴식에 도움이 돼요.",
          expressions: [
            ["Mình thường nghe nhạc khi...", "저는 ...할 때 음악을 들어요."],
            ["Mình thích nhạc Hàn Quốc.", "저는 한국 음악을 좋아해요."],
            ["Âm nhạc giúp mình tập trung.", "음악은 집중에 도움이 돼요."]
          ],
          template: "Mình thường nghe nhạc khi ___. Mình thích ___. Âm nhạc giúp mình ___.",
          followUp: {
            q: "Bạn có ca sĩ yêu thích nào không?",
            a: "Có, mình thích một nhóm nhạc Hàn Quốc vì giọng hát của họ rất hay."
          }
        },
        {
          type: "경험",
          question: "Gần đây bạn xem bộ phim nào?",
          questionKo: "최근에 어떤 영화를 봤나요?",
          answer: "Gần đây mình xem một bộ phim Hàn Quốc về gia đình. Phim rất cảm động và diễn viên diễn rất hay. Mình đã xem lại lần thứ hai vì thích quá.",
          answerKo: "최근에 가족에 관한 한국 영화를 봤어요. 아주 감동적이었고 배우들의 연기도 좋았어요. 너무 좋아서 두 번째로 다시 봤어요.",
          expressions: [
            ["Gần đây mình xem...", "최근에 저는 ...을 봤어요."],
            ["Phim rất cảm động.", "영화가 아주 감동적이었어요."],
            ["Mình đã xem lại.", "다시 봤어요."]
          ],
          template: "Gần đây mình xem ___. Phim rất ___ và ___. Mình đã ___ vì ___.",
          followUp: {
            q: "Bạn sẽ giới thiệu bộ phim đó cho bạn bè không?",
            a: "Có, mình đã giới thiệu nó cho hai người bạn."
          }
        }
      ]
    }
  ];

  const topicById = new Map(TOPICS.map((topic) => [topic.id, topic]));
  const ttsSupported = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  let settings = loadSettings();
  let examHistory = loadHistory();
  let exam = null;
  let statusTimer = null;
  let activeSpeakButton = null;
  let recognition = null;
  let recognizing = false;
  let recognitionBase = "";
  let recognitionFinal = "";
  let recognitionInterim = "";
  let recognitionError = "";
  let sentenceCards = [];
  let sentenceIndex = 0;
  let sentenceScope = "selected";
  let sentenceAutoTimer = null;
  const SENTENCE_AUTO_MS = 8000;

  const escapeHtml = window.SAPCommon.escapeHtml;

  function shuffle(items) {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  }

  function wordList(value) {
    return (String(value).toLowerCase().match(/[\p{Script=Latin}]+/gu) || []);
  }

  function contentWords(value) {
    return wordList(value).filter((word) => !STOP_WORDS.has(word));
  }

  function sentenceUnits(value) {
    const actual = String(value).split(/[.!?]+|\n+/).map((part) => part.trim()).filter(Boolean).length;
    const estimated = Math.min(6, Math.max(1, Math.round(wordList(value).length / 15)));
    return Math.max(actual, estimated);
  }

  function foundPhrases(text, phrases) {
    const lower = String(text).toLowerCase();
    return phrases.filter((phrase) => {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^\\p{L}])${escaped}(?=[^\\p{L}]|$)`, "u").test(lower);
    });
  }

  function loadSettings() {
    const fallback = { topics: DEFAULT_TOPICS, examMode: "mixed", answerMode: "write" };
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (!saved || typeof saved !== "object") return fallback;
      const topics = Array.isArray(saved.topics)
        ? [...new Set(saved.topics.filter((id) => id !== "self" && topicById.has(id)))].slice(0, MAX_TOPICS)
        : DEFAULT_TOPICS;
      return {
        topics: topics.length ? topics : DEFAULT_TOPICS,
        examMode: EXAM_MODES[saved.examMode] ? saved.examMode : "mixed",
        answerMode: saved.answerMode === "speak" || saved.answerMode === "write" ? saved.answerMode : "write"
      };
    } catch {
      return fallback;
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {}
  }

  function loadHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (!Array.isArray(saved)) return [];
      return saved.filter((record) => record && typeof record.averageScore === "number").slice(0, 30);
    } catch {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(examHistory.slice(0, 30)));
    } catch {
      setStatus("브라우저에 응시 기록을 저장하지 못했습니다.");
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
  }

  function gradeForScore(score) {
    return LEVELS.find((level) => score >= level.min) || LEVELS[LEVELS.length - 1];
  }

  function setStatus(message) {
    const element = document.getElementById("vietnamese-status");
    if (!element) return;
    element.textContent = message;
    clearTimeout(statusTimer);
    if (message) statusTimer = setTimeout(() => { element.textContent = ""; }, 4500);
  }

  function updateOverview() {
    const latest = examHistory[0];
    const grade = document.getElementById("latest-grade");
    const score = document.getElementById("latest-score");
    const count = document.getElementById("history-count");
    const date = document.getElementById("latest-date");
    if (grade) grade.textContent = latest ? latest.averageGrade : "—";
    if (score) score.textContent = latest ? `${latest.averageScore}점` : "—";
    if (count) count.textContent = `${examHistory.length}회`;
    if (date) {
      date.textContent = latest
        ? `${formatDate(latest.date)} · ${EXAM_MODES[latest.mode]?.short || "혼합"} · ${latest.answerMode === "speak" ? "Speak" : "Write"}`
        : "아직 응시 기록이 없습니다.";
    }
    renderHistory();
  }

  function renderHistory() {
    const container = document.getElementById("history-list");
    if (!container) return;
    if (!examHistory.length) {
      container.innerHTML = '<p class="history-empty">시험을 마치면 최근 기록과 문항별 점수가 여기에 쌓입니다.</p>';
      return;
    }
    const rows = examHistory.slice(0, 5).map((record) => {
      const results = Array.isArray(record.results) ? record.results : [];
      const weak = results.reduce((min, item) => (!min || item.score < min.score ? item : min), null);
      const mode = EXAM_MODES[record.mode]?.short || "혼합";
      const answerMode = record.answerMode === "speak" ? "Speak" : "Write";
      const details = results.length
        ? results.map((item, index) => `<div class="history-detail-row"><span>Q${index + 1} · ${escapeHtml(item.topicTitle || "주제")}</span><em>${escapeHtml(item.score)}점 · ${escapeHtml(item.grade || "")}</em></div>`).join("")
        : "<p>문항별 기록이 없습니다.</p>";
      return `<details class="history-row">
        <summary>
          <span class="history-date">${escapeHtml(formatDate(record.date) || "날짜 없음")}</span>
          <span class="history-result">${escapeHtml(record.averageGrade || "?")} · ${escapeHtml(record.averageScore)}점</span>
          <span class="history-mode">${escapeHtml(mode)} · ${answerMode}</span>
          ${weak ? `<span class="history-weak">복습 추천: ${escapeHtml(weak.topicTitle || "주제")} ${escapeHtml(weak.score)}점</span>` : ""}
        </summary>
        <div class="history-detail">${details}</div>
      </details>`;
    }).join("");
    const more = examHistory.length > 5
      ? `<p class="history-more">최근 5회만 표시합니다. 총 ${examHistory.length}회 기록이 저장되어 있습니다.</p>`
      : "";
    container.innerHTML = rows + more;
  }

  function renderTopicChoices() {
    const container = document.getElementById("topic-choices");
    if (!container) return;
    container.innerHTML = TOPICS.filter((topic) => topic.id !== "self").map((topic, index) => {
      const active = settings.topics.includes(topic.id);
      return `<button type="button" class="choice-chip${active ? " is-active" : ""}" data-topic-choice="${topic.id}" aria-pressed="${active}">
        <span class="choice-code">${String(index + 1).padStart(2, "0")}</span>
        <span><strong>${escapeHtml(topic.title)}</strong><small>${escapeHtml(topic.english)}</small></span>
      </button>`;
    }).join("");
  }

  function renderModeButtons() {
    document.querySelectorAll("[data-exam-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.examMode === settings.examMode));
    });
    document.querySelectorAll("[data-answer-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.answerMode === settings.answerMode));
      if (button.dataset.answerMode === "speak") {
        button.disabled = !SpeechRecognitionCtor;
        button.title = SpeechRecognitionCtor ? "" : "이 브라우저는 말하기 인식을 지원하지 않습니다.";
      }
    });
    const speechNote = document.getElementById("speech-note");
    if (speechNote && !SpeechRecognitionCtor) {
      speechNote.textContent = "이 브라우저는 Speak 모드를 지원하지 않아 Write 모드로 시작합니다. Chrome 또는 Edge에서 말하기를 사용할 수 있습니다.";
    }
  }

  function planText() {
    if (settings.examMode === "related") return "자기소개 1 + 선택 주제 5문항";
    if (settings.examMode === "unexpected") return "자기소개 1 + 돌발 주제 5문항";
    return "자기소개 1 + 관련 주제 3 + 돌발 주제 2";
  }

  function updateSetupSummary() {
    const count = settings.topics.length;
    const selectionCount = document.getElementById("selection-count");
    const plan = document.getElementById("exam-plan");
    const start = document.getElementById("start-exam");
    if (selectionCount) selectionCount.textContent = `${count}/${MAX_TOPICS} 선택`;
    if (plan) plan.textContent = `${planText()} · ${settings.answerMode === "speak" ? "Speak" : "Write"}로 응시`;
    if (start) start.disabled = count < MIN_TOPICS;
  }

  function renderSetup() {
    renderTopicChoices();
    renderModeButtons();
    updateSetupSummary();
  }

  function makeQuestion(topic, question, questionIndex, origin) {
    return {
      ...question,
      topicId: topic.id,
      topicTitle: topic.title,
      topicEnglish: topic.english,
      questionIndex,
      origin
    };
  }

  function takeQuestions(topics, count, origin, used, output) {
    if (count <= 0 || !topics.length) return;
    const target = output.length + count;
    const queues = shuffle(topics).map((topic) => ({
      topic,
      items: shuffle(topic.questions.map((question, index) => ({ question, index })))
    }));
    while (output.length < target) {
      let added = false;
      for (const queue of queues) {
        if (output.length >= target) break;
        let item = null;
        while (queue.items.length) {
          const candidate = queue.items.shift();
          if (!used.has(`${queue.topic.id}:${candidate.index}`)) {
            item = candidate;
            break;
          }
        }
        if (!item) continue;
        used.add(`${queue.topic.id}:${item.index}`);
        output.push(makeQuestion(queue.topic, item.question, item.index, origin));
        added = true;
      }
      if (!added) break;
    }
  }

  function buildExam() {
    const selectedIds = new Set(settings.topics);
    const selected = TOPICS.filter((topic) => topic.id !== "self" && selectedIds.has(topic.id));
    const unselected = TOPICS.filter((topic) => topic.id !== "self" && !selectedIds.has(topic.id));
    const selfTopic = topicById.get("self");
    const used = new Set(["self:0"]);
    const questions = [makeQuestion(selfTopic, selfTopic.questions[0], 0, "기본")];
    const relatedCount = settings.examMode === "unexpected" ? 0 : settings.examMode === "related" ? 5 : 3;
    const unexpectedCount = QUESTION_COUNT - 1 - relatedCount;
    takeQuestions(selected, relatedCount, "관련", used, questions);
    takeQuestions(unselected, unexpectedCount, "돌발", used, questions);
    if (questions.length < QUESTION_COUNT) {
      takeQuestions(TOPICS.filter((topic) => topic.id !== "self"), QUESTION_COUNT - questions.length, "돌발", used, questions);
    }
    return { questions, index: 0, results: [], startedAt: new Date().toISOString() };
  }

  function currentQuestion() {
    return exam?.questions[exam.index] || null;
  }

  function renderQuestion() {
    const question = currentQuestion();
    if (!question) return;
    stopRecognition(true);
    stopSpeech();
    const progressLabel = document.getElementById("exam-progress-label");
    const progressFill = document.getElementById("exam-progress-fill");
    const progressTrack = document.querySelector(".exam-top .progress-track");
    const origin = document.getElementById("question-origin");
    const topic = document.getElementById("question-topic");
    const type = document.getElementById("question-type");
    const text = document.getElementById("question-text");
    const korean = document.getElementById("question-ko");
    const modeLabel = document.getElementById("answer-mode-label");
    const guide = document.getElementById("answer-guide");
    const speakControls = document.getElementById("speak-controls");
    const input = document.getElementById("answer-input");
    const evaluation = document.getElementById("evaluation");
    const speakQuestion = document.getElementById("speak-question");
    if (progressLabel) progressLabel.textContent = `Q${exam.index + 1} / ${exam.questions.length}`;
    if (progressFill) progressFill.style.width = `${((exam.index + 1) / exam.questions.length) * 100}%`;
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(exam.index + 1));
    if (origin) {
      origin.textContent = question.origin;
      origin.dataset.origin = question.origin;
    }
    if (topic) topic.textContent = `${question.topicTitle} · ${question.topicEnglish}`;
    if (type) type.textContent = question.type;
    if (text) text.textContent = question.question;
    if (korean) korean.textContent = question.questionKo;
    if (modeLabel) modeLabel.textContent = settings.answerMode === "speak" ? "SPEAK" : "WRITE";
    if (guide) {
      guide.textContent = settings.answerMode === "speak"
        ? "말하기 시작을 누르고 베트남어로 답하세요. 인식된 문장은 제출 전에 직접 수정할 수 있습니다."
        : "질문을 읽고 베트남어로 3~5문장을 입력하세요. 이유나 예시를 함께 넣으면 좋습니다.";
    }
    if (input) {
      input.value = "";
      input.disabled = false;
    }
    if (evaluation) {
      evaluation.hidden = true;
      evaluation.innerHTML = "";
    }
    if (speakControls) speakControls.hidden = settings.answerMode !== "speak";
    if (speakQuestion) {
      speakQuestion.disabled = !ttsSupported;
      speakQuestion.textContent = "질문 듣기";
      speakQuestion.setAttribute("aria-pressed", "false");
    }
    const submit = document.getElementById("submit-answer");
    if (submit) submit.disabled = false;
    const answerStatus = document.getElementById("answer-status");
    if (answerStatus) answerStatus.textContent = "";
    setSpeakStatus(settings.answerMode === "speak"
      ? (SpeechRecognitionCtor ? "말하기 버튼을 눌러 답변을 시작하세요." : "이 브라우저는 말하기 인식을 지원하지 않습니다.")
      : "", "");
    updateAnswerCount();
    document.getElementById("speak-toggle")?.removeAttribute("disabled");
    if (settings.answerMode === "speak" && !SpeechRecognitionCtor) {
      const toggle = document.getElementById("speak-toggle");
      if (toggle) toggle.disabled = true;
    }
  }

  function updateAnswerCount() {
    const input = document.getElementById("answer-input");
    const count = document.getElementById("answer-count");
    if (count) count.textContent = String(wordList(input?.value || "").length);
  }

  function explainRelevance(question, text) {
    const topicWords = TOPIC_META[question.topicId]?.keywords || [];
    const questionWords = wordList(question.question).filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
    const keys = [...new Set([...topicWords, ...questionWords])];
    const lower = String(text).toLowerCase();
    const wordSet = new Set(wordList(text));
    const hits = keys.filter((key) => key.includes(" ") ? lower.includes(key) : wordSet.has(key));
    return { keys, hits };
  }

  function sanitizeUserSentence(value) {
    let text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    text = text.charAt(0).toUpperCase() + text.slice(1);
    if (!/[.!?]$/.test(text)) text += ".";
    return text;
  }

  function answerSentences(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return [];
    const parts = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text];
    return parts.map(sanitizeUserSentence).filter(Boolean);
  }

  function supportFor(question) {
    return TYPE_SUPPORT[question.type] || TOPIC_SUPPORT[question.topicId] || TOPIC_SUPPORT.self;
  }

  function supportSentence(key, question, text) {
    const support = supportFor(question);
    const candidate = support[key];
    const candidateWords = wordList(candidate);
    const userWords = new Set(wordList(text));
    const overlap = candidateWords.filter((word) => userWords.has(word)).length;
    return {
      text: candidate,
      ratio: candidateWords.length ? overlap / candidateWords.length : 0
    };
  }

  function buildTailoredAnswer(text, question) {
    const userSentences = answerSentences(text);
    const normalized = userSentences.join(" ");
    const fallbackSupport = supportFor(question);
    const notes = [];
    if (!userSentences.length) {
      notes.push("작성한 답변이 없어 주제에 맞는 기본 모범답안으로 구성했어요.");
    }

    const coverage = {
      reason: REASON_MARKERS.test(normalized),
      example: EXAMPLE_MARKERS.test(normalized),
      closing: CLOSING_MARKERS.test(normalized)
    };
    const labels = {
      reason: "이유를 설명하는 문장이 없어 이유를 덧붙였어요.",
      example: "구체적인 예시가 부족해 일상 예시 문장을 추가했어요.",
      closing: "답변을 마무리하는 문장이 없어 짧은 마무리 문장을 추가했어요."
    };

    const kept = userSentences.slice(0, 3);
    if (userSentences.length > 3) {
      notes.push("답변이 " + userSentences.length + "문장으로 길어 핵심 " + kept.length + "문장만 남기고 정리했어요.");
    }

    const additions = [];
    ["reason", "example", "closing"].forEach((key) => {
      if (coverage[key]) return;
      const candidate = supportSentence(key, question, normalized);
      if (candidate.ratio < 0.55) {
        additions.push(candidate.text);
        notes.push(labels[key]);
      }
    });

    const all = [...kept, ...additions];
    if (!all.length) all.push(fallbackSupport.reason);
    const answer = sanitizeUserSentence(all.join(" "));
    if (!notes.length) {
      if (coverage.reason && coverage.example && coverage.closing) {
        notes.push("이유·예시·마무리가 모두 들어 있어 사용자 문장을 중심으로 구성했어요.");
      } else {
        notes.push("이미 비슷한 표현이 있어 중복되는 보완 문장은 추가하지 않았어요.");
      }
    }
    return { answer, notes };
  }

  function evaluateAnswer(text, question) {
    const words = wordList(text);
    const content = contentWords(text);
    const uniqueContent = new Set(content);
    const units = sentenceUnits(text);
    const connectors = foundPhrases(text, CONNECTORS);
    const complex = foundPhrases(text, COMPLEX_MARKERS);
    const relevance = explainRelevance(question, text);
    const ratio = content.length ? uniqueContent.size / content.length : 0;

    let lengthScore = 0;
    if (words.length >= 40 && words.length <= 95) lengthScore = 25;
    else if (words.length > 95 && words.length <= 120) lengthScore = 20;
    else if (words.length > 120) lengthScore = 15;
    else if (words.length >= 30) lengthScore = 18;
    else if (words.length >= 20) lengthScore = 13;
    else if (words.length >= 10) lengthScore = 8;
    else if (words.length > 0) lengthScore = 3;

    let structureScore = units >= 5 ? 12 : units === 4 ? 11 : units === 3 ? 9 : units === 2 ? 5 : 2;
    if (complex.length >= 3) structureScore += 8;
    else if (complex.length === 2) structureScore += 6;
    else if (complex.length === 1) structureScore += 4;
    structureScore = Math.min(20, structureScore);

    let vocabScore = 1;
    if (uniqueContent.size >= 35 && ratio >= 0.55) vocabScore = 20;
    else if (uniqueContent.size >= 28 && ratio >= 0.5) vocabScore = 18;
    else if (uniqueContent.size >= 20 && ratio >= 0.45) vocabScore = 15;
    else if (uniqueContent.size >= 14) vocabScore = 11;
    else if (uniqueContent.size >= 9) vocabScore = 7;
    else if (uniqueContent.size >= 5) vocabScore = 4;

    const connectorScore = connectors.length >= 4 ? 20 : connectors.length === 3 ? 17 : connectors.length === 2 ? 13 : connectors.length === 1 ? 8 : 0;
    const relevanceScore = relevance.hits.length >= 4 ? 15 : relevance.hits.length === 3 ? 13 : relevance.hits.length === 2 ? 10 : relevance.hits.length === 1 ? 6 : 1;
    const total = lengthScore + structureScore + vocabScore + connectorScore + relevanceScore;
    const level = gradeForScore(total);
    const feedback = [];

    if (words.length < 30) feedback.push("답변이 짧습니다. 이유나 예시를 한 문장 더 넣어 3~5문장으로 늘려 보세요.");
    else if (words.length > 100) feedback.push("답변이 깁니다. 핵심 답변을 먼저 말하고 세부 내용은 1~2문장으로 줄여 보세요.");
    if (units < 3) feedback.push("문장이 1~2개에 머물렀습니다. 도입, 이유, 예시로 문장을 나눠 보세요.");
    if (!connectors.length) feedback.push("vì, ví dụ, cũng 같은 연결어를 넣으면 답변의 흐름이 좋아집니다.");
    if (ratio < 0.45 && content.length > 8) feedback.push("같은 단어가 반복됩니다. 비슷한 표현이나 구체적인 형용사를 바꿔 보세요.");
    if (!relevance.hits.length) feedback.push("질문의 주제와 연결되는 단어를 답변에 포함해 보세요.");
    if (!complex.length && words.length >= 25) feedback.push("khi, nếu, vì 같은 표현으로 문장을 조금 더 확장해 보세요.");
    if (!feedback.length) feedback.push("분량, 문장 구조, 연결어, 주제 적합도가 고르게 갖춰진 답변입니다.");
    if (total < 55) feedback.push("모범답안을 소리 내어 읽은 뒤, 같은 질문에 다시 답해 보세요.");

    return {
      score: total,
      grade: level.grade,
      gradeDesc: level.desc,
      feedback: feedback.slice(0, 5),
      words: words.length,
      sentences: units,
      connectors: connectors.length,
      relevanceHits: relevance.hits.length,
      relevanceEmphasis: relevance.hits.slice(0, 4),
      breakdown: [
        { label: "분량", score: lengthScore, max: 25 },
        { label: "문장 구성", score: structureScore, max: 20 },
        { label: "어휘 다양성", score: vocabScore, max: 20 },
        { label: "연결어", score: connectorScore, max: 20 },
        { label: "주제 적합도", score: relevanceScore, max: 15 }
      ]
    };
  }

  function renderEvaluation(question) {
    const container = document.getElementById("evaluation");
    const result = exam?.results[exam.index];
    if (!container || !result) return;
    const last = exam.index === exam.questions.length - 1;
    const tailored = result.tailoredAnswer
      ? { answer: result.tailoredAnswer, notes: result.tailoredNotes || [] }
      : buildTailoredAnswer(result.answer || "", question);
    const bars = result.breakdown.map((item) => `<div class="score-bar">
      <span>${item.label}</span>
      <span class="score-bar-track"><span class="score-bar-fill" style="width:${Math.round((item.score / item.max) * 100)}%"></span></span>
      <em>${item.score}/${item.max}</em>
    </div>`).join("");
    const expressions = question.expressions.map(([english, korean]) => `<li>${escapeHtml(english)}<span>${escapeHtml(korean)}</span></li>`).join("");
    container.innerHTML = `<section class="grade-hero">
      <div><span>예상 등급</span><h3>${escapeHtml(result.grade)}</h3><p>${escapeHtml(result.gradeDesc)}</p></div>
      <div class="grade-score"><strong>${result.score}</strong><small>/100</small></div>
    </section>
    <p class="grade-disclaimer">문장 길이·구조·연결어·주제 적합도를 바탕으로 한 학습용 추정입니다.</p>
    <section class="tailored-answer">
      <div class="tailored-head">
        <span class="tailored-badge">PERSONALIZED</span>
        <h3>내 답변 맞춤 보완</h3>
      </div>
      <p class="tailored-intro">내가 쓴 핵심 문장은 살리고, 빠진 이유·예시·마무리를 보완했어요. 문법 교정이 아니라 내용 보완용 답안입니다.</p>
      <p class="tailored-en" lang="vi">${escapeHtml(tailored.answer)}</p>
      <ul class="tailored-notes">${tailored.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>
      <div class="model-tools">
        <button type="button" class="vietnamese-button vietnamese-ghost" data-speak-tailored data-speak-label="맞춤답안 듣기"${ttsSupported ? "" : " disabled"}>맞춤답안 듣기</button>
      </div>
    </section>
    <div class="score-bars">${bars}</div>
    <ul class="feedback-list">${result.feedback.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
    <details class="model-answer">
      <summary>기본 모범답안 보기</summary>
      <p class="model-en" lang="vi">${escapeHtml(question.answer)}</p>
      <p class="model-ko">${escapeHtml(question.answerKo)}</p>
      <div class="model-tools">
        <button type="button" class="vietnamese-button vietnamese-ghost" data-speak-model data-speak-label="모범답안 듣기"${ttsSupported ? "" : " disabled"}>모범답안 듣기</button>
        <button type="button" class="vietnamese-button vietnamese-ghost" data-open-script="${question.topicId}">주제 스크립트 보기</button>
      </div>
      <ul class="expression-list">${expressions}</ul>
      <div class="template-box"><strong>답변 템플릿</strong>${escapeHtml(question.template)}</div>
      <details class="followup">
        <summary>예상 꼬리질문</summary>
        <p>${escapeHtml(question.followUp.q)}</p>
        <p class="answer-ko">${escapeHtml(question.followUp.a)}</p>
      </details>
    </details>
    <div class="summary-actions">
      <button type="button" class="vietnamese-button" data-next-question>${last ? "결과 보기" : "다음 질문"}</button>
    </div>`;
    container.hidden = false;
    container.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function submitAnswer() {
    const input = document.getElementById("answer-input");
    const status = document.getElementById("answer-status");
    const question = currentQuestion();
    if (!input || !question) return;
    const answer = input.value.trim();
    if (!answer) {
      if (status) status.textContent = "답변을 입력하거나 말한 뒤 제출해 주세요.";
      return;
    }
    if (/[가-힣]/.test(answer)) {
      if (status) status.textContent = "베트남어로 답변해 주세요. 한글은 채점에 반영되지 않습니다.";
      return;
    }
    stopRecognition(true);
    stopSpeech();
    const result = evaluateAnswer(answer, question);
    const tailored = buildTailoredAnswer(answer, question);
    exam.results[exam.index] = {
      ...result,
      answer,
      tailoredAnswer: tailored.answer,
      tailoredNotes: tailored.notes,
      question: question.question,
      topicId: question.topicId,
      topicTitle: question.topicTitle,
      origin: question.origin
    };
    const missions = window.SapMissions;
    if (missions) missions.record("answer", question.question);
    if (input) input.disabled = true;
    const submit = document.getElementById("submit-answer");
    if (submit) submit.disabled = true;
    const toggle = document.getElementById("speak-toggle");
    if (toggle) toggle.disabled = true;
    if (status) status.textContent = "채점이 완료되었습니다. 맞춤 모범답안과 비교해 보세요.";
    renderEvaluation(question);
  }

  function nextQuestion() {
    if (!exam) return;
    if (exam.index >= exam.questions.length - 1) {
      finishExam();
      return;
    }
    exam.index += 1;
    const evaluation = document.getElementById("evaluation");
    if (evaluation) {
      evaluation.hidden = true;
      evaluation.innerHTML = "";
    }
    renderQuestion();
    document.getElementById("exam-run")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function finishExam() {
    const results = exam.results.filter(Boolean);
    const average = Math.round(results.reduce((sum, result) => sum + result.score, 0) / Math.max(1, results.length));
    const averageGrade = gradeForScore(average).grade;
    const record = {
      date: new Date().toISOString(),
      averageScore: average,
      averageGrade,
      mode: settings.examMode,
      answerMode: settings.answerMode,
      topics: [...settings.topics],
      results: results.map((result) => ({
        question: result.question,
        topicTitle: result.topicTitle,
        origin: result.origin,
        score: result.score,
        grade: result.grade
      }))
    };
    examHistory.unshift(record);
    examHistory = examHistory.slice(0, 30);
    saveHistory();
    const missions = window.SapMissions;
    if (missions) missions.record("exam", "exam");
    updateOverview();
    const container = document.getElementById("exam-summary");
    const run = document.getElementById("exam-run");
    const setup = document.getElementById("exam-setup");
    if (run) run.hidden = true;
    if (setup) setup.hidden = true;
    if (!container) return;
    container.innerHTML = `<section class="summary-hero">
      <span class="exam-badge">EXAM COMPLETE</span>
      <h2>평균 ${escapeHtml(averageGrade)} · ${average}점</h2>
      <p>${escapeHtml(EXAM_MODES[settings.examMode]?.label || "혼합")} · ${settings.answerMode === "speak" ? "Speak" : "Write"} · ${formatDate(record.date)}</p>
    </section>
    <div class="summary-rows">${results.map((result, index) => `<div class="summary-row">
      <strong>Q${index + 1} · ${escapeHtml(result.topicTitle)}</strong>
      <span>${escapeHtml(result.origin)}</span>
      <em>${result.score}점 · ${escapeHtml(result.grade)}</em>
    </div>`).join("")}</div>
    <div class="summary-actions">
      <button type="button" class="vietnamese-button" data-retry-exam>같은 설정으로 다시 응시</button>
      <button type="button" class="vietnamese-button vietnamese-ghost" data-edit-settings>시험 설정 변경</button>
    </div>`;
    container.hidden = false;
    container.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderScripts() {
    const list = document.getElementById("script-list");
    if (!list) return;
    const selected = new Set(settings.topics);
    const ordered = [
      ...TOPICS.filter((topic) => topic.id === "self"),
      ...TOPICS.filter((topic) => topic.id !== "self" && selected.has(topic.id)),
      ...TOPICS.filter((topic) => topic.id !== "self" && !selected.has(topic.id))
    ];
    const firstSelected = ordered.find((topic) => topic.id !== "self" && selected.has(topic.id))?.id;
    list.innerHTML = ordered.map((topic, index) => {
      const meta = TOPIC_META[topic.id];
      const isRequired = topic.id === "self";
      const isSelected = !isRequired && selected.has(topic.id);
      const expressions = topic.questions[0].expressions.map(([english, korean]) => `<li>${escapeHtml(english)}<span>${escapeHtml(korean)}</span></li>`).join("");
      const questions = topic.questions.map((question) => `<li>${escapeHtml(question.question)}<span>${escapeHtml(question.questionKo)}</span></li>`).join("");
      return `<details class="card script-card" id="topic-${topic.id}"${topic.id === firstSelected ? " open" : ""}>
        <summary>
          <span class="topic-index">${String(index + 1).padStart(2, "0")}</span>
          <span class="topic-summary-text">
            <strong class="topic-title">${escapeHtml(topic.title)}<span class="script-badge${isRequired ? " is-required" : isSelected ? " is-selected" : ""}">${isRequired ? "고정" : isSelected ? "내 선택" : "돌발 대비"}</span></strong>
            <span class="topic-desc">${escapeHtml(topic.english)} · ${escapeHtml(topic.summary)}</span>
          </span>
        </summary>
        <div class="script-body">
          <p class="script-en" lang="vi">${escapeHtml(meta.script.full)}</p>
          <p class="script-ko">${escapeHtml(meta.script.ko)}</p>
          <div class="script-actions">
            <button type="button" class="vietnamese-button vietnamese-ghost" data-script-speak="${topic.id}" data-speak-label="스크립트 듣기"${ttsSupported ? "" : " disabled"}>스크립트 듣기</button>
          </div>
          <ul class="expression-list">${expressions}</ul>
          <details class="script-questions">
            <summary>이 스크립트로 답할 수 있는 질문 ${topic.questions.length}개</summary>
            <ul>${questions}</ul>
          </details>
        </div>
      </details>`;
    }).join("");
  }

  function openScript(id, updateHash = true) {
    activateTab("scripts", false);
    const section = document.getElementById(`topic-${id}`);
    if (!section) return;
    section.open = true;
    if (updateHash) window.history.replaceState(null, "", `#topic-${id}`);
    section.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function buildSentenceCards() {
    const ids = sentenceScope === "all"
      ? TOPICS.map((topic) => topic.id)
      : ["self", ...settings.topics.filter((id) => id !== "self")];
    const ordered = [...new Set(ids)].map((id) => topicById.get(id)).filter(Boolean);
    return ordered.flatMap((topic) => {
      const meta = TOPIC_META[topic.id];
      if (!meta) return [];
      const english = meta.script.full.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
      const korean = meta.script.ko.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [];
      return english.map((text, index) => ({
        topicId: topic.id,
        topicTitle: topic.title,
        english: text.trim(),
        korean: (korean[index] || "").trim()
      })).filter((card) => card.english);
    });
  }

  function syncSentenceAutoButton() {
    const button = document.querySelector("[data-sentence-auto]");
    if (!button) return;
    const active = Boolean(sentenceAutoTimer);
    button.setAttribute("aria-pressed", String(active));
    button.textContent = active ? "자동 넘김 중지" : "자동 넘김 · 8초";
  }

  function renderSentenceCard() {
    const card = sentenceCards[sentenceIndex];
    const topic = document.getElementById("sentence-topic");
    const english = document.getElementById("sentence-en");
    const korean = document.getElementById("sentence-ko");
    const progress = document.getElementById("sentence-progress");
    const count = document.getElementById("sentence-count");
    const hasCard = Boolean(card);
    if (topic) topic.textContent = card?.topicTitle || "";
    if (english) english.textContent = card?.english || "표시할 문장이 없습니다.";
    if (korean) korean.textContent = card?.korean || "";
    if (progress) progress.textContent = hasCard ? `${sentenceIndex + 1} / ${sentenceCards.length}` : "0 / 0";
    if (count) count.textContent = `${sentenceCards.length}문장`;
    document.querySelectorAll("[data-sentence-scope]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.sentenceScope === sentenceScope));
    });
    document.querySelectorAll("[data-sentence-nav]").forEach((button) => {
      button.disabled = !hasCard;
    });
    const speakButton = document.querySelector("[data-sentence-speak]");
    if (speakButton) speakButton.disabled = !hasCard || !ttsSupported;
    const shuffleButton = document.querySelector("[data-sentence-shuffle]");
    if (shuffleButton) shuffleButton.disabled = !hasCard;
    syncSentenceAutoButton();
  }

  function rebuildSentenceCards(reset = true) {
    sentenceCards = buildSentenceCards();
    if (reset) sentenceIndex = 0;
    if (sentenceCards.length) {
      sentenceIndex = ((sentenceIndex % sentenceCards.length) + sentenceCards.length) % sentenceCards.length;
    } else {
      sentenceIndex = 0;
    }
    renderSentenceCard();
  }

  function stepSentence(delta) {
    if (!sentenceCards.length) return;
    stopSpeech();
    sentenceIndex = ((sentenceIndex + delta) % sentenceCards.length + sentenceCards.length) % sentenceCards.length;
    renderSentenceCard();
    const missions = window.SapMissions;
    const card = sentenceCards[sentenceIndex];
    if (missions && card) missions.record("read", card.english);
  }

  function stopSentenceAuto() {
    if (sentenceAutoTimer) clearInterval(sentenceAutoTimer);
    sentenceAutoTimer = null;
    syncSentenceAutoButton();
  }

  function startSentenceAuto() {
    stopSentenceAuto();
    if (!sentenceCards.length) return;
    sentenceAutoTimer = setInterval(() => stepSentence(1), SENTENCE_AUTO_MS);
    syncSentenceAutoButton();
  }

  function toggleSentenceAuto() {
    if (sentenceAutoTimer) stopSentenceAuto();
    else startSentenceAuto();
  }

  function setSentenceScope(scope) {
    const next = scope === "all" ? "all" : "selected";
    if (next === sentenceScope) return;
    sentenceScope = next;
    stopSentenceAuto();
    rebuildSentenceCards(true);
  }

  function shuffleSentenceCards() {
    if (!sentenceCards.length) return;
    stopSpeech();
    for (let index = sentenceCards.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [sentenceCards[index], sentenceCards[swap]] = [sentenceCards[swap], sentenceCards[index]];
    }
    sentenceIndex = 0;
    renderSentenceCard();
  }

  function setSpeakStatus(message, state) {
    const status = document.getElementById("speak-status");
    if (!status) return;
    status.textContent = message;
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  }

  function setRecognitionUi(active) {
    const toggle = document.getElementById("speak-toggle");
    if (!toggle) return;
    toggle.textContent = active ? "말하기 중지" : "말하기 시작";
    toggle.setAttribute("aria-pressed", String(active));
    toggle.disabled = false;
    if (active) setSpeakStatus("듣는 중... 베트남어로 답해 보세요.", "recording");
  }

  function combineTranscript(...parts) {
    return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }

  function startRecognition() {
    if (!SpeechRecognitionCtor) {
      setSpeakStatus("이 브라우저는 말하기 인식을 지원하지 않습니다. Write 모드로 답해 주세요.");
      return;
    }
    if (recognizing || recognition) return;
    const input = document.getElementById("answer-input");
    if (!input) return;
    recognitionError = "";
    recognitionBase = input.value.trim();
    recognitionFinal = "";
    recognitionInterim = "";
    try {
      recognition = new SpeechRecognitionCtor();
      recognition.lang = "vi-VN";
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.onstart = () => {
        recognizing = true;
        setRecognitionUi(true);
      };
      recognition.onresult = (event) => {
        recognitionInterim = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const transcript = event.results[index][0].transcript;
          if (event.results[index].isFinal) recognitionFinal = combineTranscript(recognitionFinal, transcript);
          else recognitionInterim = combineTranscript(recognitionInterim, transcript);
        }
        input.value = combineTranscript(recognitionBase, recognitionFinal, recognitionInterim);
        updateAnswerCount();
      };
      recognition.onerror = (event) => {
        recognitionError = event.error === "not-allowed"
          ? "마이크 권한을 허용해야 말하기 모드를 사용할 수 있습니다."
          : event.error === "no-speech"
            ? "음성이 감지되지 않았습니다. 다시 시도해 주세요."
            : "음성 인식 중 문제가 발생했습니다. Write 모드로 답해도 됩니다.";
      };
      recognition.onend = () => {
        recognition = null;
        recognizing = false;
        input.value = combineTranscript(recognitionBase, recognitionFinal || recognitionInterim);
        updateAnswerCount();
        setRecognitionUi(false);
        if (recognitionError) {
          setSpeakStatus(recognitionError);
          return;
        }
        setSpeakStatus(input.value.trim()
          ? "말한 내용을 확인하고 제출 전에 수정하세요."
          : "인식된 문장이 없습니다. 다시 시도하거나 직접 입력하세요.");
      };
      recognition.start();
      setRecognitionUi(true);
    } catch {
      recognition = null;
      recognizing = false;
      setRecognitionUi(false);
      setSpeakStatus("말하기를 시작하지 못했습니다. Write 모드로 답해 주세요.");
    }
  }

  function stopRecognition(discard = false) {
    if (!recognition) return;
    if (discard) {
      const current = recognition;
      current.onresult = null;
      current.onend = null;
      current.onerror = null;
      try { current.abort(); } catch {}
      recognition = null;
      recognizing = false;
      setRecognitionUi(false);
      return;
    }
    try {
      recognition.stop();
      setSpeakStatus("음성 인식을 마무리하는 중...");
    } catch {
      recognition = null;
      recognizing = false;
      setRecognitionUi(false);
    }
  }

  function resetSpeakButton(button) {
    if (!button) return;
    button.textContent = button.dataset.speakLabel || "듣기";
    button.setAttribute("aria-pressed", "false");
  }

  function stopSpeech() {
    if (activeSpeakButton) resetSpeakButton(activeSpeakButton);
    activeSpeakButton = null;
    if (ttsSupported) window.speechSynthesis.cancel();
  }

  function speak(button, text) {
    const speech = window.SapSpeech;
    if (!ttsSupported || !speech || !speech.supported) {
      setStatus("이 브라우저는 음성 읽기를 지원하지 않습니다.");
      return;
    }
    if (!text) return;
    if (activeSpeakButton === button) {
      stopSpeech();
      return;
    }
    stopSpeech();
    activeSpeakButton = button;
    button.textContent = "읽는 중";
    button.setAttribute("aria-pressed", "true");
    speech.speak(text, {
      lang: "vi-VN",
      rate: 0.9,
      notice: "tts-notice",
      isCurrent: () => activeSpeakButton === button,
      onEnd: () => {
        if (activeSpeakButton === button) stopSpeech();
      },
      onError: () => {
        if (activeSpeakButton === button) stopSpeech();
        setStatus("음성을 재생하지 못했습니다.");
      }
    }).then((result) => {
      if (result === "spoken") return;
      if (activeSpeakButton === button) stopSpeech();
      if (result === "unsupported") setStatus("이 브라우저는 음성 읽기를 지원하지 않습니다.");
    });
  }

  function speakTextFor(button) {
    if (button.id === "speak-question") return currentQuestion()?.question || "";
    if (button.hasAttribute("data-speak-tailored")) return exam?.results[exam.index]?.tailoredAnswer || "";
    if (button.hasAttribute("data-speak-model")) return currentQuestion()?.answer || "";
    if (button.hasAttribute("data-sentence-speak")) return sentenceCards[sentenceIndex]?.english || "";
    if (button.dataset.scriptSpeak) return TOPIC_META[button.dataset.scriptSpeak]?.script.full || "";
    return "";
  }

  function activateTab(name, updateHash = true) {
    const target = ["scripts", "sentences", "course"].includes(name) ? name : "exam";
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      const selected = tab.dataset.tab === target;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll(".vietnamese-panel").forEach((panel) => {
      panel.hidden = panel.id !== target;
    });
    if (target !== "sentences") stopSentenceAuto();
    if (target !== "exam") {
      stopRecognition(true);
      stopSpeech();
    }
    if (target === "sentences") {
      document.getElementById("sentences")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (updateHash) window.history.replaceState(null, "", `#${target}`);
    const missions = window.SapMissions;
    if (missions) missions.visit(`vietnamese.html#${target}`);
  }

  function applyHash() {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash === "scripts" || hash === "survey") activateTab("scripts", false);
    else if (hash === "sentences" || hash === "memorize") activateTab("sentences", false);
    else if (hash === "course" || hash === "beginner") activateTab("course", false);
    else if (hash.startsWith("topic-")) openScript(hash.slice(6), false);
    else activateTab("exam", false);
  }

  function resetExamView() {
    exam = null;
    stopRecognition(true);
    stopSpeech();
    const setup = document.getElementById("exam-setup");
    const run = document.getElementById("exam-run");
    const summary = document.getElementById("exam-summary");
    const evaluation = document.getElementById("evaluation");
    if (setup) setup.hidden = false;
    if (run) run.hidden = true;
    if (summary) {
      summary.hidden = true;
      summary.innerHTML = "";
    }
    if (evaluation) {
      evaluation.hidden = true;
      evaluation.innerHTML = "";
    }
  }

  function startExam() {
    if (settings.topics.length < MIN_TOPICS) {
      const status = document.getElementById("setup-status");
      if (status) status.textContent = "좋아하는 항목을 3개 이상 선택해 주세요.";
      return;
    }
    exam = buildExam();
    const setup = document.getElementById("exam-setup");
    const run = document.getElementById("exam-run");
    const summary = document.getElementById("exam-summary");
    if (setup) setup.hidden = true;
    if (run) run.hidden = false;
    if (summary) {
      summary.hidden = true;
      summary.innerHTML = "";
    }
    activateTab("exam", true);
    renderQuestion();
    document.getElementById("exam")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const tab = event.target.closest("[data-tab]");
      if (tab) {
        activateTab(tab.dataset.tab);
        return;
      }
      const sentenceScopeButton = event.target.closest("[data-sentence-scope]");
      if (sentenceScopeButton) {
        setSentenceScope(sentenceScopeButton.dataset.sentenceScope);
        return;
      }
      const sentenceNav = event.target.closest("[data-sentence-nav]");
      if (sentenceNav) {
        stepSentence(sentenceNav.dataset.sentenceNav === "prev" ? -1 : 1);
        return;
      }
      if (event.target.closest("[data-sentence-auto]")) {
        toggleSentenceAuto();
        return;
      }
      if (event.target.closest("[data-sentence-shuffle]")) {
        shuffleSentenceCards();
        return;
      }
      const topicChoice = event.target.closest("[data-topic-choice]");
      if (topicChoice) {
        const id = topicChoice.dataset.topicChoice;
        const selected = settings.topics.includes(id);
        if (selected) {
          settings.topics = settings.topics.filter((topicId) => topicId !== id);
        } else if (settings.topics.length >= MAX_TOPICS) {
          const status = document.getElementById("setup-status");
          if (status) status.textContent = `좋아하는 항목은 최대 ${MAX_TOPICS}개까지 선택할 수 있습니다.`;
          return;
        } else {
          settings.topics = [...settings.topics, id];
        }
        saveSettings();
        renderTopicChoices();
        updateSetupSummary();
        renderScripts();
        if (sentenceScope === "selected") rebuildSentenceCards(true);
        return;
      }
      const examMode = event.target.closest("[data-exam-mode]");
      if (examMode) {
        settings.examMode = examMode.dataset.examMode;
        saveSettings();
        renderModeButtons();
        updateSetupSummary();
        return;
      }
      const answerMode = event.target.closest("[data-answer-mode]");
      if (answerMode) {
        if (answerMode.dataset.answerMode === "speak" && !SpeechRecognitionCtor) {
          const status = document.getElementById("setup-status");
          if (status) status.textContent = "이 브라우저는 Speak 모드를 지원하지 않습니다. Chrome 또는 Edge를 사용해 주세요.";
          return;
        }
        settings.answerMode = answerMode.dataset.answerMode;
        saveSettings();
        renderModeButtons();
        updateSetupSummary();
        return;
      }
      if (event.target.closest("#start-exam")) {
        startExam();
        return;
      }
      if (event.target.closest("#exit-exam")) {
        if (window.confirm("진행 중인 모의고사를 중단할까요? 제출한 답변은 저장되지 않습니다.")) {
          resetExamView();
          activateTab("exam", true);
        }
        return;
      }
      if (event.target.closest("#speak-toggle")) {
        if (recognizing || recognition) stopRecognition();
        else startRecognition();
        return;
      }
      if (event.target.closest("#submit-answer")) {
        submitAnswer();
        return;
      }
      if (event.target.closest("#speak-question")) {
        speak(event.target.closest("#speak-question"), currentQuestion()?.question || "");
        return;
      }
      const speakButton = event.target.closest("[data-speak-model], [data-speak-tailored], [data-sentence-speak], [data-script-speak]");
      if (speakButton) {
        speak(speakButton, speakTextFor(speakButton));
        return;
      }
      const next = event.target.closest("[data-next-question]");
      if (next) {
        nextQuestion();
        return;
      }
      const openScriptButton = event.target.closest("[data-open-script]");
      if (openScriptButton) {
        openScript(openScriptButton.dataset.openScript);
        return;
      }
      if (event.target.closest("[data-retry-exam]")) {
        startExam();
        return;
      }
      if (event.target.closest("[data-edit-settings]")) {
        resetExamView();
        activateTab("exam", true);
      }
    });

    document.getElementById("answer-input")?.addEventListener("input", updateAnswerCount);

    document.querySelector(".vietnamese-tabs")?.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const tabs = [...document.querySelectorAll("[data-tab]")];
      const currentIndex = tabs.indexOf(document.activeElement);
      if (currentIndex < 0) return;
      event.preventDefault();
      let nextIndex = currentIndex;
      if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = tabs.length - 1;
      tabs[nextIndex].focus();
      activateTab(tabs[nextIndex].dataset.tab);
    });

    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const panel = document.getElementById("sentences");
      if (!panel || panel.hidden) return;
      if (event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      stepSentence(event.key === "ArrowLeft" ? -1 : 1);
    });

    const sentenceCard = document.getElementById("sentence-card");
    let touchX = 0;
    let touchY = 0;
    sentenceCard?.addEventListener("touchstart", (event) => {
      const touch = event.changedTouches[0];
      touchX = touch.clientX;
      touchY = touch.clientY;
    }, { passive: true });
    sentenceCard?.addEventListener("touchend", (event) => {
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - touchX;
      const deltaY = touch.clientY - touchY;
      if (Math.abs(deltaX) < 45 || Math.abs(deltaX) < Math.abs(deltaY) * 1.3) return;
      stepSentence(deltaX < 0 ? 1 : -1);
    }, { passive: true });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopSentenceAuto();
    });

    window.addEventListener("hashchange", applyHash);
    window.addEventListener("pagehide", () => {
      stopRecognition(true);
      stopSpeech();
      stopSentenceAuto();
    });
  }

  function init() {
    if (!SpeechRecognitionCtor && settings.answerMode === "speak") {
      settings.answerMode = "write";
      saveSettings();
    }
    renderSetup();
    rebuildSentenceCards(true);
    renderScripts();
    updateOverview();
    bindEvents();
    applyHash();
    if (!ttsSupported) {
      const questionButton = document.getElementById("speak-question");
      if (questionButton) {
        questionButton.disabled = true;
        questionButton.title = "이 브라우저는 음성 읽기를 지원하지 않습니다.";
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
