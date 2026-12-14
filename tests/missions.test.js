// 임무·업적 표: config/missions.json(게임) == server/supabase/functions/_shared/missions.json(서버 판정 사본), docs/missions.md 합계.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const cfg = read('../config/missions.json');
const steps = cfg.achievements.flatMap((l) => l.steps);
const sum = (k) => steps.reduce((n, s) => n + (s.bundle[k] ?? 0), 0);

test('서버 사본이 config와 같다', () => {
  assert.deepEqual(read('../server/supabase/functions/_shared/missions.json'), cfg);
});

// v1.2: 61 -> 100단계(4-6), 다이아·정령석 합계는 5-1과 같다.
test('업적 100단계, id 중복 없음, 다이아 900·정령석 630(docs/missions.md 4장 표, 5-1)', () => {
  assert.equal(steps.length, 100);
  assert.equal(new Set(steps.map((s) => s.id)).size, 100);
  assert.equal(sum('diamonds'), 900);
  assert.equal(sum('spiritStones'), 630);
});

test('일일 4개·풀 12개, 요일 아이템 7개, 주간 5개, 보상 아이템 id는 items.json에 있다', () => {
  const items = read('../config/items.json').items;
  assert.equal(cfg.daily.count, 4);
  assert.equal(cfg.daily.pool.length, 12);
  assert.equal(cfg.daily.chest.itemsByIsoDay.length, 7);
  assert.equal(cfg.weekly.list.length, 5);
  const ids = [...cfg.daily.chest.itemsByIsoDay, cfg.weekly.chest.items, ...steps.map((s) => s.bundle.items ?? {})].flatMap(Object.keys);
  for (const id of ids) assert.ok(items[id], id);
});

// ---------- B단계: 앱 로직(src/core/missions, src/game/missions.js) ----------
import {
  pickDaily, pickWeekly, rollMissions, isoWeekOf, normalizeMissions, normalizeAch, emptyAch, achStats, claimableAch, noDmgCounts, countCompWeek, claimLocal,
} from '../src/core/missions/missions.js';
import { createMissions } from '../src/game/missions.js';
import { Inventory } from '../src/game/inventory.js';
import { defaultInv, pruneGrantedTx } from '../src/core/inventory/inventory.js';
import { COMBO_KIND, SPECIAL_KIND } from '../src/core/specials.js';
import { bundleOf, emptyDay } from '../src/game/metrics.js';
import { planNotifications, kstAt } from '../src/notify/plan.js';
import { setLocale } from '../src/config/i18n.js';

const ITEMS = read('../config/items.json');
const ctx = (o = {}) => ({ day: '2026-12-03', week: '2026-W49', playerId: 'p1', compOpen: true, hotbarItem: true, ...o });
const branchOf = (id) => cfg.daily.pool.find((m) => m.id === id).branch;

test('일일 고르기: 같은 날·같은 사람 = 같은 4개, 1번 칸 출석 고정, 갈래 안 겹침', () => {
  const a = pickDaily(cfg, ctx());
  assert.deepEqual(pickDaily(cfg, ctx()), a);
  assert.equal(a.length, 4);
  assert.equal(a[0].id, 'd_login');
  assert.deepEqual(a.slice(1).map((e) => branchOf(e.id)).sort(), ['battle', 'growth', 'puzzle']);
  // 날짜·사람이 바뀌면 30번 중 한 번은 다르게 나온다(시드가 실제로 쓰인다)
  const key = (o) => pickDaily(cfg, ctx(o)).map((e) => e.id).join();
  const days = Array.from({ length: 30 }, (_, i) => key({ day: `2026-12-${String(i + 1).padStart(2, '0')}` }));
  assert.ok(new Set(days).size > 1);
  assert.ok(Array.from({ length: 30 }, (_, i) => key({ playerId: `p${i}` })).some((k) => k !== key({})));
});

test('일일 해금: 경쟁 안 열림 = d_comp 없음, 하단 바에 1개 이상 있는 아이템 없음 = d_item 없음', () => {
  for (let i = 0; i < 200; i++) {
    const ids = pickDaily(cfg, ctx({ playerId: `x${i}`, compOpen: false, hotbarItem: false })).map((e) => e.id);
    assert.ok(!ids.includes('d_comp') && !ids.includes('d_item'), ids.join());
    assert.equal(ids.length, 4);
  }
  const all = new Set();
  for (let i = 0; i < 200; i++) for (const e of pickDaily(cfg, ctx({ playerId: `x${i}` }))) all.add(e.id);
  assert.ok(all.has('d_comp') && all.has('d_item'));
});

test('주간: 경쟁 열림이면 w_boss = 경쟁 3판, 아니면 보스 층 5번', () => {
  assert.deepEqual(pickWeekly(cfg, ctx({ compOpen: false })).find((e) => e.id === 'w_boss'), { id: 'w_boss', ev: 'bossEnter', target: 5, prog: 0, claimed: false });
  assert.deepEqual(pickWeekly(cfg, ctx()).find((e) => e.id === 'w_boss'), { id: 'w_boss', ev: 'compRun', target: 3, prog: 0, claimed: false });
});

test('ISO 주: 일요일 = 그 주, 월요일 = 다음 주, 연말(서버 comp_season과 같은 계산)', () => {
  assert.equal(isoWeekOf('2026-12-06'), '2026-W49');
  assert.equal(isoWeekOf('2026-12-07'), '2026-W50');
  assert.equal(isoWeekOf('2027-01-01'), '2026-W53');
  assert.equal(isoWeekOf('2027-01-04'), '2027-W01');
});

test('날짜 넘김: 같은 날은 진행 유지, 날이 바뀌면 새로 고르고 0, 주가 바뀌면 주간도', () => {
  const m = normalizeMissions(null);
  assert.equal(rollMissions(m, cfg, ctx()), true);
  m.d[0].prog = 1;
  m.w[0].prog = 3;
  m.dChest = true;
  assert.equal(rollMissions(m, cfg, ctx()), false);
  assert.equal(m.d[0].prog, 1);
  rollMissions(m, cfg, ctx({ day: '2026-12-04' }));
  assert.equal(m.d[0].prog, 0);
  assert.equal(m.dChest, false);
  assert.equal(m.w[0].prog, 3); // 같은 주
  rollMissions(m, cfg, ctx({ day: '2026-12-07', week: '2026-W50' }));
  assert.equal(m.w[0].prog, 0);
});

// 가짜 플레이어 + createMissions. now = 2026-12-03 12:00 KST.
function setup({ bestFloor = 1, call = async () => ({ ok: false, reason: 'offline' }), online = true, practice = false, local = false } = {}) {
  const data = defaultInv();
  data.items = { hammer: 3 };
  data.loadout.hotbar = ['hammer', null, null, null];
  const wallet = { gold: 0, diamonds: 0 };
  const player = {
    bestFloor, towerLevels: [1, 1, 1, 1, 1], story: { seen: [] }, ranking: { profile: { playerId: 'p1' }, comp: { best: { floor: 0 } } },
    missions: normalizeMissions(null), ach: normalizeAch(null), saves: 0, save() { this.saves++; },
    inventory: new Inventory(data, { wallet, config: ITEMS, clock: () => 1 }),
  };
  const calls = [];
  const mt = createMissions();
  let mx = null;
  const clock = { t: Date.parse('2026-12-03T03:00:00Z') };
  mt.init(cfg, {
    player, local, now: () => clock.t, floorGold: () => 100, compOpen: () => false,
    call: async (n, b) => (calls.push([n, b]), call(n, b)), online: () => online, practice: () => practice, metrics: (n, c) => (mx = [n, c]),
  });
  return { mt, player, wallet, calls, clock, metrics: () => mx };
}

test('카운터: 특수 잼 4종(부스터·무지개 아이템으로 놓은 것 제외), 조합 10종 각각, 연쇄, 처치·보스, 같은 효과는 한 번만', () => {
  const { mt, player } = setup();
  const effects = [];
  const gs = { effects, resolutions: [] };
  for (const kind of Object.values(SPECIAL_KIND)) effects.push({ type: 'specialCreate', kind }, { type: 'specialCreate', kind, placed: true });
  for (const comboKind of Object.values(COMBO_KIND)) effects.push({ type: 'comboActivate', comboKind });
  gs.resolutions.push({ id: 1, cascadeIndex: 2 }, { id: 2, cascadeIndex: 3 });
  mt.watchPuzzle(gs);
  mt.watchPuzzle(gs); // 같은 프레임 효과가 남아 있어도 다시 안 셈
  gs.resolutions[0].cascadeIndex = 4;
  mt.watchPuzzle(gs);
  const n = player.ach.n;
  assert.deepEqual(n.sp, { line: 1, bomb: 1, color: 1, box: 1 });
  assert.deepEqual(Object.keys(n.combo).sort(), Object.values(COMBO_KIND).sort());
  for (const k of Object.values(COMBO_KIND)) assert.equal(n.combo[k], 1, k);
  mt.watchBattle({ events: [{ type: 'enemyDie', rank: 'normal' }, { type: 'enemyDie', rank: 'boss' }, { type: 'enemyDie', tutorial: true }, { type: 'skillCast' }] });
  assert.deepEqual([n.kills, n.bossKills], [2, 1]);
  const prog = Object.fromEntries([...player.missions.d, ...player.missions.w].map((e) => [e.id, e.prog]));
  if ('d_specials' in prog) assert.equal(prog.d_specials, 4);
  if ('d_combo' in prog) assert.equal(prog.d_combo, 2); // 목표 2에서 멈춤
  if ('d_chain' in prog) assert.equal(prog.d_chain, 2);
  if ('d_kills' in prog) assert.equal(prog.d_kills, 2);
  assert.equal(prog.w_specials, 4);
  assert.equal(prog.w_kills, 2);
});

test('v1.2 카운터: 연쇄는 최댓값, 기술·엘리트 처치(보스 제외, 층 시작은 안 셈)·아이템(경쟁 키트 제외), 무피해 -20 조건, 시즌 주는 같은 주 한 번', () => {
  const { mt, player } = setup({ bestFloor: 61 }); // 깬 최고 층 60
  const n = player.ach.n;
  const gs = { effects: [], resolutions: [{ id: 1, cascadeIndex: 6 }] };
  mt.watchPuzzle(gs);
  gs.resolutions = [{ id: 2, cascadeIndex: 4 }];
  mt.watchPuzzle(gs);
  assert.equal(n.chainBest, 6); // 누적 아님
  mt.watchBattle({ events: [{ type: 'skillCast' }, { type: 'skillCast' }, { type: 'enemyDie', rank: 'elite' }, { type: 'enemyDie', rank: 'elite' }, { type: 'enemyDie', rank: 'boss' }, { type: 'enemyDie', rank: 'elite', tutorial: true }] });
  mt.floorBegin('normal');
  mt.floorBegin('elite');
  mt.floorBegin('boss');
  mt.itemUse(false);
  mt.itemUse(true); // 경쟁 고정 키트
  assert.deepEqual([n.skills, n.elites, n.items], [2, 2, 1]);
  if (player.missions.d.some((e) => e.id === 'd_item')) assert.equal(player.missions.d.find((e) => e.id === 'd_item').prog, 2); // 임무는 경쟁도 셈(D-6)
  mt.floorClear(40, false); // 60 - 20 = 40 이상
  mt.floorClear(39, false); // 너무 낮음
  mt.floorClear(61, true); // 성벽 맞음
  mt.floorClear(61, false);
  assert.equal(n.noDmg, 2);
  assert.deepEqual([noDmgCounts(10, 0, false), noDmgCounts(5, 30, false), noDmgCounts(10, 30, false)], [true, false, true]);
  mt.compEnd(12);
  mt.compEnd(8); // 같은 주
  assert.deepEqual([n.compWeeks, n.compWeek, n.compWave], [1, '2026-W49', 12]);
  assert.equal(countCompWeek(n, '2026-W50'), true);
  assert.equal(countCompWeek(n, '2026-W50'), false);
  assert.equal(n.compWeeks, 2);
  const s = mt.stats();
  assert.deepEqual([s.chainBest, s.skills, s.elites, s.items, s.noDmg, s.compWeeks, s.kills, s.bossKills], [6, 2, 2, 1, 2, 2, 3, 1]);
  assert.ok(mt.claimableAch().includes('chain_5'));
  // 옛 세이브(새 카운터 없음) = 0, 손상 값 정리
  const old = normalizeAch({ n: { kills: 7, chainBest: -3, compWeek: 5 }, got: [] });
  assert.deepEqual([old.n.kills, old.n.chainBest, old.n.compWeeks, old.n.compWeek, old.n.wChests], [7, 0, 0, null, 0]);
});

test('v1.2 주간 상자 누적: 서버가 지급을 확인했을 때만 +1, already는 안 셈', async () => {
  const replies = [];
  const { mt, player } = setup({ call: async (n) => (n === 'mission-claim' ? replies.shift() : { ok: true }) });
  for (const e of player.missions.w) e.prog = e.target;
  replies.push({ ok: true, granted: [], rejected: [{ key: player.missions.week, reason: 'already' }] });
  await mt.claimServer('weekly');
  assert.deepEqual([player.missions.wChest, player.ach.n.wChests], [true, 0]);
  player.missions.wChest = false;
  replies.push({ ok: true, granted: [{ txId: `msn:w:${player.missions.week}`, bundle: { diamonds: 40 } }], rejected: [] });
  await mt.claimServer('weekly');
  assert.deepEqual([player.missions.wChest, player.ach.n.wChests], [true, 1]);
});

test('v1.2 연습·경쟁: 연습은 새 카운터도 안 셈, 무피해는 경쟁 판에서 안 옴(main.js가 빼고 부름)', () => {
  const { mt, player } = setup({ practice: true });
  mt.watchPuzzle({ effects: [], resolutions: [{ id: 1, cascadeIndex: 9 }] });
  mt.watchBattle({ events: [{ type: 'skillCast' }, { type: 'enemyDie', rank: 'elite' }] });
  mt.itemUse(false);
  mt.floorClear(1, false);
  const n = player.ach.n;
  assert.deepEqual([n.skills, n.items, n.noDmg, n.elites], [0, 0, 0, 0]);
  assert.equal(n.chainBest, 0);
});

test('튜토리얼 다시 보기(연습)는 안 센다', () => {
  const { mt, player } = setup({ practice: true });
  mt.watchPuzzle({ effects: [{ type: 'specialCreate', kind: 'line' }], resolutions: [] });
  mt.watchBattle({ events: [{ type: 'enemyDie', rank: 'boss' }] });
  mt.add('upgrade');
  assert.deepEqual([player.ach.n.sp.line, player.ach.n.kills], [0, 0]);
  assert.equal(player.missions.w.find((e) => e.id === 'w_upgrade').prog, 0);
});

test('출석·상점 무료는 grantedTx(att:·free:{오늘})로 채움, 임무 골드는 기기 tx msn:g, 지표 묶음', () => {
  const { mt, player, wallet, metrics } = setup();
  const m = player.missions;
  assert.equal(m.day, '2026-12-03');
  player.inventory.grant({ diamonds: 10 }, { src: 'attendance', txId: 'att:2026-12-03' });
  mt.sync();
  assert.equal(m.d[0].prog, 1);
  assert.equal(mt.claimMission('d', 0).ok, true);
  assert.equal(wallet.gold, 100);
  assert.ok(player.inventory.data.grantedTx.includes('msn:g:2026-12-03:1'));
  assert.equal(mt.claimMission('d', 0).reason, 'notReady'); // 두 번 안 됨
  assert.deepEqual(metrics(), [1, false]);
  const d = emptyDay('2026-12-03');
  Object.assign(d, { missions: 3, dChest: true });
  assert.deepEqual([bundleOf(d).missions, bundleOf(d).dChest], [3, true]);
});

test('상자 받기: mission-claim -> grant(txId) -> claims-granted, 주간 w_days·누적 +1, already = 받은 것으로, 오프라인', async () => {
  const replies = [];
  const { mt, player, calls } = setup({ call: async (n) => (n === 'mission-claim' ? replies.shift() : { ok: true }) });
  for (const e of player.missions.d) e.prog = e.target;
  replies.push({ ok: true, granted: [{ txId: 'msn:d:2026-12-03', bundle: { spiritStones: 3, items: { hammer: 2 } } }], rejected: [] });
  const r = await mt.claimServer('daily');
  assert.equal(r.ok, true);
  assert.deepEqual(calls.slice(0, 2), [['mission-claim', { kind: 'daily', key: '2026-12-03' }], ['claims-granted', { txIds: ['msn:d:2026-12-03'] }]]);
  assert.equal(player.inventory.count('hammer'), 5);
  assert.equal(player.missions.dChest, true);
  assert.equal(player.ach.n.dChests, 1);
  assert.equal(player.missions.w.find((e) => e.id === 'w_days').prog, 1);
  assert.equal((await mt.claimServer('daily')).reason, 'notReady');
  // 업적: granted + already는 got, floor 거절은 남김
  player.bestFloor = 31;
  replies.push({ ok: true, granted: [{ txId: 'ach:floor_10', bundle: { diamonds: 10 } }], rejected: [{ key: 'floor_20', reason: 'already' }, { key: 'floor_30', reason: 'floor' }] });
  await mt.claimServer('ach');
  assert.deepEqual(calls.at(-2), ['mission-claim', { kind: 'ach', key: ['floor_10', 'floor_20', 'floor_30'] }]);
  assert.deepEqual(player.ach.got, ['floor_10', 'floor_20']);
  assert.deepEqual(mt.claimableAch(), ['floor_30']);
  const off = setup({ online: false });
  assert.equal((await off.mt.claimServer('ach', ['floor_10'])).reason, 'offline');
});

test('업적 소급: 깬 최고 층 0/55/120, 스토리 엔딩, 석상, 정령, 경쟁 웨이브(세이브에서 바로), 누적은 0부터', () => {
  const ach = emptyAch();
  const floors = (best) => claimableAch(cfg, ach, achStats({ bestFloor: best + 1, towerLevels: [1] }, ach)).filter((id) => id.startsWith('floor_'));
  assert.deepEqual(floors(0), []);
  assert.deepEqual(floors(55), ['floor_10', 'floor_20', 'floor_30', 'floor_50']);
  assert.deepEqual(floors(120), ['floor_10', 'floor_20', 'floor_30', 'floor_50', 'floor_70', 'floor_100']);
  assert.deepEqual(floors(300).slice(-3), ['floor_200', 'floor_250', 'floor_300']);
  assert.deepEqual(claimableAch(cfg, ach, achStats({ bestFloor: 1, towerLevels: [130, 1, 1, 1, 1] }, ach)).filter((id) => id.startsWith('guard_one')),
    ['guard_one_20', 'guard_one_35', 'guard_one_50', 'guard_one_100', 'guard_one_120']);
  const s = achStats({ bestFloor: 1, towerLevels: [50, 36, 20, 20, 21], spirits: { a: {}, b: {}, c: {} }, storySeen: ['opening', 'ending'], compBestWave: 25 }, ach);
  const got = claimableAch(cfg, ach, s);
  assert.deepEqual(got, ['guard_one_20', 'guard_one_35', 'guard_one_50', 'guard_all_20', 'spirit_3', 'story_opening', 'story_ending', 'comp_first', 'comp_wave_12', 'comp_wave_16', 'comp_wave_20', 'comp_wave_25']);
  ach.got.push('story_opening');
  assert.ok(!claimableAch(cfg, ach, s).includes('story_opening'));
  assert.ok(!claimableAch(cfg, ach, achStats({ bestFloor: 1, storySeen: ['opening'] }, ach)).includes('story_ending'));
  ach.n.combo.box_box = 30;
  ach.n.sp.color = 10;
  assert.deepEqual(claimableAch(cfg, ach, achStats({ bestFloor: 1 }, ach)), ['sp_color_1', 'combo_box_box_first', 'combo_box_box_master']);
});

test('세이브 마이그레이션: 블록 없는 옛 세이브 = 빈 블록, 손상 값 정리, grantedTx 90일 정리에 msn:d·msn:w·msn:g(ach 영구)', () => {
  assert.deepEqual(normalizeMissions(undefined), { day: null, d: [], dChest: false, week: null, w: [], wChest: false, seen: null });
  assert.deepEqual(normalizeAch(undefined), emptyAch());
  const a = normalizeAch({ n: { kills: 5, sp: { line: 3 }, combo: { box_box: 'x' } }, got: ['floor_10', 'floor_10', 3] });
  assert.deepEqual([a.n.kills, a.n.sp.line, a.n.sp.bomb, a.n.combo.box_box, a.got], [5, 3, 0, 0, ['floor_10']]);
  const m = normalizeMissions({ day: '2026-12-03', d: [{ id: 'd_login', ev: 'att', target: 1, prog: 1, claimed: true }, { bad: 1 }] });
  assert.equal(m.d.length, 1);
  const tx = ['msn:d:2026-08-01', 'msn:d:2026-12-01', 'msn:g:2026-08-01:2', 'msn:w:2026-W30', 'msn:w:2026-W48', 'msn:g:2026-W30:5', 'ach:floor_10'];
  assert.deepEqual(pruneGrantedTx(tx, '2026-12-03'), ['msn:d:2026-12-01', 'msn:w:2026-W48', 'ach:floor_10']);
});

test('알림 N7: 오늘 상자 안 받았으면 20:00 한 번, 받았으면 없음, 광고성 끄면 없음', () => {
  setLocale('ko');
  const now = Date.parse('2026-12-03T03:00:00Z');
  const n7 = (missions, ad = true) => planNotifications({ missions, localHour: () => 12 }, now, { info: true, ad }).filter((n) => n.kind === 'n7');
  const list = n7({ day: '2026-12-03', dChest: false });
  assert.equal(list.length, 1);
  assert.equal(list[0].atMs, kstAt('2026-12-03', 20));
  assert.equal(n7({ day: '2026-12-03', dChest: true }).length, 0);
  assert.equal(n7({ day: '2026-12-03', dChest: false }, false).length, 0);
});

// ---------- C단계: 팝업 배치·업적 목록·완료 띠 ----------
import { achRows, achChips } from '../src/core/missions/missions.js';
import { missionsLayout, MissionBand, resetText, stepText, lineName, achDesc } from '../src/render/missionsPopup.js';

test('업적 목록: 받을 것 -> 진행 중(가까운 순) -> 안 해 본 조합 -> 잠김 -> 다 받음, 경쟁 닫히면 잠김 칩', () => {
  setLocale('ko');
  const ach = emptyAch();
  ach.got.push(...cfg.achievements.find((l) => l.line === 'boss').steps.map((s) => s.id));
  ach.n.combo.line_line = 3;
  const rows = achRows(cfg, ach, achStats({ bestFloor: 12, towerLevels: [15, 15, 15, 15, 15] }, ach), { compOpen: false });
  assert.equal(rows[0].line, 'floor');
  assert.equal(rows[0].state, 'claim');
  assert.equal(rows.find((r) => r.line === 'combo_line_line').state, 'claim'); // 첫 발동 이룸
  assert.equal(rows.find((r) => r.line === 'combo_box_box').state, 'unknown');
  assert.equal(rows.find((r) => r.line === 'comp').state, 'locked');
  assert.equal(rows.at(-1).line, 'boss');
  assert.equal(rows.at(-1).state, 'done');
  const st = rows.map((r) => r.state);
  assert.deepEqual(st, [...st].sort((a, b) => ['claim', 'progress', 'unknown', 'locked', 'done'].indexOf(a) - ['claim', 'progress', 'unknown', 'locked', 'done'].indexOf(b)));
  const prog = rows.filter((r) => r.state === 'progress').map((r) => r.prog / r.target);
  assert.deepEqual(prog, [...prog].sort((a, b) => b - a));
  const chips = achChips(cfg, rows, { compOpen: false });
  assert.deepEqual(chips.map((c) => c.branch), ['all', 'floor', 'boss', 'guardian', 'spirit', 'story', 'special', 'combo', 'battle', 'play', 'comp', 'steady']);
  assert.deepEqual(chips.filter((c) => c.badge).map((c) => c.branch), ['all', 'floor', 'combo']);
  assert.deepEqual(chips.filter((c) => c.locked).map((c) => c.branch), ['comp']);
  assert.equal(rows.find((r) => r.line === 'season').state, 'locked'); // 시즌 참가도 경쟁 갈래
  assert.equal(lineName({ line: 'combo_box_color' }), '박스 × 무지개');
  assert.equal(stepText(rows.find((r) => r.line === 'story')), '오프닝 보기');
});

test('업적 칩 12개 = 2줄 6칸, 패널(448)을 넘으니 가로 스크롤(범위 안으로 자름), 새 줄 문구', () => {
  setLocale('ko');
  const ach = emptyAch();
  const rows = achRows(cfg, ach, achStats({ bestFloor: 1 }, ach));
  const v = { online: true, busy: false, ach: { rows, chips: achChips(cfg, rows), claimable: 0 } };
  const L = missionsLayout([0, 0], v, { tab: 'ach', chip: 'all', scroll: 0, chipScroll: 999 });
  assert.equal(L.chipMax, 6 * 84 + 5 * 6 - 448);
  assert.equal(L.chipScroll, L.chipMax);
  assert.equal(L.chips[6].r[1], L.chips[0].r[1] + 40); // 7번째 칩 = 둘째 줄 첫 칸
  assert.equal(L.chips[5].r[0] + 84, 36 + 448); // 맨 끝까지 밀면 마지막 칸 오른쪽 = 패널 오른쪽
  const row = (line) => rows.find((r) => r.line === line);
  assert.equal(lineName(row('nodmg')), '무피해 층 클리어');
  assert.deepEqual(['kills', 'chain', 'season', 'wchest'].map((l) => stepText(row(l))), ['1000마리', '5연쇄', '4주', '4번']);
  // 둘째 줄: 무피해 = 조건, 경쟁 웨이브 = 다음 + 고정 Lv(첫 참가는 그냥 다음), 나머지 = 다음
  assert.equal(achDesc(row('nodmg'), 20), '성벽이 한 번도 맞지 않고 층 클리어 (최고 층 −20 이상)');
  const comp = row('comp');
  assert.equal(achDesc(comp, 20), '다음: 첫 참가');
  assert.equal(achDesc({ ...comp, step: { id: 'comp_wave_12', target: 12 } }, 20), '다음: 웨이브 12 · 석상 Lv20 고정 · 실력 업적');
  assert.equal(achDesc(row('kills'), 20), '다음: 1000마리');
});

const fakeView = (o = {}) => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, ev: 'kill', target: 5, prog: i === 1 ? 5 : 0, claimed: i === 0, done: i <= 1, gold: 10 }));
  const chest = (n) => ({ got: false, ready: false, n: 1, total: n, bundle: {} });
  return { online: true, busy: false, d: { resetMs: 1, chest: chest(4), rows: rows(4) }, w: { resetMs: 1, chest: chest(5), rows: rows(5) },
    ach: { rows: [], chips: [], claimable: 0 }, ...o };
};
test('팝업 배치: 일일 4줄은 스크롤 없이 패널 안(안내 줄이 껴도), 주간 5줄은 같은 크기로 스크롤, 받은 줄·진행 중은 못 누름', () => {
  const card = [10, 160, 520, 640];
  const inner = 160 + 128 + 480; // 패널 안쪽 아래
  for (const [tab, v] of [['daily', fakeView()], ['daily', fakeView({ online: false })], ['weekly', fakeView()], ['weekly', fakeView({ online: false })]]) {
    const L = missionsLayout(card, v, { tab, chip: 'all', scroll: 0 });
    assert.ok(L.view[1] + L.view[3] <= inner);
    assert.equal(L.rows[0].r[3], v.online ? 88 : 82);
    if (tab === 'daily') assert.equal(L.maxScroll, 0, `${tab} ${v.online}`);
    else {
      assert.ok(L.maxScroll > 0);
      const end = missionsLayout(card, v, { tab, chip: 'all', scroll: 1e9 });
      assert.equal(end.rows.at(-1).r[1] + end.rows.at(-1).r[3], L.view[1] + L.view[3]); // 끝까지 내리면 마지막 줄이 보기 영역 아래에 딱 맞음
    }
    assert.deepEqual(L.rows.map((r) => !!r.action), [false, true, ...Array(L.rows.length - 2).fill(false)]);
  }
  const off = missionsLayout(card, fakeView({ online: false, d: { ...fakeView().d, chest: { got: false, ready: true, n: 4, total: 4, bundle: {} } } }), { tab: 'daily', chip: 'all', scroll: 0 });
  assert.equal(off.chestBtn.action, 'msnOffline');
  assert.equal(off.notice, 'offline');
  assert.equal(resetText(3 * 86400e3 + 7 * 3600e3 + 12 * 60e3, true), '월요일 초기화까지 3일 07:12');
});

test('완료 띠: 2.2초씩 차례로, 다른 띠가 떠 있으면 시작 안 함', () => {
  const b = new MissionBand();
  const ctx = { save() {}, restore() {}, fillRect() {}, measureText: () => ({ width: 10 }), set font(_) {}, fillText() {}, strokeText() {} };
  const rect = { x: 0, y: 0, width: 540, height: 300 };
  b.push('a');
  b.push('b', true);
  b.draw(ctx, rect, 0, true, null);
  assert.equal(b._cur, null); // 막힘
  b.draw(ctx, rect, 100, false, null);
  assert.equal(b._cur.text, 'a');
  b.draw(ctx, rect, 2200, false, null);
  assert.equal(b._cur.text, 'a');
  b.draw(ctx, rect, 2301, false, null);
  assert.equal(b._cur.text, 'b');
  b.draw(ctx, rect, 4600, false, null);
  assert.equal(b.active, false);
});

// ---------- 서버 없는 빌드(itch·스테이징): 상자·업적을 기기에서(claimLocal = SQL mission_claim과 같은 판정) ----------
// 케이스는 server/supabase/tests/missions_test.ts를 따라 한다(서버의 '지급 확인 전 다시 granted'·밴·옛 빌드는 기기엔 없다).
test('claimLocal = 서버 판정: 일일 오늘만·보상은 요일 아이템 + 정령석, 이미 받음 = already', () => {
  const none = () => false;
  const TODAY = '2026-12-03';
  for (const k of ['2026-12-02', '2026-12-04', '2026-1-1', 'x']) assert.deepEqual(claimLocal(cfg, 'daily', k, { today: TODAY, claimed: none }).rejected, [{ key: k, reason: 'badKey' }]);
  const r = claimLocal(cfg, 'daily', TODAY, { today: TODAY, claimed: none });
  assert.deepEqual(r.granted, [{ txId: `msn:d:${TODAY}`, bundle: { spiritStones: cfg.daily.chest.spiritStones, items: cfg.daily.chest.itemsByIsoDay[3] } }]); // 12-03 = 목(3)
  assert.deepEqual(claimLocal(cfg, 'daily', TODAY, { today: TODAY, claimed: (tx) => tx === `msn:d:${TODAY}` }).rejected, [{ key: TODAY, reason: 'already' }]);
});

test('claimLocal = 서버 판정: 주간 일요일 = 그 주, 월요일 = 다음 주(KST 날짜 기준)', () => {
  const none = () => false;
  assert.deepEqual(claimLocal(cfg, 'weekly', '2026-W50', { today: '2026-12-06', claimed: none }).rejected, [{ key: '2026-W50', reason: 'badKey' }]);
  assert.deepEqual(claimLocal(cfg, 'weekly', '2026-W49', { today: '2026-12-06', claimed: none }).granted, [{ txId: 'msn:w:2026-W49', bundle: cfg.weekly.chest }]);
  assert.deepEqual(claimLocal(cfg, 'weekly', '2026-W49', { today: '2026-12-07', claimed: none }).rejected[0].reason, 'badKey');
  assert.equal(claimLocal(cfg, 'daily', '2026-12-07', { today: '2026-12-06', claimed: none }).rejected[0].reason, 'badKey');
});

test('claimLocal = 서버 판정: 업적 여러 개, 목록 안 중복·받은 것 = already, 층 업적은 bestFloor, 모르는 id, 잘못된 요청', () => {
  const r = claimLocal(cfg, 'ach', ['floor_10', 'floor_30', 'floor_50', 'boss_5', 'combo_all', 'nope', 'floor_10'], { today: '2026-12-03', bestFloor: 35, claimed: () => false });
  assert.deepEqual(r.granted.map((g) => g.txId), ['ach:floor_10', 'ach:floor_30', 'ach:boss_5', 'ach:combo_all']);
  assert.deepEqual(r.granted[0].bundle, { diamonds: 10 });
  assert.deepEqual(r.rejected, [{ key: 'floor_50', reason: 'floor' }, { key: 'nope', reason: 'unknown' }, { key: 'floor_10', reason: 'already' }]);
  assert.deepEqual(claimLocal(cfg, 'ach', ['floor_10'], { today: '2026-12-03', bestFloor: null, claimed: () => false }).rejected, [{ key: 'floor_10', reason: 'floor' }]);
  const ids = cfg.achievements.flatMap((l) => l.steps.map((s) => s.id));
  const many = Array.from({ length: 71 }, (_, i) => ids[i % ids.length]);
  for (const [kind, key] of [['ach', many], ['ach', []], ['ach', [1]], ['ach', 'floor_10'], ['daily', ['2026-12-03']], ['x', '2026-12-03'], ['daily', null]]) {
    assert.equal(claimLocal(cfg, kind, key, { today: '2026-12-03', claimed: () => false }).reason, 'badRequest', `${kind} ${JSON.stringify(key)?.slice(0, 30)}`);
  }
});

test('서버 없는 빌드: 상자 기기 수령 -> 다시 못 받음(새로 읽어도) -> 다음 날 새 상자, 업적 단계 수령, 서버는 안 부른다', async () => {
  const { mt, player, calls, clock } = setup({ local: true, online: false, bestFloor: 12 });
  for (const e of player.missions.d) e.prog = e.target;
  assert.equal(mt.view().online, true); // '연결 필요' 버튼 없음
  const r = await mt.claimServer('daily');
  assert.equal(r.ok, true);
  assert.equal(player.inventory.count('hammer'), 3 + (cfg.daily.chest.itemsByIsoDay[3].hammer ?? 0));
  assert.equal(player.missions.dChest, true);
  assert.equal(player.ach.n.dChests, 1);
  assert.equal((await mt.claimServer('daily')).reason, 'notReady');
  // 세이브를 다시 읽어도(JSON 왕복) 오늘 상자는 받은 것
  player.missions = normalizeMissions(JSON.parse(JSON.stringify(player.missions)));
  for (const e of player.missions.d) e.prog = e.target;
  assert.equal((await mt.claimServer('daily')).reason, 'notReady');
  // 상자 표시만 지워 판정까지 가도 기록(같은 날 dChest)이 막는다 - 서버 already와 같은 자리
  assert.deepEqual(claimLocal(cfg, 'daily', player.missions.day, { today: player.missions.day, claimed: () => true }).rejected[0].reason, 'already');
  // 다음 날(KST): 새 임무·새 상자
  clock.t += 86400e3;
  mt.sync();
  assert.equal(player.missions.day, '2026-12-04');
  assert.equal(player.missions.dChest, false);
  for (const e of player.missions.d) e.prog = e.target;
  assert.equal((await mt.claimServer('daily')).ok, true);
  assert.equal(player.ach.n.dChests, 2);
  // 업적: 깬 최고 층 11 -> floor_10만, 두 번째는 받을 것 없음
  const before = player.inventory.data.grantedTx.length;
  const a = await mt.claimServer('ach', ['floor_10', 'floor_20']);
  assert.equal(a.ok, true);
  assert.deepEqual(player.ach.got, ['floor_10']);
  assert.deepEqual(a.rejected, [{ key: 'floor_20', reason: 'floor' }]);
  assert.ok(player.inventory.data.grantedTx.length > before);
  assert.equal((await mt.claimServer('ach', ['floor_10'])).rejected[0].reason, 'already');
  assert.deepEqual(calls.filter(([n]) => n === 'mission-claim' || n === 'claims-granted'), []);
});
