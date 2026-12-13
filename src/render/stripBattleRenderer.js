// 데스크탑 스트립 전투 그림(docs/desktop.md 1·2장, D2). 전투 시뮬레이션은 그대로 두고 그리는 자리만 바꾼다:
// BattleRenderer를 물려받아 배치(트랙·바닥선·수호자 줄·배율)만 덮어쓰므로 투사체·명중·사망·스킬 이펙트는
// 같은 코드가 같은 좌표 변환으로 그린다.
//
// 좌표: 캔버스 변환은 "논리 1px = u/3 기기 px"(canvasRenderer.renderStrip). 모바일 그림 배율(수호자 drawScale 3)이
// 그대로 원본 1px = u 기기 px가 된다. 적은 assets.enemySpriteRules.displayScale = 3(renderStrip이 바꾼 사본)에
// 스트립 배율표(config/desktop.json scale)를 곱한다. 원본 1px = 논리 U(= 3)px.
// x: 적 진행도(progress 0 = 등장, 1 = 성벽)를 트랙에 선형으로 - 트랙 왼쪽 끝 = 수호자 줄 앞, 오른쪽 끝 = 스트립 오른쪽 끝.
// 걷는 시간·사거리는 progress 그대로라 모바일과 같다. y: 레인 무시, 모두 바닥선(발 기준), 흩기 0.
import { BattleRenderer } from './battleRenderer.js';
import { drawText } from './uiKit.js';
import { snapPx } from './screenFit.js';
import { getFontString } from '../config/fonts.js';
import DESKTOP from '../../config/desktop.json' with { type: 'json' };

export const U = 3; // 원본 1px = 논리 3px(= u 기기 px)
const BAND_CSS = 6; // 바닥 띠(A2) 높이 CSS px
const BAND = { fill: '#3b3347', top: '#655a74', line: '#0d0a10', dotGapCss: 14 };
const WALL = { w: 8, h: 30, fill: '#4a4058', brick: '#2a2333', edge: '#0d0a10' }; // 원본 px
const GUARDIAN_W = 20; // 수호자 원본 폭
const GUARDIAN_H = 26;
const GLOW_MS = 160;
const PLATE = { fill: '#221c2b', edge: '#0d0a10', text: '#e8dcc0' };

// 스트립 배율표(원본 1px당 u) - 보스는 그림 높이로 작은 보스/큰 보스를 나눈다(config/enemies.json bossScaleIfSmall.maxFrameH).
export function stripRankScale(rank, frameH, rules, scale = DESKTOP.scale) {
  if (rank === 'elite') return scale.elite;
  if (rank === 'boss') {
    const max = rules?.bossScaleIfSmall?.maxFrameH;
    return max != null && frameH != null && frameH <= max ? scale.bossSmall : scale.bossBig;
  }
  return scale.normal;
}

// 진행도 -> 트랙 x(논리 px). progress 1 = 트랙 왼쪽(수호자 줄 앞), 0 = 오른쪽 끝. BattleRenderer._enemyPixelPos와 같은 식.
export function stripEnemyX(track, progress) {
  const p = Math.min(1, Math.max(0, progress ?? 0));
  return track.x + track.width * (1 - p);
}

export class StripBattleRenderer extends BattleRenderer {
  constructor() {
    super();
    this.cssPerLogical = 1; // renderStrip이 매 프레임 넣는다(= u / 3 / dpr)
    this.holdNow = null; // 데스크탑 일시정지 중이면 적 걷기 프레임을 멈출 시각
    this.bossRects = []; // 여유 영역(스트립 위)으로 올라온 보스 그림 사각형(논리 px) - 클릭 받을 영역
  }

  _computeLayout(rect) {
    const L = 1 / this.cssPerLogical; // 논리 px per CSS px
    const band = Math.round(BAND_CSS * L);
    const ground = rect.y + rect.height - band;
    const headroom = Math.round(24 * L);
    const stripTop = rect.y + headroom;
    const wall = { x: rect.x + 2 * U, y: ground - WALL.h * U, width: WALL.w * U, height: WALL.h * U };
    const gap = DESKTOP.guardianGapU * U;
    const firstFoot = wall.x + wall.width + 2 * U + (GUARDIAN_W * U) / 2;
    this._feet = [0, 1, 2, 3, 4].map((i) => ({ x: firstFoot + i * gap, y: ground }));
    const front = firstFoot + 4 * gap + (GUARDIAN_W * U) / 2;
    const track = { x: front + 4 * U, y: stripTop, width: rect.x + rect.width - 2 * U - (front + 4 * U), height: ground - stripTop };
    const towerArea = { x: wall.x + wall.width, y: stripTop, width: front - wall.x - wall.width, height: ground - stripTop };
    // 성벽 HP 바: 수호자 줄 위(머리 위 3u), 폭 wallBarWidthU.
    const barH = 3 * U;
    const wallBar = { x: firstFoot - (GUARDIAN_W * U) / 2, y: ground - GUARDIAN_H * U - 3 * U - barH, width: DESKTOP.wallBarWidthU * U, height: barH };
    // 층 판: 스트립 오른쪽 끝 위쪽("37F☠ · 12"까지 들어가는 폭).
    const fontPx = Math.round(11 * L);
    const floorLabel = { x: rect.x + rect.width - Math.round(84 * L) - 2 * U, y: stripTop + 2 * U, width: Math.round(84 * L), height: fontPx + 4 * U };
    const bgRect = { x: rect.x, y: stripTop, width: rect.width, height: rect.y + rect.height - stripTop };
    this._strip = { ground, band, wall, rect, stripTop, fontPx, L };
    return { floorLabel, rebirthTag: null, wallBar, towerArea, track, content: bgRect, bgRect };
  }

  // 배경 A2: 바닥 띠 + 작은 성벽. 위는 투명. 받침(plinth)은 없음(null).
  _drawBackground(ctx) {
    const { ground, band, wall, rect, L } = this._strip;
    ctx.save();
    ctx.fillStyle = BAND.fill;
    ctx.fillRect(rect.x, ground, rect.width, band);
    ctx.fillStyle = BAND.top;
    ctx.fillRect(rect.x, ground, rect.width, U);
    ctx.fillStyle = BAND.line;
    ctx.fillRect(rect.x, ground + band - U, rect.width, U);
    const dotGap = Math.round(BAND.dotGapCss * L);
    for (let x = rect.x + Math.round(dotGap / 2); x < rect.x + rect.width; x += dotGap) ctx.fillRect(x, ground + 2 * U, U, U);
    // 성벽: 테두리 + 벽돌 줄(원본 5px마다 가로줄, 줄마다 엇갈린 세로 이음매)
    ctx.fillStyle = WALL.edge;
    ctx.fillRect(wall.x - U, wall.y - U, wall.width + 2 * U, wall.height + U);
    ctx.fillStyle = WALL.fill;
    ctx.fillRect(wall.x, wall.y, wall.width, wall.height);
    ctx.fillStyle = WALL.brick;
    for (let r = 1; r * 5 < WALL.h; r++) {
      const y = wall.y + r * 5 * U;
      ctx.fillRect(wall.x, y, wall.width, U);
      ctx.fillRect(wall.x + (r % 2 ? 3 : 6) * U, y - 4 * U, U, 4 * U);
    }
    ctx.restore();
    return null;
  }

  _drawEdgeFog() {}
  _drawFloorStartBanner() {}
  floorBannerActive() {
    return false;
  }
  _drawRebirthTag() {}
  _drawCutin() {} // 궁극기 컷인은 패널에(canvasRenderer.renderStrip)

  // 데미지 숫자: 글꼴 1px = u 기기 px(논리 U). 모바일 배율 3(치명타)만 2배. 위치·떠오르는 거리는 그대로.
  _drawFloatingNumber(ctx, x, y, text, t, color, assets, variant = 'white', scale = 2) {
    super._drawFloatingNumber(ctx, x, y, text, t, color, assets, variant, scale >= 3 ? 2 * U : U);
  }

  // 퍼즐에서 그 색 잼이 터짐 = 그 수호자가 짧게 번쩍(탭 레벨업 번쩍임 재사용). 빛줄기 대신.
  glowTower(towerId, now) {
    let fx = this._towerTapFx.get(towerId);
    if (!fx) this._towerTapFx.set(towerId, (fx = {}));
    fx.flashUntilMs = Math.max(fx.flashUntilMs ?? 0, now + GLOW_MS);
  }
  _drawSpirits() {} // 스트립에선 정령을 안 그린다(자리 없음 - docs/desktop.md 9장 D2 질문)
  _drawTowerLevelLabel() {}

  // "37F · 5"(남은 적 = 아직 안 나온 적 포함) - 작은 어두운 판. 기호뿐이라 번역 없음.
  _drawFloorLabel(ctx, rect, hud) {
    const tag = hud?.tag;
    const left = hud?.remainingEnemies;
    const text = `${hud?.floor ?? 1}F${tag === 'boss' ? '☠' : tag === 'elite' ? '✦' : ''}${left != null ? ` · ${left}` : ''}`;
    ctx.save();
    ctx.fillStyle = PLATE.edge;
    ctx.fillRect(rect.x - U, rect.y - U, rect.width + 2 * U, rect.height + 2 * U);
    ctx.fillStyle = PLATE.fill;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.font = getFontString(this._strip.fontPx, true);
    ctx.fillStyle = tag === 'boss' ? '#ff6b6b' : tag === 'elite' ? '#c58cff' : PLATE.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawText(ctx, text, rect.x + rect.width / 2, rect.y + rect.height / 2, { outline: false });
    ctx.restore();
  }

  // 성벽 HP: 단색 바(테두리 #0d0a10) - UI 9-slice는 스트립 배율에서 정수가 안 맞아 쓰지 않는다.
  _drawWallHealthBar(ctx, bar, battleState) {
    const max = battleState.wallMaxHealth || 1;
    const ratio = Math.min(1, Math.max(0, (battleState.wallHealth ?? max) / max));
    ctx.save();
    ctx.fillStyle = '#0d0a10';
    ctx.fillRect(bar.x - U, bar.y - U, bar.width + 2 * U, bar.height + 2 * U);
    ctx.fillStyle = '#2a2333';
    ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
    ctx.fillStyle = ratio > 0.5 ? '#5fbf5a' : ratio > 0.25 ? '#e0b84a' : '#d9483b';
    ctx.fillRect(bar.x, bar.y, Math.round((bar.width * ratio) / U) * U, bar.height);
    ctx.restore();
    this._wallGauge = bar; // 성벽 피격 번쩍임 칸(_drawEventOverlays)
  }

  // 수호자 5명 한 줄(battleState.towers 순서 그대로), 발 = 바닥선.
  _computeTowerFootPositions() {
    return this._feet ?? [];
  }

  _towerFrameSize(assets) {
    const m = assets?.towerManifest;
    const scale = U * DESKTOP.scale.guardian;
    return { frameW: (m?.frameW ?? 16) * scale, frameH: (m?.frameH ?? 20) * scale, scale };
  }

  _enemyFootY() {
    return this._strip.ground;
  }

  _rankScale(rank, frameH, rules) {
    return stripRankScale(rank, frameH, rules);
  }

  // 한 줄이라 아래/위가 없다 - 오른쪽(뒤) 적을 먼저 그려 앞 적이 위에 오게.
  _sortEnemies(order) {
    order.sort((a, b) => (a.enemy.progress ?? 0) - (b.enemy.progress ?? 0) || a.enemy.id - b.enemy.id);
  }

  // 이름표·일반 적 HP 바는 숨김. 보스만 HP 바.
  _drawEnemyLabels(ctx, enemy, uiCenterX, barBottomY, baseShapeSize, assets) {
    if (enemy.rank === 'boss') this._drawEnemyHealthBar(ctx, uiCenterX, barBottomY, 16 * U, enemy, assets, true);
  }

  _drawEnemies(ctx, track, enemies, events, towers, assets, now, battleState, paused) {
    super._drawEnemies(ctx, track, enemies, events, towers, assets, this.holdNow ?? now, battleState, paused);
    // 스트립 위 여유 영역까지 올라온 보스 = 클릭 받을 영역(창 밖으로 클릭이 새지 않게).
    this.bossRects.length = 0;
    for (const e of enemies) {
      if (e.rank !== 'boss' || e.state !== 'alive') continue;
      const s = this._skillFx.enemyState(e);
      if (s.headY == null || s.headY >= this._strip.stripTop) continue;
      const half = Math.max(8 * U, s.footX - s.frontX);
      this.bossRects.push({ x: s.footX - half, y: s.headY, width: half * 2, height: s.footY - s.headY });
    }
  }

  // 일시정지 안내(스트립 가운데).
  drawPauseNote(ctx, text) {
    const { rect, stripTop, ground, fontPx } = this._strip;
    ctx.save();
    ctx.font = getFontString(fontPx, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    drawText(ctx, text, snapPx(rect.x + rect.width / 2), snapPx((stripTop + ground) / 2));
    ctx.restore();
  }
}
