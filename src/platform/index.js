// 마켓 어댑터 하나만 골라 쓰는 입구. 게임 코드는 여기 platform만 부른다.
// initPlatform()이 끝나기 전에는 interface.js의 no-op 기본값이다(호출부는 항상 platform.xxx로 그때그때 읽는다).
import { defaultPlatform } from './interface.js';

// Vite define(vite.config.js). Vite 없이 열면(serve.py, node 테스트) 정의가 없으므로 web.
// eslint-disable-next-line no-undef
export const PLATFORM_ID = typeof __PLATFORM__ === 'undefined' ? 'web' : __PLATFORM__;

// 개발 기능(?dev=1 가짜 결제·개발 패널, ?sfxtest)은 vite dev·serve.py에서만 - 프로덕션 번들(vite build)은 URL로 못 켠다.
export const DEV_ALLOWED = !import.meta.env?.PROD;
// 스테이징 웹 빌드(vite --mode staging)는 개발 패널을 항상 켠다. DEV_ALLOWED는 false 그대로라 가짜 결제·?jitter 같은 개발 서버 기능은 없다.
// eslint-disable-next-line no-undef
export const STAGING = typeof __STAGING__ !== 'undefined' && __STAGING__;
export const DEV_MODE = STAGING || (DEV_ALLOWED && typeof location !== 'undefined' && new URLSearchParams(location.search).get('dev') === '1');

/** @type {import('./interface.js').Platform} */
export const platform = defaultPlatform();

// 빌드 타임 상수 비교라 번들러가 다른 마켓 분기(SDK import)를 통째로 버린다.
function loadAdapter() {
  if (PLATFORM_ID === 'toss') return import('./toss/index.js');
  if (PLATFORM_ID === 'itch') return import('./itch/index.js');
  if (PLATFORM_ID === 'onestore-web') return import('./onestore-web/index.js'); // 가짜 결제·광고는 어댑터 안에서(vite dev만)
  // onestore = Android Capacitor 어댑터 그대로, 결제 provider만 원스토어(capacitor/iap/onestore.js).
  if (PLATFORM_ID === 'desktop') return import('./desktop/index.js'); // Electron(desktop/) - docs/desktop.md
  if (PLATFORM_ID === 'android' || PLATFORM_ID === 'onestore' || PLATFORM_ID === 'ios') return import('./capacitor/index.js');
  return import('./web/index.js');
}

// 이미지 주소. itch 빌드만 에셋이 묶음 파일 안에 있어(itch/packs.js) Image.src가 직접 못 받는다 - blob URL로 바꾼다.
// Image는 fetch를 안 타서 필요하다(fetch는 packs.js가 감싼다). 다른 빌드는 path 그대로.
export function resolveAssetUrl(path) {
  if (PLATFORM_ID === 'itch') return import('./itch/packs.js').then((m) => m.assetUrl(path));
  return Promise.resolve(path);
}

let ready = null;
export function initPlatform({ dev = false } = {}) {
  ready ??= loadAdapter().then(async ({ default: adapter }) => {
    let p = adapter;
    // 가짜 결제는 웹 빌드에서만 - 실제 결제가 있는 마켓 빌드에서 ?dev=1로 공짜 지급이 열리면 안 된다.
    if (dev && DEV_ALLOWED && PLATFORM_ID === 'web') p = (await import('./dev/index.js')).withDev(p);
    await p.init();
    Object.assign(platform, p);
  });
  return ready;
}
