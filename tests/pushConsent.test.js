// hello push 필드 검사(server/supabase/functions/_shared/push.ts) - 모양이 틀리면 무시(옛 앱·잘못된 값).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushOf } from '../server/supabase/functions/_shared/push.ts';

test('pushOf: 올바른 값만 players 열로, 틀리면 null', () => {
  assert.deepEqual(pushOf({ info: true, ad: true, adAt: '2026-11-28T10:00:00.000Z' }), { push_info: true, push_ad: true, push_ad_at: '2026-11-28T10:00:00.000Z' });
  assert.deepEqual(pushOf({ info: true, ad: false, adAt: '2026-11-28T10:00:00.000Z' }), { push_info: true, push_ad: false, push_ad_at: null }, '철회면 시각 없음');
  assert.deepEqual(pushOf({ info: false, ad: true, adAt: 'nope' }), { push_info: false, push_ad: true, push_ad_at: null });
  for (const bad of [undefined, null, 'x', {}, { info: 'yes', ad: false }, { info: true }]) assert.equal(pushOf(bad), null, JSON.stringify(bad));
});

test('net.push: 이용자가 직접 정한 뒤에만 실린다(기본값·나중에·권한 거부는 null)', async () => {
  const { notify } = await import('../src/notify/notify.js');
  const { net } = await import('../src/net/api.js');
  const { platform } = await import('../src/platform/index.js');
  platform.notifications ??= {};
  platform.notifications.requestPermission = async () => 'denied';
  notify._syncNet();
  assert.equal(net.push, null);
  await notify.answerAsk(false, true);
  assert.equal(net.push, null, '나중에');
  await notify.answerAsk(true, true);
  assert.equal(net.push, null, '권한 거부');
  notify.setAd(true);
  assert.equal(net.push.ad, true);
  notify.setAd(false);
  assert.deepEqual(net.push, { info: true, ad: false, adAt: null }, '철회도 서버에 남긴다');
});
