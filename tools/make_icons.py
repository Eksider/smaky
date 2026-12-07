"""Draw the app icons (home screen, browser tab) from the brand mark: a rose-gold ring with a pearl stone.

Usage:
    python -I tools/make_icons.py

Writes icons/icon-192.png, icon-512.png, icon-maskable-512.png (motif inside the safe zone,
for Android's round and squircle masks), apple-touch-icon.png (180) and icon.svg (tab icon).
"""
from pathlib import Path

from PIL import Image, ImageDraw

BG, GLOW, RING, STONE = (29, 12, 21), (74, 25, 49), (236, 185, 159), (247, 239, 234)
OUT = Path(__file__).resolve().parent.parent / 'icons'


def mark(size, fill):
    """The brand mark (32-unit grid, as in index.html) drawn so it is `fill` of the icon's height."""
    k = 4  # draw big, shrink: smooth edges
    S = size * k
    im = Image.new('RGB', (S, S), BG)
    glow = Image.radial_gradient('L').resize((S, S)).point(lambda v: max(0, 255 - v * 1.6))
    im.paste(Image.new('RGB', (S, S), GLOW), (0, 0), glow)
    d = ImageDraw.Draw(im)
    top, bottom = 5.0, 28.0 + 1.2  # mark spans y 5..29.2 and x 6.3..25.7 on the 32 grid
    u = S * fill / (bottom - top)
    ox, oy = S / 2 - 16 * u, S / 2 - (top + bottom) / 2 * u
    P = lambda x, y: (ox + x * u, oy + y * u)
    r, w = 8.5 * u, 2.4 * u
    cx, cy = P(16, 19.5)
    d.ellipse([cx - r - w / 2, cy - r - w / 2, cx + r + w / 2, cy + r + w / 2], fill=RING)
    d.ellipse([cx - r + w / 2, cy - r + w / 2, cx + r - w / 2, cy + r - w / 2], fill=BG)
    # the inner disc above is flat; put the glow back inside the ring
    inner = Image.new('L', (S, S), 0)
    ImageDraw.Draw(inner).ellipse([cx - r + w / 2, cy - r + w / 2, cx + r - w / 2, cy + r - w / 2], fill=255)
    base = Image.new('RGB', (S, S), BG)
    base.paste(Image.new('RGB', (S, S), GLOW), (0, 0), glow)
    im.paste(base, (0, 0), inner)
    d = ImageDraw.Draw(im)
    d.polygon([P(11.5, 8.2), P(13.6, 5), P(18.4, 5), P(20.5, 8.2), P(16, 12.6)], fill=STONE)
    return im.resize((size, size), Image.LANCZOS)


SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1d0c15"/><circle cx="16" cy="19" r="7.6" fill="none" stroke="#ecb99f" stroke-width="2.4"/><path d="M11.9 8.6L13.8 5.7h4.4l1.9 2.9L16 12.6z" fill="#f7efea"/></svg>
'''


def main():
    OUT.mkdir(exist_ok=True)
    mark(192, .66).save(OUT / 'icon-192.png', optimize=True)
    mark(512, .66).save(OUT / 'icon-512.png', optimize=True)
    mark(512, .5).save(OUT / 'icon-maskable-512.png', optimize=True)
    mark(180, .62).save(OUT / 'apple-touch-icon.png', optimize=True)
    (OUT / 'icon.svg').write_text(SVG, 'utf-8')
    print('icons ->', OUT)


if __name__ == '__main__':
    main()
