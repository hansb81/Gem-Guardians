// 지표 기기 쪽(src/game/metrics.js, docs/metrics.md §3) - 날짜 넘김, 층 합치기, 서버 상한 자르기, 오류 정리, take/done 흐름.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollDay, addFloor, bundleOf, emptyDay, scrub, cleanError, errorHash, createMetrics, createFloorWatch, installErrorHandlers, STORAGE_KEY } from '../src/game/metrics.js';

const DAY = 86400e3;
const T0 = Date.parse('2026-12-03T03:00:00Z'); // KST 12-03 12:00

function fakeStore(init = null) {
  const m = new Map(init ? [[STORAGE_KEY, init]] : []);
  return { load: (k) => structuredClone(m.get(k) ?? null), save: (k, v) => m.set(k, structuredClone(v)), get: (k) => m.get(k) };
}
function setup({ now = T0, canSend = true, best = 0, saved = null } = {}) {
  const clock = { t: now };
  const store = fakeStore(saved);
  const m = createMetrics();
  m.init({ now: () => clock.t, canSend: () => canSend, getBestFloor: () => best, store });
  return { m, clock, store };
}

test('rollDay: 같은 날 그대로, 다음 날이면 어제로, 이틀 넘으면 버림, 빈 날은 안 남김', () => {
  const s = { today: { ...emptyDay('2026-12-03'), sessions: 2 }, yesterday: null, errors: [] };
  assert.equal(rollDay(s, '2026-12-03'), s);
  const r = rollDay(s, '2026-12-04');
  assert.deepEqual([r.yesterday.day, r.yesterday.sessions, r.today.day, r.today.sessions], ['2026-12-03', 2, '2026-12-04', 0]);
  assert.equal(rollDay(s, '2026-12-05').yesterday, null);
  assert.equal(rollDay({ today: emptyDay('2026-12-03'), yesterday: null, errors: [] }, '2026-12-04').yesterday, null);
  // 어제 묶음을 못 보낸 채 하루 더 지나면 버림, 못 보낸 어제가 아직 어제면 유지
  const y = { today: emptyDay('2026-12-04'), yesterday: { ...emptyDay('2026-12-03'), ads: 1 }, errors: [] };
  assert.equal(rollDay({ ...y, today: null }, '2026-12-04').yesterday.ads, 1);
  assert.equal(rollDay(y, '2026-12-05').yesterday, null);
});

test('addFloor·bundleOf: 층별 [클리어, 패배], 서버 상한으로 자름, 빈 floors = null', () => {
  const d = emptyDay('2026-12-03');
  addFloor(d, 12, true);
  addFloor(d, 12, false);
  addFloor(d, 13, false);
  addFloor(d, 0, true); // 층 번호 이상 - 합계만
  assert.deepEqual([d.clears, d.fails, d.floors], [2, 2, { 12: [1, 1], 13: [0, 1] }]);
  for (let f = 100; f < 400; f++) addFloor(d, f, true);
  assert.equal(Object.keys(d.floors).length, 200);
  Object.assign(d, { playSec: 999999.7, sessions: -3, tutorial: 'done' });
  d.floors[12] = [5000, 1];
  const b = bundleOf(d, [{ message: 'm', stack: null, extra: 1 }]);
  assert.deepEqual([b.playSec, b.sessions, b.floors[12], b.tutorial, b.errors], [86400, 0, [1000, 1], 'done', [{ message: 'm', stack: null }]]);
  assert.equal(bundleOf(emptyDay('2026-12-03')).floors, null);
});

test('오류 정리: 숫자 5자리·20자 넘는 덩어리 -> #, 메시지 줄 뺀 스택, 같은 해시, 길이 자름', () => {
  assert.equal(scrub('uid 0a1b2c3d-4e5f-6789-abcd-ef0123456789 at 1234 code 99999'), 'uid # at 1234 code #');
  assert.equal(scrub('token abcdefghijABCDEFGHIJk short abcdefghijABCDEFGHIJ'), 'token # short abcdefghijABCDEFGHIJ');
  const a = cleanError('TypeError: x 123456', 'TypeError: x 123456\n    at f (https://g.app/a.js:1:23456)\n    at g');
  const b = cleanError('TypeError: x 777777', 'TypeError: x 777777\n    at f (https://g.app/a.js:1:99999)\n    at h');
  assert.equal(a.message, 'TypeError: x #');
  assert.equal(a.stack, 'at f (https://g.app/a.js:1:#)\nat g');
  assert.equal(a.hash, b.hash, '숫자만 다르고 첫 스택 줄 같음 = 같은 해시');
  assert.notEqual(a.hash, errorHash('TypeError: y', a.stack));
  const long = cleanError('e'.repeat(10) + ' ' + 'x '.repeat(400), 'y '.repeat(900));
  assert.deepEqual([long.message.length, long.stack.length], [300, 800]);
  assert.deepEqual([cleanError('', null).message, cleanError(undefined, undefined).stack], ['Error', null]);
});

test('take/done: 어제 먼저, ok면 어제·보낸 오류만 비움, 실패면 그대로, bestFloor 반영', () => {
  const { m, clock, store } = setup({ best: 7 });
  m.session();
  m.floorEnd(7, true);
  clock.t += DAY; // 다음 날
  m.session();
  for (let i = 0; i < 7; i++) m.error(`E${i}`, `at f${i}`);
  const p1 = m.take();
  assert.deepEqual([p1.metrics.day, p1.metrics.sessions, p1.metrics.clears, p1.metrics.errors.length], ['2026-12-03', 1, 1, 5]);
  p1.done({ ok: false, reached: false });
  const again = m.take();
  assert.equal(again.metrics.day, '2026-12-03', '네트워크 실패면 다시 어제');
  assert.equal(again.metrics.errors.length, 5, '실패하면 오류 표시도 풀린다');
  again.done({ ok: true, reached: true });
  const p2 = m.take();
  assert.deepEqual([p2.metrics.day, p2.metrics.sessions, p2.metrics.bestFloor, p2.metrics.errors.map((e) => e.message)], ['2026-12-04', 1, 7, ['E5', 'E6']]);
  p2.done({ ok: true, reached: true });
  const p3 = m.take();
  assert.deepEqual([p3.metrics.errors, p3.metrics.sessions], [[], 1], '오늘 묶음은 계속 보낸다(서버가 큰 값으로 덮음)');
  assert.equal(store.get(STORAGE_KEY).yesterday, null);
});

test('세션당 같은 오류 1번, 다시 만든 세션(새 실행)은 또 받음, 대기열 20개', () => {
  const { m, store } = setup();
  m.error('boom 12345', 'at a');
  m.error('boom 67890', 'at a');
  assert.equal(store.get(STORAGE_KEY).errors.length, 1);
  for (let i = 0; i < 30; i++) m.error(`e${i}`, '');
  assert.equal(store.get(STORAGE_KEY).errors.length, 20);
  const next = createMetrics();
  next.init({ now: () => T0, store: fakeStore({ ...store.get(STORAGE_KEY), errors: [] }) });
  next.error('boom 1', 'at a');
  assert.equal(next.peek().state.errors.length, 1);
});

test('보내면 안 되는 실행 = null(모으기는 함), forceNext 한 번만, 보낼 것 없으면 null', () => {
  const { m } = setup({ canSend: false });
  m.session();
  assert.equal(m.take(), null);
  assert.equal(m.peek().next.sessions, 1);
  m.forceNext();
  assert.equal(m.take().metrics.sessions, 1);
  assert.equal(m.take(), null);
  assert.equal(setup().m.take(), null, '세션·기록 없음');
});

test('playSec: 10초마다 저장, commit으로 남은 초, 튜토리얼 처음 한 번, ads, 저장값 이어 받기', () => {
  const { m, store } = setup();
  for (let i = 0; i < 9; i++) m.tick(1);
  assert.equal(store.get(STORAGE_KEY), undefined, '10초 전엔 저장 안 함');
  m.tick(1.5);
  assert.equal(store.get(STORAGE_KEY).today.playSec, 10);
  m.tick(2.7);
  m.commit();
  m.tutorial('skipped');
  m.tutorial('done');
  m.ad();
  const t = store.get(STORAGE_KEY).today;
  assert.deepEqual([t.playSec, t.tutorial, t.ads], [13, 'skipped', 1]); // 10.5 -> 10 저장, 0.5 + 2.7 -> 3
  const again = setup({ saved: store.get(STORAGE_KEY) });
  again.m.ad();
  assert.equal(again.store.get(STORAGE_KEY).today.ads, 2);
});

test('installErrorHandlers: error·unhandledrejection -> metrics.error', () => {
  const t = new EventTarget();
  const got = [];
  installErrorHandlers({ error: (msg, st) => got.push([msg, st]) }, t);
  const e = new Event('error');
  Object.assign(e, { message: 'bad', error: { stack: 'S' } });
  t.dispatchEvent(e);
  const r = new Event('unhandledrejection');
  r.reason = 'plain';
  t.dispatchEvent(r);
  assert.deepEqual(got, [['bad', 'S'], ['plain', undefined]]);
});

test('백그라운드 30초 이상이었을 때만 복귀 세션 +1', () => {
  const { m, clock } = setup();
  m.session();
  m.pause();
  clock.t += 29e3;
  m.resume(); // 광고·결제 창·탭 전환
  m.resume(); // pause 없이 온 resume
  assert.equal(m.peek().state.today.sessions, 1);
  m.pause();
  clock.t += 30e3;
  m.resume();
  assert.equal(m.peek().state.today.sessions, 2);
});

test('오류: 닿으면(ok:false여도) 비움, 네트워크 실패면 남김, 보내는 중인 오류는 동시 요청에 안 실음', () => {
  const { m } = setup();
  m.session();
  for (let i = 0; i < 7; i++) m.error(`E${i}`, '');
  const a = m.take();
  const b = m.take(); // 동시에 나가는 다른 요청
  assert.deepEqual([a.metrics.errors.length, b.metrics.errors.map((e) => e.message)], [5, ['E5', 'E6']]);
  a.done({ ok: false, reached: false }); // 네트워크 실패 - 표시만 풀림
  b.done({ ok: false, reached: true }); // conflict 등 - 서버에 닿음
  assert.deepEqual(m.peek().state.errors.map((e) => e.message), ['E0', 'E1', 'E2', 'E3', 'E4']);
  const c = m.take();
  assert.equal(c.metrics.errors.length, 5, '실패하면 다시 실린다');
  c.done({ ok: true, reached: true });
  assert.deepEqual(m.peek().state.errors, []);
});

test('층 결과: 이어하기 없는 패배만 1번(다시 하기·나가기), 이어하기 후 클리어는 clears만, 경쟁·연습 제외', () => {
  const got = [];
  const w = createFloorWatch((f, c) => got.push([f, c]));
  const bs = { status: 'active' };
  w.update(bs, 5);
  bs.status = 'failed';
  w.update(bs, 5);
  w.update(bs, 5); // 패배 화면에 머묾
  assert.deepEqual(got, []);
  bs.status = 'active'; // 광고 이어하기·부활
  w.update(bs, 5);
  bs.status = 'cleared';
  w.update(bs, 5);
  assert.deepEqual(got, [[5, true]]);
  const b2 = { status: 'failed' }; // 다음 층에서 패배
  w.update(b2, 6);
  const b3 = { status: 'active' }; // 다시 하기 = 새 전투
  w.update(b3, 6);
  assert.deepEqual(got, [[5, true], [6, false]]);
  b3.status = 'failed';
  w.update(b3, 6);
  w.update(b3, 6, { inGame: false }); // 메뉴로 나감
  w.update(b3, 6, { inGame: false });
  assert.deepEqual(got.at(-1), [6, false]);
  assert.equal(got.length, 3);
  const comp = { status: 'failed' };
  w.update(comp, 3, { normal: false });
  w.update({ status: 'active' }, 1, { normal: false });
  assert.equal(got.length, 3);
});

test('환생 이벤트: 오늘 묶음 rebirths로 실림(옛 저장 묶음에도), 하루 20개까지, 없으면 키 없음', () => {
  const old = { today: { day: '2026-12-03', sessions: 1, playSec: 0, clears: 0, fails: 0, ads: 0, bestFloor: 0, floors: {}, tutorial: null }, yesterday: null, errors: [] };
  const { m } = setup({ saved: old }); // rebirths 키가 없던 옛 묶음
  assert.equal('rebirths' in m.take().metrics, false);
  m.rebirth({ count: 1, runBest: 612, stones: 47, playMinutes: 590.7 });
  assert.deepEqual(m.take().metrics.rebirths, [{ count: 1, runBest: 612, stones: 47, playMinutes: 590 }]);
  for (let i = 2; i <= 25; i++) m.rebirth({ count: i, runBest: 600, stones: 1, playMinutes: 1 });
  assert.equal(m.take().metrics.rebirths.length, 20);
  const only = setup();
  only.m.rebirth({ count: 1, runBest: 500, stones: 10, playMinutes: 1 });
  assert.notEqual(only.m.take(), null, '환생만 있는 날도 보낸다');
});
