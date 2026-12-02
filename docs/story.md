# Gem Guardians 스토리 A안 「깨진 왕관」 v1.1 (2026-12-02)

`story-examples.md`의 A안을 **지금 게임에 있는 것**에 맞춰 고쳐 쓴 확정 대본 초안입니다.
레포에 넣을 때는 `docs/story.md`로 복사하세요.

## 0. 초안에서 바뀐 점 (게임과 맞추기)

| 초안 | 지금 게임 | 대본에서 |
|---|---|---|
| 탑을 **올라간다** | 층을 깰 때마다 **깊이 내려간다**, 타이틀 부제 "잊혀진 지하 신단" | 신단 아래로 **내려간다** |
| 테마 5개 = 이야기 5구간 | 적 지역 **10개**(버섯 늪 … 지옥문), 배경 5종 × 2바퀴 | 지역 10개마다 보스 대사·클리어 카드 1개 |
| 100층 보스 = 첫 번째 수호자 | 100층 보스 = **대악마**(새 그림 없음) | 대악마의 심장에 **검은 조각(왕관의 여섯 번째 조각)**이 박혀 있다 |
| 화자 없음 | 튜토리얼 화자 **봉인의 정령**, 플레이어 = **예언자** | 그대로 쓴다. 정령이 해설, 예언자가 보석을 읽는다 |
| 수호자는 "올라가는 영웅" | 수호자는 **성벽 위의 석상**, 스스로 공격 안 함 | 예언자가 보석을 맞춰야 석상이 깨어나 쏜다 |

이 표 덕분에 **새 그림은 오프닝 컷 4장뿐**이고, 나머지는 기존 대화 상자(튜토리얼 `guide_box`·`guide_spirit`)와 수호자 초상으로 됩니다.

## 1. 세계관 한 장

- 옛 왕국은 다섯 빛깔 보석이 박힌 왕관 **심장석**으로 지켜졌다. 왕관은 지하 신단 가장 깊은 곳, 검은 중심석 위에 놓여 있었다.
- 어느 밤 신단 바닥 아래에서 무언가가 왕관을 깨뜨렸다. 다섯 조각은 흩어지고, 깨진 자리에서 **저주**가 흘러나왔다.
- 저주는 땅 위의 종족을 끌어당긴다. 깊이 내려갈수록 더 먼 땅의 것들이 끌려온다(버섯 늪 → … → 지옥문). 그래서 층마다 적이 다르다.
- 다섯 조각을 지키던 마법사들은 조각과 하나가 되어 **석상**이 되었다. 석상은 스스로 움직이지 못한다. 흩어진 **보석 파편**이 같은 빛깔로 모일 때만 깨어나 마법을 쏜다.
- 파편을 읽고 모을 수 있는 사람은 **예언자**(플레이어)뿐이다. 봉인의 정령이 예언자를 깨운다.
- 예언자와 수호자는 층마다 성벽을 세우고 버티며 한 층씩 내려간다. 목표는 가장 깊은 곳에서 왕관을 깨뜨린 자를 찾는 것.
- **반전(100층):** 왕관을 깨뜨린 것은 대악마가 아니었다. 대악마의 심장에 박힌 **검은 조각**, 왕관의 여섯 번째 조각이 스스로 깨어나 왕관을 부쉈다. 대악마는 그 조각에 홀린 그릇일 뿐.
- **무한 층(101층~):** 검은 조각은 쓰러지지 않는다. 저주는 층을 다시 빚고, 지역들이 더 짙은 모습으로 되풀이된다. 얼마나 깊이 버티는지가 랭킹이 된다.
- **나중 확장 여지:** 여섯 번째 수호자(검은 조각의 원래 주인)를 정화해 해금하는 업데이트, 경쟁 모드 = "검은 조각의 시험".

## 2. 오프닝 컷 (첫 실행, 튜토리얼 바로 앞)

- 4장, 탭하면 다음 장, 오른쪽 위 [건너뛰기]. 마지막 장 다음 튜토리얼의 "봉인의 정령" 인사로 자연스럽게 이어진다.
- 한 장 = 그림 1장 + 글 1~2줄(한 줄 24자 이하 권장). 설정 > 도움말에 "이야기 다시 보기".
- 그림: 네이티브 180×112, 3배로 540×336(화면 위쪽), 이미지마다 팔레트 16색 이하, 알파 0/255. 아래쪽은 글 상자.

| # | 그림 | 한국어 | English |
|---|---|---|---|
| 1 | 신단 깊은 곳, 다섯 빛깔 보석이 박힌 왕관이 검은 받침돌 위에서 빛난다 | 오래전, 다섯 빛깔의 왕관 **심장석**이<br>이 땅을 지켰어요. | Long ago, a crown of five colors,<br>**the Heartstone**, kept this land safe. |
| 2 | 왕관에 금이 가며 다섯 조각이 사방으로 튀고, 틈에서 검보라 저주가 흘러나온다 | 어느 밤, 신단 깊은 곳에서 왕관이 깨졌고<br>깨진 틈에서 저주가 흘러나왔어요. | One night, deep beneath the shrine, the crown shattered,<br>and a curse poured from the cracks. |
| 3 | 성벽 위 다섯 석상, 각자 가슴에 조각 하나씩, 빛이 꺼져 있다 | 조각을 지키던 다섯 마법사는 석상이 되었어요.<br>흩어진 파편이 모일 때만 깨어나요. | The five mages who guarded the shards turned to stone.<br>They wake only when the scattered fragments gather. |
| 4 | 보드 위 보석이 빛나고, 석상 하나의 눈에 불이 켜진다. 저 멀리 오른쪽에서 적 그림자 | 파편을 읽을 수 있는 이는 단 한 사람, **예언자**.<br>이제 당신의 차례예요. | Only one can read the fragments: **the Seer**.<br>Now it is your turn. |

튜토리얼 첫 대사는 그대로 이어집니다: "예언자여, 깨어났군요. 보석 수호자와 함께 성벽을 지켜 주세요."
(영어 튜토리얼도 이미 "Seer"라서 그대로 이어집니다.)

## 3. 보스 앞 대사 (지역마다 1번, 10·20·…·100층)

- 보스층 **첫 도전 때만**, 보스가 나오기 직전 전투를 잠깐 멈추고 두 줄: 봉인의 정령 1줄(또는 보스 설명) → 수호자 1줄. 탭 두 번이면 끝.
- 화자 초상: 정령 = `guide_spirit`, 수호자 = 그 색 석상 idle 0번 프레임(`drawTowerIcon`).
- 101층 이후 반복 보스, 경쟁 모드에서는 안 나온다.

| 층 | 지역 · 보스 | 정령 | 수호자 |
|---|---|---|---|
| 10 | 버섯 늪 · 거대 버섯 | 늪의 포자가 저주를 먹고 산처럼 자랐어요.<br>*The swamp spores fed on the curse and grew like a hill.* | **실바** 저 버섯도 원래는 숲의 일부였어. 아프지 않게 보내 주자.<br>*It was part of the forest once. Let's send it off gently.* |
| 20 | 도적 숲길 · 동굴 곰 | 도적들이 저주에 미친 곰을 길들였다고 믿고 있어요.<br>*The bandits think they tamed a cursed bear.* | **볼테르** 길들였다고? 하하! 번개 한 번이면 누가 주인인지 알게 되지!<br>*Tamed? Ha! One bolt and we'll see who's master!* |
| 30 | 놀 부족 · 놀 감독관 | 감독관이 채찍으로 부족을 신단 아래로 몰고 있어요.<br>*The overseer whips its tribe down into the shrine.* | **이그니스** 채찍보다 불이 빠르다. 앞장서겠다.<br>*Fire is faster than any whip. I'll lead.* |
| 40 | 오크 요새 · 트롤 | 요새의 문지기 트롤이에요. 상처가 금방 아물어요.<br>*The fortress troll. Its wounds close fast.* | **프로스트** 서두르지 마. 얼음은 천천히, 확실하게 무너뜨린다.<br>*Don't rush. Ice breaks things slowly, and surely.* |
| 50 | 저주받은 묘지 · 거대 좀비 | 묘지의 죽은 자들이 하나로 엉켜 일어났어요.<br>*The graveyard dead rose, tangled into one.* | **베놈** 이미 죽은 몸이라 독이 안 듣는다고? 글쎄, 양만 맞으면 돼.<br>*Poison won't work on the dead? It's all in the dose.* |
| 60 | 타락한 숲 · 오염된 고목 | 저주가 숲의 가장 오래된 나무까지 삼켰어요.<br>*The curse swallowed the oldest tree in the forest.* | **실바** 저 나무 아래서 자랐어… 이번엔 내가 지켜 줄 차례야.<br>*I grew up under that tree. Now it's my turn to protect it.* |
| 70 | 엘프 왕국 · 숲의 수호자 | 엘프 왕국의 문지기가 예언자를 침입자로 여겨요.<br>*The elves' warden sees you as an intruder.* | **프로스트** 저 문지기에게 얼음 마법을 가르친 게 나다. 이렇게 다시 만날 줄은.<br>*I taught that warden ice magic. I never wanted us to meet again like this.* |
| 80 | 배신한 성채 · 고대 골렘 | 이 성채가 왕국을 배신하고 저주에 문을 열었어요.<br>*This citadel betrayed the kingdom and opened its gates to the curse.* | **베놈** 다들 나를 의심했지. 진짜 배신자는 저 돌덩이를 만든 놈들이야.<br>*Everyone suspected me. The real traitors built that golem.* |
| 90 | 망자의 성소 · 네크로맨서 | 저주를 부리는 자예요. 왕관이 깨진 날을 알고 있을 거예요.<br>*It commands the curse. It must know the night the crown broke.* | **볼테르** 그럼 시끄럽게 물어보자고! 번개는 세 번 친다!<br>*Then let's ask loudly! Lightning strikes thrice!* |
| 100 | 지옥문 · 대악마 | 가장 깊은 곳이에요. 그 가슴 안에서… 검은 빛이 보여요.<br>*The deepest place. Inside its chest... a black light.* | **이그니스** 다섯이 함께다. 끝까지 타오르자.<br>*All five of us, together. Burn to the end.* |

## 4. 지역 클리어 카드 (보스 첫 처치 뒤 1번)

- 보스 첫 처치 결과 화면 다음, 층 전환 전에 카드 1장: 지역 이름 + 2줄 + [계속]. 정령 화자.
- 메뉴에서 다시 볼 수 있게 "이야기" 목록에 쌓기(도움말 안 또는 신단 탭, Claude Code가 자리 제안).

| 층 | 한국어 | English |
|---|---|---|
| 10 | **버섯 늪 정화**<br>늪이 조용해졌어요. 하지만 저주는 더 깊은 곳에서 흘러나오고 있어요. | **Swamp Cleansed**<br>The swamp is quiet. But the curse flows from deeper still. |
| 20 | **도적 숲길 정화**<br>도적들이 남긴 지도에 신단 아래로 이어진 길이 그려져 있어요. | **Bandit Road Cleansed**<br>The bandits' map shows a path leading under the shrine. |
| 30 | **놀 부족 정화**<br>놀들은 "검은 빛이 불렀다"는 말만 되풀이했어요. | **Gnoll Tribe Cleansed**<br>The gnolls kept repeating: "The black light called us." |
| 40 | **오크 요새 정화**<br>요새 깊은 곳에서 왕관 조각과 같은 빛깔의 부스러기를 찾았어요. | **Orc Fortress Cleansed**<br>Deep in the fortress, we found crumbs that glow like the crown's shards. |
| 50 | **저주받은 묘지 정화**<br>절반을 내려왔어요. 이제부터 신단은 더 어둡게 다시 시작돼요. | **Cursed Graveyard Cleansed**<br>Halfway down. From here, the shrine begins again, darker. |
| 60 | **타락한 숲 정화**<br>고목이 마지막 잎을 떨궜어요. 실바가 한참 동안 말이 없었어요. | **Blighted Forest Cleansed**<br>The old tree dropped its last leaf. Silva was silent a long while. |
| 70 | **엘프 왕국 정화**<br>문지기가 쓰러지며 말했어요. "왕관은 안에서부터 깨졌다." | **Elf Kingdom Cleansed**<br>Falling, the warden said: "The crown broke from within." |
| 80 | **배신한 성채 정화**<br>베놈을 향한 의심이 풀렸어요. 배신은 저주에 먼저 닿은 자들의 몫이었어요. | **Traitor Citadel Cleansed**<br>Venom's name is cleared. The betrayal belonged to those the curse touched first. |
| 90 | **망자의 성소 정화**<br>네크로맨서는 웃었어요. "여섯 번째를 잊었구나, 예언자." | **Sanctum of the Dead Cleansed**<br>The necromancer laughed: "You forgot the sixth, Seer." |
| 100 | (아래 엔딩으로 대신) | |

## 5. 100층 엔딩 + 무한 층 안내 (100층 보스 첫 처치 뒤 1번)

컷 3장(그림 없이 기존 배경 + 글 상자로도 가능, 여유 있으면 그림 1장 추가).

| # | 한국어 | English |
|---|---|---|
| 1 | 대악마가 무너지자, 그 가슴에서 **검은 보석**이 떠올랐어요.<br>왕관 한가운데 있던 여섯 번째 조각이에요. | As the Archdemon fell, **a black gem** rose from its chest:<br>the sixth shard, once the center of the crown. |
| 2 | 왕관을 깨뜨린 건 악마가 아니었어요.<br>저주를 홀로 떠안던 조각이 끝내 스스로 깨어난 거예요. | It was not the demon that broke the crown.<br>The shard that bore the curse alone had finally awoken. |
| 3 | 검은 조각은 쓰러지지 않아요. 저주가 층을 다시 빚고 있어요.<br>예언자여, 얼마나 깊이 버틸 수 있나요? | The black shard does not fall. The curse is reshaping the floors.<br>Seer, how deep can you hold? |

## 6. 수호자 프로필 (제단 > 수호자 정보 카드에 2~3줄)

| 수호자 | 한국어 | English |
|---|---|---|
| **이그니스** 루비 · 불 | 왕관을 만든 대장간의 불꽃 마법사. 다혈질이지만 언제나 맨 앞에 선다.<br>"타오르지 않는 건 저주뿐이다." | Fire mage of the forge that made the crown. Hot-headed, always first in line.<br>"Only the curse refuses to burn." |
| **프로스트** 사파이어 · 얼음 | 엘프 왕국에서 얼음 마법을 가르치던 스승. 과거 이야기는 잘 하지 않는다.<br>"얼음은 천천히, 확실하게." | Once taught ice magic in the elf kingdom. Rarely speaks of the past.<br>"Ice is slow, and sure." |
| **실바** 에메랄드 · 숲 | 숲의 고목 아래서 자란 치유사. 타락한 생명에게도 다정하다.<br>"저 아이도 원래는 친구였어." | A healer raised under the forest's oldest tree. Kind even to the corrupted.<br>"It was a friend, once." |
| **베놈** 자수정 · 독 | 독을 다뤄 늘 배신자로 의심받았다. 냉소 뒤에 누구보다 깊은 충성을 숨긴다.<br>"독도 약이 될 수 있지. 양만 맞으면." | Always suspected for wielding poison. Hides deep loyalty behind a sneer.<br>"Poison is medicine. It's all in the dose." |
| **볼테르** 토파즈 · 번개 | 시끄럽고 호쾌한 번개 마법사. 겁먹은 동료를 웃게 만드는 담당.<br>"번개는 두 번 친다! 아니, 세 번!" | A loud, cheerful lightning mage who makes scared friends laugh.<br>"Lightning strikes twice! No, three times!" |

## 7. 스토어·홍보에 쓰는 한 줄

- 한국어: 깨진 왕관의 저주가 신단 아래에서 흘러나온다. 예언자여, 보석을 맞춰 다섯 수호자를 깨워라.
- English: A shattered crown's curse seeps from beneath the shrine. Seer, match the gems and wake the five guardians.
- 지금 스토어 첫 문단 "봉인된 성벽 너머에서 어둠의 군세가 몰려옵니다"와 충돌하지 않음. 업데이트 노트·피처링 피치 덱 1장에 사용.

## 8. 필요한 것 (요약)

- 새 그림: 오프닝 컷 4장(180×112 네이티브). 엔딩 컷은 선택.
- 기존 재사용: `assets/ui/tutorial/guide_box.png`, `guide_spirit.png`, 석상 idle 프레임, 배경.
- 저장: `story.seen` (opening, boss10…boss100, ending). 클라우드 세이브에 같이 올라감.
- 글자 수: ko/en 합쳐 약 60줄. 런타임 비용 거의 없음.

## 9. v1.1 바뀐 점 (구현 검토 뒤)
- 오프닝 4장은 봉인의 정령이 말하므로 정령 말투(해요체)로 통일. 영어 1번은 두 줄에 들어가게 어순 변경.
- "심장석"은 왕관 이름으로만 쓴다. 여섯 번째 조각은 "검은 조각"(엔딩 1번에서는 "검은 보석" / a black gem).
- 영어 3곳 수정: 70층 프로스트, 40층 카드, 80층 카드.
- 굵게 표시는 게임에서 빼도 됨.
