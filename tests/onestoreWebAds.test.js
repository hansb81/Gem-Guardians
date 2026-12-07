// 원스토어 웹 보상형 광고 provider(src/platform/onestore-web/ads.js) - 가짜 SDK·가짜 서버. + 서버 한도·무료 아이템 사본 = config.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import onestoreWebAds from '../src/platform/onestore-web/ads.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

test('서버 사본(_shared/onestore_ads.json) = config 한도(이어하기 dailyCap, 무료 1개)·오늘의 무료 목록, 광산은 닫혀 있어 대상 아님', () => {
  const s = read('../server/supabase/functions/_shared/onestore_ads.json');
  assert.deepEqual(s.perDay, { revive: read('../config/items.json').adContinue.dailyCap, shop: 1 });
  assert.equal(read('../config/mine.json').enabled, false); // 광산을 열면 여기 mine을 다시 넣는다
  assert.deepEqual(s.free, read('../config/shop.json').free);
  assert.equal(read('../config/platform.onestore-web.json').ads.rewardedPlacementId, 'xUQ7W-4SYP-VTZ3-WVL5');
});

function setup({ show = { status: 'rewarded' }, request = { ok: true, requestId: 'R1' }, claims = [] } = {}) {
  const calls = [];
  const shows = [];
  let loads = 0;
  let t = 0;
  const sdk = { ads: { loadRewarded: () => loads++, showRewardedAsync: async (o) => (shows.push(o), show) } };
  const call = async (name, body) => {
    calls.push([name, body]);
    if (name === 'ad-request') return request;
    return claims.length ? claims.shift() : { ok: false, reason: 'notYet' };
  };
  const a = onestoreWebAds({ sdk, call, placementId: 'P', sleep: async (ms) => void (t += ms), now: () => t });
  return { a, calls, shows, loads: () => loads };
}

test('이어하기: 서버 requestId를 실어 보고 rewarded면 바로 지급(ad-claim 안 부름), 다음 광고 미리 받기', async () => {
  for (const kind of ['revive']) {
    const s = setup();
    assert.deepEqual(await s.a.showRewarded(kind), { shown: true, rewarded: true });
    assert.deepEqual(s.calls, [['ad-request', { kind }]]);
    assert.deepEqual(s.shows, [{ placementId: 'P', requestId: 'R1' }]);
    assert.equal(s.loads(), 1);
  }
});

test('오늘의 무료: 콜백 확인될 때까지 ad-claim 폴링 -> 지급', async () => {
  const s = setup({ claims: [{ ok: false, reason: 'notYet' }, { ok: false, reason: 'notYet' }, { ok: true, txId: 'ad:os:R1' }] });
  assert.deepEqual(await s.a.showRewarded('shop'), { shown: true, rewarded: true });
  assert.equal(s.calls.filter((c) => c[0] === 'ad-claim').length, 3);
  assert.deepEqual(s.calls[1], ['ad-claim', { requestId: 'R1' }]);
});

test('오늘의 무료: 10초 안에 확인 안 되면 지급 없이 mailLater(서버가 우편으로), 이미 우편으로 간 건(already) 지급 없음', async () => {
  const s = setup(); // 계속 notYet
  assert.deepEqual(await s.a.showRewarded('shop'), { shown: true, rewarded: false, mailLater: true });
  const n = s.calls.filter((c) => c[0] === 'ad-claim').length;
  assert.ok(n >= 6 && n <= 9, `폴링 ${n}번`); // 1.5초 간격 x 10초
  const t = setup({ claims: [{ ok: false, reason: 'already' }] });
  assert.deepEqual(await t.a.showRewarded('shop'), { shown: true, rewarded: false, mailLater: false });
});

test('못 띄움(failed: no_fill·ad_opt_out…)·서버 한도/오프라인 = shown false, 중간에 닫음 = shown·보상 없음', async () => {
  for (const reason of ['no_fill', 'ad_opt_out', 'show_failed', 'network_error', 'timeout', 'already_showing']) {
    assert.deepEqual(await setup({ show: { status: 'failed', reason } }).a.showRewarded('revive'), { shown: false, rewarded: false }, reason);
  }
  assert.deepEqual(await setup({ show: { status: 'dismissed' } }).a.showRewarded('shop'), { shown: true, rewarded: false });
  const lim = setup({ request: { ok: false, reason: 'limit' } });
  assert.deepEqual(await lim.a.showRewarded('shop'), { shown: false, rewarded: false });
  assert.deepEqual(lim.shows, []); // 광고를 띄우지 않음
  assert.deepEqual(await setup().a.showRewarded('banner'), { shown: false, rewarded: false });
  assert.deepEqual(await setup().a.showRewarded('mine'), { shown: false, rewarded: false }); // 닫힌 광산
});
