// 환생 화면(docs/rebirth.md 9장) 확인 스크린샷 -> mockups/rebirth/*.png
// 사용: npx vite --port 5199 를 띄운 뒤 node tools/screenshot_rebirth.mjs [baseUrl]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const base = process.argv[2] ?? 'http://localhost:5199/';
const out = 'mockups/rebirth';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(query = '?dev=1&rebirth=1', w = 540, h = 960) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.goto(`${base}${query}`);
  await page.waitForFunction(() => window.__gg, null, { timeout: 60000 });
  await page.addStyleTag({ content: 'body > div:not(#banner-slot) { display: none !important; }' }); // 개발 패널 숨김
  await page.waitForFunction(() => window.__gg.titleScreen.tapReady, null, { timeout: 60000 });
  await wait(1500);
  await page.keyboard.press('Enter');
  await wait(3500);
  await page.evaluate(() => window.__gg.setLocale('ko'));
  await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.playerState.gold = 3.2e9;
    for (let f = 10; f <= 1500; f += 10) g.playerState.story.seen.push(`boss${f}`);
  });
  return page;
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` });
const lang = (page, id) => page.evaluate(async (id) => window.__gg.setLocale(id), id);
// 환생 상태: best = 계정 최고층, run = 이번 판 최고층, before = 이번 판 시작 때 최고층.
const setRb = (page, s) =>
  page.evaluate((s) => {
    const g = window.__gg;
    g.controller.devSetFloor(s.run);
    g.playerState.bestFloor = s.best;
    Object.assign(g.playerState.rebirth, { runBest: s.run, runBestBefore: s.before ?? 0, count: s.count ?? 0, stones: s.stones ?? 0 });
    Object.assign(g.playerState.rebirth.perks, s.perks ?? { atk: 0, gold: 0, start: 0, wall: 0, spirit: 0 });
  }, s);
const prep = (page) => page.evaluate(() => window.__gg.openPrep('village', 'statue'));
const rb = (page, fn, arg) => page.evaluate(fn, arg);

// 0) 스위치 꺼짐 - 최고층 1500이어도 버튼 없음
{
  const page = await open('?dev=1');
  await page.evaluate(() => (window.__gg.playerState.bestFloor = 1500));
  await prep(page);
  await wait(500);
  assert.equal(await page.evaluate(() => window.__gg.renderer.prepLayout.rebirth), null, '꺼짐 = 버튼 없음');
  await shot(page, '00_switch_off_prep');
  await page.close();
}

const page = await open();
// 1) 입구 - 500(가능, 빛남), 700 이전 기록 전(흐림)
for (const [name, s] of [['01_entry_500_ready', { best: 500, run: 500 }], ['02_entry_700_below_prev', { best: 700, run: 640, before: 700, count: 1, stones: 12 }]]) {
  await setRb(page, s);
  await prep(page);
  await wait(700);
  await shot(page, name);
}
// 1-1) 입구 누름(거절) = 특성 팝업 + 거절 이유
await rb(page, () => window.__gg.rebirthUi.open());
await wait(300);
await shot(page, '03_perks_reason_below_prev');
await page.evaluate(() => window.__gg.back());
assert.equal(await page.evaluate(() => window.__gg.rebirthUi.kind), null, '뒤로가기 = 팝업 닫기');

// 2) 확인 팝업 - 1000(신기록), ko/en / 1500 기록 같음(×0.3, 신기록까지 1층)
for (const [name, s, id] of [['04_confirm_1000_ko', { best: 1000, run: 1000, before: 0 }, 'ko'], ['05_confirm_1000_en', { best: 1000, run: 1000, before: 0 }, 'en'], ['06_confirm_1500_torecord_ko', { best: 1500, run: 1500, before: 1500, count: 4 }, 'ko']]) {
  await lang(page, id);
  await setRb(page, s);
  await prep(page);
  await rb(page, () => window.__gg.rebirthUi.open());
  await wait(1800); // 시작 골드 미리 계산(쉬는 시간에 10층씩)
  await shot(page, name);
}
// 시작 골드 계산 전 "…" - 새 페이지에서 바로 연다
{
  const p2 = await open();
  await setRb(p2, { best: 700, run: 700 });
  await prep(p2);
  await rb(p2, () => window.__gg.rebirthUi.open());
  await wait(30);
  await shot(p2, '07_confirm_gold_pending');
  await p2.close();
}
// 1층부터 + 길게 누르는 중(절반)
await lang(page, 'ko');
await rb(page, () => {
  const u = window.__gg.rebirthUi;
  u.fromFloor1 = true;
  u.holdStart = performance.now() - 600;
});
await wait(50);
await shot(page, '08_confirm_from1_holding');
await rb(page, () => (window.__gg.rebirthUi.holdStart = null));
await page.evaluate(() => window.__gg.back());

// 3) 특성 팝업 - 처음 / 중간 / 최대(atk는 상한 없음)
for (const [name, s, id] of [
  ['09_perks_first_ko', { best: 700, run: 700, count: 1, stones: 70 }, 'ko'],
  ['10_perks_mid_ko', { best: 900, run: 900, count: 5, stones: 9, perks: { atk: 24, gold: 3, start: 2, wall: 8, spirit: 4 } }, 'ko'],
  ['11_perks_max_ko', { best: 1500, run: 1500, count: 20, stones: 3, perks: { atk: 80, gold: 5, start: 5, wall: 20, spirit: 10 } }, 'ko'],
  ['12_perks_mid_en', { best: 900, run: 900, count: 5, stones: 9, perks: { atk: 24, gold: 3, start: 2, wall: 8, spirit: 4 } }, 'en'],
]) {
  await lang(page, id);
  await setRb(page, s);
  await prep(page);
  await rb(page, () => {
    const u = window.__gg.rebirthUi;
    u.kind = 'perks';
    u.reason = null;
  });
  await wait(300);
  await shot(page, name);
}
await rb(page, () => window.__gg.rebirthUi.close());
await lang(page, 'ko');

// 4) 환생 실행 + 연출 가운데 + 끝(정비 팝업에 남음)
await setRb(page, { best: 1000, run: 1000, count: 2, stones: 5 });
await prep(page);
await rb(page, () => window.__gg.rebirthUi.open());
await wait(1500);
await rb(page, () => (window.__gg.rebirthUi.holdStart = performance.now() - 1300));
await wait(450);
await shot(page, '13_fx_mid');
assert.equal(await page.evaluate(() => window.__gg.back()), true, '연출 중 뒤로가기 = 무시(삼킴)');
assert.ok(await page.evaluate(() => window.__gg.rebirthUi.fxStart != null), '연출은 계속');
await wait(1200);
await shot(page, '14_after_rebirth_prep');
const after = await page.evaluate(() => ({ count: window.__gg.playerState.rebirth.count, floor: window.__gg.playerState.floor, lv: window.__gg.playerState.towerLevels }));
assert.equal(after.count, 3);
assert.equal(after.floor, 931);
assert.deepEqual(after.lv, [1, 1, 1, 1, 1]);
await page.evaluate(() => window.__gg.back());

// 5) HUD(1500층 보스, 환생 3) + 4자리 층 결과 팝업·메뉴
// HUD 4자리(1000·1500 보스, 9999 일반) - 층 배지 줄만 크게 한 장 더(15_hud_<층>_zoom)
for (const f of [1000, 1500, 9999]) {
  await setRb(page, { best: f, run: f, count: 3 });
  await page.evaluate(() => {
    window.__gg.controller.devSetAllTowerLevels(300);
    window.__gg.enterGame();
  });
  await wait(f === 1000 ? 5000 : 2500);
  await shot(page, `15_hud_${f}_rebirth3`);
  await page.screenshot({ path: `${out}/15_hud_${f}_zoom.png`, clip: { x: 0, y: 56, width: 300, height: 56 }, scale: 'css' });
}
for (const ctx of ['floorClear', 'defeat']) {
  await page.evaluate((c) => window.__gg.openPrep(c), ctx);
  await wait(500);
  await shot(page, `16_${ctx}_1500`);
}
await page.close();

// 6) 충돌 팝업(기기 카드 = 환생 4회) + 메뉴 4자리
{
  const p = await open();
  await setRb(p, { best: 1234, run: 1234, count: 4 });
  await wait(500);
  await shot(p, '17_menu_1234');
  await p.evaluate(async () => {
    const { saveSummary } = await import('/src/net/cloudSave.js');
    const g = window.__gg;
    g.menu.openSaveConflict({
      bodyKey: 'menu.saveConflict.bodyDevice',
      titles: ['다른 기기', '이 기기'],
      server: { bestFloor: 1180, diamonds: 320, towerSum: 1500, rebirths: 2, updatedAt: Date.now() - 3600e3, platform: 'android' },
      device: saveSummary(g.playerState.snapshot()),
      lost: 0,
    });
  });
  await wait(500);
  await shot(p, '18_save_conflict');
  await p.close();
}
await browser.close();
console.log('ok');
