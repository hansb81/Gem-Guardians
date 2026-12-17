// 환생 게임 연결(docs/rebirth.md 3-8장): 저장 블록, doRebirth, 특성 효과, 경쟁 모드, 골드 성장 멈춤.
// playerState는 싱글턴이라 이 파일 안에서 순서대로 상태를 바꾼다(node --test는 파일마다 따로 돈다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRebirth, doRebirth, buyPerk, rebirthReady, rebirthBlock, startFloor, startGold, stonesFor, applyRebirthBalance, rebirthMods, firstClearGold } from '../src/core/rebirth/rebirth.js';
import { getFloor } from '../src/core/balance/floorGen.js';
import { towerAttack } from '../src/core/economy/economy.js';
import { BattleController } from '../src/game/battleController.js';
import { playerState } from '../src/game/playerState.js';
import { storage } from '../src/platform/storage.js';
import { createRebirthUi } from '../src/game/rebirthUi.js';

const CFG = join(dirname(fileURLToPath(import.meta.url)), '..', 'config');
const load = (name) => JSON.parse(readFileSync(join(CFG, name), 'utf8'));
const RB_OFF = { ...load('rebirth.json'), enabled: false }; // 꺼진 경우를 따로 본다(레포 스위치는 1.0.8부터 켜짐)
const RB = { ...RB_OFF, enabled: true };
const balance = load('balance.json');
const enemies = load('enemies.json');
const obstacles = load('obstacles.json');
const floorsData = load('floors.json');
const data = { balance, enemies, obstacles, floorsData };
const SAVE_KEY = 'gemGuardians.save.v2';

test('옛 저장(블록 없음) = count 0, runBest = bestFloor, runStart 1, 특성 0', () => {
  assert.deepEqual(normalizeRebirth(undefined, 612), { count: 0, stones: 0, stonesTotal: 0, perks: { atk: 0, gold: 0, start: 0, wall: 0, spirit: 0 }, runBest: 612, runStart: 1, runBestBefore: 0, runSec: 0 });
  const kept = normalizeRebirth({ count: 2, stones: 5, perks: { atk: 3, bogus: 9 }, runBest: 640, runStart: 631, runBestBefore: 720 }, 720);
  assert.equal(kept.count, 2);
  assert.deepEqual(kept.perks, { atk: 3, gold: 0, start: 0, wall: 0, spirit: 0 });
  assert.equal(kept.runBest, 640);
});

test('doRebirth: 전/후 상태(입력은 안 바뀐다), 시작 층·골드·환생석', () => {
  const rb = normalizeRebirth(undefined, 720);
  const skills = { red: 7, blue: 1, lava: 0, soul: 4 };
  const before = JSON.stringify({ rb, skills });
  const r = doRebirth(RB, data, { bestFloor: 720, rebirth: rb, skills });
  assert.equal(JSON.stringify({ rb, skills }), before, '입력 그대로(순수)');
  assert.equal(r.ok, true);
  assert.equal(r.stones, stonesFor(RB, 720, 0));
  assert.equal(r.start, 651);
  assert.equal(r.gold, startGold(RB, data, 651));
  assert.deepEqual(r.skills, { red: 1, blue: 1, lava: 0, soul: 1 }, '잠긴 특수 기술(0)은 0 그대로');
  assert.deepEqual(r.rebirth, { ...rb, count: 1, stones: r.stones, stonesTotal: r.stones, runBest: 651, runStart: 651, runBestBefore: 720 });
  // 바로 또 하면 거절(시작 층 651 >= 500이어도 이전 기록 720에 못 닿음)
  assert.equal(rebirthReady(RB, r.rebirth), false);
  assert.equal(doRebirth(RB, data, { bestFloor: 720, rebirth: r.rebirth, skills: r.skills }).reason, 'below_previous_best');
  // 스위치 꺼짐·해금 층 미만
  assert.equal(doRebirth(RB_OFF, data, { bestFloor: 720, rebirth: rb, skills }).ok, false);
  assert.equal(doRebirth(RB, data, { bestFloor: 499, rebirth: normalizeRebirth(undefined, 499), skills }).reason, 'below_unlock');
  assert.equal(doRebirth(RB_OFF, data, { bestFloor: 720, rebirth: rb, skills }).reason, 'off');
  // 지표 이벤트용 끝낸 판(runBest·playMinutes), 새 판 runSec 0
  const timed = doRebirth(RB, data, { bestFloor: 720, rebirth: { ...rb, runSec: 3661 }, skills });
  assert.deepEqual([timed.runBest, timed.playMinutes, timed.rebirth.runSec], [720, 61, 0]);
  // 1층부터 시작 = 시작 골드 없음
  const f1 = doRebirth(RB, data, { bestFloor: 720, rebirth: rb, skills }, { fromFloor1: true });
  assert.equal(f1.start, 1);
  assert.equal(f1.gold, 0);
  assert.equal(f1.rebirth.runBest, 1);
});

test('이전 기록까지 와야 환생: 최고 700 -> 시작 631, 632 거절, 700 허용(x0.3), 701 x1.0', () => {
  const r0 = doRebirth(RB, data, { bestFloor: 700, rebirth: normalizeRebirth(undefined, 700), skills: {} });
  assert.equal(r0.start, 631);
  const at = (runBest) => ({ ...r0.rebirth, runBest });
  assert.equal(rebirthBlock(RB, at(632)), 'below_previous_best');
  assert.equal(rebirthBlock(RB, at(699)), 'below_previous_best');
  const same = doRebirth(RB, data, { bestFloor: 700, rebirth: at(700), skills: {} });
  assert.equal(same.ok, true);
  assert.equal(same.stones, Math.floor(stonesFor(RB, 700) * 0.3));
  const rec = doRebirth(RB, data, { bestFloor: 701, rebirth: at(701), skills: {} });
  assert.equal(rec.stones, stonesFor(RB, 701));
  // 옛 저장(블록 없음) 첫 환생: runBestBefore 0 - runBest >= 500만 본다
  assert.equal(rebirthBlock(RB, normalizeRebirth(undefined, 500)), null);
  assert.equal(rebirthBlock(RB, normalizeRebirth(undefined, 499)), 'below_unlock');
});

test('특성 사기: 비용 차감·최대 레벨·환생석 부족', () => {
  const rb = normalizeRebirth({ stones: 1000 }, 1);
  for (let i = 0; i < RB.perks.gold.maxLv; i++) assert.equal(buyPerk(RB, rb, 'gold').ok, true);
  assert.deepEqual(buyPerk(RB, rb, 'gold'), { ok: false, reason: 'max' });
  assert.equal(rb.perks.gold, 5);
  assert.equal(rb.stones, 1000 - (3 + 4 + 5 + 6 + 7));
  rb.stones = 3;
  assert.equal(buyPerk(RB, rb, 'atk').reason, 'stones');
  assert.equal(rb.stones, 3);
  assert.equal(buyPerk(RB, rb, 'nope').reason, 'unknown');
});

test('경쟁 모드는 특성 효과 0', () => {
  const perks = { atk: 10, gold: 5, start: 5, wall: 20, spirit: 10 };
  assert.deepEqual(rebirthMods(RB, perks, 'comp'), { atk: 1, gold: 1, wall: 1, spirit: 1 });
  assert.ok(rebirthMods(RB, perks).atk > 2);
});

test('시작 층(5장 표)', () => {
  for (const [best, s0, s5] of [[500, 431, 471], [600, 531, 571], [700, 631, 671], [900, 831, 871], [1500, 1431, 1471]]) {
    assert.equal(startFloor(RB, best, 0), s0);
    assert.equal(startFloor(RB, best, 5), s5);
  }
});

test('골드 성장 멈춤: 켜져 있을 때만 700, 800층 골드는 멈추고 650층은 그대로', () => {
  const off = applyRebirthBalance(structuredClone(balance), RB_OFF);
  assert.equal(off.economy.goldGrowthStopFloor, null);
  const on = applyRebirthBalance(structuredClone(balance), RB);
  assert.equal(on.economy.goldGrowthStopFloor, 700);
  const fcg = (b, f) => firstClearGold({ ...data, balance: b }, f);
  // 같은 층 구성이 아니어도 골드 배율이 멈추면 800층 한 층 골드가 꺼짐보다 훨씬 작다
  assert.ok(fcg(on, 800) < fcg(off, 800) / 5, '800층 골드가 700층 배율에서 멈춤');
  assert.equal(fcg(on, 650), fcg(off, 650), '700층 아래는 같다');
});

// ---- playerState·BattleController 연결 ----
function makeController(rebirthConfig) {
  return new BattleController({
    balance, enemies, obstacles, floorsData, towersBaseData: balance.tower.towers, rebirthConfig,
    battleConfig: { cascadeBonusPerStep: balance.tower.puzzleShot.cascadeBonus, minDamage: 1, attackIntervalSec: enemies.attackInterval, effectDurationsMs: { towerAttack: 100, enemyHit: 100, enemyDie: 100, enemyReachLine: 100, wallDamaged: 100 } },
  });
}

test('스위치 꺼짐: 저장에 rebirth 키 없음, 배율 1, 골드 첫 클리어 = bestFloor 기준', () => {
  const c = makeController(RB_OFF);
  assert.equal(playerState.rebirthOn, false);
  assert.equal('rebirth' in playerState.snapshot(), false);
  assert.deepEqual(playerState.rebirthMods(), { atk: 1, gold: 1, wall: 1, spirit: 1 });
  assert.equal(c.towersData[0].stats.attack, towerAttack(balance, playerState.towerLevel(0)));
  assert.equal(c.rebirth().ok, false);
});

test('되돌리기: 스위치를 끄면 환생은 off로 막히고 저장에 있던 블록은 그대로 남는다(runSec도 안 늘어남)', () => {
  const c = makeController(RB_OFF);
  const block = { count: 2, stones: 5, stonesTotal: 90, perks: { atk: 3, gold: 0, start: 0, wall: 0, spirit: 0 }, runBest: 640, runStart: 631, runBestBefore: 720, runSec: 60 };
  playerState.rebirth = structuredClone(block); // 켜진 빌드가 저장한 블록을 꺼진 빌드가 불러옴
  playerState.addRunSec(30);
  assert.deepEqual(playerState.snapshot().rebirth, block);
  assert.equal(c.rebirthBlock(), 'off');
  assert.deepEqual(playerState.rebirthMods(), { atk: 1, gold: 1, wall: 1, spirit: 1 });
  playerState.rebirth = undefined;
});

test('스위치 켜짐: 환생 실행 -> 한 번 저장으로 전부 바뀜, 두 번째는 거절, 전투 중엔 거절', () => {
  playerState.bestFloor = 720;
  playerState.floor = 720;
  playerState.gold = 5e14;
  playerState.diamonds = 77;
  playerState.towerLevels = [300, 300, 290, 280, 300];
  delete playerState.rebirth;
  const c = makeController(RB);
  assert.equal(playerState.rebirth.runBest, 720, '옛 저장 = runBest bestFloor');
  playerState.inventory.data.perm.skills.red = 9;
  const items = JSON.stringify(playerState.inventory.data.items);

  c.beginFloor();
  assert.equal(c.rebirth().reason, 'in_battle');
  assert.equal(c.rebirthBlock(), 'in_battle');
  c.retryFloor(); // 메뉴로(층 시작 전)

  // 중간 실패: 계산이 던지면 상태·저장 그대로
  playerState.save();
  const saved = JSON.stringify(storage.load(SAVE_KEY));
  assert.throws(() => playerState.rebirthNow({ ...data, floorsData: null, balance: null }));
  assert.equal(JSON.stringify(storage.load(SAVE_KEY)), saved);
  assert.equal(playerState.rebirth.count, 0);

  let saves = 0;
  playerState.onSaved = () => saves++;
  const r = c.rebirth();
  playerState.onSaved = null;
  assert.equal(r.ok, true);
  assert.equal(saves, 1, '저장 한 번');
  const s = storage.load(SAVE_KEY);
  assert.equal(s.rebirth.count, 1);
  assert.equal(s.rebirth.stones, stonesFor(RB, 720, 0));
  assert.equal(s.gold, startGold(RB, data, 651));
  assert.deepEqual(s.towerLevels, [1, 1, 1, 1, 1]);
  assert.equal(s.inv.perm.skills.red, 1);
  assert.equal(s.floor, 651);
  assert.equal(s.bestFloor, 720, '계정 최고층 유지');
  assert.equal(s.diamonds, 77, '다이아 유지');
  assert.equal(JSON.stringify(s.inv.items), items, '아이템 유지');
  assert.equal(c.floor, 651);
  assert.equal(c.rebirth().reason, 'below_previous_best', '두 번 실행 방지');

  // 이번 판 골드 첫 클리어: 시작 층 이상은 다시 첫 클리어, 보스 정령·아이템은 계정 기준
  assert.equal(playerState.isRunFirstClearOf(651), true);
  assert.equal(playerState.isFirstClearOf(651), false);
  playerState.advanceFloor();
  assert.equal(playerState.rebirth.runBest, 652);
  assert.equal(playerState.runBest, 652);
});

test('특성 효과: 공격력·성벽·정령 배율, 경쟁 판은 1', () => {
  playerState.rebirth.stones = 10000;
  const c = makeController(RB);
  c.buyRebirthPerk('atk');
  c.buyRebirthPerk('atk');
  c.buyRebirthPerk('wall');
  c.buyRebirthPerk('gold');
  assert.equal(c.towersData[0].stats.attack, towerAttack(balance, 1) * 1.1 ** 2);
  c.retryFloor();
  const fl = getFloor(balance, enemies, obstacles, floorsData, playerState.floor);
  assert.equal(c.battleState.wallMaxHealth, Math.round(fl.wallHp * 1.05));
  assert.equal(c._rbGold(1000), 1100);
  c.startComp({ cfg: load('ranking.json').comp, seed: 1 });
  assert.deepEqual(c.mods, { atk: 1, gold: 1, wall: 1, spirit: 1 });
  assert.equal(c.battleState.towersData[0].stats.attack, towerAttack(balance, load('ranking.json').comp.towerLevel));
});

test('원격 끄기(hello.flags.rebirthOff): 끄기만, 화면만 숨김·특성 효과 유지, 못 닿으면 마지막 값', () => {
  let c = makeController(RB);
  playerState.bestFloor = 720;
  playerState.rebirth.perks.atk = 3;
  const mods = playerState.rebirthMods();
  assert.ok(mods.atk > 1);
  const noop = { play() {} };
  const ui = createRebirthUi({ getController: () => c, playerState, audio: noop, haptics: { heavy() {} }, onDone() {} });
  storage.save('rebirthOff', null);

  ui.applyRemote(null); // 받은 적 없음 = 켜짐 유지
  assert.equal(ui.visible(), true);

  ui.open();
  ui.fxStart = 1; // 진행 중 연출
  ui.applyRemote({ rebirthOff: true }); // 빌드 켜짐 + 서버 off
  assert.equal(ui.visible(), false);
  assert.equal(ui.kind, null, '열린 팝업은 닫힘');
  assert.equal(ui.fxStart, 1, '연출은 끝까지');
  assert.equal(ui.prepView(false), null, '입구 버튼 없음');
  ui.fxStart = null;
  ui.open();
  assert.equal(ui.kind, null, '버튼이 없으니 열리지도 않음');
  assert.deepEqual(playerState.rebirthMods(), mods, '산 특성 효과 그대로');
  assert.equal(playerState.snapshot().rebirth.perks.atk, 3, '저장 블록 그대로');

  ui.applyRemote(null); // 오프라인·서버 끔 = 마지막 값(off)
  assert.equal(ui.visible(), false);
  ui.applyRemote({}); // 서버가 값을 못 읽음 = 마지막 값
  assert.equal(ui.visible(), false);
  ui.applyRemote({ rebirthOff: false });
  assert.equal(ui.visible(), true);

  playerState.rebirthConfig = null; // 싱글턴 - 꺼진 빌드는 처음부터 null
  c = makeController(RB_OFF); // 빌드 꺼짐 + 서버 false = 계속 꺼짐(서버로 켤 수 없음)
  assert.equal(ui.visible(), false);
  ui.open();
  assert.equal(ui.kind, null);
  storage.save('rebirthOff', null);
  playerState.rebirth = undefined;
});

test('해금 층 전: 입구 버튼은 잠긴 채 보이고, 누르면 "N층에 오픈" 안내만', () => {
  const c = makeController(RB);
  playerState.bestFloor = 120;
  const played = [];
  const ui = createRebirthUi({ getController: () => c, playerState, audio: { play: (k) => played.push(k) }, haptics: { heavy() {} }, onDone() {} });
  storage.save('rebirthOff', null);
  ui.applyRemote(null);
  assert.equal(ui.visible(), true);
  assert.equal(ui.locked(), true);
  assert.deepEqual(ui.prepView(false, 0), { glow: false, calm: false, locked: true, lockedMsg: null });
  ui.open(1000);
  assert.equal(ui.kind, null, '팝업은 안 열림');
  assert.deepEqual(played, ['gem_swap_fail']);
  assert.match(ui.prepView(false, 1500).lockedMsg, new RegExp(String(playerState.rebirthConfig.unlockFloor)));
  assert.equal(ui.prepView(false, 3500).lockedMsg, null, '2초 뒤 사라짐');
  playerState.bestFloor = playerState.rebirthConfig.unlockFloor;
  assert.equal(ui.locked(), false);
  assert.equal(ui.prepView(false, 0).locked, false);
  ui.applyRemote({ rebirthOff: true });
  assert.equal(ui.prepView(false, 0), null, '원격 끄기면 잠긴 버튼도 없음');
  storage.save('rebirthOff', null);
  playerState.rebirth = undefined;
});
