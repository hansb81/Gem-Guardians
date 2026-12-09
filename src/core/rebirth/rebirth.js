// 환생 순수 계산(docs/rebirth.md v1.1 4-6장). 숫자는 config/rebirth.json(cfg)에서 읽는다. 브라우저 API 금지.
// 시뮬(tools/sim/tests/trebirth.js)과 게임(src/game/playerState.js·battleController.js)이 같이 쓴다. 게임 효과는 cfg.enabled일 때만.
import { getFloor, unitStats } from '../balance/floorGen.js';
import { clearBonus } from '../economy/economy.js';

export const PERK_IDS = ['atk', 'gold', 'start', 'wall', 'spirit'];
const EPS = 1e-9; // 109.8 x 1.998 같은 소수 오차를 내림 전에 흡수

export const canRebirth = (cfg, runBest) => runBest >= cfg.unlockFloor;

// 환생석 = floor(기본 x 신기록 배율), 기본 = floor((runBest - offset) / per x 깊이 보너스), 깊이 보너스 = min(cap, 1 + (runBest - from) / span).
// 신기록 배율 = runBest > bestBeforeRun(이번 판 시작 전 계정 최고층)이면 1, 아니면 nonRecordMul. bestBeforeRun을 안 주면 신기록으로 본다.
export function stonesFor(cfg, runBest, bestBeforeRun = 0) {
  if (!canRebirth(cfg, runBest)) return 0;
  const s = cfg.stones;
  const depth = Math.min(s.depthCap, 1 + (runBest - s.depthFrom) / s.depthSpan);
  const base = Math.floor(((runBest - s.offset) / s.per) * depth + EPS);
  return runBest > bestBeforeRun ? base : Math.floor(base * s.nonRecordMul + EPS);
}

// L -> L+1 비용. 최대 레벨이면 null.
export function perkCost(cfg, id, level) {
  const p = cfg.perks[id];
  if (p.maxLv != null && level >= p.maxLv) return null;
  return p.cost.base + Math.floor(p.cost.perLv * level + EPS);
}

// 레벨 L의 효과: mul = per^L(곱할 배율), add = 1 + per x L(곱할 배율), climb = per x L(다시 오르는 거리에서 빼는 층).
export function perkEffect(cfg, id, level) {
  const p = cfg.perks[id];
  const lv = p.maxLv != null ? Math.min(level, p.maxLv) : level;
  if (p.kind === 'mul') return p.per ** lv;
  if (p.kind === 'climb') return p.per * lv;
  return 1 + p.per * lv;
}

// 전투에 곱할 배율. mode 'comp'(경쟁 모드)는 특성을 모두 끈다(docs/rebirth.md 6장).
export function rebirthMods(cfg, perks, mode = 'normal') {
  if (mode === 'comp') return { atk: 1, gold: 1, wall: 1, spirit: 1 };
  return { atk: perkEffect(cfg, 'atk', perks.atk ?? 0), gold: perkEffect(cfg, 'gold', perks.gold ?? 0), wall: perkEffect(cfg, 'wall', perks.wall ?? 0), spirit: perkEffect(cfg, 'spirit', perks.spirit ?? 0) };
}

// 다시 오르는 거리 = max(climbMin, climbBase - 귀환의 길 효과), 시작 층 = roundTo 단위 내림(bestFloor - 거리) + 1.
export function startFloor(cfg, bestFloor, startPerkLv = 0) {
  const s = cfg.start;
  const climb = Math.max(s.climbMin, s.climbBase - perkEffect(cfg, 'start', startPerkLv));
  return Math.floor((bestFloor - climb) / s.roundTo) * s.roundTo + 1;
}

// 한 층 첫 클리어 골드(처치 골드 + 첫 클리어 보상) - 게임 함수(unitStats·clearBonus) 그대로. 콤보·정령 골드는 뺀다.
// data = { balance, enemies, obstacles, floorsData }.
export function firstClearGold(data, floor) {
  const { balance, enemies, obstacles, floorsData } = data;
  const f = getFloor(balance, enemies, obstacles, floorsData, floor);
  const kill = f.spawns.reduce((sum, spawn) => sum + unitStats(balance, enemies, f, spawn).gold, 0);
  return kill + clearBonus(balance, kill, true);
}

// 시작 골드 = 1층부터 min(시작 층 - 1, startGoldFloorCap)층까지 첫 클리어 골드 합 x goldRatio(내림).
// 누적 합은 balance 객체마다 한 번만 계산해 둔다(층마다 getFloor라 700층이면 0.5초 넘게 걸림). 더하는 순서는 1층부터 그대로라 값이 같다.
// shortcut: balance 객체가 키 - 같은 객체를 고쳐 쓰면(층 골드가 바뀌면) 옛 값이 남는다. 그럴 일이 생기면 새 객체로 넘긴다.
const goldSums = new WeakMap(); // balance -> [0, 1층까지 합, 2층까지 합, ...]
export function startGold(cfg, data, start) {
  const last = Math.max(0, Math.min(start - 1, cfg.start.startGoldFloorCap));
  let sums = goldSums.get(data.balance);
  if (!sums) goldSums.set(data.balance, (sums = [0]));
  for (let f = sums.length; f <= last; f++) sums.push(sums[f - 1] + firstClearGold(data, f));
  return Math.floor(sums[last] * cfg.start.goldRatio);
}

// ---- 게임 연결(docs/rebirth.md 3-5장). 저장 블록 save.rebirth = { count, stones, stonesTotal, perks, runBest, runStart, runBestBefore, runSec }.
// runSec = 이번 판 전투 화면 시간(초, 경쟁 제외) - 지표 이벤트 rebirth의 playMinutes.
// runBest는 bestFloor와 같은 뜻(다음에 깰 층) - 이번 판 첫 클리어 골드 = 층 >= runBest(층은 순서대로만 오르므로 runCleared를 따로 두지 않는다).
// runBestBefore = 이번 판 시작 때 계정 bestFloor(신기록 배율 기준, 첫 판 0).
const nat = (v, d) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);

// 블록이 없던 저장 = count 0, runBest = bestFloor, runStart 1.
export function normalizeRebirth(r, bestFloor) {
  const p = r?.perks ?? {};
  return {
    count: nat(r?.count, 0),
    stones: nat(r?.stones, 0),
    stonesTotal: nat(r?.stonesTotal, 0),
    perks: Object.fromEntries(PERK_IDS.map((id) => [id, nat(p[id], 0)])),
    runBest: Math.max(1, nat(r?.runBest, bestFloor)),
    runStart: Math.max(1, nat(r?.runStart, 1)),
    runBestBefore: nat(r?.runBestBefore, 0),
    runSec: nat(r?.runSec, 0),
  };
}

// 환생을 못 하는 이유(할 수 있으면 null): off | below_unlock(runBest < 해금 층) | below_previous_best(이번 판 시작 때 계정 최고층에 못 닿음).
// 이전 기록까지 와야 환생 - 한 층만 깨고 바로 환생하는 반복을 막는다(시뮬 atBest와 같은 조건). 기록과 같으면 x0.3, 넘으면 x1(stonesFor).
export function rebirthBlock(cfg, rb) {
  if (!cfg?.enabled) return 'off';
  if (!canRebirth(cfg, rb.runBest)) return 'below_unlock';
  if (rb.runBest < rb.runBestBefore) return 'below_previous_best';
  return null;
}
export const rebirthReady = (cfg, rb) => rebirthBlock(cfg, rb) == null;

// 환생 계산(순수, 입력은 안 바꾼다). s = { bestFloor, rebirth(정리된 블록), skills(perm.skills) }, data = startGold용 층 데이터.
// fromFloor1 = "1층부터 시작"(시작 골드 없음). 결과를 호출부가 한 번에 넣고 한 번 저장한다(중간 상태가 저장되지 않게).
export function doRebirth(cfg, data, s, { fromFloor1 = false } = {}) {
  const rb = s.rebirth;
  const block = rebirthBlock(cfg, rb);
  if (block) return { ok: false, reason: block };
  const stones = stonesFor(cfg, rb.runBest, rb.runBestBefore);
  const start = fromFloor1 ? 1 : startFloor(cfg, s.bestFloor, rb.perks.start);
  const gold = startGold(cfg, data, start);
  const skills = Object.fromEntries(Object.entries(s.skills).map(([k, lv]) => [k, lv >= 1 ? 1 : lv])); // 해금(>=1)은 유지, 레벨만 1
  return {
    ok: true, stones, start, gold, skills,
    runBest: rb.runBest, playMinutes: Math.floor(rb.runSec / 60), // 끝낸 판(지표 이벤트 rebirth)
    rebirth: { ...rb, perks: { ...rb.perks }, count: rb.count + 1, stones: rb.stones + stones, stonesTotal: rb.stonesTotal + stones, runBest: start, runStart: start, runBestBefore: s.bestFloor, runSec: 0 },
  };
}

// 특성 1레벨 사기(rb를 고친다). { ok, reason: 'max'|'stones'|'unknown', cost }.
export function buyPerk(cfg, rb, id) {
  if (!cfg.perks[id]) return { ok: false, reason: 'unknown' };
  const cost = perkCost(cfg, id, rb.perks[id]);
  if (cost == null) return { ok: false, reason: 'max' };
  if (rb.stones < cost) return { ok: false, reason: 'stones', cost };
  rb.stones -= cost;
  rb.perks[id]++;
  return { ok: true, cost };
}

// 스위치가 켜져 있을 때만 골드 성장 멈춤 층(economy.goldGrowthStopFloor)을 balance에 넣는다. 꺼져 있으면 balance 그대로.
export function applyRebirthBalance(balance, cfg) {
  if (cfg?.enabled && cfg.goldGrowthStopFloor != null) balance.economy.goldGrowthStopFloor = cfg.goldGrowthStopFloor;
  return balance;
}
