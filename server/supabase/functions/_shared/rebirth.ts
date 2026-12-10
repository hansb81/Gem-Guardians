// 환생 블록 검사(docs/rebirth.md 4·8장) - save-put이 부른다. 공식은 src/core/rebirth/rebirth.js와 같고 숫자는 rebirth.json
// (config/rebirth.json 사본 - tests/rebirthServer.test.js가 같은지, server/supabase/tests/rebirth_test.ts가 공식이 같은지 본다).
import CFG from "./rebirth.json" with { type: "json" };

const EPS = 1e-9; // 클라이언트와 같은 소수 오차 흡수
export const STONE_SLACK = 10; // 한 번 환생에 공식 + 여유 10까지(docs/rebirth.md 4장 "서버 급증 검사")
const PERK_IDS = ["atk", "gold", "start", "wall", "spirit"] as const;
type Perks = Record<(typeof PERK_IDS)[number], number>;
export type Rebirth = { count: number; stonesTotal: number; perks: Perks };

const nat = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

// 신기록 배율 없이(x1 = 상한) 받을 환생석. 클라이언트 stonesFor(cfg, runBest)와 같다.
export function stonesFor(runBest: number) {
  if (runBest < CFG.unlockFloor) return 0;
  const s = CFG.stones;
  const depth = Math.min(s.depthCap, 1 + (runBest - s.depthFrom) / s.depthSpan);
  return Math.floor(((runBest - s.offset) / s.per) * depth + EPS);
}

// 0레벨에서 lv레벨까지 쓴 환생석(클라이언트 perkCost 합). 최대 레벨을 넘으면 Infinity.
export function perkSpent(id: (typeof PERK_IDS)[number], lv: number) {
  const p = CFG.perks[id] as { maxLv: number | null; cost: { base: number; perLv: number } };
  if (p.maxLv != null && lv > p.maxLv) return Infinity;
  let sum = 0;
  for (let l = 0; l < lv; l++) sum += p.cost.base + Math.floor(p.cost.perLv * l + EPS);
  return sum;
}

export function rebirthOf(r: unknown): Rebirth {
  const o = (r && typeof r === "object" && !Array.isArray(r) ? r : {}) as Record<string, unknown>;
  const p = (o.perks && typeof o.perks === "object" ? o.perks : {}) as Record<string, unknown>;
  return { count: nat(o.count), stonesTotal: nat(o.stonesTotal), perks: Object.fromEntries(PERK_IDS.map((id) => [id, nat(p[id])])) as Perks };
}

// 서버 블록(prev, 없으면 0) -> 요청 블록(next). 통과면 null.
// count = 횟수가 줄었음(옛 저장 - 충돌로), stones = 늘어난 횟수 x (stonesFor(bestFloor) + 10)보다 stonesTotal이 많이 늘었음,
// perks = 특성 비용 합이 stonesTotal보다 큼(또는 최대 레벨 넘음). bestFloor = 요청 save의 bestFloor(끝낸 판 runBest의 상한).
// 한 번 올릴 사이에 여러 번 환생했을 수 있어(오프라인) 늘어난 횟수만큼 곱한다 - 1번이면 기획 그대로 stonesFor + 10.
export function rebirthCheck(prev: Rebirth, next: Rebirth, bestFloor: number): null | "count" | "stones" | "perks" {
  if (next.count < prev.count) return "count";
  if (next.stonesTotal - prev.stonesTotal > (next.count - prev.count) * (stonesFor(bestFloor) + STONE_SLACK)) return "stones";
  let spent = 0;
  for (const id of PERK_IDS) {
    // 레벨마다 1개 이상이라 레벨 > stonesTotal이면 이미 초과. 1e5는 perkSpent 반복 상한(이상한 값으로 오래 돌지 않게).
    if (next.perks[id] > next.stonesTotal || next.perks[id] > 1e5) return "perks";
    spent += perkSpent(id, next.perks[id]);
    if (spent > next.stonesTotal) return "perks";
  }
  return null;
}
