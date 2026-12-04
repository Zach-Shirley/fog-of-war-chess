"""Renders the app icons (public/icon-512.png, apple-touch-icon.png, favicon.png) from the
ivory king sprite on a crimson pool of light. Run: python scripts/make-icons.py (needs Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024

def background():
    img = Image.new("RGB", (SIZE, SIZE), (10, 6, 7))
    glow = Image.new("L", (SIZE, SIZE), 0)
    d = ImageDraw.Draw(glow)
    for i in range(60):
        r = int(SIZE * 0.72 * (1 - i / 60))
        d.ellipse((SIZE // 2 - r, int(SIZE * 0.44) - r, SIZE // 2 + r, int(SIZE * 0.44) + r), fill=int(255 * (i / 60) ** 1.6))
    glow = glow.filter(ImageFilter.GaussianBlur(40))
    crimson = Image.new("RGB", (SIZE, SIZE), (217, 43, 58))
    deep = Image.new("RGB", (SIZE, SIZE), (70, 10, 18))
    base = Image.composite(deep, img, glow.point(lambda v: min(255, v * 2)))
    return Image.composite(crimson, base, glow.point(lambda v: max(0, v - 120) * 2))

def main():
    bg = background()
    king = Image.open(ROOT / "src/assets/pieces/king-white.webp").convert("RGBA")
    box = king.getbbox()
    king = king.crop(box)
    scale = SIZE * 0.70 / king.height
    king = king.resize((int(king.width * scale), int(king.height * scale)), Image.LANCZOS)
    shadow = Image.new("RGBA", bg.size, (0, 0, 0, 0))
    x = (SIZE - king.width) // 2
    y = int(SIZE * 0.86) - king.height
    sh = Image.new("RGBA", king.size, (0, 0, 0, 170))
    shadow.paste(sh, (x + 10, y + 24), king)
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    out = bg.convert("RGBA")
    out.alpha_composite(shadow)
    out.alpha_composite(king, (x, y))
    out = out.convert("RGB")
    out.resize((512, 512), Image.LANCZOS).save(ROOT / "public/icon-512.png")
    out.resize((180, 180), Image.LANCZOS).save(ROOT / "public/apple-touch-icon.png")
    out.resize((64, 64), Image.LANCZOS).save(ROOT / "public/favicon.png")

main()
