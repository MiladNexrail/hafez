"""Draw the app icon (eight-pointed star on deep blue) at the sizes iPhone/Android need."""
import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (28, 40, 66)
GOLD = (216, 173, 98)


def star_points(cx, cy, r_out, r_in, n=8, rot=-math.pi / 2):
    pts = []
    for k in range(2 * n):
        r = r_out if k % 2 == 0 else r_in
        a = rot + k * math.pi / n
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def draw(size):
    s = size * 4  # supersample for smooth edges
    img = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(img)
    c = s / 2
    w = max(2, s // 60)
    # two overlapping squares = classic eight-pointed star outline
    for rot in (0, 45):
        half = s * 0.27
        corners = [(-half, -half), (half, -half), (half, half), (-half, half)]
        a = math.radians(rot)
        pts = [(c + x * math.cos(a) - y * math.sin(a), c + x * math.sin(a) + y * math.cos(a)) for x, y in corners]
        d.polygon(pts, outline=GOLD, width=w)
    d.polygon(star_points(c, c, s * 0.17, s * 0.09), fill=GOLD)
    d.ellipse([c - s * 0.045, c - s * 0.045, c + s * 0.045, c + s * 0.045], fill=BG)
    return img.resize((size, size), Image.LANCZOS)


OUT.mkdir(exist_ok=True)
for n in (180, 192, 512):
    draw(n).save(OUT / f"icon-{n}.png")
print("icons written to", OUT)
