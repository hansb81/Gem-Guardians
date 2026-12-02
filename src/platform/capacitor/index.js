// Android/iOS(Capacitor) 공통 어댑터 - docs/platforms.md 2-1·3-3·3-4·14. 차이는 Capacitor.getPlatform(), 원스토어 빌드는 결제만 다르다.
// 설정(광고 id·기능 스위치)은 config/platform.android.json(onestore 빌드도) / platform.ios.json. 플러그인 호출은 try/catch - 실패하면
// 그 기능만 caps에서 꺼진다.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { AdMob, AdmobConsentStatus, BannerAdPosition, BannerAdSize, BannerAdPluginEvents, RewardAdPluginEvents } from '@capacitor-community/admob';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { LocalNotifications } from '@capacitor/local-notifications';
import { NOTIFY_ID_MIN, NOTIFY_ID_MAX } from '../../notify/plan.js';
import { t } from '../../config/i18n.js';
import web from '../web/index.js';
import { readPlayUpdate } from './playUpdate.js';
import androidCfg from '../../../config/platform.android.json';
import iosCfg from '../../../config/platform.ios.json';

const isAndroid = Capacitor.getPlatform() === 'android';
const cfg = isAndroid ? androidCfg : iosCfg;
const ad = cfg.admob;
const warn = (what, e) => console.warn(`[capacitor] ${what}`, e);
// 결제 provider(docs/platforms.md §14-3): onestore 빌드 = 원스토어 SDK(자체 플러그인), 그 밖 = RevenueCat(Play·App Store).
// 빌드 타임 상수라 번들러가 안 쓰는 쪽(과 그 SDK JS)을 버린다.
// eslint-disable-next-line no-undef
const isOneStore = __PLATFORM__ === 'onestore';
// Play 빌드만 true - 빌드 타임 상수라 원스토어·iOS 번들에는 인앱 리뷰 JS와 Play 주소가 남지 않는다.
// eslint-disable-next-line no-undef
const isPlay = __PLATFORM__ === 'android';
const PLAY_ID = 'com.teamsdb.gemguardians';
const iapModule = isOneStore ? import('./iap/onestore.js') : import('./iap/play.js');
// 새 버전 안내(docs/app-update.md §3). Play 인앱 업데이트는 Play 빌드만, 원스토어 상품ID는 원스토어 빌드만 번들에 들어간다.
const appUpdateModule = isPlay ? import('@capawesome/capacitor-app-update') : null;
const onestoreId = isOneStore ? import('../../../config/platform.onestore.json').then((m) => m.default.onestore?.productId ?? '') : Promise.resolve('');
let updateReadyCb = null;
let updateListening = false;

// 마켓 앱 주소를 열고, 1.5초 안에 화면이 안 넘어가면(마켓 앱 없음 - Capacitor가 실패를 삼킨다) 웹 주소로.
function openWithFallback(appUrl, webUrl) {
  let left = false;
  const onHide = () => (left ||= document.hidden);
  document.addEventListener('visibilitychange', onHide);
  web.links.open(appUrl);
  setTimeout(() => {
    document.removeEventListener('visibilitychange', onHide);
    if (!left && !document.hidden) web.links.open(webUrl);
  }, 1500);
}

// 적응형 배너(앵커) 높이 추정 - 폭/6.4, 50~90 그리고 화면 높이 15% 이하(Google 적응형 배너 규칙).
// shortcut: 실제 높이는 SizeChanged로 오지만, 자리(배율)는 이 추정으로 미리 고정한다 - 차이가 크면 실기기에서 보정.
const slotHeight = () => Math.round(Math.max(50, Math.min(90, window.innerWidth / 6.4, window.innerHeight * 0.15)));

// Google 로그인(계정 연결) 도우미.
let googleInitFor = null;
const randomNonce = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256Hex(s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// 플러그인 거절: 취소 = code USER_CANCELLED. Google Play 서비스·Google 계정 없음 = unavailable(원스토어 단말 등, docs/auth.md §10-4).
function googleFailReason(e) {
  if (e?.code === 'USER_CANCELLED' || /cancel/i.test(e?.message ?? '')) return 'cancel';
  if (/NoCredential|ProviderConfiguration|play services|no google account|unavailable/i.test(`${e?.message ?? ''} ${e?.code ?? ''}`)) return 'unavailable';
  return 'error';
}

const pauseCbs = [];
const resumeCbs = [];
const backCbs = [];
let bannerState = 'none'; // 'none' | 'shown' | 'hidden'
let bannerActual = 0;
// 이벤트 팝업 배너(docs/ads.md 3장) - 하단 배너 상태와 따로. 플러그인은 배너 1개(mAdView)만 지원해서 features.banner가
// 켜지면 caps.popupBanner를 끈다. show/hide는 순서대로(remove가 끝나기 전에 show가 끼면 엉킨다).
let popupBannerOn = false;
let popupChain = Promise.resolve();
const queuePopup = (fn) => (popupChain = popupChain.then(fn).catch((e) => warn('popupBanner', e)));

// 보상형 미리 불러오기(docs/ads.md 2장) - AdMob 준비 직후 1개, show 후 다음 것. true = 불러옴, false = 실패.
let rewardLoad = null;
function prepareRewarded(adId = ad.rewarded) {
  rewardLoad = AdMob.prepareRewardVideoAd({ adId, isTesting: ad.testing }).then(
    () => true,
    (e) => {
      warn('rewarded load', e);
      return false;
    }
  );
  return rewardLoad;
}
const REWARD_SAFETY_MS = 90000; // Dismissed가 끝내 안 오는 경우 대비.

// 리스너 기준 결과: Rewarded = 플래그만, Dismissed/FailedToShow = 그 플래그로 끝. showRewardVideoAd는 보상을 받았을 때만
// resolve하고 중간에 닫으면 끝나지 않는다(플러그인 Android 소스) - 반환값은 안 믿는다. 리스너는 매번 제거.
async function showLoadedRewarded() {
  let rewarded = false;
  let finish;
  const result = new Promise((resolve) => (finish = resolve));
  const handles = await Promise.all([
    AdMob.addListener(RewardAdPluginEvents.Rewarded, () => (rewarded = true)),
    AdMob.addListener(RewardAdPluginEvents.Dismissed, () => finish(true)),
    AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => finish(false)),
  ]);
  const timer = setTimeout(() => finish(true), REWARD_SAFETY_MS);
  AdMob.showRewardVideoAd().catch((e) => {
    warn('rewarded show', e);
    finish(false);
  });
  const shown = await result;
  clearTimeout(timer);
  handles.forEach((h) => h.remove());
  return { shown, rewarded };
}

// 로컬 알림(docs/notifications.md §7). Android만(iOS는 App Store 단계). 앱 알림 설정 화면 = 자체 플러그인(MainActivity NotifySettingsPlugin).
const NotifySettings = registerPlugin('NotifySettings');
const ourIds = (list) => list.filter((n) => n.id >= NOTIFY_ID_MIN && n.id <= NOTIFY_ID_MAX).map((n) => ({ id: n.id }));
const permOf = (p) => (p?.display === 'granted' ? 'granted' : p?.display === 'denied' ? 'denied' : 'prompt'); // prompt-with-rationale = 다시 물을 수 있음
// 채널 이름은 언어를 따라가게 예약할 때마다 다시 만든다(같은 id면 이름만 갱신, 사용자가 바꾼 소리·중요도는 유지). 중요도 3 = 기본(소리 O, 팝업 X).
const ensureChannels = () =>
  Promise.all(['rewards', 'events'].map((id) => LocalNotifications.createChannel({ id, name: t(`notify.channel.${id}`), importance: 3, visibility: 1 })));
let tapCb = null;
let tapPending = null; // 앱이 알림 탭으로 열렸는데 게임이 아직 onTap을 안 붙였을 때

const HAPTIC = {
  light: () => Haptics.impact({ style: ImpactStyle.Light }),
  medium: () => Haptics.impact({ style: ImpactStyle.Medium }),
  heavy: () => Haptics.impact({ style: ImpactStyle.Heavy }),
  success: () => Haptics.notification({ type: NotificationType.Success }),
  error: () => Haptics.notification({ type: NotificationType.Error }),
};

// 광고 동의: UMP(필요한 지역이면 폼) -> iOS는 ATT 요청 -> 초기화. 실패해도 게임은 계속(광고만 꺼짐).
async function initAds() {
  // 동의 단계 실패(예: AdMob에 GDPR 메시지 미설정 "Publisher misconfiguration")로 초기화까지 막히면 광고가 전부 안 나온다 - 경고만 남기고 진행.
  try {
    const consent = await AdMob.requestConsentInfo();
    if (consent.isConsentFormAvailable && consent.status === AdmobConsentStatus.REQUIRED) await AdMob.showConsentForm();
  } catch (e) {
    warn('consent', e);
  }
  if (!isAndroid) {
    const { status } = await AdMob.trackingAuthorizationStatus();
    if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
  }
  // 실광고 id여도 testDevices에 등록된 폰은 테스트 광고만 받는다(본인 클릭 = 무효 트래픽 방지). id는 logcat "Use RequestConfiguration...setTestDeviceIds"에서.
  const devices = ad.testDevices || [];
  await AdMob.initialize({ initializeForTesting: devices.length > 0, testingDevices: devices });
  AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
    bannerActual = size.height;
  });
}

const platform = {
  ...web,
  id: isOneStore ? 'onestore' : isAndroid ? 'android' : 'ios',
  adTesting: !!ad.testing,
  caps: {
    ...web.caps,
    iap: false, // 결제 provider init이 켠다(RevenueCat: revenuecat.apiKey + features.iap, 원스토어: platform.onestore.json).
    ads: false,
    banner: false,
    popupBanner: false,
    rewarded: false,
    leaderboard: false,
    haptics: !!cfg.features.haptics,
    coupon: cfg.features.coupon !== false, // 쿠폰 입력(docs/coupon.md §7) - iOS는 platform.ios.json에서 끔
    externalLinks: true,
    backButton: isAndroid,
    // iOS는 앱이 스스로 끄는 걸 애플이 권하지 않는다 - 종료 확인 모달(종료 버튼)을 안 띄운다.
    exit: isAndroid,
    restore: false, // iOS + 결제 켜짐이면 init에서 켠다(상점 "구매 내역 복원").
    autoRestore: false, // Android + 결제 켜짐이면 init에서 켠다(Play는 로그인 팝업 없이 구매 기록을 읽을 수 있다).
    // 평가하기·업데이트 안내 링크는 자기 마켓으로만(원스토어 심사: 다른 마켓 링크 금지).
    inAppReview: isPlay,
    storeLinks: isOneStore ? 'onestore' : isAndroid ? 'play' : 'appstore',
    // 계정 연결(docs/auth.md §2-1): Android(Play·원스토어) Google. iOS는 L4(Apple 필수)에서 ['apple','google'].
    login: isAndroid ? ['google'] : [],
    notifications: isAndroid,
  },

  // 기기 Google 로그인 창(Credential Manager) -> ID 토큰. Supabase에는 raw nonce, Google에는 그 sha256(hex)을 준다.
  // scopes는 안 넘긴다: 기본 BridgeActivity에서 scopes를 주면 플러그인이 거절한다(email·profile은 기본 포함).
  auth: {
    providers: isAndroid ? ['google'] : [],
    redirect: false,
    async getIdToken(provider, { webClientId } = {}) {
      if (provider !== 'google' || !isAndroid || !webClientId) return { ok: false, reason: 'unavailable' };
      try {
        if (googleInitFor !== webClientId) {
          await SocialLogin.initialize({ google: { webClientId } });
          googleInitFor = webClientId;
        }
        const nonce = randomNonce();
        const res = await SocialLogin.login({ provider: 'google', options: { nonce: await sha256Hex(nonce) } });
        const idToken = res?.result?.idToken;
        if (!idToken) return { ok: false, reason: 'error' };
        return { ok: true, idToken, nonce, accessToken: res.result.accessToken?.token };
      } catch (e) {
        warn('google login', e);
        return { ok: false, reason: googleFailReason(e) };
      }
    },
  },

  async init() {
    if (isAndroid) {
      // retain=true 이벤트라 늦게 붙여도 앱을 연 탭이 온다. 게임 콜백이 붙기 전이면 한 개 들고 있는다.
      LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
        const route = notification?.extra?.route ?? 'menu';
        if (tapCb) tapCb(route);
        else tapPending = route;
      }).catch((e) => warn('notify listener', e));
    }
    App.addListener('appStateChange', ({ isActive }) => (isActive ? resumeCbs : pauseCbs).forEach((cb) => cb()));
    // 게임이 처리 안 한 뒤로가기(타이틀 등) = 앱 종료(안드로이드 기본 동작과 같게).
    if (isAndroid) App.addListener('backButton', () => backCbs.some((cb) => cb()) || App.exitApp());
    const { default: makeIap } = await iapModule;
    const provider = makeIap({ platform: this, cfg, isAndroid, warn });
    this.iap = provider.iap;
    await provider.init();
    // 동의 폼·ATT 팝업을 기다리면 타이틀이 늦게 뜬다 - 기다리지 않고, 끝나면 광고 caps를 켠다(배너 자리는 설정값으로 이미 비워 둠).
    const f = cfg.features;
    if (f.ads || f.banner || f.rewarded || f.popupBanner) {
      initAds()
        .then(() => {
          Object.assign(this.caps, { ads: !!f.ads, banner: !!f.banner, rewarded: !!f.rewarded, popupBanner: !!f.popupBanner && !f.banner });
          if (f.rewarded) prepareRewarded();
        })
        .catch((e) => warn('AdMob init', e));
    }
  },

  storage: {
    // get·set 오류는 삼키지 않는다 - 읽기 오류를 '없음'(null)으로 보면 세이브를 지우거나 기본값으로 덮는다(src/platform/storage.js).
    get: async (key) => (await Preferences.get({ key })).value,
    set: (key, value) => Preferences.set({ key, value }),
    remove: (key) => Preferences.remove({ key }).catch((e) => warn('Preferences.remove', e)),
  },

  // identity: web 그대로(로컬 UUID - Preferences가 아니라 WebView localStorage). TODO: Play Games / Game Center.

  iap: web.iap, // init에서 결제 provider(iap/play.js | iap/onestore.js)로 바뀐다.

  ads: {
    async showInterstitial() {
      if (!platform.caps.ads) return false;
      try {
        await AdMob.prepareInterstitial({ adId: ad.interstitial, isTesting: ad.testing });
        await AdMob.showInterstitial();
        return true;
      } catch (e) {
        warn('interstitial', e);
        return false;
      }
    },
    // 미리 불러 둔 것을 띄운다. 아직 불러오는 중이면 loadTimeoutMs까지 기다리고, 넘으면 shown:false(로딩은 계속 - 다음 번에 씀).
    async showRewarded(placement, { loadTimeoutMs = 8000 } = {}) {
      if (!platform.caps.rewarded) return { rewarded: false, shown: false };
      let timer;
      const timeout = new Promise((r) => (timer = setTimeout(() => r('timeout'), loadTimeoutMs)));
      // 위치 전용 단위(admob.rewardedBy)는 누를 때 불러온다. 플러그인이 보상형을 1개만 들고 있어서 진행 중인 기본 로드가 끝난 뒤에 덮어쓴다.
      // shortcut: 전용 단위가 타임아웃되면 늦게 온 그 광고가 다음 기본 위치에서 나갈 수 있다(수익 집계만 섞임), 위치가 늘면 단위별 로드 상태로 나눈다.
      const own = ad.rewardedBy?.[placement];
      const load = own ? Promise.resolve(rewardLoad).then(() => prepareRewarded(own)) : rewardLoad ?? prepareRewarded();
      const loaded = await Promise.race([load, timeout]);
      clearTimeout(timer);
      if (loaded !== true) {
        if (loaded === false) prepareRewarded(); // 실패(noFill 등)는 다시 요청, 타임아웃은 진행 중인 로드를 그대로 둔다.
        return { rewarded: false, shown: false };
      }
      rewardLoad = null;
      try {
        return await showLoadedRewarded();
      } catch (e) {
        warn('rewarded', e);
        return { rewarded: false, shown: false };
      } finally {
        prepareRewarded();
      }
    },
    // 게임이 비워 둔 하단 자리(#banner-slot, 높이 = getBannerSlotHeight) 위치에 띄운다.
    async showBanner() {
      if (!platform.caps.banner) return 0;
      try {
        if (bannerState === 'hidden') await AdMob.resumeBanner();
        else if (bannerState === 'none') {
          await AdMob.showBanner({
            adId: ad.banner,
            isTesting: ad.testing,
            adSize: BannerAdSize.ADAPTIVE_BANNER,
            position: BannerAdPosition.BOTTOM_CENTER,
            margin: web.layout.getInsets().bottom,
          });
        }
        bannerState = 'shown';
        return bannerActual || slotHeight();
      } catch (e) {
        warn('banner', e);
        return 0;
      }
    },
    hideBanner() {
      if (bannerState !== 'shown') return;
      bannerState = 'hidden';
      AdMob.hideBanner().catch((e) => warn('hideBanner', e));
    },
    getBannerSlotHeight: () => (cfg.features.banner ? slotHeight() : 0),
    // 이벤트 팝업 광고 칸. 위치를 바꾸려면 remove -> show(이미 있으면 showBanner는 광고만 다시 불러오고 위치는 무시).
    // margin 단위는 dp(= WebView CSS px, 플러그인이 x density). TOP_CENTER면 플러그인이 safe-area top을 더하므로 뺀다.
    showPopupBanner(rect) {
      if (!platform.caps.popupBanner) return;
      queuePopup(async () => {
        if (popupBannerOn) await AdMob.removeBanner();
        popupBannerOn = true;
        // 플러그인은 margin을 위·아래 여백에 둘 다 넣는다 -> 2*margin + 높이 > 화면이면 배너 높이가 0(안 보임).
        // 그래서 칸이 화면 아래 절반이면 BOTTOM 기준으로 띄워 margin을 작게 유지한다(실기기 확인 2026-11-10).
        const insets = web.layout.getInsets();
        const bottom = rect.y + rect.height / 2 > window.innerHeight / 2;
        await AdMob.showBanner({
          adId: ad.popupBanner,
          isTesting: ad.testing,
          adSize: BannerAdSize.BANNER,
          position: bottom ? BannerAdPosition.BOTTOM_CENTER : BannerAdPosition.TOP_CENTER,
          margin: Math.max(0, Math.round(bottom ? window.innerHeight - rect.y - rect.height - insets.bottom : rect.y - insets.top)),
        });
      });
    },
    hidePopupBanner() {
      queuePopup(async () => {
        if (!popupBannerOn) return;
        popupBannerOn = false;
        await AdMob.removeBanner();
      });
    },
  },

  // 창이 안 뜨거나(할당량·미지원) 실패해도 게임은 그대로 - API는 결과를 알려 주지 않는다.
  async requestReview() {
    if (!isPlay) return;
    try {
      const { InAppReview } = await import('@capacitor-community/in-app-review');
      await InAppReview.requestReview();
    } catch (e) {
      warn('requestReview', e);
    }
  },

  links: {
    ...web.links,
    // 자기 마켓 상품 페이지. Play = market:, 원스토어 = onestore: (상품ID가 비어 있으면 아무것도 안 함). iOS는 아직 없음.
    openStore() {
      if (isPlay) openWithFallback(`market://details?id=${PLAY_ID}`, `https://play.google.com/store/apps/details?id=${PLAY_ID}`);
      else if (isOneStore) {
        onestoreId.then((id) => id && openWithFallback(`onestore://common/product/${id}`, `https://m.onesto.re/${id}`));
      }
    },
  },

  // 새 버전 안내(docs/app-update.md §3). Play = 인앱 업데이트(단계 출시 중·Play 밖 설치면 받을 수 없음 -> 스토어 페이지),
  // 원스토어 = 상품 페이지(인앱 업데이트 API 없음), iOS = 아직 없음(서버 숫자 0 = 판정이 늘 none).
  update: {
    async check() {
      if (!isPlay) return { available: isOneStore };
      try {
        const mod = await appUpdateModule;
        const { available, downloaded } = readPlayUpdate(await mod.AppUpdate.getAppUpdateInfo(), mod);
        if (downloaded) updateReadyCb?.(); // 지난 실행에 다 받아 두고 [다시 시작]을 안 누름 - 메뉴에서 다시 묻는다
        return { available };
      } catch (e) {
        warn('update check', e);
        return { available: false };
      }
    },
    async start(mode) {
      if (isOneStore) {
        if (!(await onestoreId)) return false;
        platform.links.openStore();
        return true;
      }
      if (!isPlay) return false;
      try {
        const { AppUpdate, AppUpdateAvailability, FlexibleUpdateInstallStatus } = await appUpdateModule;
        const info = await AppUpdate.getAppUpdateInfo(); // start 전에 꼭 불러야 한다(플러그인 규칙)
        const can = info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE ||
          info.updateAvailability === AppUpdateAvailability.UPDATE_IN_PROGRESS;
        if (can && mode === 'immediate' && info.immediateUpdateAllowed) {
          await AppUpdate.performImmediateUpdate();
          return true;
        }
        if (can && mode === 'flexible' && info.flexibleUpdateAllowed) {
          if (!updateListening) {
            updateListening = true;
            await AppUpdate.addListener('onFlexibleUpdateStateChange', (st) => {
              if (st.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) updateReadyCb?.();
            });
          }
          await AppUpdate.startFlexibleUpdate();
          return true;
        }
      } catch (e) {
        warn('update start', e);
      }
      platform.links.openStore();
      return true;
    },
    onReady: (cb) => (updateReadyCb = cb),
    async complete() {
      if (!isPlay) return;
      try {
        await (await appUpdateModule).AppUpdate.completeFlexibleUpdate();
      } catch (e) {
        warn('update complete', e);
      }
    },
  },

  haptics: {
    impact(kind) {
      if (platform.caps.haptics) HAPTIC[kind]?.().catch(() => {});
    },
  },

  notifications: {
    isSupported: () => isAndroid,
    async getPermission() {
      if (!isAndroid) return 'denied';
      try {
        return permOf(await LocalNotifications.checkPermissions());
      } catch (e) {
        warn('notify perm', e);
        return 'denied';
      }
    },
    // 안드로이드 12 이하는 창 없이 바로 granted. 두 번 거부하면 시스템이 더 안 띄우고 denied.
    async requestPermission() {
      if (!isAndroid) return 'denied';
      try {
        return permOf(await LocalNotifications.requestPermissions());
      } catch (e) {
        warn('notify request', e);
        return 'denied';
      }
    },
    openSettings: () => (isAndroid ? NotifySettings.open().catch((e) => warn('notify settings', e)) : Promise.resolve()),
    // 정확한 알람 안 씀(isExactNotification:false -> AlarmManager.set, 몇 분 늦어도 됨). allowWhileIdle 끔.
    // 안드로이드 8.1 이하는 밤에 늦게 뜨는 광고성을 막을 수 없어(AdNightGuard는 9부터) 광고성을 예약하지 않는다.
    async schedule(all) {
      if (!isAndroid || !all.length) return;
      try {
        const { adGuard } = await NotifySettings.info();
        const list = adGuard ? all : all.filter((n) => n.channel !== 'events');
        if (!list.length) return;
        await ensureChannels();
        await LocalNotifications.schedule({
          notifications: list.map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            channelId: n.channel,
            schedule: { at: new Date(n.atMs), allowWhileIdle: false },
            isExactNotification: false,
            extra: { route: n.route, until: n.until },
          })),
        });
      } catch (e) {
        warn('notify schedule', e);
      }
    },
    // 예약된 것 + 알림창에 떠 있는 것 중 우리 id만.
    async cancelAll() {
      if (!isAndroid) return;
      try {
        const [pending, shown] = await Promise.all([LocalNotifications.getPending(), LocalNotifications.getDeliveredNotifications()]);
        const p = ourIds(pending.notifications ?? []);
        if (p.length) await LocalNotifications.cancel({ notifications: p });
        const d = (shown.notifications ?? []).filter((n) => n.id >= NOTIFY_ID_MIN && n.id <= NOTIFY_ID_MAX);
        if (d.length) await LocalNotifications.removeDeliveredNotifications({ notifications: d });
      } catch (e) {
        warn('notify cancel', e);
      }
    },
    onTap(cb) {
      tapCb = cb;
      if (tapPending) {
        const r = tapPending;
        tapPending = null;
        cb(r);
      }
    },
  },

  lifecycle: {
    onPause: (cb) => pauseCbs.push(cb),
    onResume: (cb) => resumeCbs.push(cb),
    onBack: (cb) => backCbs.push(cb),
    exit: () => (isAndroid ? App.exitApp() : undefined),
  },
};

export default platform;
