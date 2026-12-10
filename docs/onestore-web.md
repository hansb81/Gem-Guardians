# 원스토어 웹게임(AI 게임) 버전 계획 v1

작성 2026-12-07. 레포로 옮길 때 `docs/platforms.md`의 "원스토어 웹" 절로 넣으면 됩니다.

## 0. 한 줄 요약

게임 코드는 그대로 쓰고, `__PLATFORM__ = 'onestore-web'` 빌드를 하나 더 만듭니다. 원스토어 Web SDK 어댑터를 붙이고, iframe 허용 헤더를 단 **별도 주소**에 배포합니다. 결제는 원스토어 SDK 결제 + 서버 검증으로, 광고는 원스토어 SDK 보상형 광고 + 서버 콜백으로 처리합니다. 일반 웹(workers.dev)과 안드로이드 원스토어판은 그대로 둡니다.

## 1. 원스토어 규정 (문서 확인 내용)

| 항목 | 내용 | 출처 |
|---|---|---|
| AI 게임 | "AI로 만든 게임도 정식으로 서비스할 수 있습니다." "웹게임(HTML5)을 우선 지원합니다." 웹을 먼저 내야 한다는 **순서 규정은 문서에 없음** | [ai-game](https://onestore-dev.gitbook.io/dev/docs/apps/register-app/ai-game.md) |
| 등록 | Apps > 신규 상품 등록 → 서비스 구분 "AI를 활용한 게임 여부: 예"(**등록 때 한 번만 선택, 변경 불가**) → OS: Web → Web 상품관리 > 기본정보에 실행 URL, 제작 툴 | 같은 곳 |
| 기존 안드로이드 상품 | PID 0001013833과 **별개의 새 상품** | |
| 실행 방식 | 원스토어 호스팅 페이지가 우리 URL을 **iframe**으로 띄움. SDK 외 방법으로 앱과 통신 불가 | [pre](https://onestore-dev.gitbook.io/dev/tools/web-sdk/pre.md), [ov](https://onestore-dev.gitbook.io/dev/tools/web-sdk/ov.md) |
| 실행 URL | https, TLS 1.2+, HTTP 200. URL 바꾸면 재검증 | [main-info](https://onestore-dev.gitbook.io/dev/docs/apps/product/web/main-info.md) |
| iframe 헤더 | `Content-Security-Policy: frame-ancestors https://*.onestore.co.kr https://*.onestore.net` (도메인 전체 허용, 하나만 쓰면 검증 반려). `X-Frame-Options` 금지. meta 태그는 무시됨 | pre |
| SDK | `import { createSDK } from "https://h5sdk.onestore.net/lib/v1.2.0/onestore-h5-sdk.min.js"`(경로에 **v**), 게임 문서 최상위에서 게임 코드보다 먼저 | [lifecycle](https://onestore-dev.gitbook.io/dev/tools/web-sdk/lifecycle.md) |
| 결제 | SDK 결제만. **관리형 상품만**(구독 불가). 클라이언트 소비/복원 API 없음 → 서버가 소비. "purchase() 성공은 지급 근거가 아님" | [iap](https://onestore-dev.gitbook.io/dev/tools/web-sdk/iap.md) |
| 광고 | SDK 보상형/전면만(배너 없음). placementId 콘솔 발급(영업일 1일, **테스트 광고 ID 없음**). "rewarded는 지급 근거가 아님" → 서버 콜백 확인 후 지급 | [iaa(SDK)](https://onestore-dev.gitbook.io/dev/tools/web-sdk/iaa.md), [iaa(콘솔)](https://onestore-dev.gitbook.io/dev/docs/apps/product/monetization/iaa.md) |
| 금지 | 원스토어 결제 외 결제수단, 정당한 사유 없는 **타 마켓 링크/이미지/문구**, 앱 영역 밖 광고 | [결제](https://onestore-dev.gitbook.io/dev/docs/review/one-store-review-guideline/undefined-1.md), [앱기능](https://onestore-dev.gitbook.io/dev/docs/review/one-store-review-guideline/undefined-7.md) |
| 미지급 대응 | "결제 완료 후 미지급 시 확인 프로세스나 재지급 기능 제공" 필수 | 결제 |
| 검증 조건 | Sandbox 결제 1회 이상 해야 검증 요청 가능 | [billing test](https://onestore-dev.gitbook.io/dev/tools/billing/v21/test.md) |
| 정산정보 | 유료 상품/인앱 등록엔 정산정보 **승인** 필수 (안드로이드판에서 인앱 버튼이 막혔던 원인 후보) | [settlement](https://onestore-dev.gitbook.io/dev/docs/member/info/settlement-info.md) |

## 2. 왜 기존 웹 빌드를 그대로 못 쓰나

1. iframe 허용 헤더가 필요한데, 일반 웹은 다른 사이트가 우리 게임을 iframe으로 띄우지 못하게 두는 게 맞음.
2. 원스토어 SDK 스크립트와 로딩 순서(`initializeAsync → setLoadingProgress → startGameAsync`)가 필요.
3. 결제/광고 어댑터가 완전히 다름. 일반 웹은 결제·광고 없음.
4. 구글 로그인(OAuth 리디렉트)은 iframe 안에서 막힐 가능성이 큼.
5. Play 링크, 리뷰 버튼, PWA 설치, service worker는 원스토어판에 넣으면 안 되거나 쓸모없음.

→ **게임 코드는 하나, 빌드와 배포 주소는 분리.**

## 3. 구조

| 항목 | 결정 |
|---|---|
| 플랫폼 값 | `__PLATFORM__ = 'onestore-web'` |
| 어댑터 | `src/platform/onestore-web/` (web 어댑터를 바탕으로 결제·광고·생명주기·안전영역만 교체) |
| 빌드 | `npm run build:onestore-web` → `dist-onestore-web/` |
| 배포 | Cloudflare **별도 Worker** `gem-guardians-onestore` (예: `gem-guardians-onestore.<sub>.workers.dev`). `_headers`로 frame-ancestors 설정, 캐시 정책은 일반 웹과 같게 |
| PWA/service worker | 넣지 않음 |
| 시장 | 1차 대한민국만(`MKT_ONE`). 글로벌은 나중에(`MKT_GLB`, SDK 1.2.0 필수) |
| 랭킹 | 공용 랭킹에 참여, `players.platform = 'onestore-web'` |

### caps (onestore-web)

| cap | 값 | 비고 |
|---|---|---|
| iap | true | 원스토어 SDK |
| ads (보상형) | true | 이어하기, 무료 상품 광고 |
| banner / popupBanner | false | SDK에 배너 없음 → 이벤트 팝업 광고 칸 숨김 |
| storeLinks | null | 리뷰/평가/다른 마켓 링크 모두 숨김 |
| googleLogin (계정 연결) | false | iframe 제한. 대신 원스토어 playerId로 저장 복구(§6) |
| notifications | false | |
| haptics | false | iframe에서 vibrate 막힘 가능, 기기 테스트 후 판단 |
| appUpdate | reload | 웹이라 새로고침이면 최신 |

## 4. 생명주기 매핑

| SDK | 게임 |
|---|---|
| `sdk.on('pause', {reason})` | 기존 `platform.onPause` (BGM 정지, 자동 일시정지, 저장). reason=`ad`/`payment`도 동일 |
| `sdk.on('resume', {ringerSilent?})` | 기존 `onResume` |
| `sdk.on('exit')` | 0.5초 안에 **동기 저장** |
| `sdk.onBackPressed(fn)` | 기존 뒤로가기 처리 호출, **게임이 처리했을 때만 `true`**(200ms 안, 동기). 최상위 화면(타이틀·마을)은 `false` → 원스토어 앱이 자기 종료 확인 팝업(→ `exit` 이벤트에서 저장). 게임 종료 팝업 + `sdk.quit()`은 안 씀: SDK 1.2.0 `quit()`은 페이지당 한 번만 되어, 앱의 "홈 화면 바로가기 추가"에서 취소하면 다시 종료할 수 없었다(2026-12-07). |
| `init.safeArea` | 기존 insets |
| `init.ringerSilent` | 첫 실행 기본 음소거 여부에 반영(설정값이 있으면 설정 우선) |
| `init.locale` | 저장된 언어가 없을 때 ko/en 결정 |
| `setLoadingProgress(n)` | 기존 에셋 로더 진행률 |
| `startGameAsync()` | 프리로드 끝난 직후 1회 |
| 이벤트 등록 | **initializeAsync 전에** 등록 |
| 미지원 환경 (`err: "Platform Not Supported"`) | 개발용 PC 브라우저: dev 가짜 SDK로 대체, 프로덕션 빌드에선 "원스토어 앱에서 실행해 주세요" 안내 |

## 5. 결제

상품은 기존 13개 키 그대로, `config/products.json`에 `ids.onestoreWeb` 추가(원스토어 웹 콘솔 상품 ID). 관리형 상품만 되므로 주간/월간 패스도 지금처럼 일회성 관리형 상품.

흐름:
1. 클라이언트: 기존 `pendingPurchase` 저장 → `sdk.iap.purchase({ productId, developerPayload: '<playerId 앞부분>:<intentId>' })` (200바이트 이하).
2. 성공 시 `{purchaseId, purchaseToken, orderId, productId}`를 서버 `iap-verify`에 `store: 'onestore_web'`로 전송.
3. 서버: OAuth(client_credentials, 웹 상품의 clientId/secret) → `GET /v7/apps/{clientId}/purchases/inapp/products/{productId}/{purchaseToken}` 로 상태 확인(COMPLETED, 상품 일치, 미지급) → 소모성은 `consume`, 비소모성(스타터/4번째 슬롯/광고 제거)은 `acknowledge`만 → `purchases` 기록 unique(store, order_id) → `{txId: 'iap:{product}:{orderId}', bundle}` 반환.
4. 클라이언트 `inventory.grant(txId)` (기존과 같음).
5. 실패 처리: `user_cancelled` 조용히 닫기, `need_login` "원스토어 로그인 필요" 토스트, `already_owned` → 서버에 미처리 건 복구 요청(§5-1), `already_processing`/`timeout` → 잠시 후 재시도 안내.

### 5-1. 미지급 복구 (심사 필수 항목)

- **PNS** 엔드포인트 `onestore-pns`: SHA512withRSA 서명(라이선스 키) 검증, `environment`/`marketCode` 확인, 구매 기록 저장 후 **200 응답**. 지급은 하지 않고, 아직 지급 안 된 건이면 다음 hello에서 `pendingGrants`로 내려주거나 우편함으로 보냄. (문서: PNS는 지연·유실될 수 있어 지급 근거로 쓰지 말 것 → 서버 API로 다시 확인 후 지급)
- **크론**: `unconfirmed-purchases`를 하루 2회 조회해서, 3일 자동 취소 전에 소비/확인하고 우편함 지급.
- 상점에 **"결제했는데 아이템이 안 들어왔어요"** 버튼: 서버에 이 playerId의 미처리 건 재확인 요청.
- **2026-12-11 재검증 대응**(검증 12-10 "아이템 복구 기능 미구현"): 결제 완료 화면에서 앱을 강제 종료하면 기기는 `iap-verify`를 못 부른다.
  서버는 PNS로 결제를 이미 알고 있었지만(verified), 재실행 때 기기의 복구 호출(`iap-recover`)이 **서버 로그인 전에** 나가 서버에
  닿지 못하고 빈 목록으로 끝났다(시작 복구가 hello를 기다리지 않던 구조 - Play처럼 기기 SDK에 묻는 마켓용). 고친 것:
  - 웹 SDK에는 `queryPurchases`가 없어 서버 API로 같은 일을 한다: `iap-recover` scan = `unconfirmed-purchases`에서 이 플레이어 것
    (developerPayload 앞 8자)을 구매 조회로 확인 → 기록 → consume(소모성)/acknowledge(비소모성) → 미지급 목록. 기기는 txId로 지급.
  - 복구 시점: **앱 시작(hello 뒤, scan)**, **상점 진입(60초에 한 번, scan)**, **상점 현금 탭 맨 위 "결제했는데 아이템이 안 들어왔나요? [아이템 받기]"**
    (강제 scan, 결과 "미지급 결제 N건을 지급했어요" / "미지급 결제가 없어요"), 복귀(DB 목록, 서버에 못 닿았었으면 scan). 서버 scan은 플레이어당 분당 1번(버튼 제외).
  - 시작 때 받은 것은 메뉴에서 획득 팝업 "미지급 결제 아이템"으로 알린다(타이틀에서 토스트는 지나간다).
  - **우편 안전장치**: verified인데 30분 넘게 기기가 받아 가지 않은 다이아 묶음(dia.*)은 크론(10분마다, `onestoreWebMail`)이 우편으로.
    기기 지급 직전 `iap_claim`(claimed_at)과 우편(`onestore_web_mail_one`, mailed_at)이 같은 줄을 조건부로 바꿔 한쪽만 나간다
    (광고 보상과 같은 방식, 마이그레이션 20261212000000). 첫 구매 2배·패스·1회 팩은 기기 저장에만 있어 우편 대상이 아니다.
  - 안드로이드 원스토어판: 이미 시작·복귀·실패 30초 뒤 `queryPurchases`(관리형 상품) → 서버 검증 → 지급 → consume/acknowledge가 있었다.
    상점 진입 복구와 같은 버튼을 더했다.
- 환불: 기존 원스토어 voided-purchases 크론에 웹 clientId도 포함.

### 5-2. 기존 C-fix와 공유

안드로이드 원스토어판 서버 검증(C-fix)과 **같은 V7 API**라 `_shared/onestore.ts` 하나로 만들고 clientId만 둘(안드로이드 PID / 웹 PID). 아직 C-fix를 안 했으면 이번에 같이 끝냄.

## 6. 계정과 저장

- iframe 안 localStorage는 브라우저가 "제3자 저장소"로 분리하거나 지울 수 있음 → **클라우드 저장을 주 저장소처럼** 씀.
- 시작 시: Supabase 익명 로그인(기존) + hello에 `onestorePlayerId` 전송 → 서버가 `players.onestore_player_id`에 연결.
- 로컬 저장이 비어 있고 서버에 같은 onestorePlayerId로 저장이 있으면 **자동 복구**(충돌 화면 없이).
- 위험: playerId를 클라이언트가 보내는 값이라 위조 가능. 원스토어 문서에 서명된 플레이어 정보 API가 없음. playerId는 게임별 가명 ID라 추측이 어려워 v1은 수용. 구매 기록은 서버 검증된 구매의 playerId(developerPayload)와 대조.
- 구글 계정 연결 버튼은 숨김(§3).

## 7. 광고

- placement 2종 발급 신청: 리워드 비디오(필수), 전면(안 씀, 발급만 해도 됨).
- 보상형 흐름:
  1. 클라이언트 → 서버 `ad-request {kind}` → 서버가 하루 한도(기존 5회 등) 확인 후 `requestId` 발급, `ad_views`에 pending 기록.
  2. `sdk.ads.showRewardedAsync({ placementId, requestId })`.
  3. 원스토어 → 서버 콜백 `onestore-ad-callback`: `x-API-KEY` 일치, `x-TIMESTAMP` ±5분, `x-SIGNATURE` = HMAC-SHA256(key=API Key, `timestamp + "\n" + rawBody`) hex 검증 → requestId를 confirmed로. 2xx 응답.
  4. 클라이언트: SDK 결과가 `rewarded`면
     - **이어하기(전투 중 부활)**: 바로 부활(기다리게 하면 흐름이 끊김). 서버는 사후 확인만.
     - **재화/아이템 보상**(상점 무료 상품 등): 서버 `ad-claim {requestId}`를 최대 10초 폴링, confirmed면 지급. 시간 초과면 "잠시 후 우편함으로 지급" 토스트, 서버가 콜백 받으면 우편 발송.
  5. `dismissed`/`no_fill`/`ad_opt_out`: 보상 없음, 기존 실패 토스트.
- 광고 제거 상품: 기존 규칙 그대로(광고 없이 무료 보상).
- 테스트 광고 ID가 없으므로 **개발 중엔 dev 가짜 광고**, 실제 광고는 원스토어 앱 테스트에서만 확인.

## 8. 숨기거나 바꿀 화면 요소

- 설정의 평가하기/리뷰, Play·원스토어 앱 링크, 홈페이지/Threads 등 외부 링크: 숨김. 이용약관·개인정보처리방침·환불은 `sdk.openDeeplink(url)` 시도 → 실패하면 게임 안 텍스트 팝업으로 표시(허용 도메인 목록이 공개돼 있지 않음).
- "브라우저 데이터를 지우면…" 웹 전용 문구: 숨김(클라우드 자동 복구가 있으므로).
- 결제 수단 안내 문구: "원스토어 결제".
- 업데이트 팝업: 웹은 새로고침.

## 9. 서버 변경 요약

| 항목 | 내용 |
|---|---|
| CORS | 새 Worker 주소 추가 (iframe이어도 요청 origin은 우리 게임 주소) |
| 함수 | `iap-verify`에 `onestore_web` 분기, `onestore-pns`(신규), `ad-request`/`ad-claim`(신규 또는 기존 ad 관련 함수 확장), `onestore-ad-callback`(신규, 인증 없이 호출됨 → 서명으로 보호) |
| 테이블 | `players.onestore_player_id`(unique, null 허용), `ad_views`에 request_id/status/confirmed_at |
| 크론 | unconfirmed-purchases, voided-purchases에 웹 clientId |
| secrets | `ONESTORE_WEB_CLIENT_ID`, `ONESTORE_WEB_CLIENT_SECRET`, `ONESTORE_LICENSE_KEY`(PNS 서명 공개키), `ONESTORE_AD_API_KEY` → `npx supabase secrets set ... --project-ref jzpjqfbpqzghprqbqexp`만 사용 (Routory 금지) |
| 서버 API 주소 | 개발 `https://sbpp.onestore.net`, 상용 `https://iap-apis.onestore.net` |

## 10. 콘솔에서 쑹님이 할 일 (순서대로)

1. 정산정보 **승인** 상태 확인 (없으면 결제 불가).
2. Apps > 신규 상품 등록: AI 게임 "예", OS Web, 제목 "Gem Guardians". (안드로이드 상품과 이름이 같아도 되는지 등록 화면에서 확인)
3. 기본정보: 실행 URL(배포 후), 제작 툴, **광고 적용 여부: 예**, 화면 방향: 세로.
4. 판매정보: 안드로이드판 자료 재사용(그래픽 1024x578 1MB 이하, 아이콘 512, 스크린샷 2~8장, 설명, 판매자 정보).
5. 수익화 > In-App 정보: 13개 상품 등록 (ID는 products.json `ids.onestoreWeb`과 동일), **PNS 관리**에 Sandbox/상용 URL.
6. 수익화 > 인앱 광고: 리워드 placement 발급 신청(영업일 1일) → 발급 후 콜백 URL + API Key 등록.
7. 라이선스 관리: clientId/secret, 라이선스 키 → Supabase secrets.
8. 테스트 ID 등록(Sandbox) → 원스토어 앱 > 마이 > 이용 안내 > 웹게임 테스트 > 내 테스트 게임에서 실행, **Sandbox 결제 1회 이상**.
9. 등급분류(안드로이드판과 동일 내용), 개인정보 항목(안드로이드판 답에서 AdMob 관련 항목 대신 원스토어 광고 기준으로) 입력.
10. 검증 요청 → 승인 후 배포관리에서 판매 시작.

## 11. 단계

| 단계 | 내용 | 끝 기준 |
|---|---|---|
| A | 빌드·어댑터·생명주기·배포(결제/광고는 dev 가짜) | 원스토어 앱 웹게임 테스트에서 실행, 뒤로가기/일시정지/저장 복구 동작 |
| B | 결제(클라이언트 + 서버 검증 + PNS + 미지급 복구) | Sandbox 결제 13종 중 소모성 1, 비소모성 1 지급 확인 |
| C | 보상형 광고(requestId + 콜백) | 실제 광고 보고 이어하기, 무료 상품 지급 |
| D | 콘솔 입력, 검증 요청 | 승인 |

프롬프트: [prompt-claude-code-onestore-web.md](prompt-claude-code-onestore-web.md)

## 12. 열린 질문

- O1. 원스토어가 "웹 먼저"를 요구했다는 출처(공지/문의 답변) → 안드로이드판 정식 오픈에 영향이 있는지 확인 필요.
- O2. 서명된 플레이어 정보 API 유무(문서에 없음). 있으면 §6 위조 위험 해소.
- O3. `openDeeplink` 허용 도메인 목록.
- O4. 웹 구매에도 3일 미확인 자동 취소가 적용되는지(안드로이드 V7 문서 기준으로 적용된다고 보고 처리).
- O5. 광고 콜백 실패 시 재시도 여부(문서에 없음) → 클라이언트 rewarded + 서버 미확인 건은 로그로 모니터링.

## 13. A단계 구현 메모 (2026-12-07)

- 실행 URL: `https://gem-guardians-onestore.lorddark01-781.workers.dev/` (콘솔엔 `/`로. Workers는 `/index.html`을 `/`로 307).
- 배포 `npm run deploy:onestore-web`, 점검 `npm run check:onestore-web`(200·TLS·frame-ancestors·X-Frame-Options 없음), 흐름 테스트 `npm run test:onestore-web`(가짜 SDK).
- Workers static assets가 `_headers`를 그대로 적용함(배포 후 확인). `_headers`는 빌드 때 vite.config.js가 만든다.
- 개발: `npm run dev:onestore-web` - SDK가 "Platform Not Supported"면 가짜 SDK(`src/platform/onestore-web/fakeSdk.js`, 훅 `window.__onestoreFake`). 가짜 결제·광고도 vite dev에서만. 프로덕션은 안내 화면.
- 계정: hello `onestorePlayerId` → `onestore_restore`(토스 복구와 같은 `player_move`). 새 익명 계정 + 같은 playerId면 옛 계정 기록을 옮김 → 빈 기기는 `CloudSave.syncOnStart`가 확인 없이 서버 save를 받음. 둘 다 진행이 있으면 옮기지 않음(`notFresh`).
- exit: localStorage는 동기로 쓰고, 클라우드는 `CloudSave.flushKeepalive`가 keepalive fetch로 save-put(로그인 헤더 실림, 본문 64KB까지 - 정리 후 save 2~25KB). 넘으면 로컬에만. CORS `Access-Control-Max-Age: 7200`이라 세션 중 save-put을 한 번 했으면 preflight 없이 바로 나간다.
- playerId 노출 점검(12-07): 클라이언트는 hello 본문에만 싣는다. 서버는 `players.onestore_player_id`(RLS 본인 줄만)와 관리자 player 상세(select *)에만 있고, 랭킹·회원 번호(Supabase uid)·start 정보·지표 뷰에는 없다. restore 오류 로그는 값을 가린다.
- 약관·환불: 외부 링크 없이 게임 안 팝업(요약 + 주소), "전문 보기" = `openDeeplink` 시도(허용 도메인 O3 미확인).
- B·C 전까지 프로덕션에서 결제 상품은 안 보이고(ids.onestoreWeb 없음), 보상형 광고는 "불러오지 못했어요".

## 14. B단계(결제) 구현 메모 (2026-12-07)

- 상품 ID: `config/products.json` `ids.onestoreWeb`(서버 `_shared/products.json` 사본도). 콘솔 인앱 템플릿(2026-12-07)과 같음: 11개 등록(ID·가격이 안드로이드 원스토어와 같음), `pack_boss`·`pack_chapter`는 미등록 = null(상점에 안 보임). 콘솔에 추가하면 두 파일 다 ID를 넣는다.
- 구매 기록: `purchases.store = 'onestore_web'`, `order_id = purchaseToken`(안드로이드 원스토어와 같게), `store_order_ref = raw.purchaseId`, 답한 환경 `raw._env`(prod|test - 구매 조회 응답엔 환경 칸이 없어 운영 → 검증 서버 순으로 묻고 답한 쪽).
- 소비: 기기에 API가 없어 서버가 `iap-verify` 기록 뒤 consume(소모성)/acknowledge(비소모성 starter·slot4·adfree).
- 미지급 복구: `iap-recover`(시작(hello 뒤)·상점 진입 = scan, 상점 버튼·already_owned = 강제 scan, 복귀 = DB 목록) → 기기가 txId로 지급. 30분 넘게 안 받아 간 다이아는 우편(§5-1 12-11 재검증 대응).
- PNS `onestore-pns`: 서명 확인(signature 뺀 JSON 재직렬화 - 2026-12-07 Sandbox PNS 5건으로 확정, 원문 바이트 방식은 뺌) → 서버 API 재조회 → 기록·소비. 지급은 하지 않음. 항상 200.
- 크론 `onestoreWeb` 03:17·15:17 UTC: 미확인(지난 4일) 마무리 + 웹 환불 목록. payload로 주인을 못 찾으면 소비하지 않는다(3일 뒤 자동 취소 = 환불).
- 서버 로그인 전(payload 주인 칸이 빔)에는 결제를 시작하지 않는다 - 상점이 "서버 연결 중이에요" 안내(주인 모름 → 자동 취소 방지).
- 매출 집계: Sandbox 결제(웹 `raw._env = 'test'`, 안드로이드 원스토어 `order_id`가 `SANDBOX`로 시작)는 `v_sales_daily`(관리자 매출 표·대시보드)와 지표 `daily_kpi` 매출·결제자에서 뺀다. 결제 목록·플레이어 상세에는 그대로 보인다. 지표 매출 칸 플랫폼은 `onestore-web`(players.platform과 같게).
- Secrets(값은 문서·코드에 쓰지 않는다): `ONESTORE_WEB_CLIENT_ID`, `ONESTORE_WEB_CLIENT_SECRET`, `ONESTORE_WEB_LICENSE_KEY`(2026-12-07 입력). 기존 `ONESTORE_CLIENT_ID/SECRET`(안드로이드)는 그대로.
- 테스트 결제 스위치는 앱마다: `ONESTORE_ENV`(안드로이드, 지금 prod), `ONESTORE_WEB_ENV`(웹). 값이 정확히 `prod`일 때만 운영 결제만 받고, 그 밖·없음이면 Sandbox도 받는다. **웹 출시(판매 시작) 때 `ONESTORE_WEB_ENV=prod`로 바꾼다.**
- PNS URL(Sandbox·상용 같은 주소): `https://jzpjqfbpqzghprqbqexp.supabase.co/functions/v1/onestore-pns`

## 15. C단계(보상형 광고) 구현 메모 (2026-12-07)

- 지면: `config/platform.onestore-web.json` `ads.rewardedPlacementId` = 리워드 지면 ID(비밀 아님). 클라이언트 `src/platform/onestore-web/ads.js`.
- 흐름: `ad-request {kind}`(하루 한도, requestId = UUID, ad_views pending) → `showRewardedAsync({placementId, requestId})` →
  원스토어 → `onestore-ad-callback`(confirmed) → 오늘의 무료(shop)만 기기가 `ad-claim {requestId}`를 10초 폴링해 받음(claimed).
  못 받으면 크론 `onestoreAds`(5분마다)가 확인 2분 뒤 우편(mailed). claimed/mailed는 한쪽만 된다(조건부 update).
- 이어하기(revive)는 rewarded면 바로 지급, 서버는 사후 확인만. 광산은 닫혀 있어(`config/mine.json` enabled false) 대상이 아니다 - 열 때 kind를 추가한다.
- 한도(서버, 확인된 것만 셈): `_shared/onestore_ads.json` = config 사본(revive = items.adContinue.dailyCap, shop 1, 테스트가 같은지 본다). 층당 1회·광고 제거·경쟁 모드는 기기 규칙 그대로.
- 콜백 보호(로그인 없음, verify_jwt=false): `x-API-KEY` == `ONESTORE_AD_API_KEY`, `x-TIMESTAMP` ±5분, `x-SIGNATURE` = hex(HMAC-SHA256(API Key, timestamp + "\n" + 원문 바이트)). 실패 401, 그 밖 200.
- 콜백 URL(상용): `https://jzpjqfbpqzghprqbqexp.supabase.co/functions/v1/onestore-ad-callback`
- 개발: vite dev 가짜 SDK = 가짜 광고(`?adfail=1` 못 띄움 / `?adclose=1` 닫음 / 기본 성공). 프로덕션 번들엔 없음.
