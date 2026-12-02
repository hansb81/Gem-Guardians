"""겨울 산타 모자 위치 도구.

  python tools/winter_hats.py              # 미리보기만: preview/winter_hats.png
  python tools/winter_hats.py --rebuild    # 스프라이트에서 자동 앵커를 다시 계산해 assets/winter/hats.json을 덮어쓴 뒤 미리보기
  python tools/winter_hats.py goblin troll # 그 몬스터만 크게 미리보기

자동 앵커 = 프레임마다 가장 큰 덩어리의 맨 윗줄(윗줄 3줄의 좌우 끝 가운데) + sink.
사람이 고치는 값은 config/winter_battle.json monsterHats.adjust[몬스터] 에만 넣는다:
  dx, dy  : 앵커를 원본 픽셀 단위로 이동(+x = 몬스터가 보는 앞쪽, +y = 아래)
  walk/idle: {"dx":..,"dy":..} 그 애니에만 더하는 보정(예: 늑대가 앉은 idle 자세)
             {"frames": {"2": {"dx":..,"dy":..}}} 그 애니의 프레임 하나에만(0부터, anim.frames 순서)
  최종 앵커 = hats.json 자동값 + dx/dy + walk|idle dx/dy + 그 프레임 dx/dy
  size    : "s" | "m" | "l" 강제
  off     : true 면 이 몬스터는 산타 모자 제외(원본/눈가루만)
미리보기는 게임처럼 왼쪽을 보게 반전해서 그린다. preview/ 는 빌드에 안 들어간다.
"""
import sys, os, json
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
ENEMIES = json.load(open(P('config/enemies.json'), encoding='utf-8'))
WINTER = json.load(open(P('config/winter_battle.json'), encoding='utf-8'))
HATS_PATH = P('assets/winter/hats.json')
ADJ = WINTER.get('monsterHats', {}).get('adjust', {})

def frames(key, which):
    an = ENEMIES['monsters'][key]['anim']; pat = an.get(which)
    if not pat: return None
    return [Image.open(P(ENEMIES['spriteDir'], pat.replace('{i}', str(i)) + '.png')).convert('RGBA') for i in an['frames']]

def main_body(f):
    """가장 큰 덩어리(8방향 연결)만 남긴 마스크 - 떠 있는 입자·침방울 등은 무시."""
    w, h = f.size; px = f.load(); seen = set(); best = set()
    for sy in range(h):
        for sx in range(w):
            if px[sx, sy][3] and (sx, sy) not in seen:
                comp = set(); st = [(sx, sy)]; seen.add((sx, sy))
                while st:
                    x, y = st.pop(); comp.add((x, y))
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            n = (x + dx, y + dy)
                            if 0 <= n[0] < w and 0 <= n[1] < h and n not in seen and px[n][3]:
                                seen.add(n); st.append(n)
                if len(comp) > len(best): best = comp
    return best

def head(f):
    body = main_body(f)
    ty = min(y for _, y in body)
    xs = [x for x, y in body if y < ty + 3]
    xs4 = [x for x, y in body if y == ty + 3]
    hw = (max(xs4) - min(xs4) + 1) if xs4 else 4
    return (min(xs) + max(xs) + 1) // 2, ty, hw

def rebuild(man):
    sink = man.get('sink', 2)
    for key, m in ENEMIES['monsters'].items():
        if key.startswith('_'): continue
        ent, sizes = {}, []
        for which in ('walk', 'idle'):
            fr = frames(key, which)
            if fr is None: continue
            pts = []
            for f in fr:
                x, y, hw = head(f); pts.append([x, y + sink]); sizes.append(hw)
            ent[which] = pts
        ent['frameW'], ent['frameH'] = frames(key, 'walk')[0].size
        hw = sorted(sizes)[len(sizes) // 2]
        ent['size'] = 's' if hw <= 7 else ('m' if hw <= 11 else 'l')
        man['monsters'][key] = ent
    json.dump(man, open(HATS_PATH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('rebuilt', HATS_PATH)

def anchor(man, key, which, i):
    # 게임 코드도 이 함수와 똑같이 계산해야 한다(미리보기 = 게임 화면).
    m = man['monsters'][key]; a = ADJ.get(key, {})
    pts = m.get(which) or m['walk']
    x, y = pts[i % len(pts)]
    per = a.get(which, {})                        # 애니별 추가 보정 {"idle": {"dx":..,"dy":..}}
    one = per.get('frames', {}).get(str(i % len(pts)), {})   # 프레임 하나만 {"frames": {"2": {"dx":..}}}
    dx = a.get('dx', 0) + per.get('dx', 0) + one.get('dx', 0)
    dy = a.get('dy', 0) + per.get('dy', 0) + one.get('dy', 0)
    return x + dx, y + dy, a.get('size', m['size']), a.get('off', False)

def draw(man, key, which, i, f):
    x, y, size, off = anchor(man, key, which, i)
    pad = 16
    out = Image.new('RGBA', (f.width + pad * 2, f.height + pad * 2), (0, 0, 0, 0))
    out.alpha_composite(f, (pad, pad))
    if not off:
        h = man['hats'][size]; hat = Image.open(P('assets/winter', h['file'])).convert('RGBA')
        out.alpha_composite(hat, (pad + x - h['pivotX'], pad + y - h['pivotY']))
    return out.transpose(Image.FLIP_LEFT_RIGHT)  # 게임처럼 왼쪽 보기

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    man = json.load(open(HATS_PATH, encoding='utf-8'))
    if '--rebuild' in sys.argv: rebuild(man)
    keys = args or [k for k in man['monsters']]
    scale = 6 if args else 3
    blocks = []
    for k in keys:
        cells = []
        for which in ('walk', 'idle'):
            fr = frames(k, which)
            if fr is None: continue
            cells += [draw(man, k, which, i, f) for i, f in enumerate(fr)]
        box = [min(c.getbbox()[0] for c in cells), min(c.getbbox()[1] for c in cells),
               max(c.getbbox()[2] for c in cells), max(c.getbbox()[3] for c in cells)]
        cells = [c.crop(box) for c in cells]
        cw, ch = (box[2] - box[0] + 2) * scale, (box[3] - box[1]) * scale
        img = Image.new('RGBA', (cw * len(cells), ch + 30), (34, 28, 43, 255)); d = ImageDraw.Draw(img)
        a = ADJ.get(k, {})
        d.text((2, 2), k + ('  adjust ' + json.dumps(a) if a else ''), fill=(242, 210, 100, 255) if a else (232, 220, 192, 255))
        for j, c in enumerate(cells):
            img.alpha_composite(c.resize((c.width * scale, c.height * scale), Image.NEAREST), (j * cw, 28))
        blocks.append(img)
    ncols = 1 if args else 3
    colw = max(b.width for b in blocks) + 20
    cols = [[] for _ in range(ncols)]; heights = [0] * ncols
    for b in blocks:
        c = heights.index(min(heights)); cols[c].append(b); heights[c] += b.height + 10
    sheet = Image.new('RGBA', (colw * ncols, max(heights)), (24, 20, 31, 255))
    for c, col in enumerate(cols):
        y = 0
        for b in col: sheet.alpha_composite(b, (c * colw, y)); y += b.height + 10
    os.makedirs(P('preview'), exist_ok=True)
    out = P('preview', 'winter_hats.png'); sheet.save(out); print('preview ->', out)

if __name__ == '__main__':
    main()
