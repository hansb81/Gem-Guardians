// Play 인앱 리뷰 조건(docs/in-app-review.md, src/game/reviewPrompt.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeReview, review } from '../src/game/reviewPrompt.js';
import { platform } from '../src/platform/index.js';
import { playerState } from '../src/game/playerState.js';

const DAY = 24 * 3600e3;
const NOW = Date.parse('2026-12-10T12:00:00+09:00');
const ctx = (o = {}) => ({ installedAt: NOW - DAY, sessions: 3, now: NOW, ...o });
const fresh = { attempts: 0, lastAttemptAt: 0 };
const reason = (rp, o) => judgeReview(rp, ctx(o)).reason;

test('조건: 2일째·3세션·30일 간격·평생 3회', () => {
  assert.equal(judgeReview(fresh, ctx()).act, 'show');
  assert.equal(reason(fresh, { installedAt: NOW - 3600e3 }), 'installDay');
  assert.equal(judgeReview(fresh, ctx({ installedAt: NOW - 13 * 3600e3 })).act, 'show', '어제(KST) 설치 = 2일째');
  assert.equal(reason(fresh, { sessions: 2 }), 'sessions');
  assert.equal(reason({ attempts: 1, lastAttemptAt: NOW - 29 * DAY }), 'cooldown');
  assert.equal(judgeReview({ attempts: 2, lastAttemptAt: NOW - 30 * DAY }, ctx()).act, 'show');
  assert.equal(reason({ attempts: 3, lastAttemptAt: NOW - 99 * DAY }), 'maxAttempts');
  assert.deepEqual(judgeReview(fresh, ctx({ blocked: 'popup' })), { act: 'wait', reason: 'popup' });
  assert.deepEqual(judgeReview(fresh, ctx({ recent: 'recent-ad' })), { act: 'wait', reason: 'recent-ad' });
});

test('흐름: 첫 클리어만 트리거, 방금 광고·팝업이면 대기, 시도는 부를 때 한 번', () => {
  review.devReset();
  playerState.installedAt = NOW - DAY;
  playerState.sessions = 3;
  const rp = playerState.reviewPrompt;

  review.onFirstClear(10);
  assert.equal(rp.pendingTrigger, null, 'Play 빌드가 아니면 아무것도 안 적는다');

  platform.caps.inAppReview = true;
  review.onFirstClear(20);
  assert.equal(rp.pendingTrigger, null);
  review.note('defeat', NOW);
  review.onFirstClear(10); // 졌다가 이어하기로 깸 -> 직전 패배는 지워진다
  assert.equal(rp.pendingTrigger, '10F');
  review.note('ad', NOW);
  assert.equal(review.take(null, NOW + 60e3), false);
  assert.equal(review.take('popup', NOW + 10 * 60e3), false);
  assert.equal(rp.pendingTrigger, '10F');
  assert.equal(review.take(null, NOW + 10 * 60e3), true);
  assert.deepEqual([rp.attempts, rp.pendingTrigger], [1, null]);
  assert.equal(review.take(null, NOW + 10 * 60e3), false);
  review.onFirstClear(10);
  assert.equal(rp.pendingTrigger, null, '같은 트리거는 다시 안 켜진다');

  review.onFirstClear(30); // 30일 안 = 버림(대기 아님)
  assert.equal(review.take(null, NOW + DAY), false);
  assert.deepEqual([rp.attempts, rp.pendingTrigger], [1, null]);
  assert.deepEqual(playerState.snapshot().reviewPrompt, { attempts: 1, lastAttemptAt: NOW + 10 * 60e3, firedTriggers: ['10F', '30F'], pendingTrigger: null });
  platform.caps.inAppReview = false;
});
