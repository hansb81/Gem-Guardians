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

// 1층 첫 클리어 정비 팝업(docs/guide.md 3장). controller.floor = 방금 깬 층(다음 층은 [다음 층] 때 올라간다).
// busy = 이야기·획득 팝업 등(main.js). 튜토리얼을 건너뛴 사람도 똑같이.
export function growthDue(playerState, controller, prep, busy = false) {
  return prep?.context === 'floorClear' && controller?.floor === 1 && !controller.practice && !controller.comp && !busy &&
    !!playerState.guide && !playerState.guide.seen.includes('growth');
}

// 가이드가 끝난 뒤 정비 팝업 탭 기억 - growth는 정령 탭을 열어 보이므로 석상 탭으로 되돌린다(다음 클리어 팝업이 정령 탭으로 안 열리게).
export const prepTabAfterGuide = (id, lastTab) => (id === 'growth' ? 'statue' : lastTab);

// 마을 첫 안내. busy = 다른 팝업·연출·랭킹·정비 팝업·페이드 중(main.js가 판정).
export function menuTourDue(playerState, scene, busy = false) {
  return scene === 'menu' && !busy && !!playerState.guide && !playerState.guide.seen.includes('menuTour');
}
