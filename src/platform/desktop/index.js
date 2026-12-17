// 데스크탑(Windows, Electron) 어댑터 - docs/desktop.md. 유료 1회 구매라 결제·광고 없음, 로그인은 D3(지금은 게스트 세이브만).
// web 어댑터(localStorage 저장소·세션·기기 ID·안전영역)를 그대로 쓰고 생명주기·종료·링크·업데이트만 바꾼다.
// ggDesktop = desktop/preload.cjs가 노출. 브라우저에서 --mode desktop으로 열면 없다 - 그때는 web 동작으로 폴백.
import { createPlatform } from '../interface.js';
import web from '../web/index.js';
import { isStrip, titleInset, stripLayout, setStripMode, setCollapsed, setExpanded, extraHitRects } from './shell.js';

const gg = globalThis.ggDesktop ?? null;

// Esc = 안드로이드 뒤로가기(게임의 backHandlers). 입력 칸(닉네임·쿠폰)에서는 입력만 끝낸다 - 안드로이드 뒤로가기가 키보드만 닫는 것과 같게.
const backCbs = [];
globalThis.addEventListener?.('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat || e.isComposing || isStrip()) return; // 스트립 모드 키보드는 전역 단축키만
  const el = e.target;
  if (el?.tagName === 'INPUT' || el?.tagName === 'TEXTAREA') {
    el.blur();
    return;
  }
  e.preventDefault();
  backCbs.some((cb) => cb() === true);
});

export default createPlatform({
  ...web,
  id: 'desktop',
  caps: {
    iap: false, ads: false, banner: false, rewarded: false, mineAds: false, leaderboard: false, externalLinks: true, haptics: false,
    popupBanner: false, backButton: true, exit: true, restore: false, autoRestore: false, inAppReview: false, storeLinks: null, coupon: true, login: [],
  },
  auth: { providers: [], redirect: false }, // web의 Google 리다이렉트를 끈다(D3에서 Google·Steam)
  lifecycle: {
    // 최소화·종료 직전(main.cjs before-quit)에 ggDesktop이 pause를 보낸다. visibilitychange와 겹쳐 두 번 올 수 있다(콜백은 여러 번 불려도 됨).
    onPause: (cb) => {
      web.lifecycle.onPause(cb);
      gg?.onPause(cb);
    },
    onResume: (cb) => {
      web.lifecycle.onResume(cb);
      gg?.onResume(cb);
    },
    onBack: (cb) => void backCbs.push(cb),
    exit: () => gg?.quit(),
  },
  // 세로 모드 제목줄(28px)은 위쪽 안전영역으로 - 게임 frame이 그 아래에 놓인다. strip() = 스트립 모드(게임 루프·그리기 멈춤, D2에서 규칙대로).
  layout: {
    getInsets: () => {
      const ins = web.layout.getInsets();
      return { ...ins, top: ins.top + titleInset() };
    },
    strip: isStrip,
    stripLayout,
    setStrip: setStripMode,
    setStripCollapsed: setCollapsed,
    setStripExpanded: setExpanded,
    stripHitRects: extraHitRects,
  },
  update: { check: async () => ({ available: false }) }, // Steam이 업데이트
  links: {
    open(url) {
      if (!/^https:\/\//i.test(url)) return false;
      return gg ? (gg.openExternal(url), true) : web.links.open(url);
    },
    openStore() {},
  },
});
