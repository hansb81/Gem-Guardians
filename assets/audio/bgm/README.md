# BGM

| key | 파일 | 길이 | 용도 |
|---|---|---|---|
| bgm_title | bgm_title.ogg (1.0MB) / .mp3 (1.3MB) | 82.286초 (3,628,800 프레임), 70BPM 24마디, D단조 | 타이틀 화면 |
| bgm_menu | bgm_menu.ogg (0.9MB) / .mp3 (1.2MB) | 72.000초 (3,175,200 프레임), 80BPM 24마디, F장조↔D단조 | 메인 메뉴 |
| bgm_battle | bgm_battle.ogg (0.9MB) / .mp3 (1.2MB) | 73.143초 (3,225,600 프레임), 105BPM 32마디, D단조 | 인게임 일반 층 · 신전 구간 (1–10층) |
| bgm_crypt | bgm_crypt.ogg (1.0MB) / .mp3 (1.3MB) | 76.190초 (3,360,000 프레임), 126BPM 40마디 (v2), A단조 | 인게임 일반 층 · 납골당 구간 (11–20층) |
| bgm_tomb | bgm_tomb.ogg (1.0MB) / .mp3 (1.1MB) | 71.111초 (3,136,000 프레임), 135BPM 40마디 (v2), E 프리지안 도미넌트 | 인게임 일반 층 · 무덤 구간 (21–30층) |
| bgm_lava | bgm_lava.ogg (1.0MB) / .mp3 (1.3MB) | 80.000초 (3,528,000 프레임), 120BPM 40마디, C단조 | 인게임 일반 층 · 용암 구간 (31–40층) |
| bgm_boss | bgm_boss.ogg (0.9MB) / .mp3 (1.1MB) | 68.571초 (3,024,000 프레임), 140BPM 40마디, D화성단조 (Eb 반음 위 화음) | 보스 층 (10층마다) |

- 둘 다 처음과 끝이 이어지는 루프예요. 잔향 꼬리가 이미 곡 앞부분에 들어 있어서 끝 → 처음으로 바로 넘어가면 됩니다. 페이드는 씬 전환 때만.
- `<audio loop>` 는 이음새에서 끊길 수 있어요. Web Audio `AudioBufferSourceNode` 로 `loop = true`, `loopStart = 0`, `loopEnd = manifest.loopEndSec` (mp3는 인코더 여백 때문에 디코딩 길이가 조금 길어서 loopEnd 지정 필수).
- 인게임 일반 층: 배경 테마와 같은 곡 (manifest.ingameByTheme). 테마는 배경 manifest 와 같은 규칙 themeOrder[floor((f-1)/10) % 5] 라 50층마다 반복. 심연(abyss, 41–50층)은 아직 전용 곡이 없어 bgm_battle. 보스 층 = bgm_boss.
- 같은 곡끼리 넘어갈 땐 끊지 말고 이어서. 곡이 바뀌는 건 구간이 바뀔 때(보스 층 다음)와 보스 층 진입 때뿐.
- 타이틀 → 메뉴: 문 열림 전환(약 2초) 동안 bgm_title 페이드아웃 + bgm_menu 페이드인 크로스페이드.
- 피크 -3 dBFS (효과음보다 조금 뒤). 기본 bgm 볼륨 0.6.
- 전부 코드로 합성 (샘플 없음) → 상업 이용 문제 없음. 생성기: audio/bgm/tools/build_bgm_title.py, build_bgm_menu.py, build_bgm_battle.py, build_bgm_regions.py (나머지는 title 의 음색 함수를 가져다 씀).
