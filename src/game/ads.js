// 광고 입구 - 게임 코드는 platform.ads 대신 이걸 부른다. 광고가 떠 있는 동안 BGM·효과음을 끈다(토스 심사).
import { platform } from '../platform/index.js';
import { audio } from '../audio/AudioManager.js';
import { review } from './reviewPrompt.js';
import { metrics } from './metrics.js';

async function withAdSound(show) {
  audio.pauseFor('ad');
  try {
    return await show();
  } finally {
    audio.resumeFor('ad');
  }
}

// 광고 직후엔 인앱 리뷰를 안 띄운다. 이어하기 광고(revive)는 예외 - 그 판을 깨면 띄워도 된다(docs/in-app-review.md).
const noted = (placement) => (r) => {
  if ((r?.shown ?? r) && placement !== 'revive') review.note('ad');
  return r;
};

export const showInterstitial = (placement) => withAdSound(() => platform.ads.showInterstitial(placement)).then(noted(placement));
// 결과 { rewarded, shown } - shown=false면 못 띄움(호출부가 "불러오지 못했어요").
// 보상을 받았으면 지표 ads +1(docs/metrics.md §2-1).
export const showRewarded = (placement, opts) =>
  withAdSound(() => platform.ads.showRewarded(placement, opts)).then(noted(placement)).then((r) => (r?.rewarded && metrics.ad(), r));
