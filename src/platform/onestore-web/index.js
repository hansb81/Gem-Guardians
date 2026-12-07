// 원스토어 웹게임 어댑터(docs/onestore-web.md §3·§4). 원스토어 앱이 이 페이지를 iframe으로 띄우고 Web SDK로만 통신한다.
// web 어댑터(저장소·세션·기기 ID·업데이트=새로고침)를 그대로 쓰고 생명주기·뒤로가기·안전영역·로딩·링크만 바꾼다.
// 결제·광고(§5·§7)는 다음 단계 - 지금은 vite dev에서만 가짜(src/platform/dev), 프로덕션은 기본값(결제 unsupported, 광고 shown:false).
import { createPlatform } from '../interface.js';
import web from '../web/index.js';
import cfg from '../../../config/platform.onestore-web.json' with { type: 'json' };

const PROD = !!import.meta.env?.PROD;
const pauseCbs = [];
const resumeCbs = [];
const exitCbs = [];
let backCb = null;
let sdk = null;
let started = false;
let lastPct = -1;
let safe = { top: 0, right: 0, bottom: 0, left: 0 };

const fire = (list) => list.forEach((cb) => {
  try {
    cb();
  } catch (e) {
    console.error('[onestore-web]', e);
  }
});

// SDK를 못 쓰는 환경 - 게임을 시작하지 않고 안내만(init이 끝나지 않는다).
function blockScreen(ko, en) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#0d0a10;color:#eee;display:flex;align-items:center;justify-content:center;'
    + 'text-align:center;padding:24px;font:16px/1.6 sans-serif;white-space:pre-line';
  el.textContent = /^ko/i.test(navigator.language) ? ko : en;
  document.body.appendChild(el);
  return new Promise(() => {});
}

// 이벤트는 initializeAsync 전에 등록해야 한다(문서). exit = 0.5초 안 동기 저장: exit 콜백(CloudSave.flushKeepalive - keepalive fetch로
// 서버 업로드, 64KB 넘으면 못 보냄) -> pause 콜백(boot.js·main.js의 storage.flush - web storage는 localStorage를 부르는 순간 동기로 쓴다).
const closing = () => {
  fire(exitCbs);
  fire(pauseCbs);
};
function register(s) {
  s.on('pause', () => fire(pauseCbs)); // reason background·ad·payment 모두 같게
  s.on('resume', () => fire(resumeCbs));
  s.on('exit', closing);
  // 200ms 안에 동기로. 게임이 실제로 처리했을 때만 true. 최상위(caps.exit false라 게임 핸들러가 처리 안 함) = false -> 앱 종료 팝업.
  // 처리 못 함·아직 핸들러 없음(로딩 중)·예외 = false -> 앱이 자기 종료 확인 팝업을 띄운다(아무 반응 없는 뒤로가기 방지).
  s.onBackPressed(() => {
    try {
      return backCb?.() === true;
    } catch (e) {
      console.error('[onestore-web] back', e);
      return false;
    }
  });
}

// 두 번째 시도까지 실패(e.reason timeout 등)면 오류 화면. 미지원 환경은 { err } 로 resolve된다.
async function initSdk(s) {
  try {
    return await s.initializeAsync();
  } catch (e) {
    console.warn('[onestore-web] initializeAsync 재시도', e?.reason, e?.message);
    return s.initializeAsync();
  }
}

const adapter = createPlatform({
  ...web,
  id: 'onestore-web',
  caps: {
    ...web.caps,
    iap: true,
    ads: true,
    rewarded: true,
    banner: false,
    popupBanner: false,
    storeLinks: null,
    externalLinks: false,
    deeplink: true,
    login: [],
    notifications: false,
    haptics: false,
    backButton: true,
    // 최상위 뒤로가기의 종료 확인은 원스토어 앱이 한다(onBackPressed false -> 앱 종료 팝업 -> exit 이벤트에서 저장).
    // 게임 팝업 + sdk.quit()은 쓰지 않는다: SDK 1.2.0 quit()은 페이지당 한 번만 되고(두 번째부터 무시) 브릿지를 닫는다 -
    // 앱의 "홈 화면 바로가기 추가"에서 취소하면 게임은 남는데 다시 종료할 수 없었다.
    exit: false,
  },
  auth: { providers: [], redirect: false, getIdToken: async () => ({ ok: false, reason: 'unavailable' }) },
  async init() {
    let create = window.__onestoreCreateSDK; // index.html 최상위 스크립트(vite.config.js onestoreSdkScript)
    let info = null;
    try {
      if (create) {
        sdk = create();
        register(sdk);
        info = await initSdk(sdk);
      }
    } catch (e) {
      console.error('[onestore-web] init', e);
      return blockScreen('원스토어 연결에 실패했어요.\n앱을 다시 실행해 주세요.', 'Could not connect to ONE store.\nPlease restart the app.');
    }
    if (!create || info?.err) {
      if (PROD) return blockScreen('원스토어 앱에서 실행해 주세요.', 'Please run this game in the ONE store app.');
      const { createFakeSdk } = await import('./fakeSdk.js');
      sdk = createFakeSdk();
      register(sdk);
      info = await sdk.initializeAsync();
    }
    if (info.safeArea) safe = info.safeArea;
    // 결제·광고는 기능별로(콘솔 검증기처럼 앱이 아닌 호스트는 안 줄 수 있다). 가짜 SDK엔 isSupported가 없다 = 켬.
    const rewarded = sdk.ads?.isSupported?.('rewarded') ?? true;
    // features.iap = 현금 판매 스위치(config/platform.onestore-web.json) - 끄면 현금 상품·미지급 복구 버튼이 상점에서 사라진다.
    const iapOn = cfg.features?.iap !== false && (sdk.iap?.isSupported?.('purchase') ?? true);
    adapter.caps = { ...adapter.caps, ads: rewarded, rewarded, iap: iapOn };
    // 결제(§5): 실제 SDK면 provider(서버 확인·복구). 상점 "구매 내역 복원" 자리 = "아이템이 안 들어왔어요"(restore = 미확인 목록 scan).
    const call = (name, body) => import('../../net/api.js').then((m) => m.call(name, body)); // net은 platform을 import - 늦게 불러 순환 피함
    if (sdk.iap && iapOn) {
      const { default: onestoreWebIap } = await import('./iap.js');
      const p = onestoreWebIap({ sdk, platform: adapter, call });
      adapter.iap = { ...adapter.iap, ...p.iap };
      adapter.caps.restore = true;
      resumeCbs.push(p.onResume);
    }
    // 보상형 광고(§7): 실제 SDK + 리워드 지원일 때만. 가짜 SDK(vite dev)는 아래 dev 가짜 광고(?adfail=1 못 띄움, ?adclose=1 닫음).
    if (sdk.ads && rewarded) {
      const { default: onestoreWebAds } = await import('./ads.js');
      const a = onestoreWebAds({ sdk, call });
      adapter.ads = { ...adapter.ads, showRewarded: a.showRewarded };
      a.preload();
    }
    adapter.locales = [info.userLanguage, info.locale].filter(Boolean);
    adapter.ringerSilent = info.ringerSilent === true;
    adapter.playerId = info.playerId ?? null;
    if (!PROD && !sdk.iap) { // 가짜 SDK(vite dev, 앱 밖) - 결제·광고 가짜
      const { fakeRewarded } = await import('../dev/index.js');
      adapter.dev = true;
      adapter.ads = { ...adapter.ads, showRewarded: fakeRewarded };
      adapter.iap = {
        ...adapter.iap,
        purchase: async (productKey, onGrant) => {
          const orderId = `dev-${Date.now()}`;
          return { ok: !!(await onGrant(productKey, orderId)), productKey, orderId };
        },
      };
    }
  },
  identity: {
    ...web.identity,
    // hello의 onestorePlayerId(src/net/api.js) - 게임별 가명 ID. 서버는 클라이언트가 보낸 값을 그대로 믿는다(§6 v1 수용).
    getAnonymousKey: async () => adapter.playerId,
  },
  lifecycle: {
    onPause: (cb) => {
      pauseCbs.push(cb);
      window.addEventListener('pagehide', () => cb()); // SDK 이벤트 없이 페이지가 내려갈 때도 저장
    },
    onResume: (cb) => resumeCbs.push(cb),
    onBack: (cb) => (backCb = cb),
    onExit: (cb) => exitCbs.push(cb),
    // 게임 종료 확인 팝업의 "종료" - quit은 exit 이벤트를 안 보내므로 먼저 저장.
    exit: () => {
      closing();
      sdk?.quit();
    },
  },
  layout: {
    // SDK safeArea(px)와 iframe 안의 env() 중 큰 값.
    getInsets: () => {
      const e = web.layout.getInsets();
      return { top: Math.max(e.top, safe.top || 0), right: Math.max(e.right, safe.right || 0), bottom: Math.max(e.bottom, safe.bottom || 0), left: Math.max(e.left, safe.left || 0) };
    },
  },
  loading: {
    progress: (ratio) => {
      const pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
      if (pct !== lastPct) sdk?.setLoadingProgress((lastPct = pct)); // 에셋마다 오므로 바뀔 때만
    },
    ready: () => {
      if (started || !sdk) return;
      started = true;
      sdk.setLoadingProgress(100);
      sdk.startGameAsync().catch((e) => console.error('[onestore-web] startGameAsync', e?.reason, e?.message));
    },
  },
  // 약관·환불 "전문 보기" - 허용 도메인이 공개돼 있지 않아 실패할 수 있다. 실패해도 게임 안 팝업(요약 + 주소)이 그대로 떠 있다.
  links: {
    open: (url) => {
      sdk?.openDeeplink(url).catch((e) => console.warn('[onestore-web] openDeeplink', e?.reason));
      return true;
    },
    openStore: () => {},
  },
});

export default adapter;
