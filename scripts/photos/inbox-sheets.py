#!/usr/bin/env python3
"""
Numbered contact sheets of every photo under a folder, for picking which ones show a product.
Each sheet holds 20 photos with their number and file name; index.json maps sheet and number to
the file's path (relative to the folder) and its size. Used by the "Photo inbox" workflow.

    python3 scripts/photos/inbox-sheets.py <photos folder> <out dir>     (needs Pillow; pillow-heif for HEIC)
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

try:
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:
    pass

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
COLS, ROWS, CELL, LABEL = 5, 4, 300, 46
EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".tif", ".tiff", ".heic", ".heif", ".avif", ".jfif"}


def font(size):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    return ImageFont.load_default()


OUT.mkdir(parents=True, exist_ok=True)
files = sorted(p for p in SRC.rglob("*") if p.is_file() and p.suffix.lower() in EXT and "__MACOSX" not in p.parts)
small, big = font(12), font(15)
index, sheet, n, canvas, skipped = [], 0, 0, None, 0
per = COLS * ROWS


def save():
    if canvas is not None:
        canvas.save(OUT / f"sheet-{sheet:03d}.jpg", quality=88)


for f in files:
    try:
        im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
    except Exception:
        skipped += 1
        continue
    if n % per == 0:
        save()
        sheet += 1
        canvas = Image.new("RGB", (COLS * CELL, ROWS * (CELL + LABEL)), "white")
    i = n % per
    x, y = (i % COLS) * CELL, (i // COLS) * (CELL + LABEL)
    w, h = im.size
    thumb = im.copy()
    thumb.thumbnail((CELL - 10, CELL - 10))
    canvas.paste(thumb, (x + (CELL - thumb.width) // 2, y + (CELL - thumb.height) // 2))
    d = ImageDraw.Draw(canvas)
    rel = str(f.relative_to(SRC))
    d.text((x + 5, y + CELL + 2), f"{i + 1}.", fill="black", font=big)
    d.text((x + 30, y + CELL + 4), (rel if len(rel) <= 40 else "…" + rel[-39:]), fill="black", font=small)
    d.text((x + 30, y + CELL + 22), f"{w}x{h}", fill="#666666", font=small)
    d.rectangle([x, y, x + CELL - 1, y + CELL + LABEL - 1], outline="#cccccc")
    index.append({"sheet": sheet, "n": i + 1, "file": rel, "width": w, "height": h})
    n += 1
save()
(OUT / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False))
print(f"{n} photos on {sheet} sheets ({skipped} files could not be read)")
