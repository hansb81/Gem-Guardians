#!/usr/bin/env python3
"""원스토어 그래픽 이미지 store/onestore_graphic_1024x578.png 생성(게임 에셋 정수배 nearest).

가이드: 주요 그래픽은 중앙, 하단 165px(y >= 413)은 UI에 덮이므로 비움, 로고는 중앙, 좌상단은 광고 뱃지 자리라 비움.

    python tools/store_onestore_graphic.py
"""
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
W, H = 1024, 578
SAFE_BOTTOM = H - 165
BADGE = (0, 0, 200, 80)  # 좌상단 광고 뱃지 자리(가이드에 수치가 없어 넉넉히 잡음)
BAYER = (0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5)


def load(path, scale, crop=None, flip=False):
    im = Image.open(os.path.join(ROOT, 'assets', path)).convert('RGBA')
    if crop:
        im = im.crop(crop)
    if flip:
        im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    im = im.crop(im.getbbox())
    return im.resize((im.width * scale, im.height * scale), Image.Resampling.NEAREST)


def place(canvas, im, x, y):
    assert x >= 0 and x + im.width <= W and y >= 0 and y + im.height <= SAFE_BOTTOM, '안전 영역을 벗어남'
    assert x >= BADGE[2] or y >= BADGE[3], '광고 뱃지 자리와 겹침'
    canvas.alpha_composite(im, (x, y))


def background():
    # 문(x=150)이 가운데, 바닥 윗면이 y=SAFE_BOTTOM 바로 위에 오게 자른다.
    bg = Image.open(os.path.join(ROOT, 'assets/title/title_bleed.png')).convert('RGBA').crop((22, 227, 278, 372))
    px = bg.load()
    for y in range(bg.height):
        for x in range(bg.width):
            # 로고·가디언 뒤 룬·문을 디더로 가라앉혀 글자가 읽히게 한다.
            d = ((x - 128) / 96) ** 2 + ((y - 34) / 84) ** 2
            if (1.25 - d) * 16 > BAYER[(y % 4) * 4 + x % 4]:
                r, g, b, a = px[x, y]
                px[x, y] = (r * 2 // 5, g * 2 // 5, b * 2 // 5, a)
    return bg.resize((W, 580), Image.Resampling.NEAREST).crop((0, 0, W, H))


def build():
    c = background()
    logo = load('title/logo.png', 4)
    place(c, logo, (W - logo.width) // 2, 16)
    for color, cx, cy in (('yellow', 206, 168), ('red', 92, 224), ('green', 818, 168), ('blue', 932, 224), ('purple', 932, 348)):
        gem = load(f'gems/normal/{color}.png', 4)
        place(c, gem, cx - gem.width // 2, cy - gem.height // 2)
    gem = load('gems/color/color.png', 4)
    place(c, gem, 92 - gem.width // 2, 348 - gem.height // 2)
    for i, color in enumerate(('red', 'blue', 'yellow', 'green', 'purple')):
        g = load(f'statues/sheets/guardian_idle_{color}.png', 6, crop=(0, 0, 20, 26), flip=True)
        place(c, g, W // 2 + (i - 2) * 126 - g.width // 2, SAFE_BOTTOM - 4 - g.height)
    out = os.path.join(ROOT, 'store', 'onestore_graphic_1024x578.png')
    c.convert('RGB').save(out, optimize=True)  # 알파 없음
    return out


if __name__ == '__main__':
    print(os.path.normpath(build()))
