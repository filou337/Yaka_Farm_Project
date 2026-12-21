"""Convertit une photo au style « riso botanique olive » (Inspirations/style-riso-botanique.json).

Trame granuleuse par diffusion d'erreur, 4 encres olive, rehaut crème sur un seul sujet (le végétal).
Usage : backend/.venv/bin/python frontend/scripts/riso.py photo.jpeg sortie.webp
"""

import sys

from PIL import Image, ImageEnhance, ImageOps

INKS = ["#262415", "#3C3926", "#686441", "#A39E67"]  # du plus sombre au papier
CREAM = (0xE3, 0xE1, 0xBA)


def rgb(h: str) -> tuple[int, int, int]:
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def riso(src: str, out: str, scale: int = 2) -> None:
    photo = Image.open(src).convert("RGB")
    photo = photo.resize((photo.width * scale, photo.height * scale), Image.LANCZOS)
    gray = ImageEnhance.Contrast(ImageOps.autocontrast(photo.convert("L"), cutoff=2)).enhance(1.35)
    gray = gray.point(lambda v: round(255 * (v / 255) ** 0.6))  # éclaircit : le papier doit dominer (~60 %)

    # Trame en gris puis recoloration : tramer directement vers les olives fausserait les valeurs.
    levels = [round(i * 255 / (len(INKS) - 1)) for i in range(len(INKS))]  # niveaux étalés : plus de détail
    pal = Image.new("P", (1, 1))
    pal.putpalette([v for lv in levels for v in (lv, lv, lv)] + [0] * 3 * (256 - len(levels)))
    dithered = gray.convert("RGB").quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG)
    dithered.putpalette([c for h in INKS for c in rgb(h)] + [0] * 3 * (256 - len(INKS)))
    result = dithered.convert("RGB")

    # Rehaut crème : seulement les points clairs du feuillage vert (un seul sujet éclairé).
    px, src_px, g_px = result.load(), photo.load(), gray.load()
    for y in range(result.height):
        for x in range(result.width):
            r, g, b = src_px[x, y]
            if g > r * 1.15 and g > b * 1.25 and g_px[x, y] > 165 and (x * 7 + y * 13) % 3:  # % 3 : grain, pas d'aplat
                px[x, y] = CREAM
    result.save(out, "WEBP", lossless=True, method=6)


if __name__ == "__main__":
    riso(sys.argv[1], sys.argv[2])
