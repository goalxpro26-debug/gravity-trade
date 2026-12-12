#!/usr/bin/env python3
"""Gravity Trade - GD thumbnails from real gameplay screenshots.
Rules enforced: JPG only; exact sizes 512x384 / 512x512 / 200x120 /
1280x720 / 1280x550; no squeezing (crops match target aspect exactly);
200x120 and 1280x550 have NO text, logo, or buttons; main sizes carry
the large bold GRAVITY TRADE title arched along the ramp curve (as
in-game); no IP (all original art).
Usage: python3 tools/make_thumbnails.py [source.png]
Default source: verify/03-play.png (mid-play, level 1: the car on the
ramp, pillars, coins, the rumor sign).
Layout (page coords, PNG y down = 640 - GUI y): top bar y 0-48 (dark),
ramp x 60-924, y 60-580; right panel x 924-1136 (HUD text + hold
buttons, avoided in every crop).
The 512 sizes crop the ramp only; their titles sit over the upper
ramp. The wide sizes: 1280x720 is the title screen (GRAVITY TRADE
title already rendered in-game); 1280x550 is a horizontal band
through the middle of the ramp (pillars, car, coins inside, no
buttons anywhere).
"""
import math
import sys
import os
from PIL import Image, ImageDraw, ImageFont

FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)


def crop_exact(im, box, tw, th):
    """Crop `box` (x0,y0,x1,y1) adjusted to exactly tw:th aspect, centred."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    want = tw / th
    if w / h > want:
        nw = int(h * want)
        cx = (x0 + x1) // 2
        x0, x1 = cx - nw // 2, cx + nw // 2
    else:
        nh = int(w / want)
        cy = (y0 + y1) // 2
        y0, y1 = cy - nh // 2, cy + nh // 2
    return im.crop((x0, y0, x1, y1)).resize((tw, th), Image.LANCZOS)


def add_arch_title(im, lines, y_frac, scale=1.0):
    """Large bold title arched along the ramp curve: each word on
    its own shallow arc, amber over orange, dark outline, centred."""
    d = ImageDraw.Draw(im)
    W, H = im.size
    fs = int(W * 0.105 * scale)
    font = ImageFont.truetype(FONT, fs)
    fills = [(255, 176, 66), (232, 110, 40)]
    while True:
        widths = [d.textbbox((0, 0), ln, font=font,
                             stroke_width=max(2, fs // 12))[2] for ln in lines]
        if max(widths) <= int(W * 0.92) or fs <= 10:
            break
        fs = int(fs * 0.92)
        font = ImageFont.truetype(FONT, fs)
    lh = int(fs * 1.35)
    total = lh * len(lines)
    y_top = int(H * y_frac - total / 2)
    for i, line in enumerate(lines):
        y = y_top + i * lh
        # Arc: letters along a shallow curve, centre below the text.
        n = len(line)
        cx, cy, radius = W // 2, y + fs * 7, fs * 7
        a_span = 0.42
        for j, ch in enumerate(line):
            t = j / max(1, n - 1)
            a = -a_span + 2 * a_span * t
            x = cx + radius * math.sin(a)
            ly = cy - radius * math.cos(a)
            tile = Image.new("RGBA", (fs * 2, fs * 2), (0, 0, 0, 0))
            td = ImageDraw.Draw(tile)
            td.text((fs, fs), ch, font=font, fill=fills[i % len(fills)],
                    stroke_width=max(2, fs // 12),
                    stroke_fill=(28, 20, 14), anchor="mm")
            tile = tile.rotate(math.degrees(-a), resample=Image.BICUBIC,
                               center=(fs, fs))
            im.alpha_composite(tile, (int(x) - fs, int(ly) - fs))
    return im


def save(im, path):
    im.convert('RGB').save(path, 'JPEG', quality=90)
    print('wrote', path, im.size)


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        PROJ, 'verify', '03-play.png')
    im = Image.open(src).convert('RGB')
    out = os.path.join(PROJ, 'dist', 'gd-upload')
    os.makedirs(out, exist_ok=True)
    jobs = [
        # Ramp centre (pillars, car, coins, rumor sign). Title sits
        # over the upper ramp. Box adjusted to exactly 4:3.
        ('thumbnail_512x384.jpg', (268, 140, 868, 590), 512, 384,
         ['GRAVITY', 'TRADE'], 0.2, 0.7, None),
        # Ramp + margin above and below, exact 1:1. Title lower
        # (y_frac 0.22): at 0.13 the GRAVITY line clipped the top edge.
        ('thumbnail_512x512.jpg', (318, 110, 818, 610), 512, 512,
         ['GRAVITY', 'TRADE'], 0.24, 0.55, None),
        # Ramp band, no text: the middle ramp rows + the car and
        # coins (the full-ramp band is mostly empty concrete).
        ('thumbnail_200x120.jpg', (60, 250, 924, 540), 200, 120,
         None, 0, 1.0, None),
        # Title screen: the big GRAVITY TRADE title is already rendered
        # in-game over the basement wall, so no added title is needed.
        ('thumbnail_1280x720.jpg', (0, 0, 1136, 640), 1280, 720,
         None, 0, 1.0, 'verify/01-title.png'),
        # Horizontal band through the middle of the ramp, no title:
        # pillars, car and coins inside, no buttons anywhere.
        ('thumbnail_1280x550.jpg', (60, 140, 924, 511), 1280, 550,
         None, 0, 1.0, None),
    ]
    for name, box, tw, th, title, y_frac, scale, srcname in jobs:
        sim = Image.open(os.path.join(PROJ, srcname)).convert('RGB') \
            if srcname else im
        img = crop_exact(sim, box, tw, th)
        if title:
            img = img.convert('RGBA')
            img = add_arch_title(img, title, y_frac, scale=scale)
        save(img, os.path.join(out, name))


if __name__ == '__main__':
    main()
