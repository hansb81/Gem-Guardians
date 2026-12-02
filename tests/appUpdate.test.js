// 최소 버전 체크 판정(docs/app-update.md §2·5-1·5-3·§9, src/game/appUpdate.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeUpdate, canRecommend, markRecommended, RECOMMEND_MAX } from '../src/game/appUpdate.js';

const up = (minBuild, latestBuild, latestVersion = '1.0.7') => ({ level: 'x', minBuild, latestBuild, latestVersion });
const level = (update, build, o = {}) => judgeUpdate(update, { build, platformId: 'android', ...o }).level;

test('서버 숫자로 판정: 빌드 < min = force, < latest = recommend, 아니면 none', () => {
  for (const [min, latest, want] of [[0, 0, ['none', 'none', 'none']], [0, 17, ['recommend', 'recommend', 'none']],
    [16, 17, ['force', 'recommend', 'none']], [17, 17, ['force', 'force', 'none']]]) {
    assert.deepEqual([0, 16, 17].map((b) => level(up(min, latest), b)), want, `${min}/${latest}`);
  }
  assert.deepEqual(judgeUpdate(up(16, 17), { build: 16, platformId: 'android' }),
    { level: 'recommend', minBuild: 16, latestBuild: 17, latestVersion: '1.0.7' });
});

test('서버에 못 닿음·표 읽기 실패(minBuild null) = 저장된 minBuild로 force만, 저장값도 없으면 통과', () => {
  assert.equal(level(null, 16), 'none');
  assert.equal(level(null, 16, { saved: 17 }), 'force');
  assert.equal(level(null, 17, { saved: 17 }), 'none');
  const failed = { level: 'none', minBuild: null, latestBuild: null, latestVersion: null };
  assert.equal(level(failed, 16, { saved: 17 }), 'force');
  assert.deepEqual(judgeUpdate(failed, { build: 16, saved: 17, platformId: 'android' }),
    { level: 'force', minBuild: 17, latestBuild: null, latestVersion: null }, '저장값이 그대로 남는다');
  // 서버 숫자가 있으면 저장값보다 우선(최소 빌드를 내린 경우)
  assert.equal(level(up(0, 0), 16, { saved: 17 }), 'none');
});

test('이상한 값은 숫자로 안 본다', () => {
  for (const bad of ['17', -1, 1.5, NaN, undefined]) assert.equal(level({ minBuild: bad, latestBuild: 99 }, 16), 'none', String(bad));
});

test('웹은 recommend를 안 띄운다(force는 띄움)', () => {
  assert.equal(level(up(0, 17), 16, { platformId: 'web' }), 'none');
  assert.equal(level(up(17, 17), 16, { platformId: 'web' }), 'force');
  assert.equal(level(up(0, 17), 16, { platformId: 'onestore' }), 'recommend');
});

test('recommend: 같은 latestBuild에 하루(KST) 1번, 최대 3번, 새 빌드면 처음부터', () => {
  const day = 24 * 3600e3;
  const t0 = Date.parse('2026-12-10T09:00:00+09:00');
  let rec = null;
  assert.equal(canRecommend(rec, 17, t0), true);
  rec = markRecommended(rec, 17, t0);
  assert.equal(canRecommend(rec, 17, t0 + 3600e3), false, '같은 날');
  assert.equal(canRecommend(rec, 17, Date.parse('2026-12-11T00:10:00+09:00')), true, 'KST 다음 날');
  for (let i = 1; i < RECOMMEND_MAX; i++) rec = markRecommended(rec, 17, t0 + i * day);
  assert.equal(rec.n, RECOMMEND_MAX);
  assert.equal(canRecommend(rec, 17, t0 + 10 * day), false, '3번 뒤');
  assert.equal(canRecommend(rec, 18, t0 + 10 * day), true, '새 latestBuild');
  assert.equal(markRecommended(rec, 18, t0).n, 1);
});
