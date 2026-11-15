"""
The vision service's own logic, kept apart from the engines so it can be tested without models:
decoding the photo, putting the text reader's pieces back into lines, and the fingerprint's shape.

Nothing here keeps a photo: images are decoded in memory and dropped when the request ends.
"""
from __future__ import annotations

import base64
import binascii
import io
import math
import re
from dataclasses import dataclass, field

from PIL import Image, ImageOps

# About 4.5 MB of photo, as the edge function accepts.
MAX_BASE64 = 6_000_000
# Longer sides are scaled down first: enough for a phone photo of a list, and fast on a CPU.
MAX_SIDE = 1600

# English is the goal (other scripts are a later upgrade): the reader's model also knows Chinese
# characters, which on a handwritten Indian list are always misreadings, so they count as unread.
_KEEP = re.compile(r"[^A-Za-z0-9 .,:;/&'()%+\-x×@#₹*]")


class BadImage(ValueError):
    """The photo could not be read as an image."""


def decode_image(data: str) -> Image.Image:
    """Base64 (with or without a data: prefix) to an upright RGB image, scaled down when large."""
    if not isinstance(data, str) or not data:
        raise BadImage("no image")
    data = re.sub(r"^data:[^,]*,", "", data)
    if len(data) > MAX_BASE64:
        raise BadImage("the photo is too large")
    try:
        raw = base64.b64decode(data, validate=False)
        img = Image.open(io.BytesIO(raw))
        img.load()
    except (binascii.Error, OSError, ValueError) as e:
        raise BadImage(f"not an image ({e})") from e
    # Phone photos carry their rotation in EXIF.
    img = ImageOps.exif_transpose(img).convert("RGB")
    if max(img.size) > MAX_SIDE:
        scale = MAX_SIDE / max(img.size)
        img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    return img


@dataclass
class Piece:
    """One box the reader found: its corners (pixels), the text and how sure it is (0-1)."""

    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    confidence: float

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2

    @property
    def h(self) -> float:
        return max(1.0, self.y1 - self.y0)

    @property
    def w(self) -> float:
        return max(1.0, self.x1 - self.x0)


@dataclass
class Line:
    pieces: list[Piece] = field(default_factory=list)

    def box(self) -> tuple[float, float, float, float]:
        return (min(p.x0 for p in self.pieces), min(p.y0 for p in self.pieces), max(p.x1 for p in self.pieces), max(p.y1 for p in self.pieces))


def clean_text(text: str) -> str:
    """The text as the reader gave it, without characters of other scripts."""
    return re.sub(r"\s+", " ", _KEEP.sub("", text or "")).strip()


def piece_from_engine(item) -> Piece:
    """RapidOCR's result item: [[4 corner points], text, score]."""
    points, text, score = item[0], item[1], item[2]
    xs = [float(p[0]) for p in points]
    ys = [float(p[1]) for p in points]
    raw = str(text or "")
    cleaned = clean_text(raw)
    conf = float(score or 0.0)
    # Characters of other scripts were misread: the part they cover counts as unread.
    if raw.strip() and len(cleaned.replace(" ", "")) < len(raw.replace(" ", "")):
        conf = conf * (len(cleaned.replace(" ", "")) / max(1, len(raw.replace(" ", ""))))
    return Piece(min(xs), min(ys), max(xs), max(ys), cleaned, max(0.0, min(1.0, conf)))


def group_lines(pieces: list[Piece]) -> list[Line]:
    """
    Pieces on the same written line become one line (a list's item and its quantity are often read
    as separate boxes), top to bottom, each left to right.
    """
    lines: list[Line] = []
    for p in sorted(pieces, key=lambda p: (p.cy, p.x0)):
        best = None
        for line in lines:
            y0 = min(q.y0 for q in line.pieces)
            y1 = max(q.y1 for q in line.pieces)
            overlap = min(y1, p.y1) - max(y0, p.y0)
            # Same line when most of the shorter box overlaps it vertically.
            if overlap > 0.5 * min(p.h, y1 - y0):
                best = line
                break
        if best is None:
            lines.append(Line([p]))
        else:
            best.pieces.append(p)
    for line in lines:
        line.pieces.sort(key=lambda q: q.x0)
    lines.sort(key=lambda line: (min(q.y0 for q in line.pieces), min(q.x0 for q in line.pieces)))
    return lines


def line_json(line: Line, width: int, height: int) -> dict:
    """A line as the edge function reads it: box as fractions of the photo (x, y, w, h), text, confidence."""
    x0, y0, x1, y1 = line.box()
    text = " ".join(p.text for p in line.pieces if p.text)
    # How sure, over the whole line: each piece by its width, so an unread word pulls it down.
    total = sum(p.w for p in line.pieces)
    conf = sum(p.confidence * p.w for p in line.pieces) / total if total else 0.0
    r = lambda v: round(v, 4)  # noqa: E731
    return {
        "box": [r(x0 / width), r(y0 / height), r((x1 - x0) / width), r((y1 - y0) / height)],
        "text": text,
        "confidence": round(conf, 3),
        "words": [{"box": [r(p.x0 / width), r(p.y0 / height), r(p.w / width), r(p.h / height)], "text": p.text, "confidence": round(p.confidence, 3)} for p in line.pieces],
    }


def read_result(items, width: int, height: int, max_lines: int = 80) -> list[dict]:
    """The reader's raw result to lines."""
    pieces = [piece_from_engine(i) for i in (items or [])]
    return [line_json(line, width, height) for line in group_lines(pieces)[:max_lines]]


def unit_vector(values) -> list[float]:
    """The fingerprint at length 1, so the database's cosine similarity is a plain dot product."""
    v = [float(x) for x in values]
    if not v or any(math.isnan(x) or math.isinf(x) for x in v):
        raise ValueError("bad fingerprint")
    n = math.sqrt(sum(x * x for x in v))
    if n == 0:
        raise ValueError("empty fingerprint")
    return [round(x / n, 6) for x in v]
