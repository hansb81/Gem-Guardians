# 최소 버전 체크와 업데이트 안내 기획 v1 (2026-12-02)

대상: Google Play, 원스토어 (웹은 새로고침만, 토스·iOS는 자리만). 레포에 넣을 때 `docs/app-update.md`.
기준 코드: 1.0.5 (build 16). `hello`가 `appVersion`(문자열)만 받아 `players.app_version`에 적고, 막거나 알리는 기능은 없음.

## 1. 왜 필요한가
- 옛 앱은 모르는 보상 키(정령석 등)를 **조용히 버리고 txId만 소모**한다. 새 보상을 넣을수록 옛 기기에서 지급이 사라진다.
- 서버 응답 모양을 바꾸는 업데이트(패스 규칙, 환불 회수 등)를 낼 때 옛 앱을 정리할 방법이 없다.
- 버그 수정판을 내도 사용자가 스토어에 가지 않으면 그대로다.

## 2. 한 줄 요약
서버에 마켓별 `최소 빌드`와 `최신 빌드` 두 숫자를 둔다. 앱은 시작할 때 `hello`로 자기 빌드를 보내고, 서버가 **none / recommend / force** 중 하나를 돌려준다. 숫자는 관리자 페이지에서 바꾼다(앱 배포 없이).

| 서버 판정 | 조건 | 앱 동작 |
|---|---|---|
| none | 내 빌드 ≥ 최신 | 아무것도 안 함 |
| recommend | 최소 ≤ 내 빌드 < 최신 | 메뉴에서 "새 버전이 나왔어요" 팝업 [업데이트][나중에], 설정에 빨간 점 |
| force | 내 빌드 < 최소 | 타이틀에서 닫을 수 없는 팝업 [업데이트], 게임 진입 불가 |

비교는 **빌드 번호(versionCode, 지금 16)**로 한다. "1.0.5" 같은 문자열은 표시용.

## 3. 마켓별 업데이트 방법
| 마켓 | recommend | force | 안 될 때 |
|---|---|---|---|
| Google Play | Play 인앱 업데이트 **flexible**: 게임하는 동안 내려받고, 끝나면 "다시 시작" 토스트 | Play 인앱 업데이트 **immediate**: Play 전체 화면에서 설치 후 자동 재시작 | Play가 "업데이트 없음"이라고 하면(단계 출시, Play 밖 설치) 기존 `openStore()`로 스토어 페이지 |
| 원스토어 | 원스토어 상품 페이지 열기 | 같음 | 원스토어 앱이 없으면 웹 주소 `https://m.onesto.re/{상품ID}` |
| 웹 | (안 띄움) | "새 버전이 있어요" [새로고침] | - |
| 토스, iOS | 서버 숫자를 0으로 두면 항상 none | - | - |

- Play 인앱 업데이트 플러그인: `@capawesome/capacitor-app-update` (Capacitor 8 지원 버전을 Claude Code가 확인). Play 빌드에서만 부른다.
- **recommend 팝업은 Play가 실제로 "업데이트 가능"이라고 답할 때만** 띄운다. 단계 출시 중이라 아직 새 버전을 못 받는 사람에게 "업데이트하세요"가 뜨는 일을 막는다.
- 원스토어는 인앱 업데이트 API가 없어 상품 페이지로 보낸다. 주소 `onestore://common/product/{상품ID}`. 상품ID(숫자 10자리)는 원스토어 개발자센터 앱 정보에 있고 `config/platform.onestore.json`의 `onestore.productId`에 넣는다. **실기기에서 열리는지 확인 필요.**

## 4. 서버
### 4-1. 표 `app_versions`
| 칸 | 뜻 |
|---|---|
| platform (pk) | android / onestore / web / toss / ios |
| min_build int default 0 | 이보다 낮으면 force |
| latest_build int default 0 | 이보다 낮으면 recommend |
| latest_version text | 표시용 "1.0.7" |
| updated_at, updated_by | 기록 |

`players`에 `app_build int` 추가.

### 4-2. hello
- 요청에 `appBuild`(정수) 추가. 없으면(1.0.5 이하) 0으로 본다.
- 응답에 `update: { level, minBuild, latestBuild, latestVersion }` 추가. 옛 앱은 모르는 칸이라 무시한다.
- 표를 못 읽으면 level none(버전 체크 때문에 게임이 막히면 안 됨).

### 4-3. 옛 앱에 새 보상이 가지 않게 (이번 작업의 진짜 목적)
1.0.5 이하에는 업데이트 팝업이 없으므로 **강제할 수 없다.** 대신 서버가 보내지 않는다.
- 우편(`mail`)·이벤트(`events`)·바로 지급 claims에 `min_build int null` 칸.
- `hello`와 목록 함수들이 **요청한 기기의 빌드가 min_build보다 낮으면 그 항목을 빼고** 내려준다. 지급 기록은 남아 있다가 업데이트 뒤에 받는다.
- 관리자 지급 화면에 "최소 빌드" 입력. 새 종류 보상(정령석처럼 나중에 추가된 키)을 고르면 자동으로 채운다(키별 도입 빌드 표를 서버 `_shared`에 둠: spiritStones = 13 등, 실제 값은 Claude Code가 git 기록으로 확인).
- **결제 확인(iap-verify)은 절대 버전으로 막지 않는다.** 돈을 낸 사람의 지급이 걸리면 안 된다.

### 4-4. 관리자 페이지 "버전" 탭
- 마켓별 한 줄: 최근 7일 접속자의 빌드 분포(예: 16 → 82%, 14 → 15%), 최소 빌드, 최신 빌드, 표시 버전, [저장].
- 저장은 확인 한 번 더. 최소 빌드를 올릴 때는 "이 빌드 미만 N명이 게임에 못 들어갑니다" 표시.
- `min_build > latest_build`는 저장 거부.

## 5. 앱
### 5-1. 판정 시점
- 앱 시작 `hello` 직후 한 번.
- 백그라운드에서 돌아왔을 때 마지막 판정 후 6시간이 지났으면 다시(가벼운 재확인, 구현 방식은 Claude Code 제안).
- 서버에 못 닿으면: 마지막으로 받은 `minBuild`를 기기에 저장해 두고 그것으로 판정. 저장값도 없으면 통과.

### 5-2. force 화면
- 타이틀 화면 위 팝업. X 없음, 바깥 탭 무시, 뒤로가기 = 종료 확인.
- 문구(ko): 제목 **업데이트가 필요해요** / 본문 "새 버전에서 게임을 이어갈 수 있어요. 진행 상황은 그대로 유지돼요." / 버튼 [업데이트]
- en: **Update required** / "Please update to keep playing. Your progress is safe." / [Update]
- ja: **アップデートが必要です** / 「最新バージョンでゲームを続けられます。進行状況はそのまま残ります。」/ [アップデート]
- 스토어에서 돌아왔는데 아직 옛 버전이면 팝업 유지.
- 팝업 아래 작은 글씨로 현재 버전과 필요한 버전(`1.0.5 → 1.0.7`).

### 5-3. recommend
- 메인 메뉴 진입 후, 출석·이벤트 자동 팝업이 다 닫힌 다음. **같은 latestBuild에 대해 하루(KST) 1번, 최대 3번.** 전투 중에는 안 띄움.
- ko: **새 버전이 나왔어요** / "업데이트하면 새 콘텐츠와 수정 사항이 적용돼요." / [업데이트] [나중에]
- en: **A new version is available** / "Update to get new content and fixes." / [Update] [Later]
- ja: **新しいバージョンがあります** / 「アップデートすると新しいコンテンツと修正が反映されます。」/ [アップデート] [あとで]
- Play flexible: [업데이트]를 누르면 팝업을 닫고 계속 플레이. 다운로드가 끝나면 메뉴에서 토스트 "업데이트 준비 완료 [다시 시작]". **전투 중에는 재시작을 권하지 않고** 메뉴로 돌아왔을 때 보여 준다.
- 설정 > 게임 정보에 "새 버전 1.0.7" 줄과 [업데이트] 버튼, 설정 아이콘에 빨간 점.
- 인앱 리뷰 요청과 같은 메뉴 진입에 겹치면 업데이트 안내가 먼저, 리뷰는 다음 기회로.

### 5-4. 다른 기기의 새 버전 세이브
클라우드 세이브에 `appBuild`를 같이 올린다. **내 빌드보다 높은 빌드가 올린 세이브를 내려받게 되면** 불러오지 않고 force와 같은 팝업을 띄운다(옛 앱이 새 필드를 지운 채 다시 올리는 사고 방지).

## 6. 운영 규칙 (쑹)
1. 새 버전을 스토어에 올리고 **출시가 100% 풀린 것을 확인한 뒤** 관리자 페이지에서 그 마켓의 `최신 빌드`를 올린다. Play와 원스토어는 심사 시점이 달라서 따로 올린다.
2. `최소 빌드`는 평소엔 건드리지 않는다. 올리는 경우: 옛 버전에 재화가 깨지는 버그가 있을 때, 서버 응답을 옛 앱이 못 읽게 바꿀 때. 올리기 하루 전에 공지 우편.
3. 새 종류 보상을 우편·이벤트로 줄 때는 `최소 빌드`를 채운다(관리자 화면이 자동으로 채움).
4. 이 기능이 들어간 첫 버전(예: 1.0.6 = build 17)이 충분히 퍼진 뒤에야 force가 실제로 동작한다. 그 전 버전은 4-3의 "안 보내기"로만 보호된다.

## 7. 단계
| 단계 | 내용 | 배포 |
|---|---|---|
| A 서버 | 표, hello `appBuild`/`update`, 관리자 action, 테스트 | `db push --linked` → `functions deploy hello admin`. 옛 앱에 영향 없음 |
| B 앱 | 판정, force·recommend 팝업, Play 인앱 업데이트, 원스토어 링크, 웹 새로고침, 문구 ko/en/ja | 새 AAB/APK |
| C 보호 | 우편·이벤트·claims `min_build` 걸러 내기, 관리자 버전 탭과 지급 화면 입력, 세이브 `appBuild` | 서버 + 관리자 페이지 + 앱 |

## 8. 확인할 것
- [ ] 원스토어 상품ID와 `onestore://common/product/{id}`가 실기기에서 열리는지
- [ ] Play 인앱 업데이트는 **내부 테스트 트랙(내부 앱 공유)** 에서만 시험 가능: 낮은 versionCode를 설치한 뒤 높은 것을 올려서 확인
- [ ] 원스토어 빌드에 Play 업데이트 라이브러리가 들어가도 심사에 문제없는지(호출은 Play 빌드에서만)
- [ ] 개인정보처리방침: 새로 모으는 정보 없음(앱 버전은 이미 수집 중)

## 9. A단계 판정 (2026-12-02)
- 관리자 action 이름: `version.list`(viewer), `version.set`(owner). 기존 `event.save` 등과 같은 점 표기.
- `latest_version` 처음 값 null, `version.set`에서 빼고 보내도 null.
- 표를 못 읽거나 줄이 없으면(모르는 플랫폼 포함) `update = { level: 'none', minBuild: null, latestBuild: null, latestVersion: null }`.
  B단계 앱은 **minBuild가 숫자일 때만** 저장값(§5-1)을 덮어쓴다.
- 판정은 요청의 `platform`으로 한다(players에 저장된 값을 다시 찾지 않음). 없거나 모르는 값이면 위의 none.
- 빌드 분포: 최근 7일 접속, 삭제 계정 제외(정지 계정은 포함). `app_build` null(이 기능 배포 전에 마지막 접속)은 0으로 센다.
  C단계 관리자 화면에서 null/0은 "옛 앱(16 이하)"으로 표시.
- 웹: 서버는 판정대로 recommend도 내려준다. 웹에서 recommend를 띄우지 않는 것은 B단계 앱이 한다.
- 마이그레이션 `20261202020000_app_versions.sql`.

## 10. B단계 판정 (2026-12-02)
- Play flexible 다운로드 끝 = 토스트 대신 닫을 수 있는 작은 팝업 "업데이트 준비 완료" [다시 시작](토스트에 버튼이 없어서).
  다 받아 두고 [다시 시작]을 안 누른 채 껐다 켜면 `update.check()`가 installStatus DOWNLOADED를 보고 다시 띄운다.
  본문 ko "다시 시작하면 새 버전이 적용돼요." / en "Restart to apply the new version." / ja "再起動すると新しいバージョンが適用されます。"
- 원스토어 상품ID가 비었을 때 [업데이트] = 토스트 "스토어에서 업데이트해 주세요" / "Please update from the store." / "ストアからアップデートしてください。"
- force 팝업 아래 버전 줄 = `현재 버전 → latestVersion`(최소 빌드의 버전 문자열은 서버에 없음), latestVersion이 없으면 `build {minBuild}`.
- 복귀 재확인: force면 복귀할 때마다, 아니면 마지막 판정 뒤 6시간이 지났을 때. 전투 중 복귀면 메뉴(타이틀)로 돌아왔을 때 부른다.
  hello를 다시 부르되(`helloUpdate`) **응답의 update만** 쓴다 - net.hello·features는 그대로라 클라우드 세이브 판정·미지급 복구·자동 팝업이 다시 돌지 않는다.
- 전투 중에 force가 되면 메뉴로 돌아올 때까지 기다린다. 메뉴에서 force를 띄울 때 정비·랭킹 창은 닫는다.
- 원스토어 `update.check()` = 늘 받을 수 있음(확인 API 없음) - §6-1(출시 100% 확인 뒤 최신 빌드 올리기)을 꼭 지킨다.
- iOS `update` = 받을 수 없음, 아무것도 안 함. 웹 = 새로고침(recommend는 안 띄움).
- 이벤트 목록을 못 받았으면 이벤트 자동 팝업 차례는 끝난 것으로 보고 recommend를 띄운다.
- 설정 빨간 점·게임 정보 "새 버전" 줄 = recommend이고 받을 수 있을 때만.
- 개발 패널의 level 강제는 기기에 저장하지 않는다(다음 실행에 force가 남지 않게).
- 기기 저장 키 `appUpdate` = { minBuild, rec: { build, day(KST), n } } - 클라우드 세이브와 따로.
- Play 플러그인 `@capawesome/capacitor-app-update@^8.1.1`(Capacitor 8). 원스토어 `config/platform.onestore.json` onestore.productId = 0001013833.

## 11. C단계 판정 (2026-12-02)
- 기기 빌드 = 요청마다 보낸 appBuild(§12에서 바꿈).
- 키별 도입 빌드(`_shared/app_keys.ts`): spirits·spiritStones = 빌드 8(b3ae4ab, 2026-11-24, 공개 출시 전), levels = 아직 없음.
  **16(appBuild를 안 보내는 마지막 빌드) 이하에 들어온 키는 자동 min_build를 걸지 않는다** - 옛 앱은 0으로 보여서 막으면
  정령석을 이미 받는 1.0.5까지 막힌다. 그래서 지금 자동으로 채워지는 키는 없다(17 이후에 들어오는 키부터).
- 출석(att-status·att-claim): min_build로 미룰 수 없어서 그 빌드가 못 받는 키를 보상표에서 뺀다(지금 빠지는 키 없음).
  **메모: 나중에 출석 보상에 새 키(빌드 17 이후 도입)를 넣을 때 빼기로 둘지, 업데이트 뒤 따로 받게 할지 다시 정한다.**
- 저장 = 입력값과 자동값 중 큰 것(관리자가 자동값보다 낮게 내릴 수 없다).
- 우편·이벤트 받기에서 `updateRequired`가 오면 앱은 목록을 새로고침한다(그 항목이 빠진다). 따로 문구는 없음.
- 클라우드 세이브: save-put이 `app_build`를 적고 save-get·충돌 응답이 `appBuild`를 준다. 더 높은 빌드의 세이브를 불러오려 하면
  `applyServer`가 불러오지 않고 업로드를 멈추고 force 팝업(버전 줄 = `현재 → build N` 또는 latestVersion). 기기에 저장하지 않고
  다음 시작 때 세이브 판정이 다시 본다. 계정 전환 중에 걸리면 전환은 되고 세이브는 안 바뀐 채 force 팝업.
- 관리자 "버전" 탭: 분포의 0 = "옛 앱(16 이하)", 최소 빌드를 올리면 확인창에 최근 7일 접속자 중 그 빌드 미만 인원.

## 12. 기기 빌드 판정 = 요청마다 보낸 appBuild (2026-12-02)
- 앱: `src/net/api.js` `call()`이 모든 요청 body에 `appBuild: GAME_INFO.build`를 싣는다.
- 서버: hello(startInfo)·mail-list·event-list·claims-pending·mail-claim·event-claim·att-status·att-claim은 `appBuildOf(body.appBuild)`로 판정
  (없거나 잘못된 값 = 0 = 옛 앱). SQL `mail_claim`·`event_claim`·`event_list`는 `p_build int default 0` 인자로 받는다.
- 이유: 한 계정을 빌드 17 기기와 옛 기기에서 같이 쓰면, `players.app_build`(마지막 hello)로는 옛 기기에도 새 보상이 내려갈 수 있다.
- `players.app_build`는 관리자 "버전" 탭 분포 통계용으로만 남긴다.

