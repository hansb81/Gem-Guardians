// itch 빌드 스모크(docs/itch.md §4): dist-itch(127.0.0.1:8781)를 다른 origin(localhost:8782)의 450x800 iframe에 띄운다
// (tools/itch-iframe-test.html). 타이틀 -> 메뉴 -> 1층 -> 몇 초 전투 -> 새로고침 후 세이브 유지, 콘솔 에러 0,
// supabase 요청 0, packs/*.bin만 받고 assets/ 개별 요청 0, 저장 키는 전부 gg. 접두어. 첫 화면까지 받은 바이트를 출력.
// 사용: npm run build:itch && node tools/e2e_itch.mjs   (--serve = 서버만 띄우고 대기, 손으로 볼 때)
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { chromium } from 'playwright';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.txt': 'text/plain' };
function serve(root, port, single) {
  const s = createServer((req, res) => {
    const path = single ?? join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!resolve(path).startsWith(resolve(root)) || !existsSync(path) || !statSync(path).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  });
  return new Promise((r) => s.listen(port, () => r(s)));
}
const game = await serve('dist-itch', 8781);
const host = await serve('tools', 8782, 'tools/itch-iframe-test.html');
const URL_ = 'http://localhost:8782/';
if (process.argv.includes('--serve')) {
  console.log(`열기: ${URL_}`);
  await new Promise(() => {});
}

const fails = [];
const check = (cond, msg) => (cond ? console.log(`  ok  ${msg}`) : (fails.push(msg), console.error(`  FAIL ${msg}`)));
// 사용자 제스처 없이는 오디오가 안 열리게(실제 브라우저와 같게) - 첫 클릭 뒤 AudioContext가 running인지 본다.
const browser = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 490, height: 840 } });
  await ctx.addInitScript(() => {
    const A = window.AudioContext;
    if (A) window.AudioContext = class extends A { constructor(...a) { super(...a); (window.__ctxs ??= []).push(this); } };
  });
  const page = await ctx.newPage();
  const errors = [];
  const reqs = [];
  let bytes = 0;
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => reqs.push(r.url()));
  page.on('response', async (r) => { try { if (r.url().includes(':8781/')) bytes += (await r.body()).length; } catch { /* 리다이렉트 등 */ } });
  const canvas = page.frameLocator('#game').locator('canvas');
  const tap = async (x, y, ms = 1200) => { await canvas.click({ position: { x, y } }); await page.waitForTimeout(ms); };
  const gameFrame = () => page.frames().find((f) => f.url().includes(':8781/'));
  const saveOf = () => gameFrame().evaluate(() => localStorage.getItem('gg.gemGuardians.save.v2'));

  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const firstBytes = bytes;
  const firstPacks = reqs.filter((u) => u.includes('/packs/')).map((u) => u.split('/packs/')[1]);
  console.log(`  첫 화면(타이틀)까지 ${(firstBytes / 1048576).toFixed(2)}MB, 팩 ${firstPacks.length}개: ${firstPacks.join(' ')}`);
  const box = await gameFrame().evaluate(() => { const c = document.querySelector('canvas').getBoundingClientRect(); return [c.width, c.height, innerWidth, innerHeight]; });
  check(box[0] === 450 && box[1] === 800 && box[2] === 450 && box[3] === 800, `캔버스가 iframe 450x800을 채움 ${box}`);

  // 타이틀 -> 메뉴(가이드 건너뛰기) -> 플레이 -> 일반 모드 1층 -> 스토리·튜토리얼 건너뛰기 -> 전투 몇 초
  await tap(225, 400, 4000);
  check(await gameFrame().evaluate(() => (window.__ctxs ?? []).some((c) => c.state === 'running')), '첫 클릭 뒤 AudioContext running');
  await tap(393, 42, 1500);
  await tap(225, 660, 1500);
  await tap(225, 360, 7000);
  await tap(397, 22, 7000);
  await tap(397, 22, 5000);
  await page.screenshot({ path: 'dist-itch-smoke.png' });
  const before = await saveOf();
  check(before && JSON.parse(before).floor >= 1, '세이브가 gg. 키에 있음');
  const keys = await gameFrame().evaluate(() => Object.keys(localStorage));
  check(keys.length > 0 && keys.every((k) => k.startsWith('gg.')), `저장 키 전부 gg. 접두어 (${keys.join(', ')})`);

  // 새로고침 -> 세이브 유지(dataEpoch를 다르게 읽어 지우지 않음)
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const after = await saveOf();
  check(after != null && JSON.stringify(JSON.parse(after).inv) === JSON.stringify(JSON.parse(before).inv), '새로고침 후 세이브 유지');

  // itch 전체화면 버튼 = iframe이 화면 크기로 바뀜 -> resize로 다시 맞춤
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => Object.assign(document.getElementById('game'), { width: 1280, height: 720 }));
  await page.waitForTimeout(1000);
  const fs = await gameFrame().evaluate(() => { const c = document.querySelector('canvas').getBoundingClientRect(); return [c.width, c.height]; });
  await page.screenshot({ path: 'dist-itch-fullscreen.png' });
  check(fs[1] === 720 && Math.abs(fs[0] - 720 * 9 / 16) < 1, `전체화면 1280x720에서 9:16 프레임으로 다시 맞춤 ${fs}`);

  check(errors.length === 0, `콘솔 에러 0 (${errors.slice(0, 3).join(' | ')})`);
  check(!reqs.some((u) => /supabase/.test(u)), 'supabase 요청 0');
  const raw = reqs.filter((u) => /:8781\/(assets|config|src\/config)\//.test(u));
  check(raw.length === 0, `assets/·config/ 개별 요청 0 (${raw.slice(0, 3).join(' ')})`);
  const other = reqs.filter((u) => u.startsWith('http://127.0.0.1:8781/') && !/\/(packs\/|_app\/|index\.html$|$)/.test(u));
  check(other.length === 0, `게임 origin 요청은 index·_app·packs만 (${other.slice(0, 3).join(' ')})`);
} finally {
  await browser.close();
  game.close();
  host.close();
}
if (fails.length) {
  console.error(`\n실패 ${fails.length}건:\n${fails.join('\n')}`);
  process.exit(1);
}
console.log('\ne2e itch OK');
