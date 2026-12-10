import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stonesFor, perkCost, perkEffect, startFloor, startGold, firstClearGold, canRebirth, rebirthMods } from '../src/core/rebirth/rebirth.js';
import { getFloor } from '../src/core/balance/floorGen.js';
import { normalFloorReward } from '../src/core/economy/economy.js';

const CFG = join(dirname(fileURLToPath(import.meta.url)), '..', 'config');
const load = (name) => JSON.parse(readFileSync(join(CFG, name), 'utf8'));
const RB = load('rebirth.json');
const data = { balance: load('balance.json'), enemies: load('enemies.json'), obstacles: load('obstacles.json'), floorsData: load('floors.json') };

test('환생 기능 스위치는 켜져 있다(1.0.8 출시)', () => {
  assert.equal(RB.enabled, true);
});

test('환생석: docs/rebirth.md 4장 표', () => {
  const table = { 500: 10, 600: 36, 700: 70, 800: 112, 900: 162, 999: 219, 1200: 300, 1500: 420 };
  for (const [f, n] of Object.entries(table)) assert.equal(stonesFor(RB, Number(f)), n, `${f}층`);
  assert.equal(stonesFor(RB, 499), 0);
  assert.equal(canRebirth(RB, 499), false);
  assert.equal(canRebirth(RB, 500), true);
});

test('신기록 배율: 계정 최고층을 못 넘은 판은 x0.3(내림)', () => {
  assert.equal(stonesFor(RB, 700, 720), Math.floor(70 * 0.3));
  assert.equal(stonesFor(RB, 700, 720), 21);
  assert.equal(stonesFor(RB, 700, 700), 21, '같은 층은 신기록 아님');
  assert.equal(stonesFor(RB, 700, 690), 70);
  assert.equal(stonesFor(RB, 720, 0), stonesFor(RB, 720), '첫 환생(이전 최고 0)도 같은 규칙');
});

test('시작 층: docs/rebirth.md v1.2 5장 표(특성 없음 / 귀환의 길 최대)', () => {
  const none = { 500: 431, 600: 531, 700: 631, 900: 831, 1500: 1431 };
  const max = { 500: 471, 600: 571, 700: 671, 900: 871, 1500: 1471 };
  for (const [f, s] of Object.entries(none)) assert.equal(startFloor(RB, Number(f), 0), s, `${f}층 특성 없음`);
  for (const [f, s] of Object.entries(max)) assert.equal(startFloor(RB, Number(f), RB.perks.start.maxLv), s, `${f}층 귀환의 길 최대`);
  assert.equal(startFloor(RB, 1500, 99), 1471, '최대 레벨 넘게 줘도 거리 30에서 멈춤');
  assert.equal(startFloor(RB, 725, 0), 651, '10층 단위 내림');
});

test('특성 비용·효과: 6장 식', () => {
  assert.deepEqual([0, 1, 2, 3].map((l) => perkCost(RB, 'atk', l)), [4, 4, 5, 5]);
  assert.equal(perkCost(RB, 'atk', 1000), 504, 'atk는 상한 없음');
  assert.equal(perkCost(RB, 'gold', 0), 3);
  assert.equal(perkCost(RB, 'gold', 4), 7);
  assert.equal(perkCost(RB, 'gold', 5), null, '황금의 기억 최대 5');
  assert.deepEqual([0, 4].map((l) => perkCost(RB, 'start', l)), [5, 13]);
  assert.equal(perkCost(RB, 'start', 5), null, '귀환의 길 최대 5');
  assert.equal(perkCost(RB, 'wall', 19), 22);
  assert.equal(perkCost(RB, 'wall', 20), null);
  assert.equal(perkCost(RB, 'spirit', 9), 13);
  assert.equal(perkCost(RB, 'spirit', 10), null);
  assert.ok(Math.abs(perkEffect(RB, 'atk', 10) - 1.1 ** 10) < 1e-12);
  assert.ok(Math.abs(perkEffect(RB, 'gold', 5) - 1.5) < 1e-12);
  assert.ok(Math.abs(perkEffect(RB, 'wall', 20) - 2) < 1e-12);
  assert.ok(Math.abs(perkEffect(RB, 'spirit', 10) - 1.5) < 1e-12);
  assert.equal(perkEffect(RB, 'start', 5), 40);
});

test('경쟁 모드(T8)에는 환생 특성이 없다', () => {
  const perks = { atk: 30, gold: 5, start: 5, wall: 20, spirit: 10 };
  assert.deepEqual(rebirthMods(RB, perks, 'comp'), { atk: 1, gold: 1, wall: 1, spirit: 1 });
  assert.ok(rebirthMods(RB, perks).atk > 1);
});

test('시작 골드 = 1층부터 min(시작 층 - 1, 700)층까지 첫 클리어 골드 합 x 0.8(내림)', () => {
  let sum = 0;
  for (let f = 1; f < 401; f++) sum += firstClearGold(data, f);
  assert.equal(startGold(RB, data, 401), Math.floor(sum * 0.8));
  assert.equal(startGold(RB, data, 1), 0);
  let to700 = 0;
  for (let f = 1; f <= 700; f++) to700 += firstClearGold(data, f);
  assert.equal(startGold(RB, data, 701), Math.floor(to700 * 0.8));
  assert.equal(startGold(RB, data, 1401), startGold(RB, data, 701), '700층 합을 넘지 않음');
});

test('economy.goldGrowthStopFloor: 기본 null은 그대로, 값이 있으면 그 층 뒤 골드 배율이 멈춘다', () => {
  assert.equal(data.balance.economy.goldGrowthStopFloor, null);
  const g = (B, f) => getFloor(B, data.enemies, data.obstacles, data.floorsData, f).scaling.goldMul;
  const stop = { ...data.balance, economy: { ...data.balance.economy, goldGrowthStopFloor: 700 } };
  assert.equal(g(stop, 650), g(data.balance, 650), '멈춤 층 전은 같다');
  assert.equal(g(stop, 900), g(data.balance, 700));
  assert.ok(g(data.balance, 900) > g(data.balance, 700));
  const d2 = { ...data, balance: stop };
  assert.ok(normalFloorReward(d2, 900) < normalFloorReward(data, 900) / 10, '아이템 가격 기준도 멈춘다');
});
