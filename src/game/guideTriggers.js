// 가이드 자동 실행 조건과 저장 마이그레이션(docs/guide.md 1-3, 2장) - 순수 함수(tests/guide.test.js).

// guide 필드가 없던 세이브(이 업데이트 전) -> { seen, pending }. saved = playerState(이미 tutorial 마이그레이션 됨).
// floors = { comp: ranking.json comp.unlockBestFloor, rebirth: rebirth.json unlockFloor } - 없으면 그 줄은 건너뜀.
export function migrateGuideSave(saved, floors = {}) {
  const best = saved?.bestFloor ?? 1;
  const seen = [];
  const pending = [];
  if (saved?.tutorial?.done === true || best > 1) seen.push('menuTour', 'growth');
  if (floors.comp != null && best >= floors.comp) seen.push('comp');
  if (floors.rebirth != null && best >= floors.rebirth) {
    if ((saved?.rebirth?.count ?? 0) === 0) pending.push('rebirth');
    else seen.push('rebirth');
  }
  return { seen, pending };
}

// 마을 첫 안내. busy = 다른 팝업·연출·랭킹·정비 팝업·페이드 중(main.js가 판정).
export function menuTourDue(playerState, scene, busy = false) {
  return scene === 'menu' && !busy && !!playerState.guide && !playerState.guide.seen.includes('menuTour');
}
