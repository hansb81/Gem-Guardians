// 보상형 광고 provider: 원스토어 웹 SDK(docs/onestore-web.md §7). SDK의 rewarded는 지급 근거가 아니다 - 원스토어가 서버 콜백
// (onestore-ad-callback)으로 보상을 알린다. 흐름: 서버 ad-request(한도 확인, requestId) -> showRewardedAsync({placementId, requestId}) ->
//   revive(이어하기) = rewarded면 바로 지급(흐름을 끊지 않음, 서버는 사후 확인만). 광산은 닫혀 있어(config/mine.json) 대상 아님.
//   shop(오늘의 무료) = 서버 ad-claim을 최대 10초 폴링 - 확인되면 지급, 시간 초과면 mailLater(서버가 2분 뒤 우편으로).
// 결과 { shown, rewarded, mailLater? } - 게임 규칙(src/game/ads.js)과 같은 모양: shown=false = 못 띄움, 중간에 닫음 = shown·!rewarded.
// 하루 한도·층당 1회·광고 제거 시 무료·경쟁 모드 없음은 기기 규칙 그대로(서버 한도는 확인된 것만 센다).
import cfg from '../../../config/platform.onestore-web.json' with { type: 'json' };

const POLL_MS = 10000;
const POLL_EVERY_MS = 1500;
const KINDS = new Set(['revive', 'shop']); // src/game/ads.js showRewarded placement = 서버 kind
const IMMEDIATE = new Set(['revive']);

// sdk = 원스토어 Web SDK, call = 서버 호출(src/net/api.js call). sleep·now는 tests에서 바꿔 끼운다.
export default function onestoreWebAds({ sdk, call, placementId = cfg.ads.rewardedPlacementId, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  // 다음 광고를 미리 받아 둔다(실패해도 show가 다시 받는다).
  const preload = () => {
    try {
      sdk.ads.loadRewarded({ placementId });
    } catch { /* 미지원·지면 오류 - show에서 failed로 나온다 */ }
  };

  async function waitClaim(requestId) {
    const end = now() + POLL_MS;
    for (;;) {
      const c = await call('ad-claim', { requestId }).catch(() => null);
      if (c?.ok) return 'ok';
      if (c?.reason === 'already' || c?.reason === 'notFound') return 'no'; // 이미 우편으로 감 등 - 기기는 주지 않는다
      if (now() >= end) return 'late';
      await sleep(POLL_EVERY_MS);
    }
  }

  return {
    preload,
    async showRewarded(placement) {
      if (!KINDS.has(placement)) return { shown: false, rewarded: false };
      const req = await call('ad-request', { kind: placement }).catch(() => null);
      if (!req?.ok) return { shown: false, rewarded: false }; // 오프라인·서버 한도 - "불러오지 못했어요"
      const res = await sdk.ads.showRewardedAsync({ placementId, requestId: req.requestId });
      preload();
      // failed(no_fill·ad_opt_out·show_failed·network_error·timeout·already_showing…) = 못 띄움, dismissed = 중간에 닫음.
      if (res?.status !== 'rewarded') return { shown: res?.status === 'dismissed', rewarded: false };
      if (IMMEDIATE.has(placement)) return { shown: true, rewarded: true };
      const r = await waitClaim(req.requestId);
      return r === 'ok' ? { shown: true, rewarded: true } : { shown: true, rewarded: false, mailLater: r === 'late' };
    },
  };
}
