#!/usr/bin/env python3
"""Gravity Trade - all art drawn in code with PIL. No AI images, no
downloads. Warm food-court amber/orange palette over basement
concrete: the car rolls down a mall basement parking garage in
Sardinia. PIL y is down; the game uses GUI coords (y up).
PIL ImageDraw on RGBA REPLACES pixels, never blends: every
semi-transparent fill goes through blend() (alpha-composite a
solid layer) so the art has no see-through holes.
"""
import math
import os
import random

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.join(os.path.dirname(HERE), "art")
os.makedirs(ART, exist_ok=True)

rng = random.Random(20261209)

CONCRETE = (96, 88, 78, 255)
CONCRETE_D = (72, 66, 58, 255)
CONCRETE_L = (122, 114, 102, 255)
WALL = (58, 52, 46, 255)
WALL_L = (84, 76, 66, 255)
AMBER = (255, 176, 66, 255)
AMBER_D = (217, 138, 38, 255)
ORANGE = (232, 110, 40, 255)
ORANGE_D = (186, 82, 26, 255)
CREAM = (246, 232, 205, 255)
INK = (28, 20, 14, 255)
YELLOW = (250, 210, 60, 255)
RED = (214, 48, 32, 255)
GOLD = (238, 186, 64, 255)
BLUE = (66, 140, 200, 255)
BLUE_D = (38, 96, 150, 255)
TEAL = (60, 170, 170, 255)
WHITE = (250, 246, 236, 255)
GREY = (140, 134, 124, 255)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def save(img, name):
    p = os.path.join(ART, name)
    img.save(p, "PNG")
    print("wrote", p, img.size)


def blend(img, draw_fn):
    """Draw semi-transparent shapes on a layer and composite it,
    so ImageDraw never punches see-through holes in the art."""
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_fn(d)
    img.alpha_composite(layer)


def circle(d, cx, cy, r, fill, outline=None, width=1):
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill,
              outline=outline, width=width)


def rrect(d, box, rad, fill, outline=None, width=1):
    d.rounded_rectangle(box, radius=rad, fill=fill, outline=outline, width=width)


def background():
    # Basement wall: dark warm concrete, amber ceiling-light glow
    # across the top, a painted yellow height bar, dark skirting at
    # the bottom. The centre stays plain so title text reads.
    W, H = 1136, 640
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, 'RGBA')
    for y in range(H):
        t = y / H
        c = tuple(int(WALL_L[i] + (WALL[i] - WALL_L[i]) * t)
                  for i in range(3))
        d.line([(0, y), (W, y)], fill=c + (255,))
    # Concrete seams.
    for x in range(0, W, 190):
        d.line([(x, 0), (x, H)], fill=(44, 40, 34, 255), width=2)
    # Amber ceiling lights: a row of glowing panels across the top.
    for x0 in range(40, W - 120, 200):
        rrect(d, [x0, 14, x0 + 120, 44], 6, AMBER, INK, 3)
        d.line([(x0 + 40, 14), (x0 + 40, 44)], fill=INK, width=2)
        d.line([(x0 + 80, 14), (x0 + 80, 44)], fill=INK, width=2)
    blend(img, lambda gd: [
        gd.ellipse([x - r, 60 - r, x + r, 60 + r],
                   fill=(255, 176, 66, int(20 * (1 - r / 130))))
        for x in range(100, W, 200) for r in range(130, 0, -1)])
    d = ImageDraw.Draw(img)
    # Painted yellow height bar on the left wall.
    d.rectangle([18, 90, 34, 560], fill=YELLOW, outline=INK, width=2)
    for y in range(120, 560, 44):
        d.line([(18, y), (34, y)], fill=INK, width=2)
    # Hazard chevrons low on the right wall.
    for i in range(6):
        x0 = 1000 + i * 22
        d.polygon([(x0, 560), (x0 + 12, 560), (x0 + 22, 600),
                   (x0 + 10, 600)], fill=YELLOW, outline=INK)
    # Skirting + floor line at the bottom.
    d.rectangle([0, 596, W, 640], fill=CONCRETE_D, outline=INK, width=2)
    d.line([(0, 596), (W, 596)], fill=INK, width=3)
    save(img, "background.png")


def floor_tile():
    # One ramp tile (864x520): concrete with painted lane lines,
    # a centre dashed line, tyre marks and a drain grate. Tiles
    # vertically in the game to fake the descent.
    W, H = 864, 520
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(CONCRETE_L[i] + (CONCRETE[i] - CONCRETE_L[i]) * t)
                  for i in range(3))
        d.line([(0, y), (W, y)], fill=c + (255,))
    # Expansion joints.
    for y in (0, 130, 260, 390):
        d.line([(0, y), (W, y)], fill=CONCRETE_D, width=3)
    # Edge lines: solid amber at both ramp edges.
    d.rectangle([8, 0, 26, H], fill=AMBER, outline=INK, width=2)
    d.rectangle([W - 26, 0, W - 8, H], fill=AMBER, outline=INK, width=2)
    # Centre dashed line.
    for y in range(10, H, 64):
        d.rectangle([W // 2 - 5, y, W // 2 + 5, y + 34],
                    fill=CREAM, outline=INK, width=1)
    # Lane dashes at thirds.
    for x in (W // 3, 2 * W // 3):
        for y in range(42, H, 64):
            d.rectangle([x - 4, y, x + 4, y + 30], fill=YELLOW)
    # Tyre marks: dark arcs wandering down the tile.
    blend(img, lambda gd: [
        gd.arc([120 + 40 * math.sin((y + off) / 90.0), y, 260, y + 120],
               200, 340, fill=(40, 36, 30, 90), width=9)
        for off in (0, 260) for y in range(0, H, 130)])
    d = ImageDraw.Draw(img)
    # Drain grate near the bottom.
    rrect(d, [700, 470, 830, 500], 4, CONCRETE_D, INK, 2)
    for x in range(710, 830, 12):
        d.line([(x, 474), (x, 496)], fill=INK, width=2)
    # Painted arrow pointing down the ramp (direction of travel).
    d.polygon([(W // 2, 300), (W // 2 - 26, 250), (W // 2 - 10, 250),
               (W // 2 - 10, 210), (W // 2 + 10, 210), (W // 2 + 10, 250),
               (W // 2 + 26, 250)], fill=AMBER, outline=INK)
    save(img, "floor.png")


def _arch_text(img, text, font, cx, cy, radius, fills, outline, a0, a1):
    """Draw text along a circular arc centred at (cx, cy) with the
    given radius, angles a0..a1 (radians, measured from straight up,
    negative = left). Letters stay upright relative to the arc."""
    d = ImageDraw.Draw(img)
    n = len(text)
    for i, ch in enumerate(text):
        t = i / max(1, n - 1)
        a = a0 + (a1 - a0) * t
        x = cx + radius * math.sin(a)
        y = cy - radius * math.cos(a)
        # Render the letter on its own tile, rotate, paste.
        tile = Image.new("RGBA", (90, 90), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.text((45, 45), ch, font=font, fill=fills[i % len(fills)],
                stroke_width=6, stroke_fill=outline, anchor="mm")
        tile = tile.rotate(math.degrees(-a), resample=Image.BICUBIC,
                           center=(45, 45))
        img.alpha_composite(tile, (int(x) - 45, int(y) - 45))


def title():
    # GRAVITY TRADE arched along the ramp curve: the words follow
    # two shallow arcs, amber over orange, dark outline. The arcs
    # are centred far below the text (shallow curve) and the rows
    # are 90px apart vertically so they never overlap.
    W, H = 720, 220
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    font = ImageFont.truetype(FONT, 56)
    _arch_text(img, "GRAVITY", font, W // 2, 440, 390,
               [AMBER, ORANGE], INK, -0.45, 0.45)
    font2 = ImageFont.truetype(FONT, 64)
    _arch_text(img, "TRADE", font2, W // 2, 640, 500,
               [ORANGE, AMBER], INK, -0.34, 0.34)
    save(img, "title.png")


def car():
    # Top-down sports car facing DOWN the screen (direction of
    # travel). Amber body, dark windows, headlights at the front
    # (bottom), brake-light strip at the rear (top).
    W, H = 96, 132
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Shadow.
    blend(img, lambda gd: gd.ellipse([8, 10, 88, 124],
                                     fill=(0, 0, 0, 70)))
    d = ImageDraw.Draw(img)
    # Body.
    rrect(d, [22, 8, 74, 124], 16, ORANGE, INK, 3)
    # Hood + roof.
    rrect(d, [26, 66, 70, 116], 10, ORANGE_D, INK, 2)
    rrect(d, [28, 22, 68, 58], 8, (30, 30, 34, 255), INK, 2)
    # Windshield shine.
    d.line([(34, 28), (50, 52)], fill=(180, 200, 220, 255), width=4)
    # Side mirrors.
    d.rectangle([16, 60, 24, 70], fill=INK)
    d.rectangle([72, 60, 80, 70], fill=INK)
    # Wheels.
    for x0, y0 in [(14, 18), (74, 18), (14, 102), (74, 102)]:
        rrect(d, [x0, y0, x0 + 10, y0 + 24], 3, INK, INK, 2)
    # Headlights (front = bottom).
    circle(d, 32, 120, 6, (255, 240, 180, 255), INK, 2)
    circle(d, 64, 120, 6, (255, 240, 180, 255), INK, 2)
    # Rear light strip (dim here; the bright brake overlay is a
    # separate node shown while braking).
    d.rectangle([28, 10, 68, 15], fill=(120, 30, 24, 255), outline=INK)
    save(img, "car.png")


def brake():
    # Bright brake-light glow, shown at the car's rear while braking.
    W, H = 96, 40
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: [
        gd.ellipse([20 - r, 14 - r, 20 + r, 14 + r],
                   fill=(255, 60, 40, int(120 * (1 - r / 26))))
        for r in range(26, 0, -1)])
    blend(img, lambda gd: [
        gd.ellipse([76 - r, 14 - r, 76 + r, 14 + r],
                   fill=(255, 60, 40, int(120 * (1 - r / 26))))
        for r in range(26, 0, -1)])
    d = ImageDraw.Draw(img)
    rrect(d, [14, 10, 34, 20], 4, RED, INK, 2)
    rrect(d, [62, 10, 82, 20], 4, RED, INK, 2)
    save(img, "brake.png")


def pillar():
    # Concrete pillar with a yellow/black hazard base.
    W, H = 96, 96
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: gd.ellipse([10, 12, 86, 92],
                                     fill=(0, 0, 0, 70)))
    d = ImageDraw.Draw(img)
    rrect(d, [24, 8, 72, 88], 6, CONCRETE_L, INK, 3)
    # Hazard base.
    for i in range(4):
        x0 = 24 + i * 12
        col = YELLOW if i % 2 == 0 else INK
        d.polygon([(x0, 88), (x0 + 12, 88), (x0 + 6, 72),
                   (x0 - 6, 72)], fill=col)
    d.rectangle([24, 72, 72, 88], outline=INK, width=2)
    # Pillar number plate.
    rrect(d, [34, 30, 62, 52], 4, AMBER, INK, 2)
    d.text((48, 41), "B", font=ImageFont.truetype(FONT, 18),
           fill=INK, anchor="mm")
    save(img, "pillar.png")


def parked():
    # Parked car, top-down, facing down. Neutral grey-blue body so
    # the GUI can tint it per car.
    W, H = 96, 132
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: gd.ellipse([8, 10, 88, 124],
                                     fill=(0, 0, 0, 70)))
    d = ImageDraw.Draw(img)
    rrect(d, [22, 8, 74, 124], 16, (150, 160, 175, 255), INK, 3)
    rrect(d, [26, 66, 70, 116], 10, (120, 130, 145, 255), INK, 2)
    rrect(d, [28, 22, 68, 58], 8, (30, 30, 34, 255), INK, 2)
    d.rectangle([16, 60, 24, 70], fill=INK)
    d.rectangle([72, 60, 80, 70], fill=INK)
    for x0, y0 in [(14, 18), (74, 18), (14, 102), (74, 102)]:
        rrect(d, [x0, y0, x0 + 10, y0 + 24], 3, INK, INK, 2)
    circle(d, 32, 120, 6, (220, 220, 200, 255), INK, 2)
    circle(d, 64, 120, 6, (220, 220, 200, 255), INK, 2)
    save(img, "parked.png")


def coin():
    # Gold coin with a star cut.
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: gd.ellipse([14, 14, 82, 82],
                                     fill=(0, 0, 0, 60)))
    d = ImageDraw.Draw(img)
    circle(d, 48, 48, 32, GOLD, INK, 3)
    circle(d, 48, 48, 24, (250, 214, 110, 255), INK, 2)
    cx, cy, r1, r2 = 48, 48, 16, 7
    pts = []
    for i in range(10):
        r = r1 if i % 2 == 0 else r2
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, fill=AMBER_D, outline=INK)
    save(img, "coin.png")


def lugnut():
    # Golden lug nut: hex nut with a hole.
    S = 96
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: gd.ellipse([14, 14, 82, 82],
                                     fill=(0, 0, 0, 60)))
    d = ImageDraw.Draw(img)
    pts = []
    for i in range(6):
        a = -math.pi / 2 + i * math.pi / 3
        pts.append((48 + 32 * math.cos(a), 48 + 32 * math.sin(a)))
    d.polygon(pts, fill=GOLD, outline=INK)
    pts = []
    for i in range(6):
        a = -math.pi / 2 + i * math.pi / 3
        pts.append((48 + 22 * math.cos(a), 48 + 22 * math.sin(a)))
    d.polygon(pts, fill=AMBER_D, outline=INK)
    circle(d, 48, 48, 11, INK)
    circle(d, 48, 48, 7, CONCRETE_D)
    save(img, "lugnut.png")


def oil():
    # Dark oil slick with a rainbow sheen edge.
    W, H = 200, 120
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: [
        gd.ellipse([20, 20, 180, 100], fill=(20, 18, 24, 200)),
        gd.ellipse([40, 34, 160, 86], fill=(52, 44, 60, 200)),
        gd.arc([50, 40, 150, 80], 200, 340,
               fill=(120, 90, 160, 160), width=4),
        gd.arc([60, 48, 140, 74], 20, 160,
               fill=(90, 140, 160, 160), width=3),
    ])
    save(img, "oil.png")


def water():
    # Burst-tank water pool with reflections and ripples.
    W, H = 220, 140
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: [
        gd.ellipse([10, 14, 210, 126], fill=(38, 96, 150, 210)),
        gd.ellipse([30, 30, 190, 110], fill=(66, 140, 200, 210)),
        gd.ellipse([60, 46, 160, 94], fill=(110, 180, 220, 190)),
    ])
    d = ImageDraw.Draw(img)
    # Reflection streaks (amber ceiling lights on the water).
    for x in (70, 110, 150):
        d.line([(x, 50), (x + 14, 88)], fill=(255, 200, 110, 255), width=5)
    # Ripple rings.
    for r in (18, 30):
        d.ellipse([110 - r, 70 - r // 2, 110 + r, 70 + r // 2],
                  outline=(220, 240, 250, 255), width=2)
    save(img, "water.png")


def sign():
    # RUMOR sign: amber board on two posts, glowing edge.
    W, H = 180, 120
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([30, 70, 38, 118], fill=INK)
    d.rectangle([142, 70, 150, 118], fill=INK)
    blend(img, lambda gd: gd.rounded_rectangle(
        [6, 6, 174, 82], radius=10, fill=(255, 176, 66, 90)))
    d = ImageDraw.Draw(img)
    rrect(d, [10, 10, 170, 78], 10, AMBER, INK, 3)
    d.text((90, 44), "RUMOR", font=ImageFont.truetype(FONT, 30),
           fill=INK, anchor="mm")
    save(img, "sign.png")


def barrier():
    # Striped barrier blocking a closed rumor ramp.
    W, H = 200, 64
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([16, 44, 24, 62], fill=INK)
    d.rectangle([176, 44, 184, 62], fill=INK)
    for i in range(8):
        x0 = 10 + i * 22
        col = RED if i % 2 == 0 else WHITE
        d.polygon([(x0, 12), (x0 + 22, 12), (x0 + 12, 42),
                   (x0 - 10, 42)], fill=col)
    d.rectangle([10, 12, 190, 42], outline=INK, width=3)
    save(img, "barrier.png")


def star():
    img = Image.new("RGBA", (72, 72), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy, r1, r2 = 36, 36, 32, 13
    pts = []
    for i in range(10):
        r = r1 if i % 2 == 0 else r2
        a = -math.pi / 2 + i * math.pi / 5
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    d.polygon(pts, fill=GOLD, outline=INK)
    save(img, "star.png")


def lock():
    img = Image.new("RGBA", (40, 52), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.arc([10, 4, 30, 26], 180, 360, fill=CREAM, width=5)
    rrect(d, [6, 22, 34, 48], 5, CREAM, INK, 2)
    circle(d, 20, 33, 4, INK)
    d.rectangle([18, 33, 22, 42], fill=INK)
    save(img, "lock.png")


def particle():
    img = Image.new("RGBA", (20, 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    circle(d, 10, 10, 8, CREAM)
    circle(d, 10, 10, 4, GOLD)
    save(img, "particle.png")


def dust():
    img = Image.new("RGBA", (36, 36), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: [
        gd.ellipse([18 - r, 18 - r, 18 + r, 18 + r],
                   fill=(200, 190, 170, int(110 * (1 - r / 17))))
        for r in range(17, 0, -1)])
    save(img, "dust.png")


def speedline():
    img = Image.new("RGBA", (12, 120), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    blend(img, lambda gd: gd.rectangle([4, 0, 8, 120],
                                       fill=(255, 255, 255, 140)))
    save(img, "speedline.png")


def exit_banner():
    # Chequered exit banner across the ramp at the floor end.
    W, H = 864, 64
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    sq = 32
    for x in range(0, W, sq):
        for y in range(0, H, sq):
            col = INK if ((x + y) // sq) % 2 == 0 else CREAM
            d.rectangle([x, y, x + sq, y + sq], fill=col)
    d.rectangle([0, 0, W, H], outline=AMBER, width=4)
    d.text((W // 2, H // 2), "EXIT", font=ImageFont.truetype(FONT, 40),
           fill=AMBER, stroke_width=4, stroke_fill=INK, anchor="mm")
    save(img, "exit.png")


if __name__ == "__main__":
    background()
    floor_tile()
    title()
    car()
    brake()
    pillar()
    parked()
    coin()
    lugnut()
    oil()
    water()
    sign()
    barrier()
    star()
    lock()
    particle()
    dust()
    speedline()
    exit_banner()
    print("art done")
