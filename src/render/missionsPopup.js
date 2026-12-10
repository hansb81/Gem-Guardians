// 임무 팝업(docs/missions.md 7장, 시안 mockups/missions.html A 목록형) + 전투 완료 띠.
// 메뉴 팝업 하나(mainMenuScreen.popup === 'missions', 이벤트 팝업 틀 520x640)로 그리고, 입력도 메뉴 팝업 분기와 같은 방식
// (missionsPointerDown이 action 문자열을 돌려주면 main.js가 처리). 좌표는 전부 540x960 basis.
// 그리기 도구는 메뉴 화면(m)의 것을 그대로 쓴다: _nine·_sprite·_text·_measure·_toScreen·_imgAt·itemIcons.
// 그림은 assets/ui/missions/manifest.json files에 있으면 그것(키 missions/<이름>.png), 없으면 회색 자리 표시.
// 메뉴 버튼·문장은 메뉴 팩(menu/btn_missions, menu/emblem_missions - mainMenuScreen이 출석과 같은 방식으로 그린다).
// v = src/game/missions.js view() - { online, busy, d, w, ach }.
import { t } from '../config/i18n.js';
import { getUi, getUiMeta, uiReady, pressButton, drawText, drawNine, textWidth } from './uiKit.js';
import { formatNum } from './formatNum.js';
import { getFontString } from '../config/fonts.js';

export const MISSIONS_POPUP_SIZE = [520, 640];
export const MISSION_TABS = ['daily', 'weekly', 'ach'];
const C = {
  outline: '#0d0a10', bg1: '#221c2b', bg2: '#3b3347', bg3: '#655a74', bone: '#e8dcc0', dim: '#a59cb2',
  gold: '#c28a20', goldL: '#f2d264', brnM: '#7a5212', grn: '#3a8a3c', grnM: '#1c5228', grnL: '#9cd872', grnD: '#0c2814',
  redD: '#3a0814', redM: '#741426', redL: '#ec6a6a', pur: '#7a3cae', purM: '#48206e', purL: '#c48ce6', purD: '#220e38', blueL: '#8cc4ee',
};
const TAB = { y: 76, h: 42, w: 154, gap: 5 };
const BODY = { x: 24, y: 116, w: 472, h: 504 };
const PANE = { x: 36, y: 128, w: 448, h: 480 };
const CHIP = { w: 84, h: 34, gapX: 6, gapY: 6, rows: 2 }; // 2줄, 넘치면 칩 줄째 가로 스크롤(st.chipScroll)
const AROW = { h: 84, gap: 6 };
const STAMP = 2; // events/stamp_claimed 34px x2

// ---------- 배치(순수) ----------
// 탭·상자·줄·칩·목록 사각형. st = { tab, chip, scroll, chipScroll }. 줄마다 btn(누를 곳)과 action(없으면 못 누름).
export function missionsLayout(card, v, st) {
  const [cx, cy] = card;
  const L = { tabs: MISSION_TABS.map((id, i) => ({ id, r: [cx + BODY.x + i * (TAB.w + TAB.gap), cy + TAB.y, TAB.w, TAB.h] })), body: [cx + BODY.x, cy + BODY.y, BODY.w, BODY.h] };
  const P = { x: cx + PANE.x, y: cy + PANE.y };
  L.pane = [P.x, P.y, PANE.w, PANE.h];
  if (st.tab === 'ach') return achLayout(L, P, v, st);
  const w = st.tab === 'weekly';
  const s = w ? v.w : v.d;
  const ch = s.chest;
  L.kind = w ? 'w' : 'd';
  L.head = [P.x, P.y, PANE.w, 96];
  L.chestImg = w ? [P.x + PANE.w - 100, P.y, 96, 96] : [P.x + PANE.w - 92, P.y + 6, 84, 84];
  L.chestBtn = { r: [P.x + 228, P.y + 52, 120, 40], ...chestButton(v, ch, w) };
  L.notice = !v.online && !ch.got ? 'offline' : !w && ch.got ? 'allDone' : null;
  // 일일·주간 같은 줄(높이 88, 안내 줄이 끼면 82). 주간 5줄은 보기 영역을 넘으니 끌기·휠 스크롤(업적 목록과 같음).
  const tight = !!L.notice;
  const top = P.y + (tight ? 136 : 104);
  const h = tight ? 82 : 88;
  const gap = tight ? 2 : 6;
  L.view = [P.x, top, PANE.w, P.y + PANE.h - top];
  L.maxScroll = Math.max(0, s.rows.length * (h + gap) - gap - L.view[3]);
  L.scroll = Math.max(0, Math.min(st.scroll, L.maxScroll));
  const rw = L.maxScroll > 0 ? PANE.w - 8 : PANE.w; // 스크롤 막대 자리
  L.rows = s.rows.map((e, i) => {
    const r = [P.x, top + i * (h + gap) - L.scroll, rw, h];
    const btn = [r[0] + rw - 116, r[1] + h - 48, 108, 44]; // 카드 테두리(8) 안
    return { e, r, btn, action: e.claimed || !e.done ? null : `msnGold:${L.kind}:${i}` };
  });
  return L;
}

function chestButton(v, ch, w) {
  if (ch.got) return { look: 'off', label: t(w ? 'missions.openedW' : 'missions.opened'), action: null };
  if (!ch.ready) return { look: 'off', label: `${ch.n} / ${ch.total}`, action: null };
  if (!v.online) return { look: 'sec', label: t('missions.connect'), action: 'msnOffline' };
  if (v.busy) return { look: 'off', label: t('missions.busy'), action: null };
  return { look: 'gold', label: t('missions.open'), action: `msnChest:${w ? 'weekly' : 'daily'}` };
}

function achLayout(L, P, v, st) {
  L.kind = 'ach';
  const cols = Math.ceil(v.ach.chips.length / CHIP.rows);
  L.chipView = [P.x, P.y, PANE.w, CHIP.rows * (CHIP.h + CHIP.gapY) - CHIP.gapY];
  L.chipMax = Math.max(0, cols * (CHIP.w + CHIP.gapX) - CHIP.gapX - PANE.w);
  L.chipScroll = Math.max(0, Math.min(st.chipScroll ?? 0, L.chipMax));
  L.chips = v.ach.chips.map((c, i) => ({ c, r: [P.x + (i % cols) * (CHIP.w + CHIP.gapX) - L.chipScroll, P.y + Math.floor(i / cols) * (CHIP.h + CHIP.gapY), CHIP.w, CHIP.h] }));
  L.notice = v.online ? null : 'offline';
  L.view = v.online ? [P.x, P.y + 82, PANE.w, 330] : [P.x, P.y + 116, PANE.w, 296];
  const rows = v.ach.rows.filter((r) => st.chip === 'all' || r.branch === st.chip);
  const content = rows.length * (AROW.h + AROW.gap) - AROW.gap;
  L.maxScroll = Math.max(0, content - L.view[3]);
  const scroll = Math.max(0, Math.min(st.scroll, L.maxScroll));
  L.scroll = scroll;
  L.rows = rows.map((row, i) => {
    const r = [P.x, L.view[1] + i * (AROW.h + AROW.gap) - scroll, PANE.w - 8, AROW.h];
    let look = 'off', label = t('missions.inProg'), action = null;
    if (row.state === 'claim') {
      if (!v.online) [look, label, action] = ['sec', t('missions.connect'), 'msnOffline'];
      else if (v.busy) label = t('missions.busy');
      else [look, label, action] = ['gold', t('missions.claim'), `msnAch:${row.step.id}`];
    }
    return { row, r, btn: [r[0] + 324, r[1] + 36, 108, 40], look, label, action };
  });
  const n = v.ach.claimable;
  L.all = { r: [P.x + 104, P.y + 424, 240, 54], ...(!v.online && n ? { look: 'sec', label: t('missions.connect'), action: 'msnOffline' }
    : n && !v.busy ? { look: 'gold', label: t('missions.allClaim', { n }), action: 'msnAchAll' }
    : { look: 'off', label: v.busy ? t('missions.busy') : t('missions.allClaimNone'), action: null }) };
  return L;
}

// ---------- 글자 ----------
const UNIT = { playSec: 'min', upgrade: 'times', dChest: 'days' };
function progText(e) {
  const u = UNIT[e.ev];
  const div = u === 'min' ? 60 : 1;
  const cur = Math.floor(Math.min(e.prog, e.target) / div);
  const tgt = Math.floor(e.target / div);
  return u ? `${t(`missions.unit.${u}`, { n: cur })} / ${t(`missions.unit.${u}`, { n: tgt })}` : `${cur.toLocaleString('en-US')} / ${tgt.toLocaleString('en-US')}`;
}
export const missionName = (e) => t(`missions.m.${e.id === 'w_boss' && e.ev === 'compRun' ? 'w_comp' : e.id}`);
const hms = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0'));
};
export function resetText(ms, weekly) {
  const [h, mi, s] = hms(ms);
  if (!weekly) return t('missions.reset', { t: `${Math.floor(Math.max(0, ms) / 3600e3)}:${mi}:${s}` });
  return t('missions.resetW', { d: Math.floor(Math.max(0, ms) / 86400e3), t: `${h}:${mi}` });
}
// 조합 줄 이름 "라인 × 폭탄" - line 'combo_box_color' -> 박스 × 무지개.
export function lineName(row) {
  const m = /^combo_(line|box|bomb|color)_(line|box|bomb|color)$/.exec(row.line);
  if (m) return t('missions.a.combo', { a: t(`missions.gem.${m[1]}`), b: t(`missions.gem.${m[2]}`) });
  return t(`missions.a.${row.line}`);
}
// 업적 줄 둘째 줄: 무피해·경쟁 웨이브(첫 참가 다음부터)는 조건, 나머지는 "다음: 단계".
export function achDesc(row, compLv) {
  if (row.line === 'nodmg') return t('missions.desc.nodmg');
  if (row.line === 'comp' && row.step?.id !== 'comp_first' && compLv != null) return t('missions.desc.compWave', { lv: compLv, s: stepText(row) });
  return t('missions.next', { s: stepText(row) });
}
export function stepText(row) {
  const s = row.step;
  const n = s?.target;
  const id = s?.id ?? '';
  const key = row.line === 'floor' ? 'floor' : row.line === 'boss' ? 'boss' : row.line.startsWith('guard') ? 'guard' : row.line === 'spirit' ? 'spirit'
    : row.line === 'story' ? `story_${n}` : row.line.startsWith('sp_') ? 'sp' : row.line === 'combo_all' ? 'all'
    : row.line.startsWith('combo_') ? (id.endsWith('_first') ? 'first' : 'master') : row.line === 'comp' ? (id === 'comp_first' ? 'comp_first' : 'comp_wave') : row.line; // 나머지(dchest·kills·season…)는 줄 이름 그대로
  return t(`missions.step.${key}`, { n });
}

// ---------- 그리기 ----------
const ui = (m, name) => {
  const st = getUi(m._assets, `missions/${name}.png`);
  return uiReady(st) ? st : null;
};
function fill(m, ctx, rect, color) {
  const r = m._toScreen(rect);
  ctx.fillStyle = color;
  ctx.fillRect(r.x, r.y, r.width, r.height);
}
// 회색 자리 표시(그림이 오면 그 그림). scale = 원본 -> basis 배율. fallback = 그 그림이 없을 때 대신 쓸 이름.
function art(m, ctx, name, rect, scale = 2, fallback = []) {
  let st = ui(m, name);
  for (const f of [].concat(fallback)) st ??= ui(m, f);
  if (st) return m._imgAt(ctx, st.img, rect[0] + (rect[2] - st.img.width * scale) / 2, rect[1] + (rect[3] - st.img.height * scale) / 2, scale);
  fill(m, ctx, rect, C.dim);
  fill(m, ctx, [rect[0] + 2, rect[1] + 2, rect[2] - 4, rect[3] - 4], C.bg3);
}
function button(m, ctx, rect, look, label, id) {
  const down = look !== 'off' && m._pressed === id;
  const img = look === 'gold' ? `buttons/btn_gold${down ? '_pressed' : ''}.png` : look === 'sec' ? `buttons/btn_secondary${down ? '_pressed' : ''}.png` : 'upgrade/btn_disabled.png';
  if (!m._nine(ctx, img, rect)) m._panel(ctx, rect, look === 'gold' ? C.gold : C.bg2, C.bg3);
  const size = label.length > 9 ? 13 : 15;
  m._text(ctx, label, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2 + (down ? 2 : 0), { size, align: 'center', color: look === 'gold' ? C.outline : look === 'off' ? C.bg3 : C.bone, outline: look === 'sec' });
}
function bar(m, ctx, [x, y, w, h], prog, target, text) {
  fill(m, ctx, [x, y, w, h], C.bg3);
  fill(m, ctx, [x + 2, y + 2, w - 4, h - 4], C.outline);
  const full = prog >= target;
  const fw = Math.round((w - 4) * Math.min(1, target > 0 ? prog / target : 0));
  if (fw > 0) {
    fill(m, ctx, [x + 2, y + 2, fw, h - 4], full ? C.grn : C.gold);
    fill(m, ctx, [x + 2, y + 2, fw, 2], full ? C.grnL : C.goldL);
    fill(m, ctx, [x + 2, y + h - 5, fw, 3], full ? C.grnM : C.brnM);
  }
  m._text(ctx, text, x + w / 2, y + h / 2, { size: 11, align: 'center' });
}
function dots(m, ctx, x, y, n, got, done, size = 14, gap = 6) {
  for (let i = 0; i < n; i++) {
    const r = [x + i * (size + gap), y, size, size];
    fill(m, ctx, r, i < got || i < done ? C.outline : C.bg3);
    fill(m, ctx, [r[0] + 2, r[1] + 2, size - 4, size - 4], i < got ? C.grnL : i < done ? C.goldL : C.outline);
  }
}
// 보상 아이콘 + 수 (cx = 가운데). 아이콘 = 16px UI 아이콘 x s / 아이템 14px x s. 임무 줄 골드는 s 1.5(24px, 시안과 같음).
function reward(m, ctx, bundle, cx, cy, s = 2, left = false) {
  const iw = 16 * s;
  const parts = [];
  if (bundle.gold) parts.push(['icons/gold.png', formatNum(bundle.gold)]);
  if (bundle.diamonds) parts.push(['icons/diamond.png', bundle.diamonds]);
  if (bundle.spiritStones) parts.push(['icons/spirit_stone.png', bundle.spiritStones]);
  for (const [id, n] of Object.entries(bundle.items ?? {})) parts.push([id, n]);
  const widths = parts.map(([, n]) => iw + m._measure(ctx, String(n), 13));
  let x = left ? cx + 4 : cx - (widths.reduce((a, b) => a + b, 0) + (parts.length - 1) * 8) / 2; // left = cx부터 오른쪽으로
  parts.forEach(([icon, n], i) => {
    const st = icon.includes('/') ? getUi(m._assets, icon) : m.itemIcons()?.get(icon);
    if (uiReady(st)) m._imgAt(ctx, st.img, x - 4 + (iw - st.img.width * s) / 2, cy - (st.img.height * s) / 2, s);
    else fill(m, ctx, [x - 2, cy - iw / 2 + 4, iw - 8, iw - 8], C.bg3);
    m._text(ctx, String(n), x + iw, cy, { size: 13 }); // 아이콘 오른쪽 끝(x - 4 + iw)에서 4 띄움
    x += widths[i] + 8;
  });
}
function stamp(m, ctx, cx, cy) {
  const st = getUi(m._assets, 'events/stamp_claimed.png');
  if (uiReady(st)) m._imgAt(ctx, st.img, cx - (st.img.width * STAMP) / 2, cy - (st.img.height * STAMP) / 2, STAMP);
}
function notice(m, ctx, rect, kind) {
  const off = kind === 'offline';
  fill(m, ctx, rect, off ? C.redM : C.grnM);
  fill(m, ctx, [rect[0] + 2, rect[1] + 2, rect[2] - 4, rect[3] - 4], off ? C.redD : C.grnD);
  const text = t(off ? 'missions.offline' : 'missions.allDone');
  const size = Math.max(8, Math.min(11, Math.floor((11 * (rect[2] - 12)) / m._measure(ctx, text, 11)))); // 한 줄에 들어가게 줄인다
  m._text(ctx, text, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, { size, align: 'center', color: off ? C.redL : C.grnL });
}
// 그림 이름(assets/ui/missions): 임무 m_<id>(주간 처치·특수 잼·강화·경쟁은 일일 것), 업적 갈래 cat_<갈래>(그림 없는 갈래 = cat_unknown).
// 갈래 -> 그림 이름(그림 이름이 갈래와 다른 것만). 업적 줄 아이콘은 LINE_ICON(줄)이 먼저, 없으면 갈래 것.
const CAT = { steady: 'streak', battle: 'kills', play: 'skill' };
const LINE_ICON = { kills: 'kills', elite: 'elite', nodmg: 'nodmg', skill: 'skill', item: 'item', chain: 'chain' };
const W_REUSE = { w_kills: 'd_kills', w_specials: 'd_specials', w_upgrade: 'd_upgrade' };
export const missionIcon = (e) => `m_${e.id === 'w_boss' && e.ev === 'compRun' ? 'd_comp' : W_REUSE[e.id] ?? e.id}`;

// 탭 빨간 점: 받을 상자·임무 골드(일일·주간), 받을 업적.
function tabBadge(v, id) {
  if (id === 'ach') return v.ach.claimable > 0;
  const s = id === 'daily' ? v.d : v.w;
  return s.chest.ready || s.rows.some((e) => e.done && !e.claimed);
}

export function drawMissionsPopup(m, ctx, card, v, st) {
  const L = missionsLayout(card, v, st);
  m._lastMissions = L;
  st.scroll = L.scroll; // 끌기·휠로 넘친 스크롤을 범위 안으로
  if (L.chipView) st.chipScroll = L.chipScroll;
  for (const { id, r } of L.tabs) {
    const on = st.tab === id;
    if (!m._nine(ctx, `upgrade/tab_${on ? 'on' : 'off'}.png`, r)) m._panel(ctx, r, on ? C.bg2 : C.bg1, C.bg3);
    m._text(ctx, t(`missions.tabs.${id}`), r[0] + r[2] / 2, r[1] + r[3] / 2 + 2, { size: 15, align: 'center', color: on ? C.goldL : C.dim });
    if (tabBadge(v, id)) m._sprite(ctx, 'menu/badge.png', r[0] + r[2] - 20, r[1] - 6);
  }
  if (!m._nine(ctx, 'upgrade/tab_body.png', L.body)) m._panel(ctx, L.body, C.bg1, C.bg3);
  if (L.kind === 'ach') drawAch(m, ctx, L, v, st);
  else drawList(m, ctx, L, v);
}

function drawList(m, ctx, L, v) {
  const w = L.kind === 'w';
  const s = w ? v.w : v.d;
  const ch = s.chest;
  const [hx, hy] = L.head;
  if (!m._nine(ctx, 'panels/panel_inset.png', L.head)) m._panel(ctx, L.head, C.bg2, C.bg3);
  m._sprite(ctx, 'ranking/icon_timer.png', hx + 8, hy + 6);
  m._text(ctx, resetText(s.resetMs, w), hx + 38, hy + 18, { size: 13, color: C.blueL });
  m._text(ctx, t(w ? 'missions.wChest' : 'missions.dChest'), hx + 8, hy + 44, { size: 15, color: C.goldL });
  if (!ch.got) reward(m, ctx, ch.bundle, hx + 10, hy + 72, 2, true); // 칸 안쪽 왼쪽부터. 받은 상자는 수량을 숨기고 '받음' 표시만
  const cb = L.chestBtn.r;
  const dotsW = ch.total * 14 + (ch.total - 1) * 6; // 점 14 + 간격 6
  dots(m, ctx, cb[0] + cb[2] - dotsW, hy + 34, ch.total, s.rows.filter((e) => e.claimed).length, ch.n); // 오른쪽 끝 = 횟수(상자 버튼) 칸 오른쪽 끝
  button(m, ctx, L.chestBtn.r, L.chestBtn.look, L.chestBtn.label, 'msnChest');
  art(m, ctx, `chest_${w ? 'weekly' : 'daily'}_${ch.got ? 'open' : 'closed'}`, L.chestImg);
  if (L.notice) notice(m, ctx, [hx, hy + 100, 448, 30], L.notice);
  const sv = m._toScreen(L.view);
  ctx.save();
  ctx.beginPath();
  ctx.rect(sv.x, sv.y, sv.width, sv.height);
  ctx.clip();
  for (const { e, r, btn, action } of L.rows) {
    const [x, y, , h] = r;
    if (y + h < L.view[1] || y > L.view[1] + L.view[3]) continue;
    if (!m._nine(ctx, `upgrade/${!e.claimed && e.done ? 'card_selected' : 'card'}.png`, r)) m._panel(ctx, r, C.bg2, C.bg3);
    const a = e.claimed ? 0.4 : 1;
    ctx.globalAlpha = a;
    art(m, ctx, missionIcon(e), [x + 8, y + (h - 48) / 2, 48, 48]);
    const by = y + h / 2 - 3;
    m._text(ctx, missionName(e), x + 66, by - 16, { size: 15 });
    bar(m, ctx, [x + 66, by, 230, 18], e.prog, e.target, progText(e));
    if (!e.claimed) reward(m, ctx, { gold: e.gold }, btn[0] + btn[2] / 2, y + 22, 1.5);
    ctx.globalAlpha = 1;
    if (e.claimed) stamp(m, ctx, btn[0] + btn[2] / 2, y + h / 2);
    else button(m, ctx, btn, action ? 'gold' : 'off', t(action ? 'missions.claim' : 'missions.inProg'), action);
  }
  ctx.restore();
  scrollBar(m, ctx, L);
}

// 목록이 넘칠 때만 오른쪽 4px 막대.
function scrollBar(m, ctx, L) {
  if (!(L.maxScroll > 0)) return;
  const [vx, vy, vw, vh] = L.view;
  fill(m, ctx, [vx + vw - 4, vy, 4, vh], C.bg2);
  const th = Math.max(24, (vh * vh) / (vh + L.maxScroll));
  fill(m, ctx, [vx + vw - 4, vy + (vh - th) * (L.scroll / L.maxScroll), 4, th], C.dim);
}

function drawAch(m, ctx, L, v, st) {
  const cv = m._toScreen([L.chipView[0] - 6, L.chipView[1] - 10, L.chipView[2] + 12, L.chipView[3] + 10]); // 빨간 점이 칩 위·오른쪽으로 삐져나온다
  ctx.save();
  ctx.beginPath();
  ctx.rect(cv.x, cv.y, cv.width, cv.height);
  ctx.clip();
  for (const { c, r } of L.chips) {
    const on = st.chip === c.branch;
    if (!m._nine(ctx, `missions/chip_${on ? 'on' : 'off'}.png`, r)) {
      fill(m, ctx, r, C.outline);
      fill(m, ctx, [r[0] + 2, r[1] + 2, r[2] - 4, r[3] - 4], on ? C.pur : C.bg2);
      fill(m, ctx, [r[0] + 2, r[1] + r[3] - 5, r[2] - 4, 3], on ? C.purM : C.bg1);
    }
    const label = t(`missions.chips.${c.branch}`);
    if (c.locked) {
      const lw = m._measure(ctx, label, 13);
      m._sprite(ctx, 'icons/lock.png', r[0] + (r[2] - lw - 26) / 2, r[1] + r[3] / 2 - 12, 0.6);
      m._text(ctx, label, r[0] + (r[2] - lw - 26) / 2 + 26, r[1] + r[3] / 2, { size: 13, color: C.dim });
    } else m._text(ctx, label, r[0] + r[2] / 2, r[1] + r[3] / 2, { size: 13, align: 'center', color: on ? C.bone : C.dim });
    if (c.badge) m._sprite(ctx, 'menu/badge.png', r[0] + r[2] - 10, r[1] - 7);
  }
  ctx.restore();
  if (L.notice) notice(m, ctx, [L.view[0], L.view[1] - 34, 448, 30], 'offline');
  const sv = m._toScreen(L.view);
  ctx.save();
  ctx.beginPath();
  ctx.rect(sv.x, sv.y, sv.width, sv.height);
  ctx.clip();
  for (const it of L.rows) {
    const [x, y, , h] = it.r;
    if (y + h < L.view[1] || y > L.view[1] + L.view[3]) continue;
    drawAchRow(m, ctx, it, x, y, v.ach);
  }
  ctx.restore();
  scrollBar(m, ctx, L);
  button(m, ctx, L.all.r, L.all.look, L.all.label, 'msnAchAll');
}

function drawAchRow(m, ctx, it, x, y, ach) {
  const { row } = it;
  const r = it.r;
  if (!m._nine(ctx, `upgrade/${row.state === 'claim' ? 'card_selected' : 'card'}.png`, r)) m._panel(ctx, r, C.bg2, C.bg3);
  const done = row.state === 'done';
  ctx.globalAlpha = done ? 0.4 : 1;
  // 갈래 아이콘 = 임무 아이콘과 같은 틀(ach_*, 24px x2 = 48, 세로 가운데). 틀 그림이 없으면 틀 없는 cat_*, 그것도 없으면 cat_unknown.
  const cat = row.state === 'unknown' ? 'unknown' : LINE_ICON[row.line] ?? CAT[row.branch] ?? row.branch;
  art(m, ctx, `ach_${cat}`, [x + 8, y + (r[3] - 48) / 2, 48, 48], 2, [`cat_${cat}`, 'ach_unknown', 'cat_unknown']);
  const tx = x + 64; // 글자·막대·단계 점 왼쪽(아이콘 48 + 여백)
  m._text(ctx, row.state === 'unknown' ? t('missions.unknown') : lineName(row), tx, y + 14, { size: 14 });
  if (row.state === 'locked') {
    m._sprite(ctx, 'icons/lock.png', tx, y + 30);
    m._text(ctx, t('missions.lockComp'), tx + 30, y + 42, { size: 12, color: C.dim });
  } else if (done) {
    m._text(ctx, t('missions.allSteps'), tx, y + 31, { size: 12, color: C.dim });
  } else {
    // 무피해·경쟁 웨이브는 다음 단계 대신 조건을 한 줄로(진행 막대에 숫자가 있다). 넘치면 글자를 줄인다.
    const desc = achDesc(row, ach?.compLv);
    m._text(ctx, desc, tx, y + 31, { size: Math.max(9, Math.min(12, Math.floor((12 * 256) / m._measure(ctx, desc, 12)))), color: C.dim });
    if (row.state === 'unknown') m._text(ctx, t(`missions.hint.${row.stat.slice(6)}`), tx, y + 50, { size: 12, color: C.purL });
    else bar(m, ctx, [tx, y + 39, 250, 18], row.prog, row.target, `${Math.min(row.prog, row.target).toLocaleString('en-US')} / ${row.target.toLocaleString('en-US')}`);
    reward(m, ctx, row.step.bundle, it.btn[0] + it.btn[2] / 2, y + 21, 1.5); // 24px 아이콘: 위 끝 y+9 = 카드 테두리(8) 안, 아래 끝 y+33 < 버튼(y+36)
  }
  dots(m, ctx, tx, y + 64, row.total, row.got, 0, 10, 3);
  ctx.globalAlpha = 1;
  if (done) stamp(m, ctx, it.btn[0] + it.btn[2] / 2, y + r[3] / 2);
  else if (row.state !== 'locked') button(m, ctx, it.btn, it.look, it.label, it.action);
}

// ---------- 입력 ----------
// 누른 곳 -> action('msnGold:d:0' | 'msnChest:daily' | 'msnAch:<id>' | 'msnAchAll' | 'msnOffline') | null. 탭·칩은 st를 바꾸고 null.
// 업적 목록: 줄 버튼(보이는 부분)은 바로 누르고, 그 밖은 끌기 스크롤(m._drag, key '_missionScroll').
export function missionsPointerDown(m, x, y, st) {
  const L = m._lastMissions;
  if (!L) return null;
  const hit = (r) => pressButton(x, y, m._toScreen(r));
  const inside = (r) => {
    const s = m._toScreen(r);
    return x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height;
  };
  for (const { id, r } of L.tabs) {
    if (st.tab !== id && hit(r)) {
      st.tab = id;
      st.scroll = 0;
      return null;
    }
  }
  if (L.kind === 'ach') {
    // 칩 줄: 누른 칩은 뗄 때(끌지 않았으면) 고른다 - 넘치면 가로로 끈다(mainMenuScreen handlePointerUp).
    if (inside(L.chipView)) {
      const chip = L.chips.find(({ r }) => hit(r))?.c.branch ?? null;
      m._drag = { scrollFromX: x, scrollStart: st.chipScroll ?? 0, key: '_missionChipScroll', chip };
      return null;
    }
    if (L.all.action && hit(L.all.r)) return (m._pressed = 'msnAchAll'), L.all.action;
    if (!inside(L.view)) return null;
    for (const it of L.rows) if (it.action && inside(it.btn) && hit(it.btn)) return (m._pressed = it.action), it.action;
    m._drag = { scrollFromY: y, scrollStart: st.scroll, key: '_missionScroll' };
    return null;
  }
  if (L.chestBtn.action && hit(L.chestBtn.r)) return (m._pressed = 'msnChest'), L.chestBtn.action;
  if (!inside(L.view)) return null;
  for (const row of L.rows) if (row.action && inside(row.btn) && hit(row.btn)) return (m._pressed = row.action), row.action;
  if (L.maxScroll > 0) m._drag = { scrollFromY: y, scrollStart: st.scroll, key: '_missionScroll' };
  return null;
}

// ---------- 전투 완료 띠 ----------
// 전투 영역 위쪽 작은 띠 2.2초(위에서 내려와 살짝 튕기며 멈춤). 여러 개면 순서대로, 지역 이름 배너(battleRenderer floor banner)가 떠 있는 동안은 기다린다.
const BAND_MS = 2200;
const BAND_IN_MS = 260; // 내려오며 나타남
const BAND_OUT_MS = 320; // 흐려지며 사라짐
const BAND_DROP = 22; // 내려오는 거리(basis px)
const BAND_MAX = 6; // 쌓인 띠가 너무 많으면 오래된 것부터 버린다
export class MissionBand {
  constructor() {
    this._q = [];
    this._cur = null; // { text, ach, start }
  }
  push(text, ach = false) {
    if (this._q.length >= BAND_MAX) this._q.shift();
    this._q.push({ text, ach });
  }
  clear() {
    this._q.length = 0;
    this._cur = null;
  }
  get active() {
    return !!this._cur || this._q.length > 0;
  }
  // rect = 전투 영역 화면 px. blocked = 다른 띠가 떠 있음(새 띠를 시작하지 않는다).
  draw(ctx, rect, now, blocked, assets) {
    if (this._cur && now - this._cur.start >= BAND_MS) this._cur = null;
    if (!this._cur) {
      if (blocked || !this._q.length) return;
      this._cur = { ...this._q.shift(), start: now };
    }
    const k = rect.width / 540;
    const ms = now - this._cur.start;
    const alpha = ms < BAND_IN_MS ? ms / BAND_IN_MS : ms > BAND_MS - BAND_OUT_MS ? (BAND_MS - ms) / BAND_OUT_MS : 1;
    // easeOutBack - 제자리보다 10%쯤 더 내려갔다가 돌아온다.
    const u = Math.min(1, ms / BAND_IN_MS) - 1;
    const drop = (2.70158 * u * u * u + 1.70158 * u * u) * BAND_DROP * k;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.font = getFontString(14 * k);
    const tw = textWidth(ctx, this._cur.text);
    // 좌우 여백을 정수로 잡고 폭을 거기서 구한다 - 띠 가운데가 화면 가운데와 정확히 같다(폭을 먼저 잡으면 0.5px 어긋날 수 있다).
    const margin = Math.round((rect.width - Math.min(rect.width - 16 * k, Math.max(320 * k, tw + 40 * k))) / 2);
    const w = rect.width - margin * 2;
    const h = Math.round(38 * k);
    const x = rect.x + margin;
    const y = Math.round(rect.y + rect.height * 0.3 + drop);
    const path = `missions/${this._cur.ach ? 'band_ach' : 'band'}.png`;
    const st = getUi(assets, path);
    const slice = getUiMeta(assets, path)?.slice;
    if (uiReady(st) && slice) drawNine(ctx, st.img, slice, x, y, w, h, 2 * k); // 9-slice 그림이 오면 그것(없으면 색 칸)
    else {
      ctx.fillStyle = this._cur.ach ? C.purL : C.gold;
      ctx.fillRect(x - 2 * k, y - 2 * k, w + 4 * k, h + 4 * k);
      ctx.fillStyle = C.outline;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = this._cur.ach ? C.purD : C.bg1;
      ctx.fillRect(x + 2 * k, y + 2 * k, w - 4 * k, h - 4 * k);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = this._cur.ach ? C.purL : C.goldL;
    // +1.5k: Galmuri11은 baseline 'middle'에서 글자가 14px 기준 1.5px 위로 치우친다(실측).
    drawText(ctx, this._cur.text, x + w / 2, y + h / 2 + 1.5 * k, { outline: true, outlineColor: C.outline, outlineWidth: Math.max(1, 1.5 * k) });
    ctx.restore();
  }
}
