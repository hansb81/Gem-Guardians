// assets/ui/README.md의 drawNine/drawDamage를 그대로 구현한 공용 헬퍼.
// CanvasRenderer/BattleRenderer가 공유한다 - 이미지 로드 실패 시 호출부가 폴백 도형을
// 그리도록, 여기서는 이미지가 준비됐는지(uiReady)만 판단하고 그리기 자체는 실패하지 않는다.
import { audio } from '../audio/AudioManager.js';
import { drawCached, drawImageSnapped } from './screenFit.js';

const BUTTON_SOUND = { click: 'ui_click', cancel: 'ui_cancel', none: null };

// 모든 캔버스 버튼의 공용 판정: rect 안이면 버튼음을 내고 true. sound: 'click'(기본) |
// 'cancel'(취소/닫기/뒤로/팝업 X) | 'none'(전환음 등 자체 소리가 있는 버튼).
export function pressButton(x, y, rect, sound = 'click') {
  if (!rect || x < rect.x || x >= rect.x + rect.width || y < rect.y || y >= rect.y + rect.height) return false;
  if (BUTTON_SOUND[sound]) audio.play(BUTTON_SOUND[sound]);
  return true;
}

export function uiReady(state) {
  return !!(state && state.loaded && !state.failed);
}

// path(manifest.json의 키, 예: "icons/gold.png") -> 로드된 이미지 상태.
export function getUi(assets, path) {
  return assets?.uiImages?.get(path) ?? null;
}

export function getUiFont(assets, variant) {
  return assets?.uiFontImages?.get(variant) ?? null;
}

export function getUiMeta(assets, path) {
  return assets?.uiManifest?.assets?.[path] ?? null;
}

// 목표 화면 크기(px) -> "원본 px 정수 x k"로 스냅한 크기. 9-slice/박스 이미지가 늘어날 때
// 가장자리 무늬가 깨지지 않도록(README §9-slice 그리기) 항상 이 값을 w/h로 써야 한다.
export function snap(px, k = 2) {
  return Math.max(k, Math.round(px / k) * k);
}

// 고정 크기 아이콘(골드/다이아/벽/자물쇠, 버튼 아이콘, 팝업 엠블럼) - 원본 px x k를 중심
// (cx, cy) 기준으로 그린다. 그렸으면 true, 이미지가 없으면 false(호출부가 폴백 도형을
// 그려야 함을 알려준다).
export function drawFixedImage(ctx, assets, path, cx, cy, k = 2) {
  const state = getUi(assets, path);
  if (!uiReady(state)) return false;
  const w = state.img.width * k;
  const h = state.img.height * k;
  drawImageSnapped(ctx, state.img, cx - w / 2, cy - h / 2, w, h);
  return true;
}

// s = manifest slice [l, t, r, b], (x, y, w, h) = 화면 좌표, k = 배율(기본 2).
export function drawNine(ctx, img, s, x, y, w, h, k = 2) {
  if (img.src) drawCached(ctx, img, x, y, w, h, paintNineLayer, s, k);
  else paintNine(ctx, img, s, x, y, w, h, k);
}

// drawCached용(키 = 이미지, p1 = slice, p2 = k) - 호출마다 클로저를 만들지 않게 모듈 함수로.
const paintNineLayer = (g, x, y, w, h, img, s, k) => paintNine(g, img, s, x, y, w, h, k);

function paintNine(ctx, img, s, x, y, w, h, k) {
  const [l, t, r, b] = s;
  const sw = img.width;
  const sh = img.height;
  const sx = [0, l, sw - r, sw];
  const dx = [0, l * k, w - r * k, w];
  const sy = [0, t, sh - b, sh];
  const dy = [0, t * k, h - b * k, h];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const cw = sx[i + 1] - sx[i];
      const ch = sy[j + 1] - sy[j];
      const dw = dx[i + 1] - dx[i];
      const dh = dy[j + 1] - dy[j];
      if (cw > 0 && ch > 0 && dw > 0 && dh > 0) {
        drawImageSnapped(ctx, img, sx[i], sy[j], cw, ch, x + dx[i], y + dy[j], dw, dh);
      }
    }
  }
}

// 텍스트 좌표는 정수로 맞춘다(CLAUDE.md 다국어 폰트 규칙). Canvas의 fillText는
// imageSmoothingEnabled 같은 끄기 옵션이 없어 안티앨리어싱을 피할 수 없으므로(픽셀 폰트도
// 작은 크기에선 뿌옇게 보임), 기본으로 얇은 외곽선을 먼저 그려 또렷함/배경 대비를 보완한다.
// 다양한 배경(어두운 패널, 밝은 버튼, 스프라이트 위) 위에서 공용으로 써야 하므로 outline을
// 끄고 싶은 특수한 호출부만 { outline: false }를 넘기면 된다.
export function drawText(ctx, text, x, y, { outline = true, outlineColor = 'rgba(0, 0, 0, 0.65)', outlineWidth = 2 } = {}) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (outline) {
    // save/restore 대신 바꾼 4개만 되돌린다(글자마다 그리기 상태 전체를 복사하지 않게 - GC).
    const join = ctx.lineJoin;
    const miter = ctx.miterLimit;
    const stroke = ctx.strokeStyle;
    const lw = ctx.lineWidth;
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineWidth;
    drawChars(ctx, text, px, py, true);
    ctx.lineJoin = join;
    ctx.miterLimit = miter;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
  }
  drawChars(ctx, text, px, py, false);
}

// iOS 27.2.x WebKit: 처음 보는 문자열을 캔버스에 그리면(fillText·strokeText, 어느 캔버스든) 언젠가 화면 캔버스가
// 1/배율로 표시된다. 낱글자만 넘기면 안 생긴다(12-10 아이폰 진단: notext·tchar 정상, nostroke·nofill·tscratch·cpu 축소).
// 그래서 iOS는 글자를 한 자씩 그리고 폭도 낱글자 폭의 합으로 잰다. 글자 쌍 간격(kerning)만 빠진다.
export const IOS_WEBKIT = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const charWidths = new Map(); // font|글자 -> 폭

function charWidth(ctx, ch) {
  const k = ctx.font + '|' + ch;
  let w = charWidths.get(k);
  if (w === undefined) charWidths.set(k, (w = ctx.measureText(ch).width));
  return w;
}

// ctx.measureText(text).width 대신 쓴다(iOS는 낱글자 폭 합 - drawText와 같은 배치).
const textWidths = new Map(); // font -> Map(문자열 -> 폭). measureText는 부를 때마다 TextMetrics를 새로 만든다(GC)
let textWidthCount = 0;
const TEXT_WIDTH_MAX = 2000; // 숫자(골드·데미지)는 값마다 새 문자열이라 상한을 넘으면 통째로 비운다
// 웹폰트가 늦게 오면 그 전에 잰 폭(대체 글꼴)이 남는다 - 글꼴 로드가 끝날 때마다 비운다.
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => {
  textWidths.clear();
  charWidths.clear();
  textWidthCount = 0;
});

export function textWidth(ctx, text) {
  if (!IOS_WEBKIT) {
    const font = ctx.font;
    let byText = textWidths.get(font);
    if (!byText) textWidths.set(font, (byText = new Map()));
    let w = byText.get(text);
    if (w === undefined) {
      if (textWidthCount >= TEXT_WIDTH_MAX) {
        textWidths.clear();
        textWidths.set(font, byText);
        byText.clear();
        textWidthCount = 0;
      }
      byText.set(text, (w = ctx.measureText(text).width));
      textWidthCount++;
    }
    return w;
  }
  let w = 0;
  for (const ch of String(text)) w += charWidth(ctx, ch);
  return w;
}

function drawChars(ctx, text, x, y, stroke) {
  const s = String(text);
  if (!IOS_WEBKIT || s.length < 2) {
    if (stroke) ctx.strokeText(s, x, y);
    else ctx.fillText(s, x, y);
    return;
  }
  const align = ctx.textAlign;
  const w = textWidth(ctx, s);
  let cx = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w : x;
  ctx.textAlign = 'left';
  for (const ch of s) {
    if (ch !== ' ') {
      if (stroke) ctx.strokeText(ch, cx, y);
      else ctx.fillText(ch, cx, y);
    }
    cx += charWidth(ctx, ch);
  }
  ctx.textAlign = align;
}

// cx = 가운데 x. 치명타는 호출부가 k=3을 넘겨 더 크게 그린다(README: 평소 2배, 치명타 3배).
export function drawDamage(ctx, img, font, text, cx, y, k = 2) {
  let w = 1;
  for (const c of text) w += font.widths[c] - 1;
  let x = Math.round(cx - (w * k) / 2);
  for (const c of text) {
    const i = font.chars.indexOf(c);
    const gw = font.widths[c];
    drawImageSnapped(ctx, img, i * font.cellW, 0, gw, font.cellH, x, y, gw * k, font.cellH * k);
    x += (gw - 1) * k;
  }
}

// "N연쇄!" 이미지 폰트(assets/ui/README.md 연쇄 이미지 폰트) - 원본 px 폭(k 곱하기 전). 그림이 다 안 불러와졌으면 0.
export function chainWidth(assets, n, lang, tier) {
  const font = assets?.chainFont;
  const strip = font?.tiers?.[tier];
  const word = (font?.words?.[lang] ?? font?.words?.en)?.[tier];
  if (!strip || !word || !uiReady(getUi(assets, strip.file)) || !uiReady(getUi(assets, word.file))) return 0;
  let w = 0;
  for (let m = n; m > 0 || w === 0; m = Math.floor(m / 10)) w += strip.widths[m % 10] + font.gap; // 자릿수 순서와 무관한 합
  return w - font.gap + (font.wordGap[lang] ?? font.wordGap.en) + word.w;
}

// 숫자(chain_{tier} 스트립을 widths만큼 잘라 gap 겹쳐 이음) + wordGap + 단어 그림. (cx, cy) 가운데, 정수 배율 k. 못 그리면 false(호출부가 텍스트 폴백).
export function drawChain(ctx, assets, n, lang, tier, cx, cy, k) {
  const w = chainWidth(assets, n, lang, tier);
  if (!w) return false;
  const font = assets.chainFont;
  const strip = font.tiers[tier];
  const word = (font.words[lang] ?? font.words.en)[tier];
  const img = getUi(assets, strip.file).img;
  let x = Math.round(cx - (w * k) / 2);
  const y = Math.round(cy - (strip.cellH * k) / 2);
  let div = 1;
  while (div * 10 <= n) div *= 10;
  for (; div >= 1; div /= 10) {
    const d = Math.floor(n / div) % 10;
    const gw = strip.widths[d];
    drawImageSnapped(ctx, img, d * strip.cellW, 0, gw, strip.cellH, x, y, gw * k, strip.cellH * k);
    x += (gw + font.gap) * k;
  }
  x += (font.wordGap[lang] ?? font.wordGap.en) * k - font.gap * k;
  drawImageSnapped(ctx, getUi(assets, word.file).img, x, Math.round(cy - (word.h * k) / 2), word.w * k, word.h * k);
  return true;
}

// Google 브랜드 버튼(라이트 테마): 흰 바탕·#747775 테두리·G 로고(공식 PNG, assets/ui/auth/CREDITS.md)·#1F1F1F 글자, 시스템 글꼴(Roboto 계열).
// r = 화면 좌표 {x,y,width,height}, k = basis -> 화면 배율. 계정 팝업과 타이틀이 같이 쓴다.
export function drawGoogleButton(ctx, r, k, { g = null, label, down = false, fontPx = 14 }) {
  ctx.save();
  ctx.fillStyle = down ? '#F2F2F2' : '#FFFFFF';
  ctx.strokeStyle = '#747775';
  ctx.lineWidth = Math.max(1, k);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(r.x, r.y, r.width, r.height, 4 * k);
  else ctx.rect(r.x, r.y, r.width, r.height);
  ctx.fill();
  ctx.stroke();
  if (uiReady(g)) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g.img, r.x, r.y, r.height, r.height); // 정사각 G 타일(자체 흰 바탕·테두리)
  }
  // 브랜드 가이드: Roboto Medium, 없으면 시스템 sans(Android = Roboto·Noto CJK). 번들 'Noto Sans'는 라틴 Regular뿐이라 한글은 시스템 글꼴로.
  ctx.font = `500 ${fontPx * k}px Roboto, 'Noto Sans', system-ui, sans-serif`;
  ctx.fillStyle = '#1F1F1F';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawChars(ctx, label, r.x + (r.width + r.height) / 2, r.y + r.height / 2, false);
  ctx.restore();
}

// assets/gems/palette.hex의 색 단계 - "한 단계 밝은 색"(분노의 북 투사체, 정령 발동 번쩍)으로 그릴 때 각 픽셀을 다음 단계로 바꾼다
// (마지막 단계·팔레트 밖 색은 그대로). 회색 5단계 + 파랑/보라/빨강/금/초록 4단계씩.
const PALETTE_RAMPS = [
  ['0d0a10', '221c2b', '3b3347', '655a74', 'e8dcc0'],
  ['0c1838', '1c3a76', '386cbc', '8cc4ee'],
  ['220e38', '48206e', '7a3cae', 'c48ce6'],
  ['3a0814', '741426', 'b82a3c', 'ec6a6a'],
  ['3a2808', '7a5212', 'c28a20', 'f2d264'],
  ['0c2814', '1c5228', '3a8a3c', '9cd872'],
];
const PALETTE_LIGHTER = new Map();
for (const ramp of PALETTE_RAMPS) ramp.forEach((hex, i) => PALETTE_LIGHTER.set(parseInt(hex, 16), parseInt(ramp[Math.min(i + 1, ramp.length - 1)], 16)));

// img(이미지·캔버스)를 한 단계 밝은 색으로 바꾼 새 캔버스. 호출부가 캐시한다.
export function brightCopy(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const cctx = c.getContext('2d');
  cctx.drawImage(img, 0, 0);
  const data = cctx.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const to = PALETTE_LIGHTER.get((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    if (to == null) continue;
    px[i] = to >> 16;
    px[i + 1] = (to >> 8) & 255;
    px[i + 2] = to & 255;
  }
  cctx.putImageData(data, 0, 0);
  return c;
}
