// 원스토어 웹 실행 URL 점검(docs/onestore-web.md §1 main-info·pre):
// 1) https면 HTTP 200, TLS 1.2 이상, frame-ancestors 두 도메인, X-Frame-Options 없음.
// 2) HTML 원문에 SDK import가 있고 그 SDK 파일이 200(2026-12-07 콘솔 검증 실패 원인: lib/1.2.0 = 404, 맞는 경로는 lib/v1.2.0).
// 3) 콘솔 검증기 흉내: *.onestore.net 부모 페이지가 게임을 iframe으로 띄우고 hello -> handshake, 요청에 응답하면서
//    게임이 보내는 postMessage를 그대로 기록 - core.getConfig, core.loadingProgress(100까지), core.ready, 그 뒤 게임 화면.
// 사용: npm run check:onestore-web [-- <url>]   (로컬: npx vite preview --mode onestore-web 후 http://localhost:4173/)
import { connect } from 'node:tls';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const URL_DEFAULT = 'https://gem-guardians-onestore.lorddark01-781.workers.dev/';
const url = new URL(process.argv[2] ?? URL_DEFAULT);
const https = url.protocol === 'https:';
const fails = [];
const ok = (cond, msg) => (cond ? console.log(`  ok  ${msg}`) : (fails.push(msg), console.error(`  FAIL ${msg}`)));

if (https) {
  const tlsVersion = await new Promise((resolve, reject) => {
    const s = connect({ host: url.hostname, port: 443, servername: url.hostname }, () => {
      resolve(s.getProtocol());
      s.end();
    });
    s.on('error', reject);
  });
  ok(/^TLSv1\.[23]$/.test(tlsVersion), `https + ${tlsVersion}`);
  // 실행 URL은 '/'(Workers는 /index.html을 '/'로 307 - 콘솔에 index.html 주소를 넣지 않는다).
  const res = await fetch(url, { method: 'HEAD', redirect: 'manual' });
  const csp = res.headers.get('content-security-policy') ?? '';
  ok(res.status === 200, `${url.pathname} ${res.status}`);
  ok(/frame-ancestors[^;]*https:\/\/\*\.onestore\.co\.kr/.test(csp) && /frame-ancestors[^;]*https:\/\/\*\.onestore\.net/.test(csp), `frame-ancestors (${csp})`);
  ok(!res.headers.has('x-frame-options'), 'X-Frame-Options 없음');
  ok(res.headers.get('cache-control') === 'no-cache', 'Cache-Control no-cache');
}

const html = await (await fetch(url)).text();
const sdkUrl = html.match(/https:\/\/h5sdk\.onestore\.net\/lib\/[^"']+\.js/)?.[0];
const firstScript = html.indexOf('<script'); // head의 첫 스크립트가 SDK import여야 한다(게임 번들보다 먼저)
ok(!!sdkUrl && firstScript > html.indexOf('<head') && firstScript < html.indexOf('</head>') && html.indexOf(sdkUrl) - firstScript < 120, `HTML 원문 head 맨 위에 SDK import (${sdkUrl})`);
if (sdkUrl) ok((await fetch(sdkUrl, { method: 'HEAD' })).status === 200, 'SDK 파일 200');

// ---------- 검증기 흉내 ----------
// 가짜 부모: 배포 URL이면 frame-ancestors https://*.onestore.net에 맞는 주소, 로컬이면 로컬 주소(크롬이 공개 주소 -> localhost iframe을 막는다).
const PARENT = https ? 'https://verify.onestore.net/' : 'http://127.0.0.1:59999/';
const parentHtml = `<!doctype html><html><body style="margin:0">
<iframe id="g" src="${url.href}" style="width:390px;height:844px;border:0"></iframe>
<script>
const log = (window.__log = []);
const f = document.getElementById('g');
const reply = (obj, origin) => { log.push({ dir: 'out', data: obj }); f.contentWindow.postMessage(obj, origin); };
addEventListener('message', (ev) => {
  if (ev.source !== f.contentWindow) return;
  const d = ev.data;
  log.push({ dir: 'in', origin: ev.origin, data: d });
  if (!d || d.ch !== 'onestore-h5') return;
  if (d.type === 'hello') return reply({ ch: 'onestore-h5', v: '1.0', type: 'handshake' }, ev.origin);
  const m = d.msg;
  if (!m || typeof m.requestId !== 'string') return; // notify(loadingProgress 등)는 응답 없음
  const data = m.action === 'core.getConfig'
    ? { playerId: 'verify-player-1', locale: 'ko-KR', ringerSilent: false, safeArea: { top: 0, bottom: 0, left: 0, right: 0 },
        supportedActions: ['core.getConfig', 'core.ready', 'core.loadingProgress', 'core.quit', 'core.restart', 'core.backConsumed'] }
    : {};
  reply({ ch: 'onestore-h5', v: '1.0', msg: { requestId: m.requestId, success: true, data } }, ev.origin);
});
</script></body></html>`;

const browser = await chromium.launch();
let localParent = null;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  // 배포 URL = 라우팅으로 가짜 원스토어 주소, 로컬 = 진짜 로컬 서버(라우팅한 응답은 공개 주소로 취급돼 localhost iframe이 막힌다).
  if (https) await page.route(PARENT, (r) => r.fulfill({ contentType: 'text/html', body: parentHtml }));
  else localParent = await new Promise((r) => { const sv = createServer((_q, res) => res.end(parentHtml)).listen(59999, '127.0.0.1', () => r(sv)); });
  await page.route(/supabase\.co/, (r) => r.abort()); // 운영 서버에 손님 계정을 만들지 않는다
  await page.goto(PARENT);
  const log = () => page.evaluate(() => window.__log);
  const actions = async () => (await log()).filter((e) => e.dir === 'in').map((e) => e.data?.msg?.action ?? e.data?.type);
  await page.waitForFunction(() => window.__log.some((e) => e.data?.msg?.action === 'core.ready'), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500); // ready 응답 뒤 타이틀이 그려질 시간
  const entries = await log();
  console.log('\n--- postMessage 기록(in = 게임 -> 부모, out = 부모 -> 게임) ---');
  // 진행률은 처음·끝만 찍고 나머지는 줄여서(전체 원문은 reports/onestore-web-verify.json).
  const isProg = (e) => e.data?.msg?.action === 'core.loadingProgress';
  entries.forEach((e, i) => {
    if (isProg(e) && isProg(entries[i - 1] ?? {}) && isProg(entries[i + 1] ?? {})) {
      if (!isProg(entries[i - 2] ?? {})) console.log('   … core.loadingProgress …');
      return;
    }
    console.log(`${e.dir === 'in' ? '<-' : '->'} ${JSON.stringify(e.data)}`);
  });
  mkdirSync('reports', { recursive: true });
  writeFileSync('reports/onestore-web-verify.json', JSON.stringify(entries, null, 1));
  console.log('---\n');
  const acts = await actions();
  const progress = entries.filter((e) => e.data?.msg?.action === 'core.loadingProgress').map((e) => e.data.msg.params?.progress);
  ok(acts.includes('hello'), 'SDK 탑재(hello)');
  ok(acts.includes('core.getConfig'), 'SDK 초기화(core.getConfig)');
  ok(progress.length > 0 && Math.max(...progress) === 100, `로딩 진행률 ${progress.length}회, 최대 ${progress.length ? Math.max(...progress) : 0}%`);
  ok(acts.includes('core.ready'), '게임 실행 완료(core.ready)');
  const frame = page.frames().find((f) => f.url().startsWith(url.origin));
  const screen = frame && (await frame.evaluate(() => {
    const c = document.getElementById('game-canvas');
    const ctx = c?.getContext('2d');
    if (!ctx || !c.width) return { text: document.body.innerText.trim(), colors: 0 };
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 97) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return { text: document.body.innerText.trim(), colors: seen.size };
  }));
  ok(!!screen && !screen.text && screen.colors > 20, `core.ready 뒤 게임 화면(안내 문구 ${JSON.stringify(screen?.text ?? '')}, 색 ${screen?.colors})`);
  await page.screenshot({ path: 'reports/onestore-web-verify.png' });
} finally {
  await browser.close();
  localParent?.close();
}

if (fails.length) {
  console.error(`\n실패 ${fails.length}건:\n${fails.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`check:onestore-web OK - ${url}`);
