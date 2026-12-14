// 가이드 화면(docs/guide.md 1-1) - src/tutorial/guide.js 상태만 읽어 딤+구멍, 말풍선(봉인의 정령), 화살표, 손가락, 건너뛰기,
// choice 버튼을 그린다. 그림·그리기 함수는 튜토리얼 것(TutorialRenderer: drawDim·drawBubble·drawArrow·drawSkipButton, tweenHoles)을 같이 쓴다.
import { tweenHoles, padHole } from './tutorialRenderer.js';
import { drawNine, drawText, getUi, getUiMeta, uiReady, snap } from './uiKit.js';
import { getFontString } from '../config/fonts.js';
import { HUD_CONFIG } from '../config/hud.js';
import { t } from '../config/i18n.js';

const K = 2;
const BTN_H = 40;
const TAP_CYCLE_MS = 1000; // 누름(tap_ring 3f x 80ms) + 뗌·쉼
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export class GuideRenderer {
  constructor(art) {
    this.art = art; // TutorialRenderer(그림·공용 그리기)
    this.layout = { skip: null, choices: null }; // main.js 입력 판정용
    this._holes = [];
    this._from = null;
    this._holeKey = null;
    this._holeAtMs = 0;
    this._pulseAtMs = -1e9;
    this._blocked = 0;
  }

  // rectOf(name) = 대상 이름 -> 화면 rect | null. skipAnchor = 건너뛰기 버튼을 오른쪽 끝에 맞출 rect(튜토리얼의 일시정지 버튼 자리).
  draw(ctx, W, H, guide, rectOf, skipAnchor, assets, now) {
    const s = guide.step;
    this.layout.skip = this.layout.choices = null;
    if (!s || s.type === 'wait' || W === 0) return;
    if (guide.blocked !== this._blocked) {
      this._blocked = guide.blocked;
      this._pulseAtMs = now;
    }
    const art = this.art;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    const out = [];
    for (const name of [].concat(s.target ?? [])) {
      const r = rectOf(name);
      if (r) out.push(padHole(r, W, H));
    }
    const holes = tweenHoles(this, out, `${guide.id}:${guide.index}`, now, W, H);
    art.drawDim(ctx, holes, now);
    if (s.arrow) art.drawArrow(ctx, holes[0], H, now);
    const choice = s.type === 'choice';
    const above = s.above ? rectOf(s.above) : null;
    const bubble = art.drawBubble(ctx, W, H, {
      titleKey: `guide.${s.textKey}.title`,
      textKey: `guide.${s.textKey}.body`,
      vars: guide.vars,
      shown: guide.revealed ? Infinity : Math.floor(guide.textMs / (guide.cfg.typeMsPerChar ?? 30)),
      next: s.type === 'info',
      arrow: !!s.arrow,
      top: null,
      bottom: above ? above.y - 8 : null, // 스텝 above = 이 대상 위에 말풍선(예: 모드 팝업 카드 위)
      extraH: choice ? BTN_H + 8 : 0,
    }, holes, now);
    if (choice) this.layout.choices = this._drawChoices(ctx, assets, s.choices, bubble);
    if (s.hand && holes[0]) this._drawHand(ctx, holes[0], now);
    // 건너뛰기가 지금 구멍(대상)을 가리면 그 스텝에선 숨긴다(뒤로가기로는 언제든).
    const skip = art.layoutSkip(ctx, skipAnchor);
    this.layout.skip = skip && !holes.some((h) => overlap(h, skip)) ? skip : null;
    if (this.layout.skip) art.drawSkipButton(ctx, this.layout.skip);
    ctx.restore();
  }

  // 구멍 가운데를 누르는 손가락. 구멍 밖을 누르면(guide.blocked) 200ms 동안 크게.
  _drawHand(ctx, hole, now) {
    const x = hole.x + hole.width / 2;
    const y = hole.y + hole.height / 2;
    const tm = (now - this._holeAtMs) % TAP_CYCLE_MS;
    const press = tm < 240;
    if (press) this.art._draw(ctx, 'tap_ring.png', Math.floor(tm / 80), x - 7.5 * K, y - 7.5 * K);
    const since = now - this._pulseAtMs;
    const sc = since < 200 ? 1.3 - 0.3 * (since / 200) : 1;
    this.art._draw(ctx, 'hand.png', press ? 1 : 0, x - 5 * K * sc, y - 1 * K * sc, K * sc);
  }

  // 말풍선 아래 [주 btn_gold] [보조 btn_secondary]. 반환 = 버튼 rect 배열(choose(i)의 i).
  _drawChoices(ctx, assets, keys, b) {
    const gap = 8;
    const bw = (b.width - 24 - gap) / 2;
    const y = b.y + b.height + 8;
    return keys.map((key, i) => {
      const x = b.x + 12 + i * (bw + gap);
      const path = i === 0 ? 'buttons/btn_gold.png' : 'buttons/btn_secondary.png';
      const st = getUi(assets, path);
      const meta = getUiMeta(assets, path);
      if (uiReady(st) && meta?.slice) drawNine(ctx, st.img, meta.slice, x, y, snap(bw), snap(BTN_H));
      else {
        ctx.fillStyle = i === 0 ? HUD_CONFIG.popup.primary : HUD_CONFIG.popup.ghost;
        ctx.fillRect(x, y, bw, BTN_H);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = i === 0 ? '#ffffff' : meta?.textColor ?? HUD_CONFIG.text.primary; // 금 버튼은 흰 글자(튜토리얼 완료 버튼과 같음)
      ctx.font = getFontString(14, true);
      drawText(ctx, t(`guide.${key}`), x + bw / 2, y + BTN_H / 2);
      return { x, y, width: bw, height: BTN_H };
    });
  }
}
