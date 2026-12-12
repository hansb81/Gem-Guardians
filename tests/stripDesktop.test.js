// 데스크탑 스트립(docs/desktop.md D2): 좌표 변환 끝점, 배율표 정수, 일시정지 규칙.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StripPause } from '../src/game/stripPause.js';
import { stripEnemyX, stripRankScale } from '../src/render/stripBattleRenderer.js';
import DESKTOP from '../config/desktop.json' with { type: 'json' };

test('좌표 변환: 성벽(progress 1) = 트랙 왼쪽(수호자 줄 앞), 등장(0) = 스트립 오른쪽 끝, 그 사이 선형', () => {
  const track = { x: 400, width: 1800 };
  assert.equal(stripEnemyX(track, 1), 400);
  assert.equal(stripEnemyX(track, 0), 2200);
  assert.equal(stripEnemyX(track, 0.5), 1300);
  assert.equal(stripEnemyX(track, 1.2), 400); // 범위 밖은 끝점에 붙는다
  assert.equal(stripEnemyX(track, -1), 2200);
});

test('배율표: 전부 1 이상 정수, 엘리트·작은 보스 2 / 일반·큰 보스 1', () => {
  for (const v of Object.values(DESKTOP.scale)) assert.ok(Number.isInteger(v) && v >= 1, String(v));
  const rules = { bossScaleIfSmall: { maxFrameH: 24 } };
  assert.equal(stripRankScale('normal', 16, rules), 1);
  assert.equal(stripRankScale('elite', 16, rules), 2);
  assert.equal(stripRankScale('boss', 24, rules), 2);
  assert.equal(stripRankScale('boss', 64, rules), 1);
});

test('일시정지: 입력 없이 20초면 멈춤, 퍼즐 입력으로만 재개', () => {
  const p = new StripPause(DESKTOP.idlePauseSec);
  p.start(0);
  p.tick(19_999, true);
  assert.equal(p.paused, false);
  p.tick(20_000, true);
  assert.equal(p.paused, true);
  assert.equal(p.reason, 'idle');
  p.tick(60_000, true); // 저절로 안 풀린다
  assert.equal(p.paused, true);
  p.input(60_000);
  assert.equal(p.paused, false);
  p.tick(70_000, true); // 입력에서 다시 20초
  assert.equal(p.paused, false);
});

test('일시정지: 접기·숨김은 바로 멈춤, 펴기는 안 풀림(첫 입력에 재개)', () => {
  const p = new StripPause(20);
  p.start(0);
  p.pause('collapse');
  assert.deepEqual([p.paused, p.reason], [true, 'collapse']);
  p.tick(1000, true); // 폈다고 tick이 풀지 않는다
  assert.equal(p.paused, true);
  p.input(1000);
  p.pause('hide');
  assert.deepEqual([p.paused, p.reason], [true, 'hide']);
});

test('일시정지: 팝업 동안(active=false)은 20초 시계가 안 간다', () => {
  const p = new StripPause(20);
  p.start(0);
  p.tick(15_000, false); // 팝업 - 시계를 지금으로 당김
  p.tick(30_000, true);
  assert.equal(p.paused, false);
  p.tick(35_000, true);
  assert.equal(p.paused, true);
});
