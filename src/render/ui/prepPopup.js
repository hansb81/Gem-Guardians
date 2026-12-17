// 정비 팝업(docs/upgrade-popup.md) - 석상 강화 / 정령(spiritTab.js) / 보관함 3탭. 층 클리어·패배·마을(신단)·보관함(보물상자)·전투 중
// 석상 탭이 모두 이 팝업 하나를 쓰고 상황(context)에 따라 제목·상황 줄·탭 줄·아래 버튼·X·처음 탭만 바뀐다.
// 좌표는 전부 540 폭 기준(basis, 기획서의 "화면 px")이고 실제 캔버스엔 scale(= 화면 폭 / 540)을 곱해 그린다
// (메인 메뉴와 같은 방식). 그림은 basis에서 원본 x2(보유 칸만 x3) 정수 배율, imageSmoothingEnabled=false.
//   layoutPrepPopup = 사각형만 계산하는 순수 함수(tests/prepPopup.test.js)
//   drawPrepPopup   = 그리기만(보관함 본문 터치 사각형은 layout.vaultHits에 담아 둔다)
//   hitPrepPopup    = 화면 좌표 -> { type, ... }
import { drawNine, drawText, drawDamage, drawFixedImage, getUiMeta, getUi, getUiFont, uiReady, textWidth } from '../uiKit.js';
import { getFontString } from '../../config/fonts.js';
import { t } from '../../config/i18n.js';
import { HUD_CONFIG } from '../../config/hud.js';
import { towerLevelCost, maxTowerLevelUps, evenTowerLevelUps } from '../../core/economy/economy.js';
import { vaultSections } from '../inventoryTab.js';
import { drawSpiritTab, hitSpiritTab, newSpiritSel } from './spiritTab.js';
import { formatNum } from '../formatNum.js'; // 골드·공격력 줄임 표기(메뉴 재화 바·상점과 같음)
import { drawRebirthButton, rebirthFx } from './rebirthPopup.js';

export const PREP_TABS = ['statue', 'spirit', 'vault'];
// 상황별 탭 줄: 신단(village) = 수호자·정령, 보물상자(vault) = 탭 줄 없이 보관함 본문만, 나머지 = 3개.
export const prepTabs = (context) => (context === 'village' ? ['statue', 'spirit'] : context === 'vault' ? [] : PREP_TABS);
import { screen } from '../screenFit.js';
const BASIS_W = 540;
const K = 2;
const SIDE = 26; // popup_menu 테두리 안쪽
const BOTTOM = 26;
const TAB_HIT_H = 38; // 탭 터치 높이(그림은 본문과 6 겹쳐 44)
const TAB_OVERLAP = 6; // 켜진 탭이 tab_body 윗변 3px(원본)을 덮는다
const ACTION_H = 48;
const ROW_GAP = 6;
const ROW_GAP_TIGHT = 4; // 줄이 ROW_MIN_H보다 낮을 때(층 클리어·패배 = 아래 버튼 있음)
const ROW_MAX_H = 112;
const ROW_MIN_H = 99; // 무대 93 + 여백
const STAGE_K = 3; // 무대 그림(upgrade/stage, 27x31)은 x3
const STAGE_W = 27 * STAGE_K;
const STAGE_H = 31 * STAGE_K;
const GLOW_MS = 300;
const GLOW_FRAMES = 8;
const FOOTER_H = 24;
const ALL_H = 40; // 일괄 강화 버튼
const UPGRADE_W = 116;
const UPGRADE_H = 44; // 주 버튼
const MAX_H = 36;
const FX_PLUS_MS = 600;
const FX_SPARK_MS = 600;
const FX_FLASH_GAP_MS = 240; // 연속 강화 중 번쩍임 최소 간격
const FX_GRADE_MS = 1200; // 마지막 강화 뒤 레벨 구간 이펙트를 보여 주는 시간
const C = {
  title: HUD_CONFIG.text.title,
  text: HUD_CONFIG.text.primary,
  sub: HUD_CONFIG.text.dim,
  outline: '#0d0a10',
  red: HUD_CONFIG.popup.loseColor,
  white: '#ffffff',
};

const rect = (x, y, width, height) => ({ x, y, width, height });
// 석상 이름 = 메뉴·상점 글자와 같은 단색 외곽선(#0d0a10, 기준 1.5px가 바깥에 보이게 선 3).
const NAME_OUTLINE = { outlineColor: C.outline, outlineWidth: 3 };
// 처음 열 때 상태. 층 클리어/패배는 같은 판에서 마지막에 본 탭(remembered), 신단·석상 탭은 수호자, 상자는 보관함.
export function openPrepState(context, remembered = null, selectedTower = null) {
  const tab = context === 'vault' ? 'vault' : context === 'village' || context === 'towerTap' ? 'statue' : remembered ?? 'statue';
  return { context, tab, selectedTower, fx: [], spirit: newSpiritSel() };
}

// 정령 탭을 잠가 두면(HUD_CONFIG.spiritTab.locked) "마지막 탭" 기억에는 남기지 않는다.
export function rememberTab(prev, tab, spiritLocked = HUD_CONFIG.spiritTab.locked) {
  return tab === 'spirit' && spiritLocked ? prev : tab;
}

// 석상 한 줄의 버튼 상태 - 최대 레벨 / 골드 부족 / MAX +N(지금 골드로 오를 레벨 수).
export function statueRowInfo(balance, level, gold) {
  const maxed = level >= balance.tower.maxLevel;
  const cost = maxed ? 0 : towerLevelCost(balance, level);
  const maxUps = maxed ? 0 : maxTowerLevelUps(balance, level, gold).levels;
  return { maxed, cost, affordable: !maxed && gold >= cost, maxUps };
}

// 강화 성공 연출의 줄별 시각. prev = 그 줄의 이전 값(없으면 null), at = 시작 시각(일괄 강화는 줄마다 늦춤),
// attackMs = 공격 시트 한 번 길이. 공격·반짝이는 재생 중이면 이어서, 번쩍임은 240ms 뒤에만, "+1"은 매번 새로.
export function stageFxOnUpgrade(prev, at, attackMs) {
  return {
    atk: prev && at < prev.atk + attackMs ? prev.atk : at,
    flash: prev && at - prev.flash < FX_FLASH_GAP_MS ? prev.flash : at,
    spark: prev && at < prev.spark + FX_SPARK_MS ? prev.spark : at,
    plus: at,
    grade: prev && at < prev.plus + FX_GRADE_MS ? prev.grade : at, // 레벨 구간 이펙트 시작 - 보이는 중이면 이어서
  };
}

// 일괄 강화 버튼 - 골고루 올릴 레벨 수(+N)와 총 비용.
export function statueAllInfo(balance, levels, gold) {
  const { count, cost } = evenTowerLevelUps(balance, levels, gold);
  return { count, cost };
}

// rebirth = 환생 입구 버튼을 보일지(docs/rebirth.md 9장) - 수호자 탭에서만, 상황 글자 자리에 큰 버튼.
export function layoutPrepPopup(screenW, screenH, context, tab, rebirth = false) {
  const scale = screenW / BASIS_W;
  const H = Math.round(screenH / scale);
  const m = HUD_CONFIG.popup.sheet;
  const sheet = rect(m.marginX, m.top, BASIS_W - m.marginX * 2, H - m.top - m.bottom);
  const ix = sheet.x + SIDE;
  const iw = sheet.width - SIDE * 2;
  const bare = context === 'vault'; // 상황 줄·골드·탭 줄 없음
  const hasClose = context === 'village' || context === 'towerTap' || bare;
  const hasAction = context === 'floorClear' || context === 'defeat';

  const out = { scale, basisH: H, context, tab, sheet, emblem: { cx: sheet.x + sheet.width / 2, cy: sheet.y } };
  // 닫기 그림 16x16(화면 32), 터치 44x44.
  out.close = hasClose ? rect(sheet.x + sheet.width - 52, sheet.y + 8, 44, 44) : null;
  out.title = rect(ix + 48, sheet.y + 36, iw - 96, 32);
  out.rebirth = !bare && rebirth && tab === 'statue' ? rect(ix, sheet.y + 68, iw - 132, 38) : null;
  out.status = bare || out.rebirth ? null : rect(ix, sheet.y + 72, iw - 132, 32);
  out.goldChip = bare ? null : rect(ix + iw - 124, sheet.y + 72, 124, 32);

  const tabY = sheet.y + 108;
  const keys = prepTabs(context);
  const tw = Math.floor((iw - 6 * (keys.length - 1)) / keys.length);
  out.tabs = {};
  keys.forEach((key, i) => (out.tabs[key] = rect(ix + i * (tw + 6), tabY, tw, TAB_HIT_H)));

  const bodyY = bare ? sheet.y + 84 : tabY + TAB_HIT_H;
  const actionY = sheet.y + sheet.height - BOTTOM - ACTION_H;
  const bodyBottom = hasAction ? actionY - 8 : sheet.y + sheet.height - BOTTOM;
  out.body = rect(ix, bodyY, iw, bodyBottom - bodyY);
  out.content = rect(ix + 10, bodyY + 10, iw - 20, out.body.height - 20);

  out.actions = [];
  if (context === 'floorClear') {
    const vw = Math.round((iw - 8) / 3); // [마을로] 1/3, [{n+1}층으로] 나머지
    out.actions.push({ kind: 'village', rect: rect(ix, actionY, vw, ACTION_H) });
    out.actions.push({ kind: 'next', rect: rect(ix + vw + 8, actionY, iw - vw - 8, ACTION_H) });
  } else if (context === 'defeat') {
    const hw = (iw - 8) / 2;
    out.actions.push({ kind: 'village', rect: rect(ix, actionY, hw, ACTION_H) });
    out.actions.push({ kind: 'retry', rect: rect(ix + hw + 8, actionY, hw, ACTION_H) });
  }

  const c = out.content;
  if (tab === 'statue') out.statue = layoutStatueTab(c);
  else if (tab === 'spirit') out.spirit = { content: c }; // 본문 터치 사각형은 그릴 때 layout.spiritHits에(보유 수에 따라 달라진다)
  else out.vault = vaultSections(c);
  return out;
}

function layoutStatueTab(c) {
  const rowHFor = (g) => Math.min(ROW_MAX_H, Math.floor((c.height - FOOTER_H - ALL_H - g * 6) / 5));
  let gap = ROW_GAP;
  let rowH = rowHFor(gap);
  if (rowH < ROW_MIN_H) rowH = rowHFor((gap = ROW_GAP_TIGHT));
  const rows = [];
  for (let i = 0; i < 5; i++) {
    const card = rect(c.x, c.y + i * (rowH + gap), c.width, rowH);
    const mid = card.y + rowH / 2;
    const upgrade = rect(card.x + card.width - 8 - UPGRADE_W, Math.round(mid - (UPGRADE_H + 4 + MAX_H) / 2), UPGRADE_W, UPGRADE_H);
    const max = rect(upgrade.x, upgrade.y + UPGRADE_H + 4, UPGRADE_W, MAX_H);
    const tx = card.x + 8 + STAGE_W + 14;
    const textW = upgrade.x - 8 - tx;
    rows.push({
      card,
      statueBox: rect(card.x + 8, Math.round(mid - STAGE_H / 2), STAGE_W, STAGE_H), // 수호자 무대(27x31 x3)
      name: rect(tx, Math.round(mid - 42), textW, 22),
      // box_floor 테두리가 원본 5(화면 10)씩이라 32 높이여야 안쪽 12에 글자가 테를 안 덮는다("Lv.200"까지 폭 44).
      badge: rect(tx, Math.round(mid - 17), 64, 32),
      plus: rect(tx + 70, Math.round(mid - 17), 40, 32),
      attack: rect(tx, Math.round(mid + 19), textW, 22),
      upgrade,
      max,
    });
  }
  const fy = rows[4].card.y + rowH + gap;
  const half = Math.floor(c.width / 2);
  return { rows, hint: rect(c.x, fy, half, FOOTER_H), total: rect(c.x + half, fy, c.width - half, FOOTER_H), all: rect(c.x, fy + FOOTER_H + gap, c.width, ALL_H) };
}

// 가이드 대상(docs/guide.md 3장) -> 화면 rect(basis x layout.scale). 지금 탭·상황에 없는 대상은 null.
export function prepGuideRect(layout, name) {
  if (!layout) return null;
  const st = layout.statue;
  const wrap = (a, b) => a && b && rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x), Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y));
  const r = {
    prepStatus: layout.status ? wrap(layout.status, layout.goldChip) : layout.goldChip, // 상황 줄 + 골드(잠긴 환생 버튼 자리면 골드만 - 신규 유저에게 '환생'이 강조되지 않게)
    prepRebirth: layout.rebirth,
    prepStatues: st && wrap(st.rows[0].card, st.rows[4].card),
    prepUpgrade0: st?.rows[0].upgrade,
    prepAtk0: st?.rows[0].attack,
    prepAll: st?.all,
    prepTabSpirit: layout.tabs.spirit,
    prepSpiritBody: layout.spirit ? layout.body : null,
    prepNext: layout.actions.find((a) => a.kind === 'next')?.rect,
  }[name];
  const k = layout.scale;
  return r ? rect(r.x * k, r.y * k, r.width * k, r.height * k) : null;
}

const inside = (x, y, r) => r && x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

// x, y = 캔버스 화면 좌표. 보관함 본문은 drawPrepPopup이 채운 layout.vaultHits(basis)로 판정한다.
export function hitPrepPopup(layout, x, y) {
  const bx = x / layout.scale;
  const by = y / layout.scale;
  if (inside(bx, by, layout.close)) return { type: 'close' };
  for (const key in layout.tabs) if (inside(bx, by, layout.tabs[key])) return { type: 'tab', tab: key };
  if (inside(bx, by, layout.rebirth)) return { type: 'rebirth' };
  for (const a of layout.actions) if (inside(bx, by, a.rect)) return { type: 'action', action: a.kind };
  if (layout.statue) {
    for (let i = 0; i < 5; i++) {
      const row = layout.statue.rows[i];
      if (inside(bx, by, row.upgrade)) return { type: 'upgrade', index: i };
      if (inside(bx, by, row.max)) return { type: 'max', index: i };
    }
    if (inside(bx, by, layout.statue.all)) return { type: 'all' };
  }
  if (layout.spirit && layout.spiritHits) {
    const hit = hitSpiritTab(layout.spiritHits, bx, by);
    if (hit) return hit;
  }
  const v = layout.vaultHits;
  if (v) {
    for (const [filter, r] of Object.entries(v.tabs)) if (inside(bx, by, r)) return { type: 'filter', filter };
    for (let i = 0; i < v.equip.length; i++) if (inside(bx, by, v.equip[i])) return { type: 'slot', index: i };
    for (const [id, r] of Object.entries(v.preFloor)) if (inside(bx, by, r)) return { type: 'reserve', id };
    for (const a of v.actions) if (inside(bx, by, a.rect)) return { type: 'detailAction', action: a };
    if (inside(bx, by, v.grid)) {
      const hit = Object.entries(v.items).find(([, r]) => inside(bx, by, r));
      return { type: 'item', id: hit ? hit[0] : null, by };
    }
  }
  // 카드 바깥 탭 = 닫기(X가 있는 상황만). 층 클리어/패배는 아래 버튼만 나가는 길.
  if (layout.close && !inside(bx, by, layout.sheet)) return { type: 'close' };
  return null;
}

// state = openPrepState + fx[줄] = stageFxOnUpgrade 결과 + view(그릴 값):
// view = { floor, best, gold, totalAttack, rebirth: { glow, calm, locked(해금 층 전), lockedMsg(누른 뒤 안내) } | null(입구 버튼 없음), towers: [{ color, name, level, look, fxTier(레벨 구간 이펙트 tier, 설정에서 끄면 0), atk, nextAtk, info: statueRowInfo }],
//          nowMs, drawStatue(ctx, color, cx, cy, size, grade), drawStageGuardian(ctx, color, look, x, y, now, anim),
//          drawVault(rect) -> 터치 사각형,
//          spirit: { cfg, owned, slots, pending, stones, gold, floorReward } (spiritTab.js, 정령 설정이 없으면 null) }
export function drawPrepPopup(ctx, assets, state, layout) {
  const { sheet, view } = { sheet: layout.sheet, view: state.view };
  ctx.save();
  ctx.scale(layout.scale, layout.scale);
  ctx.imageSmoothingEnabled = false;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = HUD_CONFIG.popup.overlayColor;
  const F = screen.full; // 블리드까지(basis 좌표로)
  ctx.fillRect(F.x / layout.scale, F.y / layout.scale, F.width / layout.scale, F.height / layout.scale);

  nine(ctx, assets, 'menu/popup_menu.png', sheet, '#221c2b');
  drawFixedImage(ctx, assets, state.context === 'vault' ? 'upgrade/emblem_vault.png' : 'upgrade/emblem_upgrade.png', layout.emblem.cx, layout.emblem.cy, K);
  if (layout.close) drawFixedImage(ctx, assets, 'menu/btn_close.png', layout.close.x + 22, layout.close.y + 22, K);

  const n = view.floor;
  const titleKey = state.context === 'towerTap' ? 'village' : state.context;
  label(ctx, t(`popup.prep.title.${titleKey}`, { n }), layout.title, C.title, 22, true, 'center');
  if (layout.status) {
    const statusText = state.context === 'towerTap' ? t('popup.pause.title') : t(`popup.prep.status.${state.context}`, { best: view.best });
    label(ctx, statusText, layout.status, C.sub, 13, false, 'left');
  }
  if (layout.goldChip) drawGoldChip(ctx, assets, layout.goldChip, view.gold);
  if (layout.rebirth) drawRebirthButton(ctx, assets, layout.rebirth, view.rebirth.glow, view.nowMs, view.rebirth.calm, view.rebirth.locked, view.rebirth.lockedMsg);

  // 탭: 꺼진 탭 → 본문 → 켜진 탭(본문 윗변을 덮게).
  const body = layout.body;
  for (const key in layout.tabs) if (key !== state.tab) drawTab(ctx, assets, layout.tabs[key], key, false);
  nine(ctx, assets, 'upgrade/tab_body.png', body, '#15121c');
  if (layout.tabs[state.tab]) drawTab(ctx, assets, layout.tabs[state.tab], state.tab, true);

  if (layout.statue) drawStatueTab(ctx, assets, state, layout.statue, view);
  else if (layout.spirit) layout.spiritHits = view.spirit ? drawSpiritTab(ctx, assets, layout.content, view.spirit, state.spirit, view.towers, view.drawStageGuardian, view.nowMs, layout.scale) : null;
  else layout.vaultHits = view.drawVault ? view.drawVault(layout.content) : null;

  for (const a of layout.actions) {
    const path = a.kind === 'next' ? 'buttons/btn_gold.png' : a.kind === 'retry' ? 'buttons/btn_primary.png' : 'buttons/btn_secondary.png';
    const meta = nine(ctx, assets, path, a.rect, HUD_CONFIG.popup.ghost);
    const text = a.kind === 'next' ? t('popup.prep.next', { n: n + 1 }) : a.kind === 'retry' ? t('popup.prep.retry', { n }) : t('popup.prep.village');
    label(ctx, text, a.rect, meta?.textColor ?? C.text, 16, true, 'center', a.kind === 'next' ? { outline: false } : undefined);
  }
  ctx.restore();
}

const STAGE_ANIM = { row: 0, atk: -Infinity, flash: -Infinity, tier: 0 }; // drawStageGuardian에 넘기는 값(매 프레임 재사용)

function drawStatueTab(ctx, assets, state, tab, view) {
  const now = view.nowMs;
  const sc = ctx.getTransform?.().a || 1; // 무대는 기기 px에 맞춰 그린다(x3 픽셀 굵기 균일)
  tab.rows.forEach((row, i) => {
    const tower = view.towers[i];
    if (!tower) return;
    const { info } = tower;
    const selected = state.selectedTower === i;
    nine(ctx, assets, selected ? 'upgrade/card_selected.png' : 'upgrade/card.png', row.card, '#1f1b2b');
    // 무대: 바탕 → 바닥 빛(줄마다 엇갈려 숨쉼) → 받침 → 수호자(idle, 강화하면 공격 1번 + 번쩍임) → 반짝이.
    const fx = state.fx?.[i];
    const sx = Math.round(row.statueBox.x * sc) / sc;
    const sy = Math.round(row.statueBox.y * sc) / sc;
    stageImg(ctx, assets, 'stage_back', 0, 27, 31, sx, sy);
    stageImg(ctx, assets, `stage_glow_${tower.color}`, ((Math.floor(now / GLOW_MS) + i) % GLOW_FRAMES) * 27, 27, 31, sx, sy);
    stageImg(ctx, assets, 'stage_disc', 0, 19, 3, sx + 4 * STAGE_K, sy + 28 * STAGE_K);
    STAGE_ANIM.row = i;
    STAGE_ANIM.atk = fx ? fx.atk : -Infinity;
    STAGE_ANIM.flash = fx ? fx.flash : -Infinity;
    STAGE_ANIM.tier = fx && now >= fx.grade && now < fx.plus + FX_GRADE_MS ? tower.fxTier ?? 0 : 0;
    // 환생 연출: 수호자가 흰빛으로 사라졌다 다시 선다(rebirthFx).
    const rf0 = state.rbFx != null ? rebirthFx(now, state.rbFx) : null;
    const rf = rf0 && !rf0.done ? rf0 : null;
    if (rf) ctx.globalAlpha = rf.guardian;
    view.drawStageGuardian?.(ctx, tower.color, tower.look, sx, sy, now, STAGE_ANIM);
    if (rf) {
      // 같은 그림을 더하기로 겹쳐 실루엣만 하얗게(그림 밖은 안 칠한다). shortcut: 3번 덧그림, 흰 실루엣 시트가 오면 그걸로.
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = rf.white;
      for (let k = 0; k < 3; k++) view.drawStageGuardian?.(ctx, tower.color, tower.look, sx, sy, now, STAGE_ANIM);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    const sparkAge = fx ? now - fx.spark : -1;
    if (sparkAge >= 0 && sparkAge < FX_SPARK_MS) {
      const ramp = assets?.skillManifest?.tint?.ramps?.[tower.color]?.[3] ?? C.white;
      const neon = assets?.guardianFxManifest?.outline?.colors?.[tower.color]?.bright ?? C.white;
      for (let k = 0; k < 6; k++) {
        ctx.fillStyle = k % 2 ? neon : ramp;
        const ny = Math.floor(25 - ((sparkAge / FX_SPARK_MS + k / 6) % 1) * 22);
        ctx.fillRect(sx + (5 + ((k * 7) % 17)) * STAGE_K, sy + ny * STAGE_K, STAGE_K, STAGE_K);
      }
    }

    label(ctx, tower.name, row.name, selected ? C.title : C.text, 15, true, 'left', NAME_OUTLINE);
    nine(ctx, assets, 'panels/box_floor.png', row.badge, HUD_CONFIG.panel.raised);
    label(ctx, `Lv.${tower.level}`, row.badge, C.text, 12, true, 'center');
    const age = fx ? now - fx.plus : -1; // 일괄 강화는 시작 시각이 미래일 수 있다(음수 = 아직)
    if (age >= 0 && age < FX_PLUS_MS) number(ctx, assets, '+1', row.plus.x + 18, row.plus.y + 16 - Math.round((age / FX_PLUS_MS) * 6), 'green');

    // 공격 412 › 498 - 글자는 회색, 숫자는 데미지 폰트(현재 흰, 다음 초록).
    const ay = row.attack.y + row.attack.height / 2;
    ctx.font = getFontString(13);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.sub;
    const word = t('popup.prep.attack');
    drawText(ctx, word, row.attack.x, ay);
    let ax = row.attack.x + Math.ceil(textWidth(ctx, word)) + 8;
    const cur = formatNum(tower.atk);
    ax += number(ctx, assets, cur, ax, ay, 'white', 'left');
    if (!info.maxed) {
      ctx.fillStyle = C.sub;
      ctx.font = getFontString(14, true);
      drawText(ctx, '›', ax + 5, ay);
      number(ctx, assets, formatNum(tower.nextAtk), ax + 16, ay, 'green', 'left');
    }

    // 강화(btn_gold, 코인 + 비용) / MAX +N(btn_primary). 골드 부족·최대 레벨 = btn_disabled.
    const up = row.upgrade;
    const upMeta = nine(ctx, assets, info.affordable ? 'buttons/btn_gold.png' : 'upgrade/btn_disabled.png', up, HUD_CONFIG.popup.disabled);
    if (info.maxed) label(ctx, t('popup.prep.maxLevel'), up, C.sub, 15, true, 'center');
    else {
      ctx.font = getFontString(15, true);
      const costText = formatNum(info.cost);
      const tw = numberWidth(assets, costText) ?? textWidth(ctx, costText);
      const left = Math.round(up.x + up.width / 2 - (16 + 6 + tw) / 2);
      drawFixedImage(ctx, assets, 'icons/gold.png', left + 8, up.y + up.height / 2, 1); // 상단 골드와 같은 그림(16px)
      if (info.affordable) label(ctx, costText, rect(left + 22, up.y, tw, up.height), upMeta?.textColor ?? C.outline, 15, true, 'left', { outline: false });
      else number(ctx, assets, costText, left + 22, up.y + up.height / 2, 'red', 'left', true);
    }
    // 최대 강화 = 도착 레벨(+N은 강화 등급처럼 읽혀서). 최대 레벨이면 아래 버튼 없음, 골드 부족은 글자로 구분.
    if (info.maxed) return;
    const canMax = info.maxUps > 0;
    const mxMeta = nine(ctx, assets, canMax ? 'buttons/btn_primary.png' : 'upgrade/btn_disabled.png', row.max, HUD_CONFIG.popup.disabled);
    label(ctx, canMax ? t('popup.prep.maxTo', { lv: tower.level + info.maxUps }) : t('popup.prep.noGold'), row.max, canMax ? mxMeta?.textColor ?? C.text : C.sub, 13, true, 'center');
  });
  label(ctx, t('popup.prep.holdHint'), tab.hint, C.sub, 12, false, 'left');
  label(ctx, t('popup.prep.totalAttack', { n: formatNum(view.totalAttack) }), tab.total, C.text, 13, true, 'right');
  const all = view.all ?? { count: 0, cost: 0 };
  const can = all.count > 0;
  const allMeta = nine(ctx, assets, can ? 'buttons/btn_primary.png' : 'upgrade/btn_disabled.png', tab.all, HUD_CONFIG.popup.disabled);
  const allText = can ? t('popup.prep.allN', { cost: formatNum(all.cost) }) : t('popup.prep.all');
  label(ctx, allText, tab.all, can ? allMeta?.textColor ?? C.text : C.sub, 14, true, 'center');
}

// 무대 그림 한 장(x3). sx = 시트 안 프레임 x.
function stageImg(ctx, assets, name, sx, w, h, x, y) {
  const st = getUi(assets, `upgrade/stage/${name}.png`);
  if (uiReady(st)) ctx.drawImage(st.img, sx, 0, w, h, x, y, w * STAGE_K, h * STAGE_K);
}

function drawTab(ctx, assets, r, key, on) {
  const locked = key === 'spirit' && HUD_CONFIG.spiritTab.locked;
  const draw = rect(r.x, r.y, r.width, r.height + TAB_OVERLAP);
  nine(ctx, assets, on ? 'upgrade/tab_on.png' : 'upgrade/tab_off.png', draw, on ? HUD_CONFIG.popup.ghost : C.outline);
  ctx.font = getFontString(15, true);
  const text = t(`popup.prep.tab.${key}`);
  // 탭 그림 윗테(원본 6 = 12)를 빼고 보이는 안쪽(12~38)의 가운데에 가깝게.
  const cy = r.y + r.height / 2 + 5;
  let cx = r.x + r.width / 2;
  if (locked) {
    const w = 24 + 4 + textWidth(ctx, text);
    drawFixedImage(ctx, assets, 'icons/lock.png', cx - w / 2 + 12, cy, K);
    cx += 14;
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = on && !locked ? C.text : C.sub;
  drawText(ctx, text, cx, cy);
}

function drawGoldChip(ctx, assets, r, gold) {
  nine(ctx, assets, 'menu/inset.png', r, C.outline);
  drawFixedImage(ctx, assets, 'icons/gold.png', r.x + 20, r.y + r.height / 2, K);
  label(ctx, formatNum(gold), rect(r.x + 38, r.y, r.width - 46, r.height), C.title, 16, true, 'right');
}

// 9-slice(원본 x2). 그림이 없으면 단색 사각형. 반환 = manifest 메타(textColor 등).
export function nine(ctx, assets, path, r, fallback) {
  const st = getUi(assets, path);
  const meta = getUiMeta(assets, path);
  if (uiReady(st) && meta?.slice) drawNine(ctx, st.img, meta.slice, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), K);
  else {
    ctx.fillStyle = fallback;
    ctx.fillRect(r.x, r.y, r.width, r.height);
  }
  return meta;
}

// 한 줄 글자(넘치면 …). align = 'left'|'center'|'right', 세로는 r 가운데.
export function label(ctx, text, r, color, size, bold, align, opts) {
  ctx.font = getFontString(size, bold);
  ctx.textAlign = align;
  ctx.fillStyle = color;
  let s = text;
  if (textWidth(ctx, s) > r.width) {
    while (s.length > 1 && textWidth(ctx, `${s}…`) > r.width) s = s.slice(0, -1);
    s = `${s}…`;
  }
  const x = align === 'left' ? r.x : align === 'right' ? r.x + r.width : r.x + r.width / 2;
  drawText(ctx, s, x, r.y + r.height / 2, opts);
}

// 데미지 폰트 폭(원본 x2) - 폰트가 없으면 null.
function numberWidth(assets, text) {
  const font = assets?.uiFont;
  if (!font?.chars) return null;
  let w = 1;
  for (const c of text) {
    if (!(c in font.widths)) return null; // K·M 같은 단위 글자는 숫자 그림에 없다 -> 일반 글꼴
    w += font.widths[c] - 1;
  }
  return w * K;
}

// 데미지 폰트 숫자(가운데 정렬, align 'left'면 x가 왼쪽). bg = 검은 바탕(골드 부족 비용). 반환 = 그린 폭.
function number(ctx, assets, text, x, cy, variant, align = 'center', bg = false) {
  const font = assets?.uiFont;
  const img = getUiFont(assets, variant);
  const w = numberWidth(assets, text);
  if (w == null || !uiReady(img)) {
    ctx.font = getFontString(15, true);
    ctx.textAlign = align;
    ctx.fillStyle = variant === 'red' ? C.red : variant === 'green' ? HUD_CONFIG.popup.upgradeColor : C.text;
    drawText(ctx, text, x, cy);
    return textWidth(ctx, text);
  }
  const h = font.cellH * K;
  const cx = align === 'left' ? x + w / 2 : x;
  const top = Math.round(cy - h / 2);
  if (bg) {
    ctx.fillStyle = C.outline;
    ctx.fillRect(Math.round(cx - w / 2) - K, top - K, w + K * 2, h + K * 2);
  }
  drawDamage(ctx, img.img, font, text, cx, top, K);
  return w;
}
