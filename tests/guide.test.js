// 가이드(docs/guide.md) - 스텝 머신(src/tutorial/guide.js), 마이그레이션·조건(src/game/guideTriggers.js), 도움말 환생 쪽.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Guide } from '../src/tutorial/guide.js';
import { migrateGuideSave, menuTourDue, growthDue, prepTabAfterGuide } from '../src/game/guideTriggers.js';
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
  const g = new Guide(CFG, 'menuTour');
  assert.equal(g.steps.length, 9);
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
  assert.deepEqual(m({ bestFloor: floors.comp }).seen, ['menuTour', 'growth', 'comp']);
  assert.deepEqual(m({ bestFloor: floors.rebirth - 1, rebirth: { count: 0 } }), { seen: ['menuTour', 'growth', 'comp'], pending: [] });
  assert.deepEqual(m({ bestFloor: floors.rebirth, rebirth: { count: 0 } }), { seen: ['menuTour', 'growth', 'comp'], pending: ['rebirth'] });
  assert.deepEqual(m({ bestFloor: floors.rebirth }), { seen: ['menuTour', 'growth', 'comp'], pending: ['rebirth'] }, '환생 블록 없음 = 0회');
  assert.deepEqual(m({ bestFloor: floors.rebirth + 100, rebirth: { count: 1 } }), { seen: ['menuTour', 'growth', 'comp', 'rebirth'], pending: [] });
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
