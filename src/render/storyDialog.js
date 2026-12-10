// 스토리 대화 화면(docs/story.md) - 오프닝 컷·보스 대사·지역 클리어 카드·엔딩 공용. 장면 목록은 src/core/story.js storyPages.
// 튜토리얼 글 상자·초상 틀·정령 초상·건너뛰기 버튼(TutorialRenderer의 그림)을 그대로 쓴다. 화자가 석상 색이면 그 석상 idle 0번 프레임.
// 탭 = 다음(타자 중이면 문장 완성), 오른쪽 위 [건너뛰기]. 움직임 줄이기면 타자 효과 없음. 그림(image)은 못 읽으면 글만.
import { loadImage } from './assetLoader.js';
import { drawText, uiReady, textWidth } from './uiKit.js';
import { getFontString } from '../config/fonts.js';
import { t } from '../config/i18n.js';
import { wrapText } from './wrapText.js';
import { drawImageSnapped, screen } from './screenFit.js';

const K = 2;
const TYPE_MS_PER_CHAR = 30; // 튜토리얼 config typeMsPerChar와 같은 값
const PIC_W = 180; // 오프닝 컷 원본 180x112 - frame 폭(네이티브 180) 그대로 = 원본 1px이 frame 1px
const PIC_H = 112;
const BODY = 12;
const LINE_H = 16;

const linesOf = (key) => [].concat(t(key));

export class StoryDialog {
  constructor() {
    this.pages = null;
    this.images = new Map();
    this.skipRect = null;
    this.nameOf = (color) => color; // main.js가 석상 이름(사전 -> 데이터 이름)으로 바꿔 끼운다
  }

  get active() {
    return this.pages != null;
  }

  preload(paths) {
    for (const p of paths) if (p && !this.images.has(p)) loadImage(p).then((s) => this.images.set(p, s));
  }

  open(pages, onDone) {
    if (!pages.length) return onDone?.();
    this.preload(pages.map((p) => p.image));
    this.pages = pages;
    this.index = 0;
    this.ms = 0;
    this.revealed = false;
    this.onDone = onDone;
  }

  update(dtMs) {
    if (this.pages) this.ms += dtMs;
  }

  _chars() {
    return linesOf(this.pages[this.index].text).join('').length;
  }

  // 탭. calm = 움직임 줄이기(타자 효과 없음).
  pointerDown(x, y, calm) {
    if (!this.pages) return;
    const r = this.skipRect;
    if (r && x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) return this.close();
    if (!calm && !this.revealed && this.ms < this._chars() * TYPE_MS_PER_CHAR) {
      this.revealed = true;
      return;
    }
    if (++this.index >= this.pages.length) return this.close();
    this.ms = 0;
    this.revealed = false;
  }

  close() {
    const done = this.onDone;
    this.pages = this.onDone = this.skipRect = null;
    done?.();
  }

  // ui = TutorialRenderer(그림), drawStatue(ctx, color, cx, cy, size), pause = 일시정지 버튼 rect(건너뛰기 자리) | null.
  draw(ctx, W, H, ui, drawStatue, pause, now, calm) {
    if (!this.pages) return;
    const page = this.pages[this.index];
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const dim = ui.manifest?.dim ?? { color: '#0d0a10', alpha: 0.72 };
    ctx.globalAlpha = page.cover ? 1 : dim.alpha; // 오프닝·엔딩 = 불투명 바탕 + 글 상자만, 보스 대사·카드 = 전투 화면 위
    ctx.fillStyle = dim.color;
    ctx.fillRect(screen.full.x, screen.full.y, screen.full.width, screen.full.height);
    ctx.globalAlpha = 1;

    const skipAt = pause ?? { x: W - 44, y: 8, width: 36, height: 36 };
    this.skipRect = ui.layoutSkip(ctx, skipAt);
    ui._drawSkipButton(ctx, this.skipRect);

    const bx = 16;
    const bw = W - 32;
    const textX = bx - 4 * K + 28 * K + 6;
    const textW = bx + bw - 8 * K - textX;
    ctx.font = getFontString(BODY);
    const lines = [];
    for (const l of linesOf(page.text)) lines.push(...wrapText(l, textW, (s) => textWidth(ctx, s)));
    const bh = Math.max(18 * K + 8, 12 + LINE_H + 4 + lines.length * LINE_H + 12);

    let by;
    const pic = page.image ? this.images.get(page.image) : null;
    const picY = this.skipRect.y + this.skipRect.height + 8;
    const picH = Math.round((W * PIC_H) / PIC_W);
    if (uiReady(pic)) {
      drawImageSnapped(ctx, pic.img, 0, 0, PIC_W, PIC_H, 0, picY, W, picH);
      by = picY + picH + 10 * K + 8;
    } else if (page.image) by = picY + picH / 2; // 그림 없음 - 같은 자리 근처에 글만
    else by = Math.round(H / 3) + 10 * K + 8; // 위 1/3 전투 영역은 보이게
    by = Math.round(Math.min(H - bh - 8, by));

    if (!ui._nine(ctx, 'guide_box.png', bx, by, bw, bh)) {
      ctx.fillStyle = '#221c2b';
      ctx.fillRect(bx, by, bw, bh);
    }
    const px = bx - 4 * K;
    const py = by - 10 * K;
    ui._draw(ctx, 'portrait_frame.png', 0, px, py);
    if (page.speaker === 'spirit') ui._draw(ctx, 'guide_spirit.png', Math.floor(now / (ui._meta('guide_spirit.png').frameMs ?? 180)) % 4, px + 2 * K, py + 2 * K);
    else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(px + 2 * K, py + 2 * K, 24 * K, 24 * K);
      ctx.clip();
      drawStatue(ctx, page.speaker, px + 14 * K, py + 14 * K, 24 * K);
      ctx.restore();
    }

    const meta = ui._meta('guide_box.png');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let y = by + 12 + LINE_H / 2;
    ctx.font = getFontString(13, true);
    ctx.fillStyle = meta.speakerColor ?? '#f2d264';
    drawText(ctx, page.title ? t(page.title) : page.speaker === 'spirit' ? t('tutorial.speaker') : this.nameOf(page.speaker), textX, y);
    y += LINE_H + 4;

    let left = calm || this.revealed ? Infinity : Math.floor(this.ms / TYPE_MS_PER_CHAR);
    ctx.font = getFontString(BODY);
    ctx.fillStyle = meta.textColor ?? '#e8dcc0';
    for (const line of lines) {
      if (left <= 0) break;
      drawText(ctx, line.slice(0, left), textX, y);
      left -= line.length;
      y += LINE_H;
    }
    if (left >= 0 && Math.floor(now / 500) % 2 === 0) ui._draw(ctx, 'next_tri.png', 0, bx + bw - 8 * K - 7 * K, by + bh - 6 * K - 5 * K);
    ctx.restore();
  }
}
