// 유료·무료 다이아(무료 먼저)와 환불 회수(docs/server.md §7-1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buyProduct, grantPaidProduct, normalizeShopSave, defaultShopSave, reclaimPaidProduct } from '../src/core/shop/shop.js';
import { Inventory } from '../src/game/inventory.js';
import { playerState } from '../src/game/playerState.js';
import { net } from '../src/net/api.js';
import { IapService } from '../src/net/services.js';
import { syncServerIap } from '../src/shop/iap.js';
import { storage } from '../src/platform/storage.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../config/${name}`, import.meta.url), 'utf8'));
const ITEMS = load('items.json');
const SHOP = { ...load('shop.json'), products: load('products.json') };
const DATA = { balance: load('balance.json'), enemies: load('enemies.json'), obstacles: load('obstacles.json'), floorsData: load('floors.json') };
const SLOT_BOSS = `boss:${ITEMS.slots.unlock4BossFirstClear}`;

function setup(over = {}) {
  const player = { gold: 0, diamonds: 0, bestFloor: 12, shop: defaultShopSave(SHOP), ...over };
  const inv = (player.inventory = new Inventory(null, { wallet: player, config: ITEMS }));
  const ctx = { cfg: SHOP, itemsConfig: ITEMS, data: DATA, player, now: 1_700_000_000_000, today: '2026-12-01' };
  const pay = (key, order) => grantPaidProduct(ctx, key, `iap:${key}:${order}`);
  const refund = (productKey, orderId, more = {}) => reclaimPaidProduct(ctx, { productKey, orderId, ...more });
  return { player, inv, ctx, pay, refund };
}
const wallet = (p) => [p.diamonds, p.paidDiamonds ?? 0];

test('유료는 결제만, 쓸 때는 무료 먼저', () => {
  const { player, inv, pay } = setup();
  inv.grant({ diamonds: 300 }, { src: 'mail', txId: 'mail:1' });
  assert.deepEqual(wallet(player), [300, 0]);
  const got = pay('dia.1', 'a').delta.diamonds; // 첫 구매 2배까지 유료
  assert.deepEqual(wallet(player), [300 + got, got]);
  inv.buy({ cost: { diamonds: 200 }, bundle: {}, src: 'x' });
  assert.deepEqual(wallet(player), [100 + got, got], '무료 300에서 나감');
  inv.buy({ cost: { diamonds: 150 }, bundle: {}, src: 'x' });
  assert.deepEqual(wallet(player), [got - 50, got - 50], '무료 100 다 쓰고 유료 50');
  inv.grant({ diamonds: 10 }, { src: 'mail', txId: 'mail:2' });
  assert.deepEqual(wallet(player), [got - 40, got - 50], '새로 받은 무료는 유료가 아님');
});

test('회수: 남은 유료만 0까지, 무료는 그대로, 같은 주문은 한 번만', () => {
  const { player, inv, pay, refund } = setup();
  const got = pay('dia.0', 'a').delta;
  inv.buy({ cost: { diamonds: got.diamonds - 20 }, bundle: {}, src: 'x' });
  inv.grant({ diamonds: 500 }, { src: 'mail', txId: 'mail:1' });
  const r = refund('dia.0', 'a', { granted: got });
  assert.deepEqual([r.delta.diamonds, r.delta.short], [-20, { diamonds: got.diamonds - 20 }]);
  assert.deepEqual(wallet(player), [500, 0]);
  assert.equal(refund('dia.0', 'a', { granted: got }).reason, 'duplicate');
  assert.equal(refund('dia.0', 'other').reason, 'notGranted', '이 저장이 안 받은 주문');
  assert.deepEqual(wallet(player), [500, 0]);
});

test('회수: 구매 -> 환불 요청 -> 모두 사용이면 0개 회수 + 못 뺀 양 기록(마이너스 없음)', () => {
  const { player, inv, pay, refund } = setup();
  const got = pay('dia.0', 'a').delta;
  inv.buy({ cost: { diamonds: got.diamonds }, bundle: {}, src: 'x' });
  assert.deepEqual(refund('dia.0', 'a', { granted: got }).delta, { short: { diamonds: got.diamonds } });
  assert.deepEqual(wallet(player), [0, 0]);
});

test('회수: 팩 아이템은 남은 만큼, 관리자 복구 번들 모양({items})과 지급 기록 없음(null)도', () => {
  for (const granted of [undefined, null, { diamonds: 800, items: SHOP.products['pack.boss'].grant.items }]) {
    const { player, inv, pay, refund } = setup();
    const d = pay('pack.boss', 'a').delta;
    inv.spend('revive', 1);
    const r = refund('pack.boss', 'a', { granted: granted === undefined ? d : granted });
    assert.deepEqual([r.delta.diamonds, r.delta.revive, r.delta.short], [-800, -1, { revive: 1 }]);
    assert.deepEqual([inv.count('revive'), inv.count('drum'), player.diamonds], [0, 0, 0]);
  }
});

test('회수: 4번째 슬롯은 이 주문으로만 열렸을 때 닫는다', () => {
  const closed = (prep = () => {}, more = {}) => {
    const { inv, pay, refund } = setup();
    const granted = pay('pack.slot4', 'a').delta;
    prep(inv);
    refund('pack.slot4', 'a', { granted, ...more });
    assert.equal(inv.count('rainbow'), 0);
    return !inv.isUnlocked('slot4');
  };
  assert.equal(closed(), true);
  assert.equal(closed((inv) => inv.grant({ flags: ['slot4'] }, { src: 'bossReward', txId: SLOT_BOSS })), false, '보스로도 얻음');
  assert.equal(closed(undefined, { live: true }), false, '살아 있는 다른 주문');
  const { inv, pay, refund } = setup();
  inv.grant({ flags: ['slot4'] }, { src: 'shopDia' }); // 다이아로 이미 열림
  refund('pack.slot4', 'a', { granted: pay('pack.slot4', 'a').delta });
  assert.ok(inv.isUnlocked('slot4'), '이미 열려 있었음');
});

test('회수: 환불된 그 패스만 끝나고 받은 매일 보상은 남는다', () => {
  const { player, ctx, pay, refund } = setup();
  const granted = pay('pack.weekly', 'a').delta;
  ctx.today = '2026-12-03';
  assert.ok(buyProduct(ctx, 'pass.weekly').ok); // 2일치 = 무료
  assert.deepEqual(wallet(player), [340, 100]);
  player.shop = normalizeShopSave(player.shop, SHOP);
  assert.equal(player.shop.passes.weekly.tx, 'iap:pack.weekly:a', '저장을 다시 읽어도 주문이 남는다');
  assert.equal(refund('pack.weekly', 'a', { granted }).delta.passEnded, 'weekly');
  assert.deepEqual(wallet(player), [240, 0]);
  assert.equal(player.shop.passes.weekly.endDay, null);
  assert.equal(player.shop.passHistory.length, 1);

  const b = setup();
  const first = b.pay('pack.weekly', 'a').delta;
  b.ctx.today = '2026-12-20';
  b.pay('pack.weekly', 'b');
  b.refund('pack.weekly', 'a', { granted: first });
  assert.ok(b.player.shop.passes.weekly.endDay, '옛 주문 환불은 지금 패스를 안 끝낸다');
});

test('패스만 종료(해지): 패스만 끝나고 다이아는 그대로, 다시 와도 그대로, 다음 전액 환불 회수는 따로', () => {
  const { player, ctx, pay, refund } = setup();
  const granted = pay('pack.weekly', 'a').delta;
  ctx.today = '2026-12-03';
  assert.deepEqual(refund('pack.weekly', 'a', { passOnly: true }), { ok: true, delta: { passEnded: 'weekly' } });
  assert.deepEqual(wallet(player), [100, 100]);
  assert.equal(player.shop.passes.weekly.endDay, null);
  assert.equal(buyProduct(ctx, 'pass.weekly').ok, false, '남은 일일 보상 없음');
  assert.equal(refund('pack.weekly', 'a', { passOnly: true }).reason, 'notActive');
  pay('pack.weekly', 'b');
  assert.equal(refund('pack.weekly', 'a', { passOnly: true }).ok, false, '새로 산 패스는 안 끝낸다');
  assert.ok(player.shop.passes.weekly.endDay);
  assert.equal(refund('dia.0', 'a', { passOnly: true }).reason, 'notGranted');
  const r = refund('pack.weekly', 'a', { granted });
  assert.deepEqual(r.delta, { diamonds: -100 });
});

test('1.0.3 이하에서 산 패스(주문 기록 없음): 마지막 주문의 환불만 끝낸다', () => {
  const { player, ctx, pay, refund } = setup();
  pay('pack.weekly', 'a');
  ctx.today = '2026-12-20';
  pay('pack.weekly', 'b');
  delete player.shop.passes.weekly.tx;
  assert.equal(refund('pack.weekly', 'a').delta.passEnded, undefined);
  assert.ok(player.shop.passes.weekly.endDay);
  assert.equal(refund('pack.weekly', 'b').delta.passEnded, 'weekly');
  assert.equal(player.shop.passes.weekly.endDay, null);
});

test('옛 저장: 결제가 없으면 전부 무료, 있으면 기본 다이아까지만 유료(보유량 한도)', () => {
  const init = (diamonds, tx, paid) => {
    Object.assign(playerState, { diamonds, paidDiamonds: paid });
    playerState.inventory.data.grantedTx = tx;
    playerState.initShop(SHOP);
    return playerState.paidDiamonds;
  };
  assert.equal(init(500, ['mail:1']), 0);
  assert.equal(init(500, ['iap:dia.1:x', 'iap:pack.slot4:y', 'iap:nope:z']), 330);
  assert.equal(init(100, ['iap:dia.1:x']), 100);
  assert.equal(init(50, [], 80), 50, '합계를 넘지 않는다');
  assert.equal(playerState.snapshot().paidDiamonds, 50);
});

test('hello refunds: 회수한 것만 서버에 결과를 알린다', async () => {
  Object.assign(net, { enabled: true, on: true, playerId: null });
  storage.save('pendingVerify', []);
  net.hello = { refunds: [{ productKey: 'dia.0', orderId: 'a' }, { productKey: 'dia.0', orderId: 'b' }] };
  const sent = [];
  const orig = IapService.reclaimed;
  IapService.reclaimed = (...a) => sent.push(a);
  await syncServerIap({ onReclaim: (r) => (r.orderId === 'a' ? { diamonds: -60 } : null), grantedTx: () => [] });
  IapService.reclaimed = orig;
  assert.deepEqual(sent, [['iap:dia.0:a', { diamonds: -60 }]]);
});
