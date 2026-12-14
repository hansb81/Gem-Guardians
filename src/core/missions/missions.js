// 일일·주간 임무 + 업적 규칙(docs/missions.md 2~4장, 6-1). 순수 함수 - 시각·세이브·서버는 src/game/missions.js가 넘긴다.
// cfg = config/missions.json. 세이브 블록:
//   missions = { day, d:[{id, target, prog, claimed, ev}], dChest, week, w:[...], wChest, seen(팝업을 마지막으로 연 KST 날짜 - 메뉴 빨간 점) }
//   ach      = { n: { kills, bossKills, dChests, compWave, elites, noDmg, skills, items, chainBest(최댓값), compWeeks, compWeek(마지막 센 ISO 주),
//                    wChests, sp:{kind:n}, combo:{comboKind:n} }, got:[업적 id] }. 없는 카운터(옛 세이브)는 0.
import { createRng } from '../rng.js';
import { SPECIAL_KIND, COMBO_KIND } from '../specials.js';

const DAY_MS = 86400e3;

export const emptyMissions = () => ({ day: null, d: [], dChest: false, week: null, w: [], wChest: false, seen: null });
export const emptyAch = () => ({
  n: {
    kills: 0, bossKills: 0, dChests: 0, compWave: 0, elites: 0, noDmg: 0, skills: 0, items: 0, chainBest: 0, compWeeks: 0, compWeek: null, wChests: 0,
    sp: Object.fromEntries(Object.values(SPECIAL_KIND).map((k) => [k, 0])),
    combo: Object.fromEntries(Object.values(COMBO_KIND).map((k) => [k, 0])),
  },
  got: [],
});

const num = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const entry = (e) => e && typeof e.id === 'string' && typeof e.ev === 'string'
  ? { id: e.id, ev: e.ev, target: num(e.target), prog: num(e.prog), claimed: e.claimed === true }
  : null;

// 옛 세이브(블록 없음)·손상 = 빈 블록. 있는 값은 그대로.
export function normalizeMissions(m) {
  const out = emptyMissions();
  if (!m || typeof m !== 'object') return out;
  const list = (a) => (Array.isArray(a) ? a.map(entry).filter(Boolean) : []);
  return { day: typeof m.day === 'string' ? m.day : null, d: list(m.d), dChest: m.dChest === true,
    week: typeof m.week === 'string' ? m.week : null, w: list(m.w), wChest: m.wChest === true, seen: typeof m.seen === 'string' ? m.seen : null };
}

const COUNTERS = ['kills', 'bossKills', 'dChests', 'compWave', 'elites', 'noDmg', 'skills', 'items', 'chainBest', 'compWeeks', 'wChests'];
export function normalizeAch(a) {
  const out = emptyAch();
  if (!a || typeof a !== 'object') return out;
  const n = a.n ?? {};
  for (const k of COUNTERS) out.n[k] = num(n[k]);
  out.n.compWeek = typeof n.compWeek === 'string' ? n.compWeek : null;
  for (const k of Object.keys(out.n.sp)) out.n.sp[k] = num(n.sp?.[k]);
  for (const k of Object.keys(out.n.combo)) out.n.combo[k] = num(n.combo?.[k]);
  out.got = Array.isArray(a.got) ? [...new Set(a.got.filter((x) => typeof x === 'string'))] : [];
  return out;
}

// 'YYYY-MM-DD'(KST) -> ISO 주 '2026-W49'(월요일 시작). 서버 comp_season·src/ranking seasonAt과 같은 계산.
export function isoWeekOf(day) {
  const ms = Date.parse(`${day}T00:00:00Z`);
  const thu = ms + (3 - ((new Date(ms).getUTCDay() + 6) % 7)) * DAY_MS;
  const year = new Date(thu).getUTCFullYear();
  const week = 1 + Math.floor((thu - Date.UTC(year, 0, 1)) / (7 * DAY_MS));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

// 문자열 -> 32bit 시드(FNV-1a).
function seedOf(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

// 해금: 고르는 순간의 상태(ctx). compOpen = 경쟁 모드 열림, hotbarItem = 하단 바에 1개 이상 있는 아이템이 있음.
const unlocked = (m, ctx) => !m.unlock || ((!m.unlock.compOpen || !!ctx.compOpen) && (!m.unlock.hotbarItem || !!ctx.hotbarItem));

// 일일 4개: 'fixed' 갈래(출석) 먼저, 나머지 갈래(풀에 나온 순서)에서 해금된 것 중 하나씩. 시드 = 날짜 + 플레이어 id.
// ctx = { day, playerId, compOpen, hotbarItem }
export function pickDaily(cfg, ctx) {
  const pool = cfg.daily.pool;
  const rng = createRng(seedOf(`${ctx.day}|${ctx.playerId ?? ''}`));
  const picks = pool.filter((m) => m.branch === 'fixed');
  const branches = [...new Set(pool.map((m) => m.branch))].filter((b) => b !== 'fixed');
  for (const b of branches) {
    const c = pool.filter((m) => m.branch === b && unlocked(m, ctx));
    if (c.length) picks.push(c[Math.floor(rng() * c.length)]);
  }
  return picks.slice(0, cfg.daily.count).map((m) => ({ id: m.id, ev: m.ev, target: m.target, prog: 0, claimed: false }));
}

// 주간 5개. after(경쟁 모드가 열려 있으면 ev·target을 바꿈 - w_boss).
export function pickWeekly(cfg, ctx) {
  return cfg.weekly.list.map((m) => {
    const alt = m.after?.compOpen && ctx.compOpen ? m.after : null;
    return { id: m.id, ev: alt?.ev ?? m.ev, target: alt?.target ?? m.target, prog: 0, claimed: false };
  });
}

// 날짜·주가 바뀌었으면 새로 고르고 진행 0. 바뀌었으면 true. ctx = pickDaily ctx + week.
export function rollMissions(m, cfg, ctx) {
  let changed = false;
  if (m.day !== ctx.day) {
    Object.assign(m, { day: ctx.day, d: pickDaily(cfg, ctx), dChest: false });
    changed = true;
  }
  if (m.week !== ctx.week) {
    Object.assign(m, { week: ctx.week, w: pickWeekly(cfg, ctx), wChest: false });
    changed = true;
  }
  return changed;
}

// ev 진행 +n(목표에서 멈춤). 받은 임무는 그대로. 바뀌었으면 true.
export function addProgress(m, ev, n = 1) {
  let changed = false;
  for (const e of [...m.d, ...m.w]) {
    if (e.ev !== ev || e.claimed || e.prog >= e.target) continue;
    e.prog = Math.min(e.target, e.prog + n);
    changed = true;
  }
  return changed;
}

// 상태로 판정하는 임무(출석 받음·무료 받음) - 이뤘으면 목표까지 채운다.
export function markDone(m, ev) {
  let changed = false;
  for (const e of m.d) if (e.ev === ev && e.prog < e.target) (e.prog = e.target), (changed = true);
  return changed;
}

export const isDone = (e) => !!e && e.prog >= e.target;
export const chestReady = (list, got) => !got && list.length > 0 && list.every(isDone);

// 업적 판정용 값. save = { bestFloor(다음에 깰 층), towerLevels, spirits(perm.spirits), storySeen, compBestWave(이번 주 기록) }.
// 최고 층·석상·정령·스토리·경쟁 웨이브는 세이브에서 바로(기존 플레이어 소급), 누적 카운터는 ach.n(0부터).
export function achStats(save, ach) {
  const lv = Array.isArray(save.towerLevels) && save.towerLevels.length ? save.towerLevels : [0];
  const n = ach.n;
  return {
    bestFloor: Math.max(0, num(save.bestFloor) - 1),
    bossKills: n.bossKills,
    guardMaxLevel: Math.max(...lv),
    guardMinLevel: Math.min(...lv),
    spirits: Object.keys(save.spirits ?? {}).length,
    storySeen: Array.isArray(save.storySeen) ? save.storySeen : [],
    sp: n.sp,
    combo: n.combo,
    comboKinds: Object.values(n.combo).filter((v) => v > 0).length,
    compBestWave: Math.max(n.compWave, num(save.compBestWave)),
    dChests: n.dChests,
    kills: n.kills, elites: n.elites, noDmg: n.noDmg, skills: n.skills, items: n.items, chainBest: n.chainBest,
    compWeeks: n.compWeeks, wChests: n.wChests,
  };
}

// 무피해 층 클리어로 셀 층인가: 성벽이 안 맞았고, 그 층 >= 깬 최고 층 - 20(docs/missions.md). 경쟁 판은 부르는 쪽이 뺀다.
export const noDmgCounts = (floor, bestCleared, wallHit) => !wallHit && floor >= bestCleared - 20;

// 경쟁 판을 끝낸 서로 다른 ISO 주 수 +1(같은 주는 한 번). 바뀌었으면 true.
export function countCompWeek(n, week) {
  if (!week || n.compWeek === week) return false;
  n.compWeek = week;
  n.compWeeks += 1;
  return true;
}

const statOf = (stats, path) => path.split('.').reduce((o, k) => o?.[k], stats);

// 단계 이룸: 목표가 문자열이면 그 id를 본 적 있음(story.seen), 숫자면 값 >= 목표.
export function stepReached(stats, line, step) {
  const v = statOf(stats, line.stat);
  return typeof step.target === 'string' ? Array.isArray(v) && v.includes(step.target) : (v ?? 0) >= step.target;
}

// 서버 없는 빌드의 상자·업적 받기 = SQL mission_claim(server/supabase/migrations/20261205000000_missions.sql)과 같은 판정을 기기에서.
// 결과 모양도 같다: { ok, granted:[{txId, bundle}], rejected:[{key, reason}] } | { ok:false, reason:'badRequest' }.
// today = KST 'YYYY-MM-DD'(주 = isoWeekOf(today)), bestFloor = 서버 players.best_floor 자리, claimed(txId) = 이미 받음(세이브 기록).
// 밴·옛 빌드(updateRequired)는 서버에만 있다. 서버를 고치면 여기도 같이(tests/missions.test.js가 서버 테스트 케이스를 따라 한다).
export function claimLocal(cfg, kind, key, { today, bestFloor = 0, claimed }) {
  let keys;
  if ((kind === 'daily' || kind === 'weekly') && typeof key === 'string') keys = [key];
  else if (kind === 'ach' && Array.isArray(key) && key.length >= 1 && key.length <= 70 && key.every((k) => typeof k === 'string')) keys = key;
  else return { ok: false, reason: 'badRequest' };
  const granted = [];
  const rejected = [];
  const seen = new Set();
  for (const k of keys) {
    let txId;
    let bundle;
    if (kind === 'daily') {
      if (k !== today) { rejected.push({ key: k, reason: 'badKey' }); continue; }
      txId = `msn:d:${k}`;
      const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // isodow - 1
      bundle = { spiritStones: cfg.daily.chest.spiritStones, items: cfg.daily.chest.itemsByIsoDay[dow] };
    } else if (kind === 'weekly') {
      if (k !== isoWeekOf(today)) { rejected.push({ key: k, reason: 'badKey' }); continue; }
      txId = `msn:w:${k}`;
      bundle = cfg.weekly.chest;
    } else {
      const line = cfg.achievements.find((l) => l.steps.some((st) => st.id === k));
      const step = line?.steps.find((st) => st.id === k);
      if (!step) { rejected.push({ key: k, reason: 'unknown' }); continue; }
      if (line.branch === 'floor' && step.target > (bestFloor ?? 0)) { rejected.push({ key: k, reason: 'floor' }); continue; }
      txId = `ach:${k}`;
      bundle = step.bundle;
    }
    if (seen.has(txId) || claimed(txId)) { rejected.push({ key: k, reason: 'already' }); continue; }
    seen.add(txId);
    granted.push({ txId, bundle });
  }
  return { ok: true, granted, rejected };
}

// 받을 수 있는 업적 id 전부(이뤘고 안 받음) - [모두 받기]가 그대로 보낸다. 한 줄에 여러 단계도(소급).
export function claimableAch(cfg, ach, stats) {
  const out = [];
  for (const line of cfg.achievements) {
    for (const step of line.steps) if (!ach.got.includes(step.id) && stepReached(stats, line, step)) out.push(step.id);
  }
  return out;
}

// ---------- 업적 탭 목록(docs/missions.md 4-1, 7장) ----------
// 줄마다 다음 단계 하나. state: claim(받을 수 있음) | progress | unknown(안 해 본 조합 - "? × ?" + 힌트) | locked(갈래 잠김) | done(다 받음).
// 정렬: 받을 수 있는 것 -> 진행 중(가까운 순) -> 안 해 본 조합 -> 잠김 -> 다 받은 것. opts.compOpen = 경쟁 모드 열림(아니면 경쟁 갈래 잠김).
const ORDER = { claim: 0, progress: 1, unknown: 2, locked: 3, done: 4 };
export function achRows(cfg, ach, stats, { compOpen = true } = {}) {
  const rows = cfg.achievements.map((line, i) => {
    const total = line.steps.length;
    const got = line.steps.filter((s) => ach.got.includes(s.id)).length;
    const step = line.steps.find((s) => !ach.got.includes(s.id)) ?? null;
    const base = { line: line.line, branch: line.branch, stat: line.stat, got, total, step, i };
    if (!step) return { ...base, state: 'done', prog: 1, target: 1 };
    const reached = stepReached(stats, line, step);
    const v = statOf(stats, line.stat);
    const target = typeof step.target === 'string' ? 1 : step.target;
    const prog = typeof step.target === 'string' ? (reached ? 1 : 0) : Math.min(target, v ?? 0);
    let state = reached ? 'claim' : 'progress';
    if (!reached && line.branch === 'comp' && !compOpen) state = 'locked';
    else if (!reached && line.branch === 'combo' && line.stat.startsWith('combo.') && got === 0 && !(v > 0)) state = 'unknown';
    return { ...base, state, prog, target };
  });
  return rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.state === 'progress' ? b.prog / b.target - a.prog / a.target : 0) || a.i - b.i);
}

// 갈래 칩: 'all' + config 순서의 갈래. badge = 그 갈래에 받을 것 있음, locked = 경쟁 모드 닫힘.
export function achChips(cfg, rows, { compOpen = true } = {}) {
  const branches = ['all', ...new Set(cfg.achievements.map((l) => l.branch))];
  return branches.map((b) => ({
    branch: b,
    badge: rows.some((r) => r.state === 'claim' && (b === 'all' || r.branch === b)),
    locked: b === 'comp' && !compOpen,
  }));
}
