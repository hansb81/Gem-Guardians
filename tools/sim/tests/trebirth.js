// T-rebirth(docs/rebirth.md 11장 1번). T4 진행(runOneProgression)을 판마다 이어 붙인다:
// 한 판 = 시작 층부터, 50연패(HARD_STOP, --giveUp=N이면 N연패)로 멈추면 끝(--rebirthPolicy=push, 기본) | 500층을 깨면 끝(at500) | 이전 판 최고층에 닿으면 끝(atBest).
// 판이 끝나고 runBest(게임 bestFloor 뜻 = 다음에 깰 층) >= 500이면 환생(환생석은 신기록 배율 포함, 이전 최고 = 이번 판 시작 전 계정 최고층): 골드 0, 탑 Lv1, 스킬 Lv1(해금 유지), 환생석 지급, 특성 구매,
// 다음 판 시작 층·시작 골드. 정령·정령석은 유지(광산·아이템·다이아는 이 조건에서 안 씀).
// 특성 구매(--perkrule): mix(기본) = 환생석 70%는 atk, 30%는 start -> wall -> gold -> spirit 중 살 수 있는 가장 싼 것(같으면 이 순서),
// 30% 쪽이 다 최대면 atk로 넘긴다. atk100 = 전부 atk. 남은 몫은 다음 환생으로 이월.
// 끝: 999층 도달(--rebirthEnd=999, 기본) 또는 --rebirthEnd 층, 환생 25회, 층 범위 끝(--floors).
// 시드는 --seedlist=1,3(병렬 실행용)이 있으면 그것, 없으면 1..--seeds. 판 k의 진행 seed = seed + 1000 x k(첫 판 = v13-10과 같은 seed).
import { runOneProgression } from './t4.js';
import { mdTable } from '../report.js';
import { stonesFor, perkCost, startFloor, startGold, canRebirth, rebirthMods, PERK_IDS } from '../../../src/core/rebirth/rebirth.js';

const MAX_REBIRTHS = 25;
const OTHER_ORDER = ['start', 'wall', 'gold', 'spirit'];
const HIT_MARKS = [1e15, 9e15, 1e18];

// 특성 구매(위 규칙). pools = { atk, other } 이월 몫(소수 허용 - 합은 받은 환생석을 넘지 않는다).
export function buyPerks(rb, perks, pools, got, rule) {
  if (rule === 'atk100') pools.atk += got;
  else {
    pools.atk += got * 0.7;
    pools.other += got * 0.3;
  }
  for (;;) {
    const open = OTHER_ORDER.filter((id) => perkCost(rb, id, perks[id]) != null);
    if (open.length === 0) {
      pools.atk += pools.other; // 나머지 특성이 모두 최대
      pools.other = 0;
      break;
    }
    let pick = null;
    for (const id of open) if (perkCost(rb, id, perks[id]) <= pools.other + 1e-9 && (!pick || perkCost(rb, id, perks[id]) < perkCost(rb, pick, perks[pick]))) pick = id;
    if (!pick) break;
    pools.other -= perkCost(rb, pick, perks[pick]);
    perks[pick]++;
  }
  while (perkCost(rb, 'atk', perks.atk) <= pools.atk + 1e-9) {
    pools.atk -= perkCost(rb, 'atk', perks.atk);
    perks.atk++;
  }
}

// 시드 하나의 환생 캠페인. 판마다 한 줄.
export function runCampaign(env, player, seed, { policy = 'push', perkRule = 'mix', endFloor = 999 } = {}) {
  const { rebirth: rb, balance, enemies, obstacles, floorsData, sim } = env.configs;
  const data = { balance, enemies, obstacles, floorsData };
  const strategy = env.strategies[0];
  const perks = Object.fromEntries(PERK_IDS.map((id) => [id, 0]));
  const pools = { atk: 0, other: 0 };
  let sp;
  let skillLv;
  let accountBest = 0;
  let cumSec = 0;
  let stoneDays = 0;
  let start = 1;
  let sGold = 0;
  let prevBest = null;
  const rows = [];
  const hitFirst = {}; // 기준 -> 처음 넘은 층
  for (let k = 0; ; k++) {
    const mods = rebirthMods(rb, perks);
    const stopAt = policy === 'at500' ? (f) => f > rb.unlockFloor : policy === 'atBest' && prevBest != null ? (f) => f >= prevBest : null;
    const r = runOneProgression(env, player, strategy, seed + 1000 * k, {
      rebirth: { sp, skillLv, startFloor: start, startGold: sGold, mods, cumSec, stoneDays, stopAt, giveUpFrom: rb.unlockFloor },
    });
    sp = r.spiritProg;
    const runBest = r.runBest;
    const bestBefore = accountBest;
    accountBest = Math.max(accountBest, runBest);
    for (const [f, h] of Object.entries(r.maxHitByFloor)) for (const m of HIT_MARKS) if (h > m && !(hitFirst[m] <= Number(f))) hitFirst[m] = Number(f);
    const bossRetries = r.retriesByFloor.filter((x) => x.tag === 'boss' && x.floorMinutes != null);
    const slots = sp ? sp.inv.data.loadout.spirits.slice(0, 5) : [];
    const owned = sp?.inv.data.perm.spirits ?? {};
    const spiritsMax = slots.filter((id) => id && owned[id]?.lv >= env.configs.spirits.levelMax).length;
    const row = {
      player, policy, perkRule, seed, run: k, startFloor: start, startGold: sGold,
      startTowerLv: (r.startLevels.reduce((a, b) => a + b, 0) / r.startLevels.length).toFixed(1),
      runBest, accountBest, record: runBest > bestBefore ? 1 : 0, stop: r.stoppedByPolicy ? 'policy' : r.stoppedEarly ? 'wall' : 'end',
      atkMul: mods.atk.toFixed(3), perkAtk: perks.atk, perkGold: perks.gold, perkStart: perks.start, perkWall: perks.wall, perkSpirit: perks.spirit,
      runMin: ((r.cumulativeTimeSec - cumSec) / 60).toFixed(1), cumMin: (r.cumulativeTimeSec / 60).toFixed(1),
      bossRetries: bossRetries.length ? (bossRetries.reduce((a, x) => a + x.retries, 0) / bossRetries.length).toFixed(2) : '',
      goldPeak: r.goldPeak.toExponential(3), maxHit: Math.max(0, ...Object.values(r.maxHitByFloor)).toExponential(3),
      spiritsMax, stones: 0, perksAfter: '',
      wallMin: (r.stoppedEarly ? r.cumulativeTimeSec / 60 - (r.retriesByFloor.filter((x) => x.cumMin != null).at(-1)?.cumMin ?? cumSec / 60) : 0).toFixed(1), // 마지막으로 깬 뒤 50연패까지(판 시간 중 벽 몫)
      cumMinAt999: r.retriesByFloor.find((x) => x.floor === 998)?.cumMin?.toFixed(1) ?? '', // 999층에 처음 닿은 시각(998층을 깬 순간)
    };
    rows.push(row);
    console.log(`    ${player} s${seed} 판 ${k}: ${start} -> ${runBest} (${row.stop}), ${row.runMin}분, atk x${row.atkMul}`);
    cumSec = r.cumulativeTimeSec;
    stoneDays = r.stoneDays;
    const ended = accountBest >= endFloor || runBest > env.floorsRange.to || k >= MAX_REBIRTHS || !canRebirth(rb, runBest);
    if (ended) {
      row.stop = !canRebirth(rb, runBest) ? 'noRebirth' : row.stop;
      break;
    }
    // 환생
    row.stones = stonesFor(rb, runBest, bestBefore);
    buyPerks(rb, perks, pools, row.stones, perkRule);
    row.perksAfter = PERK_IDS.map((id) => perks[id]).join('/');
    prevBest = runBest;
    start = startFloor(rb, accountBest, perks.start);
    sGold = startGold(rb, data, start);
    for (const id of Object.keys(r.skillLv ?? {})) if (r.skillLv[id] > 1) r.skillLv[id] = 1; // 해금(>=1)은 유지, 레벨만 1
    skillLv = r.skillLv;
  }
  return { rows, hitFirst, realTimeMul: sim.realTimeMul };
}

export async function run(env) {
  const policy = env.rebirthPolicy ?? 'push';
  const perkRule = env.perkRule ?? 'mix';
  const endFloor = env.rebirthEnd ?? 999;
  if (!['push', 'at500', 'atBest'].includes(policy)) throw new Error(`--rebirthPolicy는 push|at500|atBest: ${policy}`);
  if (!['mix', 'atk100'].includes(perkRule)) throw new Error(`--perkrule는 mix|atk100: ${perkRule}`);
  const seeds = env.seedList ?? Array.from({ length: env.seeds }, (_, i) => i + 1);
  const csvRows = [];
  const seedRows = [];
  const md = [`## T-rebirth (policy ${policy}, perkrule ${perkRule}, giveUp ${env.giveUp ?? 50}, 끝 ${endFloor}층·환생 ${MAX_REBIRTHS}회)`];
  for (const player of env.players) {
    for (const seed of seeds) {
      const t0 = Date.now();
      const c = runCampaign(env, player, seed, { policy, perkRule, endFloor });
      for (const r of c.rows) r.giveUp = env.giveUp ?? 50;
      csvRows.push(...c.rows);
      const last = c.rows.at(-1);
      seedRows.push({ player, policy, perkRule, seed, rebirths: c.rows.length - 1, accountBest: last.accountBest, cumMin: last.cumMin, ...Object.fromEntries(HIT_MARKS.map((m) => [`hit>${m.toExponential(0)}`, c.hitFirst[m] ?? ''])) });
      console.log(`  ${player} seed ${seed}: 환생 ${c.rows.length - 1}회, 최고 ${last.accountBest}층, ${last.cumMin}분 (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }
    const mine = csvRows.filter((r) => r.player === player);
    md.push(`### ${player}\n` + mdTable(['seed', 'run', 'start', 'runBest', 'stop', 'atkMul', 'stones', 'perks after', 'runMin', 'bossRetries', 'goldPeak'], mine.map((r) => [r.seed, r.run, r.startFloor, r.runBest, r.stop, r.atkMul, r.stones, r.perksAfter, r.runMin, r.bossRetries, r.goldPeak])));
  }
  return { csvRows, summaryMd: md.join('\n\n'), outOfRange: [], extraCsv: { trebirthseed: seedRows } };
}
