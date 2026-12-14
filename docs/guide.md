# 가이드 시스템 기획 v1 (신규 유저 안내 · 해금 안내)

작성 2026-12-14 · 기준 레포 main 9b43d50 (1.0.8, 환생 enabled:true 머지됨)
구현 프롬프트: `plan/guide/prompt-claude-code-guide-A.md` → `-B.md` → `-C.md` (순서대로)
레포 사본 위치(권장): `docs/guide.md`

---

## 0. 한 줄 요약

인게임 튜토리얼(docs/tutorial.md)과 **같은 화면 문법**(딤 + 스포트라이트 + 봉인의 정령 말풍선 + 손가락)을 쓰는 **가이드 엔진 하나**를 만들고, 그 위에 가이드 4개를 데이터(config)로 얹는다. 도움말엔 환생 쪽을 추가한다.

| # | 가이드 id | 언제 | 어디서 | 끝 |
|---|---|---|---|---|
| 1 | `menuTour` | 처음 마을(메인 메뉴)에 들어왔을 때 | 마을 | 플레이 → 일반 모드 누르기 → 기존 인게임 튜토리얼로 이어짐 |
| 2 | `growth` | 1층 첫 클리어 팝업 | 층 클리어 정비 팝업 | 수호자 1회 강화 → 정령 탭 설명 → [다음 층] |
| 3 | `comp` | 경쟁 모드가 처음 열렸을 때(최고층 20) | 클리어 팝업 → 마을 | 플레이 → 경쟁 모드 칸 강조 |
| 4 | `rebirth` | 처음 환생 가능해졌을 때(이번 판 500층) | 클리어 팝업 → 마을 | 제단 → 환생 버튼 → 확인 팝업 설명(결정은 유저) |
| 5 | (도움말) | — | 설정 > 도움말 | "환생" 쪽 추가 (ko/en/ja) |
| 6 | **비어 있음** | 추가 후보는 9장 | | |

---

## 1. 공통 규칙 (엔진)

### 1-1. 화면
- 기존 튜토리얼 그림을 그대로 쓴다: `assets/ui/tutorial/` (hl_frame 9-slice, guide_box, portrait_frame + guide_spirit 4f, hand, tap_ring, arrow, next_tri, btn_skip). **새 아트 없음, 새 색 없음.**
- 딤 `#0d0a10` 72%, 대상만 구멍. 구멍 이동 200ms ease-out(튜토리얼과 같은 코드 재사용).
- 말풍선은 대상과 겹치지 않게 위/아래 자동. 화자 = 봉인의 정령.
- 타자 효과 30ms/글자, 탭 = 전체 표시, 나타난 뒤 0.4초 입력 무시(연타 방지).

### 1-2. 스텝 종류
| type | 동작 | 다음으로 넘어가는 조건 |
|---|---|---|
| `info` | 설명만. 아무 곳이나 탭 | 탭 |
| `tap` | 구멍 안 대상만 눌린다(손가락 tap 반복). 다른 입력은 무시 + 손가락 한 번 크게 | 대상의 **실제 동작이 일어남**(팝업 열림, 강화 성공 등). 대상 판정은 원래 화면 코드가 하고 가이드는 그 결과 이벤트만 본다 |
| `wait` | 아무것도 안 그림(딤 없음) | 지정 이벤트(예: `modePopupOpen`, `menuArrived`) |
| `choice` | 말풍선 안 버튼 2개 [주] [보조] | 누른 버튼. 주 = 다음 스텝, 보조 = 가이드 보류(4장 "나중에") |

- 입력 가로채기는 **가이드가 먼저 보고**, 통과시킬 입력(구멍 안 탭)만 원래 핸들러로 넘긴다. 뒤로가기(Android) = 건너뛰기 확인과 같음.
- 오른쪽 위 **건너뛰기** 버튼(btn_skip, 튜토리얼과 같은 위치·그림). 누르면 바로 끝(확인 팝업 없음 — 가이드는 짧고 도움말에 같은 내용이 있음). 끝낸 가이드는 `seen`.
- 가이드 하나 = 스텝 몇 개(3~9개). 한 스텝 글은 두 줄 안팎.

### 1-3. 저장
```js
guide: { seen: ['menuTour', 'growth'], pending: ['comp'] }   // playerState, 클라우드 세이브에 더하기만
```
- `seen` = 끝났거나 건너뛴 가이드(다시 자동 실행 안 함).
- `pending` = "나중에"로 미룬 가이드(3·4번). 마을에 들어올 때 한 번 자동 실행하고 `seen`으로 옮긴다.
- 중간에 앱을 끄면 seen에 안 들어가 다음에 처음부터(튜토리얼과 같은 단순 규칙). 단 `growth`는 1층 클리어 팝업에서만 뜨므로, 끊기면 seen 처리(다시 1층 클리어할 일이 없음).
- **기존 세이브 마이그레이션**(guide 필드 없음):
  - `tutorial.done === true` 또는 bestFloor > 1 → `menuTour`, `growth` seen.
  - bestFloor ≥ 20(경쟁 해금 층) → `comp` seen. (이미 메뉴의 경쟁 모드를 본 사람)
  - bestFloor ≥ 500 이고 rebirth.count === 0 → `rebirth`를 **pending**으로(이번 업데이트에 환생이 새로 생겼으니 다음 마을 진입 때 한 번 안내). count ≥ 1이면 seen.
- 서버(save-put)는 모르는 필드를 그대로 저장하는지 확인만(필드 추가뿐).

### 1-4. 다른 자동 팝업과의 순서 (마을)
마을 자동 팝업 순서(main.js 루프): 저장 충돌 → 연결 권유 → 알림 이동/알림 안내 → 출석 → 이벤트 → 업데이트 → 정령 소급 안내 → 리뷰.
- **가이드는 저장 충돌·연결 권유·강제 업데이트 다음, 나머지(알림 안내·출석·이벤트·리뷰)보다 먼저.** 가이드가 도는 동안 그 팝업들은 기다린다.
- 신규 유저는 지금도 `tutorial.done=false`라 출석·이벤트·알림 팝업이 안 뜨므로 `menuTour`와 겹치지 않는다(확인만).
- 연출 중(문 열림 페이드, 제단 탭 연출, 상자 열기)에는 시작하지 않는다.

### 1-5. 지표
`metrics.guide(id, 'start'|'done'|'skip'|'later')` 하루 묶음에 추가(docs/metrics.md, tutorial과 같은 방식). 신규 유저 이탈 지점 확인용.

### 1-6. 개발 패널
`?dev=1` 패널: "가이드 초기화"(seen/pending 비움), 가이드별 "지금 실행" 버튼(마을에서).

---

## 2. 가이드 1 — `menuTour` (처음 마을 진입)

**조건:** scene = menu, `menuTour` not seen, 다른 팝업·연출 없음. 신규 설치 = 타이틀 → 마을 첫 화면에서 바로.
**순서 목표:** 마을 구조 → 마지막에 "플레이"를 직접 누르게 해서 1층(오프닝 이야기 → 인게임 튜토리얼)으로 자연스럽게 이어진다.

| # | type | 구멍(대상) | 말풍선 ko | en |
|---|---|---|---|---|
| 1 | info | 없음 | **봉인의 정령** — 여기는 수호자들의 마을이에요. 중요한 곳만 빠르게 알려 드릴게요. | This is the guardians' village. Let me show you the important spots. |
| 2 | info | 재화 바 + arrow | **재화** — 골드는 수호자 강화에, 다이아는 상점에서 써요. | Gold upgrades guardians. Diamonds are spent in the shop. |
| 3 | info | 왼쪽 열 4칸(출석·이벤트·우편·임무) 한 구멍 | **매일 받는 보상** — 출석, 이벤트, 우편, 임무 보상은 여기서 받아요. 빨간 점이 보이면 받을 게 있어요! | Attendance, events, mail and missions live here. A red dot means a reward is waiting! |
| 4 | info | 오른쪽 열(설정·상점·광산) | **설정과 상점** — 소리·언어·계정·도움말은 설정에, 아이템과 패키지는 상점에 있어요. | Settings has sound, language, account and Help. Items and packs are in the shop. |
| 5 | info | 제단(altar hitArea + 이름판) | **수호의 제단** — 수호자 레벨을 올리고 정령을 장착하는 곳이에요. | The Guardian Altar: level up guardians and equip spirits here. |
| 6 | info | 보물상자(chest hitArea + 이름판) | **보관함** — 가진 아이템을 보고 전투 아이템 칸에 장착해요. | The Vault: check your items and equip them to battle slots. |
| 7 | info | 원석(crystal + 랭킹 이름판) | **랭킹** — 가장 깊이 내려간 순위를 볼 수 있어요. | Rankings: see who has gone the deepest. |
| 8 | tap | 플레이 버튼 + hand | **출발!** — 준비됐다면 플레이를 눌러 첫 전투를 시작해요. | Ready? Tap Play to start your first battle. |
| 9 | tap | 모드 팝업의 일반 모드 칸 + hand | **일반 모드** — 처음엔 일반 모드로! 경쟁 모드는 20층에 도달하면 열려요. | Start with Normal mode. Competitive mode opens at floor 20. |

- 9번 탭 = 원래 `startNormalGame` → 1층 → 오프닝 이야기 → 인게임 튜토리얼(지금 그대로). 9번 탭 순간 `menuTour` seen.
- 광산이 잠겨 있으면(지금 상태) 4번 구멍에 광산도 들어가지만 글에서 언급하지 않는다. 광산을 열면 문구에 추가.
- 경쟁 모드 칸은 9번에서 잠긴 그림 그대로(설명만).
- 건너뛰기 → seen, 아무 것도 안 연다(유저가 직접 플레이).
- 10번은 넣지 않는다: "도움말은 설정에" 안내는 4번 글에 포함.

---

## 3. 가이드 2 — `growth` (1층 클리어 → 레벨이 왜 필요한가)

**조건:** 층 클리어 정비 팝업(context `floorClear`)이 1층에서 처음 열림, `growth` not seen, 연습/경쟁 판 아님. 튜토리얼을 건너뛴 사람도 똑같이 뜬다.
**목표:** "적은 층마다 강해진다 → 수호자 레벨이 공격력 → 정령은 덤 효과"를 **직접 한 번 강화**하며 이해.

| # | type | 구멍 | 말풍선 ko | en |
|---|---|---|---|---|
| 1 | info | 팝업 위쪽 상황 줄 + 골드 | **1층 클리어!** — 잘했어요! 하지만 층을 내려갈수록 적의 HP가 점점 늘어나요. | Floor 1 cleared! But enemies get tougher on every floor. |
| 2 | info | 수호자 목록(5줄) | **수호자 레벨** — 수호자는 레벨이 오를 때마다 공격력이 세져요. 퍼즐 실력만으로는 깊이 못 가요. | Each level makes a guardian hit harder. Puzzle skill alone won't take you deep. |
| 3 | tap | 첫 줄(빨강) [강화] 버튼 + hand | **강화해 보기** — 방금 번 골드로 레벨을 올려 보세요! | Spend the gold you just earned. Tap Upgrade! |
| 4 | info | 같은 줄의 공격력 숫자 | **세졌어요!** — 공격력이 올랐죠? Lv20·35·50이 되면 수호자 모습도 바뀌어요. | See the attack go up? Guardians change looks at Lv20, 35 and 50. |
| 5 | info | 일괄 강화 버튼 | **일괄 강화** — 골드를 다섯 수호자에게 고르게 나눠 써요. 바쁠 땐 이 버튼! | Upgrade All spreads your gold evenly over all five. |
| 6 | tap | 정령 탭 + hand | **정령** — 이번엔 정령 탭을 눌러 보세요. | Now tap the Spirits tab. |
| 7 | info | 정령 탭 본문 | **정령** — 정령은 수호자를 돕는 동료예요. 10층마다 보스를 처음 쓰러뜨리면 정령을 받아요. 장착하고 레벨을 올리면 공격·골드·성벽 효과가 커져요. 수호자와 같은 색이면 효과 1.25배! | Spirits help your guardians. Beat a boss for the first time every 10 floors to get one. Equip and level them for bigger effects. Same color as the guardian = 1.25x! |
| 8 | tap | [다음 층] 버튼 + hand | **계속 내려가요** — 막히면 패배 화면이나 마을의 수호의 제단에서도 강화할 수 있어요. 다음 층으로! | Stuck? You can also upgrade from the defeat screen or the Altar. On to the next floor! |

- 3번: 첫 줄 강화가 **가능한 골드가 없으면**(밸런스 바뀐 경우) 3·4번을 건너뛰고 5번으로. 지금 1층 클리어 골드로 Lv1→2 가능한지 구현 때 확인(가능해야 정상).
- 3번에서 강화 성공 이벤트(upgradeStatue true)를 받으면 다음. MAX/일괄 버튼은 막는다.
- 6번: 정령 탭이 잠겨 있으면(`HUD_CONFIG.spiritTab.locked`, 지금 false) 6·7번 대신 info 하나("10층 보스를 처음 쓰러뜨리면 정령 탭이 열려요").
- 7번: 1층에서는 정령이 0마리라 빈 칸이 보인다 — 빈 칸 화면 그대로가 오히려 "모을 게 있다"는 신호. 정령 첫 획득 때 짧은 가이드는 9장 후보.
- 8번 탭 = 원래 `next` 동작. 탭 기억(prepLastTab)은 석상 탭으로 되돌려 둔다(다음 클리어 팝업이 정령 탭으로 열리지 않게).

---

## 4. 가이드 3 — `comp` (경쟁 모드 열림 → 마을로)

**해금 판정:** `compStatus().unlocked`(config compUnlocked + 최고층 ≥ ranking.json `comp.unlockBestFloor` 20 + 서버 랭킹 연결). 20층은 보스층이라 이야기 카드·정령 보상 팝업이 먼저 뜬다 → **그것들이 다 닫힌 뒤** 클리어 팝업 위에서 시작.
**조건:** floorClear 팝업, `comp` not seen/pending, 이번 클리어로 unlocked가 처음 true(이전 프레임 false → true, 또는 bestFloor가 막 20 이상이 됨).

### 4-1. 클리어 팝업 위 (choice)
| # | type | 구멍 | ko | en |
|---|---|---|---|---|
| 1 | choice | 없음(전체 딤) | **경쟁 모드가 열렸어요!** — 모두 같은 조건으로 겨루고 매주 순위 보상을 받아요. 마을에서 들어갈 수 있어요. [마을로 가기] [나중에] | Competitive mode unlocked! Everyone plays under the same rules for weekly rewards. Enter it from the village. [Go to village] [Later] |

- **[마을로 가기]** = 클리어 팝업의 [다음 층]과 같은 진행(`advanceFloor()` + `CloudSave.flush('floor')`) **뒤에** `startExitToMenu()` → 다음 층(21층)을 진행 층으로 둔 채 마을. 마을 도착(문 페이드 끝) 이벤트 `menuArrived`에서 4-2 이어서.
- **[나중에]** = `pending`에 넣고 클리어 팝업 그대로(유저가 계속 진행). 다음에 마을에 들어올 때 4-2를 한 번 자동 실행.
- 서버 끊김 등으로 unlocked가 false면 가이드 시작 안 함(조건 다시 맞을 때까지 대기 — 메뉴 진입 때 재확인).

### 4-2. 마을
| # | type | 구멍 | ko | en |
|---|---|---|---|---|
| 2 | tap | 플레이 버튼 | **경쟁 모드** — 플레이를 눌러 보세요. | Tap Play. |
| 3 | info | 모드 팝업 경쟁 모드 칸 | **규칙** — 수호자는 모두 Lv20, 젬 기술은 Lv1로 고정. 아이템은 망치 2개·낫 1개만. 끝없이 오는 웨이브를 얼마나 버티는지 겨뤄요. | Guardians are fixed at Lv20 and skills at Lv1, with only 2 hammers and 1 scythe. Survive endless waves as long as you can. |
| 4 | info | 같은 칸 | **도전 횟수** — 하루 3번 도전할 수 있고, 이번 주 가장 좋은 한 판이 랭킹에 올라가요. 순위는 마을 가운데 원석에서 볼 수 있어요. | 3 tries a day. Your best run this week goes on the ranking (tap the crystal in the village). |
| 5 | tap | 같은 칸 + hand | **도전!** — 지금 한 번 도전해 볼까요? | Want to try a run now? |

- 5번 탭 = 원래 `startCompGame`(도전 1회 사용). 건너뛰기 = 모드 팝업만 남기고 끝.
- `compStatus().open`이 false(오늘 3회 다 씀, 정산 대기 등)면 5번 대신 info: "지금은 도전할 수 없어요: {hint}" 후 끝.
- 마을 표시: `comp`가 pending이거나 경쟁 모드를 한 번도 안 해 봤으면 플레이 버튼·경쟁 칸에 빨간 점(기존 배지 그림)을 둔다. 첫 경쟁 판 시작 때 지운다.

---

## 5. 가이드 4 — `rebirth` (환생 가능 → 마을로)

환생 규칙(레포 docs/rebirth.md, config/rebirth.json): 이번 판 최고층 runBest ≥ 500, 두 번째부터는 이전 기록까지, **전투 중엔 못 함**(block `in_battle` → "마을의 수호의 제단에서"), 입구 = 정비 팝업(제단, context village) 수호자 탭 위 [환생] 버튼, 확인은 길게 누르기.

**조건:** floorClear 팝업, `rebirthUi.visible()`(스위치 on + 원격 끄기 아님), `rebirth` not seen/pending, `rebirth.count === 0`, 이번 클리어로 `rebirthBlock`이 처음 null이 됨(core 판정 기준. 전투 중 in_battle은 화면용이라 무시). 500층도 보스층 → 이야기·보상 팝업 뒤.

### 5-1. 클리어 팝업 위 (choice)
| # | type | ko | en |
|---|---|---|---|
| 1 | choice | **환생할 수 있어요!** — 환생하면 골드와 수호자 레벨이 처음으로 돌아가는 대신, 환생석으로 영구히 강해져요. 더 깊이 갈수록 환생석이 많아지니 서두르지 않아도 돼요. 마을의 수호의 제단에서 할 수 있어요. [마을로 가기] [계속 오르기] | You can Rebirth! Gold and guardian levels reset, but Rebirth Stones make you permanently stronger. Going deeper gives more stones, so no rush. Do it at the Altar in the village. [Go to village] [Keep climbing] |

- **[마을로 가기]** = 4-1과 같은 처리(advanceFloor → flush → startExitToMenu) → 5-2.
- **[계속 오르기]** = pending. 다음 마을 진입 때 5-2 자동 1회. 그 사이 제단 이름판에 빨간 점.
- "서두르지 않아도 돼요"는 의도적: 환생석은 깊을수록 초선형(500층 10개, 700층 70개)이라 500층에서 바로 환생시키면 손해. 가이드는 "어디서·어떻게"를 알려 주고 **결정은 유저**.

### 5-2. 마을
| # | type | 구멍 | ko | en |
|---|---|---|---|---|
| 2 | tap | 제단 + hand | **수호의 제단** — 제단을 눌러요. | Tap the Altar. |
| 3 | tap | (정비 팝업) [환생] 버튼 + hand | **환생 버튼** — 빛나는 환생 버튼을 눌러요. | Tap the glowing Rebirth button. |
| 4 | info | 확인 팝업 "받을 환생석" 줄 | **환생석** — 지금 환생하면 받는 환생석이에요. 몇 층 더 가면 얼마나 늘어나는지도 보여 줘요. | Stones you'd get now, and how many more a few floors deeper would give. |
| 5 | info | 초기화/남는 것 줄 | **사라지는 것 / 남는 것** — 골드·탑 레벨·젬 기술 레벨만 처음으로. 다이아·아이템·정령은 그대로예요. | Only gold, guardian levels and skill levels reset. Diamonds, items and spirits stay. |
| 6 | info | 다음 시작 층·시작 골드 줄 | **다시 시작** — 1층이 아니라 최고 기록 근처에서, 골드를 미리 받고 시작해요. | You restart near your record, with gold up front, not from floor 1. |
| 7 | info | 길게 누르기 버튼 | **결정은 당신 몫** — 길게 누르면 환생해요. 더 오르고 싶다면 취소해도 괜찮아요. | Hold to Rebirth. Want to climb more? Cancel is fine. |

- 3번: 버튼이 아직 잠겨 있으면(이론상 없음) 가이드 끝.
- 7번이 끝나면 가이드 끝(seen). 확인 팝업은 열린 채 유저가 고른다.
- **후속(같은 id의 2부, `rebirthPerks`):** 첫 환생 직후 특성 팝업이 열리면 짧게 2스텝: (a) 보유 환생석 줄 "환생석으로 영구 특성을 사요. 환생해도 사라지지 않아요." (b) 수호의 맹세 줄 "수호의 맹세는 공격력 ×1.1씩, 상한이 없어요. 가장 먼저 추천!". 특성 팝업이 자동으로 안 열리면 첫 환생 후 마을 진입 때 제단 → 특성 버튼으로 안내(구현 때 현재 흐름 확인).
- 기존 플레이어(업데이트 전 이미 500층+, 환생 0회)는 마이그레이션으로 pending → 다음 마을 진입 때 5-2 바로.

---

## 6. 도움말 "환생" 쪽 (5번)

- 위치: `menu.help.pages`에서 **"경쟁 모드" 다음**(임무와 업적 앞).
- 환생이 꺼져 있으면(스위치 off 또는 원격 끄기) 이 쪽을 숨긴다: 페이지에 `feature: 'rebirth'`를 달고 mainMenuScreen이 `helpFeatureOn(feature)` 훅으로 거른다(쪽 번호·이전/다음도 거른 목록 기준).
- 값(500, 70, ×0.3 등)은 지금 config 기준 고정 글. config가 바뀌면 글도 같이 고친다(주석으로 명시).

### ko
```js
{ title: "환생", feature: "rebirth", body: [
  "이번 판에서 500층 이상 가면 환생할 수 있어요. 마을의 수호의 제단 > 수호자 탭 위 [환생] 버튼을 길게 눌러요. 전투 중에는 할 수 없어요.",
  "환생하면 골드, 수호자 레벨, 젬 기술 레벨이 처음으로 돌아가요. 다이아, 아이템, 정령, 정령석, 업적, 최고 층 기록은 그대로 남아요.",
  "대신 환생석을 받아요. 깊이 갈수록 빠르게 늘어나요(500층 10개, 700층 70개, 999층 219개). 이번 판에서 최고 기록을 넘지 못하면 30%만 받아요.",
  "다음 판은 1층이 아니라 최고 층보다 70층쯤 아래에서, 그 층까지의 골드를 미리 받고 시작해요. 원하면 1층부터 시작할 수도 있어요.",
  "환생석으로 영구 특성 5가지를 올려요. 수호의 맹세(공격력 ×1.1씩, 상한 없음), 황금의 기억(골드), 귀환의 길(다시 오르는 층 줄이기), 성벽 축복(성벽 HP), 정령 공명(정령 효과).",
  "특성은 환생해도 사라지지 않아요. 경쟁 모드에는 적용되지 않고, 랭킹에는 역대 최고 층이 그대로 올라가요.",
  "두 번째 환생부터는 이번 판에서 이전 기록 층까지 가야 할 수 있어요.",
] },
```

### en
```js
{ title: "Rebirth", feature: "rebirth", body: [
  "Reach floor 500 or deeper in a run to Rebirth. Hold the [Rebirth] button above the Guardians tab at the village Altar. You can't Rebirth during battle.",
  "Rebirth resets gold, guardian levels and gem skill levels. Diamonds, items, spirits, spirit stones, achievements and your best-floor record stay.",
  "In return you get Rebirth Stones. They grow faster the deeper you go (10 at floor 500, 70 at 700, 219 at 999). If the run doesn't beat your record, you get only 30%.",
  "Your next run starts about 70 floors below your best, not at floor 1, with the gold for those floors given up front. You can also choose to start from floor 1.",
  "Spend stones on 5 permanent perks: Guardian's Oath (attack x1.1 per level, no cap), Golden Memory (gold), Path of Return (fewer floors to re-climb), Wall Blessing (wall HP) and Spirit Resonance (spirit effects).",
  "Perks are never lost on Rebirth. They don't apply in Competitive mode, and the ranking keeps your all-time best floor.",
  "From your second Rebirth on, you must reach your previous record in the run first.",
] },
```
※ en 특성 이름은 `en.js rebirth.perk.*.name`과 같다(2026-12-14 확인).

### ja (숨김 상태지만 문자열 유지)
```js
{ title: "転生", feature: "rebirth", body: [
  "1回のプレイで500階以上に到達すると転生できます。村の守護の祭壇 > 守護者タブの上にある[転生]ボタンを長押しします。戦闘中はできません。",
  "転生するとゴールド、守護者レベル、ジェムスキルレベルが最初に戻ります。ダイヤ、アイテム、精霊、精霊石、実績、最高到達階の記録はそのまま残ります。",
  "代わりに転生石がもらえます。深く進むほど速く増えます（500階で10個、700階で70個、999階で219個）。今回のプレイで最高記録を超えられなかった場合は30%だけです。",
  "次のプレイは1階からではなく、最高階より約70階下から始まり、そこまでのゴールドを先にもらえます。1階から始めることもできます。",
  "転生石で永続特性5種類を強化します。守護の誓い（攻撃力×1.1ずつ、上限なし）、黄金の記憶（ゴールド）、帰還の道（登り直す階を減らす）、城壁の祝福（城壁HP）、精霊の共鳴（精霊効果）。",
  "特性は転生しても消えません。競争モードには適用されず、ランキングには歴代最高階がそのまま載ります。",
  "2回目以降の転生は、今回のプレイで前回の記録の階まで到達する必要があります。",
] },
```
※ ja.js의 `rebirth.*` 문자열은 지금 한국어 그대로다(번역 안 됨). 일본어를 다시 열 때 같이 번역(이번 범위 밖, 메모만).

---

## 7. 구현 구조 (요약 — 자세한 건 프롬프트)

| 파일 | 내용 |
|---|---|
| `config/guide.json` | 가이드별 스텝 목록(id, type, target, textKey, arrow, hand, event, skipIf) |
| `src/tutorial/guide.js` | 스텝 머신(브라우저 API 없음, 테스트 가능). `start(id)`, `onEvent(name)`, `tap(x,y)` → pass/block, `skip()`, `choose(i)` |
| `src/render/guideRenderer.js` | TutorialRenderer의 딤·구멍·말풍선·손가락·건너뛰기 그리기를 **공용 함수로 빼서** 같이 씀(튜토리얼 화면은 그대로) |
| 대상 rect | 마을 = `mainMenuScreen.getGuideRect(name)`(basis → 화면), 정비 팝업 = `layoutPrepPopup` 결과, 환생 팝업 = `rebirthUi.layout` |
| `src/game/guideTriggers.js` | 조건 판정(순수): `menuTourDue`, `growthDue`, `compDue`, `rebirthDue`, 마이그레이션 `migrateGuideSave` |
| `src/main.js` | 루프에서 트리거 → 시작, 입력 가로채기, 이벤트 보내기(modePopupOpen, prepOpen, statueUpgraded, tabChanged, rebirthConfirmOpen, perksOpen, menuArrived) |
| locales | `guide.*` ko/en/ja, 도움말 환생 쪽 |
| `tests/guide.test.js` | 스텝 진행, 마이그레이션, 트리거 조건, pending → 마을 실행, 건너뛰기 저장 |

---

## 8. 정해 둔 기본값 (바꾸고 싶으면 말해 주세요)

1. 3·4번 "마을로 이동"은 **강제 이동이 아니라 선택 버튼**([마을로 가기] 주 버튼 / [나중에]). 나중에를 고르면 다음 마을 진입 때 안내. — 전투 흐름을 끊지 않으면서 원하는 동작(마을로 데려가 안내)은 그대로.
2. 4번 환생 안내는 확인 팝업까지만 데려가고 **환생 결정은 유저**(500층 즉시 환생은 손해라서).
3. 가이드 건너뛰기에는 확인 팝업 없음.
4. 경쟁 가이드 마지막에 실제 도전(하루 3회 중 1회 사용)까지 유도.
5. 기존 유저: 메뉴·성장·경쟁 가이드는 안 보여 줌, 환생(500층+, 환생 0회)만 한 번 보여 줌.
6. 보상 없음(튜토리얼 완료 보상과 별개).

---

## 9. 6번 후보 (비어 있어서 제안)

| 후보 | 언제 | 내용 | 추천 |
|---|---|---|---|
| A. 첫 패배 | 처음 진 패배 팝업 | "골드는 남아요 → 강화하고 재도전 / 광고 이어하기·불사조 깃털" | ★ 신규 이탈 1순위 지점 |
| B. 첫 정령 획득 | 10층 보스 첫 클리어 뒤 | 정령 탭 열기 → 빈 칸에 장착까지 tap 안내 | ★ 2번 가이드의 짝 |
| C. 방해요소 첫 등장 | 11층(나무상자)·21층(시한폭탄) 첫 진입 | 한 스텝 info(보드 위 구멍) | 시한폭탄은 성벽 큰 피해라 유용 |
| D. 4번째 아이템 칸 | 20층 보스로 열릴 때 | 보관함에서 장착 안내 | 낮음 |
| E. 임무 첫 완료 | 일일 임무 처음 완료 | 마을 임무 버튼 안내 | 낮음 |

엔진이 데이터 방식이라 추가 비용은 가이드마다 config + 트리거 함수 하나 + 문구 정도.
