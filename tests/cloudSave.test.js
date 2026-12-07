// 클라우드 저장 L1(src/net/cloudSave.js, docs/auth.md §3-4) - 시작 판정·업로드 간격·랭킹 실어 보내기·충돌·서버 save 적용.
// 앞쪽은 가짜 call·storage·reload로 CloudSave만, 뒤쪽은 fetch를 가짜로 바꿔 실제 serverUi·api·랭킹 서비스로 호출 수를 센다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudSave, saveSummary, lostPurchases, UPLOAD_GAP_MS } from '../src/net/cloudSave.js';
import { storage } from '../src/platform/storage.js';

const SERVER_DATA = { saveVersion: 3, gold: 9, diamonds: 1240, floor: 37, bestFloor: 37, towerLevels: [30, 30, 30, 30, 22] };

function setup({ meta = null, on = true, enabled = true, put = null, get = null, loadFailed = false, appBuild = undefined, onNewerSave = null, keepalive = null } = {}) {
  const store = new Map();
  if (meta) store.set('cloudMeta', meta);
  const fakeStorage = {
    load: (k) => (store.has(k) ? structuredClone(store.get(k)) : null),
    save: (k, v) => store.set(k, structuredClone(v)),
    flushes: 0,
    async flush() {
      this.flushes++;
    },
  };
  const calls = [];
  const handlers = {
    'save-put': put ?? ((b) => ({ ok: true, rev: b.force ? 99 : b.baseRev + 1 })),
    'save-get': get ?? (() => ({ ok: true, save: { rev: 9, data: SERVER_DATA, summary: saveSummary(SERVER_DATA), updatedAt: 1, deviceId: 'other', platform: 'android' } })),
  };
  const call = async (name, body) => {
    calls.push({ name, body });
    return handlers[name]?.(body) ?? { ok: false, reason: 'offline' };
  };
  const player = {
    onSaved: null,
    saveBlocked: false,
    loadFailed,
    snapshot: () => ({ saveVersion: 3, bestFloor: 5, diamonds: 10, towerLevels: [1, 1, 1, 1, 1] }),
    save() {
      if (!this.saveBlocked) this.onSaved?.();
    },
  };
  const net = { enabled, on, features: { cloudSave: true }, playerId: 'me' };
  let t = 1_700_000_000_000;
  const reloads = [];
  const cs = createCloudSave();
  cs.init({ playerState: player, storage: fakeStorage, net, call, callKeepalive: keepalive, reload: () => reloads.push(1), deviceId: Promise.resolve('dev-1'), appVersion: '0.1.0', appBuild, onNewerSave, now: () => t });
  return { cs, calls, store, storage: fakeStorage, player, net, reloads, advance: (ms) => (t += ms), puts: () => calls.filter((c) => c.name === 'save-put') };
}

test('시작 판정: 서버에 save 없음 -> baseRev 0으로 올림, owner·rev 기록', async () => {
  const s = setup();
  assert.deepEqual(await s.cs.syncOnStart(null), { action: 'uploaded' });
  assert.equal(s.puts().length, 1);
  assert.equal(s.puts()[0].body.baseRev, 0);
  assert.equal(s.puts()[0].body.deviceId, 'dev-1');
  const { putId, ...data } = s.puts()[0].body.data;
  assert.ok(putId);
  assert.deepEqual(data, s.player.snapshot());
  const m = s.store.get('cloudMeta');
  assert.equal(m.owner, 'me');
  assert.equal(m.rev, 1);
  assert.equal(m.dirty, false);
});

test('시작 판정: owner 다름 + 서버 save 없음 -> baseRev 0으로 올리고 owner 갱신', async () => {
  const s = setup({ meta: { owner: 'old-id', rev: 3, dirty: false } });
  assert.equal((await s.cs.syncOnStart(null)).action, 'uploaded');
  assert.equal(s.puts()[0].body.baseRev, 0);
  assert.equal(s.store.get('cloudMeta').owner, 'me');
});

test('시작 판정: 새로 깐 기기(튜토리얼 전·1층, cloudMeta 없음) + 서버 save 있음 -> 묻지 않고 서버 save 적용(토스 재설치 복구)', async () => {
  const s = setup();
  s.player.snapshot = () => ({ saveVersion: 3, bestFloor: 1, tutorial: { done: false } });
  assert.equal((await s.cs.syncOnStart({ rev: 9, updatedAt: 1, deviceId: 'x' })).action, 'applied');
  assert.equal(s.puts().length, 0);
  assert.equal(s.reloads.length, 1);
  assert.deepEqual(s.store.get('gemGuardians.save.v2'), SERVER_DATA);
  assert.equal(s.store.get('cloudMeta').owner, 'me');
});

test('시작 판정: owner 다름 + 서버 save 있음 -> conflict(이 계정 / 이 기기), put 0번', async () => {
  const s = setup({ meta: { owner: 'old-id', rev: 3, dirty: false } });
  const r = await s.cs.syncOnStart({ rev: 7, updatedAt: 1, deviceId: 'x' });
  assert.equal(r.action, 'conflict');
  assert.equal(r.kind, 'owner');
  assert.equal(r.server.summary.bestFloor, 37);
  assert.equal(s.puts().length, 0);
  assert.equal(s.reloads.length, 0);
  s.player.save();
  assert.equal(await s.cs.flush('grant'), null);
  assert.equal(s.puts().length, 0);
  // 서버 쪽을 고르면 applyServer(owner = 지금 id)
  await s.cs.applyConflictServer();
  assert.equal(s.store.get('cloudMeta').owner, 'me');
  assert.equal(s.reloads.length, 1);
});

// 기기 세이브가 깨져 기본값으로 시작 - S == L + dirty라도 빈 진행을 그냥 올리면 서버 진행이 덮인다(감사 2번).
test('시작 판정: 기기 세이브 읽기 실패(loadFailed) -> S == L이어도 put 없이 conflict', async () => {
  const s = setup({ meta: { owner: 'me', rev: 7, dirty: true }, loadFailed: true });
  const r = await s.cs.syncOnStart({ rev: 7, updatedAt: 1, deviceId: 'x' });
  assert.equal(r.action, 'conflict');
  assert.equal(s.puts().length, 0);
});

for (const dirty of [false, true]) {
  test(`시작 판정: S < L, dirty ${dirty} -> force put(reason rewind, localRev), applyServer 안 부름`, async () => {
    const s = setup({ meta: { owner: 'me', rev: 12, dirty } });
    assert.equal((await s.cs.syncOnStart({ rev: 5 })).action, 'uploaded');
    assert.deepEqual(s.calls.map((c) => c.name), ['save-put']);
    const b = s.puts()[0].body;
    assert.equal(b.force, true);
    assert.equal(b.reason, 'rewind');
    assert.equal(b.localRev, 12);
    assert.equal(b.baseRev, 5);
    assert.equal(s.reloads.length, 0);
    assert.equal(s.store.has('gemGuardians.save.v2'), false);
    // 그 뒤 일반 업로드는 force 없이
    s.player.save();
    await s.cs.flush('grant');
    assert.equal(s.puts()[1].body.force, undefined);
  });
}

test('시작 판정: S == L - dirty면 올림, 아니면 아무 호출 없음', async () => {
  const dirty = setup({ meta: { owner: 'me', rev: 4, dirty: true } });
  assert.equal((await dirty.cs.syncOnStart({ rev: 4 })).action, 'uploaded');
  assert.equal(dirty.puts()[0].body.baseRev, 4);
  const clean = setup({ meta: { owner: 'me', rev: 4, dirty: false } });
  assert.equal((await clean.cs.syncOnStart({ rev: 4 })).action, 'none');
  assert.equal(clean.calls.length, 0);
});

test('시작 판정: S > L, 기기 dirty 아님 -> save-get 후 applied(save.v2·cloudMeta 쓰고 flush 뒤 reload)', async () => {
  const s = setup({ meta: { owner: 'me', rev: 4, dirty: false } });
  assert.equal((await s.cs.syncOnStart({ rev: 9 })).action, 'applied');
  assert.deepEqual(s.calls.map((c) => c.name), ['save-get']);
  assert.deepEqual(s.store.get('gemGuardians.save.v2'), SERVER_DATA);
  const m = s.store.get('cloudMeta');
  assert.equal(m.rev, 9);
  assert.equal(m.dirty, false);
  assert.equal(m.owner, 'me');
  assert.equal(s.storage.flushes, 1);
  assert.equal(s.reloads.length, 1);
  assert.equal(s.player.saveBlocked, true, 'reload 전 저장이 받은 save를 덮지 않음');
  // 다시 뜬 첫 화면 토스트는 한 번만.
  const after = setup({ meta: m });
  assert.equal(after.cs.takeLoadedNotice(), true);
  assert.equal(after.cs.takeLoadedNotice(), false);
});

test('시작 판정: S > L, 기기 dirty -> conflict(서버 쪽 요약 포함), 이번 세션엔 put 없음', async () => {
  const s = setup({ meta: { owner: 'me', rev: 4, dirty: true } });
  const r = await s.cs.syncOnStart({ rev: 9 });
  assert.equal(r.action, 'conflict');
  assert.equal(r.server.summary.bestFloor, 37);
  assert.equal(s.reloads.length, 0);
  s.player.save();
  assert.equal(await s.cs.flush('grant'), null);
  assert.equal(s.puts().length, 0);
  assert.equal(s.cs.noteRank(40, 1), false, '충돌 중이면 랭킹은 예전처럼 따로');
  // '이 기기'를 고르면 force put -> 다시 올릴 수 있음
  assert.equal((await s.cs.forceUpload()).ok, true);
  assert.equal(s.puts()[0].body.force, true);
  s.player.save();
  assert.equal((await s.cs.flush('grant')).ok, true);
  assert.equal(s.puts()[1].body.baseRev, 99);
});

test('간격: 5분 안에 floor·menu 10번 -> put 1번, grant·pause는 바로', async () => {
  const s = setup({ meta: { owner: 'me', rev: 4, dirty: false } });
  await s.cs.syncOnStart({ rev: 4 });
  for (let i = 0; i < 10; i++) {
    s.player.save();
    await s.cs.flush(i % 2 ? 'menu' : 'floor');
    s.advance(20e3); // 10번 = 200초 < 5분
  }
  assert.equal(s.puts().length, 1);
  s.player.save();
  await s.cs.flush('grant');
  s.player.save();
  await s.cs.flush('pause');
  assert.equal(s.puts().length, 3);
  // 5분이 지나면 floor도 다시
  s.player.save();
  s.advance(UPLOAD_GAP_MS);
  await s.cs.flush('floor');
  assert.equal(s.puts().length, 4);
  // dirty 아니면 안 올림
  await s.cs.flush('grant');
  assert.equal(s.puts().length, 4);
});

test('업로드 중에 또 저장되면 dirty가 남고, 바로 올릴 것은 끝난 뒤 한 번 더', async () => {
  let release;
  const s = setup({
    meta: { owner: 'me', rev: 1, dirty: false },
    put: (b) => new Promise((r) => (release = () => r({ ok: true, rev: b.baseRev + 1 }))),
  });
  await s.cs.syncOnStart({ rev: 1 });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  s.player.save();
  const first = s.cs.flush('grant');
  await tick(); // put이 deviceId를 기다린 뒤 call까지
  s.player.save(); // 업로드 중 저장
  s.cs.flush('grant'); // 진행 중 -> 끝나고 한 번 더
  release();
  await tick();
  assert.equal(s.store.get('cloudMeta').dirty, true, '중간 저장분은 남음');
  release(); // 끝난 뒤 한 번 더 올린 것
  await first;
  assert.equal(s.puts().length, 2);
  assert.equal(s.store.get('cloudMeta').dirty, false);
});

test('noteRank 후 put body에 rank, 성공하면 다음 put엔 없음', async () => {
  const s = setup({ meta: { owner: 'me', rev: 1, dirty: false } });
  await s.cs.syncOnStart({ rev: 1 });
  assert.equal(s.cs.noteRank(12, 555), true);
  await s.cs.flush('floor'); // dirty 아니어도 실을 랭킹이 있으면 올림
  assert.deepEqual(s.puts()[0].body.rank, { bestFloor: 12, reachedAt: 555 });
  s.player.save();
  await s.cs.flush('pause');
  assert.equal(s.puts()[1].body.rank, undefined);
});

test('업로드 중 conflict -> 그 세션에선 더 put 안 함, offline·rateLimited는 dirty 유지', async () => {
  let reason = 'offline';
  const s = setup({ meta: { owner: 'me', rev: 1, dirty: false }, put: () => ({ ok: false, reason }) });
  await s.cs.syncOnStart({ rev: 1 });
  s.player.save();
  await s.cs.flush('grant');
  assert.equal(s.store.get('cloudMeta').dirty, true);
  reason = 'rateLimited';
  await s.cs.flush('pause');
  assert.equal(s.store.get('cloudMeta').dirty, true);
  reason = 'conflict';
  await s.cs.flush('pause');
  assert.equal(s.puts().length, 3);
  s.player.save();
  await s.cs.flush('grant');
  await s.cs.flush('pause');
  assert.equal(s.puts().length, 3, '충돌 뒤엔 안 올림');
});

// ---- 응답을 못 받은 내 업로드(putId) ----
const serverSave = (rev, putId) => ({ ok: true, save: { rev, data: { ...SERVER_DATA, putId }, summary: saveSummary(SERVER_DATA), updatedAt: 1, deviceId: 'dev-1', platform: 'android' } });

test('putId: 업로드는 됐는데 응답을 못 받고 꺼짐 -> 다음 시작은 묻지 않고 이어서 올림', async () => {
  const a = setup({ meta: { owner: 'me', rev: 4, dirty: true }, put: () => ({ ok: false, reason: 'offline' }) });
  await a.cs.syncOnStart({ rev: 4 });
  const sentId = a.puts()[0].body.data.putId;
  assert.deepEqual(a.store.get('cloudMeta').sent, [sentId]);
  const b = setup({ meta: a.store.get('cloudMeta'), get: () => serverSave(5, sentId) });
  assert.deepEqual(await b.cs.syncOnStart({ rev: 5 }), { action: 'uploaded' });
  assert.equal(b.puts()[0].body.baseRev, 5);
  assert.deepEqual(b.store.get('cloudMeta').sent, [], '응답을 받으면 비움');
  assert.equal(b.cs.status().blocked, false);
});

test('putId: 첫 업로드 응답 유실(owner 기록 전)도 내 것이면 묻지 않음', async () => {
  const s = setup({ meta: { sent: ['p1'] }, get: () => serverSave(1, 'p1') });
  assert.equal((await s.cs.syncOnStart({ rev: 1 })).action, 'uploaded');
  assert.equal(s.store.get('cloudMeta').owner, 'me');
});

test('putId: OS 백업으로 되살아난 옛 저장(같은 deviceId, 서버는 그 뒤 업로드) -> 덮지 않고 conflict', async () => {
  const s = setup({ meta: { owner: 'me', rev: 4, dirty: true, sent: ['old'] }, get: () => serverSave(9, 'newer') });
  assert.equal((await s.cs.syncOnStart({ rev: 9 })).action, 'conflict');
  assert.equal(s.puts().length, 0);
  assert.equal(s.cs.status().blocked, true);
});

test('putId: 세이브를 못 읽은 기기(loadFailed)는 내 업로드라도 덮지 않고 conflict', async () => {
  const s = setup({ loadFailed: true, meta: { owner: 'me', rev: 4, sent: ['p1'] }, get: () => serverSave(5, 'p1') });
  assert.equal((await s.cs.syncOnStart({ rev: 5 })).action, 'conflict');
  assert.equal(s.puts().length, 0);
});

test('putId: 올리다 충돌 - 내 것이면 이어서 올리고 안 막힘, 다른 기기 것이면 막힘', async () => {
  const put = (b) => (b.baseRev === 5 ? { ok: true, rev: 6 } : { ok: false, reason: 'conflict', server: { rev: 5 } });
  const mine = setup({ meta: { owner: 'me', rev: 4, dirty: true, sent: ['p1'] }, put, get: () => serverSave(5, 'p1') });
  assert.deepEqual(await mine.cs.syncOnStart({ rev: 4 }), { action: 'uploaded' });
  assert.equal(mine.puts().length, 2);
  assert.equal(mine.cs.status().blocked, false);
  const other = setup({ meta: { owner: 'me', rev: 4, dirty: true, sent: ['p1'] }, put, get: () => serverSave(5, 'theirs') });
  const r = await other.cs.syncOnStart({ rev: 4 });
  assert.equal(r.action, 'conflict');
  assert.equal(r.server.data.putId, 'theirs', '결제 비교용 data까지');
  assert.equal(other.puts().length, 1);
  assert.equal(other.cs.status().blocked, true);
});

test('충돌인데 서버 save를 못 받으면 이번 세션은 막힘(현금 구매 포함)', async () => {
  const s = setup({ meta: { owner: 'me', rev: 4, dirty: true }, get: () => ({ ok: false, reason: 'offline' }) });
  assert.equal((await s.cs.syncOnStart({ rev: 9 })).action, 'none');
  assert.equal(s.cs.status().blocked, true);
});

test('lostPurchases: from에만 있는 소모성 결제만 셈(비소모성·회수한 환불·같이 있는 것 제외), data 없으면 0', () => {
  const products = { 'dia.0': { type: 'consumable' }, 'pack.adfree': { type: 'nonConsumable' } };
  const save = (...grantedTx) => ({ inv: { grantedTx } });
  const from = save('iap:dia.0:A', 'iap:dia.0:B', 'iap:dia.0:C', 'reclaim:iap:dia.0:C', 'iap:pack.adfree:D', 'att:2026-12-01');
  assert.equal(lostPurchases(from, save('iap:dia.0:A'), products), 1);
  assert.equal(lostPurchases(save('iap:dia.0:A'), from, products), 0);
  assert.equal(lostPurchases(from, undefined, products), 0);
  assert.equal(lostPurchases({}, {}, products), 0);
});

test('저장 충돌 팝업: 시작 판정은 X·뒤로가기로 못 닫고, 두 쪽 다 확인을 거치고, 실패 뒤에만 [나중에]', async () => {
  globalThis.Image ??= class {};
  const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');
  const m = new MainMenuScreen();
  m._transform = { offsetX: 0, offsetY: 0, k: 1 };
  let retried = 0;
  const sum = { bestFloor: 1 };
  const open = (more) => m.openSaveConflict({ bodyKey: 'menu.saveConflict.bodyDevice', titles: ['a', 'b'], server: sum, device: sum, lost: (k) => (k === 'server' ? 2 : 0), retry: () => retried++, ...more });
  const X = [480, 275];
  const SERVER = [159, 619];
  const DEVICE = [381, 619];
  const OK = [375, 538];
  const LATER = [270, 704];
  open();
  m.handlePointerDown(...X);
  assert.equal(m.popup, 'saveConflict');
  assert.equal(m.closePopup(), false, '뒤로가기는 종료 확인으로 넘김');
  m.popup = 'exit';
  assert.equal(m.closePopup(), true);
  assert.equal(m.popup, 'saveConflict', '종료 확인을 닫으면 다시 고르기');
  m.handlePointerDown(...SERVER);
  assert.equal(m.conflict.confirm, 'server');
  assert.equal(m.conflict.lostN, 2);
  assert.equal(m.closePopup(), true);
  assert.equal(m.conflict.confirm, null, '확인에서 뒤로 = 고르기로');
  m.handlePointerDown(...SERVER);
  assert.equal(m.handlePointerDown(...OK), 'cloudUseServer');
  m.conflictRetry();
  assert.equal(retried, 1);
  open();
  m.handlePointerDown(...DEVICE);
  assert.equal(m.conflict.lostN, 0);
  assert.equal(m.handlePointerDown(...OK), 'cloudUseDevice');
  open();
  m.handlePointerDown(...LATER);
  assert.equal(m.popup, 'saveConflict', '[나중에] 없음');
  open({ later: true });
  m.handlePointerDown(...LATER);
  assert.equal(m.popup, null);
  // L2(onPick)는 예전처럼 X = 취소
  const picks = [];
  open({ cancel: true, onPick: (k) => picks.push(k) });
  m.handlePointerDown(480, 245);
  assert.deepEqual(picks, ['cancel']);
});

test('상점: 저장 충돌 중이면 현금 구매만 막음(결제 창 단계 포함)', async () => {
  globalThis.Image ??= class {};
  const { ShopScreen } = await import('../src/render/shopScreen.js');
  const s = Object.create(ShopScreen.prototype);
  const toasts = [];
  let blocked = true;
  Object.assign(s, { env: { saveBlocked: () => blocked, player: { gold: 10, diamonds: 10 } }, popup: null, _showToast: (x) => toasts.push(x), _storeGate: () => false });
  const krw = { id: 'dia.0', cur: 'krw', price: 1200, state: '' };
  s._tapCard({ e: krw, tx: {} });
  assert.equal(s.popup, null);
  assert.equal(toasts.length, 1);
  s.popup = { p: krw, tx: {}, qty: 1, step: 'confirm' };
  s._confirmBuy();
  assert.equal(s.popup, null, '확인 창을 연 뒤 충돌해도 결제 창을 안 연다');
  s._tapCard({ e: { id: 'x', cur: 'gold', price: 1, state: '' }, tx: {} });
  assert.equal(s.popup.step, 'confirm', '골드 구매는 그대로');
  blocked = false;
  s._tapCard({ e: krw, tx: {} });
  assert.equal(s.popup.p, krw);
});

test('서버 꺼짐(net.enabled false)이면 call 0번, cloudMeta도 안 씀', async () => {
  const s = setup({ enabled: false, on: false });
  s.player.save();
  assert.deepEqual(await s.cs.syncOnStart(null), { action: 'none' });
  assert.equal(await s.cs.flush('grant'), null);
  assert.equal(s.cs.noteRank(5, 1), false);
  assert.equal(s.calls.length, 0);
  assert.equal(s.store.has('cloudMeta'), false);
  assert.equal(s.player.onSaved, null);
});

test('오프라인 시작(net.on false): 호출 없이 dirty만 남김 - 다음 시작 때 서버 save가 이 진행을 덮지 않게', async () => {
  const s = setup({ on: false, meta: { owner: 'me', rev: 2, dirty: false } });
  assert.equal((await s.cs.syncOnStart({ rev: 2 })).action, 'none');
  s.player.save();
  assert.equal(await s.cs.flush('pause'), null);
  assert.equal(s.calls.length, 0);
  assert.equal(s.store.get('cloudMeta').dirty, true);
  assert.deepEqual(s.cs.status(), { on: false, offline: true, lastSyncAt: 0, dirty: true, blocked: false });
});

test('adContinue 옛 키 -> save 안(playerState.adContinue)으로 옮겨지고 옛 키 삭제', async () => {
  storage.save('adContinue', { day: 20405, count: 3 });
  const { playerState } = await import('../src/game/playerState.js?adContinue');
  assert.deepEqual(playerState.adContinue, { day: 20405, count: 3 });
  assert.equal(storage.load('adContinue'), null);
  assert.deepEqual(storage.load('gemGuardians.save.v2').adContinue, { day: 20405, count: 3 });
  assert.deepEqual(playerState.snapshot().adContinue, { day: 20405, count: 3 });
});

// ---- 실제 serverUi·api·랭킹 서비스(fetch만 가짜) ----

test('시작: hello 한 번으로 출석·우편·claims가 채워지고 att-status·mail-list·claims-pending은 안 부름, 새 최고 층은 save-put에', async () => {
  const mem = new Map();
  const { platform } = await import('../src/platform/index.js');
  platform.storage = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => void mem.set(k, v), remove: async (k) => void mem.delete(k) };
  const fns = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const res = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.includes('/auth/v1/')) {
      return res({ access_token: 'tok', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { id: 'uid-1', aud: 'authenticated', role: 'authenticated', is_anonymous: true } });
    }
    const name = u.split('/functions/v1/')[1];
    fns.push({ name, body: init?.body ? JSON.parse(init.body) : null });
    if (name === 'hello') {
      return res({
        ok: true, features: { cloudSave: true }, pending: 1,
        att: { ok: true, today: '2026-11-13', days: 2, claimedToday: false, rewards: [] },
        mail: { ok: true, mail: [{ id: 7, title: { ko: '선물', en: 'Gift' }, bundle: { diamonds: 5 }, expiresAt: null, claimed: false }] },
        claims: { ok: true, claims: [{ txId: 'coupon:WELCOME', kind: 'coupon', bundle: { diamonds: 5 } }] },
        save: null,
      });
    }
    if (name === 'save-put') return res({ ok: true, rev: 1 });
    return res({ ok: true });
  };
  try {
    const { setupServer } = await import('../src/game/serverUi.js');
    const { playerState } = await import('../src/game/playerState.js?hello');
    const { net, call } = await import('../src/net/api.js');
    const { CloudSave } = await import('../src/net/cloudSave.js');
    const { ServerRankingService } = await import('../src/ranking/serverRankingService.js');
    const before = playerState.diamonds;
    const menu = { showToast() {} };
    const ui = setupServer({ enabled: true, url: 'http://sb', anonKey: 'k', features: { attendance: true, mail: true } }, { menu, rewardPopup: {}, player: playerState });
    CloudSave.init({ playerState, storage, net, call, reload: () => {}, deviceId: 'dev-1', appVersion: 't' });
    await ui.started;
    assert.deepEqual((await CloudSave.syncOnStart(net.hello.save)).action, 'uploaded');

    const names = fns.map((f) => f.name);
    assert.equal(names.filter((n) => n === 'hello').length, 1);
    for (const n of ['att-status', 'mail-list', 'claims-pending', 'save-get']) assert.ok(!names.includes(n), `${n} 안 부름`);
    assert.equal(ui.att.status.days, 2);
    assert.equal(ui.mail.list[0].id, 7);
    assert.equal(ui.mail.unread(), 1);
    assert.equal(playerState.diamonds, before + 5, 'hello의 claims로 지급');
    assert.equal(menu.server.cloud().on, true);

    const ranking = new ServerRankingService({ player: playerState, config: JSON.parse(readFileSync(new URL('../config/ranking.json', import.meta.url), 'utf8')) });
    await ranking.submit('normal', { floor: 30, at: 1234 });
    await CloudSave.flush('pause');
    assert.ok(!fns.some((f) => f.name === 'rank-normal'), 'rank-normal 호출 0');
    const lastPut = fns.filter((f) => f.name === 'save-put').at(-1);
    assert.equal(lastPut.body.rank.bestFloor, 30);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('새 빌드가 올린 세이브(§5-4): 내 빌드보다 높으면 안 불러오고 업로드 멈춤 + 알림, 같거나 낮으면 불러옴, put에 appBuild', async () => {
  const seen = [];
  const newer = () => ({ ok: true, save: { rev: 9, data: SERVER_DATA, summary: saveSummary(SERVER_DATA), updatedAt: 1, deviceId: 'other', platform: 'android', appBuild: 18 } });
  const s = setup({ meta: { owner: 'me', rev: 3, dirty: false }, get: newer, appBuild: 17, onNewerSave: (b) => seen.push(b) });
  assert.deepEqual(await s.cs.syncOnStart({ rev: 9, updatedAt: 1, deviceId: 'other' }), { action: 'newer' });
  assert.deepEqual([s.reloads.length, seen, s.store.has('gemGuardians.save.v2')], [0, [18], false]);
  s.player.save();
  assert.equal(await s.cs.flush('grant'), null, '업로드 멈춤');
  assert.equal(await s.cs.applyConflictServer(), true, '충돌에서 서버 쪽을 골라도 같은 처리(실패 토스트 없음)');
  assert.equal(s.reloads.length, 0);

  const same = setup({ meta: { owner: 'me', rev: 3, dirty: false }, appBuild: 18, get: newer });
  assert.deepEqual(await same.cs.syncOnStart({ rev: 9, updatedAt: 1, deviceId: 'other' }), { action: 'applied' });
  const old = setup({ appBuild: 17 }); // 서버 save에 appBuild 없음(옛 서버·옛 앱) = 0
  assert.equal((await old.cs.syncOnStart(null)).action, 'uploaded');
  assert.equal(old.puts()[0].body.appBuild, 17);
});

// 원스토어 웹 exit(src/platform/onestore-web): 응답을 못 기다리는 keepalive 업로드.
test('flushKeepalive: put과 같은 본문을 동기로 보내고 putId를 sent에 남김, dirty 유지, 그 뒤 flush는 안 올림', async () => {
  const sent = [];
  const s = setup({ keepalive: (name, body) => (sent.push({ name, body }), true) });
  await s.cs.syncOnStart(null);
  await Promise.resolve();
  s.player.save();
  assert.equal(s.cs.flushKeepalive(), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].name, 'save-put');
  assert.equal(sent[0].body.baseRev, 1);
  assert.equal(sent[0].body.deviceId, 'dev-1');
  const m = s.store.get('cloudMeta');
  assert.deepEqual(m.sent, [sent[0].body.data.putId]);
  assert.equal(m.dirty, true); // 결과를 모름 - 다음 시작 때 isMine으로 이어 감
  assert.equal(await s.cs.flush('pause'), null);
  assert.equal(s.puts().length, 1); // 시작 때 1번뿐
  assert.equal(s.cs.flushKeepalive(), false); // 한 번만
});

test('flushKeepalive: 못 보내면(64KB 초과·토큰 없음) false, 평소 flush는 그대로', async () => {
  const s = setup({ keepalive: () => false });
  await s.cs.syncOnStart(null);
  s.player.save();
  assert.equal(s.cs.flushKeepalive(), false);
  assert.deepEqual(s.store.get('cloudMeta').sent, []);
  assert.equal((await s.cs.flush('pause')).ok, true);
});

test('flushKeepalive: 바뀐 것 없음·callKeepalive 없음 = 안 보냄', async () => {
  const sent = [];
  const s = setup({ keepalive: () => (sent.push(1), true) });
  await s.cs.syncOnStart(null);
  assert.equal(s.cs.flushKeepalive(), false);
  assert.equal(sent.length, 0);
  const t = setup();
  await t.cs.syncOnStart(null);
  t.player.save();
  assert.equal(t.cs.flushKeepalive(), false);
});

// 서버를 흉내: keepalive put이 실제로 닿았다고 보고 rev를 올린다 -> 다시 켠 뒤 put은 conflict -> isMine -> 새 rev로 재시도.
function landedServer() {
  const srv = { rev: 0, data: null };
  const apply = (b) => {
    if (b.baseRev !== srv.rev) return { ok: false, reason: 'conflict' };
    srv.rev++;
    srv.data = b.data;
    return { ok: true, rev: srv.rev };
  };
  return { srv, apply, get: () => ({ ok: true, save: { rev: srv.rev, data: srv.data } }) };
}

test('exit 뒤 resume(reopen) -> 일반 업로드 다시, 닿은 keepalive는 isMine으로 이어서 충돌 없음', async () => {
  const L = landedServer();
  const s = setup({ put: L.apply, get: L.get, keepalive: (_n, b) => (L.apply(b), true) });
  await s.cs.syncOnStart(null);
  s.player.save();
  assert.equal(s.cs.flushKeepalive(), true);
  assert.equal(L.srv.rev, 2);
  s.cs.reopen();
  s.player.save();
  const r = await s.cs.flush('pause');
  assert.equal(r.ok, true);
  assert.equal(L.srv.rev, 3);
  assert.equal(s.cs.status().blocked, false);
  assert.equal(s.store.get('cloudMeta').dirty, false);
});

test('exit 뒤 같은 태스크의 저장은 무시, 그 뒤 저장(게임 계속 진행)이면 일반 업로드 다시', async () => {
  const s = setup({ keepalive: () => true });
  await s.cs.syncOnStart(null);
  s.player.save();
  s.cs.flushKeepalive();
  s.player.save(); // exit 처리 중(pause 콜백 등)
  assert.equal(await s.cs.flush('pause'), null);
  await new Promise((r) => setTimeout(r, 0));
  s.player.save(); // 닫히지 않고 계속 진행
  assert.equal((await s.cs.flush('pause')).ok, true);
});
