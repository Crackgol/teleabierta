#!/usr/bin/env python3
"""Genera los iconos PNG de la PWA a partir de un dibujo vectorial simple."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

SIZE = 1024
BG_TOP = (20, 26, 38)
BG_BOTTOM = (6, 8, 12)
AMBER = (255, 176, 46)
ORANGE = (255, 90, 60)
PALE = (255, 217, 160)


def gradient(size: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    column = Image.new("RGB", (1, size))
    for y in range(size):
        t = y / (size - 1)
        column.putpixel((0, y), tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3)))
    return column.resize((size, size)).convert("RGBA")


def build() -> Image.Image:
    image = gradient(SIZE, BG_TOP, BG_BOTTOM)

    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse(
        (SIZE * 0.5 - 700, SIZE * 0.5 - 520, SIZE * 0.5 + 700, SIZE * 0.5 + 700),
        fill=(255, 90, 60, 30),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(SIZE // 10))
    image.alpha_composite(glow)

    draw = ImageDraw.Draw(image)
    k = SIZE / 512

    def s(value: float) -> int:
        return int(round(value * k))

    stroke = s(26)

    # Pantalla del televisor
    draw.rounded_rectangle((s(112), s(196), s(400), s(396)), radius=s(50), outline=AMBER, width=stroke)

    # Antenas
    draw.line([(s(190), s(196)), (s(158), s(124))], fill=AMBER, width=stroke)
    draw.line([(s(322), s(196)), (s(354), s(124))], fill=AMBER, width=stroke)

    # Ondas de señal dentro de la pantalla
    wave = s(20)
    draw.arc((s(178), s(216), s(334), s(372)), start=312, end=48, fill=AMBER, width=wave)
    draw.arc((s(178), s(216), s(334), s(372)), start=132, end=228, fill=AMBER, width=wave)

    # Lente / punto de emisión
    draw.ellipse((s(216), s(254), s(296), s(334)), fill=ORANGE)
    draw.ellipse((s(243), s(281), s(269), s(307)), fill=PALE)

    return image


def main() -> None:
    master = build()

    master.resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png", optimize=True)
    master.resize((192, 192), Image.LANCZOS).save(OUT / "icon-192.png", optimize=True)
    master.resize((180, 180), Image.LANCZOS).save(OUT / "apple-touch-icon.png", optimize=True)
    master.resize((512, 512), Image.LANCZOS).save(OUT / "icon-maskable-512.png", optimize=True)

    print("Iconos generados en", OUT)


if __name__ == "__main__":
    main()
