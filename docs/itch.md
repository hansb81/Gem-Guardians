# itch.io 무료 출시 계획 v1 (2026-12-14)

목표: itch.io에 브라우저(HTML5) 버전을 **무료**로 올리고, 수익은 itch의 **"$0 or donate"(후원)** 만 받는다. 게임 안 결제·광고는 없음.
기준 저장소: hansb81/Gem-Guardians main 6ace4c1.

## 1. 확인한 itch.io 사실 (2026-12-14 웹 확인)

| 항목 | 내용 | 출처 |
|---|---|---|
| 업로드 형식 | ZIP, 루트에 `index.html`, 상대 경로 | itch.io/docs/creators/html5 |
| 파일 수 | 압축 해제 후 **1,000개 이하** | 같은 문서 |
| 용량 | 전체 500MB, 파일당 200MB, 경로 포함 이름 240자 | 같은 문서 |
| 대소문자 | 서버가 대소문자 구분 | 같은 문서 |
| 임베드 | Embed in page(가로x세로 지정) / Click to launch in fullscreen, Fullscreen 버튼 자동, Click to Play 기본 켬, Mobile Friendly 옵션(모바일은 항상 전체화면) | 같은 문서 |
| 게임 주소 | itch.io 페이지 안의 **다른 도메인 iframe**(공용 HTML CDN). 예전 글엔 `v6p9d9t4.ssl.hwcdn.net`, 요즘은 `html-classic.itch.zone`로 알려짐 → **첫 업로드 후 실제 origin 확인 필수** | 포럼 글 |
| localStorage | 같은 CDN origin을 **모든 itch 게임이 공유**(다른 게임 키가 보임) → 키에 접두어 필수 | itch.io/t/2661408 |
| iPad/Safari | 크로스 사이트 추적 방지 기본값이면 iframe localStorage가 새로고침 후 사라짐(itch 운영자도 해결 어렵다고 답) | itch.io/t/2636350 |
| 가격 | No payments / **$0 or donate**(추천 금액 표시, "No thanks"로 무료) / Paid | itch.io/docs/creators/pricing |
| 정산 | Direct(PayPal/Stripe, 내가 판매자·VAT 책임) 또는 Collected by itch.io(itch가 판매자, VAT 처리, 7일 보류, $5 이상 출금, PayPal/Payoneer). 수수료 Open Revenue Sharing 기본 10%(0~100% 조정), 세금 인터뷰 필요(TIN 없으면 30% 원천징수, 조세조약 감면 가능), 1회 $3 확인 수수료 | itch.io/docs/creators/payments |

## 2. 저장소 확인 결과 → 걸리는 점

1. **파일 수 초과**: `assets/` 1,417개(png 1,237, ogg 57, mp3 57 …) + config ≈ dist 1,450개 이상 → 1,000개 제한에 걸림. **폴더별 묶음 파일(pack)** 로 합쳐야 함(아래 프롬프트 A).
2. **저장 키 충돌**: `src/platform/storage.js` KEYS에 `sfxVolume`, `muted`, `locale`, `dataEpoch` 같은 일반 이름. 공용 origin에서 다른 게임이 `dataEpoch`를 쓰면 **우리 세이브가 지워지고**, 우리도 남의 `locale`을 지울 수 있음 → itch 어댑터 storage에 접두어 `gg.` 강제.
3. **Google 로그인**: 웹 어댑터는 Supabase OAuth 리다이렉트. iframe 안에서 Google 로그인 화면은 막힘 → itch 빌드는 `login: []`.
4. **서비스 워커/manifest**: 웹 빌드 전용(`writeWebFiles`). iframe + 공용 origin에선 해롭다 → itch 빌드에서 빼기.
5. **서버 CORS**: `_shared/cors.ts` ORIGINS에 itch 없음. 서버를 켜면 추가 필요(공용 origin이라 사실상 "모든 itch 게임 허용" — CORS는 인증이 아니므로 허용 가능하지만 의미는 알아둘 것).

## 3. 결정 (추천안 기준, 바꿀 수 있음)

| 항목 | 결정 |
|---|---|
| 빌드 | `__PLATFORM__='itch'`, `npm run build:itch` → `dist-itch/` + `dist-itch.zip` |
| 결제 | caps.iap false, 상점 현금 상품 숨김(웹과 같음). 후원은 itch 페이지가 담당 |
| 광고 | off |
| 로그인 | 없음(게스트만) |
| **서버** | **v1 끔(로컬 저장만)** — 스테이징 빌드처럼 `config/server.json` enabled:false로 덮어씀. 이유: CORS·개인정보·익명계정 쓰레기 0, 출석·우편·쿠폰·랭킹·경쟁전은 숨겨짐. 반응 보고 v2에서 게스트 서버 켜기(CORS에 itch origin 추가) |
| 외부 링크 | 다른 마켓(Play/원스토어/토스) 링크·"스토어에서 평가" 숨김. 약관·개인정보 링크는 새 탭으로 유지 |
| 저장 | localStorage + 키 접두어 `gg.`. 설정 하단 안내: "브라우저 데이터 삭제·Safari(iPad/iPhone)에선 진행이 사라질 수 있음" |
| 환생 | config/rebirth.json 그대로(출시 상태 따라감) |
| 언어 | 기본 en 권장(itch 이용자 대부분 해외), 브라우저 언어 ko면 ko |

## 4. itch 페이지 세팅 체크리스트

- [ ] 계정 만들기(한칸스튜디오), 프로필 설정
- [ ] Create new project: Title `Gem Guardians`, URL `hankanstudio.itch.io/gem-guardians`(원하는 이름)
- [ ] Kind of project: **HTML** / Classification: Games / Release status: Released
- [ ] Pricing: **$0 or donate**, Suggested donation **$2~3**
- [ ] Uploads: `dist-itch.zip` → **"This file will be played in the browser"** 체크
- [ ] Embed options: Embed in page **450 x 800**, Mobile friendly ✔(Orientation 항목이 보이면 Portrait), Fullscreen button ✔, Click to Play 켬(오디오 잠금 해제용), Scrollbars 끔
- [ ] Details: 짧은 설명(Short description), 본문(en 먼저 + ko), Genre **Puzzle**(또는 Strategy)
- [ ] Tags(최대 10): match-3, tower-defense, pixel-art, puzzle, dark-fantasy, singleplayer, casual, fantasy, mobile, free
- [ ] Cover image 630x500: `/mnt/project-files/art/store/out/itch/cover_630x500.png` (feature 그래픽 왼쪽 잘라냄)
- [ ] Screenshots 3~5장: 저장소 `store/screenshots/play_en_1080x1920/`(ko 페이지면 play_1080x1920)
- [ ] (선택) Trailer: YouTube 쇼츠 링크
- [ ] Visibility: 먼저 **Draft/Restricted**로 저장 → 실제 iframe origin·저장·소리·전체화면 확인 → Public
- [ ] Payments 설정: 추천 **Collected by itch.io**(VAT·환불을 itch가 처리) + PayPal(또는 Payoneer) 출금 + 세금 인터뷰(개인사업자 사업자등록번호/주민번호를 TIN으로, 한미 조세조약 감면 적용 여부는 인터뷰 화면에서 확인)
- [ ] Revenue share: 기본 10% 그대로 또는 조정
- [ ] 첫 공개 후 devlog 1개(itch 노출에 도움)

## 5. 주의 (법·세무)

- **국내 등급분류**: 우리 IARC 등급은 Google Play·원스토어 등 지정 스토어에만 효력. itch.io는 IARC 참여 스토어가 아니라 국내 이용자에게 제공하면 원칙상 별도 등급 대상이 될 수 있음. 무료 + 게임 안 결제 없음 + 후원은 itch 페이지 밖이라 위험은 낮지만 0은 아님. 확실히 하려면 GRAC/게임물관리위원회에 문의. (법률 판단 아님)
- **세무**: itch 후원 수입은 해외 매출 → 개인사업자 부가세(영세율 여부)·종합소득세 신고에 포함. 세무사에게 "itch.io 해외 플랫폼 수입" 처리 확인.
- itch 약관상 판매자 = Collected 모드에선 itch.io. 통신판매업 신고는 이미 완료.

## 6. 빌드 구현 (브랜치 feat/itch, 2026-12-14)

원칙: 게임 코드는 그대로, 플랫폼 어댑터 + 빌드 설정 + 묶음 도구만.

| 항목 | 구현 |
|---|---|
| 명령 | `npm run build:itch` = vite build --mode itch → check-bundle-secrets → `tools/pack-itch.mjs` → `tools/check-itch.mjs`(검사 + `dist-itch.zip`) |
| 빌드 값 | vite.config.js PLATFORMS에 `itch`, outDir `dist-itch`, base `./`. `writeWebFiles`(sw.js·manifest·_headers·public/)와 manifest 링크 없음. 서비스 워커 등록은 boot.js에서 `web`만이라 itch에선 안 돈다 |
| 서버 끔 | 결과물 `config/server.json`만 `{enabled:false, url:'', …}`로 덮음(스테이징과 같은 `serverOffFiles`). check-itch가 팩 .bin까지 훑어 라이브 supabase 주소·ref·anon 키·Google client id가 없는지 본다 |
| 에셋 팩 | assets/ 최상위 폴더 하나 = 팩 하나(`packs/ui.bin` …), 오디오는 확장자별(`sfx.ogg`/`sfx.mp3`), BGM은 곡마다 따로(`bgm-bgm_title.ogg` - 첫 곡 때문에 전 곡 6MB+를 받지 않게). config/·src/config/*.json = `config`. 위치표 `packs/index.json` `{ 경로: {pack, off, len, type} }` |
| 런타임 | `src/platform/itch/packs.js`: 어댑터 init(게임 fetch보다 먼저)에서 index를 읽고 `window.fetch`를 감싼다(팩은 처음 한 번만, 동시 요청은 Promise 하나). 이미지는 `resolveAssetUrl`(src/platform/index.js, assetLoader.loadImage 한 곳)이 blob URL로. index가 없으면(vite dev --mode itch) 아무것도 안 감싼다 |
| 어댑터 | `src/platform/itch/index.js` = 웹 어댑터 + caps(iap·ads·leaderboard·coupon·inAppReview·notifications·backButton·exit false, login [], externalLinks true, storeLinks null). storage·session·identity 키 전부 `gg.` 접두어. links.open은 팝업이 막히면 false |
| 설정 안내 | 설정 맨 아래 itch 문구 두 줄(`menu.settings.itchDataNote`, ko/en/ja) |
| 업데이트 | appUpdate recommend는 웹처럼 안 띄움(서버 끔이라 사실상 안 옴) |
| 검사 | `node tools/e2e_itch.mjs`: 다른 origin iframe 450x800(`tools/itch-iframe-test.html`)에서 타이틀→메뉴→1층→전투→새로고침 세이브 유지, 콘솔 에러 0, supabase 0, assets/ 개별 요청 0, 키 전부 `gg.`, 첫 클릭 뒤 AudioContext running, 1280x720로 바꾸면 9:16으로 다시 맞춤. `--serve`로 손으로 볼 수 있다 |

### 결과 (2026-12-14)
- dist-itch 파일 52개(packs 41 = .bin 40 + index.json), 압축 전 19.4MB, zip 17.6MB
- 큰 팩: sfx.mp3 626KB, backgrounds 573KB, sfx.ogg 426KB, config 200KB, ui 159KB. BGM 곡당 ogg 0.6~1.2MB
- 첫 화면(타이틀)까지 받은 양 약 1.4MB(팩 24개 - 게임이 시작할 때 이미지를 전부 읽어서 원래도 같은 양). 먼저 받기·뒤에 받기 분리는 필요 없음

### 서버 없는 빌드에서 서버 기능 숨기기 (2026-12-14 결정)
- 기준: `serverAvailableInBuild(config)`(src/game/serverUi.js) = server.json `enabled:false` **이고** url 비어 있음일 때만 false → itch·스테이징. 서버가 있는 빌드의 일시 오프라인·서버 오류는 지금 동작 그대로. setupServer가 `menu.serverInBuild`로 넘긴다.
- false면: 메인 메뉴 왼쪽 열 출석·이벤트·우편 아이콘 없음(임무가 맨 위 칸으로), 모드 팝업 경쟁 줄 없음(카드가 한 줄 낮음), 랭킹 원석은 장식 그대로 + 누르면 토스트 `menu.rankingAppOnly`("랭킹은 앱·웹 버전에서 열려요").
- 쿠폰 버튼: 원래 `server.coupon`이 있을 때만 그림 → 서버 없으면 이미 안 보임.
- 임무 상자·업적 = 기기에서 받기(2026-12-14): `claimLocal`(src/core/missions/missions.js)이 SQL `mission_claim`과 같은 판정 - 일일 키 = 오늘(KST), 주간 키 = 이번 ISO 주(isoWeekOf), 보상 = config/missions.json(일일 = 정령석 + 요일 아이템, 주간 = weekly.chest, 업적 = 단계 bundle), 층 업적은 깬 최고 층, 목록 안 중복·이미 받음 = already, 70개 초과·잘못된 모양 = badRequest. 밴·옛 빌드 판정은 서버에만. "이미 받음" 기록 = 세이브(오늘 `missions.dChest`·이번 주 `wChest` - 날짜·주가 바뀌면 sync가 내림, 업적 `ach.got`), 지급 = 기존 `inventory.grant(txId)`. missions env `local`(main.js `!serverAvailableInBuild`)일 때만 - 웹·앱은 서버 그대로. 팝업의 '연결 필요' 버튼도 안 뜬다. 테스트 = tests/missions.test.js(server/supabase/tests/missions_test.ts 케이스를 따라 함 + 수령 → 재수령 불가 → 다음 날 새 상자 → 업적).
- 첫 방문 가이드(2026-12-14): config/guide.json 스텝 `requiresServer: true` = menuTour의 daily(출석·이벤트·우편), ranking, normal("경쟁 모드는 20층" 문구가 있는 일반 모드 탭) → 서버 없는 빌드(GUIDE_CONDS.noServer)면 건너뜀. 순서 = 환영 → 재화 → 설정·상점 → 제단 → 보관함 → 플레이 → 일반 모드(`normalLocal`, 2026-12-15: 같은 자리·손가락, 문구에서 "경쟁 모드는 20층"만 뺌, `skipIf: hasServer`라 서버 있는 빌드엔 안 나옴). test:itch가 플레이 뒤 일반 모드 줄이 비춰지는지 본다. 가이드 `comp`(20층 경쟁 해금)는 `requiresServer`라 startGuide가 아예 안 연다. 단계 번호는 화면에 안 나와 건너뛰어도 빈 번호 없음.
- 스테이징(npm run build:staging) 화면 확인(2026-12-14): 가이드 스텝·메뉴 왼쪽 열(임무만)·모드 팝업(일반만) itch와 같음, 페이지 에러·supabase 요청 0.

### 언어 기본값 (확인만, 2026-12-14)
- 저장된 언어가 없으면 main.js가 `deviceLocale(platform.locales ?? navigator.languages)` - itch 어댑터는 locales null이라 브라우저 언어. 목록 **순서대로** 처음 나오는 지원 언어(ja는 숨김이라 건너뜀), 없으면 en. 그래서 ['en-US','ko-KR']처럼 영어가 먼저면 en(요청 문구 "ko가 있으면 ko"와 이 경우만 다름, 모든 빌드 공용 함수라 안 바꿈).
- test:itch: en-US·ja-JP·fr-FR = 영어 부제, ko-KR = 한국어 부제.
- 로케일 버그(모든 빌드): 서버 꺼짐일 때 출석·우편 팝업 본문 `menu.attendance.body`·`menu.mail.body`가 2026-11-26(d0fa38b)에 자리표시 문구("콘텐츠 자리")를 지우면서 같이 빠졌다 - 조합 키(`` t(`menu.${popup}.body`) ``)라 검사에 안 걸렸다. "서버에 연결되면 확인할 수 있어요"로 채움. tests/locales.test.js에 "코드에서 부르는 t() 키가 ko·en에 있다" 검사 추가 - 이것으로 광산·상점 광고 실패 토스트의 `battle.lose.adFail`(실제 키 `popup.lose.adFail`)도 찾아 고침.

### 그 밖에 확인한 것
- 이벤트 원격 배너(mainMenuScreen `_remoteBanner`)는 Storage 절대 주소라 팩과 무관 - resolveAssetUrl을 안 거친다(서버 끔이라 안 불림)
- 실제 itch iframe의 팝업 허용(sandbox) 여부, 실제 origin, 모바일 전체화면은 Draft 업로드 후 확인
- 스모크(npm run test:itch)는 웹 빌드를 임시 폴더에 만들어 같은 iframe에서 메뉴 화면을 비교한다(웹엔 아이콘·경쟁 줄 그대로)

## 7. 남은 일

1. 쑹: 프롬프트 A(빌드) → 로컬 확인 → ZIP 파일 수 확인
2. 쑹: itch Draft 업로드 → 실제 origin 기록(서버 v2 때 CORS에 사용)
3. 페이지 세팅 체크리스트 → Public
4. (v2) 서버 게스트 켜기 / 저장 코드 내보내기·가져오기(Safari 대책)
