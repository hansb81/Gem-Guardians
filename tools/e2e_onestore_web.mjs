// 원스토어 웹 어댑터 흐름(가짜 SDK, src/platform/onestore-web/fakeSdk.js): 로딩 진행률 -> startGame 1회 -> 전투 -> pause/resume
// -> 뒤로가기 true(동기, 200ms 안) -> exit 때 localStorage 동기 저장 -> 마을 종료 확인 -> quit.
// 사용: npm run test:onestore-web   (vite dev 서버를 onestore-web 모드로 직접 띄운다. 서버 호출은 막는다)
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ mode: 'onestore-web', server: { port: 5251, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const fails = [];
const check = (cond, msg) => (cond ? console.log(`  ok  ${msg}`) : (fails.push(msg), console.error(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  page.on('pageerror', (e) => fails.push(`pageerror ${e.message}`));
  await page.route(/supabase\.co|h5sdk\.onestore\.net/, (r) => r.abort()); // 운영 서버·실제 SDK 없이(SDK 못 받음 = 가짜 SDK)
  await page.goto('http://localhost:5251/?dev=1', { timeout: 120000 });
  await page.waitForFunction(() => window.__gg?.titleScreen.tapReady && window.__onestoreFake?.started, null, { timeout: 120000 });

  const load = await page.evaluate(() => ({ p: window.__onestoreFake.progress, started: window.__onestoreFake.started }));
  check(load.p.length > 1 && load.p.every((v, i) => i === 0 || v >= load.p[i - 1]) && load.p.at(-1) === 100, `로딩 진행률 ${load.p.length}회, 끝 100`);
  check(load.started === 1, 'startGameAsync 1회');
  check(await page.evaluate(() => window.__gg.scene === 'title'), '타이틀');
  // 최상위 화면(타이틀·마을 같은 핸들러): 뒤로가기 -> 게임의 종료 확인 팝업, 한 번 더 = 닫기
  const top = await page.evaluate(() => {
    const f = window.__onestoreFake;
    const r = f.back();
    const popup = window.__gg.mainMenuScreen.popup;
    f.back();
    return { r, popup, after: window.__gg.mainMenuScreen.popup };
  });
  check(top.r === true && top.popup === 'exit' && top.after == null, `최상위 뒤로가기 -> 종료 확인(${top.popup}) -> 닫힘`);

  // 전투
  await page.keyboard.press('Enter');
  await wait(3500);
  // 마을: 획득 팝업(출석·우편 받기)이 메뉴 팝업 위에 떠 있을 때 뒤로가기 = 그 팝업부터 닫기(예전: 밑에서만 바뀌어 반응 없어 보임)
  const town = await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.mainMenuScreen.popup = 'settings';
    g.rewardPopup.show({ title: 'test', gold: 10, diamonds: 0, items: {}, skills: {}, flags: [] });
    const r = window.__onestoreFake.back();
    return { scene: g.scene, r, reward: g.rewardPopup.active, popup: g.mainMenuScreen.popup };
  });
  check(town.scene === 'menu' && town.r === true && !town.reward && town.popup === 'settings', `마을 획득 팝업 위 뒤로가기 -> 획득 팝업만 닫힘(${JSON.stringify(town)})`);
  const townTop = await page.evaluate(() => {
    const g = window.__gg;
    g.mainMenuScreen.popup = null;
    const r = window.__onestoreFake.back();
    const popup = g.mainMenuScreen.popup;
    g.mainMenuScreen.popup = null;
    return { r, popup };
  });
  check(townTop.r === true && townTop.popup === 'exit', `마을 최상위 뒤로가기 -> 종료 확인(${townTop.popup})`);
  await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.tutorial = { ...g.playerState.tutorial, done: true };
    g.mainMenuScreen.popup = null;
    g.enterGame();
  });
  await wait(4000);
  check(await page.evaluate(() => window.__gg.scene === 'game' && window.__gg.controller.battleState.status === 'active'), '전투 진행 중');

  // pause -> 전투 자동 일시정지, resume
  await page.evaluate(() => window.__onestoreFake.emit('pause', { reason: 'background' }));
  check(await page.evaluate(() => window.__gg.paused), 'pause -> 전투 일시정지');
  await page.evaluate(() => window.__onestoreFake.emit('resume', {}));
  check(await page.evaluate(() => window.__gg.paused), 'resume 뒤 일시정지 팝업 유지(계속은 사용자가)');

  // 뒤로가기: 일시정지 닫기 -> 다시 일시정지. 반환은 항상 true, 동기.
  const back = await page.evaluate(() => {
    const t = performance.now();
    const r1 = window.__onestoreFake.back();
    const p1 = window.__gg.paused;
    const r2 = window.__onestoreFake.back();
    return { r1, r2, p1, p2: window.__gg.paused, ms: performance.now() - t };
  });
  check(back.r1 === true && back.r2 === true, '뒤로가기 true 반환');
  check(back.p1 === false && back.p2 === true, '뒤로가기 = 일시정지 닫기 / 열기');
  check(back.ms < 200, `뒤로가기 처리 ${back.ms.toFixed(1)}ms`);

  // exit: 같은 틱 안에 localStorage에 써져 있어야 한다(0.5초 안 동기 저장).
  const saved = await page.evaluate(() => {
    const g = window.__gg;
    g.playerState.gold = 7777;
    g.playerState.save();
    window.__onestoreFake.emit('exit', {});
    return JSON.parse(localStorage.getItem('gemGuardians.save.v2') ?? '{}').gold;
  });
  check(saved === 7777, `exit 동기 저장(gold ${saved})`);

  const menuBack = await page.evaluate(async () => {
    const { platform } = await import('/src/platform/index.js');
    return { platformId: platform.id, caps: platform.caps };
  });
  check(menuBack.platformId === 'onestore-web' && menuBack.caps.exit && !menuBack.caps.storeLinks && !menuBack.caps.login.length && !menuBack.caps.popupBanner, 'caps(exit, storeLinks null, 로그인 없음, 팝업 배너 없음)');
  const quits = await page.evaluate(async () => {
    const { platform } = await import('/src/platform/index.js');
    platform.lifecycle.exit();
    return window.__onestoreFake.quits;
  });
  check(quits === 1, 'lifecycle.exit -> sdk.quit');
  const deeplink = await page.evaluate(async () => {
    const { platform } = await import('/src/platform/index.js');
    return { r: platform.links.open('https://example.com/terms'), n: window.__onestoreFake.deeplinks.length };
  });
  check(deeplink.r === true && deeplink.n === 1, 'links.open -> openDeeplink 시도');
} finally {
  await browser.close();
  await server.close();
}
if (fails.length) {
  console.error(`\n실패 ${fails.length}건:\n${fails.join('\n')}`);
  process.exit(1);
}
console.log('\ne2e onestore-web OK');
