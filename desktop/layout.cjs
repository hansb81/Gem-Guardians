// 데스크탑 창 배치 계산(docs/desktop.md 4장, D1) - Electron 없이 도는 순수 함수(tests/desktopLayout.test.js).
// 단위는 전부 DIP(= 렌더러 CSS px). display = Electron screen의 Display 모양 { id, bounds, workArea, scaleFactor }.

const STRIP_W = 740;
const STRIP_MIN_W = 480;
const STRIP_H = 56;
// 퍼즐 패널 = 모바일 frame(논리 360x640, 1 = CSS 1px)의 아래쪽 조각(src/render/layout.js computeLayout 7x7 기준):
// 보드 위끝 278.67 - 제목줄 24 = 254 부터 핫바(32) 아래 614 까지. 팝업이 뜨면 frame 0~614로 펼친다(D2).
// 이 수치는 tests/desktopLayout.test.js가 computeLayout과 맞는지 본다.
const PANEL_W = 360;
const PANEL_FRAME_TOP = 254;
const PANEL_FRAME_BOTTOM = 614;
const PANEL_H = PANEL_FRAME_BOTTOM - PANEL_FRAME_TOP;
const PANEL_EXPANDED_H = PANEL_FRAME_BOTTOM;
const GAP = 8; // 스트립-패널 사이
const HEADROOM = 24; // 스트립 위 투명 여유(큰 보스·이펙트)
const TAB = 56; // 접힌 패널 = 젬 탭
const SIDE = 16; // 왼쪽·오른쪽 배치 때 화면 가장자리에서
const AUTOHIDE_GAP = 4; // 작업표시줄이 아래가 아닐 때 화면 바닥에서
const TITLE_H = 28; // 세로 모드 제목줄
const winH = (expanded) => Math.max(expanded ? PANEL_EXPANDED_H : PANEL_H, STRIP_H + HEADROOM);

// bounds와 workArea 차이로 작업표시줄 방향·두께. 차이가 없으면 자동 숨김(또는 작업표시줄 없음).
function taskbarOf({ bounds: b, workArea: w }) {
  const bottom = b.y + b.height - (w.y + w.height);
  const top = w.y - b.y;
  const left = w.x - b.x;
  const right = b.x + b.width - (w.x + w.width);
  const max = Math.max(bottom, top, left, right);
  if (max <= 0) return { edge: 'bottom', size: 0, autoHide: true };
  const edge = max === bottom ? 'bottom' : max === top ? 'top' : max === left ? 'left' : 'right';
  return { edge, size: max, autoHide: false };
}

// 고른 모니터(id), 없거나 떼어 냈으면 주 모니터.
function pickDisplay(displays, primary, id) {
  return displays.find((d) => d.id === id) ?? primary;
}

const rect = (x, y, width, height) => ({ x, y, width, height });

// 스트립 모드 창 사각형(화면 DIP) + 렌더러에 줄 레이아웃(창 기준 CSS px). s = 설정(desktop-settings.json),
// expanded = 팝업 때문에 패널을 위로 펼친 상태(창 아래는 그대로).
function stripLayout(display, s, expanded = false) {
  const WIN_H = winH(expanded);
  const panelH = expanded ? PANEL_EXPANDED_H : PANEL_H;
  const tb = taskbarOf(display);
  const w = display.workArea;
  const b = display.bounds;
  const stripW = Math.max(STRIP_MIN_W, Math.min(STRIP_W, w.width - 2 * SIDE - GAP - PANEL_W)); // 좁은 화면은 스트립만 줄인다
  const winW = stripW + GAP + PANEL_W;
  const bottom = tb.edge === 'bottom' && !tb.autoHide ? w.y + w.height : b.y + b.height - AUTOHIDE_GAP - s.raise;
  const x = s.position === 'left' ? w.x + SIDE : s.position === 'right' ? w.x + w.width - SIDE - winW : w.x + Math.round((w.width - winW) / 2);
  const panelLeft = s.panelSide === 'left';
  const stripX = panelLeft ? PANEL_W + GAP : 0;
  const panelX = panelLeft ? 0 : stripW + GAP;
  return {
    bounds: rect(x, bottom - WIN_H, winW, WIN_H),
    layout: {
      mode: 'strip',
      stripRect: rect(stripX, WIN_H - STRIP_H, stripW, STRIP_H),
      panelRect: rect(panelX, WIN_H - panelH, PANEL_W, panelH),
      frameBottom: PANEL_FRAME_BOTTOM, // 패널 아래끝 = frame y 614(렌더러가 frame 자리를 여기서 구한다)
      expanded,
      tabRect: rect(panelLeft ? PANEL_W - TAB : panelX, WIN_H - TAB, TAB, TAB), // 스트립 쪽에 붙는다
      collapsed: !!s.panelCollapsed,
      headroom: HEADROOM,
      taskbarEdge: tb.edge,
      autoHide: tb.autoHide,
      scaleFactor: display.scaleFactor,
    },
  };
}

// 세로 모드 창 크기(제목줄 포함). 게임 화면 = 작게 405x720 / 보통 540x960 / 크게 = 작업 영역 높이 90%의 9:16.
// 작업 영역보다 크면 크게(90%)로 줄인다.
function portraitSize(preset, workArea) {
  const fitH = Math.floor(workArea.height * 0.9) - TITLE_H;
  const large = { width: Math.round((fitH * 9) / 16), height: fitH + TITLE_H };
  const fixed = preset === 'small' ? { width: 405, height: 720 + TITLE_H } : preset === 'medium' ? { width: 540, height: 960 + TITLE_H } : null;
  return fixed && fixed.height <= workArea.height ? fixed : large;
}

// 저장된 세로 창 위치가 어느 화면에도 안 보이면(가운데 점 기준) null.
function onScreen(displays, b) {
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return displays.some(({ workArea: a }) => cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
}

// 창이 작업 영역 밖으로 나가지 않게 위치만 당긴다(크기를 키웠을 때).
function clampInto(b, wa) {
  const x = Math.min(Math.max(b.x, wa.x), wa.x + wa.width - b.width);
  const y = Math.min(Math.max(b.y, wa.y), wa.y + wa.height - b.height);
  return { ...b, x: Math.max(x, wa.x), y: Math.max(y, wa.y) };
}

module.exports = { taskbarOf, pickDisplay, stripLayout, portraitSize, onScreen, clampInto, TITLE_H, STRIP_H, PANEL_W, PANEL_H, PANEL_FRAME_TOP, PANEL_FRAME_BOTTOM, WIN_H: winH(false) };
