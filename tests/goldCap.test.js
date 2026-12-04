// 지갑 골드 상한(GOLD_MAX 9e15) - 불러올 때와 addGold(전투 처치·클리어)에서 자른다. 번들(우편·쿠폰 등)은 inventory.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storage } from '../src/platform/storage.js';
import { GOLD_MAX } from '../src/core/economy/economy.js';

test('playerState: 저장된 골드가 상한을 넘으면 불러올 때 자르고, addGold도 상한에서 멈춘다', async () => {
  storage.save('gemGuardians.save.v2', { gold: 5e17, floor: 3, bestFloor: 3 });
  const { playerState: p } = await import('../src/game/playerState.js'); // 싱글턴이 import 때 위 저장을 읽는다
  assert.equal(p.gold, GOLD_MAX);
  p.gold = GOLD_MAX - 10;
  p.addGold(1e12);
  assert.equal(p.gold, GOLD_MAX);
  p.addGold(-100);
  assert.equal(p.gold, GOLD_MAX - 100);
});
