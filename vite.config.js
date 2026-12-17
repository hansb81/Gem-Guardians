import { defineConfig } from 'vite';
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';

// 마켓 빌드 값(docs/platforms.md 5장): vite build --mode toss 처럼 mode로 고른다(PLATFORM 환경 변수가 있으면 우선).
const PLATFORMS = ['web', 'toss', 'android', 'onestore', 'ios', 'onestore-web', 'itch', 'desktop'];
// 원스토어 웹게임 SDK(docs/onestore-web.md §1) - 버전은 여기 한 곳.
const ONESTORE_SDK_URL = 'https://h5sdk.onestore.net/lib/v1.2.0/onestore-h5-sdk.min.js'; // 경로에 v가 붙는다(릴리즈 노트). v 없는 1.2.0은 404

// 게임은 assets/·config/·src/config/*.json을 런타임 fetch로 읽는다(import 아님) - 빌드 결과에 그대로 복사한다.
function copyRuntimeFiles(platform) {
  return {
    name: 'copy-runtime-files',
    apply: 'build',
    writeBundle({ dir }) {
      // 빼는 것: 작업용 문서(*.md), 폰트 woff2(style.css가 import해서 vite가 _app/에 이미 넣음 - OFL 라이선스 txt는 남긴다),
      // Android 빌드의 mp3(WebView가 ogg를 재생 - AudioManager는 ogg를 못 열 때만 mp3. iOS·토스·웹은 mp3가 필요).
      const android = platform === 'android' || platform === 'onestore';
      const skip = (src) => src.endsWith('.md') || (/[\\/]fonts[\\/]/.test(src) && src.endsWith('.woff2')) || (android && src.endsWith('.mp3'));
      cpSync('assets', `${dir}/assets`, { recursive: true, filter: (src) => !skip(src) });
      cpSync('config', `${dir}/config`, { recursive: true });
      for (const f of readdirSync('src/config')) if (f.endsWith('.json')) cpSync(`src/config/${f}`, `${dir}/src/config/${f}`);
      // 어느 마켓용 JS인지 표시 - Android flavor(play/onestore)가 빌드 전에 자기 이름과 맞는지 본다(android/app/build.gradle).
      writeFileSync(`${dir}/platform.txt`, platform === 'android' ? 'play' : platform);
      if (platform === 'web') writeWebFiles(dir);
      if (platform === 'onestore-web') writeOnestoreWebFiles(dir);
    },
  };
}

// 웹(Cloudflare Pages) 전용: public/(_headers, manifest, sw.js, 아이콘) 복사 + sw.js에 버전·미리 받을 목록 채우기.
// 토스·Capacitor 빌드에는 넣지 않는다(서비스 워커·매니페스트가 필요 없고 WebView에서 오히려 캐시가 꼬인다).
function writeWebFiles(dir) {
  cpSync('public', dir, { recursive: true });
  // 개인정보처리방침·계정 삭제 안내(docs/auth.md §6)·이용약관·환불 안내(docs/legal-src) - https://gem-guardians.pages.dev/privacy.html, /delete-account.html.
  // Play 콘솔 "계정 삭제 URL"이 delete-account.html. 원본은 docs/(GitHub Pages에도 같은 파일).
  for (const f of ['privacy.html', 'delete-account.html', 'terms.html', 'refund.html']) cpSync(`docs/${f}`, `${dir}/${f}`);
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dir, join(f.parentPath, f.name)).replaceAll(sep, '/'))
    .filter((f) => f !== 'sw.js' && f !== '_headers')
    .sort();
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(readFileSync(`${dir}/${f}`));
  const precache = files.filter((f) => !f.startsWith('assets/') && f !== 'platform.txt').map((f) => (f === 'index.html' ? './' : f));
  const sw = readFileSync('public/sw.js', 'utf8')
    .replace('__SW_VERSION__', hash.digest('hex').slice(0, 12))
    .replace('__SW_PRECACHE__', JSON.stringify(precache));
  writeFileSync(`${dir}/sw.js`, sw);
}

// 원스토어 웹(Cloudflare Worker static assets): 웹과 같은 캐시 정책 + 원스토어 iframe 허용. X-Frame-Options는 넣지 않는다(검증 반려).
// 캐시 줄은 public/_headers의 웹 규칙과 같게 유지(sw.js·manifest는 이 빌드에 없어 뺐다).
const ONESTORE_WEB_HEADERS = `/*
  Content-Security-Policy: frame-ancestors https://*.onestore.co.kr https://*.onestore.net
/_app/*
  Cache-Control: public, max-age=31536000, immutable
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
`;
function writeOnestoreWebFiles(dir) {
  writeFileSync(`${dir}/_headers`, ONESTORE_WEB_HEADERS);
}

// 원스토어 웹만: SDK를 게임 코드보다 먼저 최상위 문서에서 import(문서 요구). 어댑터는 window.__onestoreCreateSDK로 받는다 -
// 다른 빌드 번들에는 이 URL이 아예 없다. SDK를 못 받으면 이 스크립트만 실패하고 어댑터가 '미지원 환경'으로 처리한다.
function onestoreSdkScript() {
  return {
    name: 'onestore-sdk-script',
    transformIndexHtml: () => [
      { tag: 'script', attrs: { type: 'module' }, children: `import { createSDK } from "${ONESTORE_SDK_URL}"; window.__onestoreCreateSDK = createSDK;`, injectTo: 'head-prepend' },
    ],
  };
}

// 웹 빌드만 index.html에 매니페스트 링크(설치형 웹앱). 서비스 워커 등록은 src/boot.js.
function webManifestLink() {
  return {
    name: 'web-manifest-link',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'manifest', href: 'manifest.webmanifest' }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'theme-color', content: '#0d0a10' }, injectTo: 'head' },
    ],
  };
}

// 스테이징 웹(docs/rebirth.md 11장 4번, npm run build:staging): 웹 빌드 + 환생 켬 + 서버 끔 + 개발 패널 + 구석 STAGING 표시.
// 레포의 config 파일은 그대로 두고 빌드 결과(dist-staging/config)만 덮는다. 서버 주소·키가 결과물에 없어야 한다(tools/check-staging.mjs).
// 결제·광고는 웹 어댑터가 원래 없음(caps.iap/ads false), 가짜 결제(?dev=1)는 개발 서버 전용이라 여기서도 안 켜진다.
// 환생 스위치를 빌드 결과에서만 켠다: 스테이징, 또는 REBIRTH=1(Play 내부 테스트 빌드 - docs/rebirth.md 11장 출시 체크리스트).
function rebirthOnFiles() {
  return {
    name: 'rebirth-on',
    apply: 'build',
    writeBundle({ dir }) {
      const rebirth = JSON.parse(readFileSync('config/rebirth.json', 'utf8'));
      writeFileSync(`${dir}/config/rebirth.json`, JSON.stringify({ ...rebirth, enabled: true }, null, 2));
    },
  };
}

// 빌드 결과의 config/server.json만 '서버 끔'으로 덮는다(레포 파일은 그대로) - 스테이징, itch(docs/itch.md).
function serverOffFiles(doc) {
  return {
    name: 'server-off',
    apply: 'build',
    writeBundle({ dir }) {
      writeFileSync(`${dir}/config/server.json`, JSON.stringify({ _doc: doc, enabled: false, url: '', anonKey: '', googleWebClientId: '', features: {} }, null, 2));
    },
  };
}

function stagingFiles() {
  return {
    name: 'staging-files',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'div', attrs: { style: 'position:fixed;left:4px;bottom:4px;z-index:9999;pointer-events:none;font:bold 11px monospace;color:#fff;background:#c0392b;padding:2px 6px;border-radius:3px;opacity:.85' }, children: 'STAGING', injectTo: 'body' },
    ],
  };
}

export default defineConfig(({ mode, command }) => {
  const PLATFORM = process.env.PLATFORM || (PLATFORMS.includes(mode) ? mode : 'web');
  if (!PLATFORMS.includes(PLATFORM)) throw new Error(`PLATFORM must be one of ${PLATFORMS.join('|')}`);
  return {
  base: './', // 토스 .ait / Capacitor는 하위 경로·file 스킴에서 열리므로 상대 경로.
  publicDir: false,
  // __NOTIFY_TEST__ = 알림 테스트 버튼(src/notify/devTest.js): vite dev, 또는 NOTIFY_TEST=1로 만든 기기 확인용 빌드만. 릴리스 번들엔 코드째 없다.
  // __STAGING__ = vite build --mode staging(웹 빌드 + 개발 패널, src/platform/index.js).
  define: { __PLATFORM__: JSON.stringify(PLATFORM), __NOTIFY_TEST__: JSON.stringify(command === 'serve' || process.env.NOTIFY_TEST === '1'), __STAGING__: JSON.stringify(mode === 'staging'), __DIAG__: JSON.stringify(process.env.DIAG === '1') },
  build: { outDir: mode === 'staging' ? 'dist-staging' : PLATFORM === 'onestore-web' ? 'dist-onestore-web' : PLATFORM === 'itch' ? 'dist-itch' : PLATFORM === 'desktop' ? 'dist-desktop' : 'dist', emptyOutDir: true, assetsDir: '_app' }, // 게임 assets/와 섞이지 않게.
  plugins: [copyRuntimeFiles(PLATFORM), PLATFORM === 'web' && webManifestLink(), PLATFORM === 'onestore-web' && onestoreSdkScript(), mode === 'staging' && stagingFiles(), mode === 'staging' && serverOffFiles('스테이징 빌드 - 서버 끔(로컬 저장만)'),
    PLATFORM === 'itch' && serverOffFiles('itch 빌드 - 서버 끔(로컬 저장만, docs/itch.md)'),
    (mode === 'staging' || process.env.REBIRTH === '1') && rebirthOnFiles()],
  };
});
