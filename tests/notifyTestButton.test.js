// 알림 테스트 버튼(src/notify/devTest.js)은 vite dev·NOTIFY_TEST=1 빌드에만 - 릴리스 번들에는 코드째 없어야 한다.
// 실제 vite(rollup) 빌드로 notify.js를 묶어 본다(메모리에만, 디스크에 안 씀).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';

async function bundle(flag) {
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    define: { __PLATFORM__: '"android"', __NOTIFY_TEST__: JSON.stringify(flag) },
    build: { write: false, minify: true, lib: { entry: 'src/notify/notify.js', formats: ['es'], fileName: 'notify' }, rollupOptions: { external: (id) => !id.startsWith('.') && !id.includes('/src/') && !/^[A-Za-z]:/.test(id) && !id.startsWith('/') } },
  });
  return (Array.isArray(out) ? out : [out]).flatMap((o) => o.output).map((c) => c.code ?? '').join('\n');
}

test('릴리스 빌드(__NOTIFY_TEST__=false)에는 알림 테스트 버튼 코드가 없다', { timeout: 120000 }, async () => {
  const release = await bundle(false);
  assert.ok(!release.includes('mountNotifyTest'), 'devTest.js가 번들에 남음');
  assert.ok(!release.includes('7 notifications'));
  const testBuild = await bundle(true);
  assert.ok(testBuild.includes('7 notifications'), 'NOTIFY_TEST 빌드에는 있어야 한다(검사가 헛돌지 않는지)');
});
