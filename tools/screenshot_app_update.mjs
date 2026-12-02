// 업데이트 안내 확인 스크린샷(docs/app-update.md §5): force(타이틀), recommend(메뉴), 설정 > 게임 정보 새 버전 줄 - ko/en.
// 사용: npx vite --port 5241 을 띄운 뒤 node tools/screenshot_app_update.mjs [baseUrl]  -> preview/app-update/*.png
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5241/';
const out = 'preview/app-update';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
let bad = 0;

for (const lang of ['ko', 'en']) {
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const shot = (name) => page.screenshot({ path: `${out}/${lang}_${name}.png` });
  page.on('pageerror', (e) => { bad++; console.error('pageerror', e.message); });
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.goto(`${base}?dev=1`, { timeout: 120000 });
  await page.waitForFunction(() => window.__gg, null, { timeout: 120000 });
  await page.addStyleTag({ content: 'body > div:not(#banner-slot) { display: none !important; }' }); // 개발 패널 숨김
  await page.waitForFunction(() => window.__gg.titleScreen.tapReady, null, { timeout: 120000 });
  const upd = (level) => page.evaluate(async (level) => (await import('/src/game/appUpdate.js')).appUpdate.devForce(level), level);
  await page.evaluate(async (lang) => (await import('/src/config/i18n.js')).setLocale(lang), lang);
  await upd('force');
  await page.waitForTimeout(1500);
  await shot('force_title');
  await page.mouse.click(10, 10); // 바깥 탭 = 무시
  await page.waitForTimeout(300);
  if ((await page.evaluate(() => window.__gg.mainMenuScreen.popup)) !== 'updateForce') (bad++, console.error('force 팝업이 닫힘'));
  await upd('none');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.mainMenuScreen.popup = null;
  });
  await upd('recommend');
  await page.waitForTimeout(1500);
  const p = await page.evaluate(() => window.__gg.mainMenuScreen.popup);
  if (p !== 'updateRecommend') (bad++, console.error('recommend 자동 팝업 안 뜸:', p));
  await shot('recommend_menu');
  await page.evaluate(() => (window.__gg.mainMenuScreen.popup = null));
  await page.waitForTimeout(400);
  await shot('menu_dot');
  await page.evaluate(() => (window.__gg.mainMenuScreen.popup = 'about'));
  await page.waitForTimeout(600);
  await shot('about_row');
  await ctx.close();
}
await browser.close();
if (bad) process.exit(1);
