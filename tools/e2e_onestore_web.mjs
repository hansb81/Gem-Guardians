// 원스토어 웹 어댑터 흐름(가짜 SDK, src/platform/onestore-web/fakeSdk.js): 로딩 진행률 -> startGame 1회 -> 전투 -> pause/resume
// -> 뒤로가기 true(동기, 200ms 안) -> exit 때 localStorage 동기 저장 -> 마을 종료 확인 -> quit.
// + 미지급 복구(2026-12-10 원스토어 검증): 결제 성공 직후 페이지 강제 종료(iap-verify 못 부름) -> 재실행 -> hello 뒤 iap-recover(scan)
//   -> 지급 + 메뉴에서 획득 팝업. 서버는 가짜(page.route), 원스토어 쪽에만 있는 구매를 scan이 찾는 것처럼 답한다.
// 사용: npm run test:onestore-web   (vite dev 서버를 onestore-web 모드로 직접 띄운다. 서버 호출은 막는다)
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ mode: 'onestore-web', server: { port: 5251, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const fails = [];
const check = (cond, msg) => (cond ? console.log(`  ok  ${msg}`) : (fails.push(msg), console.error(`  FAIL ${msg}`)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 미지급 복구 ----------
const UID = 'abcdef01-0000-4000-8000-00000000000a';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = () => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
async function recoverFlow() {
  const server = { onestore: [], purchases: new Map(), calls: [] }; // onestore = 원스토어 쪽 미확인 구매(토큰), purchases = 우리 DB
  const ctx = await browser.newContext({ viewport: { width: 540, height: 960 } });
  await ctx.addInitScript(() => {
    // 결제 성공 = 원스토어에 구매가 생기고(테스트가 서버 쪽에 기록) 앱은 결과를 받기 전에 죽는다(새로고침).
    window.__onestoreFakeIap = {
      isSupported: () => true,
      getProductDetailsAsync: async (ids) => ids.map((productId) => ({ productId, price: '₩1,100', type: 'inapp' })),
      purchase: async (p) => {
        await fetch('/__fake_paid', { method: 'POST', body: JSON.stringify(p) });
        location.reload();
        return new Promise(() => {});
      },
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fails.push(`recover pageerror ${e.message}`));
  await page.route(/h5sdk\.onestore\.net/, (r) => r.abort());
  await page.route('**/__fake_paid', (r) => {
    const p = JSON.parse(r.request().postData());
    server.onestore.push({ token: 'T1', productKey: p.developerPayload.split('|')[0], owner: p.developerPayload.split('|')[1] });
    return r.fulfill({ json: {} });
  });
  await page.route(/supabase\.co/, (r) => {
    const url = new URL(r.request().url());
    const body = JSON.parse(r.request().postData() || '{}');
    if (url.pathname.startsWith('/auth/v1/')) {
      return r.fulfill({ json: { access_token: jwt(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r',
        user: { id: UID, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } } });
    }
    const fn = url.pathname.split('/').at(-1);
    server.calls.push([fn, body]);
    if (fn === 'hello') return r.fulfill({ json: { ok: true, now: Date.now(), features: { attendance: false, mail: false, events: false, coupon: false, compRanking: false } } });
    if (fn === 'iap-recover') {
      // scan = 원스토어 미확인 목록에서 내 것(payload 앞 8자)을 기록
      if (body.scan) for (const o of server.onestore) if (o.owner === UID.slice(0, 8) && !server.purchases.has(o.token)) server.purchases.set(o.token, { key: o.productKey, status: 'verified' });
      const purchases = [...server.purchases].filter(([, p]) => p.status === 'verified').map(([orderId, p]) => ({ productKey: p.key, orderId }));
      return r.fulfill({ json: { ok: true, purchases, scanned: body.scan ? 1 : 0 } });
    }
    if (fn === 'iap-verify') {
      const p = server.purchases.get(body.orderId);
      return r.fulfill({ json: p ? { ok: true, txId: `iap:${p.key}:${body.orderId}`, bundle: {} } : { ok: false, reason: 'invalid' } });
    }
    if (fn === 'iap-granted') {
      const tok = String(body.txId).split(':').at(-1);
      if (server.purchases.has(tok)) server.purchases.get(tok).status = 'granted';
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { ok: false, reason: 'notImplemented' } });
  });
  await page.goto('http://localhost:5251/?dev=1', { timeout: 120000 });
  await page.waitForFunction(() => window.__gg?.titleScreen.tapReady && window.__onestoreFake?.started, null, { timeout: 120000 });
  // 서버 로그인 뒤(hello -> logIn) 다이아 60 결제 -> 결과 전에 앱이 죽는다
  await page.waitForFunction(async () => (await import('/src/net/api.js')).net.on, null, { timeout: 30000 });
  const before = await page.evaluate(() => window.__gg.playerState.diamonds);
  await Promise.all([
    page.waitForEvent('load', { timeout: 60000 }),
    page.evaluate(async () => {
      const { purchase } = await import('/src/shop/iap.js');
      purchase('dia.0', () => ({ delta: null }));
    }),
  ]);
  check(server.calls.filter(([f]) => f === 'iap-verify').length === 0, '결제 직후 강제 종료: iap-verify를 못 부름(재현)');
  // 재실행
  await page.waitForFunction(() => window.__gg?.titleScreen.tapReady, null, { timeout: 120000 });
  await page.waitForFunction(() => window.__gg.playerState.inventory.data.grantedTx.includes('iap:dia.0:T1'), null, { timeout: 30000 }).catch(() => {});
  const got = await page.evaluate(() => ({ tx: window.__gg.playerState.inventory.data.grantedTx.includes('iap:dia.0:T1'), dia: window.__gg.playerState.diamonds }));
  const recover = server.calls.filter(([f]) => f === 'iap-recover');
  const helloAt = server.calls.findIndex(([f]) => f === 'hello');
  check(recover.length > 0 && recover[0][1].scan === true && server.calls.indexOf(recover[0]) > helloAt, `재실행: hello 뒤 iap-recover(scan) ${JSON.stringify(recover.map((c) => c[1]))}`);
  check(got.tx && got.dia > before, `재실행: 미지급 다이아 지급(txId iap:dia.0:T1, 다이아 ${before} -> ${got.dia})`);
  check(server.purchases.get('T1')?.status === 'granted', '서버: iap-granted로 granted');
  // 메뉴에 들어가면 획득 팝업으로 알린다(타이틀에서 토스트는 지나간다)
  await page.evaluate(() => (window.__gg.playerState.tutorial = { ...window.__gg.playerState.tutorial, done: true }));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__gg.scene === 'menu' && window.__gg.rewardPopup.active, null, { timeout: 15000 }).catch(() => {});
  const pop = await page.evaluate(() => ({ active: window.__gg.rewardPopup.active, title: window.__gg.rewardPopup._queue[0]?.title, dia: window.__gg.rewardPopup._queue[0]?.diamonds }));
  check(pop.active && /미지급|pending/i.test(pop.title ?? '') && pop.dia > 0, `메뉴: 미지급 결제 획득 팝업 ${JSON.stringify(pop)}`);
  await ctx.close();
}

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
  // 최상위 화면(타이틀): 뒤로가기 = 게임이 처리 안 함(false) -> 원스토어 앱이 자기 종료 팝업. 여러 번 눌러도 같다
  // (게임 종료 팝업 + quit은 SDK quit이 한 번만 돼서 취소 뒤 다시 종료가 안 됐다).
  const top = await page.evaluate(() => {
    const f = window.__onestoreFake;
    return { r: [f.back(), f.back()], popup: window.__gg.mainMenuScreen.popup, quits: f.quits };
  });
  check(top.r[0] === false && top.r[1] === false && top.popup == null && top.quits === 0, `최상위 뒤로가기 -> 앱 종료 팝업(false, 게임 팝업·quit 없음) ${JSON.stringify(top)}`);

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
    const r = [window.__onestoreFake.back(), window.__onestoreFake.back()];
    return { r, popup: g.mainMenuScreen.popup };
  });
  check(townTop.r[0] === false && townTop.r[1] === false && townTop.popup == null, `마을 최상위 뒤로가기 -> 앱 종료 팝업(false) 반복 ${JSON.stringify(townTop)}`);
  // 팝업이 떠 있으면 게임이 닫는다(true) - 최상위만 앱에 넘긴다
  const townPopup = await page.evaluate(() => {
    const g = window.__gg;
    g.mainMenuScreen.popup = 'settings';
    return { r: window.__onestoreFake.back(), popup: g.mainMenuScreen.popup };
  });
  check(townPopup.r === true && townPopup.popup == null, `마을 팝업 위 뒤로가기 -> 게임이 팝업만 닫음 ${JSON.stringify(townPopup)}`);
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
  check(menuBack.platformId === 'onestore-web' && !menuBack.caps.exit && !menuBack.caps.storeLinks && !menuBack.caps.login.length && !menuBack.caps.popupBanner, 'caps(exit 없음 = 앱 종료 팝업, storeLinks null, 로그인 없음, 팝업 배너 없음)');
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
  await recoverFlow();
} finally {
  await browser.close();
  await server.close();
}
if (fails.length) {
  console.error(`\n실패 ${fails.length}건:\n${fails.join('\n')}`);
  process.exit(1);
}
console.log('\ne2e onestore-web OK');
