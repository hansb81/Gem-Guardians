# Play 인앱 리뷰

실제로 즐긴 플레이어가 기분 좋은 순간에 리뷰를 남기게 한다. **Play 빌드에서만** 동작한다(원스토어·토스·웹·iOS = 아무것도 안 함).

코드: 판정 `src/game/reviewPrompt.js` · 시점·입력 잠금 `src/main.js`(`startReview`·`reviewBlocked`) · 네이티브 `platform.requestReview`(`src/platform/capacitor`) · 설정 버튼 `src/render/mainMenuScreen.js`(`rate`) · 테스트 `tests/reviewPrompt.test.js`.

## 언제
- 트리거: 10·30·60층 보스 **첫** 클리어(각 1번).
- 조건: 설치 2일째 이상(KST 날짜, 설치일 = 1일째) + 앱을 켠 횟수 3회 이상 + 직전 시도 30일 이상 + 평생 3회까지.
- 위치: 메뉴로 돌아온 뒤 0.5초(2026-12-02부터 - 보스 첫 클리어 뒤 지역 클리어 카드(docs/story.md)와 겹치지 않게 정비 팝업 "다음 층"에서는 부르지 않는다). 응답이 올 때까지 전투와 입력을 멈춘다.
- **버림(skipped)**: 위 조건이 안 맞음 - 그 트리거는 다시 안 띄운다.
- **대기(deferred)**: 튜토리얼·다른 팝업·오프라인, 또는 3분 안에 결제·광고·패배가 있었음 - 다음 메뉴 복귀(또는 다음 층) 때 조건을 다시 본다.
- 이어하기(광고·깃털)로 이어서 깬 판도 트리거로 본다. 이어하기 광고와 그 판의 패배는 '방금'으로 치지 않는다.
- API는 창이 떴는지, 썼는지 알려 주지 않는다 - 호출 시도만 센다. 실패해도 게임은 그대로(로그만).
- 8초 넘게 응답이 없으면 화면을 눌러 풀 수 있다(전투였으면 일시정지 상태로).

## 하지 않는 것(Google 정책)
- 창 앞뒤로 "마음에 드세요?", 별점 질문, 안내 팝업, 별 5개 그림, 유도 문구.
- 리뷰 대가 보상, 리뷰 여부에 따른 진행 차이.
- 버튼에서 인앱 리뷰 API 호출. 설정 > "리뷰 남기기"는 스토어 페이지만 연다(`market://`, 1.5초 안에 안 열리면 https).

## 저장(save 안 - 클라우드로 이어짐)
`reviewPrompt { attempts, lastAttemptAt, firedTriggers, pendingTrigger }`, `installedAt`(이 기록이 생긴 버전을 처음 켠 때), `sessions`(앱을 새로 켠 횟수).

## 빌드
`@capacitor-community/in-app-review`는 `android/app/build.gradle` `PLAY_ONLY_PLUGINS`로 play flavor에만 들어간다. 원스토어 산출물에 `com.google.android.play.core.review`나 플러그인이 있으면 빌드가 실패한다.

## 테스트
- 브라우저 `?dev=1`: 개발 패널 "리뷰 상태 초기화"·"리뷰 강제 트리거"(조건 무시, 화면 사정은 본다). 창은 안 뜨고 콘솔에 `[review] trigger=10F requested|skipped|deferred reason=...`.
- 실제 창: Play 내부 테스트 트랙(또는 내부 앱 공유)으로 설치 -> 첫날 10층 전까지 -> 다음 날 앱을 세 번째 이상 켠 뒤 10층 보스를 깨고 "11층으로". 이미 10층을 넘긴 계정은 30·60층.
  - Play에서 설치한 계정이어야 하고 그 계정으로 이미 리뷰를 썼으면 안 뜰 수 있다. 내부 테스트는 창은 떠도 제출이 막힐 수 있다.
- 플러그인은 실제 ReviewManager만 쓴다 - 로컬 디버그 빌드에서는 창이 안 뜨는 게 정상이다. 디버그 빌드는 chrome://inspect 콘솔에서 `Capacitor.Plugins.InAppReview.requestReview()`로 호출 연결만 본다. FakeReviewManager로 보려면 로컬 플러그인이 따로 필요하다(Fake도 창을 그리지는 않는다).
