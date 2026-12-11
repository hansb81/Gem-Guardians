// 데스크탑 스트립 모드 자리 확인용 그림(D1, docs/desktop.md 9장). 실제 전투 스트립·퍼즐 패널은 D2에서 이 자리에 그린다.
// layout = main이 보낸 창 기준 CSS px 사각형. ctx는 dpr 배율이 걸려 있어 CSS px로 그린다. 나머지는 투명.
import { drawText } from './uiKit.js';

const STRIP_FILL = '#221c2b';
const STRIP_BAND = '#3b3347'; // A2 바닥 띠
const BAND_H = 6;
const LINE = '#8a7aa8';

// 패널 안 "마을로" 버튼(세로 모드 복귀) - 입력 판정도 이 사각형.
export function villageButtonRect(p) {
  return { x: p.x + p.width / 2 - 60, y: p.y + p.height / 2 - 18, width: 120, height: 36 };
}

const stroke = (ctx, r) => ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.width - 1, r.height - 1);

export function drawStripDebug(ctx, layout, cssW, cssH) {
  ctx.clearRect(0, 0, cssW, cssH);
  const s = layout.stripRect;
  ctx.fillStyle = STRIP_FILL;
  ctx.fillRect(s.x, s.y, s.width, s.height);
  ctx.fillStyle = STRIP_BAND;
  ctx.fillRect(s.x, s.y + s.height - BAND_H, s.width, BAND_H);
  // 위 투명 여유(headroom) 경계 - 점선
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(s.x + 0.5, s.y - layout.headroom + 0.5, s.width - 1, layout.headroom - 1);
  ctx.setLineDash([]);

  const u = Math.max(1, Math.floor((56 * layout.scaleFactor) / 40));
  ctx.font = '12px Galmuri11, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8dcc0';
  drawText(ctx, `taskbar ${layout.taskbarEdge} · autoHide ${layout.autoHide} · scale ${layout.scaleFactor} · u ${u} · strip ${s.width}`, s.x + 10, s.y + (s.height - BAND_H) / 2);

  ctx.strokeStyle = LINE;
  if (layout.collapsed) {
    const t = layout.tabRect;
    ctx.fillStyle = STRIP_FILL;
    ctx.fillRect(t.x, t.y, t.width, t.height);
    stroke(ctx, t);
    ctx.fillStyle = '#b48cff';
    ctx.fillRect(t.x + t.width / 2 - 8, t.y + t.height / 2 - 8, 16, 16); // 젬 자리
    return;
  }
  const p = layout.panelRect;
  ctx.fillStyle = 'rgba(34, 28, 43, 0.85)';
  ctx.fillRect(p.x, p.y, p.width, p.height);
  stroke(ctx, p);
  const b = villageButtonRect(p);
  ctx.fillStyle = '#5b3f8c';
  ctx.fillRect(b.x, b.y, b.width, b.height);
  stroke(ctx, b);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  drawText(ctx, '마을로', b.x + b.width / 2, b.y + b.height / 2); // 임시 디버그 화면 - D2에서 실제 UI(로케일)로
  ctx.textAlign = 'left';
}
