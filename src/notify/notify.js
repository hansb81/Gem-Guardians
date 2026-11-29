// 로컬 알림 흐름(docs/notifications.md §3~6): 동의 저장, 뒤로 갈 때 예약 / 앞으로 올 때 취소, 알림 탭 이동, 안내·재확인 팝업 차례.
// 계산은 plan.js(순수), 화면은 mainMenuScreen(pushAsk·pushRecheck·pushAdConfirm 팝업, 설정 알림 줄), 이동은 main.js(env.route).
// caps.notifications=false(웹·토스)면 setup이 아무것도 안 하고 설정 줄도 숨는다.
import { platform } from '../platform/index.js';
import { storage } from '../platform/storage.js';
import { net } from '../net/api.js';
import { kstDate } from '../core/kst.js';
import { getLocale, t } from '../config/i18n.js';
import { planNotifications } from './plan.js';

const KEY = 'push'; // 기기 설정(클라우드 세이브 아님 - 동의는 기기마다)
const RECHECK_MS = 2 * 365 * 24 * 3600e3; // 2년마다 동의 여부 확인(정보통신망법 §50 ⑧)
const DEFAULTS = { chosen: false, info: true, ad: false, adAt: null, askedAt: null, askedPassAt: null, lastRecheckAt: null };
// 알림 테스트 버튼(dev·NOTIFY_TEST 빌드만) - vite define, 릴리스 빌드는 false라 devTest.js가 번들에서 빠진다.
// eslint-disable-next-line no-undef
const NOTIFY_TEST = typeof __NOTIFY_TEST__ !== 'undefined' && __NOTIFY_TEST__;

export const nowMs = () => Date.now() + (net.clockSkew || 0);
export const dateText = (ms) => kstDate(ms).replaceAll('-', '.');

export const notify = {
  on: false, // caps.notifications
  perm: 'prompt', // 마지막으로 읽은 권한
  prefs: { ...DEFAULTS },
  route: null, // 탭으로 연 알림의 이동 대상(메뉴에서 소비)
  askKind: null, // 'first' | 'pass' - 띄울 안내 팝업
  passBought: false,
  recheckDone: false,
  env: null,

  // env = { state(): plan 입력, toast(text) }
  setup(env) {
    this.env = env;
    this.on = !!platform.caps.notifications;
    if (!this.on) return;
    this.prefs = { ...DEFAULTS, ...storage.load(KEY) };
    this._syncNet();
    const refreshPerm = () => platform.notifications.getPermission().then((p) => (this.perm = p));
    // 게임 중에는 알림이 안 뜨게: 시작·복귀 때 우리 예약을 전부 지우고, 뒤로 갈 때 지금 상태로 다시 예약한다.
    platform.notifications.cancelAll();
    refreshPerm();
    platform.lifecycle.onResume(() => {
      platform.notifications.cancelAll();
      refreshPerm(); // [설정 열기]에서 돌아옴
    });
    platform.lifecycle.onPause(() => this.scheduleNow());
    platform.notifications.onTap((route) => (this.route = route));
    if (NOTIFY_TEST) import('./devTest.js').then((m) => m.mountNotifyTest(env));
  },

  async scheduleNow() {
    // 권한은 시작·복귀·요청 때 읽어 둔 값(뒤로 가는 순간 브리지 왕복을 줄인다 - 휴대폰 설정에서 바꾸면 복귀 때 다시 읽음).
    if (!this.on || this.perm !== 'granted') return;
    const list = planNotifications({ ...this.env.state(), locale: getLocale() }, nowMs(), this.prefs);
    await platform.notifications.cancelAll();
    await platform.notifications.schedule(list);
  },

  _save() {
    storage.save(KEY, this.prefs);
    this._syncNet();
  },
  _syncNet() {
    // 이용자가 직접 정한 뒤에만 서버에 남긴다(개인정보처리방침 1번) - 기본값은 동의 기록이 아니다.
    const { chosen, info, ad, adAt } = this.prefs;
    net.push = chosen ? { info, ad, adAt } : null;
  },

  // 광고성 동의·철회 - 바뀌면 처리 결과 토스트(전송자·날짜·내용, 정보통신망법 §50 ⑦).
  setAd(on) {
    if (this.prefs.ad === on) return;
    const now = nowMs();
    this.prefs.chosen = true;
    this.prefs.ad = on;
    this.prefs.adAt = on ? new Date(now).toISOString() : null;
    if (on) this.prefs.lastRecheckAt = null;
    this._save();
    this.env?.toast(t(on ? 'notify.toastOn' : 'notify.toastOff', { date: dateText(now) }));
  },
  setInfo(on) {
    this.prefs.chosen = true;
    this.prefs.info = on;
    this._save();
  },

  // 메뉴 차례(main.js tick, 메뉴에 다른 팝업이 없을 때): 띄울 팝업 id | null.
  // 2년 재확인 > 첫 안내(튜토리얼 끝 + 출석 받음) > 패스 구매 뒤 두 번째 안내.
  nextPopup({ tutorialDone, attClaimed }) {
    if (!this.on) return null;
    const p = this.prefs;
    if (!this.recheckDone && p.ad && p.adAt) {
      this.recheckDone = true; // 시작 때 1번
      const since = Math.max(Date.parse(p.adAt), p.lastRecheckAt ? Date.parse(p.lastRecheckAt) : 0);
      if (nowMs() - since >= RECHECK_MS) return 'pushRecheck';
    }
    if (!tutorialDone) return null;
    if (!p.askedAt && attClaimed) {
      this.askKind = 'first';
      return 'pushAsk';
    }
    if (this.passBought && !p.askedPassAt && this.perm !== 'granted') {
      this.passBought = false;
      this.askKind = 'pass';
      return 'pushAsk';
    }
    return null;
  },

  // 안내 팝업 버튼. ok = [알림 받기], adChecked = 광고성 체크박스.
  async answerAsk(ok, adChecked) {
    const now = new Date(nowMs()).toISOString();
    if (this.askKind === 'pass') this.prefs.askedPassAt = now;
    else this.prefs.askedAt = now;
    this._save();
    if (!ok) return;
    this.perm = await platform.notifications.requestPermission();
    if (this.perm === 'granted') {
      this.setInfo(true);
      if (adChecked) this.setAd(true);
    }
  },

  // 2년 재확인: keep = [유지](X·뒤로가기도 유지 - 법상 의무는 '알림').
  answerRecheck(keep) {
    if (keep) {
      this.prefs.lastRecheckAt = new Date(nowMs()).toISOString();
      this._save();
    } else this.setAd(false);
  },

  // 설정에서 토글을 켤 때 권한이 없으면: 시스템 창을 띄울 수 있으면 띄우고, 막혔으면 앱 알림 설정 화면.
  async ensurePermission() {
    if (this.perm === 'granted') return;
    if (this.perm === 'prompt') this.perm = await platform.notifications.requestPermission();
    else platform.notifications.openSettings();
  },

  takeRoute() {
    const r = this.route;
    this.route = null;
    return r;
  },
};
