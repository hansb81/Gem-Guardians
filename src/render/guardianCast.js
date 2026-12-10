// 수호자 특수 기술 시전 연출(assets/guardians/cast/cast_manifest.json). 새 캐릭터 그림 없이 idle 시트(등급 포함)
// 프레임 0을 사각형으로 잘라 옮기고(지팡이) 발밑 기준으로 늘였다 줄여 포즈를 만든다. 수치는 전부 manifest.
// 시전 시각은 SkillFx.castStartMs[색](skillCast 이벤트를 처음 본 순간). 피해·대상은 건드리지 않는다.
import { buildOutlineSheets, drawAtkSprite, glowPhase, GLOW } from './guardianFx.js';
import { drawImageSnapped } from './screenFit.js';
import { drawText } from './uiKit.js';
import { getFontString } from '../config/fonts.js';
import { t } from '../config/i18n.js';

const BONE = '#e8dcc0';

// idle 시트마다 포즈 6프레임을 원본 크기로 한 번 그려 둔 캐시 { sheet, bone, outline, W, H, padL, padT }.
// animData._cast에 둔다(실패 = null). 몸은 이 캐시 한 장을 그린다(rect 4번 그린 것과 같은 픽셀).
function poseCache(animData, pose, outlineColors) {
  if (animData._cast !== undefined) return animData._cast;
  const { frameW: fw, frameH: fh } = animData;
  const padL = Math.max(...pose.staffFwd) + 1;
  const padT = Math.max(...pose.staffUp) + 1;
  const W = fw + padL;
  const H = fh + padT;
  const sheet = document.createElement('canvas');
  sheet.width = W * pose.frames;
  sheet.height = H;
  const c = sheet.getContext('2d');
  const sx0 = pose.srcFrame * fw;
  for (let f = 0; f < pose.frames; f++) {
    const put = ([x, y, w, h], dx, dy) => c.drawImage(animData.state.img, sx0 + x, y, w, h, f * W + padL + x - dx, padT + y - dy, w, h);
    for (const r of pose.bodyRects) put(r, 0, 0);
    for (const r of pose.staffRects) put(r, pose.staffFwd[f], pose.staffUp[f]);
  }
  const bone = document.createElement('canvas');
  bone.width = sheet.width;
  bone.height = H;
  const b = bone.getContext('2d');
  b.drawImage(sheet, 0, 0);
  b.globalCompositeOperation = 'source-in';
  b.fillStyle = BONE;
  b.fillRect(0, 0, bone.width, H);
  const outline = outlineColors ? buildOutlineSheets(sheet, W, H, pose.frames, outlineColors) : null;
  return (animData._cast = { sheet, bone, outline, W, H, padL, padT });
}

// 시전 포즈 몸(+윤곽·번쩍·모자). 호출 쪽 ctx = 발 x로 옮기고 좌우 반전한 상태(기존 수호자 그리기와 같은 변환).
// 반환 false = 포즈를 못 그림(호출 쪽이 평소 idle을 그린다).
// hat(ctx, x, y, s) = 프레임 왼쪽 위 기준 모자 그리기(겨울). tier/slot/fxNow = 기존 T3+ 윤곽 맥동.
export function drawCastPose(ctx, assets, animData, color, el, footY, tier, slot, fxNow, hat) {
  const man = assets?.castManifest;
  const pose = man?.pose;
  if (!pose || !animData?.drawScale || !animData.state.loaded || animData.state.failed) return false;
  const f = Math.min(pose.frames - 1, Math.floor(el / pose.frameMs));
  const c = poseCache(animData, pose, assets.guardianFxManifest?.outline?.colors?.[color]);
  const s = animData.drawScale;
  const drawW = animData.frameW * s;
  const drawH = animData.frameH * s;
  ctx.save();
  ctx.translate(0, footY);
  ctx.scale(pose.bodyScaleX[f], pose.bodyScaleY[f]);
  const x = -drawW / 2 - c.padL * s;
  const y = -drawH - c.padT * s;
  // 윤곽: 시전 구간은 bright/dim 교대, 밖이면 T3+ 수호자의 평소 맥동을 포즈 모양으로(두 겹 없이 하나만).
  const outlineM = assets.guardianFxManifest?.outline;
  let phase = null;
  if (el >= pose.glowFromMs && el < pose.glowToMs) phase = Math.floor((el - pose.glowFromMs) / pose.glowStepMs) % 2 ? 'dim' : 'bright';
  else if (outlineM && tier >= outlineM.fromTier && GLOW.mode !== 'off') phase = glowPhase(fxNow, slot);
  if (phase && c.outline) drawImageSnapped(ctx, c.outline[phase], f * (c.W + 2), 0, c.W + 2, c.H + 2, x - s, y - s, (c.W + 2) * s, (c.H + 2) * s);
  const flash = pose.flashFrames.includes(f) && el - f * pose.frameMs < pose.flashMs;
  drawImageSnapped(ctx, flash ? c.bone : c.sheet, f * c.W, 0, c.W, c.H, x, y, c.W * s, c.H * s);
  hat?.(ctx, -drawW / 2, -drawH, s);
  ctx.restore();
  return true;
}

// 지팡이 머리 픽셀 가운데의 화면 좌표(반전·스케일 반영) - 포즈 프레임 f 기준.
function staffHead(pose, animData, f, x0, footY, out) {
  const s = animData.drawScale;
  const hx = pose.staffHeadBase[0] - pose.staffFwd[f];
  const hy = pose.staffHeadBase[1] - pose.staffUp[f];
  out.x = x0 - (-animData.frameW / 2 + hx + 0.5) * s * pose.bodyScaleX[f];
  out.y = footY + (-animData.frameH + hy + 0.5) * s * pose.bodyScaleY[f];
  return out;
}

// 수호자보다 먼저: 발밑 마법진(1회).
export function drawCastBack(ctx, assets, color, el, x0, footY, s) {
  const sg = assets?.castManifest?.sigil;
  const img = assets?.castSheets?.sigil?.[color];
  if (!sg || !img) return;
  const f = Math.floor(el / sg.frameMs);
  if (f < 0 || f >= sg.frames) return;
  drawImageSnapped(ctx, img, f * sg.frameW, 0, sg.frameW, sg.frameH, x0 - sg.anchor[0] * s, footY - sg.anchor[1] * s, sg.frameW * s, sg.frameH * s);
}

const head = { x: 0, y: 0 };

// 수호자 다음: 지팡이 섬광(atk_cast5_{색}) + 위로 날아오르는 빛 구슬. animData = 그 수호자의 idle 시트.
export function drawCastFront(ctx, assets, animData, color, el, x0, footY) {
  const man = assets?.castManifest;
  const pose = man?.pose;
  if (!pose || !animData?.drawScale) return;
  const s = animData.drawScale;
  const last = pose.frames - 1;
  const burstEl = el - man.burst.atMs;
  const cfg = assets.guardianAtkManifest?.cast?.[5]?.[color];
  if (cfg && burstEl >= 0 && burstEl < cfg.frames * cfg.frameMs) {
    staffHead(pose, animData, Math.min(last, Math.floor(man.burst.atMs / pose.frameMs)), x0, footY, head);
    drawAtkSprite(ctx, assets, 'cast', 5, color, Math.floor(burstEl / cfg.frameMs), head.x - s / 2, head.y - s / 2, s, false);
  }
  const orb = man.orb;
  const img = assets.castSheets?.orb?.[color];
  const t = el - pose.orbAtMs;
  if (!img || t < 0 || t >= orb.riseMs) return;
  staffHead(pose, animData, Math.min(last, Math.floor(pose.orbAtMs / pose.frameMs)), x0, footY, head);
  const rise = 0.28 * t + 6 * (t / 100) ** 2; // manifest orb._rise 식(원본 px) - 위로만, 전투 패널 clip 밖은 안 보임
  const f = Math.floor(t / orb.frameMs) % orb.frames;
  drawImageSnapped(ctx, img, f * orb.frameW, 0, orb.frameW, orb.frameH, head.x - (orb.anchor[0] + 0.5) * s, head.y - (rise + orb.anchor[1] + 0.5) * s, orb.frameW * s, orb.frameH * s);
}

// ---------- 궁극기·대폭발 컷인(manifest cutin) ----------
const COLORS = ['red', 'blue', 'yellow', 'green', 'purple'];
const DIM = '#0d0a10';

// 사선 줄무늬 타일(원본 px, 색 n개면 gap*n 정사각 - 45도라 그 크기로 이어진다). 색 목록마다 한 번.
const stripeTiles = new Map();
function stripeTile(colors, gap, w) {
  const key = colors.join();
  let c = stripeTiles.get(key);
  if (c) return c;
  const P = gap * colors.length;
  c = document.createElement('canvas');
  c.width = c.height = P;
  const x = c.getContext('2d');
  for (let y = 0; y < P; y++) {
    colors.forEach((col, k) => {
      x.fillStyle = col;
      for (let i = 0; i < w; i++) x.fillRect((k * gap + y + i) % P, y, 1, 1);
    });
  }
  stripeTiles.set(key, c);
  return c;
}

// 포즈 프레임 3(스케일 1.0)을 k배로, 왼쪽 위 (x, y)에 좌우 반전해서.
function portrait(ctx, c, f, x, y, k) {
  ctx.save();
  ctx.translate(x + c.W * k, y);
  ctx.scale(-1, 1);
  ctx.drawImage(c.sheet, f * c.W, 0, c.W, c.H, 0, 0, c.W * k, c.H * k);
  ctx.restore();
}

// rect = 전투 패널(퍼즐 판은 안 가린다). idleOf(색) = 그 수호자가 지금 쓰는 idle(등급) 시트.
export function drawCutin(ctx, assets, rect, cut, now, idleOf) {
  const man = assets?.castManifest;
  const cu = man?.cutin;
  const total = man?.timing?.ultimateCutinMs;
  const el = now - cut.startMs;
  if (!cu || !total || el < 0 || el >= total) return;
  const ramps = man.tint.ramps;
  const big = cut.skill === 'color_color';
  const colors = big ? COLORS : [cut.color];
  const s = idleOf(colors[0])?.drawScale ?? 1;
  // 대폭발 띠 바탕·줄은 한 색이 아니라 마스크 회색(maskColors 0·2).
  const ramp = big ? man.tint.maskColors : ramps[cut.color];
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = cu.dimAlpha * (el >= total - cu.dimFadeMs ? 0.5 : 1);
  ctx.fillStyle = DIM;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.globalAlpha = 1;

  const W = rect.width;
  const H = cu.bandH * s;
  const top = Math.round(Math.max(rect.y, Math.min(rect.y + rect.height - H, rect.y + rect.height * cu.bandY - H / 2)));
  let off = 0;
  if (el < cu.slideInMs) off = -W * (1 - el / cu.slideInMs) ** 2; // ease-out으로 들어옴
  else if (el >= cu.holdUntilMs) off = W * Math.min(1, (el - cu.holdUntilMs) / cu.slideOutMs) ** 2;
  const bx = Math.round(rect.x + off);
  ctx.beginPath();
  ctx.rect(bx, top, W, H);
  ctx.clip();
  ctx.fillStyle = ramp[0];
  ctx.fillRect(bx, top, W, H);
  const pat = ctx.createPattern(stripeTile(colors.map((c) => ramps[c][1]), cu.stripeGap, cu.stripeW), 'repeat');
  pat.setTransform(new DOMMatrix([s, 0, 0, s, bx + Math.floor(el / cu.stripeStepMs) * s, top]));
  ctx.fillStyle = pat;
  ctx.fillRect(bx, top, W, H);
  ctx.fillStyle = ramp[2];
  ctx.fillRect(bx, top, W, s);
  ctx.fillRect(bx, top + H - s, W, s);

  const pose = man.pose;
  const f = 3;
  let tx = bx + 4 * s;
  for (let i = 0; i < colors.length; i++) {
    const a = idleOf(colors[i]);
    if (!a?.drawScale || !a.state.loaded || a.state.failed) continue;
    const c = poseCache(a, pose, assets.guardianFxManifest?.outline?.colors?.[colors[i]]);
    if (big) portrait(ctx, c, f, bx + (4 + i * c.W) * s, top + H - (c.H + 1) * s, s);
    else portrait(ctx, c, f, tx, top - (c.padT + cu.portraitY) * 2 * s, 2 * s);
    tx = big ? bx + (4 + (i + 1) * c.W + 4) * s : tx + (c.W * 2 + 4) * s;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = getFontString(H * 0.3, true); // 두 줄이 띠 높이 안에
  ctx.fillStyle = BONE;
  if (big) drawText(ctx, t('skillCast.bigBang'), tx, top + H / 2);
  else {
    drawText(ctx, t('skillCast.ultimate'), tx, top + H * 0.3);
    ctx.fillStyle = ramps[cut.color][3];
    drawText(ctx, t(`skillCast.color.${cut.color}`), tx, top + H * 0.7);
  }
  ctx.restore();
}
