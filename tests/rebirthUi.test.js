// 환생 화면(docs/rebirth.md 9장): 팝업 배치(카드 안·안 겹침·터치 크기), 판정, 연출 시간, 정비 팝업 입구 자리, 특성 효과 글자.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layoutRebirth, hitRebirth, rebirthFx, FX_HALF_MS } from '../src/render/ui/rebirthPopup.js';
import { layoutPrepPopup, hitPrepPopup } from '../src/render/ui/prepPopup.js';
import { perkFxText, nextStoneStep } from '../src/game/rebirthUi.js';
import { PERK_IDS, stonesFor } from '../src/core/rebirth/rebirth.js';
import { setLocale } from '../src/config/i18n.js';

const CFG = JSON.parse(readFileSync(new URL('../config/rebirth.json', import.meta.url), 'utf8'));
const within = (r, o) => r.x >= o.x && r.y >= o.y && r.x + r.width <= o.x + o.width && r.y + r.height <= o.y + o.height;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const center = (L, r) => [(r.x + r.width / 2) * L.scale, (r.y + r.height / 2) * L.scale];

for (const [w, h] of [[540, 960], [360, 640], [540, 1170]]) {
  test(`확인·특성 팝업 배치 ${w}x${h}: 카드 안, 서로 안 겹침, 버튼 44 이상, 판정`, () => {
    const c = layoutRebirth(w, h, 'confirm');
    const parts = [c.stones, c.reset, c.keep, c.next, c.check, c.cancel, c.ok];
    parts.forEach((r) => assert.ok(within(r, c.card), JSON.stringify(r)));
    parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b))));
    for (const r of [c.cancel, c.ok, c.check]) assert.ok(r.height >= 44);
    assert.deepEqual(hitRebirth(c, ...center(c, c.ok), PERK_IDS), { type: 'ok' });
    assert.deepEqual(hitRebirth(c, ...center(c, c.check), PERK_IDS), { type: 'check' });
    assert.equal(hitRebirth(c, ...center(c, c.stones), PERK_IDS), null, '카드 안 빈 곳 = 아무것도');
    assert.deepEqual(hitRebirth(c, 1, 1, PERK_IDS), { type: 'cancel' }, '카드 밖 = 닫기');

    const p = layoutRebirth(w, h, 'perks');
    p.rows.forEach((row, i) => {
      assert.ok(within(row.card, p.card));
      assert.ok(within(row.btn, row.card) && row.btn.height >= 44);
      if (i) assert.ok(!overlaps(row.card, p.rows[i - 1].card));
      assert.deepEqual(hitRebirth(p, ...center(p, row.btn), PERK_IDS), { type: 'buy', id: PERK_IDS[i] });
    });
    assert.deepEqual(hitRebirth(p, ...center(p, p.close), PERK_IDS), { type: 'close' });
  });
}

test('정비 팝업 입구: 수호자 탭 + 켜짐일 때만, 상황 글자 대신, 탭과 안 겹침', () => {
  for (const ctx of ['village', 'floorClear', 'defeat', 'towerTap']) {
    const off = layoutPrepPopup(540, 960, ctx, 'statue');
    assert.equal(off.rebirth, null);
    assert.ok(off.status);
    const on = layoutPrepPopup(540, 960, ctx, 'statue', true);
    assert.ok(on.rebirth && on.status == null);
    for (const r of Object.values(on.tabs)) assert.ok(!overlaps(on.rebirth, r));
    assert.ok(!overlaps(on.rebirth, on.goldChip));
    assert.deepEqual(hitPrepPopup(on, (on.rebirth.x + 10) * on.scale, (on.rebirth.y + 10) * on.scale), { type: 'rebirth' });
    assert.equal(layoutPrepPopup(540, 960, ctx, 'spirit', true).rebirth, null, '다른 탭엔 없음');
  }
  assert.equal(layoutPrepPopup(540, 960, 'vault', 'vault', true).rebirth, null);
});

test('연출: 0.6초 사라짐 -> 0.6초 다시 나타남, 1.2초에 끝', () => {
  assert.equal(rebirthFx(0, 0).guardian, 1);
  assert.equal(rebirthFx(FX_HALF_MS - 1, 0).guardian < 0.01, true);
  assert.equal(rebirthFx(FX_HALF_MS, 0).guardian, 0);
  assert.equal(rebirthFx(FX_HALF_MS * 1.5, 0).guardian, 0.5);
  assert.equal(rebirthFx(FX_HALF_MS * 2, 0).done, true);
  assert.ok(rebirthFx(FX_HALF_MS, 0).screen > rebirthFx(100, 0).screen, '화면 페이드는 가운데가 가장 밝다');
});

test('특성 효과 글자: 배율·다시 오르는 층(최소 30)·퍼센트', () => {
  setLocale('ko');
  assert.equal(perkFxText(CFG, 'atk', 0), '×1.00');
  assert.equal(perkFxText(CFG, 'atk', 1), '×1.10');
  assert.equal(perkFxText(CFG, 'start', 0), '70층');
  assert.equal(perkFxText(CFG, 'start', 5), '30층');
  assert.equal(perkFxText(CFG, 'gold', 3), '+30%');
  assert.equal(perkFxText(CFG, 'wall', 20), '+100%');
  assert.match(perkFxText(CFG, 'atk', 80), /^×\d/); // 2048배 - 줄임 표기
});

test('환생석이 처음 늘어나는 가장 가까운 층: 1000층은 +0 대신 "3층 더 가면 +1"', () => {
  assert.deepEqual(nextStoneStep(CFG, 1000, 0), { d: 3, n: 1 });
  for (const [best, before] of [[500, 0], [700, 0], [999, 0], [1500, 0], [1500, 1400]]) {
    const { d, n } = nextStoneStep(CFG, best, before);
    assert.ok(n > 0);
    for (let k = 1; k < d; k++) assert.equal(stonesFor(CFG, best + k, before), stonesFor(CFG, best, before), `${best}+${k}`);
    assert.equal(stonesFor(CFG, best + d, before) - stonesFor(CFG, best, before), n);
  }
});
