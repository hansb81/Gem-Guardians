// 몬스터 타격·사망 이펙트(assets/effects/monster/README.md). 렌더 전용 - 게임 로직(골드·처치 수·타깃)은 battleState가 그대로.
//   타격: hit_{석상 색} 스프라이트 + 번쩍 버전(flashMap, 프레임 이미지별 1번 캐시) + 뒤로 밀림(battleRenderer가 오프셋).
//   사망: 번쩍(flashMs) -> 재 흩어짐(dissolveMs, 사망 순간 파티클 1번 생성) + smokeAtMs 연기 + soulAtMs 영혼불, 끝나면 버림.
// 그림은 몬스터와 같은 배율, imageSmoothingEnabled=false, 루프 없음.
import { drawImageSnapped } from './screenFit.js';

// 작업용 캔버스는 CPU 쪽(willReadFrequently) - 보통 캔버스에서 getImageData를 하면 GPU 되읽기로 1번에 30ms 넘게 멈춘다.
const CPU = { willReadFrequently: true };

// flashMap({ 'rrggbb': 'rrggbb' })을 숫자 Map으로 한 번만 - 픽셀마다 toString·parseInt를 하지 않게.
const flashNum = new WeakMap();
function flashMapNum(flashMap) {
  let m = flashNum.get(flashMap);
  if (!m) {
    m = new Map();
    for (const [from, to] of Object.entries(flashMap)) m.set(parseInt(from, 16), parseInt(to, 16));
    flashNum.set(flashMap, m);
  }
  return m;
}
const FLASH_DEFAULT = 0xe8dcc0;

// ---------- README 코드(작업 캔버스 옵션만 CPU, 색 바꾸기는 숫자로) ----------
function makeFlash(img, flashMap) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d', CPU);
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const p = d.data;
  const map = flashMapNum(flashMap);
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const n = map.get((p[i] << 16) | (p[i + 1] << 8) | p[i + 2]) ?? FLASH_DEFAULT; // 표에 없는 색 = 기본 번쩍 색
    p[i] = n >> 16;
    p[i + 1] = (n >> 8) & 255;
    p[i + 2] = n & 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 이미지별 불투명 픽셀 목록(1번만 getImageData) - 색 순서로 정렬해 그릴 때 fillStyle을 색이 바뀔 때만 바꾼다.
// { n, xs, ys, ci(색 번호), colors(색 문자열), top, bot }
const pixelCache = new WeakMap();
function pixelsOf(img) {
  let b = pixelCache.get(img);
  if (b) return b;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d', CPU);
  x.drawImage(img, 0, 0);
  const p = x.getImageData(0, 0, c.width, c.height).data;
  const w = c.width;
  const h = c.height;
  const colorIdx = new Map(); // 0xRRGGBB -> 번호
  const list = []; // [색 번호, x, y]
  let top = h;
  let bot = 0;
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const k = (y * w + i) * 4;
    if (!p[k + 3]) continue;
    const rgb = (p[k] << 16) | (p[k + 1] << 8) | p[k + 2];
    if (!colorIdx.has(rgb)) colorIdx.set(rgb, colorIdx.size);
    list.push([colorIdx.get(rgb), i, y]);
    top = Math.min(top, y);
    bot = Math.max(bot, y);
  }
  list.sort((a, z) => a[0] - z[0]);
  const n = list.length;
  b = { n, xs: new Uint16Array(n), ys: new Uint16Array(n), ci: new Uint16Array(n), colors: [], top, bot };
  for (let i = 0; i < n; i++) [b.ci[i], b.xs[i], b.ys[i]] = list[i];
  for (const rgb of colorIdx.keys()) b.colors.push(`#${rgb.toString(16).padStart(6, '0')}`);
  pixelCache.set(img, b);
  return b;
}

// img = 마지막 프레임(좌우 반전해서 그리고 있었다면 반전된 상태로). 적마다 다른 건 seed로 뽑는 4개 값뿐 - 타입 배열 4개.
function buildDissolve(img, seed) {
  const b = pixelsOf(img);
  const r = mulberry32(seed);
  const span = Math.max(1, b.bot - b.top);
  const delay = new Float32Array(b.n);
  const dx = new Float32Array(b.n);
  const dy = new Float32Array(b.n);
  const keep = new Float32Array(b.n);
  for (let i = 0; i < b.n; i++) {
    delay[i] = ((b.ys[i] - b.top) / span) * 0.45 + r() * 0.15;
    dx[i] = (r() - 0.35) * 7;
    dy[i] = -(3 + r() * 9);
    keep[i] = r();
  }
  return { b, delay, dx, dy, keep };
}

// t = 0..1 (경과 / dissolveMs), (sx,sy) = 스프라이트 왼쪽 위 화면 좌표, s = 배율
// fillRect는 픽셀마다지만 fillStyle 대입(문자열 해석)은 색이 바뀔 때만: 남은 몸은 색 순서로, 재는 4가지 색(번쩍 + ash 3단계)별로 한 번씩.
function drawDissolve(ctx, parts, t, sx, sy, s, ash) {
  const { b, delay, dx, dy, keep } = parts;
  const { n, xs, ys, ci, colors } = b;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (t >= delay[i]) continue;
    if (ci[i] !== last) {
      last = ci[i];
      ctx.fillStyle = colors[last];
    }
    ctx.fillRect(sx + xs[i] * s, sy + ys[i] * s, s, s);
  }
  for (let k = 0; k < 4; k++) {
    let set = false;
    for (let i = 0; i < n; i++) {
      if (t < delay[i]) continue;
      const p = Math.min(1, (t - delay[i]) / 0.45);
      if (keep[i] < p) continue;
      if ((p > 0.08 ? 1 + Math.min(2, Math.floor(p * 3)) : 0) !== k) continue;
      if (!set) {
        ctx.fillStyle = k ? ash[k - 1] : '#e8dcc0';
        set = true;
      }
      ctx.fillRect(sx + Math.round(xs[i] + dx[i] * p) * s, sy + Math.round(ys[i] + dy[i] * p) * s, s, s);
    }
  }
}
// ---------- 끝 ----------

const ASH = ['#655a74', '#3b3347', '#221c2b'];
const SMALL_MAX_PX = 32; // 이 크기 이하 = death_smoke_s, 넘거나 보스 = _l

// 반전 캔버스도 이미지별 1번 - 매번 새로 만들면 그 뒤 flashImage·pixelsOf 캐시(이미지 키)가 한 번도 안 맞는다.
const flipCache = new WeakMap();
function flipped(img) {
  let c = flipCache.get(img);
  if (c) return c;
  c = makeFlipped(img);
  flipCache.set(img, c);
  return c;
}

function makeFlipped(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const x = c.getContext('2d', CPU);
  x.translate(c.width, 0);
  x.scale(-1, 1);
  x.drawImage(img, 0, 0);
  return c;
}

function seedOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export class MonsterFx {
  constructor() {
    this._flash = new WeakMap(); // 프레임 이미지 -> 번쩍 캔버스
    this._sprites = []; // { anim, x, y, startMs } - x,y = 기준점(anim.anchor) 화면 좌표
    this._dying = []; // 사망 연출 중인 그림
    this._started = new WeakSet(); // 사망 연출을 시작한 적(객체)
    // 미리 만들기: 처음 보는 프레임 그림의 번쩍·반전·사망 픽셀을 한 프레임에 한 단계씩(첫 피격·첫 사망 순간에 몰아서 만들면 프레임이 튄다).
    this._warmSeen = new WeakSet();
    this._warmQ = []; // [img, flip, img, flip, ...]
    this._warmStep = 0;
  }

  // 그리는 적의 지금 프레임 그림(battleRenderer._drawEnemies) - 처음 본 그림만 줄에 넣는다.
  warm(img, flip) {
    if (!img || this._warmSeen.has(img)) return;
    this._warmSeen.add(img);
    this._warmQ.push(img, flip);
  }

  // 프레임마다 1번 - 한 단계만(번쩍 / 반전 / 사망 픽셀 / 반전 번쩍).
  tickWarm(assets) {
    if (this._warmQ.length === 0) return;
    const img = this._warmQ[0];
    const flip = this._warmQ[1];
    const step = this._warmStep++;
    if (step === 0) this.flashImage(img, assets);
    else if (step === 1 && flip) flipped(img);
    else if (step === 2) pixelsOf(flip ? flipped(img) : img);
    else if (step === 3 && flip) this.flashImage(flipped(img), assets);
    if (this._warmStep >= 4) {
      this._warmQ.splice(0, 2);
      this._warmStep = 0;
    }
  }

  reset() {
    this._sprites.length = 0;
    this._dying.length = 0;
  }

  flashImage(img, assets) {
    const map = assets?.monsterFxManifest?.flashMap;
    if (!map) return img;
    let c = this._flash.get(img);
    if (!c) {
      c = makeFlash(img, map);
      this._flash.set(img, c);
    }
    return c;
  }

  // 석상 투사체가 닿은 순간(battleRenderer._drawTowerProjectiles).
  // 성벽 타격(wall_hit_s/_l, wall_block) - startMs는 돌진 가운데(now + wall.hitAtMs).
  // scale = 이 스프라이트만의 배율(부활 충격파처럼 크게), 없으면 drawSprites의 기본 배율.
  wallHit(key, x, y, startMs, scale = 0) {
    this._sprites.push({ key, x, y, startMs, scale });
  }

  hit(color, x, y, now) {
    this._sprites.push({ key: `hit_${color}`, x, y, startMs: now, scale: 0 });
  }

  // HP 0 순간 1번. g = { id, img(그리던 프레임 원본), flip, scale, sx, sy(왼쪽 위), footX, footY, bodyY, big }.
  // img가 없으면(스프라이트 로드 실패) 연기·영혼만.
  die(enemy, g, now, assets) {
    if (this._started.has(enemy)) return;
    this._started.add(enemy);
    const death = assets?.monsterFxManifest?.death ?? {};
    this._sprites.push({ key: g.big ? 'death_smoke_l' : 'death_smoke_s', x: g.footX, y: g.footY, startMs: now + (death.smokeAtMs ?? 60) });
    this._sprites.push({ key: 'death_soul', x: g.footX, y: g.bodyY, startMs: now + (death.soulAtMs ?? 200) });
    if (!g.img) return;
    const src = g.flip ? flipped(g.img) : g.img;
    this._dying.push({ ...g, src, flash: this.flashImage(src, assets), parts: buildDissolve(src, seedOf(g.id)), startMs: now });
  }

  // 죽어 가는 몸(번쩍 -> 재 흩어짐). 살아 있는 몬스터보다 먼저(뒤에) 그린다.
  drawDying(ctx, assets, now) {
    if (this._dying.length === 0) return;
    const m = assets?.monsterFxManifest ?? {};
    const flashMs = m.death?.flashMs ?? 70;
    const dissolveMs = m.death?.dissolveMs ?? 700;
    const knockPx = m.hit?.knockbackPx ?? 1;
    const knockMs = m.hit?.knockbackMs ?? 80;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    let n = 0;
    for (const d of this._dying) {
      const el = now - d.startMs;
      if (el >= flashMs + dissolveMs) continue; // 끝 - 파티클 배열째 버린다
      this._dying[n++] = d;
      const w = d.src.width * d.scale;
      const h = d.src.height * d.scale;
      if (el < flashMs) {
        const knock = Math.round(knockPx * d.scale * Math.max(0, 1 - el / knockMs));
        drawImageSnapped(ctx, d.flash, d.sx + knock, d.sy, w, h);
      } else {
        drawDissolve(ctx, d.parts, (el - flashMs) / dissolveMs, d.sx, d.sy, d.scale, m.death?.ash ?? ASH);
      }
    }
    this._dying.length = n;
    ctx.restore();
  }

  // hit·연기·영혼 스프라이트(맨 위). scale = 몬스터 기본 정수 배율.
  drawSprites(ctx, assets, now, scale) {
    if (this._sprites.length === 0) return;
    const anims = assets?.monsterFxAnims;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    let n = 0;
    for (const s of this._sprites) {
      const a = anims?.get(s.key);
      const el = now - s.startMs;
      if (!a || el >= a.durationMs) continue;
      this._sprites[n++] = s;
      if (el < 0 || !a.state?.loaded || a.state.failed) continue; // 아직(연기·영혼 예약) / 로드 실패
      const f = frameAt(a, el);
      const w = a.frameW * (s.scale || scale);
      const h = a.frameH * (s.scale || scale);
      const x = Math.round(s.x - w / 2);
      const y = Math.round(a.anchor === 'center' ? s.y - h / 2 : s.y - h); // bottom-center
      drawImageSnapped(ctx, a.state.img, f * a.frameW, 0, a.frameW, a.frameH, x, y, w, h);
    }
    this._sprites.length = n;
    ctx.restore();
  }
}

// frameMs = 숫자(고정) 또는 프레임별 배열.
function frameAt(a, el) {
  if (!Array.isArray(a.frameMs)) return Math.min(a.frames - 1, Math.floor(el / a.frameMs));
  let acc = 0;
  for (let i = 0; i < a.frames; i++) {
    acc += a.frameMs[i];
    if (el < acc) return i;
  }
  return a.frames - 1;
}

export const isBigMonster = (frameW, frameH, rank) => rank === 'boss' || Math.max(frameW, frameH) > SMALL_MAX_PX;
