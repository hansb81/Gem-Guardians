import { test } from 'node:test';
import assert from 'node:assert/strict';
import { towerAttack, towerLevelCost, maxTowerLevelUps, evenTowerLevelUps, clearBonus, capGold, GOLD_MAX } from '../src/core/economy/economy.js';

const balance = {
  tower: { baseAtk: 10, atkGrowthPerLevel: 1.05, maxLevel: 200, levelCost: { base: 20, growth: 1.06 } },
  economy: { clearBonusMul: 1.0, replayClearMul: 0.3 },
};

test('towerAttack: 레벨 1은 baseAtk 그대로, 레벨이 오르면 atkGrowthPerLevel^(레벨-1)만큼 커진다', () => {
  assert.equal(towerAttack(balance, 1), 10);
  assert.equal(towerAttack(balance, 2), 10 * 1.05);
  assert.equal(towerAttack(balance, 10), 10 * 1.05 ** 9);
});

test('towerLevelCost: 레벨 1->2 비용은 base, 올라갈수록 growth만큼 비싸진다', () => {
  assert.equal(towerLevelCost(balance, 1), 20);
  assert.equal(towerLevelCost(balance, 2), Math.round(20 * 1.06));
  assert.ok(towerLevelCost(balance, 10) > towerLevelCost(balance, 5));
});

test('clearBonus: 처음 클리어는 clearBonusMul, 재클리어는 replayClearMul을 곱한다', () => {
  assert.equal(clearBonus(balance, 100, true), 100);
  assert.equal(clearBonus(balance, 100, false), 30);
});

test('maxTowerLevelUps: 골드로 살 수 있는 만큼만 레벨을 올리고 정확한 총 비용을 돌려준다', () => {
  const cost1 = towerLevelCost(balance, 1); // 20
  const cost2 = towerLevelCost(balance, 2); // round(20*1.06)
  const cost3 = towerLevelCost(balance, 3); // round(20*1.06^2)
  const r = maxTowerLevelUps(balance, 1, cost1 + cost2 + cost3 + 5); // 3번 살 돈 + 다음 레벨엔 모자란 잔돈
  assert.equal(r.levels, 3);
  assert.equal(r.cost, cost1 + cost2 + cost3);
  assert.equal(r.newLevel, 4);
});

test('maxTowerLevelUps: 첫 레벨업 비용도 안 되면 0레벨, 비용 0, 골드 그대로', () => {
  const r = maxTowerLevelUps(balance, 1, 5);
  assert.equal(r.levels, 0);
  assert.equal(r.cost, 0);
  assert.equal(r.newLevel, 1);
});

test('maxTowerLevelUps: 골드가 충분해도 maxLevel에서 멈춘다', () => {
  const capped = { tower: { ...balance.tower, maxLevel: 2 } };
  const r = maxTowerLevelUps(capped, 1, 1_000_000);
  assert.equal(r.levels, 1);
  assert.equal(r.newLevel, 2);
});

test('evenTowerLevelUps: 가장 낮은 석상부터 골고루, 골드 모자라면 멈추고 maxLevel은 건너뛴다', () => {
  const c = (l) => towerLevelCost(balance, l);
  // [1,1,2] + c(1)*2 → 앞의 두 석상이 2가 된다(같으면 앞 번호), 세 번째는 그대로.
  const r = evenTowerLevelUps(balance, [1, 1, 2], c(1) * 2);
  assert.deepEqual(r.levels, [2, 2, 2]);
  assert.equal(r.cost, c(1) * 2);
  assert.equal(r.count, 2);
  assert.deepEqual(evenTowerLevelUps(balance, [3, 3], c(3) - 1), { levels: [3, 3], cost: 0, count: 0 });
  const capped = { tower: { ...balance.tower, maxLevel: 2 } };
  assert.deepEqual(evenTowerLevelUps(capped, [2, 1], 1e12).levels, [2, 2]);
});

test('capGold: GOLD_MAX(9e15, 안전 정수 아래)를 넘으면 상한, 아래는 그대로', () => {
  assert.ok(GOLD_MAX < Number.MAX_SAFE_INTEGER);
  assert.equal(capGold(GOLD_MAX + 1e12), GOLD_MAX);
  assert.equal(capGold(GOLD_MAX), GOLD_MAX);
  assert.equal(capGold(123), 123);
});
