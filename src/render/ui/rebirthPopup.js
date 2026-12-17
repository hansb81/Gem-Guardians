// 환생 화면(docs/rebirth.md 9장): 확인 팝업(confirm) / 특성 팝업(perks) / 환생 연출. 정비 팝업(prepPopup.js) 위에 덮는다.
// 틀·제목 색·글꼴은 정비 팝업과 같고(menu/popup_menu, HUD_CONFIG.text.title), 줄은 임무 팝업 A안처럼 큰 카드(upgrade/card).
// 좌표는 540 폭 basis. layoutRebirth = 사각형만(순수, tests/rebirthUi.test.js), drawRebirth = 그리기, hitRebirth = 화면 좌표 -> 판정.
// 그림이 아직 없는 것(환생석·특성 아이콘·빛 조각)은 코드로 그린 임시 모양 - 그림이 오면 rebirth/<이름>.png를 먼저 쓴다.
import { drawFixedImage, getUi, textWidth, uiReady } from '../uiKit.js';
import { getFontString } from '../../config/fonts.js';
import { t } from '../../config/i18n.js';
import { HUD_CONFIG } from '../../config/hud.js';
import { formatNum } from '../formatNum.js';
import { screen } from '../screenFit.js';
import { nine, label } from './prepPopup.js';

const BASIS_W = 540;
const K = 2;
const SIDE = 26;
export const HOLD_MS = 1200; // 확인 버튼 길게 누르기
export const FX_HALF_MS = 600; // 연출: 사라짐 0.6초 + 다시 나타남 0.6초
const C = {
  title: HUD_CONFIG.text.title, text: HUD_CONFIG.text.primary, sub: HUD_CONFIG.text.dim, outline: '#0d0a10',
  red: HUD_CONFIG.popup.loseColor, green: HUD_CONFIG.popup.upgradeColor, purL: '#c48ce6',
};
const rect = (x, y, width, height) => ({ x, y, width, height });
const inside = (x, y, r) => r && x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

// kind 'confirm' | 'perks'. 카드는 화면 세로 가운데.
export function layoutRebirth(screenW, screenH, kind) {
  const scale = screenW / BASIS_W;
  const H = Math.round(screenH / scale);
  const w = BASIS_W - HUD_CONFIG.popup.sheet.marginX * 2;
  const h = kind === 'confirm' ? 600 : 676;
  const card = rect(HUD_CONFIG.popup.sheet.marginX, Math.max(8, Math.round((H - h) / 2)), w, h);
  const ix = card.x + SIDE;
  const iw = card.width - SIDE * 2;
  const y = card.y;
  const out = { kind, scale, card, title: rect(ix + 48, y + 28, iw - 96, 32) };
  if (kind === 'confirm') {
    out.stones = rect(ix, y + 72, iw, 112);
    out.reset = rect(ix, y + 192, iw, 64);
    out.keep = rect(ix, y + 264, iw, 72);
    out.next = rect(ix, y + 344, iw, 96);
    out.check = rect(ix, y + 448, iw, 48);
    out.cancel = rect(ix, y + 512, 150, 60);
    out.ok = rect(ix + 158, y + 512, iw - 158, 60);
    return out;
  }
  out.close = rect(card.x + card.width - 52, y + 8, 44, 44);
  out.head = rect(ix, y + 72, iw, 48);
  out.reason = rect(ix, y + 124, iw, 28);
  out.rows = [];
  for (let i = 0; i < 5; i++) {
    const r = rect(ix, y + 158 + i * 98, iw, 92);
    out.rows.push({ card: r, icon: rect(r.x + 12, r.y + 22, 48, 48), btn: rect(r.x + r.width - 12 - 124, r.y + 20, 124, 52) });
  }
  return out;
}

// 가이드 대상(docs/guide.md 5장) -> 화면 rect(basis x scale). 확인 팝업: rbStones·rbReset(초기화+남는 것)·rbNext·rbOk, 특성 팝업: rbHead·rbPerk0.
export function rebirthGuideRect(L, name) {
  if (!L) return null;
  const join = (a, b) => a && b && rect(a.x, a.y, a.width, b.y + b.height - a.y);
  const r = { rbStones: L.stones, rbReset: join(L.reset, L.keep), rbNext: L.next, rbOk: L.ok, rbHead: L.head, rbPerk0: L.rows?.[0].card }[name];
  return r ? rect(r.x * L.scale, r.y * L.scale, r.width * L.scale, r.height * L.scale) : null;
}

// x, y = 캔버스 좌표 -> { type: 'cancel'|'ok'|'check'|'close'|'buy', id? } | null. 카드 바깥 = 닫기.
export function hitRebirth(L, x, y, perkIds) {
  const bx = x / L.scale;
  const by = y / L.scale;
  if (L.kind === 'confirm') {
    if (inside(bx, by, L.ok)) return { type: 'ok' };
    if (inside(bx, by, L.cancel)) return { type: 'cancel' };
    if (inside(bx, by, L.check)) return { type: 'check' };
  } else {
    if (inside(bx, by, L.close)) return { type: 'close' };
    for (let i = 0; i < L.rows.length; i++) if (inside(bx, by, L.rows[i].btn)) return { type: 'buy', id: perkIds[i] };
  }
  return inside(bx, by, L.card) ? null : { type: 'cancel' };
}

// 연출 진행(순수): 0~0.6초 수호자가 흰빛으로 사라짐, 0.6~1.2초 다시 나타남. 화면 페이드는 가운데에서 가장 밝다.
// guardian = 수호자 불투명도, white = 무대 위 흰빛, screen = 화면 흰 덮개, done = 끝.
export function rebirthFx(now, start) {
  const ms = now - start;
  if (ms >= FX_HALF_MS * 2) return { guardian: 1, white: 0, screen: 0, done: true };
  const out = ms < FX_HALF_MS;
  const p = out ? ms / FX_HALF_MS : (ms - FX_HALF_MS) / FX_HALF_MS;
  return { guardian: out ? 1 - p : p, white: out ? p : 1 - p, screen: 0.55 * Math.sin((Math.PI * ms) / (FX_HALF_MS * 2)), done: false };
}

// 환생석 아이콘(흰 룬 돌 + 금 고리). px = 화면 크기: 16 = stone.png x2, 24 = stone_12.png x2, 36 = stone_12.png x3.
export function drawStone(ctx, assets, cx, cy, px = 16) {
  if (px <= 16) drawFixedImage(ctx, assets, 'rebirth/stone.png', cx, cy, px / 8);
  else drawFixedImage(ctx, assets, 'rebirth/stone_12.png', cx, cy, px / 12);
}

// v(그릴 값, src/game/rebirthUi.js view()):
// confirm: { stones, more: { d(층), n(+개) }, toRecord, mul, start, gold(null = 계산 중), fromFloor1, hold(0~1) }
// perks:   { stones, count, reason(문구 | null), rows: [{ id, lv, max(최대 레벨 | null), cur, next(값 문구 | null), cost(null = 최대), can }] }
export function drawRebirth(ctx, assets, L, v, nowMs) {
  ctx.save();
  ctx.scale(L.scale, L.scale);
  ctx.imageSmoothingEnabled = false;
  ctx.textBaseline = 'middle';
  const F = screen.full;
  ctx.fillStyle = HUD_CONFIG.popup.overlayColor;
  ctx.fillRect(F.x / L.scale, F.y / L.scale, F.width / L.scale, F.height / L.scale);
  nine(ctx, assets, 'menu/popup_menu.png', L.card, '#221c2b');
  label(ctx, t(L.kind === 'confirm' ? 'rebirth.title' : 'rebirth.perksTitle'), L.title, C.title, 22, true, 'center');
  if (L.kind === 'confirm') drawConfirm(ctx, assets, L, v);
  else drawPerks(ctx, assets, L, v);
  ctx.restore();
}

function drawConfirm(ctx, assets, L, v) {
  // 받을 환생석 - 큰 숫자 + 한 층 더/신기록 안내.
  const s = L.stones;
  nine(ctx, assets, 'upgrade/card_selected.png', s, '#1f1b2b');
  drawStone(ctx, assets, s.x + 44, s.y + s.height / 2, 36);
  label(ctx, t('rebirth.get'), rect(s.x + 88, s.y + 14, s.width - 100, 20), C.sub, 14, false, 'left');
  label(ctx, t('rebirth.stones', { n: v.stones }), rect(s.x + 88, s.y + 46, s.width - 100, 32), C.title, 28, true, 'left');
  const hint = v.toRecord != null ? t('rebirth.toRecord', { k: v.toRecord, mul: v.mul }) : v.more.d === 1 ? t('rebirth.oneMore', { n: v.more.n }) : t('rebirth.moreFloors', { d: v.more.d, n: v.more.n });
  label(ctx, hint, rect(s.x + 88, s.y + 84, s.width - 100, 18), v.toRecord != null ? C.purL : C.green, 13, false, 'left');

  // 초기화되는 것
  const r = L.reset;
  nine(ctx, assets, 'upgrade/card.png', r, '#1f1b2b');
  label(ctx, t('rebirth.reset'), rect(r.x + 16, r.y, 120, r.height), C.red, 16, true, 'left');
  label(ctx, t('rebirth.resetList'), rect(r.x + 136, r.y, r.width - 152, r.height), C.text, 16, true, 'right');

  // 남는 것 - 아이콘 줄(다이아·정령석 그림·아이템 = 일반 상자 그림 대신 임시로 자물쇠 없는 가방 자리)
  const k = L.keep;
  nine(ctx, assets, 'upgrade/card.png', k, '#1f1b2b');
  label(ctx, t('rebirth.keep'), rect(k.x + 16, k.y, 88, k.height), C.green, 16, true, 'left');
  const keeps = [['icons/diamond.png', 'dia'], ['icons/spirit_stone.png', 'spirit'], ['rebirth/keep_item.png', 'item']];
  const colW = (k.width - 104 - 8) / 3;
  keeps.forEach(([icon, key], i) => {
    const x = k.x + 104 + i * colW;
    if (!drawFixedImage(ctx, assets, icon, x + 16, k.y + k.height / 2, K)) {
      ctx.fillStyle = C.sub; // 아이템 그림 없음 - 회색 칸(임시)
      ctx.fillRect(x + 4, k.y + k.height / 2 - 12, 24, 24);
    }
    label(ctx, t(`rebirth.keepItems.${key}`), rect(x + 36, k.y, colW - 38, k.height), C.text, 14, false, 'left');
  });

  // 다음 판
  const n = L.next;
  nine(ctx, assets, 'upgrade/card.png', n, '#1f1b2b');
  label(ctx, t('rebirth.startFloor'), rect(n.x + 16, n.y + 10, 200, 36), C.sub, 15, false, 'left');
  label(ctx, t('battle.floor', { floor: v.start }), rect(n.x + 200, n.y + 10, n.width - 216, 36), C.text, 20, true, 'right');
  label(ctx, t('rebirth.startGold'), rect(n.x + 16, n.y + 50, 200, 36), C.sub, 15, false, 'left');
  const gText = v.gold == null ? '…' : formatNum(v.gold);
  ctx.font = getFontString(20, true);
  const gw = textWidth(ctx, gText);
  const gr = rect(n.x + n.width - 16 - gw, n.y + 50, gw, 36);
  label(ctx, gText, gr, v.gold == null ? C.sub : C.title, 20, true, 'right');
  if (v.gold != null) drawFixedImage(ctx, assets, 'icons/gold.png', gr.x - 20, gr.y + gr.height / 2, K);

  // 1층부터 시작(체크)
  const c = L.check;
  const box = rect(c.x + 8, c.y + 10, 28, 28);
  ctx.fillStyle = C.outline;
  ctx.fillRect(box.x, box.y, box.width, box.height);
  ctx.fillStyle = HUD_CONFIG.panel.raised;
  ctx.fillRect(box.x + 3, box.y + 3, box.width - 6, box.height - 6);
  if (v.fromFloor1) {
    ctx.fillStyle = C.green;
    ctx.fillRect(box.x + 7, box.y + 7, box.width - 14, box.height - 14);
  }
  label(ctx, t('rebirth.fromFloor1'), rect(box.x + 40, c.y, c.width - 48, c.height), v.fromFloor1 ? C.text : C.sub, 16, true, 'left');

  // 취소 / 길게 눌러 환생(채워지는 막대)
  const cm = nine(ctx, assets, 'buttons/btn_secondary.png', L.cancel, HUD_CONFIG.popup.ghost);
  label(ctx, t('rebirth.cancel'), L.cancel, cm?.textColor ?? C.text, 16, true, 'center');
  const ok = L.ok;
  const om = nine(ctx, assets, v.hold > 0 ? 'buttons/btn_gold_pressed.png' : 'buttons/btn_gold.png', ok, C.title);
  if (v.hold > 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(ok.x + 6, ok.y + 6, Math.round((ok.width - 12) * Math.min(1, v.hold)), ok.height - 12);
  }
  label(ctx, t('rebirth.hold'), rect(ok.x, ok.y + (v.hold > 0 ? 2 : 0), ok.width, ok.height), om?.textColor ?? C.outline, 17, true, 'center', { outline: false });
}

function drawPerks(ctx, assets, L, v) {
  drawFixedImage(ctx, assets, 'menu/btn_close.png', L.close.x + 22, L.close.y + 22, K);
  const h = L.head;
  nine(ctx, assets, 'menu/inset.png', h, C.outline);
  drawStone(ctx, assets, h.x + 26, h.y + h.height / 2, 24);
  label(ctx, t('rebirth.owned'), rect(h.x + 48, h.y, 140, h.height), C.sub, 14, false, 'left');
  label(ctx, String(v.stones), rect(h.x + 150, h.y, 100, h.height), C.title, 20, true, 'left');
  label(ctx, t('rebirth.count', { n: v.count }), rect(h.x + h.width - 200, h.y, 188, h.height), C.text, 15, true, 'right');
  if (v.reason) label(ctx, v.reason, L.reason, C.red, 13, false, 'center');

  L.rows.forEach((row, i) => {
    const p = v.rows[i];
    if (!p) return;
    const r = row.card;
    nine(ctx, assets, 'upgrade/card.png', r, '#1f1b2b');
    // 특성 아이콘(rebirth/perk_<id>.png, 16px x3) - 없으면 회색 칸(임시)
    if (!drawFixedImage(ctx, assets, `rebirth/perk_${p.id}.png`, row.icon.x + 24, row.icon.y + 24, 3)) {
      ctx.fillStyle = C.sub;
      ctx.fillRect(row.icon.x, row.icon.y, row.icon.width, row.icon.height);
      ctx.fillStyle = HUD_CONFIG.panel.raised;
      ctx.fillRect(row.icon.x + 2, row.icon.y + 2, row.icon.width - 4, row.icon.height - 4);
    }
    const tx = row.icon.x + row.icon.width + 14;
    const tw = row.btn.x - 10 - tx;
    label(ctx, t(`rebirth.perk.${p.id}.name`), rect(tx, r.y + 14, tw - 70, 24), C.text, 17, true, 'left');
    const lvText = p.max != null ? `${t('rebirth.lv', { n: p.lv })}/${p.max}` : t('rebirth.lv', { n: p.lv });
    label(ctx, lvText, rect(tx + tw - 70, r.y + 14, 70, 24), C.sub, 13, true, 'right');
    // 효과 이름 + 현재 값 › 다음 값
    const ey = r.y + 46;
    let x = tx;
    const part = (text, color, size, gap) => {
      ctx.font = getFontString(size, true);
      const w = Math.min(tx + tw - x, textWidth(ctx, text));
      label(ctx, text, rect(x, ey, Math.max(0, w + 1), 24), color, size, true, 'left');
      x += w + gap;
    };
    part(t(`rebirth.perk.${p.id}.stat`), C.sub, 13, 8);
    part(p.cur, C.text, 15, 6);
    if (p.next) {
      part('›', C.sub, 15, 6);
      part(p.next, C.green, 15, 0);
    }
    // 비용 버튼(환생석) / 최대
    const b = row.btn;
    const meta = nine(ctx, assets, p.cost != null && p.can ? 'buttons/btn_gold.png' : 'upgrade/btn_disabled.png', b, HUD_CONFIG.popup.disabled);
    if (p.cost == null) label(ctx, t('rebirth.max'), b, C.sub, 16, true, 'center');
    else {
      const text = String(p.cost);
      ctx.font = getFontString(18, true);
      const w = 22 + 6 + textWidth(ctx, text);
      const left = Math.round(b.x + b.width / 2 - w / 2);
      ctx.globalAlpha = p.can ? 1 : 0.5;
      drawStone(ctx, assets, left + 11, b.y + b.height / 2, 16);
      label(ctx, text, rect(left + 28, b.y, w - 28, b.height), p.can ? meta?.textColor ?? C.outline : C.sub, 18, true, 'left', { outline: false });
      ctx.globalAlpha = 1;
    }
  });
}

// 정비 팝업 입구 버튼(prepPopup이 부른다). glow = 지금 환생 가능 -> 금색 버튼 + 반짝이(상점 sparkle 그림, 상점과 같은 박자).
export function drawRebirthButton(ctx, assets, r, glow, nowMs, calm, locked = false, lockedMsg = null) {
  // 해금 층 전 = 꺼진 버튼(회색 secondary, 흐린 글자). 누르면 잠깐 "N층에 오픈" 안내로 글자가 바뀐다.
  if (locked) {
    nine(ctx, assets, 'buttons/btn_secondary.png', r, HUD_CONFIG.popup.ghost);
    ctx.save();
    ctx.globalAlpha = lockedMsg ? 1 : 0.5;
    ctx.font = getFontString(lockedMsg ? 15 : 17, true);
    const text = lockedMsg ?? t('rebirth.btn');
    const w = (lockedMsg ? 0 : 30) + textWidth(ctx, text);
    const left = Math.round(r.x + r.width / 2 - w / 2);
    if (!lockedMsg) drawStone(ctx, assets, left + 11, r.y + r.height / 2, 16);
    label(ctx, text, rect(lockedMsg ? left : left + 30, r.y, lockedMsg ? w : w - 30, r.height), C.text, lockedMsg ? 15 : 17, true, lockedMsg ? 'center' : 'left');
    ctx.restore();
    return;
  }
  // 지금 환생 못 함 = 특성 팝업을 여는 버튼 - 꺼진 것처럼 보이지 않게 회색(secondary) 대신 primary + "환생 특성".
  const meta = nine(ctx, assets, glow ? 'buttons/btn_gold.png' : 'buttons/btn_primary.png', r, glow ? C.title : HUD_CONFIG.popup.ghost);
  ctx.font = getFontString(17, true);
  const text = t(glow ? 'rebirth.btn' : 'rebirth.perksTitle');
  const w = 22 + 8 + textWidth(ctx, text);
  const left = Math.round(r.x + r.width / 2 - w / 2);
  drawStone(ctx, assets, left + 11, r.y + r.height / 2, 16);
  label(ctx, text, rect(left + 30, r.y, w - 30, r.height), meta?.textColor ?? (glow ? C.outline : C.text), 17, true, 'left', glow ? { outline: false } : undefined);
  if (!glow || calm) return;
  const sp = getUi(assets, 'shop/sparkle.png');
  if (!uiReady(sp)) return;
  [[r.x + 14, r.y + 8, 0], [r.x + r.width - 18, r.y + r.height - 10, 700], [r.x + r.width / 2 + 40, r.y + 6, 1400]].forEach(([cx, cy, d]) => {
    const f = Math.floor(((nowMs + d) % 2100) / 120);
    if (f <= 4) ctx.drawImage(sp.img, f * 7, 0, 7, 7, Math.round(cx - 7), Math.round(cy - 7), 14, 14);
  });
}

// 연출 - 화면 흰 덮개 + 위로 뜨는 빛 조각(rebirth/fx_sparkle.png 5x5 4프레임 90ms, x3. 움직임 줄이기면 덮개만).
// 수호자 흰빛은 prepPopup 석상 줄이 rebirthFx로 그린다.
const SPARK = { w: 5, frames: 4, ms: 90, k: 3 };
export function drawRebirthFx(ctx, assets, L, fx, nowMs, start, calm) {
  if (fx.done) return;
  const F = screen.full;
  ctx.save();
  ctx.fillStyle = `rgba(255, 255, 255, ${fx.screen.toFixed(3)})`;
  ctx.fillRect(F.x, F.y, F.width, F.height);
  if (!calm) {
    const k = L.scale;
    const p = (nowMs - start) / (FX_HALF_MS * 2);
    const sp = getUi(assets, 'rebirth/fx_sparkle.png');
    const s = Math.round(SPARK.w * SPARK.k * k);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = Math.max(0, Math.sin(Math.PI * p));
    for (let i = 0; i < 24 && uiReady(sp); i++) {
      const x = F.x + (((i * 97) % 540) / 540) * F.width;
      const y = F.y + F.height * (1 - ((p * 1.4 + (i * 37) / 100) % 1));
      const f = (Math.floor((nowMs - start) / SPARK.ms) + i) % SPARK.frames; // 조각마다 박자를 엇갈림
      ctx.drawImage(sp.img, f * SPARK.w, 0, SPARK.w, SPARK.w, Math.round(x), Math.round(y), s, s);
    }
  }
  ctx.restore();
}
