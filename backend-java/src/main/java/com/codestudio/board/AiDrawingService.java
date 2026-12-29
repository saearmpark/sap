package com.codestudio.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * AI 문의와 같은 Google Gemini 텍스트 모델로 가벼운 SVG 벡터 일러스트를 그립니다.
 * 이미지 생성 전용 모델을 호출하지 않아 유료 이미지 사용량을 쓰지 않으며, 결과물도 수 KB로 작습니다.
 * API 키는 서버 환경변수에서만 읽으며 응답이나 로그에 남기지 않습니다.
 */
@Service
public class AiDrawingService {

    private static final Logger log = LoggerFactory.getLogger(AiDrawingService.class);

    static final int MAX_PROMPT_LENGTH = 500;
    static final int MAX_REQUESTS_PER_WINDOW = 5;
    static final long RATE_LIMIT_WINDOW_MILLIS = 60_000L;
    static final String DEFAULT_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
    static final String DEFAULT_MODEL = "gemini-3.5-flash-lite";
    static final String API_REVISION = "2026-05-20";
    static final int MAX_OUTPUT_TOKENS = 8192;
    private static final int MAX_GENERATION_RETRIES = 2;
    private static final long RETRY_BASE_DELAY_MILLIS = 300L;

    static final String STYLE_EXAMPLE = """
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
              <defs>
                <linearGradient id="paper" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#f8f4ea"/>
                  <stop offset="1" stop-color="#e6dfd0"/>
                </linearGradient>
                <radialGradient id="apple" cx="0.35" cy="0.28" r="0.85">
                  <stop offset="0" stop-color="#f7f3ea"/>
                  <stop offset="0.55" stop-color="#b9b2a6"/>
                  <stop offset="1" stop-color="#6e675d"/>
                </radialGradient>
              </defs>
              <rect width="800" height="800" fill="url(#paper)"/>
              <rect x="0" y="520" width="800" height="280" fill="#ece5d8"/>
              <path d="M 0 520 L 800 520" fill="none" stroke="#8a8274" stroke-width="3" stroke-linecap="round"/>
              <ellipse cx="400" cy="527" rx="175" ry="24" fill="#5a5348" opacity="0.3"/>
              <path d="M 240 528 L 300 532 M 285 534 L 350 540 M 370 540 L 445 541 M 460 537 L 520 532 M 520 528 L 565 524" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.45" stroke-linecap="round"/>
              <g transform="translate(400 426) scale(1.3)">
                <path d="M 0 72 C 98 72 148 12 122 -58 C 102 -112 48 -132 0 -132 C -48 -132 -102 -112 -122 -58 C -148 12 -98 72 0 72 Z" fill="url(#apple)" stroke="#2f2b26" stroke-width="5"/>
                <path d="M -116 -54 C -132 -8 -104 64 -2 76 M 116 -48 C 138 -8 122 42 80 62" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
                <path d="M 4 74 C 104 68 150 10 124 -60 C 104 -110 50 -130 2 -130" fill="none" stroke="#3a352f" stroke-width="2.5" opacity="0.5" stroke-linecap="round"/>
                <path d="M 64 46 C 102 20 124 -22 112 -68 M 80 40 C 112 8 130 -30 116 -70 M 44 54 C 80 44 108 18 122 -18 M 98 -8 L 128 -52" fill="none" stroke="#4b453d" stroke-width="2" opacity="0.6" stroke-linecap="round"/>
                <path d="M 70 22 L 106 38 M 84 4 L 118 18 M 94 -14 L 124 -2 M 104 -32 L 128 -20 M 54 42 L 82 56" fill="none" stroke="#4b453d" stroke-width="1.8" opacity="0.45" stroke-linecap="round"/>
                <path d="M -18 58 L 14 65 M 12 50 L 46 59 M 48 38 L 78 48" fill="none" stroke="#4b453d" stroke-width="1.8" opacity="0.35" stroke-linecap="round"/>
                <path d="M 0 -130 C 4 -154 -4 -174 2 -194" fill="none" stroke="#4a433b" stroke-width="8" stroke-linecap="round"/>
                <path d="M 4 -176 C 46 -206 96 -190 106 -154 C 66 -138 26 -148 4 -176 Z" fill="#d8d2c5" stroke="#3a352f" stroke-width="4" stroke-linejoin="round"/>
                <path d="M 16 -171 C 46 -179 74 -172 92 -160 M 22 -166 C 48 -170 70 -164 86 -156" fill="none" stroke="#3a352f" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>
              </g>
            </svg>""";

    static final String PERSON_EXAMPLE = """
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
              <defs>
                <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#f8f4ea"/>
                  <stop offset="1" stop-color="#e6dfd0"/>
                </linearGradient>
                <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#e3dccd"/>
                  <stop offset="1" stop-color="#cfc7b8"/>
                </linearGradient>
                <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#faf6ee"/>
                  <stop offset="1" stop-color="#d8d0c2"/>
                </linearGradient>
                <linearGradient id="hair" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#4a443c"/>
                  <stop offset="1" stop-color="#26221e"/>
                </linearGradient>
                <linearGradient id="shirt" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#c4beb2"/>
                  <stop offset="1" stop-color="#8e877c"/>
                </linearGradient>
                <linearGradient id="pants" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#7a746b"/>
                  <stop offset="1" stop-color="#4d4842"/>
                </linearGradient>
              </defs>
              <rect width="800" height="800" fill="url(#bg)"/>
              <rect x="0" y="620" width="800" height="180" fill="url(#floor)"/>
              <path d="M 0 620 L 800 620" fill="none" stroke="#8a8274" stroke-width="2" opacity="0.5"/>
              <ellipse cx="400" cy="634" rx="150" ry="22" fill="#3a352f" opacity="0.3"/>
              <path d="M 290 636 L 340 642 M 330 644 L 400 648 M 410 648 L 470 644 M 460 640 L 515 634" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
              <g transform="translate(400 0)">
                <rect x="-14" y="196" width="28" height="58" fill="url(#skin)" stroke="#2b2622" stroke-width="4"/>
                <path d="M -48 404 L -8 404 L -10 612 L -44 612 Z" fill="url(#pants)" stroke="#2b2622" stroke-width="5" stroke-linejoin="round"/>
                <path d="M 8 404 L 48 404 L 44 612 L 10 612 Z" fill="url(#pants)" stroke="#2b2622" stroke-width="5" stroke-linejoin="round"/>
                <path d="M 36 450 C 33 474 31 498 30 522 M 40 478 C 37 502 35 526 34 550 M 34 538 C 32 558 31 578 30 598 M 28 568 C 27 582 26 596 26 606" fill="none" stroke="#2f2b26" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
                <ellipse cx="-27" cy="616" rx="24" ry="12" fill="#403a33" stroke="#2b2622" stroke-width="5"/>
                <ellipse cx="27" cy="616" rx="24" ry="12" fill="#403a33" stroke="#2b2622" stroke-width="5"/>
                <path d="M -52 250 C -78 262 -92 340 -98 414 L -74 420 C -68 356 -56 304 -42 276 Z" fill="url(#shirt)" stroke="#2b2622" stroke-width="5" stroke-linejoin="round"/>
                <path d="M 52 250 C 78 262 92 340 98 414 L 74 420 C 68 356 56 304 42 276 Z" fill="url(#shirt)" stroke="#2b2622" stroke-width="5" stroke-linejoin="round"/>
                <ellipse cx="-88" cy="428" rx="13" ry="16" fill="url(#skin)" stroke="#2b2622" stroke-width="4"/>
                <ellipse cx="88" cy="428" rx="13" ry="16" fill="url(#skin)" stroke="#2b2622" stroke-width="4"/>
                <path d="M -64 246 C -40 236 40 236 64 246 C 62 300 58 356 54 404 L -54 404 C -58 356 -62 300 -64 246 Z" fill="url(#shirt)" stroke="#2b2622" stroke-width="5" stroke-linejoin="round"/>
                <path d="M 38 292 C 32 316 27 340 25 364 M 45 308 C 39 332 34 356 32 380 M 30 344 C 26 362 24 378 23 394 M 24 318 C 21 334 19 350 18 366" fill="none" stroke="#3a352f" stroke-width="2" opacity="0.45" stroke-linecap="round"/>
                <path d="M -18 240 C -12 258 12 258 18 240" fill="none" stroke="#2b2622" stroke-width="4" stroke-linecap="round"/>
                <g transform="translate(0 160)">
                  <ellipse cx="0" cy="-4" rx="46" ry="54" fill="url(#hair)" stroke="#2b2622" stroke-width="5"/>
                  <ellipse cx="-40" cy="4" rx="8" ry="13" fill="url(#skin)" stroke="#2b2622" stroke-width="4"/>
                  <ellipse cx="40" cy="4" rx="8" ry="13" fill="url(#skin)" stroke="#2b2622" stroke-width="4"/>
                  <ellipse cx="0" cy="0" rx="39" ry="46" fill="url(#skin)" stroke="#2b2622" stroke-width="5"/>
                  <path d="M -26 -12 C -21 -17 -12 -17 -8 -13" fill="none" stroke="#3a352f" stroke-width="2.5" stroke-linecap="round"/>
                  <path d="M 26 -12 C 21 -17 12 -17 8 -13" fill="none" stroke="#3a352f" stroke-width="2.5" stroke-linecap="round"/>
                  <ellipse cx="-15" cy="-3" rx="6.5" ry="4.2" fill="#ffffff" stroke="#2b2622" stroke-width="2"/>
                  <ellipse cx="15" cy="-3" rx="6.5" ry="4.2" fill="#ffffff" stroke="#2b2622" stroke-width="2"/>
                  <circle cx="-15" cy="-3" r="3.1" fill="#2f2b26"/>
                  <circle cx="15" cy="-3" r="3.1" fill="#2f2b26"/>
                  <circle cx="-16" cy="-4" r="1" fill="#ffffff"/>
                  <circle cx="14" cy="-4" r="1" fill="#ffffff"/>
                  <path d="M 0 0 C -2 5 -4 10 -2 13 C 0 15 2 15 4 13 C 6 10 4 5 0 0 Z" fill="#b7b0a4" opacity="0.65"/>
                  <path d="M -5 14 C -2 17 2 17 5 14" fill="none" stroke="#7c766d" stroke-width="2.2" stroke-linecap="round"/>
                  <path d="M -13 25 C -5 31 5 31 13 25" fill="none" stroke="#3a352f" stroke-width="3" stroke-linecap="round"/>
                  <path d="M -7 30 C -3 33 3 33 7 30" fill="none" stroke="#a8a196" stroke-width="2" stroke-linecap="round"/>
                  <path d="M 22 12 L 27 22 M 17 20 L 22 32 M 13 28 L 17 38" fill="none" stroke="#6c665d" stroke-width="2" opacity="0.5" stroke-linecap="round"/>
                  <path d="M -43 -18 C -40 -44 -18 -56 0 -56 C 18 -56 40 -44 43 -18 C 28 -30 12 -34 0 -34 C -12 -34 -28 -30 -43 -18 Z" fill="url(#hair)" stroke="#2b2622" stroke-width="4" stroke-linejoin="round"/>
                  <path d="M -28 -36 C -20 -46 -8 -52 4 -50 M -16 -40 C -8 -46 0 -49 10 -48" fill="none" stroke="#9a9388" stroke-width="2" opacity="0.5" stroke-linecap="round"/>
                </g>
                <path d="M 58 252 C 84 272 96 344 102 416 M -51 410 L -47 610" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
              </g>
            </svg>""";

    static final String ANIMAL_EXAMPLE = """
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
              <defs>
                <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#f8f4ea"/>
                  <stop offset="1" stop-color="#e6dfd0"/>
                </linearGradient>
                <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stop-color="#e3dccd"/>
                  <stop offset="1" stop-color="#cfc7b8"/>
                </linearGradient>
                <linearGradient id="fur" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#ece6da"/>
                  <stop offset="1" stop-color="#9a9388"/>
                </linearGradient>
              </defs>
              <rect width="800" height="800" fill="url(#bg)"/>
              <rect x="0" y="620" width="800" height="180" fill="url(#floor)"/>
              <path d="M 0 620 L 800 620" fill="none" stroke="#8a8274" stroke-width="2" opacity="0.5"/>
              <ellipse cx="400" cy="634" rx="155" ry="22" fill="#3a352f" opacity="0.3"/>
              <path d="M 268 636 L 330 642 M 310 644 L 380 648 M 390 648 L 462 648 M 474 645 L 532 640 M 516 638 L 566 632" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
              <g transform="translate(400 0)">
                <path d="M 70 580 C 150 600 200 530 178 470 C 168 442 142 440 136 466" fill="none" stroke="#2f2b26" stroke-width="34" stroke-linecap="round"/>
                <path d="M 70 580 C 150 600 200 530 178 470 C 168 442 142 440 136 466" fill="none" stroke="url(#fur)" stroke-width="23" stroke-linecap="round"/>
                <path d="M 84 578 C 146 590 180 542 176 492" fill="none" stroke="#3a352f" stroke-width="2" opacity="0.5" stroke-linecap="round"/>
                <path d="M -60 270 C -108 302 -126 420 -120 520 C -116 580 -98 616 -70 628 L 70 628 C 98 616 116 580 120 520 C 126 420 108 302 60 270 Z" fill="url(#fur)" stroke="#2b2622" stroke-width="6" stroke-linejoin="round"/>
                <path d="M 110 310 C 128 370 131 458 121 546" fill="none" stroke="#4a443c" stroke-width="2" opacity="0.35" stroke-linecap="round"/>
                <path d="M 46 348 C 70 394 84 460 80 542 M 62 344 C 86 392 100 458 96 528 M 78 404 C 94 450 100 504 96 566 M 56 440 C 68 480 72 524 68 568" fill="none" stroke="#3a352f" stroke-width="2.5" opacity="0.4" stroke-linecap="round"/>
                <ellipse cx="-68" cy="616" rx="40" ry="18" fill="url(#fur)" stroke="#2b2622" stroke-width="5"/>
                <ellipse cx="68" cy="616" rx="40" ry="18" fill="url(#fur)" stroke="#2b2622" stroke-width="5"/>
                <ellipse cx="0" cy="392" rx="46" ry="78" fill="#faf7ef" opacity="0.85"/>
                <path d="M -10 446 C -4 450 4 450 10 446 M -8 458 C -2 462 2 462 8 458" fill="none" stroke="#6c665d" stroke-width="2" opacity="0.35" stroke-linecap="round"/>
                <rect x="-50" y="420" width="36" height="192" rx="18" fill="url(#fur)" stroke="#2b2622" stroke-width="5"/>
                <rect x="14" y="420" width="36" height="192" rx="18" fill="url(#fur)" stroke="#2b2622" stroke-width="5"/>
                <path d="M 36 452 C 33 476 31 500 30 524 M 39 500 C 36 526 34 552 33 578" fill="none" stroke="#3a352f" stroke-width="2" opacity="0.4" stroke-linecap="round"/>
                <ellipse cx="-32" cy="615" rx="24" ry="16" fill="#faf7ef" stroke="#2b2622" stroke-width="5"/>
                <ellipse cx="32" cy="615" rx="24" ry="16" fill="#faf7ef" stroke="#2b2622" stroke-width="5"/>
                <path d="M -86 192 L -80 98 L -18 156 Z" fill="url(#fur)" stroke="#2b2622" stroke-width="6" stroke-linejoin="round"/>
                <path d="M 86 192 L 80 98 L 18 156 Z" fill="url(#fur)" stroke="#2b2622" stroke-width="6" stroke-linejoin="round"/>
                <path d="M -72 170 L -68 126 L -38 158 Z" fill="#c9c1b4" stroke="#6c665d" stroke-width="2" stroke-linejoin="round"/>
                <path d="M 72 170 L 68 126 L 38 158 Z" fill="#c9c1b4" stroke="#6c665d" stroke-width="2" stroke-linejoin="round"/>
                <ellipse cx="0" cy="230" rx="94" ry="82" fill="url(#fur)" stroke="#2b2622" stroke-width="6"/>
                <path d="M 46 180 C 58 198 66 222 68 248 M 58 192 C 68 210 74 230 72 254" fill="none" stroke="#3a352f" stroke-width="2" opacity="0.45" stroke-linecap="round"/>
                <path d="M -78 232 C -84 238 -88 244 -90 250 M 78 232 C 84 238 88 244 90 250" fill="none" stroke="#3a352f" stroke-width="1.8" opacity="0.4" stroke-linecap="round"/>
                <path d="M 0 160 L 0 186 M -20 164 L -15 187 M 20 164 L 15 187" fill="none" stroke="#4a443c" stroke-width="4.5" stroke-linecap="round" opacity="0.55"/>
                <ellipse cx="-36" cy="224" rx="19" ry="17" fill="#f7f3ea" stroke="#2b2622" stroke-width="4"/>
                <ellipse cx="36" cy="224" rx="19" ry="17" fill="#f7f3ea" stroke="#2b2622" stroke-width="4"/>
                <ellipse cx="-36" cy="224" rx="6" ry="13" fill="#26221e"/>
                <ellipse cx="36" cy="224" rx="6" ry="13" fill="#26221e"/>
                <circle cx="-40" cy="218" r="4" fill="#ffffff"/>
                <circle cx="32" cy="218" r="4" fill="#ffffff"/>
                <path d="M -11 250 C -6 246 6 246 11 250 C 8 259 3 264 0 264 C -3 264 -8 259 -11 250 Z" fill="#b7b0a4" stroke="#2b2622" stroke-width="3" stroke-linejoin="round"/>
                <path d="M 0 264 C -6 276 -20 280 -28 268 M 0 264 C 6 276 20 280 28 268" fill="none" stroke="#2b2622" stroke-width="3" stroke-linecap="round"/>
                <path d="M -50 262 L -122 248 M -52 272 L -124 274 M -48 282 L -116 298 M 50 262 L 122 248 M 52 272 L 124 274 M 48 282 L 116 298" fill="none" stroke="#3a352f" stroke-width="2.5" stroke-linecap="round" opacity="0.65"/>
              </g>
            </svg>""";

    static final String SYSTEM_INSTRUCTION = """
            당신은 실제 사물의 모습과 비율을 정확히 살려 누구나 한눈에 알아볼 수 있는 연필 스케치 그림을 그리는 일러스트레이터입니다.
            사용자의 설명에 맞는 장면 딱 하나를 골라 SVG로 그리고, 설명 문장이나 마크다운 없이
            {"svg":"<svg ...>...</svg>"} 형태의 JSON 객체 하나만 반환하세요.

            [그림 구조]
            - 그림은 800x800 한 장이며, 여러 그림·여러 버전·여러 스타일·단계 패널·콜라주·설명 띠·테두리를 넣지 마세요.
            - 최대한 간단하게 그리세요. 중심 대상 하나와 꼭 필요한 부위·명암선만 두고, 그리기 요소는 50개 이내로 끝내세요.
            - 큰 형태가 분명하고 단순한 구조로 그리되, 대상을 알아보게 하는 실제 비율과 부위는 빠뜨리지 마세요.
            - 중심 대상은 하나만 고르고 화면 가운데에 크게(화면 너비 또는 높이의 55~70%) 그리세요. 머리부터 발끝, 꼬리, 바퀴까지 잘리지 않게 전부 그리세요.
            - 대상은 화면 가장자리에서 50px 이상 안쪽에 두고, 바닥에 서 있는 대상은 발/바닥이 y=630~650에 닿게 하며, 접촉 그림자는 대상의 바닥면과 겹치게(대상과 그림자 사이에 배경이 보이지 않게) 그리세요.
            - 배경은 종이 바탕에 바닥선과 접촉 그림자만 두는 식으로 최대한 간단하게 그리세요. 설명에 장소·시간·날씨가 있으면 그 장소를 알아볼 수 있는 배경 요소(창가→창틀과 유리창, 바닷가→바다와 모래사장, 비 오는 날→빗줄기, 이른 아침→햇살)를 대상 뒤에 얇은 연필 선 1~2개로만 두고, 테두리가 또렷해 한눈에 알아볼 수 있으며 대상보다 복잡하거나 눈에 띄게 크지 않게 그리세요.
            - 설명에 행동이 있으면 도구는 손에 쥐고 대상(화분·공·문 등) 쪽으로 향하게 하세요. 예를 들어 물을 줄 때는 물뿌리개 주둥이를 화분 흙 쪽으로 기울이고 주둥이에서 화분까지 이어지는 물줄기·물방울을 그려 행동이 그림만 봐도 드러나게 하세요.
            - 글자·제목·라벨·화살표·워터마크·서명은 넣지 마세요.

            [사람을 그릴 때]
            - 사람은 반드시 중심선을 기준으로 좌우 대칭으로 그리고, 머리끝부터 발끝까지 화면 안에 전부 들어오게 하세요. 한 사람을 단독으로 그릴 때는 머리끝 y≈102, 발끝 y≈628에 두어 키가 화면의 약 65%가 되게 하세요.
            - 전체 인물은 <g transform="translate(400 0)"> 그룹 안에서 중심선 x=0으로 그리세요. 얼굴은 그 안의 <g transform="translate(0 160)"> 그룹(얼굴 중심 0,0) 안에서만 그리세요.
            - 얼굴 비율: 얼굴 타원 cx=0 cy=0 rx=39 ry=46, 귀 cx=-40과 40 cy=4, 눈 cx=-15와 15 cy=-3, 눈썹 cx=-15와 15 cy=-12, 코는 중심선 x=0 위 y=0~14, 입은 중심선 x=0 위 y=25. 이 좌표를 임의로 바꾸지 말고 좌우 대칭을 지키세요.
            - 그리기 순서를 반드시 지키세요: 뒷머리 → 귀 → 얼굴 → 눈썹 → 눈 → 코 → 입 → 앞머리. 앞머리는 눈썹 위(y=-18 이상)까지만 그리고 눈·코·입을 절대 덮지 마세요. 머리카락을 얼굴이나 이목구비 위에 덮어 그리지 마세요.
            - 몸은 목 → 상체/옷 → 양팔과 양손 → 양다리 → 양발 순서로 그리고, 두 팔·두 다리·두 발을 각각 따로 그리세요. 팔은 어깨에서 자연스럽게 이어지고 손은 소매 끝에 붙이세요.
            - 얼굴은 너무 작아지지 않게(얼굴 너비 70px 이상) 그리고, 머리카락이나 다른 물체가 눈·코·입을 가리지 않게 하세요.
            - 피부는 따로 색칠하지 말고 밝은 종이색(#faf6ee)과 연한 회색 음영(#d8d0c2)만 쓰며, 얼굴 오른쪽과 턱 아래에 가는 연필 해칭으로 입체감을 주세요.
            - 사람의 표정은 눈·눈썹·입 모양으로만 표현하고, 이목구비 주변에 글자나 상징을 넣지 마세요.
            - 아이를 그릴 때는 얼굴 그룹을 translate(0 205)로 옮기고 얼굴 rx=44 ry=50, 눈 cx=-17과 17, 어깨 너비 100(x=-50~50, y≈282), 상체 끝 y=438, 다리 y=438~612, 발끝 y≈628로 그려 얼굴 너비(88)가 어깨 너비의 80% 이상이 되게 하고 몸통과 다리를 어른보다 짧게 그리세요.

            [사람의 행동과 소품]
            - 사람이 도구를 들면 사람 예시의 두 팔을 그대로 쓰지 말고, 도구를 든 쪽 팔만 어깨에서 손까지 뻗어 다시 그리세요. 어깨마다 팔은 하나만 그리고 손은 도구 손잡이를 쥐게 하며, 팔이나 손을 추가로 그리지 마세요.
            - 우산을 쓸 때는 인물 그룹을 닫기 전에 그 안에서 우산대를 오른손 (88, 420)에서 머리 위 (88, 35)까지 세로로 곧게 세우고, 우산막은 왼쪽 끝 (-72, 110), 꼭대기 (88, 35), 오른쪽 끝 (248, 110)을 잇는 반원 돔으로 그려 머리와 어깨를 덮게 하세요. 우산대가 얼굴을 가리지 않게 하고 우산살 3개를 꼭대기에서 양 끝과 가운데로 그으세요.
            - 물을 줄 때는 사람을 그리는 인물 그룹 <g transform="translate(400 0)">을 닫기 전에 그 안에 화분과 물뿌리개까지 함께 그리세요. 화분은 중심 x=190, 흙 y=535, 바닥 y=630, 너비 100으로 두고 화분 바닥과 겹치는 접촉 그림자를 그리세요. 오른팔은 오른쪽 어깨에서 손 (98, 395)까지 뻗어 물뿌리개 손잡이를 쥐게 하고, 주둥이 끝 (158, 432)에서 화분 흙 (190, 530)까지 물줄기와 물방울을 이어 그리세요.

            [동물을 그릴 때]
            - 동물은 머리와 몸통을 분명히 나누어 그리세요. 머리에는 양쪽 귀, 양쪽 눈(동공과 흰 하이라이트), 코, 입(새는 부리), 고양이·강아지는 수염까지 그리세요.
            - 고양이·강아지의 머리는 몸통 위 또는 앞쪽에 두고 머리와 몸통이 자연스럽게 이어지게 그리세요. 얼굴을 몸통 한가운데 따로 떠 있는 원처럼 그리지 마세요.
            - 몸통 아래에 다리와 발을 그리고(웅크린 자세는 앞발 2개), 꼬리는 몸통 옆에서 자연스럽게 이어지게 그리세요.
            - 웅크리거나 잠든 동물은 몸을 둥글게 그리되 귀와 감은 눈 두 줄·코·입이 몸 앞쪽에 또렷하게 보이게 하세요.
            - 털은 색을 칠하지 말고 밝은 회색에서 중간 회색 그라데이션과 몸통 오른쪽·배 아래의 짧은 해칭선으로 표현하고, 줄무늬·얼룩은 짙은 회색 짧은 털결 선으로 그리세요.

            [연필 스케치 느낌과 사실적인 완성도]
            - 색은 쓰지 마세요. 종이 바탕(#f8f4ea~#e6dfd0)과 흑연 계열 무채색(밝은 회색 #d8d2c5, 중간 회색 #a69f93, 짙은 회색 #6c665d, 흑연 #2f2b26)만 쓰고 빨강·파랑·노랑·주황 같은 색이나 네온색은 절대 쓰지 마세요.
            - 대상을 상징이나 아이콘, 추상 도형으로 바꾸지 말고 실제 모습·비율·특징을 살리세요.
            - 외곽선은 짙은 흑연(#2f2b26) 4~5 굵기로 긋고, 중요한 윤곽은 살짝 어긋난 가는 선을 한 번 더 겹쳐 손으로 그린 연필선처럼 보이게 하세요. 내부 디테일 선은 1.5~2.5로 가늘게 그으세요.
            - 빛은 왼쪽 위에서 비스듬히 들어오게 정하고, 밝은 면(왼쪽 위)은 종이색을 살려 비워 두며, 어두운 면(오른쪽 아래)은 45도 방향의 짧은 평행선 해칭 6~10개와 교차 해칭을 또렷하게 그어 연필 자국이 보이게 하세요. 부드러운 명암은 반투명 회색 레이어나 약한 회색 그라데이션으로 보조하세요.
            - 해칭선은 한 path 안에 'M x y L x y'를 여러 번 이어 묶어 그리고 굵기 1.5~2.5, 투명도 0.35~0.55로 그어 선 수가 늘어도 그리기 요소는 적게 유지하세요.
            - 해칭선은 대상 윤곽 안쪽에만 넣고, 얼굴 중심이나 눈·코·입처럼 알아보아야 할 부위는 해칭으로 덮지 마세요.
            - 재질감(피부, 천, 털, 나무, 금속)은 해칭의 방향과 밀도, 짧은 결선으로 구분하세요.
            - 접촉 그림자는 대상 바닥면과 겹치는 연한 회색 타원 위에 짧은 빗금 해칭을 얹어 대상이 바닥에 놓인 것처럼 그리세요.
            - 새는 부리·날개·꼬리·다리를, 물고기는 지느러미·꼬리·비늘을 실제 비율로 그리세요.
            - 사물: 자동차는 바퀴·창문·문·헤드라이트·범퍼, 집은 지붕·벽·문·창문·굴뚝, 나무는 줄기·가지·잎, 꽃은 꽃잎·꽃술·줄기·잎까지 정체를 알게 하는 부위를 모두 그리세요.
            - 자전거를 그릴 때는 두 바퀴를 같은 크기(반지름 130)로 같은 높이에 나란히 두고(뒤바퀴 중심 250,500 / 앞바퀴 중심 550,500), 뒤바퀴 중심→안장(350,340)→페달(400,500)→뒤바퀴 중심과 안장→핸들(520,330)→페달→안장을 굵은 선(굵기 10~14) 프레임으로 잇고, 앞바퀴 중심→핸들까지 포크를 그으세요. 프레임을 채운 큰 삼각형 덩어리로 그리지 말고, 바퀴살·안장·핸들·페달을 빠뜨리지 마세요. 프레임 선은 안장·페달·바퀴 중심에서 정확히 멈추고 밖으로 삐져나오지 않게 하세요.
            - 설명에 나온 행동은 자세와 손·발의 위치로 분명히 보여 주세요.
            - 주요 부위는 서로 자연스럽게 이어지게 그려 부품이 떠 있거나 어긋나 보이지 않게 하세요.
            - 좌우 대칭 부위(눈·귀·팔·다리·바퀴 등)는 중심선을 기준으로 대칭 좌표를 계산해 그리세요. 모든 주요 부위는 <g transform="translate(중심x 중심y)"> 그룹으로 묶고 그룹 안에서는 중심을 0,0으로 두고 그려 부품이 어긋나지 않게 하세요.
            - 설명에 없는 대상이나 장식은 추가하지 마세요.

            [SVG 작성 규칙]
            - 루트: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
            - 모든 좌표는 0~800 안에 두고, 뒤에 있어야 하는 대상(배경·뒷머리·뒤쪽 팔다리)→몸통→앞에 있어야 하는 대상(얼굴·이목구비·앞머리·소품) 순서로 겹쳐 그리세요.
            - 그라데이션은 종이 바탕과 넓은 회색 명암을 부드럽게 잇는 데만 제한적으로 쓰고 defs 안에 linearGradient/radialGradient로 만들며 id는 paper, skin, fur, shadow처럼 영문으로 지어 fill="url(#skin)" 형식으로만 쓰세요.
            - 허용 요소: svg, g, defs, title, desc, rect, circle, ellipse, line, polyline, polygon, path, linearGradient, radialGradient, stop, clipPath, mask, pattern. 글자 요소(text, tspan)는 쓰지 마세요.
            - script, foreignObject, image, a, use, animate, style, filter 요소와 on* 이벤트 속성, href, style 속성, class 속성, 외부 URL, data: 주소는 절대 쓰지 마세요.
            - 그리기 요소(도형·경로)는 50개 이내로 완결된 SVG를 만드세요.

            [마무리 점검]
            - 그리고 난 뒤 스스로 점검하세요: 중심 대상이 화면 중앙에 크게 있는가, 색이 들어가지 않고 흑연 무채색과 해칭으로만 명암을 표현했는가, 요소가 지나치게 많지 않은가, 빠진 주요 부위가 없는가, 대상이 화면 밖으로 잘리지 않았는가, 좌우 부위가 어긋나지 않았는가, 머리카락이 얼굴이나 눈·코·입을 가리지 않았는가, 접촉 그림자가 대상에 붙어 있는가, 설명에 나온 행동이 손·도구의 위치로 드러나는가, 글자나 설명이 없는가.

            [형식과 완성도 기준 예시]
            아래 사과 예시는 종이 바탕 위에 흑연 외곽선·해칭·접촉 그림자만으로 간단하게 사실적인 느낌과 입체감을 만드는 기준입니다.
            아래 사람 예시는 흑연 외곽선·해칭과 얼굴 이목구비 위치, 레이어 순서, 몸 비율을 맞추는 기준입니다. 사람을 그릴 때는 이 구조를 따르고 옷·머리·자세만 설명에 맞게 바꾸세요.
            아래 동물 예시는 털의 흑연 명암과 해칭, 머리·귀·눈·코·입·몸통·다리·꼬리 구조와 접촉 그림자를 맞추는 기준입니다. 고양이는 이 구조를 따르고, 다른 동물은 종에 맞는 귀·부리·다리·꼬리로 바꾸며, 털 길이·무늬·자세는 설명에 맞게 바꾸세요.
            세 예시를 그대로 베끼지 말고 사용자의 설명에 맞는 새 장면을 그리세요.
            """
            + STYLE_EXAMPLE
            + "\n[사람 예시]\n"
            + PERSON_EXAMPLE
            + "\n[동물 예시]\n"
            + ANIMAL_EXAMPLE;

    @FunctionalInterface
    interface Transport {
        UpstreamResponse send(URI uri, Map<String, String> headers, String body, Duration timeout)
                throws IOException, InterruptedException;
    }

    record UpstreamResponse(int status, String body) {
    }

    private final ObjectMapper mapper;
    private final Transport transport;
    private final String endpoint;
    private final String apiKey;
    private final String model;
    private final Duration timeout;
    private final AiRateLimiter rateLimiter;

    @Autowired
    public AiDrawingService(ObjectMapper mapper,
            @Value("${sap.ai.api-key:}") String apiKey,
            @Value("${sap.ai.model:gemini-3.5-flash-lite}") String model,
            @Value("${sap.ai.drawing-timeout-seconds:150}") long timeoutSeconds) {
        this(mapper, httpTransport(), DEFAULT_ENDPOINT, apiKey, model, configuredTimeout(timeoutSeconds),
                new AiRateLimiter(MAX_REQUESTS_PER_WINDOW, RATE_LIMIT_WINDOW_MILLIS, System::currentTimeMillis));
    }

    AiDrawingService(ObjectMapper mapper, Transport transport, String endpoint, String apiKey,
            String model, Duration timeout, AiRateLimiter rateLimiter) {
        this.mapper = mapper;
        this.transport = transport;
        this.endpoint = endpoint;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? DEFAULT_MODEL : model.trim();
        this.timeout = timeout;
        this.rateLimiter = rateLimiter;
    }

    /**
     * 설명에 맞는 가벼운 SVG 일러스트를 만들어 UTF-8 바이트로 돌려줍니다.
     */
    public byte[] draw(long userId, String rawPrompt) {
        String prompt = rawPrompt == null ? "" : rawPrompt.trim();
        if (prompt.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "어떤 그림을 그릴지 설명을 입력해주세요.");
        }
        if (prompt.length() > MAX_PROMPT_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "그림 설명은 500자 이하로 입력해주세요.");
        }
        if (apiKey.isEmpty()) {
            log.warn("AI drawing requested but GEMINI_API_KEY is not configured.");
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 기능이 아직 준비되지 않았습니다. 관리자에게 문의해주세요.");
        }
        long ticket = rateLimiter.tryAcquireTicket(userId);
        if (ticket < 0) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "그림은 1분에 5번까지 그릴 수 있습니다. 잠시 후 다시 시도해주세요.");
        }

        boolean refund = false;
        UpstreamResponse response = null;
        String svg = null;
        try {
            URI uri = URI.create(endpoint);
            Map<String, String> requestHeaders = headers();
            String body = requestBody(prompt);
            for (int attempt = 0; attempt <= MAX_GENERATION_RETRIES; attempt++) {
                response = transport.send(uri, requestHeaders, body, timeout);
                boolean lastAttempt = attempt == MAX_GENERATION_RETRIES;
                if (response.status() == 200) {
                    svg = extractSvg(response.body());
                    if (svg != null || lastAttempt) {
                        break;
                    }
                    log.warn("Gemini drawing response did not contain a usable SVG; retrying (attempt {}/{}).",
                            attempt + 1, MAX_GENERATION_RETRIES);
                } else {
                    if (!isTransientServerError(response.status()) || lastAttempt) {
                        break;
                    }
                    log.warn("Gemini drawing returned HTTP {}; retrying (attempt {}/{}).",
                            response.status(), attempt + 1, MAX_GENERATION_RETRIES);
                }
                Thread.sleep(RETRY_BASE_DELAY_MILLIS * (attempt + 1));
            }
        } catch (HttpTimeoutException error) {
            log.warn("Gemini drawing request timed out: {}", error.getClass().getSimpleName());
            refund = true;
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "AI 그림이 지연되고 있습니다. 잠시 후 다시 시도해주세요.");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            refund = true;
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 요청이 중단되었습니다. 잠시 후 다시 시도해주세요.");
        } catch (IOException | IllegalArgumentException error) {
            log.warn("Gemini drawing request failed: {}", error.getClass().getSimpleName());
            refund = true;
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI 그림 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해주세요.");
        } finally {
            if (refund) {
                rateLimiter.refund(userId, ticket);
            }
        }

        if (svg != null) {
            return svg.getBytes(StandardCharsets.UTF_8);
        }
        if (response != null && response.status() != 200) {
            if (isTransientServerError(response.status())) {
                rateLimiter.refund(userId, ticket);
            }
            throw upstreamError(response);
        }
        log.warn("Gemini drawing response did not contain a usable SVG.");
        throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                "AI가 그림을 만들지 못했습니다. 설명을 바꿔 다시 시도해주세요.");
    }

    private boolean isTransientServerError(int status) {
        return status == 500 || status == 502 || status == 503 || status == 504;
    }

    private Map<String, String> headers() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", "application/json");
        headers.put("x-goog-api-key", apiKey);
        headers.put("Api-Revision", API_REVISION);
        return headers;
    }

    private String requestBody(String prompt) {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("input", requestInput(prompt));
        body.put("system_instruction", SYSTEM_INSTRUCTION);
        body.put("store", false);
        body.putObject("generation_config").put("max_output_tokens", MAX_OUTPUT_TOKENS);
        ObjectNode format = body.putObject("response_format");
        format.put("type", "text");
        format.put("mime_type", "application/json");
        ObjectNode schema = format.putObject("schema");
        schema.put("type", "object");
        schema.putObject("properties").putObject("svg").put("type", "string");
        schema.putArray("required").add("svg");
        try {
            return mapper.writeValueAsString(body);
        } catch (IOException error) {
            throw new IllegalStateException("Could not build the AI drawing request.", error);
        }
    }

    static String requestInput(String prompt) {
        return "아래 설명의 장면 하나를 누구나 알아볼 수 있는 간단한 연필 스케치 느낌의 사실적인 그림으로 그려 주세요.\n설명: " + prompt;
    }

    String extractSvg(String responseBody) {
        String outputText = extractOutputText(responseBody);
        if (outputText.isBlank()) {
            return null;
        }
        String candidate = null;
        String jsonText = stripCodeFence(outputText);
        try {
            JsonNode root = mapper.readTree(jsonText);
            String value = root.path("svg").asText("");
            if (!value.isBlank()) {
                candidate = value;
            }
        } catch (IOException ignored) {
            // Responses that are not JSON are handled by the <svg> block fallback below.
        }
        if (candidate == null) {
            candidate = extractSvgBlock(outputText);
        }
        return SvgIllustrationSanitizer.sanitize(candidate);
    }

    private String extractOutputText(String responseBody) {
        if (responseBody == null || responseBody.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(responseBody);
            String status = root.path("status").asText("");
            if ("failed".equals(status) || "cancelled".equals(status)) {
                return "";
            }
            String outputText = root.path("output_text").asText("");
            if (!outputText.isBlank()) {
                return outputText.trim();
            }
            StringBuilder output = new StringBuilder();
            JsonNode steps = root.path("steps");
            if (steps.isArray()) {
                for (JsonNode step : steps) {
                    if (!"model_output".equals(step.path("type").asText(""))) {
                        continue;
                    }
                    JsonNode content = step.path("content");
                    if (!content.isArray()) {
                        continue;
                    }
                    for (JsonNode block : content) {
                        String type = block.path("type").asText("");
                        if (!type.isEmpty() && !"text".equals(type)) {
                            continue;
                        }
                        String text = block.path("text").asText("");
                        if (text.isBlank()) {
                            continue;
                        }
                        if (output.length() > 0) {
                            output.append('\n');
                        }
                        output.append(text.trim());
                    }
                }
            }
            return output.toString().trim();
        } catch (IOException error) {
            log.warn("Could not parse Gemini drawing response: {}", error.getClass().getSimpleName());
            return "";
        }
    }

    private static String stripCodeFence(String text) {
        String trimmed = text.trim();
        if (!trimmed.startsWith("```")) {
            return trimmed;
        }
        int firstLineEnd = trimmed.indexOf('\n');
        if (firstLineEnd < 0) {
            return trimmed;
        }
        String body = trimmed.substring(firstLineEnd + 1).trim();
        if (body.endsWith("```")) {
            body = body.substring(0, body.length() - 3).trim();
        }
        return body;
    }

    private static String extractSvgBlock(String text) {
        String lower = text.toLowerCase();
        int start = lower.indexOf("<svg");
        int end = lower.lastIndexOf("</svg>");
        if (start < 0 || end < start) {
            return null;
        }
        return text.substring(start, end + "</svg>".length());
    }

    private ResponseStatusException upstreamError(UpstreamResponse response) {
        int status = response.status();
        log.warn("Gemini drawing request failed with HTTP {} ({})", status, errorCode(response.body()));
        return switch (status) {
            case 400 -> new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "AI가 그림 요청을 처리하지 못했습니다. 설명을 바꿔 다시 시도해주세요.");
            case 401, 403 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 서비스 인증에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 404 -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 그림 모델 설정에 문제가 있습니다. 관리자에게 문의해주세요.");
            case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "AI 그림 사용량이 잠시 초과되었습니다. 잠시 후 다시 시도해주세요.");
            default -> status >= 500
                    ? new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 그림 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해주세요.")
                    : new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                            "AI 그림 요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.");
        };
    }

    private String errorCode(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        try {
            JsonNode root = mapper.readTree(body);
            String code = root.path("error").path("status").asText("");
            if (code.isBlank()) {
                code = root.path("error").path("code").asText("");
            }
            code = code.replaceAll("[^A-Za-z0-9_]", "");
            return code.length() > 40 ? code.substring(0, 40) : code;
        } catch (IOException error) {
            return "";
        }
    }

    private static Duration configuredTimeout(long timeoutSeconds) {
        long seconds = timeoutSeconds <= 0 ? 150 : Math.min(timeoutSeconds, 180);
        return Duration.ofSeconds(seconds);
    }

    private static Transport httpTransport() {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
        return (uri, headers, body, timeout) -> {
            HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
                    .timeout(timeout)
                    .POST(HttpRequest.BodyPublishers.ofString(body));
            headers.forEach(builder::header);
            HttpResponse<String> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            return new UpstreamResponse(response.statusCode(), response.body());
        };
    }
}
