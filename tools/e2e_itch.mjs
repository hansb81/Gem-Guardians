// itch 빌드 스모크(docs/itch.md §4): dist-itch(127.0.0.1:8781)를 다른 origin(localhost:8782)의 450x800 iframe에 띄운다
// (tools/itch-iframe-test.html). 타이틀 -> 메뉴 -> 1층 -> 몇 초 전투 -> 새로고침 후 세이브 유지, 콘솔 에러 0,
// supabase 요청 0, packs/*.bin만 받고 assets/ 개별 요청 0, 저장 키는 전부 gg. 접두어. 첫 화면까지 받은 바이트를 출력.
// + 서버 없는 빌드 메뉴: 웹 빌드(임시 폴더에 vite build, 127.0.0.1:8783, supabase는 막음)와 화면을 비교해
//   itch엔 출석·이벤트·우편 아이콘과 경쟁 모드 줄이 없고 임무가 맨 위 칸으로 올라왔는지, 웹엔 그대로인지 본다.
// 사용: npm run build:itch && node tools/e2e_itch.mjs   (--serve = 서버만 띄우고 대기, 손으로 볼 때)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execSync } from 'node:child_process';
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

// 새 기기로 열어 타이틀 -> 메뉴(가이드 건너뛰기) 화면, 플레이 -> 모드 팝업 화면(PNG). supabase는 막는다(웹 빌드 = 오프라인).
async function menuShots(browser, src) {
  const ctx = await browser.newContext({ viewport: { width: 490, height: 840 } });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(`${URL_}?src=${encodeURIComponent(src)}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const canvas = page.frameLocator('#game').locator('canvas');
  const tap = async (x, y, ms) => { await canvas.click({ position: { x, y } }); await page.waitForTimeout(ms); };
  await tap(225, 400, 4000);
  await tap(393, 42, 2000);
  const menu = await page.screenshot();
  await tap(225, 660, 1500);
  const mode = await page.screenshot();
  await ctx.close();
  return { menu, mode };
}

// 첫 방문 마을 가이드: 새 기기로 타이틀을 누르고 스텝마다 화면(PNG) -> 빈 곳을 눌러 다음(info). tap 스텝(플레이)에서 멈춰 같은 화면이 이어진다.
// 끝에 플레이를 눌러 다음 스텝(일반 모드 비춤) 화면 = afterPlay.
async function tourShots(browser, src, n = 9) {
  const ctx = await browser.newContext({ viewport: { width: 490, height: 840 } });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(`${URL_}?src=${encodeURIComponent(src)}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  const canvas = page.frameLocator('#game').locator('canvas');
  await canvas.click({ position: { x: 225, y: 400 } });
  await page.waitForTimeout(4000);
  const shots = [];
  for (let i = 0; i < n; i++) {
    await page.waitForTimeout(2500); // 글자 타이핑이 끝난 뒤(누르면 다음 스텝)
    shots.push(await page.screenshot());
    await canvas.click({ position: { x: 225, y: 790 } });
  }
  await canvas.click({ position: { x: 225, y: 660 } }); // 플레이(구멍 안)
  await page.waitForTimeout(2500);
  const afterPlay = await page.screenshot();
  await ctx.close();
  return { shots, afterPlay };
}

// 새 기기(저장된 언어 없음)로 브라우저 언어만 바꿔 타이틀 화면(PNG).
async function titleShot(browser, locale) {
  const ctx = await browser.newContext({ viewport: { width: 490, height: 840 }, locale });
  const page = await ctx.newPage();
  await page.goto(URL_, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const png = await page.screenshot();
  await ctx.close();
  return png;
}

// 두 PNG의 basis(540x960) 사각형끼리 평균 픽셀 차이(0~255) - 브라우저 canvas로 디코드(의존성 없음).
async function diffRegion(browser, a, b, ra, rb = ra) {
  const page = await browser.newPage();
  const toPage = ([x, y, w, h]) => [20 + x * 450 / 540, 20 + y * 800 / 960, w * 450 / 540, h * 800 / 960]; // iframe 위치 20,20
  const v = await page.evaluate(async ({ a, b, ra, rb }) => {
    const pixels = async (b64, [x, y, w, h]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = new OffscreenCanvas(Math.round(w), Math.round(h));
      const g = c.getContext('2d');
      g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
      return g.getImageData(0, 0, c.width, c.height).data;
    };
    const p = await pixels(a, ra);
    const q = await pixels(b, rb);
    let sum = 0;
    for (let i = 0; i < p.length; i++) if (i % 4 !== 3) sum += Math.abs(p[i] - q[i]);
    return sum / (p.length * 0.75);
  }, { a: a.toString('base64'), b: b.toString('base64'), ra: toPage(ra), rb: toPage(rb) });
  await page.close();
  return v;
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

  // ---- 언어 기본값: 저장된 언어가 없으면 브라우저 언어(ko면 ko), 그 밖은 en(ja는 숨김이라 en) ----
  // 부제 줄(en "The Forgotten Shrine" / ko "잊혀진 지하 신단")을 비교한다. "TAP TO START"는 깜빡여서 안 쓴다. en 두 번 = 기준값.
  const TITLE_TEXT = [60, 262, 420, 32];
  const t = {};
  for (const l of ['en-US', 'ko-KR', 'ja-JP', 'fr-FR']) t[l] = await titleShot(browser, l);
  const base = await titleShot(browser, 'en-US');
  const diffT = (a, b) => diffRegion(browser, a, b, TITLE_TEXT);
  const noise = await diffT(t['en-US'], base);
  const ko = await diffT(t['ko-KR'], t['en-US']);
  check(ko > noise + 5, `ko 브라우저 = 한국어 타이틀, en과 다름(차이 ${ko.toFixed(1)}, 기준 ${noise.toFixed(1)})`);
  for (const l of ['ja-JP', 'fr-FR']) {
    const v = await diffT(t[l], t['en-US']);
    check(v <= noise + 2, `${l} 브라우저 = 영어 타이틀(en과 차이 ${v.toFixed(1)})`);
  }
  writeFileSync('dist-itch-title-en.png', t['en-US']);

  // ---- 서버 없는 빌드 메뉴(itch) vs 웹 빌드 ----
  const webDir = mkdtempSync(join(tmpdir(), 'gg-web-'));
  let web = null;
  try {
    execSync(`npx vite build --outDir "${webDir}" --emptyOutDir`, { stdio: 'ignore' });
    web = await serve(webDir, 8783);
    const itchShots = await menuShots(browser, 'http://127.0.0.1:8781/index.html');
    const webShots = await menuShots(browser, 'http://127.0.0.1:8783/index.html');
    // basis 540x960 -> iframe 450x800(0.8333배) + 페이지 안 iframe 위치. 칸 = mainMenuScreen DEFAULT_LAYOUT 왼쪽 열.
    const slot = (y) => [20, y, 48, 48];
    const SLOTS = { att: slot(28), event: slot(92), mail: slot(156), missions: slot(220) };
    const COMP = [70 + 40, (960 - 330) / 2 + 182, 320, 68]; // 웹 모드 팝업 카드(400x330 가운데) 안 경쟁 줄
    const d = (a, b, ra, rb = ra) => diffRegion(browser, a, b, ra, rb);
    check(await d(itchShots.menu, webShots.menu, SLOTS.missions, SLOTS.att) > 25, 'itch: 출석 칸에 임무(웹 출석 아이콘과 다름)');
    check(await d(itchShots.menu, webShots.menu, SLOTS.att, SLOTS.missions) < 12, 'itch: 맨 위 칸 = 웹의 임무 아이콘');
    for (const k of ['event', 'mail', 'missions']) check(await d(itchShots.menu, webShots.menu, SLOTS[k]) > 25, `itch: ${k} 칸 비어 있음(웹엔 아이콘)`);
    writeFileSync('dist-itch-mode.png', itchShots.mode);
    writeFileSync('dist-itch-mode-web.png', webShots.mode);
    // 경쟁 줄(100)만큼 카드가 낮아져 가운데 정렬로 일반 모드 줄이 50 내려온다 - 그 자리에서 웹의 일반 모드 줄과 같아야 한다.
    const NORMAL = [70 + 40, (960 - 330) / 2 + 82, 320, 68];
    const same = await d(itchShots.mode, webShots.mode, [NORMAL[0], NORMAL[1] + 50, 320, 68], NORMAL);
    const compDiff = await d(itchShots.mode, webShots.mode, COMP);
    // 가이드: 구멍(밝은 곳)이 된 칸은 가이드 없는 메뉴 화면과 같다. 웹은 왼쪽 열·원석을 한 번씩 비추고, itch는 둘 다 안 비춘다.
    const CRYSTAL = [204, 270, 132, 234];
    const lit = async (shots, ref, r) => {
      let min = Infinity;
      for (const sh of shots) min = Math.min(min, await d(sh, ref, r));
      return min;
    };
    const itchTour = await tourShots(browser, 'http://127.0.0.1:8781/index.html');
    const webTour = await tourShots(browser, 'http://127.0.0.1:8783/index.html');
    const wl = [await lit(webTour.shots, webShots.menu, SLOTS.att), await lit(webTour.shots, webShots.menu, CRYSTAL)];
    const il = [await lit(itchTour.shots, itchShots.menu, SLOTS.att), await lit(itchTour.shots, itchShots.menu, CRYSTAL)];
    check(wl.every((v) => v < 8), `웹 가이드는 왼쪽 열·랭킹 원석을 비춘다(차이 ${wl.map((v) => v.toFixed(1))})`);
    check(il.every((v) => v > 15), `itch 가이드는 왼쪽 열(숨긴 아이콘 자리)·랭킹 원석을 안 비춘다(차이 ${il.map((v) => v.toFixed(1))})`);
    // 플레이 뒤 가이드(itch = normalLocal): 일반 모드 줄은 가이드 없는 모드 팝업과 같고(구멍), 카드 제목 줄은 어둡다.
    const ITCH_CARD_Y = (960 - 230) / 2;
    const normalLit = await d(itchTour.afterPlay, itchShots.mode, [110, ITCH_CARD_Y + 82, 320, 68]);
    const titleDim = await d(itchTour.afterPlay, itchShots.mode, [110, ITCH_CARD_Y + 30, 320, 40]);
    writeFileSync('dist-itch-guide-normal.png', itchTour.afterPlay);
    check(normalLit < 8 && titleDim > 15, `itch 가이드: 플레이 뒤 일반 모드를 비춤(일반 줄 차이 ${normalLit.toFixed(1)}, 제목 줄 ${titleDim.toFixed(1)})`);
    check(same < 12 && compDiff > 10, `itch: 모드 팝업에 경쟁 줄 없음(카드가 한 줄 낮음 ${same.toFixed(1)}, 경쟁 자리 차이 ${compDiff.toFixed(1)})`);
  } finally {
    web?.close();
    rmSync(webDir, { recursive: true, force: true });
  }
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
