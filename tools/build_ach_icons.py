"""업적 갈래 아이콘에 임무 아이콘과 같은 틀을 씌운다: assets/ui/missions/cat_<이름>.png(16x16) -> ach_<이름>.png(24x24).

틀(외곽선·회색 테두리·갈래 색 테두리·어두운 바탕)은 임무 아이콘 m_d_kills에서 그대로 떼어 오고, 갈래 색만 바꾼다.
cat_* 그림을 바꾸면 다시 돌린 뒤 python tools/optimize_png.py.  실행: python tools/build_ach_icons.py
"""
from pathlib import Path
from PIL import Image

D = Path(__file__).resolve().parent.parent / 'assets' / 'ui' / 'missions'
RED_L, RED_D = (0xEC, 0x6A, 0x6A), (0x74, 0x14, 0x26)  # m_d_kills 틀의 밝은·어두운 테두리
BG = (0x3B, 0x33, 0x47)
# 갈래 -> (밝은, 어두운) 테두리. 임무 아이콘 색(전투 빨강·퍼즐 보라·성장 초록·주간 금)에 파랑·회색을 더함. 전부 palette.hex.
COLORS = {
    'red': (RED_L, RED_D),
    'purple': ((0xC4, 0x8C, 0xE6), (0x48, 0x20, 0x6E)),
    'green': ((0x9C, 0xD8, 0x72), (0x1C, 0x52, 0x28)),
    'gold': ((0xF2, 0xD2, 0x64), (0x7A, 0x52, 0x12)),
    'blue': ((0x8C, 0xC4, 0xEE), (0x1C, 0x3A, 0x76)),
    'gray': ((0xE8, 0xDC, 0xC0), (0x65, 0x5A, 0x74)),
}
CATS = {'floor': 'gold', 'boss': 'red', 'guardian': 'green', 'spirit': 'blue', 'story': 'gold',
        'special': 'purple', 'combo': 'purple', 'comp': 'red', 'streak': 'green', 'unknown': 'gray',
        'chain': 'purple', 'skill': 'purple', 'item': 'green', 'elite': 'red', 'kills': 'red', 'nodmg': 'red'}


def frame():
    """m_d_kills의 틀 + 바탕(안쪽 16x16은 두 임무 아이콘에서 같은 바탕색인 칸만 남겨 그림을 지운다)."""
    a = Image.open(D / 'm_d_kills.png').convert('RGBA')
    b = Image.open(D / 'm_d_upgrade.png').convert('RGBA')
    out = a.copy()
    for y in range(4, 20):
        for x in range(4, 20):
            pa, pb = a.getpixel((x, y)), b.getpixel((x, y))
            out.putpixel((x, y), pa if pa == pb and pa[:3] in (BG, (0x22, 0x1C, 0x2B)) else BG + (255,))
    return out


def main():
    base = frame()
    for name, color in CATS.items():
        light, dark = COLORS[color]
        im = base.copy()
        for y in range(24):
            for x in range(24):
                p = im.getpixel((x, y))
                if p[3] and p[:3] == RED_L:
                    im.putpixel((x, y), light + (255,))
                elif p[3] and p[:3] == RED_D:
                    im.putpixel((x, y), dark + (255,))
        icon = Image.open(D / f'cat_{name}.png').convert('RGBA')
        im.alpha_composite(icon, (4, 4))
        im.save(D / f'ach_{name}.png')
        print(f'ach_{name}.png ({color})')


if __name__ == '__main__':
    main()
