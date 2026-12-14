// 가이드 자동 실행 조건과 저장 마이그레이션(docs/guide.md 1-3, 2장) - 순수 함수(tests/guide.test.js).

// guide 필드가 없던 세이브(이 업데이트 전) -> { seen, pending }. saved = playerState(이미 tutorial 마이그레이션 됨).
// floors = { comp: ranking.json comp.unlockBestFloor, rebirth: rebirth.json unlockFloor } - 없으면 그 줄은 건너뜀.
// compPlayed = 경쟁 판을 해 봤는지(마을 빨간 점) - 이미 경쟁이 열린 기존 유저는 아는 것으로 본다.
export function migrateGuideSave(saved, floors = {}) {
  const best = saved?.bestFloor ?? 1;
  const seen = [];
  const pending = [];
  const out = { seen, pending };
  if (saved?.tutorial?.done === true || best > 1) seen.push('menuTour', 'growth');
  if (floors.comp != null && best >= floors.comp) {
    seen.push('comp');
    out.compPlayed = true;
  }
  if (floors.rebirth != null && best >= floors.rebirth) {
    if ((saved?.rebirth?.count ?? 0) === 0) pending.push('rebirth');
    else seen.push('rebirth', 'rebirthPerks');
  }
  return out;
}

const known = (g, id) => g.seen.includes(id) || g.pending.includes(id);

// 경쟁 모드 열림(docs/guide.md 4장): 클리어 정비 팝업에서 경쟁이 열려 있고(compStatus().unlocked - 서버 끊김이면 false라 대기)
// comp를 본 적도 미룬 적도 없을 때. bestFloor는 [다음 층] 때 오르므로 처음 뜨는 곳 = 해금 층(20) 클리어 팝업.
export function compDue(playerState, controller, prep, unlocked, busy = false) {
  const g = playerState.guide;
  return prep?.context === 'floorClear' && !controller?.practice && !controller?.comp && !busy && unlocked && !!g && !known(g, 'comp');
}

// 환생 가능(docs/guide.md 5장): 클리어 정비 팝업, 환생이 보이고(스위치·원격 끄기), 0회, core rebirthBlock == null(ready - 전투 중 in_battle은 안 봄).
// runBest도 [다음 층] 때 오르므로 처음 뜨는 곳 = 해금 층(500) 클리어 팝업.
export function rebirthDue(playerState, controller, prep, { visible, ready }, busy = false) {
  const g = playerState.guide;
  return prep?.context === 'floorClear' && !controller?.practice && !controller?.comp && !busy && visible && ready &&
    (playerState.rebirth?.count ?? 0) === 0 && !!g && !known(g, 'rebirth');
}

// 첫 환생 뒤 특성 안내: 환생이 보이고 1회 이상, 아직 안 봄. 마을에서 다른 팝업이 없거나 제단 정비 팝업만 열려 있을 때(환생 직후 그 팝업 그대로).
export function rebirthPerksDue(playerState, { visible, prepContext, busy = false }) {
  const g = playerState.guide;
  return visible && !busy && (playerState.rebirth?.count ?? 0) >= 1 && (prepContext == null || prepContext === 'village') && !!g && !g.seen.includes('rebirthPerks');
}

// 마을에 들어왔을 때 실행할 미뤄 둔 가이드(마을 파트). 경쟁은 열려 있을 때만, 환생은 보일 때만 - 아니면 pending 그대로 대기.
export function pendingVillageGuide(playerState, { compUnlocked, rebirthVisible }) {
  const p = playerState.guide?.pending ?? [];
  if (p.includes('comp') && compUnlocked) return 'comp';
  if (p.includes('rebirth') && rebirthVisible && (playerState.rebirth?.count ?? 0) === 0) return 'rebirth';
  return null;
}

// 마을 빨간 점: 플레이 버튼·경쟁 칸 = 경쟁이 열렸고 (comp 미룸 또는 경쟁 판을 안 해 봄), 제단 이름판 = 환생 미룸(보일 때).
export const compBadge = (g, unlocked) => !!g && unlocked && (g.pending.includes('comp') || !g.compPlayed);
export const altarBadge = (g, visible) => !!g && visible && g.pending.includes('rebirth');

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
