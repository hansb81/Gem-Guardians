// 스토리 대화 화면 확인 스크린샷(가장 긴 문장). 사용: npx vite --port 5199 를 띄운 뒤 node tools/story_shots.mjs [outDir] [ko,en,ja]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'reports/story';
mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// [이름, 항목, 장면 번호]
const SHOTS = [
  ['boss80_venom', 'boss80', 1],
  ['ending_2', 'ending', 1],
  ['opening_1', 'opening', 0],
  ['clear80', 'clear80', 0],
  ['boss10_spirit', 'boss10', 0],
];

const browser = await chromium.launch();
for (const lang of (process.argv[3] ?? 'ko,en,ja').split(',')) {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.goto('http://localhost:5199/?dev=1');
  await page.waitForFunction(() => window.__gg?.titleScreen.tapReady, null, { timeout: 60000 });
  await page.evaluate(async (l) => (await import('/src/config/i18n.js')).setLocale(l), lang);
  await page.addStyleTag({ content: 'body > div:not(#banner-slot), body > button { display: none !important; }' });
  await wait(1000);
  await page.keyboard.press('Enter');
  await wait(3500);
  await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.playerState.story.seen.push('opening');
    g.enterGame();
  });
  await wait(6000);
  for (const [name, id, index] of SHOTS) {
    await page.evaluate(([id, index]) => {
      const s = window.__gg.story;
      if (s.active) s.close();
      s.open(window.__gg.storyPages(id));
      s.index = index;
      s.revealed = true;
    }, [id, index]);
    await wait(400);
    await page.screenshot({ path: `${OUT}/${lang}_${name}.png` });
  }
  await page.close();
}
await browser.close();
