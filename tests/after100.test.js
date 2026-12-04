// 101층 이후 규칙(v13-5): 보스 HP 층 배율 bossHpMulAt, 적 성벽 피해 배율 wallDmgRaw. 테스트 안에서 만든 작은 balance로 본다(config 값과 무관).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bossHpMulAt, genFloor, hpMulRaw, unitStats, wallDmgRaw } from '../src/core/balance/floorGen.js';

const load = (n) => JSON.parse(readFileSync(new URL(`../config/${n}`, import.meta.url), 'utf8'));
const BAL = load('balance.json');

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

test('bossHpMulAt: cycleMulByBand(v13-9)는 층 이하 가장 큰 구간 키 값, 첫 키 전(101-200층)은 cycleMul', () => {
  const B = bal({ cycleMul: 0.9, cycleMulByBand: { _doc: 'x', 201: 0.8, 401: 1.1 } });
  assert.equal(bossHpMulAt(B, 180), 0.8 * 0.9);
  assert.equal(bossHpMulAt(B, 200), 0.76 * 0.9);
  assert.equal(bossHpMulAt(B, 201), 0.8); // 1-100층 1번 자리 키 없음 -> 1.0 x 0.8
  assert.equal(bossHpMulAt(B, 280), 0.8 * 0.8);
  assert.equal(bossHpMulAt(B, 300), 0.76 * 0.8);
  assert.equal(bossHpMulAt(B, 380), 0.8 * 0.8); // 301 키 없음 -> 201 값 유지
  assert.equal(bossHpMulAt(B, 480), 0.8 * 1.1);
  assert.equal(bossHpMulAt(B, 250), 0.8); // 50 키 없음(150 직접 키는 150층만)
  assert.equal(bossHpMulAt(B, 501), 1.1); // 마지막 키(401) 뒤도 그 값
  assert.equal(bossHpMulAt(B, 980), 0.8 * 1.1);
  assert.equal(bossHpMulAt(bal({ cycleMul: 0.9, cycleMulByBand: { _doc: 'x' } }), 501), 0.9); // 숫자 키 없음 -> cycleMul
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

test('hpMulRaw: hpGrowthAfter200(v13-9b)은 201층부터만, 200층까지 값 동일·201층 연속·기본값이면 예전 식', () => {
  const old = { scaling: { hpGrowth: 1.0235 } };
  const same = { scaling: { hpGrowth: 1.0235, hpGrowthAfter200: 1.0235 } };
  const B = { scaling: { hpGrowth: 1.0235, hpGrowthAfter200: 1.02 } };
  for (const f of [1, 100, 150, 200]) assert.equal(hpMulRaw(B, f), 1.0235 ** (f - 1));
  assert.ok(Math.abs(hpMulRaw(B, 201) / hpMulRaw(B, 200) - 1.02) < 1e-12);
  assert.ok(Math.abs(hpMulRaw(B, 500) / hpMulRaw(B, 499) - 1.02) < 1e-12);
  for (const f of [1, 200, 201, 350, 500]) {
    assert.equal(hpMulRaw(same, f), 1.0235 ** (f - 1));
    assert.equal(hpMulRaw(old, f), 1.0235 ** (f - 1));
  }
  // 게임 층 생성도 같은 함수: 1-200층 스케일링 그대로, 201층 이후 일반·보스 HP가 같은 비율로 내려간다.
  const enemies = load('enemies.json'), obstacles = load('obstacles.json');
  const cfg = (g) => ({ ...BAL, scaling: { ...BAL.scaling, hpGrowthAfter200: g } });
  for (const f of [190, 200]) assert.deepEqual(genFloor(cfg(1.02), enemies, obstacles, f), genFloor(cfg(BAL.scaling.hpGrowth), enemies, obstacles, f));
  const a = genFloor(cfg(1.02), enemies, obstacles, 300), b = genFloor(cfg(BAL.scaling.hpGrowth), enemies, obstacles, 300);
  assert.deepEqual(a.spawns, b.spawns);
  for (const sp of [a.spawns[0], a.spawns.find((x) => x.endsWith('@boss'))]) {
    const r = unitStats(cfg(1.02), enemies, a, sp).hp / unitStats(cfg(BAL.scaling.hpGrowth), enemies, b, sp).hp;
    assert.ok(Math.abs(r / (1.02 / BAL.scaling.hpGrowth) ** 100 - 1) < 1e-3, `${sp} ${r}`);
  }
});
