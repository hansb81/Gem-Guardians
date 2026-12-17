# 젬 가디언즈 데스크탑 버전 기획 v1 (2026-12-10)

목업: `plan/desktop/mockups/` (A_strip_plus_panel_100pct.png, A_collapsed.png, B_on_taskbar_not_recommended.png, strip_zoom.png, 생성 스크립트 mock.py)
기준 저장소: hansb81/Gem-Guardians c62a032 (main)

## 0. 결론
- **가능하다.** 다만 "작업표시줄 안"이 아니라 **작업표시줄 바로 위에 딱 붙는 투명·테두리 없는·항상 위 창**으로 만든다.
  - Windows 11은 작업표시줄 안에 다른 앱 화면을 넣는 공식 방법(예전 deskband)이 없다.
  - 작업표시줄 위에 겹쳐 그리면(B안) Win11의 가운데 아이콘을 가리고, 작업표시줄을 누를 때마다 창 순서가 뒤집혀 깜빡인다. → 비추천.
  - 같은 방식의 성공 사례: Steam의 **Rusty's Retirement**(화면 아래에 붙어 있는 방치형 농장, 2024). "일하면서 옆에 띄워 두는 게임" 장르가 Steam에 자리 잡았다.
- 추천 조합: **Electron + Windows 먼저 + A안(전투 스트립 오른쪽에 퍼즐 패널, 접기/펴기) + Steam 출시**.

## 1. 화면 구성 (A안, 추천)
```
┌ 작업 중인 창 ─────────────────────────────┐
│                                           │ ┌ 퍼즐 패널 ─┐
│                                           │ │ 7x7 보드    │
└───────────────────────────────────────────┘ │ (젬 48 x1) │
┌ 전투 스트립 740x56 ───────────────────────┐ │ 핫바 4칸    │
│▮ 🔴🔵🟡🟢🟣  ·  👹  👹   👹  ← 몬스터    │ │            │
└───────────────────────────────────────────┘ └────────────┘
════════════════ 작업표시줄(48) ════════════════════════════
```
- 전투 스트립: 성벽(작게) + 수호자 5명 **한 줄**(지그재그 대신 가로 줄) + 몬스터 **한 레인**(레인 흔들림 0).
- 퍼즐 패널: 스트립 오른쪽, 아래쪽을 맞춰 붙는다. 7x7, 칸 48px에 젬 48x48 원본 1배(늘리지 않음). 패널 약 352x392.
- 접기: 패널 ▼ 버튼 / 단축키(예: Ctrl+Shift+G) / 트레이 아이콘 → 젬 아이콘 탭(56x56)만 남는다.
- 위치 설정: 가운데(기본) / 왼쪽 / 오른쪽, 패널을 스트립 왼쪽·오른쪽 중 선택, 모니터 선택.
- 메뉴(상점, 강화, 미션, 랭킹 등): 지금 모바일 화면을 그대로 **세로 405x720 떠 있는 창 모드**로 보여 준다(같은 창의 크기·위치만 바꿈). 새 UI를 따로 만들지 않는다.
  - "출격" → 스트립 모드, 스트립의 마을 버튼 → 세로 창 모드.

### 1-0. 스트립 배경 (2026-12-10 결정: A안 + 배경 A2 바닥 띠만)
- 비교: mockups/bg_compare.png. A1 패널 배경 / A2 바닥 띠만(추천) / A3 배경 없음(발밑 그림자).
- 추천 A2: 바탕화면 위에 캐릭터가 서 있는 느낌 + 바닥 띠가 '여기가 게임'이라는 경계. 밝은 창 위에서도 외곽선 #0d0a10 덕분에 잘 보임. 층 표시는 작은 어두운 판 위에.
- 설정에 '배경: 바닥만 / 패널 / 없음' 토글로 셋 다 넣기 쉬움(그리기 분기만).
- 배경이 없을수록 클릭 통과 영역이 넓어져 작업 방해가 적다.

### 1-1. 크기·배율 (그림 규칙 지키기)
- 스트립 높이 56 논리px(작업표시줄 48보다 약간 큼). 그림은 기기 px 정수배 `u = max(1, floor(스트립 기기px / 40))`.
  - 100% 배율: 56px, u=1 / 125%: 70px, u=1 / 150%: 84px, u=2 / 200%: 112px, u=2.
- 스트립 전용 배율표(u 단위, 모두 정수 - 번짐 없음):
  | 대상 | 모바일 | 스트립 |
  |---|---|---|
  | 수호자 20x26 | x3 | x1 |
  | 일반 몬스터 | 1.5 | x1 |
  | 엘리트 | 2.25 | x2 |
  | 보스(높이 ≤24) | 2.25 | x2 |
  | 큰 보스 | 1.5 | x1 |
  - 모바일 비율(일반:엘리트 = 1:1.5)과 조금 달라진다(1:2). 정수배를 지키려면 이게 가장 가깝다.
- 스트립 위로 투명 여유 24px: 큰 보스(골렘 64px)·스킬 이펙트가 위로 삐져나와도 잘리지 않게. 여유 공간은 클릭이 뒤 창으로 통과한다.
- 새 그림은 조금만: 스트립 바닥·벽 타일(작게), 패널 테두리 9-slice, 트레이 아이콘(16/32 ico), Steam 캡슐 이미지. 팔레트·16색·알파 0/255 규칙 그대로.

## 2. 게임 규칙에서 바꿔야 할 것
- **수호자는 자동 공격이 없다**(퍼즐에서 터질 때만 쏜다). 패널을 접은 채 전투가 돌면 무조건 진다.
  - 추천: **패널을 접으면 전투 일시정지**, 퍼즐 입력 없이 20초가 지나면 자동 일시정지("일하는 중" 상태). 스트립엔 수호자 대기 모션 + "퍼즐을 열면 다시 시작".
  - 추가 아이디어(나중): 접힌 동안 스트립에 수정 광산(방치) 진행을 보여 주기.
- 경쟁 모드: 일시정지가 있으면 공정성이 깨진다 → 데스크탑에선 경쟁 모드도 일시정지 불가로 두거나, 경쟁 모드는 세로 창 모드에서만.

## 3. 기술 선택: Electron (추천) vs Tauri
| | Electron | Tauri 2 |
|---|---|---|
| 렌더 엔진 | Chromium 고정(안드로이드 WebView와 같은 계열 - 지금 코드 그대로) | Win: WebView2(Chromium), mac: WKWebView(사파리 계열, 차이 생김) |
| 빈 곳 클릭 통과 | `setIgnoreMouseEvents(true, {forward:true})` - 통과시키면서 마우스 위치는 계속 받음 → 그림 위에 올 때만 클릭 받기 쉬움 | 통과는 되지만 forward가 없어 커서 위치를 따로 계속 물어봐야 함 |
| Steam | steamworks.js(Electron용 예제·오버레이 이슈 정리 있음) | Rust 크레이트로 직접 |
| 용량 | 설치 ~100MB | ~10MB |
| 코딩 | JS만 | Rust 조금 필요 |
→ 쑹이 JS로 Claude Code를 쓰고, 렌더 차이·클릭 통과가 핵심이라 **Electron**.

## 4. 창 동작 상세
- 창 하나(BrowserWindow): `frame:false, transparent:true, resizable:false, alwaysOnTop(level 'pop-up-menu'), skipTaskbar:true` + 트레이 아이콘(열기/숨기기/위치/종료). 포커스를 뺏지 않게 `showInactive()`.
- 하나의 창·하나의 JS로 스트립 모드 ↔ 세로 창 모드를 오간다(창 두 개면 게임 상태를 IPC로 맞춰야 해서 어렵다).
- 작업표시줄 찾기: `screen.getDisplayMatching(...)`의 `bounds`와 `workArea` 차이로 작업표시줄 위치(아래/위/왼/오)와 두께를 계산.
  - 아래: 기본. 위: 스트립을 화면 맨 아래에 둔다(또는 작업표시줄 아래). 왼/오른쪽(세로 작업표시줄): v1은 화면 맨 아래 가운데에 둔다.
  - 자동 숨김: workArea = bounds → 화면 바닥에서 4px 띄우고, 설정에 "위로 올리기" 값.
  - 모니터 추가/제거/배율 변경: `display-added/removed/metrics-changed`에서 다시 배치.
- 클릭 통과: 기본은 통과 + forward. mousemove 때 커서가 스트립·패널·보스 그림 영역(사각형 목록) 안이면 클릭 받기로 전환.
- 전체 화면 앱(영상, 다른 게임) 위에 뜨는 문제: v1은 단축키/트레이로 숨기기. v2에서 Windows `SHQueryUserNotificationState`(전체 화면 D3D 감지)로 자동 숨김.
- 절전: 창이 가려지거나 접히면 렌더 루프 30fps → 일시정지면 5fps. 노트북 배터리 고려.

### 4-1. macOS (v2로 미룸)
- Dock은 아래/왼/오른쪽, 자동 숨김을 많이 씀. `workArea`가 Dock·메뉴바를 빼 주므로 같은 계산으로 Dock 위에 붙일 수 있다.
- 전체 화면 Space에서도 보이려면 `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true})`.
- 배포에 Apple 개발자($99/년) + Mac + 공증(notarization) 필요. → Windows 먼저.

## 5. 배포처
| | Steam (추천) | Microsoft Store | itch.io |
|---|---|---|---|
| 비용 | 앱당 $100 | 개인 등록 무료(2024~) | 무료 |
| 수수료 | 30% | 게임 12% | 자유 설정 |
| 등급 | 한국 판매 시 등급 처리 확인 필요(Steam은 IARC 미참여) | **IARC 참여 → 지금 IARC 등급 재사용 가능** | 해외 위주 |
| 장르 궁합 | 바탕화면 방치형이 모이는 곳 | 보통 | 데모·테스트용 |
- 추천 순서: itch.io 무료 데모(빠른 반응 확인) → Steam 정식(찜 목록 쌓기 위해 상점 페이지는 일찍) → MS Store(선택).
- Windows 코드 서명: Steam·MS Store로만 받으면 SmartScreen 경고 걱정이 적다. itch.io 설치 파일은 경고가 뜰 수 있다(서명서 비용 별도).

## 6. 새 플랫폼 `__PLATFORM__ = 'desktop'` (마켓별로 'steam' / 'msstore' 분리 가능)
- storage: Electron의 userData 폴더 파일(동기 미러 + 비동기 저장). session: 메모리.
- lifecycle: 창 숨김/접힘 = onPause, 보임 = onResume, 트레이 종료 = onExit. back 버튼 없음(caps.backButton=false), exit=true.
- links: `shell.openExternal`(Steam 빌드는 Steam 상점 링크만 - storeLinks 'steam').
- haptics/notifications: 끔. (Windows 알림은 나중에 선택.)
- update: Steam·MS Store가 알아서 업데이트 → check는 "최신". itch는 butler.
- **결제·광고 (결정 2026-12-10: 유료 1회 구매)**
  - 광고: 데스크탑엔 AdMob 같은 보상형 광고가 없다 → `caps.ads=false`. 부활은 깃털/다이아만.
  - 결제 방식 두 가지:
    1. **유료 1회 구매(추천)**: 예 ₩6,000~9,000대. 현금 상점·광고 숨김(caps.iap=false). 다이아는 플레이로만. Rusty's Retirement 같은 장르 관례와 맞고, 개발이 가장 가볍다. 경제는 광고 보상이 빠진 만큼 보상 소폭 상향 검토.
    2. 무료 + Steam 인앱(MicroTxn): 서버가 Steam Web API로 주문 시작/확정(지금 IAP 검증 구조에 Steam 공급자 추가). 단 결제 확인창이 Steam 오버레이로 **게임 창 안에** 뜨는데, 56px 스트립에선 못 뜬다 → 결제는 세로 창 모드에서만. 작업량 큼.
- 로그인·클라우드 저장:
  - Steam: Steam 인증 티켓 → 서버(새 함수)가 `ISteamUserAuth/AuthenticateUserTicket`로 확인 → 계정 연결. 별도 로그인 화면 불필요.
  - Google 연결(모바일 세이브 가져오기): 앱 안 웹뷰 Google 로그인은 막혀 있으니 **시스템 브라우저 + 루프백(localhost) 리디렉트**로. v1은 선택 기능.
  - 모바일과 세이브 공유를 열면 "데스크탑 유료판에서 받은 다이아"가 모바일로 넘어간다 - 문제 없게 보이지만 경쟁 모드 점수 검증은 그대로 서버가 함.
- 랭킹·경쟁 모드: 같은 서버. 데스크탑에서 경쟁 모드는 세로 창 모드에서만, 일시정지 없음.
- 지표: platform 값 'desktop' 추가.

## 7. 작업 순서 (승인 후 Claude Code 프롬프트로)
- D0 Electron 뼈대: `desktop/` 폴더, `npm run dev:desktop`·`build:desktop`(electron-builder), desktop 어댑터. 지금 게임을 세로 405x720 창으로 그대로 실행.
- D1 작업표시줄 스트립 창: 위치 계산, 모니터·배율·자동 숨김, 클릭 통과, 트레이·단축키, 모드 전환.
- D2 스트립 렌더러 + 퍼즐 패널 레이아웃: 수호자 한 줄, 단일 레인, 스트립 배율표, 접기 = 일시정지, 20초 자동 정지.
- D3 Steam 연동: steamworks.js(업적은 기존 업적 100단계 중 일부 연결), 로그인 티켓 → 서버.
- D4 출시 준비: itch 데모 빌드, Steam 상점 페이지·캡슐 아트, (선택) MS Store MSIX.

## 8. 열린 질문
- ~~결제 방식~~ **결정 2026-12-10: 유료 1회 구매** (광고·현금 상점 숨김, caps.iap=false, caps.ads=false).
- 모바일 세이브 공유를 v1에 넣을지(추천: v1은 Steam 전용 세이브, v2에 연결).
- 한국 Steam 판매 등급: 출시 전 GRAC/자체등급 경로 확인 필요(아직 조사 안 함).

## 9. 구현 메모

### D0

목표: 지금 게임을 Electron 창(세로 405x720, 내용 크기)에서 그대로 실행. 스트립(D1·D2)·Steam(D3)은 아직.

#### 파일
- `vite.config.js` - PLATFORMS에 `desktop`, outDir `dist-desktop`.
- `src/platform/desktop/index.js` - 어댑터. web 어댑터를 펼쳐 쓰고 caps(결제·광고·로그인 없음, exit=true)·auth(리다이렉트 끔)·lifecycle(+ggDesktop pause/resume, exit=quit)·links(https만 openExternal)·update(available:false)만 바꾼다. `window.ggDesktop`이 없으면(브라우저에서 --mode desktop) web 동작으로 폴백.
- `src/platform/index.js`, `src/platform/interface.js` - 어댑터 연결, PlatformId에 `desktop`.
- `desktop/package.json` - Electron 앱(electron, electron-builder는 여기만. 루트 package.json에는 없음). Windows NSIS + zip.
- `desktop/main.cjs` - 단일 인스턴스, `app://gg/` 프로토콜(desktop/app/ 파일, 폴더 밖 요청 403), 창 위치·크기 `userData/window.json`(내용 크기 기준, 화면 밖이면 가운데), 메뉴바 없음, dev에서만 F12, 새 창은 https만 기본 브라우저, 이동은 app:// · dev URL 안에서만, 최소화/숨김 -> pause · 복원/보임 -> resume, 종료(X 버튼 포함) 때 pause -> 답 최대 1초 대기 -> `flushStorageData` -> 종료.
- `desktop/preload.cjs` - `ggDesktop` { onPause, onResume, quit, openExternal(https만), version, isDev }.
- `desktop/scripts/dev.mjs` - vite dev 서버(--mode desktop) + Electron(GG_DEV_URL).
- `desktop/scripts/copy-app.mjs` - dist-desktop/ -> desktop/app/(gitignore).

#### 실행
```
npm --prefix desktop install     # 처음 한 번(Electron 바이너리는 첫 실행 때 받음)
npm run dev:desktop              # vite + Electron 창
npm run build:desktop-web        # dist-desktop/ 만
npm run build:desktop            # -> desktop/dist/Gem Guardians Setup <ver>.exe, Gem Guardians-<ver>-win.zip (서명 없음)
```
저장 위치: `%APPDATA%\Gem Guardians`(localStorage, window.json). 설치 위치: `%LOCALAPPDATA%\Programs\gem-guardians-desktop`.

#### 'web' 전용 분기 점검(D0)
| 위치 | 내용 | desktop |
|---|---|---|
| src/boot.js | 서비스 워커 등록(`PLATFORM_ID === 'web'`) | 안 돎 - 그대로 |
| vite.config.js | public/(sw.js·manifest·_headers)·법률 html 복사, manifest 링크 | web만 - 그대로 |
| src/net/api.js | Supabase `detectSessionInUrl`·pkce(web만) | 꺼짐 - 그대로 |
| src/net/account.js, src/main.js accountRedirect·googleOn | Google OAuth 리다이렉트 | caps.login=[]·auth.redirect=false로 숨음 |
| src/main.js metrics canSend | web localhost면 안 보냄 | dev는 DEV_ALLOWED로 안 보냄 |
| src/main.js `platform.id !== 'web'` | 백그라운드 가면 전투 일시정지 팝업 | 데스크탑은 앱처럼 최소화 때 일시정지 |
| src/render/mainMenuScreen.js WEB_NOTE_H | 설정의 "웹 데이터" 안내 | 안 보임 |
| src/net/api.js hello `platform: PLATFORM_ID` | 지표·players.platform | 'desktop'을 보냄(서버 허용 - 아래) |
| 서버 _shared/cors.ts | 허용 출처 목록 | `app://gg` 추가(D0 2차). dev는 vite가 localhost:5173일 때만 통과 |
| 서버 hello/index.ts PLATFORMS | 허용 platform 문자열 | `desktop` 추가(D0 2차) + app_versions 행(마이그레이션 20261213000000_desktop.sql) |
| 서버 admin/actions.ts EVENT_PLATFORMS, admin/src coupons·events PLATFORMS, version NAMES | 관리자 마켓 목록 | `desktop` 추가(D0 2차). admin/src/metrics.js 필터는 원래 ios·onestore-web도 없어 그대로 |
| 서버 _shared/iap.ts STORES | 결제 스토어 | 해당 없음(결제 없음) |
| 로케일 menu.saveConflict.platform.* | 저장 충돌 팝업의 기기 이름 | desktop 추가(ko·en·ja, D0 2차) |

#### Esc = 뒤로가기(D0 2차)
- desktop 어댑터가 keydown(Escape) -> lifecycle.onBack 콜백(main.js backHandlers 그대로), caps.backButton = true.
- 입력 칸(쿠폰·닉네임 DOM input)에 포커스가 있으면 Esc는 포커스만 뺀다(안드로이드 뒤로가기가 키보드만 닫는 것과 같게). 한 번 더 누르면 팝업 닫기.
- main.js의 상점·광산 Esc 처리는 caps.backButton이 꺼진 빌드(web)에서만 돈다(겹치면 두 단계씩 닫힘).
- 창 X 버튼 = 저장 후 바로 종료(확인 창 없음).

#### CSP(D0 2차)
desktop/main.cjs의 app:// 응답 헤더: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' <config/server.json url의 origin>; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`.
style 'unsafe-inline'은 domInput의 `<style>`(placeholder 색)·style 속성 때문. dev(vite)에는 적용 안 됨 - 개발 창의 보안 경고는 남는다.

#### 앱 버전·빌드 번호
- **게임 버전·빌드는 모든 마켓 공통**: `src/config/gameInfo.js` GAME_INFO.version·build. hello가 이 값(appVersion·appBuild)을 보내고 서버는 `app_versions`의 desktop 행 min_build·latest_build와 비교한다(관리자 > 버전). desktop 빌드 번호를 따로 두지 않는다.
- **데스크탑 앱(설치 파일) 버전**: `desktop/package.json` version - 설치 파일 이름·`ggDesktop.version`. Steam 정식 출시 전까지 0.x(지금 0.1.0), 출시 때 1.0.0.

### D1 - 작업표시줄 스트립 창(창 동작만)

목표: 투명 창이 작업표시줄 바로 위에 붙고, 빈 곳 클릭은 뒤 창으로 통과, 트레이·단축키로 다룬다. 스트립 안 실제 그림·퍼즐 패널·일시정지 규칙은 D2.

#### 파일
- `desktop/layout.cjs` - 배치 계산(순수 함수, `tests/desktopLayout.test.js`): 작업표시줄 방향·두께(`bounds`-`workArea`, 차이 0 = 자동 숨김), 스트립 창 사각형·창 안 사각형, 세로 창 크기 3단계, 화면 밖 판정·당기기.
- `desktop/main.cjs` - 창 하나를 처음부터 `transparent:true, frame:false, backgroundColor:'#00000000', hasShadow:false, resizable:false`로 만들고 두 모드를 오간다. 트레이·전역 단축키·설정 파일·모니터 변경 다시 배치.
- `desktop/preload.cjs` - ggDesktop에 setMode·onLayout·setClickThrough·getSettings·setSetting·minimize 추가.
- `src/platform/desktop/shell.js` - 렌더러 껍데기: 세로 모드 제목줄 28px(DOM, 드래그 영역, ▼ 스트립(테스트)·크기 S/M/L·최소화·닫기), 스트립 캔버스(30fps), 클릭 통과 판정.
- `src/render/stripDebug.js` - 스트립 자리 확인 그림(A2 바닥 띠, 패널 테두리, 젬 탭, taskbarEdge/autoHide/scaleFactor/u 글자, "마을로" 버튼).
- `src/platform/desktop/index.js` - 제목줄 높이를 위쪽 안전영역(insets.top)으로 - 게임 frame이 그 아래. `layout.strip()`, Esc는 세로 모드에서만.
- `src/main.js` - 루프 맨 앞: `platform.layout.strip()`이면 게임 갱신·그리기를 건너뛴다(200ms마다 확인만). `src/platform/interface.js` 기본값 `layout.strip = () => false`.

#### 두 모드
| | 세로(마을) | 스트립(전투) |
|---|---|---|
| 크기 | 게임 405x720 / 540x960 / 작업 영역 높이 90% 9:16 + 제목줄 28 (작업 영역보다 크면 크게, 화면 밖이면 안으로 당김) | 1100x392(스트립 740x56 + 사이 8 + 패널 352x392, 아래 맞춤, 스트립 위 여유 24). 좁으면 스트립만 줄임(최소 480) |
| 위치 | 기억(`window.json` {x,y}), 제목줄 드래그 | 작업표시줄 아래: 창 아래 = workArea 아래. 위·왼·오른쪽·자동 숨김: 화면 아래 - 4 - 위로 올리기. 가로 가운데/왼쪽/오른쪽(가장자리 16) |
| 속성 | 항상 위 아님, 포커스 받음, 작업표시줄에 보임, 클릭 통과 없음 | `setFocusable(false)`, `setSkipTaskbar(true)`, `setAlwaysOnTop(true,'floating')`, `setIgnoreMouseEvents(true,{forward:true})`, `showInactive()` |
| 게임 | 그대로 | 게임 루프 멈춤, 자리 그림만 30fps |

#### IPC(preload `ggDesktop` ↔ main)
| 렌더러 → main | 내용 |
|---|---|
| `gg:mode` (send) | 'portrait' / 'strip' |
| `gg:clickThrough` (send) | true = 통과. 스트립 모드에서만 적용 |
| `gg:getSettings` (invoke) | 설정 전체 |
| `gg:setSetting` (invoke) | (키, 값) - main이 값 검사, 틀리면 false |
| `gg:minimize`, `gg:quit`, `gg:open`, `gg:paused` (send) | D0 그대로 + 최소화 |

| main → 렌더러 | 내용 |
|---|---|
| `gg:layout` | 스트립: `{ mode:'strip', stripRect, panelRect, tabRect, collapsed, headroom, taskbarEdge, autoHide, scaleFactor }`(창 기준 CSS px). 세로: `{ mode:'portrait', size, titleH }`. 새로고침 뒤에도 다시 보냄 |
| `gg:pause` / `gg:resume` | 최소화·숨김 / 복원·보임(D0 그대로) |

#### 설정(`userData/desktop-settings.json`, main만 읽고 씀)
| 키 | 값 | 기본 |
|---|---|---|
| `position` | center / left / right | center |
| `panelSide` | right / left | right |
| `displayId` | 모니터 id / null(주 모니터) - 떼어 낸 모니터면 주 모니터로 배치(값은 남겨 다시 꽂으면 돌아감) | null |
| `raise` | 0~200 정수(트레이는 0/24/48) - 작업표시줄이 아래가 아닐 때만 적용 | 0 |
| `panelCollapsed` | bool | false |
| `portraitSize` | small / medium / large | small |

#### 클릭 통과
- 받을 영역 = 스트립 + (펼침: 패널 / 접힘: 젬 탭) + `shell.js extraHitRects`(D2에서 큰 보스·팝업).
- mousemove(forward)를 프레임당 한 번 보고, 바뀔 때만 `setClickThrough`. 누르고 있는 동안은 통과로 안 바꿈(드래그 끝나면 다시 판정), 창 밖으로 나가면(mouseleave) 통과.
- 주의: forward는 실제 마우스 입력(저수준 훅)에서만 온다 - 자동 테스트에서 `SetCursorPos`로 커서를 옮기면 mousemove가 안 온다(`mouse_event`/`SendInput`은 옴).

#### 트레이·단축키
- 트레이 아이콘 = 앱 아이콘(public/icons/icon-192.png -> desktop/app/icon.png)을 16px로 줄임. 왼쪽 클릭 = 스트립 보이기/숨기기(세로 모드면 창을 앞으로).
- 메뉴: 스트립 모드(테스트)/마을로 · 퍼즐 패널 접기/펴기 · 스트립 숨기기/보이기 · 위치 · 퍼즐 위치 · 모니터 · 위로 올리기 · 종료.
- 전역 단축키 Ctrl+Shift+G 패널, Ctrl+Shift+H 스트립. 등록 실패면 메뉴에 "(단축키 사용 불가)".
- 임시 진입: 트레이 "스트립 모드(테스트)", 제목줄 ▼. 스트립의 젬 탭 클릭 = 패널 펴기, 패널 "마을로" = 세로 모드.

### D2 - 스트립 렌더러 + 퍼즐 패널 + 일시정지

전투 로직·밸런스는 그대로, 그리는 방식과 데스크탑 전용 일시정지만.

#### 파일
- `src/render/stripBattleRenderer.js` - `BattleRenderer`를 물려받아 배치만 덮어씀(트랙·바닥선·수호자 한 줄·배율표·HUD·배경 A2). 투사체·명중·사망·스킬 이펙트는 같은 코드.
  - 변환: 캔버스 "논리 1px = u/3 기기 px". 수호자 drawScale 3 = 원본 1px당 u. 적은 `enemySpriteRules.displayScale` 3인 사본 × 배율표.
  - x: 진행도 1(성벽) = 수호자 줄 바로 앞, 0(등장) = 스트립 오른쪽 끝, 선형(걷는 시간·사거리 그대로). y: 모두 바닥선, 레인·흩기 0. 그리기 순서 = 오른쪽(뒤) 먼저.
  - HUD: 성벽 HP 바(수호자 줄 위, 108u, 단색), 오른쪽 끝 판 "37F"(+☠/✦). 적 이름표·HP 바 숨김(보스만 HP 바). 정령·층 시작 배너·가장자리 안개·Lv 글자 숨김.
- `src/render/battleRenderer.js` - 덮어쓸 자리 2개만 메서드로 뺌: `_sortEnemies`, `_drawEnemyLabels`(동작 같음).
- `src/render/canvasRenderer.js` `renderStrip()` - 한 캔버스에 (1) 스트립 전투(자기 파티클 풀, 흔들림 없음, 위 여유 24까지 잘림) (2) 퍼즐 패널(모바일 frame 그대로: 제목줄·보드·핫바 32·팝업). 끝나면 ctx를 frame 변환으로 둔다(뒤이어 정비·보상 팝업이 frame 좌표로 그려짐).
- `src/game/stripPause.js` - 일시정지 규칙(순수, `tests/stripDesktop.test.js`).
- `config/desktop.json` - 스트립 배율표(정수), 수호자 간격 22u, 성벽 바 108u, 자동 정지 20초, 일시정지 5fps.
- `src/main.js` - `syncStrip`(입장·퇴장·펼침·접힘·자동 정지·보스 클릭 영역), `stripFit`(frame을 패널 자리에), 게임 시간 멈춤(`stripHold`), `stripPointerDown`(탭·▼·마을로·보드 입력), `renderStrip` 분기.
- `desktop/layout.cjs` - 패널 360x360, 펼침 614. `desktop/main.cjs` `gg:panelExpand`. `src/platform/desktop/shell.js` - D1 디버그 그림 삭제, `layout.stripLayout/setStrip/setStripCollapsed/setStripExpanded/stripHitRects`(`src/platform/interface.js` 기본값 no-op).
- 로케일 `desktop.paused`, `desktop.village`(ko/en/ja).

#### 패널 = 모바일 frame의 아래 조각
frame(논리 360x640)을 1 = CSS 1px로 그대로 쓰고 패널 자리에 놓는다(입력 좌표·팝업 코드 그대로). 보드 위끝(frame y 278.67) - 제목줄 24 = **254 ~ 614**가 패널(360x360), 팝업이 뜨면 **0 ~ 614**로 위로 펼친다(창 아래 고정). 칸은 **42.67 CSS px**(모바일 frame의 7x7 칸, 448/540 x 360 / 7).

#### 일시정지(스트립 모드만)
| 언제 | 결과 |
|---|---|
| 패널 접기(▼, Ctrl+Shift+G, 트레이) | 멈춤 |
| 펴기 | 멈춘 채 "퍼즐을 누르면 계속" - 첫 보드 누름에 재개 |
| 보드 입력 없이 20초(팝업이 떠 있는 동안은 안 셈) | 멈춤 |
| 창 숨김(Ctrl+Shift+H, 트레이) | 멈춤 |
| 패널 "마을로" 확인 창이 떠 있는 동안 | 멈춤(닫으면 바로 계속) |
| 세로 모드로(트레이) | 기존 일시정지 팝업 |
멈춤 = 층 타이머·버프·쿨다운·퍼즐 갱신 정지, 적 걷기 프레임 고정, 수호자 대기만, 스트립 가운데 안내, 5fps. 광산은 실제 시간 그대로(원래 벽시계 기준).

#### 들어가고 나오기
- 세로 모드 "플레이" → 일반 모드 → 전투 = 스트립 모드. 경쟁 판·튜토리얼(첫 전투·다시 보기)은 세로 모드 그대로.
- 패널 "마을로" → 기존 "전투를 끝내고 마을로 돌아갈까요?" 확인 → 마을(세로 모드). 전투 scene을 떠나면(상점 등) 세로 모드.
- 앱을 다시 켜면 세로 모드 메뉴(main은 늘 세로로 시작).
- D1 임시 진입(트레이 "스트립 모드(테스트)", 제목줄 ▼)은 vite dev에서만.

### D2b - 층 판 남은 적 수, 이펙트 정수 배율, 컷인·임무 띠는 패널로

D2 결정(패널 = 모바일 frame 그대로 칸 42.67·펼침 614, 적 멈춤 = 수호자 줄 앞, 정령·문 연출 없음, "마을로" 확인 창 동안 정지)은 그대로.

| 항목 | 구현 |
|---|---|
| 층 판 | `37F · 5`(+☠/✦) - 남은 적 = `hud.remainingEnemies`(전체 - 처치, 아직 안 나온 적 포함). 기호만이라 번역 없음. 판 폭 64 → 84 CSS px |
| 데미지 숫자 | `StripBattleRenderer._drawFloatingNumber`: 글꼴 1px = u 기기 px(논리 U). 모바일 배율 3(치명타)만 2u. 숫자는 전부 남김(겹침은 성벽 앞에 몰린 적 위에서만, 허용 범위) |
| 명중·스킬 이펙트 | 원래 `enemySpriteRules.displayScale`(스트립 사본 = 3) / 수호자 drawScale 3을 써서 이미 원본 1px = u. 고칠 것 없음 |
| 파티클 | `ParticlePool.draw(ctx, battleOnly, grid)` - 스트립은 grid = U: 크기 max(U, U 배수로 반올림), 위치 U 격자 |
| 궁극기 컷인 | `BattleRenderer._drawCutin`으로 뺌. 스트립은 no-op(상태만 유지), `renderStrip`이 패널 사각형(제목줄~핫바, 360 폭)에 그림. 접혀 있으면 생략. 일시정지·결과창이면 지우는 규칙은 그대로 |
| 임무 완료 띠 | 패널 제목줄 아래 8px. `MissionBand.draw`에 폭 540 사각형(가운데 맞춤)을 넘겨 k = 1(9-slice 2배, 글자 14px 정수). 접혀 있으면 안 그려서 큐에서 기다림 |
| 퍼즐 → 수호자 | 빛줄기 대신 그 색 수호자 160ms 번쩍(탭 레벨업 번쩍임 `flashUntilMs` 재사용, `glowTower`). 시한폭탄 → 성벽 볼트는 생략 그대로 |
| 잼 픽셀 | 칸 위치는 소수지만 `_drawGem`이 `snapPx`로 기기 px에 맞추고, 배율은 `gemPixelScale`(dpr 1 = 1배, 1.5 = 2배 정수). dpr 1.25·1.75처럼 frame.unit x 2가 정수가 아니면 분수 배율(흐림) - 그 배율 PC에서 확인 필요 |

확인(dpr 1, 1920x1080): `npm test` 912 통과. 개발 창을 CDP(--remote-debugging-port)로 띄워 게임 창만 캡처 - 데미지 숫자 전투, 패널 컷인, 임무 띠. 개발 훅 `__gg.startNormalGame` 추가(메뉴 플레이와 같은 경로).
