// 환생 순수 계산(docs/rebirth.md v1.1 4-6장). 숫자는 config/rebirth.json(cfg)에서 읽는다. 브라우저 API 금지.
// 게임에는 아직 연결하지 않았다(cfg.enabled false) - 지금은 시뮬(tools/sim/tests/trebirth.js)만 쓴다.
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
export function startGold(cfg, data, start) {
  let sum = 0;
  const last = Math.min(start - 1, cfg.start.startGoldFloorCap);
  for (let f = 1; f <= last; f++) sum += firstClearGold(data, f);
  return Math.floor(sum * cfg.start.goldRatio);
}
