// Play 인앱 리뷰를 언제 부를지(docs/in-app-review.md). 창을 띄우는 시점·입력 잠금은 main.js, 네이티브 호출은 platform.requestReview.
// caps.inAppReview(Play 빌드 + ?dev=1)가 아니면 아무것도 기록하지 않는다 - 클라우드 세이브가 웹·원스토어와 이어져 트리거를 헛되이 쓰지 않게.
import { platform } from '../platform/index.js';
import { playerState } from './playerState.js';
import { kstDay } from './adContinue.js';

export const REVIEW_FLOORS = [10, 30, 60]; // 보스 첫 클리어
export const REVIEW_LIMITS = { minDay: 2, minSessions: 3, cooldownMs: 30 * 24 * 3600e3, maxAttempts: 3, recentMs: 3 * 60e3 };

// skip = 이 트리거는 버린다, wait = 대기로 두고 다음 메뉴 복귀 때 다시 본다, show = 부른다.
// blocked = 팝업·튜토리얼 등 화면 사정, recent = 방금 있던 결제·광고·패배. 둘 다 사라지는 사정이라 대기.
export function judgeReview({ attempts, lastAttemptAt }, { installedAt, sessions, blocked = null, recent = null, now }) {
  if (attempts >= REVIEW_LIMITS.maxAttempts) return { act: 'skip', reason: 'maxAttempts' };
  if (lastAttemptAt && now - lastAttemptAt < REVIEW_LIMITS.cooldownMs) return { act: 'skip', reason: 'cooldown' };
  if (kstDay(now) - kstDay(installedAt) + 1 < REVIEW_LIMITS.minDay) return { act: 'skip', reason: 'installDay' };
  if (sessions < REVIEW_LIMITS.minSessions) return { act: 'skip', reason: 'sessions' };
  if (blocked) return { act: 'wait', reason: blocked };
  if (recent) return { act: 'wait', reason: recent };
  return { act: 'show' };
}

const VERB = { show: 'requested', skip: 'skipped', wait: 'deferred' };

export const review = {
  forced: false, // 개발 패널 강제 트리거 - 조건 무시
  _recent: null, // { kind, at } 이번 세션에 방금 있던 결제·광고·패배(저장 안 함)

  note(kind, now = Date.now()) {
    this._recent = { kind, at: now };
  },

  // 첫 클리어 때. 이어하기로 이어서 깼어도 트리거로 본다 - 깬 순간 그 전의 패배는 '방금'이 아니다.
  onFirstClear(floor) {
    if (this._recent?.kind === 'defeat') this._recent = null;
    const rp = playerState.reviewPrompt;
    const trigger = `${floor}F`;
    if (!platform.caps.inAppReview || !REVIEW_FLOORS.includes(floor) || rp.firedTriggers.includes(trigger)) return;
    rp.firedTriggers.push(trigger);
    rp.pendingTrigger = trigger;
    playerState.save();
  },

  // 띄울 기회(층 결과 화면이 닫힘·메뉴 복귀). true면 시도를 기록했으니 호출부가 requestReview를 부른다.
  take(blocked, now = Date.now()) {
    const rp = playerState.reviewPrompt;
    const trigger = rp.pendingTrigger;
    if (!platform.caps.inAppReview || !trigger) return false;
    const r = this._recent;
    const recent = r && now - r.at < REVIEW_LIMITS.recentMs ? `recent-${r.kind}` : null;
    const { installedAt, sessions } = playerState;
    let res = judgeReview(rp, { installedAt, sessions, blocked, recent, now });
    if (this.forced) res = blocked ? { act: 'wait', reason: blocked } : { act: 'show' };
    console.info(`[review] trigger=${trigger} ${VERB[res.act]}${res.reason ? ` reason=${res.reason}` : ''}`);
    if (res.act === 'wait') return false;
    rp.pendingTrigger = null;
    this.forced = false;
    if (res.act === 'show') {
      rp.attempts += 1; // 창이 떴는지·썼는지는 API가 알려 주지 않는다 - 호출 시도만 센다.
      rp.lastAttemptAt = now;
    }
    playerState.save();
    return res.act === 'show';
  },

  // 개발 패널(?dev=1).
  devReset() {
    playerState.reviewPrompt = { attempts: 0, lastAttemptAt: 0, firedTriggers: [], pendingTrigger: null };
    this.forced = false;
    this._recent = null;
    playerState.save();
  },
  devForce() {
    playerState.reviewPrompt.pendingTrigger = 'DEV';
    this.forced = true;
  },
};
