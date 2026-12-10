// 원스토어 웹 결제 provider(src/platform/onestore-web/iap.js) - 가짜 SDK·가짜 서버 호출.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import onestoreWebIap from '../src/platform/onestore-web/iap.js';
import products from '../config/products.json' with { type: 'json' };

const UID = 'abcdef01-2222-3333-4444-555555555555';

function setup({ purchase, recover = [], details = true } = {}) {
  const calls = [];
  const sdkCalls = [];
  const sdk = {
    iap: {
      isSupported: (f) => (f === 'getProductDetails' ? details : true),
      purchase: async (p) => (sdkCalls.push(p), purchase(p)),
      getProductDetailsAsync: async (ids) => (sdkCalls.push(ids), ids.map((productId) => ({ productId, price: '₩1,100', type: 'inapp' }))),
    },
  };
  const call = async (name, body) => (calls.push([name, body]), { ok: true, purchases: recover });
  const platform = { caps: { iap: true } };
  const p = onestoreWebIap({ sdk, platform, call });
  p.iap.logIn(UID);
  const grants = [];
  const onGrant = async (key, orderId) => (grants.push([key, orderId]), { delta: {} });
  return { ...p, calls, sdkCalls, grants, onGrant, platform };
}
const err = (reason) => () => Promise.reject(Object.assign(new Error(reason), { reason }));

test('구매 성공: onestoreWeb 상품 id + payload(키|플레이어 앞 8자|intent, 200byte 이하) -> onGrant(키, purchaseToken)', async () => {
  const s = setup({ purchase: async (p) => ({ productId: p.productId, purchaseToken: 'TK1', purchaseId: 'P1', orderId: 'O1' }) });
  const r = await s.iap.purchase('dia.2', s.onGrant);
  assert.deepEqual(r, { ok: true, productKey: 'dia.2', orderId: 'TK1' });
  assert.deepEqual(s.grants, [['dia.2', 'TK1']]);
  assert.equal(s.sdkCalls[0].productId, products['dia.2'].ids.onestoreWeb);
  const [key, who, intent] = s.sdkCalls[0].developerPayload.split('|');
  assert.deepEqual([key, who], ['dia.2', UID.slice(0, 8)]);
  assert.ok(intent);
  assert.ok(new TextEncoder().encode(s.sdkCalls[0].developerPayload).length <= 200);
});

test('결과 productId가 요청과 모양이 달라도(앱 customProdId) 토큰으로 지급 - 상품 확인은 서버가', async () => {
  const s = setup({ purchase: async () => ({ productId: '0000776655', purchaseToken: 'SANDBOXT1', purchaseId: 'P', orderId: 'O' }) });
  assert.deepEqual(await s.iap.purchase('dia.0', s.onGrant), { ok: true, productKey: 'dia.0', orderId: 'SANDBOXT1' });
  assert.deepEqual(s.grants, [['dia.0', 'SANDBOXT1']]);
});

test('결과에 토큰이 없으면 빈 주문 번호로 지급하지 않고 서버 복구(scan)로 이 상품을 찾음, 없으면 verifying', async () => {
  const s = setup({ purchase: async (p) => ({ productId: p.productId, purchaseToken: '' }), recover: [{ productKey: 'dia.0', orderId: 'FROM_PNS' }] });
  assert.deepEqual(await s.iap.purchase('dia.0', s.onGrant), { ok: true, productKey: 'dia.0', orderId: 'FROM_PNS' });
  assert.deepEqual([s.grants, s.calls], [[['dia.0', 'FROM_PNS']], [['iap-recover', { scan: true, force: true }]]]);
  const t = setup({ purchase: async () => ({}), recover: [] });
  assert.deepEqual(await t.iap.purchase('dia.1', t.onGrant), { ok: false, productKey: 'dia.1', reason: 'verifying' });
  assert.deepEqual(t.grants, []);
});

test('취소·로그인·업데이트·처리 중 reason, 지급 없음', async () => {
  for (const [sdkReason, reason] of [['user_cancelled', 'userCancelled'], ['need_login', 'needLogin'], ['need_update', 'needUpdate'],
    ['already_processing', 'busy'], ['payment_failed', 'failed'], ['service_unavailable', 'failed']]) {
    const s = setup({ purchase: err(sdkReason) });
    assert.equal((await s.iap.purchase('dia.0', s.onGrant)).reason, reason, sdkReason);
    assert.deepEqual([s.grants, s.calls], [[], []]);
  }
});

test('already_owned -> 서버 iap-recover(scan) 목록을 지급하고 alreadyOwned + 받은 수', async () => {
  const s = setup({ purchase: err('already_owned'), recover: [{ productKey: 'pack.adfree', orderId: 'OLD' }] });
  const r = await s.iap.purchase('pack.adfree', s.onGrant);
  assert.deepEqual(r, { ok: false, productKey: 'pack.adfree', reason: 'alreadyOwned', recovered: 1 });
  assert.deepEqual(s.calls, [['iap-recover', { scan: true, force: true }]]);
  assert.deepEqual(s.grants, [['pack.adfree', 'OLD']]);
});

test('recoverPending(시작·상점 진입) = scan, restore·recoverNow(버튼) = 강제 scan, 복귀 = DB만, 결제 끄면 서버 안 부름', async () => {
  const s = setup({ recover: [{ productKey: 'dia.0', orderId: 'A' }, { productKey: 'nope', orderId: 'B' }] });
  assert.equal(s.iap.needsServer, true); // 시작 때 hello 뒤에 부르게(src/shop/iap.js)
  assert.equal((await s.iap.recoverPending(s.onGrant)).length, 1); // 모르는 상품은 건너뜀
  assert.equal((await s.iap.restore(s.onGrant)).length, 1);
  assert.equal((await s.iap.recoverNow(s.onGrant)).length, 1);
  const flags = () => s.calls.map((c) => [c[1].scan, c[1].force]);
  assert.deepEqual(flags(), [[true, false], [true, true], [true, true]]);
  s.onResume(); // 복귀 = 마지막 onGrant로 scan 없이 한 번(이미 서버에 닿았으니)
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(flags().at(-1), [false, false]);
  s.platform.caps.iap = false;
  assert.deepEqual(await s.iap.recoverPending(s.onGrant), []);
  assert.equal(s.calls.length, 4);
});

test('서버 로그인 전(logIn 전)이면 결제를 시작하지 않고 notReady', async () => {
  const s = setup({ purchase: async () => assert.fail('결제 창을 열면 안 된다') });
  s.iap.logIn(null);
  assert.deepEqual(await s.iap.purchase('dia.0', s.onGrant), { ok: false, productKey: 'dia.0', reason: 'notReady' });
  assert.deepEqual([s.sdkCalls, s.grants], [[], []]);
});

test('getProducts: 20개씩 조회해 키·가격 글자, 조회 미지원이면 []', async () => {
  const s = setup();
  const list = await s.iap.getProducts();
  const n = Object.keys(products).filter((k) => !k.startsWith('_') && products[k].ids.onestoreWeb).length;
  assert.equal(list.length, n);
  assert.ok(s.sdkCalls.every((ids) => ids.length <= 20));
  assert.equal(list.find((p) => p.key === 'dia.0').priceText, '₩1,100');
  assert.deepEqual(await setup({ details: false }).iap.getProducts(), []);
});

test('서버에 못 닿으면(로그인 전·오프라인) 다음 복귀 때 scan으로 다시', async () => {
  const s = setup({ recover: [] });
  let online = false;
  const calls = [];
  const p = onestoreWebIap({ sdk: {}, platform: s.platform, call: async (n, b) => (calls.push(b), online ? { ok: true, purchases: [] } : { ok: false, reason: 'offline' }) });
  assert.deepEqual(await p.iap.recoverPending(s.onGrant), []);
  online = true;
  p.onResume();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls.map((b) => b.scan), [true, true], '못 닿았으니 복귀도 scan');
  p.onResume();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.at(-1).scan, false, '한 번 닿은 뒤 복귀는 DB만');
});
