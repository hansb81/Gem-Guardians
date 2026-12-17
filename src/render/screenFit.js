// 안전 프레임(네이티브 180x320) + 블리드. 캔버스는 화면 전체, 게임 UI는 frame 안에만 그리고
// frame 밖(블리드)은 배경만 깔린다. computeScreenFit은 순수 함수 - main.js resize()와 tests/screenFit.test.js가 쓴다.
//
// 렌더러는 frame을 항상 논리 360x640(= 네이티브 x2)으로 그린다. 논리 1px = s/2 기기 px라, 예전에 CSS px로
// 정한 크기(UI 그림 k=2, 여백, 글자)가 모든 기기에서 frame에 대해 같은 비율이 되고 UI 그림 1px = s 기기 px가 된다.
export const FRAME_NATIVE_W = 180;
export const FRAME_NATIVE_H = 320;
const LOGICAL_PER_NATIVE = 2;
export const FRAME_LOGICAL_W = FRAME_NATIVE_W * LOGICAL_PER_NATIVE;
export const FRAME_LOGICAL_H = FRAME_NATIVE_H * LOGICAL_PER_NATIVE;
// 정수 배율로 내렸을 때 이만큼 이상 남으면 정수(픽셀 굵기 균일), 아니면 분수로 꽉 채운다.
const INT_SCALE_MIN_FILL = 0.92;

// deviceW/H = 캔버스 기기 px, insets/bannerCss = CSS px(bannerCss = 배너 높이 + 간격, 없으면 0).
// frame.{x,y,w,h} = 기기 px(원점은 정수 스냅), frame.css = 같은 사각형의 CSS px, frame.scale = 네이티브 1px당 기기 px,
// frame.unit = 논리 1px당 기기 px.
export function computeScreenFit(deviceW, deviceH, dpr, insets, bannerCss = 0) {
  const left = insets.left * dpr;
  const top = insets.top * dpr;
  const availW = Math.max(1, deviceW - (insets.left + insets.right) * dpr);
  const availH = Math.max(1, deviceH - (insets.top + insets.bottom + bannerCss) * dpr);
  const r = Math.min(availW / FRAME_NATIVE_W, availH / FRAME_NATIVE_H);
  const fl = Math.floor(r);
  const scale = r >= 2 && fl / r >= INT_SCALE_MIN_FILL ? fl : r;
  const w = FRAME_NATIVE_W * scale;
  const h = FRAME_NATIVE_H * scale;
  const x = Math.round(left + (availW - w) / 2);
  const y = Math.round(top + (availH - h) / 2);
  return {
    dpr,
    frame: { x, y, w, h, scale, unit: scale / LOGICAL_PER_NATIVE, css: { x: x / dpr, y: y / dpr, w: w / dpr, h: h / dpr } },
    full: { w: deviceW, h: deviceH, css: { w: deviceW / dpr, h: deviceH / dpr } },
  };
}

// 지금 화면 - CanvasRenderer.resize()가 채운다. unit = 논리 1px당 기기 px, full = 블리드 포함 캔버스 전체(frame 원점 기준 논리 좌표).
// 팝업 뒤 어둡게 깔기는 full에 칠한다(블리드까지).
export const screen = { unit: 1, full: { x: 0, y: 0, width: 0, height: 0 } };

// 논리 좌표를 기기 px 경계로 스냅(frame 원점이 정수 기기 px라 frame 좌표 기준으로 맞추면 된다).
// shortcut: 현재 ctx 배율이 unit이라고 가정 - prep/랭킹 팝업처럼 ctx.scale을 더 건 곳에선 근사.
export function snapPx(v, d = screen.unit) {
  return Math.round(v * d) / d;
}

// 화면 ctx용 drawImage - 목적지 사각형의 네 변을 기기 px로 스냅한다(5인자 / 9인자 형식).
export function drawImageSnapped(ctx, img, a, b, c, d, e, f, g, h) {
  if (e === undefined) {
    const x = snapPx(a);
    const y = snapPx(b);
    ctx.drawImage(img, x, y, snapPx(a + c) - x, snapPx(b + d) - y);
    return;
  }
  const x = snapPx(e);
  const y = snapPx(f);
  ctx.drawImage(img, a, b, c, d, x, y, snapPx(e + g) - x, snapPx(f + h) - y);
}

// 정적인 그림(9-slice 패널, 보드 바닥)을 기기 px 캔버스에 한 번 그려 두고 drawImage 1번으로 붙인다.
// paint(g, x, y, w, h, key, p1, p2)는 원래 그리던 코드를 같은 논리 좌표로 g에 그대로 그린다 - 오프스크린도 원점이 정수 기기 px라
// 스냅 결과가 같다. 같은 그림 = key(문자열이든 이미지 객체든 ===) + p1(=== 또는 길이 4 배열이면 값) + p2(===) + 자리·배율.
// 매 프레임 키 문자열·클로저를 만들지 않게 이렇게 나눴다(GC 줄이기, 12-13 측정: 키 문자열만 1분에 30MB).
// 같은 요청이 두 번째 올 때부터 만든다(크기가 매 프레임 바뀌는 등장 애니메이션이 캔버스를 쏟아내지 않게).
// 화면 ctx가 unit 배율이 아니면(팝업 ctx.scale 등) 캐시 없이 그냥 그린다.
const LAYER_MAX = 64; // 만들어 둔 캔버스 수 - 넘으면 가장 오래 안 쓴 것부터 버린다
const PER_KEY_MAX = 24; // 키 하나에 기억하는 자리(본 것 + 만든 것) - 움직이는 패널이 자리를 쏟아내도 여기서 멈춘다
const layers = new Map(); // key -> [{ u, x, y, w, h, sm, p1, p2, c, used }]
let made = 0;
let tick = 0;
// iOS가 그래픽을 재시작하면 큰 오프스크린 캔버스 내용이 깨진다(보드 바닥) - main.js refreshCanvas가 비운다.
export function clearLayerCache() {
  layers.clear();
  made = 0;
}
const sameP1 = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === 4 && b.length === 4 && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]);
// 만든 캔버스 중 가장 오래 안 쓴 것 하나를 버린다(자리 기록은 '본 것'으로 남김).
function evictOldest() {
  let old = null;
  for (const list of layers.values()) for (const e of list) if (e.c && (!old || e.used < old.used)) old = e;
  if (old) {
    old.c = null;
    made--;
  }
}
export function drawCached(ctx, key, x, y, w, h, paint, p1, p2) {
  const u = screen.unit;
  // 화면 ctx는 ctxState가 따라가는 변환(ctx._tf), 아니면 getTransform(DOMMatrix 하나).
  const t = ctx._tf;
  const m = t ? null : typeof document !== 'undefined' && ctx.getTransform ? ctx.getTransform() : null;
  if (!t && !m) return paint(ctx, x, y, w, h, key, p1, p2);
  const a = t ? t[0] : m.a, b = t ? t[1] : m.b, c0 = t ? t[2] : m.c, d = t ? t[3] : m.d, e = t ? t[4] : m.e, f = t ? t[5] : m.f;
  if (a !== u || d !== u || b !== 0 || c0 !== 0 || e % 1 !== 0 || f % 1 !== 0) return paint(ctx, x, y, w, h, key, p1, p2);
  const sm = ctx.imageSmoothingEnabled;
  let list = layers.get(key);
  if (!list) layers.set(key, (list = []));
  let hit = null;
  for (const it of list) {
    if (it.u === u && it.x === x && it.y === y && it.w === w && it.h === h && it.sm === sm && it.p2 === p2 && sameP1(it.p1, p1)) {
      hit = it;
      break;
    }
  }
  tick++;
  if (!hit) {
    // 처음 보는 자리 - 기록만 하고 그냥 그린다. 키당 자리가 넘치면 가장 오래 안 쓴 자리를 지운다.
    if (list.length >= PER_KEY_MAX) {
      let k = 0;
      for (let i = 1; i < list.length; i++) if (list[i].used < list[k].used) k = i;
      if (list[k].c) made--;
      list.splice(k, 1);
    }
    list.push({ u, x, y, w, h, sm, p1: Array.isArray(p1) ? p1.slice() : p1, p2, c: null, used: tick });
    return paint(ctx, x, y, w, h, key, p1, p2);
  }
  hit.used = tick;
  let c = hit.c;
  if (!c) {
    if (made >= LAYER_MAX) evictOldest();
    const X0 = Math.floor(x * u);
    const Y0 = Math.floor(y * u);
    c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil((x + w) * u) - X0 + 1);
    c.height = Math.max(1, Math.ceil((y + h) * u) - Y0 + 1);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = sm;
    g.setTransform(u, 0, 0, u, -X0, -Y0);
    paint(g, x, y, w, h, key, p1, p2);
    c.ox = X0 / u;
    c.oy = Y0 / u;
    hit.c = c;
    made++;
  }
  ctx.imageSmoothingEnabled = false; // 1:1 기기 px 복사
  ctx.drawImage(c, c.ox, c.oy, c.width / u, c.height / u);
  ctx.imageSmoothingEnabled = sm;
}

// 잼 그림 배율: 몸통(bodyPx) 1px = m 기기 px, m = round(칸 기기 px / bodyPx), 최소 1.
// 프레임이 분수 배율(데스크톱·폴드)이면 이미 정수 픽셀을 포기한 기기라 잼도 칸에 딱 맞게 분수로 그린다.
export function gemPixelScale(cellDevicePx, bodyPx = 32, intFrame = Number.isInteger(screen.unit * LOGICAL_PER_NATIVE)) {
  return intFrame ? Math.max(1, Math.round(cellDevicePx / bodyPx)) : cellDevicePx / bodyPx;
}
