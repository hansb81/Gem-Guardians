// 가이드(docs/guide.md) - 스텝 머신(src/tutorial/guide.js), 마이그레이션·조건(src/game/guideTriggers.js), 도움말 환생 쪽.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Guide } from '../src/tutorial/guide.js';
import { migrateGuideSave, menuTourDue, growthDue, compDue, rebirthDue, rebirthPerksDue, pendingVillageGuide, compBadge, altarBadge, prepTabAfterGuide, itemPracticeDue, practiceItemOf, migrateItemPractice, practiceCell, hintRepairDue, hintHammerDue } from '../src/game/guideTriggers.js';
import { layoutRebirth, rebirthGuideRect } from '../src/render/ui/rebirthPopup.js';
import { layoutPrepPopup, prepGuideRect } from '../src/render/ui/prepPopup.js';
import { stonesFor } from '../src/core/rebirth/rebirth.js';
import { ko } from '../src/config/locales/ko.js';
import { en } from '../src/config/locales/en.js';
import { ja } from '../src/config/locales/ja.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf-8'));
const CFG = read('../config/guide.json');
const REBIRTH = read('../config/rebirth.json');
const RANKING = read('../config/ranking.json');
const DELAY = CFG.inputDelayMs;

test('menuTour: info 7개는 탭으로, 8번은 모드 팝업 이벤트, 9번은 게임 시작 이벤트로 끝(done)', () => {
  const g = new Guide(CFG, 'menuTour', { hasServer: () => true }); // 서버 있는 빌드 - normalLocal(서버 없는 빌드 전용)은 건너뜀
  assert.equal(g.steps.length, 10);
  for (let i = 0; i < 7; i++) {
    assert.equal(g.step.type, 'info', g.step.id);
    g.update(DELAY);
    assert.equal(g.tapAt(false), 'next');
  }
  assert.equal(g.step.id, 'play');
  g.update(DELAY);
  assert.equal(g.tapAt(false), 'block', '구멍 밖은 삼킴');
  assert.equal(g.blocked, 1, '손가락 강조');
  assert.equal(g.tapAt(true), 'pass');
  g.onEvent('gameStart'); // 기다리는 이벤트가 아니면 그대로
  assert.equal(g.step.id, 'play');
  g.onEvent('modePopupOpen');
  assert.equal(g.step.id, 'normal');
  g.update(DELAY);
  assert.equal(g.tapAt(true), 'pass');
  g.onEvent('gameStart');
  assert.ok(g.finished);
  assert.equal(g.result, 'done');
  assert.equal(g.step, null);
});

test('입력 지연과 타자: 나타난 뒤 inputDelayMs 동안 무시, 타자 중 탭 = 전체 표시', () => {
  const g = new Guide(CFG, 'menuTour');
  g.update(DELAY - 1);
  assert.equal(g.tapAt(false, 100), 'block');
  g.update(1);
  assert.equal(g.tapAt(false, 100), 'block', '30ms x 100자 = 아직 타자 중');
  assert.ok(g.revealed);
  assert.equal(g.tapAt(false, 100), 'next');
  assert.equal(g.index, 1);
  assert.equal(g.revealed, false, '다음 스텝은 다시 타자');
  // 다 친 뒤면 바로 다음
  g.update(DELAY + 100 * CFG.typeMsPerChar);
  assert.equal(g.tapAt(false, 100), 'next');
});

test('skip = skip 결과, choice: 0 = 다음, 1 = later', () => {
  const g = new Guide(CFG, 'menuTour');
  g.skip();
  assert.ok(g.finished);
  assert.equal(g.result, 'skip');
  assert.equal(g.tapAt(true), 'block');

  const cfg = { ...CFG, guides: { t: { steps: [
    { id: 'a', type: 'choice', target: null, textKey: 'x', choices: ['go', 'later'] },
    { id: 'b', type: 'wait', target: null, event: 'menuArrived' },
  ] } } };
  const c = new Guide(cfg, 't');
  assert.equal(c.choose(0), 'next');
  assert.equal(c.step.id, 'b');
  assert.equal(c.choose(0), null, 'choice 스텝이 아니면 무시');
  c.update(DELAY);
  assert.equal(c.tapAt(true), 'block', 'wait는 입력을 삼킨다');
  c.onEvent('menuArrived');
  assert.equal(c.result, 'done');
  const l = new Guide(cfg, 't');
  assert.equal(l.choose(1), 'later');
  assert.equal(l.result, 'later');
});

test('migrateGuideSave: docs/guide.md 1-3 표', () => {
  const floors = { comp: RANKING.comp.unlockBestFloor, rebirth: REBIRTH.unlockFloor };
  const m = (saved) => migrateGuideSave(saved, floors);
  assert.deepEqual(m(null), { seen: [], pending: [] }, '새 설치');
  assert.deepEqual(m({ bestFloor: 1, tutorial: { done: false } }), { seen: [], pending: [] });
  assert.deepEqual(m({ bestFloor: 1, tutorial: { done: true } }), { seen: ['menuTour', 'growth'], pending: [] });
  assert.deepEqual(m({ bestFloor: 2, tutorial: { done: false } }), { seen: ['menuTour', 'growth'], pending: [] });
  assert.deepEqual(m({ bestFloor: floors.comp - 1 }).seen, ['menuTour', 'growth']);
  assert.deepEqual(m({ bestFloor: floors.comp }), { seen: ['menuTour', 'growth', 'comp'], pending: [], compPlayed: true }, '이미 경쟁이 열린 유저 = 빨간 점 없음');
  assert.deepEqual(m({ bestFloor: floors.rebirth - 1, rebirth: { count: 0 } }), { seen: ['menuTour', 'growth', 'comp'], pending: [], compPlayed: true });
  assert.deepEqual(m({ bestFloor: floors.rebirth, rebirth: { count: 0 } }), { seen: ['menuTour', 'growth', 'comp'], pending: ['rebirth'], compPlayed: true });
  assert.deepEqual(m({ bestFloor: floors.rebirth }).pending, ['rebirth'], '환생 블록 없음 = 0회');
  assert.deepEqual(m({ bestFloor: floors.rebirth + 100, rebirth: { count: 1 } }).seen, ['menuTour', 'growth', 'comp', 'rebirth', 'rebirthPerks'], '이미 환생한 유저 = 특성 안내도 본 것으로');
  assert.deepEqual(migrateGuideSave({ bestFloor: 999 }), { seen: ['menuTour', 'growth'], pending: [] }, '설정 없으면 경쟁·환생 줄은 건너뜀');
});

test('menuTourDue: 마을 + seen에 없음 + 다른 팝업·연출 없음', () => {
  const p = (seen) => ({ guide: { seen, pending: [] } });
  assert.equal(menuTourDue(p([]), 'menu'), true);
  assert.equal(menuTourDue(p([]), 'menu', true), false, '팝업·연출 중');
  assert.equal(menuTourDue(p([]), 'game'), false);
  assert.equal(menuTourDue(p(['menuTour']), 'menu'), false);
  assert.equal(menuTourDue({}, 'menu'), false, 'initGuide 전(설정 로드 전)');
});

test('도움말: 환생 쪽은 경쟁 모드 다음, feature로 거른다', async () => {
  globalThis.Image ??= class {};
  const { MainMenuScreen } = await import('../src/render/mainMenuScreen.js');
  for (const loc of [ko, en, ja]) {
    const pages = loc.menu.help.pages;
    const i = pages.findIndex((p) => p.feature === 'rebirth');
    assert.ok(i > 0);
    assert.equal(pages[i - 1], pages.find((p) => p.body[0] === pages[i - 1].body[0]));
  }
  assert.equal(ko.menu.help.pages[ko.menu.help.pages.findIndex((p) => p.feature === 'rebirth') - 1].title, '경쟁 모드');
  const m = new MainMenuScreen();
  const all = m._helpPages();
  assert.ok(all.some((p) => p.feature === 'rebirth'));
  m.helpFeatureOn = (f) => f !== 'rebirth';
  const off = m._helpPages();
  assert.equal(off.length, all.length - 1);
  assert.ok(!off.some((p) => p.feature === 'rebirth'));
});

test('도움말 환생 쪽 숫자 = config/rebirth.json 지금 값(바뀌면 글도 고친다)', () => {
  const s = (f) => stonesFor(REBIRTH, f);
  const pct = Math.round(REBIRTH.stones.nonRecordMul * 100);
  const ko3 = ko.menu.help.pages.find((p) => p.feature === 'rebirth').body.join(' ');
  const en3 = en.menu.help.pages.find((p) => p.feature === 'rebirth').body.join(' ');
  assert.ok(ko3.includes(`${REBIRTH.unlockFloor}층 이상`));
  assert.ok(ko3.includes(`500층 ${s(500)}개, 700층 ${s(700)}개, 999층 ${s(999)}개`), ko3);
  assert.ok(ko3.includes(`${pct}%`));
  assert.ok(ko3.includes(`${REBIRTH.start.climbBase}층쯤`));
  assert.ok(en3.includes(`floor ${REBIRTH.unlockFloor}`));
  assert.ok(en3.includes(`${s(500)} at floor 500, ${s(700)} at 700, ${s(999)} at 999`));
  assert.ok(en3.includes(`${pct}%`) && en3.includes(`about ${REBIRTH.start.climbBase} floors`));
});

test('growthDue: 1층 클리어 정비 팝업만, 연습·경쟁·seen·팝업 중이면 아님', () => {
  const p = (seen = []) => ({ guide: { seen, pending: [] } });
  const c = (o = {}) => ({ floor: 1, practice: false, comp: null, ...o });
  const clear = { context: 'floorClear' };
  assert.equal(growthDue(p(), c(), clear), true);
  assert.equal(growthDue(p(), c({ floor: 2 }), clear), false);
  assert.equal(growthDue(p(), c({ practice: true }), clear), false);
  assert.equal(growthDue(p(), c({ comp: {} }), clear), false);
  assert.equal(growthDue(p(['growth']), c(), clear), false);
  assert.equal(growthDue(p(), c(), clear, true), false, '이야기·획득 팝업 중');
  assert.equal(growthDue(p(), c(), { context: 'defeat' }), false);
  assert.equal(growthDue(p(), c(), null), false);
  assert.equal(growthDue({}, c(), clear), false);
});

test('growth: 골드 부족(noGold)이면 3·4번 건너뜀, 정령 탭 잠김이면 6·7 대신 spiritLocked 한 장', () => {
  const ids = (conds) => {
    const g = new Guide(CFG, 'growth', conds);
    const out = [];
    for (let i = 0; i < 20 && !g.finished; i++) {
      out.push(g.step.id);
      g.update(DELAY);
      if (g.step.type === 'info') g.tapAt(false);
      else g.onEvent(g.step.event);
    }
    return out;
  };
  const open = { noGold: () => false, spiritLocked: () => false, spiritOpen: () => true };
  assert.deepEqual(ids(open), ['status', 'statues', 'upgrade', 'atk', 'all', 'spiritTab', 'spiritBody', 'next']);
  assert.deepEqual(ids({ ...open, noGold: () => true }), ['status', 'statues', 'all', 'spiritTab', 'spiritBody', 'next']);
  assert.deepEqual(ids({ ...open, spiritLocked: () => true, spiritOpen: () => false }), ['status', 'statues', 'upgrade', 'atk', 'all', 'spiritLocked', 'next']);
  assert.equal(CFG.guides.growth.seenOnStart, true, '중간 이탈도 seen(1층 클리어는 다시 안 옴)');
});

test('growth: 끝나면 정비 팝업 탭 기억을 석상 탭으로, 다른 가이드는 그대로', () => {
  assert.equal(prepTabAfterGuide('growth', 'spirit'), 'statue');
  assert.equal(prepTabAfterGuide('menuTour', 'spirit'), 'spirit');
});

test('prepGuideRect: floorClear 대상이 모두 화면 rect(scale 곱)로, 없는 대상은 null', () => {
  const L = layoutPrepPopup(360, 640, 'floorClear', 'statue');
  for (const name of ['prepStatus', 'prepStatues', 'prepUpgrade0', 'prepAtk0', 'prepAll', 'prepTabSpirit', 'prepNext']) {
    const r = prepGuideRect(L, name);
    assert.ok(r && r.width > 0 && r.y + r.height <= 640 + 1, name);
  }
  assert.equal(prepGuideRect(L, 'prepSpiritBody'), null, '석상 탭에선 정령 본문 없음');
  assert.ok(prepGuideRect(layoutPrepPopup(360, 640, 'floorClear', 'spirit'), 'prepSpiritBody'));
  const up = L.statue.rows[0].upgrade;
  assert.deepEqual(prepGuideRect(L, 'prepUpgrade0'), { x: up.x * L.scale, y: up.y * L.scale, width: up.width * L.scale, height: up.height * L.scale });
  assert.equal(prepGuideRect(L, 'nope'), null);
});

// 가이드 한 개를 조건대로 끝까지 돌려 지나간 스텝 id(choice는 choice 번호, info는 탭, tap·wait는 이벤트).
function walk(id, conds = {}, { choice = 0, from = null } = {}) {
  const g = new Guide(CFG, id, conds, from);
  const out = [];
  for (let i = 0; i < 30 && !g.finished; i++) {
    out.push(g.step.id);
    g.update(DELAY);
    if (g.step.type === 'choice') g.choose(choice);
    else if (g.step.type === 'info') g.tapAt(false);
    else g.onEvent(g.step.event);
  }
  return { ids: out, result: g.result };
}

const P = (guide, rebirth = { count: 0 }) => ({ guide: { seen: [], pending: [], ...guide }, rebirth });
const CLEAR = { context: 'floorClear' };
const CTRL = { practice: false, comp: null };

test('compDue: 클리어 팝업 + 열림 + 본 적·미룬 적 없음 + 팝업 없음 + 연습·경쟁 아님', () => {
  assert.equal(compDue(P(), CTRL, CLEAR, true), true);
  assert.equal(compDue(P(), CTRL, CLEAR, false), false, '서버 끊김 등으로 안 열림 = 대기');
  assert.equal(compDue(P(), CTRL, CLEAR, true, true), false, '이야기·보상 팝업 뒤에');
  assert.equal(compDue(P({ seen: ['comp'] }), CTRL, CLEAR, true), false);
  assert.equal(compDue(P({ pending: ['comp'] }), CTRL, CLEAR, true), false, '미뤘으면 클리어 팝업에선 다시 안 뜸(마을에서)');
  assert.equal(compDue(P(), { ...CTRL, practice: true }, CLEAR, true), false);
  assert.equal(compDue(P(), { ...CTRL, comp: {} }, CLEAR, true), false);
  assert.equal(compDue(P(), CTRL, { context: 'defeat' }, true), false);
});

test('rebirthDue: 보임 + 준비(core block null) + 0회 + 본 적·미룬 적 없음, 원격 끄기면 안 뜸', () => {
  const on = { visible: true, ready: true };
  assert.equal(rebirthDue(P(), CTRL, CLEAR, on), true);
  assert.equal(rebirthDue(P(), CTRL, CLEAR, { ...on, visible: false }), false, '스위치 off·원격 끄기');
  assert.equal(rebirthDue(P(), CTRL, CLEAR, { ...on, ready: false }), false, '아직 해금 층 전');
  assert.equal(rebirthDue(P({}, { count: 1 }), CTRL, CLEAR, on), false);
  assert.equal(rebirthDue(P({ pending: ['rebirth'] }), CTRL, CLEAR, on), false);
  assert.equal(rebirthDue(P({ seen: ['rebirth'] }), CTRL, CLEAR, on), false);
  assert.equal(rebirthDue(P(), CTRL, CLEAR, on, true), false, '보스 이야기·보상 팝업 뒤에');
});

test('comp: [마을로 가기] = 도착 이벤트 뒤 마을 파트, [나중에] = later, 미뤘던 건 villageFrom부터, 도전 불가면 closed', () => {
  const open = { compClosed: () => false, compOpen: () => true };
  assert.deepEqual(walk('comp', open), { ids: ['unlocked', 'arrive', 'play', 'rules', 'tries', 'go'], result: 'done' });
  assert.deepEqual(walk('comp', open, { choice: 1 }), { ids: ['unlocked'], result: 'later' });
  assert.deepEqual(walk('comp', open, { from: CFG.guides.comp.villageFrom }).ids, ['play', 'rules', 'tries', 'go']);
  assert.deepEqual(walk('comp', { compClosed: () => true, compOpen: () => false }).ids, ['unlocked', 'arrive', 'play', 'rules', 'tries', 'closed']);
  // 도착 전(문 페이드 중) 입력은 삼킨다
  const g = new Guide(CFG, 'comp', open);
  g.choose(0);
  g.update(DELAY);
  assert.equal(g.tapAt(true), 'block');
});

test('rebirth: 제단 -> [환생] -> 확인 팝업 줄 4개, [계속 오르기] = later; 특성 안내는 제단 팝업이 열려 있으면 제단 건너뜀', () => {
  assert.deepEqual(walk('rebirth').ids, ['ready', 'arrive', 'altar', 'button', 'stones', 'reset', 'next', 'hold']);
  assert.equal(walk('rebirth', {}, { choice: 1 }).result, 'later');
  assert.deepEqual(walk('rebirth', {}, { from: CFG.guides.rebirth.villageFrom }).ids, ['altar', 'button', 'stones', 'reset', 'next', 'hold']);
  assert.deepEqual(walk('rebirthPerks', { villagePrepOpen: () => true }).ids, ['button', 'stones', 'oath']);
  assert.deepEqual(walk('rebirthPerks', { villagePrepOpen: () => false }).ids, ['altar', 'button', 'stones', 'oath']);
});

test('pendingVillageGuide: 미룬 경쟁은 열려 있을 때, 미룬 환생은 보일 때만(원격 끄기면 pending 그대로 대기)', () => {
  const on = { compUnlocked: true, rebirthVisible: true };
  assert.equal(pendingVillageGuide(P(), on), null);
  assert.equal(pendingVillageGuide(P({ pending: ['comp'] }), on), 'comp');
  assert.equal(pendingVillageGuide(P({ pending: ['comp'] }), { ...on, compUnlocked: false }), null);
  assert.equal(pendingVillageGuide(P({ pending: ['rebirth'] }), on), 'rebirth');
  assert.equal(pendingVillageGuide(P({ pending: ['rebirth'] }), { ...on, rebirthVisible: false }), null);
  assert.equal(pendingVillageGuide(P({ pending: ['rebirth'] }, { count: 1 }), on), null, '그 사이 직접 환생함');
});

test('rebirthPerksDue: 1회 이상 + 안 봄 + 보임 + 마을에 팝업 없음 또는 제단 팝업만', () => {
  const o = { visible: true, prepContext: null };
  assert.equal(rebirthPerksDue(P({}, { count: 1 }), o), true);
  assert.equal(rebirthPerksDue(P({}, { count: 1 }), { ...o, prepContext: 'village' }), true, '환생 직후 제단 팝업 그대로');
  assert.equal(rebirthPerksDue(P({}, { count: 1 }), { ...o, prepContext: 'vault' }), false);
  assert.equal(rebirthPerksDue(P({}, { count: 0 }), o), false);
  assert.equal(rebirthPerksDue(P({ seen: ['rebirthPerks'] }, { count: 1 }), o), false);
  assert.equal(rebirthPerksDue(P({}, { count: 1 }), { ...o, visible: false }), false, '원격 끄기');
  assert.equal(rebirthPerksDue(P({}, { count: 1 }), { ...o, busy: true }), false);
});

test('빨간 점: 경쟁 = 열림 + (미룸 또는 판 안 해 봄), 제단 = 환생 미룸 + 보임', () => {
  assert.equal(compBadge({ seen: [], pending: [] }, true), true, '열렸고 아직 경쟁 판 안 함');
  assert.equal(compBadge({ seen: ['comp'], pending: [], compPlayed: true }, true), false, '첫 경쟁 판 뒤 꺼짐');
  assert.equal(compBadge({ seen: [], pending: ['comp'], compPlayed: true }, true), true);
  assert.equal(compBadge({ seen: [], pending: ['comp'] }, false), false, '안 열렸으면 없음');
  assert.equal(altarBadge({ seen: [], pending: ['rebirth'] }, true), true);
  assert.equal(altarBadge({ seen: ['rebirth'], pending: [] }, true), false, '확인 팝업을 열면 seen = 꺼짐');
  assert.equal(altarBadge({ seen: [], pending: ['rebirth'] }, false), false, '원격 끄기');
});

test('rebirthGuideRect: 확인·특성 팝업 줄이 화면 rect, growth 1번은 환생 버튼 빼고 골드만', () => {
  const c = layoutRebirth(360, 640, 'confirm');
  for (const n of ['rbStones', 'rbReset', 'rbNext', 'rbOk']) assert.ok(rebirthGuideRect(c, n)?.width > 0, n);
  assert.equal(rebirthGuideRect(c, 'rbHead'), null);
  const p = layoutRebirth(360, 640, 'perks');
  for (const n of ['rbHead', 'rbPerk0']) assert.ok(rebirthGuideRect(p, n)?.width > 0, n);
  const L = layoutPrepPopup(360, 640, 'floorClear', 'statue', true);
  const gold = L.goldChip;
  assert.deepEqual(prepGuideRect(L, 'prepStatus'), { x: gold.x * L.scale, y: gold.y * L.scale, width: gold.width * L.scale, height: gold.height * L.scale });
  assert.ok(prepGuideRect(L, 'prepRebirth'));
});

// 서버 없는 빌드(itch·스테이징): requiresServer 스텝(출석·이벤트·우편, 랭킹, "경쟁은 20층") 건너뜀, 나머지 순서 그대로.
test('menuTour: noServer면 requiresServer 스텝을 건너뛰고 normalLocal(경쟁 문구 없음)로, 서버 있으면 원래 스텝 전부', () => {
  const real = JSON.parse(readFileSync(new URL('../config/guide.json', import.meta.url), 'utf8'));
  const walk = (noServer) => {
    const g = new Guide(real, 'menuTour', { noServer: () => noServer, hasServer: () => !noServer });
    const ids = [];
    for (let n = 0; !g.finished && n < 20; n++) {
      ids.push(g.step.id);
      if (g.step.type === 'info') g._enter(g.index + 1);
      else g.onEvent(g.step.event);
    }
    return [ids, g.result];
  };
  assert.deepEqual(walk(false), [['welcome', 'currency', 'daily', 'settings', 'altar', 'chest', 'ranking', 'play', 'normal'], 'done']);
  assert.deepEqual(walk(true), [['welcome', 'currency', 'settings', 'altar', 'chest', 'play', 'normalLocal'], 'done']);
  const step = (id) => real.guides.menuTour.steps.find((s) => s.id === id);
  const { id: _a, textKey: _b, requiresServer: _c, ...normal } = step('normal');
  const { id: _d, textKey: _e, skipIf: _f, ...local } = step('normalLocal');
  assert.deepEqual(local, normal); // 같은 자리·같은 동작, 문구만 다름
  assert.equal(real.guides.comp.requiresServer, true); // 경쟁 해금 안내는 main.js startGuide가 아예 안 연다
});

// ---- 아이템 가이드(docs/playtest-2026-12.md C) ----
const invOf = (bar, items, used = {}) => ({ hotbar: () => bar, has: (id) => (items[id] ?? 0) > 0, usedCount: (id) => used[id] ?? 0 });
const ps = (o = {}) => ({ tutorial: { done: true }, guide: { seen: ['menuTour', 'growth'], pending: [] }, inventory: invOf(['scythe_h', 'hammer', 'repair'], { scythe_h: 3, hammer: 3, repair: 3 }), ...o });

test('itemPracticeDue: 2층 + growth 본 뒤 + 안 봄 + 튜토리얼 끝 + 망치(없으면 낫), 연습·경쟁·다른 층은 아님, 다시 보기는 아무 층', () => {
  assert.equal(itemPracticeDue(ps(), { floor: 2 }), true);
  assert.equal(itemPracticeDue(ps(), { floor: 3 }), false);
  assert.equal(itemPracticeDue(ps(), { floor: 2, practice: true }), false);
  assert.equal(itemPracticeDue(ps(), { floor: 2, comp: {} }), false);
  assert.equal(itemPracticeDue(ps({ tutorial: { done: false } }), { floor: 2 }), false);
  assert.equal(itemPracticeDue(ps({ guide: { seen: ['menuTour'], pending: [] } }), { floor: 2 }), false, 'growth 전');
  assert.equal(itemPracticeDue(ps({ guide: { seen: ['growth', 'itemPractice'], pending: [] } }), { floor: 2 }), false);
  assert.equal(itemPracticeDue(ps({ inventory: invOf(['repair'], { repair: 3 }) }), { floor: 2 }), false, '망치·낫 없음');
  assert.equal(itemPracticeDue(ps({ guide: { seen: ['growth', 'itemPractice'], pending: [], replay: 'itemPractice' } }), { floor: 40 }), true);
  assert.equal(practiceItemOf(invOf(['scythe_h', 'hammer'], { scythe_h: 1, hammer: 1 })), 'hammer');
  assert.equal(practiceItemOf(invOf(['scythe_h', 'hammer'], { scythe_h: 1, hammer: 0 })), 'scythe_h');
});

test('migrateItemPractice: 최고 3층 이상 기존 세이브 = 본 것으로(1번만), 2층 이하는 그대로', () => {
  const g = { seen: ['growth'], pending: [] };
  assert.equal(migrateItemPractice(g, 2), false);
  assert.equal(migrateItemPractice(g, 3), true);
  assert.equal(migrateItemPractice(g, 30), false);
  assert.deepEqual(g.seen, ['growth', 'itemPractice']);
});

test('practiceCell: 방해물 칸(가운데 가까운 것) 우선, 없으면 가운데 일반 잼(특수·빈 칸 제외)', () => {
  const n = 7 * 7;
  const board = { rows: 7, cols: 7, grid: Array(n).fill(0), specials: Array(n).fill(null), occupants: Array(n).fill(null) };
  board.specials[24] = { kind: 'line' };
  const c = practiceCell(board);
  assert.equal(Math.abs(c.row - 3) + Math.abs(c.col - 3), 1, '가운데(특수)는 건너뛰고 옆 칸');
  board.occupants[0] = { type: 'crate' };
  assert.deepEqual(practiceCell(board), { row: 0, col: 0 });
});

test('상황 힌트: 수리 = 성벽 50% 미만 + 핫바 + 안 써 봄 + 안 봄, 망치 = 방해물 있음, 연습·경쟁은 없음', () => {
  assert.equal(hintRepairDue(ps(), {}, 0.49), true);
  assert.equal(hintRepairDue(ps(), {}, 0.5), false);
  assert.equal(hintRepairDue(ps({ inventory: invOf(['repair'], { repair: 1 }, { repair: 1 }) }), {}, 0.1), false, '써 봄');
  assert.equal(hintRepairDue(ps({ guide: { seen: ['hintRepair'], pending: [] } }), {}, 0.1), false);
  assert.equal(hintRepairDue(ps(), { comp: {} }, 0.1), false);
  assert.equal(hintHammerDue(ps(), {}, true), true);
  assert.equal(hintHammerDue(ps(), {}, false), false);
  assert.equal(hintHammerDue(ps({ inventory: invOf(['repair'], { repair: 1 }) }), {}, true), false);
});

test('itemPractice 스텝: 망치 = 슬롯 탭(itemAim) -> 칸 탭(itemUsed) -> 망치 설명 -> 낫 -> 수리, 낫 연습이면 낫 설명 한 장', () => {
  const run = (conds) => {
    const g = new Guide(CFG, 'itemPractice', conds);
    const ids = [];
    while (!g.finished) {
      ids.push(g.step.id);
      g.update(DELAY);
      if (g.step.type === 'tap') g.onEvent(g.step.event);
      else g.tapAt(false);
    }
    return ids;
  };
  const hammer = { practiceHammer: () => true, practiceScythe: () => false, noScytheTip: () => false, noRepair: () => false };
  assert.deepEqual(run(hammer), ['intro', 'slotHammer', 'cell', 'doneHammer', 'scythe', 'repair']);
  const scythe = { practiceHammer: () => false, practiceScythe: () => true, noScytheTip: () => true, noRepair: () => true };
  assert.deepEqual(run(scythe), ['intro', 'slotScythe', 'cell', 'doneScythe']);
  for (const L of [ko, en, ja]) for (const s of CFG.guides.itemPractice.steps) assert.ok(L.guide[s.textKey.split('.')[0]][s.textKey.split('.')[1]].body, s.textKey);
});
