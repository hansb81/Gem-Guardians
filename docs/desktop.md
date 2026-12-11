# 데스크탑(Windows) 판

> 기획 본문은 아직 저장소에 없다(D0 작업 때 docs/desktop.md가 없었음). 아래는 D0 구현 메모만.

## D0 구현 메모

목표: 지금 게임을 Electron 창(세로 405x720, 내용 크기)에서 그대로 실행. 스트립(D1·D2)·Steam(D3)은 아직.

### 파일
- `vite.config.js` - PLATFORMS에 `desktop`, outDir `dist-desktop`.
- `src/platform/desktop/index.js` - 어댑터. web 어댑터를 펼쳐 쓰고 caps(결제·광고·로그인 없음, exit=true)·auth(리다이렉트 끔)·lifecycle(+ggDesktop pause/resume, exit=quit)·links(https만 openExternal)·update(available:false)만 바꾼다. `window.ggDesktop`이 없으면(브라우저에서 --mode desktop) web 동작으로 폴백.
- `src/platform/index.js`, `src/platform/interface.js` - 어댑터 연결, PlatformId에 `desktop`.
- `desktop/package.json` - Electron 앱(electron, electron-builder는 여기만. 루트 package.json에는 없음). Windows NSIS + zip.
- `desktop/main.cjs` - 단일 인스턴스, `app://gg/` 프로토콜(desktop/app/ 파일, 폴더 밖 요청 403), 창 위치·크기 `userData/window.json`(내용 크기 기준, 화면 밖이면 가운데), 메뉴바 없음, dev에서만 F12, 새 창은 https만 기본 브라우저, 이동은 app:// · dev URL 안에서만, 최소화/숨김 -> pause · 복원/보임 -> resume, 종료(X 버튼 포함) 때 pause -> 답 최대 1초 대기 -> `flushStorageData` -> 종료.
- `desktop/preload.cjs` - `ggDesktop` { onPause, onResume, quit, openExternal(https만), version, isDev }.
- `desktop/scripts/dev.mjs` - vite dev 서버(--mode desktop) + Electron(GG_DEV_URL).
- `desktop/scripts/copy-app.mjs` - dist-desktop/ -> desktop/app/(gitignore).

### 실행
```
npm --prefix desktop install     # 처음 한 번(Electron 바이너리는 첫 실행 때 받음)
npm run dev:desktop              # vite + Electron 창
npm run build:desktop-web        # dist-desktop/ 만
npm run build:desktop            # -> desktop/dist/Gem Guardians Setup <ver>.exe, Gem Guardians-<ver>-win.zip (서명 없음)
```
저장 위치: `%APPDATA%\Gem Guardians`(localStorage, window.json). 설치 위치: `%LOCALAPPDATA%\Programs\gem-guardians-desktop`.

### 'web' 전용 분기 점검(D0)
| 위치 | 내용 | desktop |
|---|---|---|
| src/boot.js | 서비스 워커 등록(`PLATFORM_ID === 'web'`) | 안 돎 - 그대로 |
| vite.config.js | public/(sw.js·manifest·_headers)·법률 html 복사, manifest 링크 | web만 - 그대로 |
| src/net/api.js | Supabase `detectSessionInUrl`·pkce(web만) | 꺼짐 - 그대로 |
| src/net/account.js, src/main.js accountRedirect·googleOn | Google OAuth 리다이렉트 | caps.login=[]·auth.redirect=false로 숨음 |
| src/main.js metrics canSend | web localhost면 안 보냄 | dev는 DEV_ALLOWED로 안 보냄 |
| src/main.js `platform.id !== 'web'` | 백그라운드 가면 전투 일시정지 팝업 | 데스크탑은 앱처럼 최소화 때 일시정지 |
| src/render/mainMenuScreen.js WEB_NOTE_H | 설정의 "웹 데이터" 안내 | 안 보임 |
| src/net/api.js hello `platform: PLATFORM_ID` | 지표·players.platform | 'desktop'을 보냄(서버가 무시 - 아래) |
| 서버 _shared/cors.ts | 허용 출처 목록 | **`app://gg` 없음 - 설치판의 서버 호출이 전부 CORS로 막힘**(오프라인처럼 동작). dev는 localhost:5173일 때만 통과 |
| 서버 hello/index.ts PLATFORMS | 허용 platform 문자열 | **'desktop' 없음 - players.platform이 안 바뀜**, app_versions(업데이트·rebirth_off)에 desktop 줄 없음 |
| 서버 _shared/iap.ts STORES | 결제 스토어 | 해당 없음(결제 없음) |
| 로케일 menu.saveConflict.platform.* | 저장 충돌 팝업의 기기 이름 | desktop 키 없음(서버가 desktop을 저장하게 되면 필요) |

서버 쪽은 고치지 않았다(배포 없음).
