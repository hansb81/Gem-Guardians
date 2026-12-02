// manifest.background 재생기 - "정지 베이스 한 장 + 움직이는 부분만 잘라낸 작은 시트 +
// 코드로 그리는 1px 입자"(assets/title/README.md v2 구조). 타이틀과 메인 메뉴가 같은
// manifest 구조를 쓰므로 디렉터리만 다르게 넘겨 그대로 재사용한다.
//
// 좌표는 전부 네이티브 px(180x320)이고, draw()에 받은 scale로 화면 px로 옮긴다.
// 입자 공식의 상수는 manifest의 rule 문자열을 코드로 옮긴 것이다(문자열을 평가하지 않는다).
import { loadImage } from './assetLoader.js';
import { FRAME_NATIVE_W, FRAME_NATIVE_H, snapPx } from './screenFit.js';
import { createRng } from '../core/rng.js';

const TAU = Math.PI * 2;

// manifest 공식의 %는 전부 양수 나머지.
function mod(a, b) {
  return ((a % b) + b) % b;
}

function ready(state) {
  return !!(state && state.loaded && !state.failed);
}

// 조각의 현재 프레임이 시트에서 차지하는 좌상단 위치. now는 ms.
export function pieceSrcPos(piece, now, frameMs, loopFrames) {
  const f = mod(Math.floor(now / frameMs), loopFrames);
  const k = piece.seq[mod(f, piece.periodFrames)];
  return { sx: (k % piece.cols) * piece.w, sy: Math.floor(k / piece.cols) * piece.h };
}

// 먼지 한 알(dust_motes rule): 문빛 안에서 올라가며 깜빡인다.
export function dustMote(item, t) {
  return {
    x: Math.round(90 + item.amp * Math.sin((TAU * mod(t, 6400)) / 6400 + item.phase)),
    y: Math.round(236 - mod((t * 96) / 6400 + item.offset, 96)),
    visible: mod(Math.floor(t / 160 + item.blinkIndex), 4) !== 0,
  };
}

// 물방울(water_drops rule) 머리 픽셀의 y - 바로 아래 1px이 꼬리다.
export function waterDropY(item, t) {
  return Math.floor(mod(t / 1600 + item.phase, 1) * 170) + 100;
}

// 봉인 원석의 둥실거림(네이티브 px) - 불씨와 메뉴 왕관(mainMenuScreen)이 같은 값을 쓴다.
export const bobAt = (t) => Math.round(2 * Math.sin((TAU * mod(t, 6400)) / 3200));

// 불씨 하나(sparks rule): 둥실거리는 봉인 원석의 균열에서 올라간다.
export function spark(item, t) {
  const cy = 134 + bobAt(t);
  return {
    x: Math.round(90 + item.amp * Math.sin((TAU * mod(t, 6400)) / 6400 + item.phase * 6.28)),
    y: Math.round(cy + 10 - mod((mod(t, 6400) * 60) / 6400 + item.phase * 60, 60)),
    visible: mod(Math.floor(t / 160 + item.blinkIndex), 4) !== 0,
  };
}

export class LayeredBg {
  constructor(dir) {
    this.dir = dir;
    this.background = null;
    this.images = new Map(); // 파일명 -> loadImage 상태 | null(로딩 중)
    this.winter = null; // setWinter: { snow, sheet, size, flakes } | null(겨울 아님)
  }

  // config/seasonal.json winterMenu(기간 판정은 호출부). 쌓인 눈·눈송이 시트를 로드하고 눈송이를 한 번만 만든다.
  setWinter(cfg) {
    const f = cfg.flakes;
    const rng = createRng(0x5e0f1a4e);
    const lerp = ([a, b], r) => a + (b - a) * r;
    const total = f.kindWeights.reduce((a, b) => a + b, 0);
    const flakes = [];
    for (let i = 0; i < f.count; i++) {
      let r = rng() * total;
      let kind = 0;
      while (kind < f.kindWeights.length - 1 && r >= f.kindWeights[kind]) r -= f.kindWeights[kind++];
      // 큰 눈송이(2)는 속도 상한 쪽 - 앞쪽 느낌.
      const speed = lerp(f.speed, kind === 2 ? 0.7 + 0.3 * rng() : rng());
      flakes.push({ kind, speed, x0: -60 + rng() * 300, y0: rng() * 448, drift: lerp(f.drift, rng()), period: lerp(f.driftPeriodMs, rng()), phase: rng() * TAU });
    }
    const w = { snow: null, sheet: null, size: f.size, flakes };
    loadImage(cfg.snowOverlay).then((s) => (w.snow = s));
    loadImage(f.sheet).then((s) => (w.sheet = s));
    this.winter = w;
  }

  // manifest.background를 받는 시점에 base/조각 시트를 로드한다(파일 목록이 여기 있다).
  setManifest(background) {
    if (!background || this.background) return;
    this.background = background;
    for (const file of [background.base, background.bleed?.file, ...(background.pieces ?? []).map((p) => p.file)]) {
      if (!file || this.images.has(file)) continue;
      this.images.set(file, null);
      loadImage(`${this.dir}/${file}`).then((s) => this.images.set(file, s));
    }
  }

  // frame 밖 단색(manifest.background.bleedFill) - 없으면 undefined(렌더러 기본색).
  get bleedFill() {
    return this.background?.bleedFill;
  }

  // (offsetX, offsetY)를 네이티브 (0,0)으로 두고 1 네이티브 px = scale 화면 px로 그린다.
  // manifest.background.bleed = { file, w, h }(예: 240x432, 가운데 180x320이 base 자리)가 있으면 base 밑에 깔아 frame 밖까지 채운다.
  // manifest나 이미지가 아직 없으면 그 부분만 조용히 건너뛴다(호출부는 멈추지 않는다).
  // mid(place) = 조각 다음·입자 전에 끼워 그릴 것(메뉴 왕관). place(x, y, w, h) = 네이티브 사각형 -> 화면 사각형.
  draw(ctx, offsetX, offsetY, scale, now, mid) {
    const bg = this.background;
    if (!bg) return;

    // 네이티브 사각형 -> 화면 사각형. 경계를 기기 px로 반올림해 조각/입자가 베이스와 어긋나지 않게 한다.
    const rd = snapPx;
    const place = (x, y, w, h) => {
      const dx = rd(offsetX + x * scale);
      const dy = rd(offsetY + y * scale);
      return [dx, dy, rd(offsetX + (x + w) * scale) - dx, rd(offsetY + (y + h) * scale) - dy];
    };
    const pixel = (x, y, color) => {
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(...place(x, y, 1, 1));
    };

    const bleed = bg.bleed && this.images.get(bg.bleed.file);
    if (ready(bleed)) {
      const { w, h } = bg.bleed;
      ctx.drawImage(bleed.img, ...place(-(w - FRAME_NATIVE_W) / 2, -(h - FRAME_NATIVE_H) / 2, w, h));
    }

    const base = this.images.get(bg.base);
    const baseDrawn = ready(base);
    if (baseDrawn) {
      ctx.drawImage(base.img, ...place(0, 0, base.img.naturalWidth, base.img.naturalHeight));
    }

    const frameMs = bg.frameMs ?? 200;
    for (const piece of bg.pieces ?? []) {
      const sheet = this.images.get(piece.file);
      if (!ready(sheet)) continue;
      const { sx, sy } = pieceSrcPos(piece, now, frameMs, bg.loopFrames ?? piece.frames);
      ctx.drawImage(sheet.img, sx, sy, piece.w, piece.h, ...place(piece.x, piece.y, piece.w, piece.h));
    }
    const winter = this.winter;
    // 쌓인 눈: bleed와 같은 크기·정렬(300x448, base 원점 = (60,64)).
    if (ready(winter?.snow)) ctx.drawImage(winter.snow.img, ...place(-60, -64, 300, 448));
    mid?.(place);

    for (const group of bg.particles ?? []) {
      const rule = group.rule ?? {};
      if (group.name === 'dust_motes') {
        for (const item of rule.items ?? []) {
          const m = dustMote(item, now);
          if (m.visible) pixel(m.x, m.y, item.color);
        }
      } else if (group.name === 'sparks') {
        for (const item of rule.items ?? []) {
          const sp = spark(item, now);
          if (sp.visible) pixel(sp.x, sp.y, item.color);
        }
      } else if (group.name === 'water_drops') {
        // shortcut: 밝은 돌(#655a74) 위 픽셀 건너뛰기(manifest "optional")는 안 한다 - 1px 차이.
        for (const item of rule.items ?? []) {
          const y = waterDropY(item, now);
          pixel(item.x, y, rule.colors?.top);
          pixel(item.x, y + 1, rule.colors?.bottom);
        }
      }
    }
    // 내리는 눈: bleed 전체(-60..240 x -64..384)를 돈다. 알파 블렌딩 없음.
    if (ready(winter?.sheet)) {
      const sz = winter.size;
      for (const fl of winter.flakes) {
        const y = Math.round(mod(fl.y0 + (fl.speed * now) / 1000, 448) - 64);
        const x = Math.round(fl.x0 + fl.drift * Math.sin((TAU * now) / fl.period + fl.phase));
        ctx.drawImage(winter.sheet.img, fl.kind * sz, 0, sz, sz, ...place(x - 2, y - 2, sz, sz));
      }
    }
    return baseDrawn;
  }
}
