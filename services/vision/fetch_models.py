"""
Run once while the image is built (vision prepare): saves the fingerprint model into the image and
loads the text reader once, so the service starts without the internet and nothing is downloaded
while customers wait.
"""
import os

import numpy as np
from PIL import Image

from app import EMBED_MODEL, MODELS_DIR, embedder, reader
from reading import unit_vector

os.makedirs(MODELS_DIR, exist_ok=True)
blank = Image.new("RGB", (64, 64), (250, 246, 232))
vec = unit_vector(np.asarray(next(iter(embedder().embed([blank], batch_size=1)))).ravel().tolist())
assert len(vec) == 512, len(vec)
reader()(np.asarray(blank))
print(f"models ready: {EMBED_MODEL} ({len(vec)} numbers) and the text reader")
