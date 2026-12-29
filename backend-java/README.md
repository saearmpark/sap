# Java 백엔드

Spring Boot 기반 게시판·자료실 API입니다. 프로젝트 루트의 정적 화면(`board.html`, `notice.html`, `files.html`, `ai.html`)이 운영 API를 호출합니다.

## 실행 환경

- JDK 17 이상 (Maven은 저장소에 포함된 Maven Wrapper가 자동으로 준비합니다.)

## 로컬 실행

저장소 루트에서 다음 명령을 실행합니다.

```bash
cd backend-java
./mvnw spring-boot:run
```

Windows PowerShell에서는 `.\mvnw.cmd spring-boot:run`을 실행합니다. 첫 실행 시 Maven Wrapper가 Maven을 내려받으므로 인터넷 연결이 필요합니다.

서버 기본 주소는 `http://127.0.0.1:8080`입니다. VS Code에서는 `backend-java`를 열고 `src/main/java/com/codestudio/board/BoardApplication.java`를 실행해도 됩니다.

기본 설정은 H2 파일 데이터베이스를 사용하며 실행 디렉터리에 `data/board.mv.db`를 만듭니다. `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_DRIVER`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` 환경변수를 설정하면 다른 데이터베이스로 연결할 수 있습니다.

## API

### 게시판

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/posts` | 게시글 목록 (최신순, `q` 검색어·`category` 분류 필터) |
| GET | `/api/posts/{id}` | 게시글 상세 |
| POST | `/api/posts` | 게시글 등록 (`title`, `content`, `category` JSON) |
| PUT | `/api/posts/{id}` | 게시글 수정 (작성자 또는 관리자) |
| DELETE | `/api/posts/{id}` | 게시글 삭제 (작성자 또는 관리자, 댓글도 함께 삭제) |
| GET | `/api/posts/{id}/comments` | 댓글 목록 |
| POST | `/api/posts/{id}/comments` | 댓글 등록 (`content` JSON) |
| DELETE | `/api/posts/{id}/comments/{commentId}` | 댓글 삭제 (작성자 또는 관리자) |

글 분류(`category`)는 `공지`, `학습일지`, `질문`, `자유` 중 하나이며 비워 둘 수도 있습니다. 자유 게시판은 분류를 사용하지 않고, 공지사항 페이지는 `공지` 분류로 글을 조회·작성합니다.

### 자료실

업로드 요청은 `multipart/form-data`의 `file` 필드를 사용합니다. 파일 크기 제한은 20MB입니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/files` | 파일 목록 (`q` 검색어로 파일명·태그·작성자 필터) |
| POST | `/api/files` | 파일 업로드 (선택 `tags` 필드) |
| GET | `/api/files/{id}/download` | 파일 다운로드 (다운로드 횟수 집계) |
| GET | `/api/files/{id}/preview` | 이미지 미리보기 (SVG 제외) |
| DELETE | `/api/files/{id}` | 파일 삭제 |

### AI 그림 갤러리

그림은 스타일 선택이나 여러 버전 없이 중심 대상 하나를 화면 가운데에 크게 그린 단순한 구도로, 종이 바탕에 흑연 무채색 외곽선·해칭·접촉 그림자만 써서 최대한 간단한 연필 스케치 느낌으로 그립니다. 실제 비율과 빠뜨리면 안 되는 부위를 살리고 해칭과 회색 명암으로 입체감을 주며, 글자·라벨·설명 띠는 넣지 않습니다. 사람은 얼굴 중심 좌표를 기준으로 이목구비를 좌우 대칭 배치하고 뒷머리·얼굴·이목구비·앞머리 순서로 겹쳐 그려 머리카락이 얼굴을 가리지 않게 합니다. 우산·물뿌리개 같은 도구는 어깨마다 팔을 하나만 두고 도구를 든 팔을 뻗어 손으로 손잡이를 쥐게 하며, 대상 쪽으로 향하게 합니다. 동물은 머리·얼굴·몸통·다리·꼬리를 구분해 그리며, 접촉 그림자는 대상 바닥과 겹치게 그립니다.

그림 생성 API는 사용자가 설명한 장면(`prompt`, 500자 이내)을 AI 문의와 같은 Google Gemini 텍스트 모델로 그려 연필 스케치 느낌의 사실적인 SVG 일러스트로 반환합니다. 이미지 생성 전용 모델(유료 등급 필요)을 호출하지 않아 이미지 사용량을 쓰지 않으며 결과물도 수 KB로 작습니다. 로그인 토큰이 필요하고 사용자별 1분에 5번까지 요청할 수 있습니다. 서버는 AI가 만든 SVG에서 허용한 도형·속성만 남기고 스크립트·이벤트 속성·외부 참조·글자 요소(`text`, `tspan`)를 제거하며, `#` 없이 나온 16진수 색상값에는 `#`을 붙여 원래 색으로 그려지게 한 뒤 `image/svg+xml`로 반환합니다. 브라우저는 미리보기를 표시하고 다운로드할 때 1024px PNG로 바꿉니다. 새 그림을 계정에 저장하는 `POST /api/drawings`는 제공하지 않으며, 이전에 갤러리에 저장한 그림의 목록·불러오기·삭제만 로그인한 본인에 한정해 지원합니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/ai/draw` | AI 벡터 그림 생성 (`{ "prompt": "..." }`, SVG 응답, `Authorization: Bearer <token>` 필요) |
| GET | `/api/drawings` | 이전에 저장한 내 갤러리 그림 목록 (최신순, `prompt` 포함) |
| GET | `/api/drawings/{id}` | 이전에 저장한 내 그림 불러오기 |
| DELETE | `/api/drawings/{id}` | 이전에 저장한 내 그림 삭제 |

### 실시간 대화

실시간 대화는 승인된 로그인 사용자만 이용할 수 있습니다. 공용방과 1:1 대화를 지원하고, 접속 상태는 WebSocket 연결로 갱신됩니다. 메시지는 DB에 저장되어 2일 후 자동 삭제됩니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/chat/users` | 승인된 사용자와 접속 상태 |
| GET | `/api/chat/messages` | 공용 대화방 최근 메시지 |
| GET | `/api/chat/messages?with={userId}` | 특정 사용자와의 1:1 대화 기록 |
| WebSocket | `/ws/chat` | 연결 후 첫 프레임에 `{ "type": "auth", "token": "로그인 토큰" }` 전송 후 메시지 송수신 |

### 온라인 틱택토

게임 제작 페이지의 온라인 틱택토는 승인된 로그인 사용자끼리 6자리 방 코드로 대전합니다. 방과 진행 상태는 DB에 저장되며, 서버 재시작 뒤 60초 안에 두 참가자가 같은 계정으로 재접속하면 이어서 플레이할 수 있습니다. 연결이 끊겨도 60초 안에 재접속하지 않으면 방을 정리합니다. 서버가 차례, 둘 수 있는 칸, 승패를 검증하며, 게임 종료 후 두 참가자가 모두 재대결을 요청하면 새 판을 시작합니다. WebSocket 연결과 방 처리는 단일 백엔드 인스턴스를 전제로 합니다. 여러 인스턴스로 확장하려면 공유 메시지 브로커와 세션 라우팅이 추가로 필요합니다.

| WebSocket | `/ws/game` | 첫 프레임에 `{ "type": "auth", "token": "로그인 토큰" }`을 전송한 뒤 `create`, `join`, `move`, `rematch`, `leave` 요청을 주고받습니다. |

### 게임 점수 랭킹

점수 게임의 최고 기록을 로그인 계정별로 저장하고 게임마다 상위 10명을 제공합니다. 기록은 갱신될 때마다 더 좋은 값만 유지되며, `order=asc`인 게임(반응 속도·지뢰 찾기 등)은 낮을수록 좋은 기록으로 다룹니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/game-scores?gameId={id}&order=asc` | 게임 기록 상위 10명과 내 최고 기록 (`order=asc`면 낮은 값이 상위) |
| POST | `/api/game-scores` | 기록 제출 (`gameId`, `score` JSON, `order`가 `asc`면 낮은 값만 갱신) |

### 소식(자동 포스팅)

`NewsCollector`가 무료 RSS·검색 피드(연합뉴스 정치·사회·증권, Google 검색 증시·금리·환율·가상자산·미국 증시·연준)를 10분마다 수집해 `news_items`에 저장합니다. 정치·사회는 `국내`, 주식·금리·환율·코인 소식은 `경제`로 분류하며, 스포츠·연예 피드는 사용하지 않습니다. Google 경제 검색은 최근 하루 기준으로 요청하고, 발행일이 없거나 7일이 지난 경제 기사는 제외해 오래된 소식이 최신 목록에 남지 않도록 합니다. 각 분류는 피드별 상한을 두어 한 주제가 목록을 독차지하지 않도록 합니다. 같은 사건을 다룬 기사가 겹치지 않도록 제목의 출처 꼬리표와 문장부호를 제거해 비교하고, 정규화한 제목이 이미 있으면 저장하지 않습니다. 기사에 이미지가 있으면 `media:content`·`enclosure`·본문 `<img>`에서 썸네일 주소를 함께 보관합니다. 같은 링크는 중복 저장하지 않고, 분류별로 최신 20건만 남기며 오래된 경제 기사는 매 수집 때 삭제합니다.

무료 플랜에서 인스턴스가 잠들면 `@Scheduled` 수집기도 멈추므로, `KeepWarmScheduler`가 Render가 제공하는 `RENDER_EXTERNAL_URL`로 8분마다 `GET /api/news/status`를 호출해 인스턴스를 깨운 상태로 유지합니다. 무료 플랜의 월 750시간 한도를 넘지 않도록 새벽 3시~6시(한국시간)에는 접속을 멈춰 인스턴스를 재우며, `sap.keep-warm.quiet-start-hour`·`sap.keep-warm.quiet-end-hour` 값으로 시간대를 바꾸거나 두 값을 같게 해 항상 깨어 있게 할 수 있습니다. `SAP_KEEP_WARM_ENABLED=false` 환경변수로 이 동작 자체를 끌 수 있습니다. `.github/workflows/keep-alive.yml`은 10분마다 `POST /api/news/refresh`를 호출해 서버가 잠들었을 때 다시 깨우는 안전장치로 남겨 둡니다. `GET /api/news`도 마지막 갱신 후 1시간이 지났으면 백그라운드 갱신을 시작하며, 갱신은 한 번에 하나만 실행되고 성공 후 5분 안에는 다시 실행하지 않습니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/news` | 최신 소식 20건(제목, 링크, 출처, 분류, 요약, 썸네일, 시각). 로그인 없이 조회 가능. 1시간 지난 데이터면 백그라운드 갱신 |
| GET | `/api/news?category=경제` | 특정 분류의 최신 소식 20건만 조회 (예: `경제`). 투자정보 페이지에서 사용 |
| POST | `/api/news/refresh` | 소식을 즉시 수집·저장하고 결과를 반환. 로그인 없이 호출 가능(5분 스로틀) |
| GET | `/api/news/status` | 마지막 갱신·수집 시각, 분류별 보관 건수, 1시간 초과 여부(`stale`), 피드 실패 목록 |

### 투자정보(시세)

`StockQuoteService`가 네이버(국내 주식·환율), CNBC(미국 주식·ETF·금 ETF·유가), 업비트(비트코인) 시세를 받아 10초간 캐시해 제공합니다. 종목은 국내 시가총액 상위 3개(삼성전자 005930, SK하이닉스 000660, SK스퀘어 402340)와 KODEX 200(069500), 미국 시가총액 상위 3개(엔비디아 NVDA, 애플 AAPL, 알파벳 A GOOGL)와 S&P 500 ETF(SPY)·나스닥 100 ETF(QQQ), 원/달러 환율(FX_USDKRW), 원/베트남동 환율(FX_VNDKRW, 100동 기준), 비트코인(KRW-BTC), 금 ETF(GLD), WTI 유가(@CL.1)입니다. 각 행은 장전·시간외 `session`과 마지막 거래일 종가 여부를 알리는 `marketState`(`open`/`closed`)를 담아, 장이 닫힌 종목은 페이지에서 "장 마감" 배지로 표시됩니다. 일부 소스 조회가 실패하면 응답의 `partial`이 `true`가 되어 페이지에 "일부 시세 지연" 안내가 붙습니다. 서버가 시작되면(`ApplicationReadyEvent`) 백그라운드에서 시세를 미리 받아 두어, 무료 플랜의 콜드 스타트 직후에도 첫 조회가 빠릅니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/stocks` | 시세 목록(이름, 심볼, 그룹, 현재가, 등락, 통화, 장 세션·마감 여부)과 `partial`(일부 지연) 여부. 로그인 없이 조회 가능 |

### AI 문의

로그인한 사용자의 질문을 Google Gemini API로 보내 답변을 받습니다. 같은 페이지에서 후속 질문을 이어갈 수 있으며, 최근 5개 대화를 문맥으로 함께 보냅니다. Gemini는 답변과 함께 대화의 핵심만 1,200자 이내로 요약하고, 요약은 계정별 `user_data`의 `ai-memory` 항목에 계속 저장합니다. 질문·답변 원문은 DB에 저장하지 않습니다. Gemini 요청에는 `store: false`를 지정하고, 계정을 삭제하면 요약도 함께 지워집니다. 질문은 1,000자 이내로 제한되고 사용자별 1분에 5회까지 요청할 수 있습니다.

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/ai/ask` | 질문(`question`)과 선택 대화 이력(`history`)을 보내 답변(`answer`)을 반환. `Authorization: Bearer <token>` 필요 |
| DELETE | `/api/ai/memory` | 현재 계정의 저장된 AI 요약을 초기화 |

요청·응답 예시:

```json
{ "question": "하노이는 어느 나라 수도인가요?" }
```

후속 질문은 최근 대화를 `history`로 함께 보냅니다. `history`는 생략할 수 있으며 최대 최근 5개 대화까지 보낼 수 있습니다. 5개를 넘거나 각 항목의 질문(1,000자)·답변(12,000자) 길이 제한을 넘으면 Gemini를 호출하지 않고 400을 반환합니다. 요약 저장에 실패해도 이미 받은 답변은 반환하며, 다음 요청부터는 기존 요약을 사용합니다.

```json
{
  "question": "그 나라의 공식 언어는 무엇인가요?",
  "history": [
    { "question": "하노이는 어느 나라 수도인가요?", "answer": "하노이는 베트남의 수도입니다." }
  ]
}
```

```json
{ "answer": "하노이는 베트남의 수도입니다." }
```

Render 서비스의 **Environment**에 Google AI Studio에서 발급받은 API 키를 `GEMINI_API_KEY`로 설정하고 재배포하세요. 키는 저장소나 정적 파일에 기록하지 마세요.

```text
GEMINI_API_KEY=Google_AI_Studio에서_발급받은_키
GEMINI_MODEL=gemini-3.5-flash-lite
SAP_AI_TIMEOUT_SECONDS=25
SAP_AI_DRAW_TIMEOUT_SECONDS=150
```

`GEMINI_MODEL`과 `SAP_AI_TIMEOUT_SECONDS`는 선택이며 기본값은 각각 `gemini-3.5-flash-lite`, 25초입니다. `SAP_AI_DRAW_TIMEOUT_SECONDS`도 선택이며 AI 그림 갤러리의 기본값은 150초(최대 180초)입니다. Google Gemini Interactions API(`POST https://generativelanguage.googleapis.com/v1beta/interactions`)의 JSON Schema 응답으로 답변과 요약을 한 번에 받고, AI 그림은 같은 텍스트 모델이 JSON Schema 응답(`{ "svg": "..." }`, 최대 출력 토큰 8192)으로 SVG를 받아 안전하게 정리하고, 일시적인 5xx 응답이나 쓸 수 없는 그림 응답은 짧게 기다려 최대 두 번 다시 시도합니다. 지연·연결 오류·5xx처럼 사용자가 책임질 수 없는 실패는 그 요청의 분당 횟수 슬롯을 되돌려 주고, 쓸 수 없는 그림 응답이나 4xx·사용량 초과 응답은 슬롯을 유지합니다. 그림 아이디어 예시도 중심 대상 하나에 집중한 단순한 문장으로 안내합니다. Gemini 이미지 생성 전용 모델은 무료 등급에서 제공되지 않아 사용하지 않습니다. 키가 없으면 외부 요청 없이 503과 준비되지 않았다는 안내를 반환하고, 빈 질문·1,000자 초과·잘못된 `history`나 빈 그림 설명·500자 초과는 400, 로그인 누락은 401, 분당 5회 초과나 Gemini 사용량 초과는 429, 지연은 504, 그 밖의 외부 서비스 오류는 502·503과 `{ "message": "..." }` 안내를 반환합니다. API 키와 외부 오류 본문은 응답이나 로그에 남기지 않습니다.

### 계정과 일정

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/auth/register` | 회원가입 (`username`, `displayName`, `password`) |
| POST | `/api/auth/login` | 로그인, Bearer 토큰 발급 |
| GET | `/api/auth/me` | 현재 계정 확인 |
| POST | `/api/auth/logout` | 현재 토큰 폐기 |
| GET | `/api/admin/users/pending` | 관리자: 승인 대기 회원 목록 |
| PUT | `/api/admin/users/{id}/approval` | 관리자: 회원 승인 또는 거절 (`status`) |
| GET | `/api/site/nav` | 숨긴 좌측 메뉴·앱 제작 항목 키 목록. 로그인 없이 조회 가능 |
| GET | `/api/admin/nav` | 관리자: 숨긴 좌측 메뉴·앱 제작 항목 키 목록 |
| PUT | `/api/admin/nav` | 관리자: 숨길 좌측 메뉴(`hidden` 배열)와 앱 제작 항목(`hiddenApps` 배열) 저장. 보낸 항목만 변경 |
| GET | `/api/events` | 내 일정 목록 |
| GET | `/api/events/export` | 내 일정을 ICS(iCalendar) 파일로 내보내기 |
| POST | `/api/events` | 일정 추가 (`repeatRule`: `none`/`daily`/`weekly`/`monthly`) |
| PUT | `/api/events/{id}` | 내 일정 수정 |
| DELETE | `/api/events/{id}` | 내 일정 삭제 |
| GET | `/api/user-data/{key}` | 로그인한 사용자의 동기화 데이터 조회 (없으면 404) |
| PUT | `/api/user-data/{key}` | 로그인한 사용자의 동기화 데이터 저장 (JSON 객체·배열, 300KB 이하) |

게시판·자료실·일정·계정 동기화 API에는 `Authorization: Bearer <token>` 헤더가 필요합니다. `user-data` 키는 영문 소문자·숫자·하이픈 1~40자이며, 현재 차량 기록은 `vehicle-log`, 번역 표현 보정은 `translator-memory`를 사용합니다. AI 문의 요약은 `user_data`의 `ai-memory` 키에 저장되지만 일반 `user-data` API에서는 해당 키를 거부하고 `/api/ai` API로만 관리합니다. 데이터는 로그인한 사용자별로 분리되고 계정을 삭제하면 함께 지워집니다. 회원가입은 아이디(영문 소문자·숫자·밑줄 3~30자), 표시 이름(1~30자), 비밀번호(8자 이상)를 받으며, 가입 직후 승인되어 바로 로그인할 수 있습니다. 발급 토큰은 7일 동안 유효합니다.

첫 관리자 계정은 애플리케이션 시작 시 다음 환경변수로 만듭니다. Render에서는 서비스의 **Environment** 설정에 두 값을 입력하고 재배포하세요. 관리자 비밀번호는 12자 이상이어야 하며 코드나 GitHub에 저장하지 마세요.

```text
SAP_ADMIN_USERNAME=사용할_관리자_아이디
SAP_ADMIN_PASSWORD=비공개_관리자_비밀번호
```

이후 사이트의 `로그인 / 회원가입` 화면에서 위 아이디와 비밀번호로 로그인하면 **관리자** 메뉴가 나타납니다. 관리자 페이지에서는 승인 대기 회원을 관리하고, 좌측 메뉴 표시와 앱 제작 목록 표시에서 체크를 해제한 메뉴·앱을 모든 방문자에게 숨길 수 있습니다. 숨긴 메뉴 페이지와 앱도 주소(`learn.html#app-translator` 또는 `learn.html?app=translator` 등)로는 계속 열 수 있으며, 숨김 설정은 `site_setting` 테이블에 저장됩니다. 새 회원은 가입 즉시 자동 승인되며, 승인 대기 목록은 이전에 가입한 승인 대기 회원을 관리하는 용도입니다. 로그인 상태로 좌측 메뉴의 **비밀번호 변경**을 열고 현재 비밀번호와 새 비밀번호를 입력하면 계정 비밀번호를 변경할 수 있습니다. 변경 시 기존 로그인 토큰을 모두 폐기하므로 새 비밀번호로 다시 로그인해야 합니다. Render 환경변수 `SAP_ADMIN_PASSWORD`는 관리자 계정을 처음 생성할 때 사용하는 초기값입니다. 이미 존재하는 관리자 계정의 비밀번호는 서버 재시작으로 덮어쓰지 않으며, 일반적인 비밀번호 변경은 사이트 화면에서 진행하세요. 환경변수가 설정되지 않으면 회원가입은 처리되지 않습니다.

## 테스트

Maven Wrapper를 사용하므로 Maven을 따로 설치하지 않아도 됩니다.

```bash
cd backend-java
./mvnw test
```

Windows PowerShell에서는 `.\mvnw.cmd test`를 실행합니다.

Windows에서 사용자 폴더나 임시 경로에 한글 등 비ASCII 문자가 있으면 Mockito가 `Could not initialize plugin: MockMaker` 오류로 실패할 수 있습니다. 이때는 ASCII 경로의 임시 폴더를 지정하는 헬퍼 스크립트를 실행합니다.

```powershell
cd backend-java
.\scripts\test-local.ps1
```

헬퍼는 `%PUBLIC%\sap-mvn-tmp`(없으면 `%SystemDrive%\sap-mvn-tmp`)를 만들어 `-Djava.io.tmpdir`로 지정한 뒤 전체 테스트를 실행합니다.

## 저장 방식과 배포 주의사항

게시글, 계정, 인증 토큰, 일정, 관리자 메뉴·앱 표시 설정, 계정 동기화 데이터(`user_data`)와 자료실 파일 메타데이터·본문은 JPA를 통해 설정된 데이터베이스에 저장됩니다. 따라서 Render 서버 재시작·재배포 후에도 DB에 저장된 파일이 유지됩니다. 데이터 보존은 연결된 데이터베이스의 백업·용량 정책을 따릅니다.

### PostgreSQL 백업과 복구

다음 스크립트는 Windows PowerShell과 PostgreSQL 명령줄 도구(`pg_dump`, `pg_restore`)를 사용합니다. Render 대시보드의 PostgreSQL 연결 URL 또는 애플리케이션의 `jdbc:postgresql://...` 주소를 `SPRING_DATASOURCE_URL` 환경변수로 설정한 뒤 실행합니다. 연결 URL에는 비밀번호가 들어 있으므로 명령줄 인자, 저장소, 공유 로그에 붙여넣지 마세요.

```powershell
function Set-SecretEnvironmentVariable($name, $prompt) {
  $secret = Read-Host $prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try {
    [Environment]::SetEnvironmentVariable($name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer), "Process")
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
  }
}
Set-SecretEnvironmentVariable "SPRING_DATASOURCE_URL" "PostgreSQL URL"
try { .\backend-java\scripts\backup-postgres.ps1 }
finally { Remove-Item Env:SPRING_DATASOURCE_URL -ErrorAction SilentlyContinue }
```

수동 백업은 `backend-java\backups`에 압축 아카이브와 SHA-256 체크섬으로 저장됩니다. 이 폴더는 Git에서 제외되지만, 개인 정보와 해시된 비밀번호가 포함될 수 있으므로 암호화된 안전한 위치에 보관하세요. 최소 주 1회 및 변경 작업 전에 백업하고, 보존 기간에 따라 오래된 사본을 안전하게 삭제하는 것을 권장합니다.

Windows PC에서 주간 백업을 예약하려면 PowerShell에서 아래 설치 스크립트를 한 번 실행하고 숨김 입력으로 DB URL을 입력합니다. 기본값은 매주 일요일 03:00, 최신 12개 보관입니다. `-DayOfWeek`, `-At`, `-RetentionCount`로 일정을 바꿀 수 있습니다.

```powershell
.\backend-java\scripts\install-backup-schedule.ps1
```

작업은 현재 Windows 사용자로 실행되며 URL은 해당 사용자 계정으로 보호(DPAPI)되어 `%LOCALAPPDATA%\SAP\PostgresBackup`에 저장됩니다. 덤프 파일도 저장소 밖 같은 경로의 `archives`에 보관됩니다. 예약 시간에 PC가 켜져 있어야 하며, 예약 작업은 설치한 사용자 계정으로 실행됩니다. 실행 결과는 작업 스케줄러에서, 실패 세부 내용은 `scheduled-backup.log`에서 확인하세요. 예약을 제거하려면 `Unregister-ScheduledTask -TaskName SAP-Postgres-Backup -Confirm:$false`를 실행하세요.

복구는 운영 DB를 직접 덮어쓰지 말고 먼저 별도의 빈 스테이징 DB에서 시험합니다. 백업 위치는 예약 여부에 따라 저장소의 `backend-java\backups` 또는 `%LOCALAPPDATA%\SAP\PostgresBackup\archives`입니다. 스테이징 DB 연결 URL을 `SAP_RESTORE_TARGET_DATABASE_URL`에 지정하면 스크립트가 체크섬을 확인하고 대상 DB 이름을 직접 입력해 확인하도록 요구합니다. 설정된 `SPRING_DATASOURCE_URL`과 같은 호스트·DB 이름으로의 복구는 차단됩니다.

```powershell
function Set-SecretEnvironmentVariable($name, $prompt) {
  $secret = Read-Host $prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  try {
    [Environment]::SetEnvironmentVariable($name, [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer), "Process")
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
  }
}
Set-SecretEnvironmentVariable "SPRING_DATASOURCE_URL" "운영 DB URL (대상 보호 검사)"
Set-SecretEnvironmentVariable "SAP_RESTORE_TARGET_DATABASE_URL" "빈 스테이징 PostgreSQL URL"
try {
  .\backend-java\scripts\restore-postgres.ps1 -BackupPath .\backend-java\backups\sap-postgres-YYYYMMDD-HHMMSS.dump
} finally {
  Remove-Item Env:SPRING_DATASOURCE_URL, Env:SAP_RESTORE_TARGET_DATABASE_URL -ErrorAction SilentlyContinue
}
```

스테이징에서 로그인, 게시글, 일정, 자료실 파일과 게임 진행 상태를 확인한 다음 애플리케이션의 DB 연결을 전환하세요. DB 전환 전 현재 운영 DB도 별도 백업하고, Render 요금제와 대시보드에서 자동 백업·보존 기간을 확인하세요. 자동 백업이 제공되더라도 별도 복구 시험을 대신하지는 않습니다.

## 프론트엔드 연결

저장소 루트의 모든 페이지는 `assets/common.js`의 `SAPCommon.API_ROOT`를 사용합니다. 로컬 Live Server(`http://localhost:5500` 또는 `http://127.0.0.1:5500`)에서 열면 API 요청이 자동으로 같은 호스트의 `:8080/api` 로컬 Java 서버로 전송되고, 그 외 호스트에서는 운영 API(`https://board-backend-nngx.onrender.com/api`)를 사용합니다. 브라우저 요청은 `CorsConfig`의 허용 출처 설정을 따릅니다.
