#!/usr/bin/env python3
"""
Contact sheets of the photo finder's candidates: one row per product, its candidates (A to H,
or up to L when the finder was asked for more) side by side, four products per sheet. index.json maps sheet, row and letter to the product and
the candidate's url, credit and licence, so the chosen ones can be recorded.

    python3 scripts/photos/candidate-sheets.py photo-finder/candidates.json <out dir>     (needs Pillow)
"""
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CANDIDATES, OUT = Path(sys.argv[1]), Path(sys.argv[2])
UA = "RATION-catalog/1.0 (https://github.com/kevinking1983/sunproj; photo finder contact sheets)"
ROWS, CELL, LABEL = 4, 240, 40
LETTERS = "ABCDEFGHIJKL"


def font(size):
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    return ImageFont.load_default()


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return Image.open(BytesIO(r.read())).convert("RGB")


def fetch_thumb(c):
    """The candidate's thumbnail at cell size, or None when it cannot be loaded. Openverse's
    thumbnail service refuses bursts, so it is tried twice, then the photo itself."""
    for i, url in enumerate([c.get("thumb"), c.get("thumb"), c["url"]]):
        if not url:
            continue
        try:
            im = fetch(url)
            im.thumbnail((CELL - 8, CELL - 8))
            return im
        except Exception:
            time.sleep(2 + 3 * i)
    return None


OUT.mkdir(parents=True, exist_ok=True)
data = json.loads(CANDIDATES.read_text())
names = json.loads((CANDIDATES.parent / "names.json").read_text()) if (CANDIDATES.parent / "names.json").exists() else {}
rows = [(slug, c) for slug, c in data.items() if c]
COLS = max([8] + [min(len(c), len(LETTERS)) for _, c in rows])
# Download every thumbnail first, eight at a time (one at a time took over an hour).
wanted = [c for _, cands in rows for c in cands[:COLS]]
with ThreadPoolExecutor(max_workers=8) as pool:
    thumbs = dict(zip((c["url"] for c in wanted), pool.map(fetch_thumb, wanted)))
small, big = font(11), font(14)
index, sheet = [], 0
for start in range(0, len(rows), ROWS):
    sheet += 1
    canvas = Image.new("RGB", (COLS * CELL, ROWS * (CELL + LABEL + 22)), "white")
    d = ImageDraw.Draw(canvas)
    for r, (slug, cands) in enumerate(rows[start:start + ROWS]):
        y0 = r * (CELL + LABEL + 22)
        d.rectangle([0, y0, COLS * CELL, y0 + 20], fill="#1f4e3d")
        d.text((6, y0 + 3), f"Row {r + 1}: {names.get(slug, slug)}  ({slug})", fill="white", font=big)
        for k, c in enumerate(cands[:COLS]):
            x, y = k * CELL, y0 + 22
            im = thumbs.get(c["url"])
            if im is not None:
                canvas.paste(im, (x + (CELL - im.width) // 2, y + (CELL - im.height) // 2))
            else:
                d.text((x + 10, y + CELL // 2), "could not load", fill="red", font=small)
            d.text((x + 4, y + CELL + 2), f"{LETTERS[k]}. {c['source']}", fill="black", font=big)
            d.text((x + 4, y + CELL + 20), (c.get("license") or "")[:38], fill="#666666", font=small)
            d.rectangle([x, y, x + CELL - 1, y + CELL + LABEL - 1], outline="#cccccc")
            index.append({"sheet": sheet, "row": r + 1, "letter": LETTERS[k], "slug": slug, **{f: c.get(f) for f in ("url", "credit", "license", "page", "source")}})
    canvas.save(OUT / f"sheet-{sheet:03d}.jpg", quality=86)
(OUT / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False))
print(f"{len(rows)} products on {sheet} sheets, {len(index)} photos")
