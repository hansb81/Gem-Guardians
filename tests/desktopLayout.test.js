// 데스크탑 스트립 창 배치(desktop/layout.cjs, docs/desktop.md 4장) - Electron 없이 가짜 모니터로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const L = createRequire(import.meta.url)('../desktop/layout.cjs');
const S = { position: 'center', panelSide: 'right', raise: 0, panelCollapsed: false };

// 1920x1080 물리 화면을 배율 sf로 본 DIP 모니터. tb = 작업표시줄 {edge, px(물리)}.
function display(sf, tb = { edge: 'bottom', px: 48 * sf }, id = 1, x = 0) {
  const w = Math.round(1920 / sf);
  const h = Math.round(1080 / sf);
  const t = tb.edge === 'none' ? 0 : Math.round(tb.px / sf);
  const wa = { x, y: 0, width: w, height: h };
  if (tb.edge === 'bottom') wa.height -= t;
  if (tb.edge === 'top') (wa.y += t), (wa.height -= t);
  if (tb.edge === 'left') (wa.x += t), (wa.width -= t);
  if (tb.edge === 'right') wa.width -= t;
  return { id, bounds: { x, y: 0, width: w, height: h }, workArea: wa, scaleFactor: sf };
}
const bottomOf = (b) => b.y + b.height;

test('작업표시줄 아래: 창 아래 = workArea 아래(틈·겹침 없음), 100/125/150%', () => {
  for (const sf of [1, 1.25, 1.5]) {
    const d = display(sf);
    const { bounds, layout } = L.stripLayout(d, S);
    assert.equal(bottomOf(bounds), d.workArea.y + d.workArea.height, `sf ${sf}`);
    assert.equal(layout.taskbarEdge, 'bottom');
    assert.equal(layout.autoHide, false);
    assert.equal(layout.scaleFactor, sf);
    // 스트립·패널은 창 아래쪽에 맞춘다
    assert.equal(layout.stripRect.y + layout.stripRect.height, bounds.height);
    assert.equal(layout.panelRect.y + layout.panelRect.height, bounds.height);
  }
});

test('창 크기 1108x360, 스트립 740x56 / 패널 360x360 / 사이 8, 가운데', () => {
  const d = display(1);
  const { bounds, layout } = L.stripLayout(d, S);
  assert.deepEqual([bounds.width, bounds.height], [1108, 360]);
  assert.deepEqual(layout.stripRect, { x: 0, y: 304, width: 740, height: 56 });
  assert.deepEqual(layout.panelRect, { x: 748, y: 0, width: 360, height: 360 });
  assert.deepEqual(layout.tabRect, { x: 748, y: 304, width: 56, height: 56 });
  assert.equal(bounds.x, (1920 - 1108) / 2);
  assert.equal(layout.headroom, 24);
});

test('팝업으로 펼치면 패널만 위로 614, 창 아래·스트립 자리는 그대로', () => {
  const d = display(1);
  const a = L.stripLayout(d, S);
  const b = L.stripLayout(d, S, true);
  assert.equal(b.bounds.height, 614);
  assert.equal(bottomOf(b.bounds), bottomOf(a.bounds));
  assert.equal(b.layout.panelRect.height, 614);
  assert.equal(b.layout.panelRect.y, 0);
  assert.equal(b.bounds.y + b.layout.stripRect.y, a.bounds.y + a.layout.stripRect.y);
});

test('패널 = 모바일 frame 조각: 보드 위 24 = 패널 위, 보드+핫바 32가 패널 안', async () => {
  const { computeLayout } = await import('../src/render/layout.js');
  const lay = computeLayout(360, 640, 7, 7);
  assert.equal(L.PANEL_W, 360);
  assert.equal(L.PANEL_FRAME_TOP, Math.floor(lay.board.y - 24));
  assert.ok(lay.board.y + lay.board.height + 2 + 32 <= L.PANEL_FRAME_BOTTOM);
  assert.ok(L.PANEL_FRAME_BOTTOM <= 640);
});

test('퍼즐 왼쪽: 패널 0, 스트립은 그 오른쪽, 탭은 스트립에 붙는다', () => {
  const { layout } = L.stripLayout(display(1), { ...S, panelSide: 'left' });
  assert.equal(layout.panelRect.x, 0);
  assert.equal(layout.stripRect.x, 368);
  assert.equal(layout.tabRect.x + layout.tabRect.width, 360);
});

test('위치 왼쪽·오른쪽 = workArea 가장자리에서 16', () => {
  const d = display(1, { edge: 'left', px: 48 });
  const l = L.stripLayout(d, { ...S, position: 'left' }).bounds;
  assert.equal(l.x, d.workArea.x + 16);
  const r = L.stripLayout(d, { ...S, position: 'right' }).bounds;
  assert.equal(r.x + r.width, d.workArea.x + d.workArea.width - 16);
});

test('작업표시줄 위·왼·오른쪽·자동 숨김: 창 아래 = 화면 아래 - 4 - 위로 올리기', () => {
  for (const edge of ['top', 'left', 'right', 'none']) {
    const d = display(1.25, { edge, px: 60 });
    const { bounds, layout } = L.stripLayout(d, { ...S, raise: 24 });
    assert.equal(bottomOf(bounds), d.bounds.height - 4 - 24, edge);
    assert.equal(layout.autoHide, edge === 'none', edge);
    if (edge !== 'none') assert.equal(layout.taskbarEdge, edge);
  }
});

test('좁은 화면은 스트립 폭만 줄인다(최소 480)', () => {
  const narrow = { id: 1, bounds: { x: 0, y: 0, width: 1000, height: 700 }, workArea: { x: 0, y: 0, width: 1000, height: 660 }, scaleFactor: 1 };
  const { bounds, layout } = L.stripLayout(narrow, S);
  assert.equal(layout.stripRect.width, 1000 - 32 - 8 - 360);
  assert.equal(bounds.width, layout.stripRect.width + 8 + 360);
  const tiny = { ...narrow, bounds: { ...narrow.bounds, width: 640 }, workArea: { ...narrow.workArea, width: 640 } };
  assert.equal(L.stripLayout(tiny, S).layout.stripRect.width, 480);
});

test('모니터 선택: 없는 id(떼어 냄)면 주 모니터', () => {
  const a = display(1, undefined, 1);
  const b = display(1.5, undefined, 2, 1920);
  assert.equal(L.pickDisplay([a, b], a, 2), b);
  assert.equal(L.pickDisplay([a], a, 2), a);
  assert.equal(L.pickDisplay([a, b], a, null), a);
  // 오른쪽 모니터 기준 배치
  const { bounds } = L.stripLayout(b, S);
  assert.ok(bounds.x >= 1920 && bounds.x + bounds.width <= 1920 + b.bounds.width);
});

test('세로 창을 키우면 작업 영역 안으로 당긴다', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1032 };
  assert.deepEqual(L.clampInto({ x: 1217, y: 302, width: 506, height: 928 }, wa), { x: 1217, y: 104, width: 506, height: 928 });
  assert.deepEqual(L.clampInto({ x: 1800, y: -20, width: 405, height: 748 }, wa), { x: 1515, y: 0, width: 405, height: 748 });
});

test('세로 모드 크기: 작게·보통 고정(+제목줄 28), 크게 = 높이 90% 9:16, 안 들어가면 크게', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1032 };
  assert.deepEqual(L.portraitSize('small', wa), { width: 405, height: 748 });
  assert.deepEqual(L.portraitSize('medium', wa), { width: 540, height: 988 });
  const lg = L.portraitSize('large', wa);
  assert.equal(lg.height, Math.floor(1032 * 0.9));
  assert.equal(lg.width, Math.round(((lg.height - 28) * 9) / 16));
  const laptop = { x: 0, y: 0, width: 1366, height: 728 };
  assert.deepEqual(L.portraitSize('medium', laptop), L.portraitSize('large', laptop));
});
