// 원스토어 웹 실행 URL 점검(docs/onestore-web.md §1 main-info·pre): HTTP 200, TLS 1.2 이상, frame-ancestors 두 도메인, X-Frame-Options 없음.
// 사용: npm run check:onestore-web [-- <url>]
import { connect } from 'node:tls';

const URL_DEFAULT = 'https://gem-guardians-onestore.lorddark01-781.workers.dev/';
const url = new URL(process.argv[2] ?? URL_DEFAULT);
const fails = [];
const ok = (cond, msg) => (cond ? console.log(`  ok  ${msg}`) : fails.push(msg));

const tlsVersion = await new Promise((resolve, reject) => {
  const s = connect({ host: url.hostname, port: 443, servername: url.hostname }, () => {
    resolve(s.getProtocol());
    s.end();
  });
  s.on('error', reject);
});
ok(url.protocol === 'https:' && /^TLSv1\.[23]$/.test(tlsVersion), `https + ${tlsVersion}`);

// 실행 URL은 '/'(Workers는 /index.html을 '/'로 307 - 콘솔에 index.html 주소를 넣지 않는다).
for (const path of [url.pathname]) {
  const res = await fetch(new URL(path, url), { method: 'HEAD', redirect: 'manual' });
  const csp = res.headers.get('content-security-policy') ?? '';
  console.log(`${path} -> ${res.status}`);
  ok(res.status === 200, `${path} 200`);
  ok(/frame-ancestors[^;]*https:\/\/\*\.onestore\.co\.kr/.test(csp) && /frame-ancestors[^;]*https:\/\/\*\.onestore\.net/.test(csp), `${path} frame-ancestors (${csp})`);
  ok(!res.headers.has('x-frame-options'), `${path} X-Frame-Options 없음`);
  ok(res.headers.get('cache-control') === 'no-cache', `${path} Cache-Control no-cache`);
}

if (fails.length) {
  console.error(`실패:\n${fails.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`check:onestore-web OK - ${url}`);
