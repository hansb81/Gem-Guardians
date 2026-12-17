import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleTime } from '../src/game/battleTime.js';

const CFG = JSON.parse(readFileSync(new URL('../src/config/effects.json', import.meta.url), 'utf8')).battleTime;
const die = (rank) => ({ type: 'enemyDie', rank });
const bsOf = (enemies = [], events = [], status = 'active') => ({ enemies, events, status });

test('처치 히트스톱: 엘리트 40ms 동안 전투 dt 0, 겹치면 max, 일반 0, reduceMotion·경쟁은 끔', () => {
  const t = new BattleTime();
  const bs = bsOf();
  t.observe(bs, CFG);
  bs.events.push(die('normal'));
  t.observe(bs, CFG);
  assert.equal(t.step(16), 1);
  bs.events.push(die('elite'), die('boss'));
  t.observe(bs, CFG);
  assert.equal(t.stopMs, 90);
  assert.equal(t.step(50), 0);
  assert.equal(t.step(50), 0);
  assert.equal(t.step(16), 1);
  assert.equal(t.lagMs, 100);
  for (const opt of [{ calm: true }, { comp: true }]) {
    const u = new BattleTime();
    const b = bsOf();
    u.observe(b, CFG, opt);
    b.events.push(die('boss'));
    u.observe(b, CFG, opt);
    assert.equal(u.step(16), 1);
  }
});

test('마지막 처치: 0.3배 600ms(보스층 900ms + 흰 번쩍), 경쟁 모드는 없음', () => {
  const t = new BattleTime();
  const bs = bsOf();
  t.observe(bs, CFG);
  bs.status = 'cleared';
  t.observe(bs, CFG);
  assert.equal(t.step(300), CFG.lastKill.mul);
  assert.ok(t.busy);
  t.step(300);
  assert.ok(!t.busy);
  assert.equal(t.flashMs, 0);

  const boss = bsOf([{ rank: 'boss', state: 'alive' }]);
  assert.equal(t.observe(boss, CFG), true, '새 층 보스 등장 = 배너');
  assert.equal(t.observe(boss, CFG), false, '층마다 1번');
  assert.equal(t.step(800), CFG.bossIntro.mul);
  boss.enemies[0].state = 'dead';
  boss.events.push(die('boss'));
  boss.status = 'cleared';
  t.observe(boss, CFG);
  assert.equal(t.slowMs, CFG.lastKill.bossMs);
  assert.equal(t.flashMs, CFG.lastKill.flashMs);

  const c = new BattleTime();
  const cb = bsOf([{ rank: 'boss', state: 'alive' }]);
  assert.equal(c.observe(cb, CFG, { comp: true }), true, '경쟁도 배너·소리는');
  assert.equal(c.step(16), 1, '경쟁은 감속 없음');
});
