"""
RATION's vision service: reads text in photos and makes picture fingerprints, on this computer,
with open-source models only (no paid service, nothing leaves the computer).

  POST /read    { "image": "<base64>" }  -> { width, height, lines: [{ box, text, confidence, words }], engine }
  POST /embed   { "image": "<base64>" }  -> { vector: [512 numbers, length 1], dims, model }
  GET  /health                           -> { ok, reader, embedder, dims }

The text reader is RapidOCR: PaddleOCR's PP-OCR models (detection, angle, recognition) run on
ONNX Runtime, so there is no deep-learning framework in the image. PP-OCR reads printed text very
well and handwriting reasonably, its models are small (about 15 MB, inside the package) and fast on
a CPU. The fingerprint is CLIP ViT-B/32's image half (OpenAI's open model, as an ONNX file through
fastembed): 512 numbers per photo, so photos that look alike are close. Both load once and stay
in memory (about 700 MB together); photos are decoded in memory and never written anywhere.

Settings (environment): VISION_THREADS (CPU threads per model, default 2), VISION_EMBED_MODEL
(default Qdrant/clip-ViT-B-32-vision), VISION_MODELS (where the fingerprint model was saved by the
image build, default /models).
"""
from __future__ import annotations

import os
import threading
from contextlib import asynccontextmanager

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from reading import BadImage, decode_image, read_result, unit_vector

THREADS = int(os.environ.get("VISION_THREADS", "2") or 2)
EMBED_MODEL = os.environ.get("VISION_EMBED_MODEL", "Qdrant/clip-ViT-B-32-vision")
MODELS_DIR = os.environ.get("VISION_MODELS", "/models")
READER_NAME = "RapidOCR (PP-OCRv4)"

@asynccontextmanager
async def lifespan(_app):
    # Both models load in the background as the service starts, so the first customer does not wait.
    if os.environ.get("VISION_WARM", "on") == "on":
        threading.Thread(target=lambda: (reader(), embedder()), daemon=True).start()
    yield


app = FastAPI(title="RATION vision", docs_url=None, redoc_url=None, lifespan=lifespan)

# One request at a time per model: two at once would only share the same CPU threads and double
# the memory for images, on a computer where memory is tight.
_read_lock = threading.Lock()
_embed_lock = threading.Lock()
_reader = None
_embedder = None


def reader():
    global _reader
    if _reader is None:
        from rapidocr_onnxruntime import RapidOCR

        # text_score 0: keep boxes the reader could not read, so the customer sees and types them.
        _reader = RapidOCR(text_score=0.0, intra_op_num_threads=THREADS, inter_op_num_threads=1)
    return _reader


def embedder():
    global _embedder
    if _embedder is None:
        from fastembed import ImageEmbedding

        _embedder = ImageEmbedding(model_name=EMBED_MODEL, cache_dir=MODELS_DIR, threads=THREADS)
    return _embedder


class ImageIn(BaseModel):
    image: str


def _image(body: ImageIn):
    try:
        return decode_image(body.image)
    except BadImage as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@app.get("/health")
def health():
    return {"ok": True, "reader": READER_NAME, "embedder": EMBED_MODEL, "dims": 512, "loaded": {"reader": _reader is not None, "embedder": _embedder is not None}}


@app.post("/read")
def read(body: ImageIn):
    img = _image(body)
    with _read_lock:
        items, _ = reader()(np.asarray(img))
    return {"width": img.width, "height": img.height, "lines": read_result(items, img.width, img.height), "engine": READER_NAME}


@app.post("/embed")
def embed(body: ImageIn):
    img = _image(body)
    with _embed_lock:
        vec = next(iter(embedder().embed([img], batch_size=1)))
    try:
        v = unit_vector(np.asarray(vec).ravel().tolist())
    except ValueError as e:
        raise HTTPException(status_code=500, detail=str(e)) from e
    return {"vector": v, "dims": len(v), "model": EMBED_MODEL}
