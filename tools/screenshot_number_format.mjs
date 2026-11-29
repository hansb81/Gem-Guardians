// 숫자 줄임 표기(formatNum) 확인 스크린샷: 강화 화면 Lv 150·250·299, 골드 1e14 칩.
// 사용: npx vite --port 5241 을 띄운 뒤 node tools/screenshot_number_format.mjs [baseUrl]  -> preview/number-format/*.png
// 강화 비용이 버튼 안에, 다음 공격력이 강화 버튼 앞에서 끝나는지는 그린 글자 폭으로도 검사한다(넘치면 exit 1).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5241/';
const out = 'preview/number-format';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
let bad = 0;

for (const [w, h] of [[540, 960], [360, 640]]) for (const lang of ['ko', 'en']) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const shot = (name) => page.screenshot({ path: `${out}/${w}_${lang}_${name}.png` });
  page.on('pageerror', (e) => { bad++; console.error('pageerror', e.message); });
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.route('**/config/balance.json', async (r) => { // Lv 250·299를 보려면 상한 300
    const res = await r.fetch();
    const json = await res.json();
    json.tower.maxLevel = 300;
    await r.fulfill({ response: res, json });
  });
  // 그린 글자와 화면 x 범위 기록
  await page.addInitScript(() => {
    window.__txt = [];
    const p = CanvasRenderingContext2D.prototype;
    const o = p.fillText;
    p.fillText = function (s, x, y, ...a) {
      const m = this.getTransform();
      const tw = this.measureText(s).width;
      const left = this.textAlign === 'center' ? x - tw / 2 : this.textAlign === 'right' ? x - tw : x;
      window.__txt.push({ s: String(s), l: m.a * left + m.e, r: m.a * (left + tw) + m.e, y: m.d * y + m.f });
      return o.call(this, s, x, y, ...a);
    };
  });
  await page.goto(`${base}?dev=1`, { timeout: 120000 });
  await page.waitForFunction(() => window.__gg, null, { timeout: 120000 });
  await page.addStyleTag({ content: 'body > div:not(#banner-slot) { display: none !important; }' }); // 개발 패널 숨김
  await page.waitForFunction(() => window.__gg.titleScreen.tapReady, null, { timeout: 120000 });
  await page.waitForTimeout(2000);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  await page.evaluate(async (lang) => {
    (await import('/src/config/i18n.js')).setLocale(lang);
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.playerState.gold = 1e14;
    g.playerState.bestFloor = 300;
  }, lang);
  await page.waitForTimeout(600);
  await shot('menu_1e14');
  await page.evaluate(() => window.__gg.enterShop());
  await page.waitForTimeout(1500);
  await shot('shop_1e14');
  await page.evaluate(() => window.__gg.enterShop('dia', 'goldex'));
  await page.waitForTimeout(1500);
  await shot('goldex_1e14');
  await page.evaluate(() => window.__gg.enterGame());
  await page.waitForTimeout(1500);
  await shot('battle_1e14');

  for (const lv of [150, 250, 299]) for (const gold of [0, 1e14]) {
    await page.evaluate(([lv, gold]) => {
      const g = window.__gg;
      g.controller.devSetAllTowerLevels(lv);
      g.playerState.gold = gold;
      if (!window.__opened) { g.openPrep('towerTap', 'statue'); window.__opened = true; }
    }, [lv, gold]);
    await page.waitForTimeout(900);
    await shot(`lv${lv}_gold${gold ? '1e14' : '0'}`);
    const over = await page.evaluate(async () => {
      const { screen } = await import('/src/render/screenFit.js');
      const unit = screen.unit;
      return new Promise((done) => {
      window.__txt.length = 0;
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        const L = window.__gg.renderer.prepLayout;
        const rows = L.statue.rows;
        let seen = 0;
        const s = L.scale * unit;
        const msgs = [];
        for (const t of window.__txt) {
          if (!/\d[KMBT]$|\dQ[ai]$|…/.test(t.s)) continue;
          seen++;
          if (t.s.includes('…')) msgs.push(`잘림 ${t.s}`);
          if (t.r > L.sheet.x * s + L.sheet.width * s) msgs.push(`팝업 밖 ${t.s}`);
          for (const row of rows) {
            const inY = (r) => t.y > r.y * s && t.y < (r.y + r.height) * s;
            const u = row.upgrade;
            if (inY(u) && t.l >= u.x * s && t.r > (u.x + u.width) * s) msgs.push(`강화 비용 ${t.s} ${t.r.toFixed(0)} > ${((u.x + u.width) * s).toFixed(0)}`);
            if (inY(row.attack) && t.l < u.x * s && t.r > u.x * s) msgs.push(`공격력 ${t.s} ${t.r.toFixed(0)} > ${(u.x * s).toFixed(0)}`);
          }
        }
        done([...new Set(msgs)].join(', ') || (seen ? '' : '검사한 글자 없음'));
      })));
      });
    });
    if (over) { bad++; console.error(w, lang, lv, gold, over); }
  }
  await ctx.close();
}
await browser.close();
console.log(bad ? `문제 ${bad}건` : '넘침 없음');
process.exit(bad ? 1 : 0);
