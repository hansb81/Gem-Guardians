# 임무 팝업 그림 (assets/ui/missions)

`manifest.json`의 `files`에 이름을 적으면 로더가 `missions/<이름>.png` 키로 읽고, 팝업이 자리 표시 대신 그린다(src/render/missionsPopup.js).
예: `"chest_daily_closed": { "w": 42, "h": 42 }`. 9-slice는 `"slice": 4`. 넣거나 다시 뽑은 뒤 `python tools/optimize_png.py`.
메뉴 버튼·팝업 문장은 메뉴 팩에 있다: `assets/ui/menu/btn_missions(_pressed).png`, `emblem_missions.png`(menu/manifest.json).

| 이름 | 크기(원본) | 화면 | 쓰는 곳 |
|---|---|---|---|
| chest_daily_closed, chest_daily_open | 42×42 | 84 | 일일 상자(나무) |
| chest_weekly_closed, chest_weekly_open | 48×48 | 96 | 주간 상자(보라 옻칠 나무 + 금 장식) |
| cat_floor, cat_boss, cat_guardian, cat_spirit, cat_story, cat_special, cat_combo, cat_comp, cat_streak | 16×16 | 32 | 업적 갈래 아이콘(갈래 steady = cat_streak). 그림 없는 갈래는 cat_unknown |
| cat_unknown | 16×16 | 32 | 안 해 본 조합 "?" |
| ach_<갈래> (cat_* 10장에서 생성) | 24×24 | 48 | 업적 줄 아이콘 = cat_* + 임무 아이콘과 같은 틀(갈래 색). cat_* 를 바꾸면 python tools/build_ach_icons.py |
| m_d_login … m_d_free(일일 12종), m_w_days, m_w_boss | 24×24 | 48 | 임무 줄 아이콘. 주간 처치·특수 잼·강화·경쟁 판은 m_d_kills·m_d_specials·m_d_upgrade·m_d_comp |
| chip_off, chip_on (선택, slice 4) | 12×12 | 늘림 | 업적 갈래 칩. 없으면 색 칸 |
| band, band_ach (선택, slice 4) | 12×12 | 늘림 | 전투 완료 띠. 없으면 색 칸 |
