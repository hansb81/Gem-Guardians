// 101층 이후 규칙(v13-5): 보스 HP 층 배율 bossHpMulAt, 적 성벽 피해 배율 wallDmgRaw. 테스트 안에서 만든 작은 balance로 본다(config 값과 무관).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bossHpMulAt, wallDmgRaw } from '../src/core/balance/floorGen.js';

const bal = (bossMul) => ({ floorShape: { bossMul: { hpMulByFloor: { _doc: 'x', 80: 0.8, 100: 0.76, 150: 1.2 }, ...bossMul } } });

test('bossHpMulAt: 1~100층은 그 층 키, 없으면 1.0 (cycleMul은 안 곱함)', () => {
  const B = bal({ cycleMul: 0.9 });
  assert.equal(bossHpMulAt(B, 80), 0.8);
  assert.equal(bossHpMulAt(B, 70), 1);
});

test('bossHpMulAt: 101층부터 같은 자리 1~100층 값 x cycleMul, 직접 넣은 키가 우선', () => {
  const B = bal({ cycleMul: 0.9 });
  assert.equal(bossHpMulAt(B, 180), 0.8 * 0.9);
  assert.equal(bossHpMulAt(B, 280), 0.8 * 0.9);
  assert.equal(bossHpMulAt(B, 200), 0.76 * 0.9); // ((200-1) % 100) + 1 = 100
  assert.equal(bossHpMulAt(B, 170), 0.9); // 70 키 없음 -> 1.0 x cycleMul
  assert.equal(bossHpMulAt(B, 150), 1.2); // 직접 키
  assert.equal(bossHpMulAt(bal({}), 180), 0.8); // cycleMul 없으면 1.0
});

test('wallDmgRaw: 100층까지 wallDmgGrowth^(f-1), 101층부터 100층 누적 x dmgGrowthAfter100^(f-100), 101층에서 안 튐', () => {
  const B = { scaling: { wallDmgGrowth: 1.015 }, wall: { dmgGrowthAfter100: 1.01 } };
  assert.equal(wallDmgRaw(B, 100), 1.015 ** 99);
  assert.ok(Math.abs(wallDmgRaw(B, 101) - 1.015 ** 99 * 1.01) < 1e-12);
  assert.ok(Math.abs(wallDmgRaw(B, 150) / wallDmgRaw(B, 149) - 1.01) < 1e-12);
  const same = { scaling: { wallDmgGrowth: 1.015 }, wall: {} }; // 키 없음 = 예전 식 그대로
  assert.equal(wallDmgRaw(same, 180), 1.015 ** 179);
});

test('bossHpMulAt: softWallAdd는 1~100층에서만 더하고 101층 이후 같은 자리에는 안 쓴다', () => {
  const B = bal({ cycleMul: 0.9, softWallAdd: { 30: 0.3, 80: 0.2 } });
  assert.equal(bossHpMulAt(B, 30), 1 + 0.3); // 키 없음 1.0 + 벽
  assert.equal(bossHpMulAt(B, 80), 0.8 + 0.2);
  assert.equal(bossHpMulAt(B, 70), 1);
  assert.equal(bossHpMulAt(B, 180), 0.8 * 0.9); // 같은 자리 = hpMulByFloor만
  assert.equal(bossHpMulAt(B, 130), 0.9);
});

test('bossHpMulAt: cycleMulByBand(v13-9)는 그 100층 구간만 cycleMul을 바꾸고 101-200층·키 없는 구간은 cycleMul', () => {
  const B = bal({ cycleMul: 0.9, cycleMulByBand: { _doc: 'x', 201: 0.8, 401: 1.1 } });
  assert.equal(bossHpMulAt(B, 180), 0.8 * 0.9);
  assert.equal(bossHpMulAt(B, 200), 0.76 * 0.9);
  assert.equal(bossHpMulAt(B, 201), 0.8); // 1-100층 1번 자리 키 없음 -> 1.0 x 0.8
  assert.equal(bossHpMulAt(B, 280), 0.8 * 0.8);
  assert.equal(bossHpMulAt(B, 300), 0.76 * 0.8);
  assert.equal(bossHpMulAt(B, 380), 0.8 * 0.9); // 301 키 없음
  assert.equal(bossHpMulAt(B, 480), 0.8 * 1.1);
  assert.equal(bossHpMulAt(B, 250), 0.8); // 50 키 없음(150 직접 키는 150층만)
});

test('wallDmgRaw: dmgGrowthAfter200(v13-9)은 201층부터만, 200층까지는 그대로', () => {
  const B = { scaling: { wallDmgGrowth: 1.015 }, wall: { dmgGrowthAfter100: 1.015, dmgGrowthAfter200: 1.012 } };
  const old = { scaling: { wallDmgGrowth: 1.015 }, wall: { dmgGrowthAfter100: 1.015 } };
  assert.equal(wallDmgRaw(B, 200), wallDmgRaw(old, 200));
  assert.equal(wallDmgRaw(B, 150), wallDmgRaw(old, 150));
  assert.ok(Math.abs(wallDmgRaw(B, 201) / wallDmgRaw(B, 200) - 1.012) < 1e-12);
  assert.ok(Math.abs(wallDmgRaw(B, 300) / wallDmgRaw(B, 299) - 1.012) < 1e-12);
  const same = { scaling: { wallDmgGrowth: 1.015 }, wall: { dmgGrowthAfter100: 1.015, dmgGrowthAfter200: 1.015 } };
  assert.equal(wallDmgRaw(same, 350), 1.015 ** 349); // 같으면 예전 식
  const mixed = { scaling: { wallDmgGrowth: 1.015 }, wall: { dmgGrowthAfter100: 1.01, dmgGrowthAfter200: 1.008 } };
  assert.ok(Math.abs(wallDmgRaw(mixed, 250) - 1.015 ** 99 * 1.01 ** 100 * 1.008 ** 50) < 1e-9);
});
