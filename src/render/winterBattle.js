// 전투 겨울 꾸밈(config/winter_battle.json, assets/winter/hats.json) - 가디언 산타 모자, 몬스터 santa|plain|dust.
// 기간 밖이면 설정·이미지를 하나도 받지 않고 모든 메서드가 null을 돌려준다. 게임 RNG를 쓰지 않는다(적 id 해시).
import { loadWinter } from './winter.js';
import { loadImage } from './assetLoader.js';

const fetchJson = (p) => fetch(p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const ok = (s) => !!(s && s.loaded && !s.failed);

// 적 id -> [0,1). 레인 흩기(jitter01)와 다른 소금이라 레인과 꾸밈이 엮이지 않는다.
function hash01(id) {
  let h = Math.imul((id >>> 0) ^ 0x7c3a91e5, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export class WinterBattle {
  constructor() {
    this.cfg = null; // winter_battle.json (로드 끝나야 켜짐)
    this.hats = null; // hats.json
    this._hatImg = {}; // s|m|l -> 로드 상태
    this._guardian = new Map(); // 색 -> 로드 상태(처음 그릴 때 받는다)
    this._dust = new WeakMap(); // 프레임 이미지 -> 몸+눈가루 캔버스
    this._out = { img: null, x: 0, y: 0, w: 0, h: 0 }; // monsterHat 결과(매 프레임 재사용)
    loadWinter().then(async (w) => {
      if (!w) return;
      const [cfg, hats] = await Promise.all([fetchJson('config/winter_battle.json'), fetchJson('assets/winter/hats.json')]);
      if (!cfg || !hats) return;
      for (const [k, h] of Object.entries(hats.hats)) loadImage(`assets/winter/${h.file}`).then((s) => (this._hatImg[k] = s));
      this.hats = hats;
      this.cfg = cfg;
    });
  }

  // 가디언 모자 이미지(로드 전·기간 밖 = null). g = cfg.guardianHats { offsetX, offsetY, w, h }.
  guardianHat(color) {
    const g = this.cfg?.guardianHats;
    if (!g) return null;
    let s = this._guardian.get(color);
    if (s === undefined) {
      this._guardian.set(color, null);
      loadImage(g.file.replace('{color}', color)).then((st) => this._guardian.set(color, st));
    }
    return ok(s) ? s.img : null;
  }

  // 'santa' | 'plain' | 'dust' - 스폰 순번(적 id) 해시로 고정. adjust.off면 santa -> plain.
  kind(enemy) {
    const mh = this.cfg?.monsterHats;
    if (!mh) return 'plain';
    const ws = mh.weights;
    let r = hash01(enemy.id) * ((ws.santa ?? 0) + (ws.plain ?? 0) + (ws.dust ?? 0));
    let k = 'dust';
    if ((r -= ws.santa ?? 0) < 0) k = 'santa';
    else if ((r -= ws.plain ?? 0) < 0) k = 'plain';
    if (k === 'santa' && (mh.adjust?.[enemy.type]?.off || !this.hats.monsters[enemy.type])) k = 'plain';
    return k;
  }

  // 원본 프레임(반전 전) 좌표의 모자 사각형 - tools/winter_hats.py anchor()/draw()와 같은 계산. 전투는 항상 walk.
  monsterHat(type, i, which = 'walk') {
    const m = this.hats.monsters[type];
    const a = this.cfg.monsterHats.adjust?.[type] ?? {};
    const pts = m[which] ?? m.walk;
    const fi = i % pts.length;
    const per = a[which] ?? {};
    const one = per.frames?.[fi] ?? {};
    const hat = this.hats.hats[a.size ?? m.size];
    const st = this._hatImg[a.size ?? m.size];
    if (!ok(st)) return null;
    const o = this._out;
    o.img = st.img;
    o.x = pts[fi][0] + (a.dx ?? 0) + (per.dx ?? 0) + (one.dx ?? 0) - hat.pivotX;
    o.y = pts[fi][1] + (a.dy ?? 0) + (per.dy ?? 0) + (one.dy ?? 0) - hat.pivotY;
    o.w = hat.w;
    o.h = hat.h;
    return o;
  }

  // 몸 + 눈가루(위가 투명하거나 맨 윗줄인 불투명 픽셀에 1px) 캔버스. 이미지당 getImageData 1번.
  dusted(img) {
    let c = this._dust.get(img);
    if (c) return c;
    c = document.createElement('canvas');
    const w = (c.width = img.naturalWidth || img.width);
    const h = (c.height = img.naturalHeight || img.height);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, w, h).data;
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        if (!d[(py * w + px) * 4 + 3] || (py > 0 && d[((py - 1) * w + px) * 4 + 3])) continue;
        x.fillStyle = (px + py) % 3 === 0 ? '#c8fbff' : '#e8dcc0';
        x.fillRect(px, py, 1, 1);
      }
    }
    this._dust.set(img, c);
    return c;
  }
}
