# 지표 수집 기획 v1 (2026-12-02)

대상: 모든 마켓(Play, 원스토어, 웹, 토스). 레포에 넣을 때 `docs/metrics.md`.
목적: 홍보한 날 설치가 늘었는지, 들어온 사람이 남는지(D1/D7), 어디서 그만두는지(튜토리얼, 층), 어떤 오류가 나는지를 관리자 페이지 한 탭에서 본다.

## 0. 원칙
- **새 서버 호출을 만들지 않는다.** 이미 부르는 `hello`(시작·복귀)와 `save-put`(5분 간격 업로드)에 작은 `metrics` 묶음을 얹는다. 무료 한도(Edge 호출 월 50만)를 더 쓰지 않는다.
- **플레이어별 원본은 짧게, 합계는 오래.** 하루 한 줄(player_days)은 120일만 두고, 매일 밤 코호트·층 합계로 줄여서 그것만 오래 둔다.
- **다시 보내도 두 번 세지 않는다.** 기기는 "오늘 합계"를 보내고 서버는 큰 값으로 덮는다(GREATEST).
- 외부 분석 SDK(Firebase 등)는 넣지 않는다. 네이티브 비정상 종료(크래시·ANR)는 **Play Console Android vitals**가 이미 모으므로 그걸 본다(피처링 심사도 이 값을 본다).

## 1. 지금 이미 있는 것
| 있는 것 | 쓸 수 있는 지표 |
|---|---|
| `players.created_at`(첫 접속 = 설치), `platform`, `app_build`, `last_seen_at` | 일별 신규, 마켓별 비율, 빌드 분포 |
| `saves.summary`(최고 층 등) | 현재 최고 층 분포 |
| `purchases`, `v_sales_daily` | 매출, 결제자 |
| 관리자 대시보드(오늘 접속·신규·매출) | 오늘 숫자 |

**없는 것:** 날마다 누가 접속했는지(last_seen은 덮어써서 D1/D7 계산 불가), 튜토리얼 완료, 층별 실패, 플레이 시간, JS 오류.

## 2. 모을 것
### 2-1. `player_days` (플레이어 × KST 날짜 한 줄, 120일 보관)
| 칸 | 뜻 |
|---|---|
| player_id, day | pk. players 삭제 시 같이 삭제 |
| platform, app_build | 그날 마지막 값 |
| sessions | 앱 시작·복귀 횟수 |
| play_sec | 전투 화면에 있던 초(일시정지·백그라운드 제외) |
| clears, fails | 그날 층 클리어·패배 수 |
| best_floor | 그날 끝 최고 층 |
| ads | 보상형 광고 본 수 |
| floors jsonb | 그날 층별 `{ "12": [클리어, 패배] }`. **8일 뒤 null**(밤 정리에서 합계로 옮긴 뒤) |

### 2-2. `players`에 추가
- `tutorial_done_at timestamptz`: 튜토리얼 완료(건너뛰기 포함, `tutorial_skipped bool`로 구분)
- `best_floor int`: 마지막으로 받은 최고 층
- `metrics_excluded bool default false`: 쑹·테스터 기기 제외(관리자 플레이어 상세에 스위치)

### 2-3. 합계 표 (오래 보관)
- `cohort_days(cohort_day, platform, installs, d1, d3, d7, d14, d30)`: 설치일별 잔존. 밤마다 최근 31일 코호트를 다시 계산해 덮어쓴다.
- `floor_weeks(week, floor, clears, fails, players)`: 주(KST 월요일 시작)별 층 클리어·패배. 실패율 = fails / (clears + fails).
- `daily_kpi(day, platform, dau, new, play_sec_avg, sessions_avg, payers, revenue)`: 하루 요약.

### 2-4. `client_errors` (JS 오류, 최대 2,000줄)
| 칸 | 뜻 |
|---|---|
| hash pk | 메시지 + 첫 스택 줄 해시 |
| message(300자), stack(800자) | 잘라서 |
| platform, app_build | 마지막 값 |
| count, players(대략), first_at, last_at | |
- 기기: `window.onerror`, `unhandledrejection`을 모아 **같은 해시는 세션당 1번**, 한 번 보낼 때 최대 5개. 개인 정보(닉네임, uid, 쿠폰 코드)가 메시지에 섞이지 않게 숫자·긴 문자열은 `#`로 바꿔서 보낸다.
- 2,000줄이 차면 새 해시는 버리고 count만 올린다. 90일 넘게 안 나온 줄은 밤 정리에서 지운다.

## 3. 기기 쪽
- 오늘(KST) 카운터를 **기기 저장소**에 둔다(클라우드 세이브에 넣지 않음). 날짜가 바뀌면 어제 묶음을 한 번 더 보낸 뒤 비운다.
- `hello`와 `save-put` body에 `metrics: { day, sessions, playSec, clears, fails, ads, bestFloor, floors, tutorial: 'done'|'skipped'|null, errors: [...] }`. 서버는 `day`가 오늘 또는 어제(KST)일 때만 받는다(시계 조작·오래된 묶음 무시).
- 가이드(docs/guide.md 1-5): `guides: { [id]: { start, done, skip, later } }` 하루 횟수(있을 때만 실음). **서버 `metricsOf`는 아직 이 키를 버린다** - 저장 칼럼·검사는 서버 작업으로 따로.
- 경쟁 모드 판은 층 지표에 넣지 않는다(sessions·play_sec에는 넣음).
- 개발 빌드(?dev=1)와 웹 localhost는 보내지 않는다.

## 4. 밤 정리 (pg_cron, 매일 04:10 KST, SQL만, Edge 호출 없음)
1. 8일 지난 `player_days.floors` → `floor_weeks`에 더하고 null로.
2. 최근 31일 코호트 → `cohort_days` 다시 계산(제외: banned, deleted, metrics_excluded, merged).
3. 어제 → `daily_kpi`.
4. 120일 지난 `player_days` 삭제, 90일 안 나온 `client_errors` 삭제.

## 5. 관리자 "지표" 탭
1. **맨 위 카드:** 어제 DAU, 신규, 평균 플레이 시간, D1(그제 코호트), D7(8일 전 코호트). 마켓 필터(전체/Play/원스토어/웹/토스).
2. **설치와 잔존 표:** 최근 30일 코호트별 설치 수, D1·D3·D7·D14·D30 %. 아직 안 지난 칸은 비움. **날짜 옆에 메모**(예: "12/3 스레드 영상") 칸을 두어 홍보한 날을 표시(`kpi_notes(day, text)`).
3. **깔때기:** 설치 → 튜토리얼 완료(건너뛰기 비율 따로) → 1·5·10·20·30·50·100층 도달. 기간 = 선택한 코호트 범위.
4. **어디서 그만두나:** 7일 이상 안 들어온 사람의 마지막 최고 층 분포(막대). 층별 실패율 표(최근 4주, 60% 넘는 층 빨간색). 밸런스 손볼 층을 찾는 용도.
5. **오류:** count 상위 20개(메시지, 빌드, 마지막 발생). 새 빌드에서 처음 나온 오류는 표시.
6. **CSV 내려받기:** 코호트 표, 층 표(피처링 신청서·피치 덱용).

## 6. 서버 용량 계산
가정: Postgres 한 줄에 헤더 24바이트 + 칸 값 + 정렬 여백, pk 인덱스 포함.

| 표 | 한 줄 크기(추정) | 줄 수 | DAU 100 | DAU 1,000 | DAU 5,000 |
|---|---|---|---|---|---|
| player_days (floors 없음) | 약 130B | DAU × 120일 | 1.6MB | 16MB | 78MB |
| player_days.floors (8일만) | +약 200B | DAU × 8일 | 0.2MB | 1.6MB | 8MB |
| floor_weeks | 약 60B | 층 약 150 × 52주/년 | 0.5MB/년 | 0.5MB/년 | 0.5MB/년 |
| cohort_days, daily_kpi | 약 80B | 365 × 마켓 4 × 2/년 | 0.2MB/년 | 0.2MB/년 | 0.2MB/년 |
| client_errors | 약 1.2KB | 최대 2,000 | 최대 2.4MB | 최대 2.4MB | 최대 2.4MB |
| **합계(1년째)** | | | **약 5MB** | **약 21MB** | **약 90MB** |

- 원본을 120일로 자르므로 **1년이 지나도 거의 늘지 않는다**(합계 표만 해마다 1MB 미만 증가).
- 비교: 지금 가장 큰 것은 클라우드 세이브(플레이어당 압축 후 수 KB~10KB대 + 백업 3개). 지표는 DAU 1,000 기준 그보다 훨씬 작다.
- Supabase 무료 DB 500MB 기준: DAU 1,000까지는 지표가 5% 이내. DAU 5,000이면 `player_days` 보관을 60일로 줄여 약 40MB로 맞춘다(설정값 하나).
- 호출 수: 0 증가(hello·save-put에 얹음). 요청 크기는 평소 300B, 오류가 있을 때 최대 약 5KB.
- **실제 크기 확인 방법**: 배포 후 관리자 "지표" 탭 아래에 `pg_total_relation_size`로 표별 크기를 보여 준다(DB 전체 크기 포함).

## 7. 개인정보·스토어 신고
- 새로 모으는 것: 앱 이용 기록(접속일, 플레이 시간, 층 결과, 광고 시청 수), 오류 기록. 둘 다 익명 계정 id에 묶임(오류 표는 묶지 않음).
- Play 데이터 보안: "앱 활동 > 앱 상호작용"(분석), "앱 정보 및 성능 > 비정상 종료 로그·진단"(분석) 추가. 공유 없음, 전송 중 암호화, 삭제 요청 가능.
- 개인정보처리방침: 처리 항목·목적(서비스 개선, 오류 수정)·보관(이용 기록 120일, 합계는 개인 식별 불가) 한 단락. 원스토어도 같은 방침 주소.
- 계정 삭제(me-delete) 때 player_days 같이 삭제(FK cascade).

## 8. 단계
| 단계 | 내용 | 배포 |
|---|---|---|
| A 서버 | 표, hello·save-put의 metrics 받기, 밤 정리 cron, 테스트 | db push → functions deploy hello save-put. 옛 앱은 metrics를 안 보내니 영향 없음 |
| B 앱 | 기기 카운터, 오류 수집, 튜토리얼·층·광고·세션 기록 | 다음 AAB/APK |
| C 관리자 | 지표 탭, 홍보 메모, 테스터 제외 스위치, 표 크기 | deploy:admin |

## 9. 참고 숫자 (판단용, 공식 기준 아님)
캐주얼 퍼즐 게임에서 흔히 인용되는 범위는 D1 30~40%, D7 10~15%, D30 3~6%다. Google은 피처링 기준 숫자를 공개하지 않으므로 이 숫자는 우리 게임이 나아지는지 보는 데만 쓴다.

## 10. 홍보 효과 재기 (코드 없음)
- 스레드·유튜브·X에 올리는 Play 링크에 UTM을 붙인다: `https://play.google.com/store/apps/details?id=com.teamsdb.gemguardians&utm_source=threads&utm_campaign=story_1202`. Play Console > 통계 > **획득 보고서**에서 출처별 방문·설치를 본다.
- 관리자 지표 탭의 날짜 메모와 함께 보면 "그날 신규가 늘었는지"를 확인할 수 있다.
- 앱 안에서 유입 출처를 받는 Install Referrer는 v2(필요해지면).
