// 데스크탑 창 껍데기(D1, docs/desktop.md 4장·9장): 세로 모드 제목줄(DOM), 스트립 모드 자리 그림 + 클릭 통과.
// main(desktop/main.cjs)이 창 크기·속성을 바꾼 뒤 onLayout을 보내면 여기서 화면을 갈아 끼우고 resize 이벤트로
// 게임의 기존 resize 흐름(main.js resize)을 다시 돌린다. ggDesktop이 없으면(브라우저) 아무것도 안 만든다.
import { drawStripDebug, villageButtonRect } from '../../render/stripDebug.js';

const gg = globalThis.ggDesktop ?? null;
const STRIP_FRAME_MS = 1000 / 30; // 스트립 렌더 30fps 이하
const SIZES = ['small', 'medium', 'large'];
const SIZE_LABEL = { small: 'S', medium: 'M', large: 'L' };

let layout = { mode: 'portrait', size: 'small', titleH: 28 };
// 스트립 모드에서 클릭을 받을 추가 영역(창 기준 CSS px) - D2에서 큰 보스·팝업 사각형을 넣는다.
export const extraHitRects = [];

export const isStrip = () => layout.mode === 'strip';
export const titleInset = () => (gg && !isStrip() ? layout.titleH : 0);

const inRect = (r, x, y) => r && x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

let titleBar = null;
let sizeBtn = null;
let stripCanvas = null;
let stripCtx = null;

function makeTitleBar() {
  const st = document.createElement('style');
  st.textContent = '.gg-tb{position:fixed;left:0;top:0;right:0;z-index:1000;display:flex;align-items:center;background:#16111c;color:#e8dcc0;'
    + "font:12px 'Galmuri11',monospace;-webkit-app-region:drag;user-select:none}"
    + '.gg-tb span{flex:1;padding-left:10px}'
    + '.gg-tb button{-webkit-app-region:no-drag;width:34px;height:100%;border:0;background:transparent;color:inherit;font:inherit;cursor:default}'
    + '.gg-tb button:hover{background:#2d2438}.gg-tb button.x:hover{background:#c0392b}';
  document.head.appendChild(st);
  titleBar = document.createElement('div');
  titleBar.className = 'gg-tb';
  titleBar.style.height = `${layout.titleH}px`;
  const title = document.createElement('span');
  title.textContent = 'Gem Guardians';
  const btn = (label, tip, fn, cls) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = tip;
    if (cls) b.className = cls;
    b.addEventListener('click', fn);
    return b;
  };
  sizeBtn = btn(SIZE_LABEL.small, 'size', () => {
    const next = SIZES[(SIZES.indexOf(layout.size) + 1) % SIZES.length];
    gg.setSetting('portraitSize', next);
  });
  titleBar.append(
    title,
    btn('▼', 'strip (test)', () => gg.setMode('strip')), // 임시 진입(D2에서 "출격"으로)
    sizeBtn,
    btn('–', 'minimize', () => gg.minimize()),
    btn('✕', 'close', () => gg.quit(), 'x'),
  );
  document.body.appendChild(titleBar);
}

function makeStripCanvas() {
  stripCanvas = document.createElement('canvas');
  stripCanvas.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;display:none;z-index:900';
  stripCtx = stripCanvas.getContext('2d');
  document.body.appendChild(stripCanvas);
  stripCanvas.addEventListener('pointerdown', onStripDown);
  const release = () => {
    pressed = false;
    checkHit(); // 드래그가 그림 밖에서 끝났으면 이제 통과로
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
}

// ---- 클릭 통과: 기본 통과, 커서가 받을 영역 안일 때만 받기. 바뀔 때만 main에 알린다 ----
let through = true;
let pressed = false; // 퍼즐 드래그 중엔 통과로 바꾸지 않는다
let mouseX = -1;
let mouseY = -1;
let hitQueued = false;
function hitRects() {
  return [layout.stripRect, layout.collapsed ? layout.tabRect : layout.panelRect, ...extraHitRects];
}
function setThrough(t) {
  if (t === through || (t && pressed)) return;
  through = t;
  gg.setClickThrough(t);
}
function checkHit() {
  hitQueued = false;
  if (isStrip()) setThrough(!hitRects().some((r) => inRect(r, mouseX, mouseY)));
}
function onMouseMove(e) {
  mouseX = e.clientX;
  mouseY = e.clientY;
  if (!hitQueued && isStrip()) {
    hitQueued = true;
    requestAnimationFrame(checkHit); // 프레임당 한 번
  }
}

function onStripDown(e) {
  pressed = true;
  const { clientX: x, clientY: y } = e;
  if (layout.collapsed) {
    if (inRect(layout.tabRect, x, y)) gg.setSetting('panelCollapsed', false);
  } else if (inRect(villageButtonRect(layout.panelRect), x, y)) {
    gg.setMode('portrait');
  }
}

// ---- 스트립 그림(30fps 이하, 스트립 모드에서만 돈다) ----
let lastDraw = 0;
let looping = false;
function stripLoop(now) {
  if (!isStrip()) {
    looping = false;
    return;
  }
  if (now - lastDraw >= STRIP_FRAME_MS - 1) {
    lastDraw = now;
    const dpr = devicePixelRatio || 1;
    const w = innerWidth;
    const h = innerHeight;
    if (stripCanvas.width !== Math.round(w * dpr) || stripCanvas.height !== Math.round(h * dpr)) {
      stripCanvas.width = Math.round(w * dpr);
      stripCanvas.height = Math.round(h * dpr);
    }
    stripCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStripDebug(stripCtx, layout, w, h);
  }
  requestAnimationFrame(stripLoop);
}

function onLayout(next) {
  const was = layout.mode;
  layout = next;
  const strip = isStrip();
  if (sizeBtn && next.size) sizeBtn.textContent = SIZE_LABEL[next.size] ?? 'S';
  const bg = strip ? 'transparent' : '';
  document.documentElement.style.background = bg;
  document.body.style.background = bg;
  titleBar.style.display = strip ? 'none' : '';
  stripCanvas.style.display = strip ? 'block' : 'none';
  const game = document.getElementById('game-canvas');
  if (game) game.style.visibility = strip ? 'hidden' : '';
  if (strip) {
    through = true; // main이 스트립으로 바꿀 때 통과로 시작한다
    pressed = false;
    lastDraw = 0;
    if (!looping) {
      looping = true;
      requestAnimationFrame(stripLoop);
    }
  }
  if (was !== next.mode) dispatchEvent(new Event('resize')); // 게임 캔버스 크기를 기존 resize 흐름으로 다시 맞춘다
}

if (gg && typeof document !== 'undefined') {
  makeTitleBar();
  makeStripCanvas();
  addEventListener('mousemove', onMouseMove);
  // 커서가 창 밖으로 나가면 통과로(드래그 중 제외)
  document.documentElement.addEventListener('mouseleave', () => isStrip() && setThrough(true));
  gg.onLayout(onLayout);
}
