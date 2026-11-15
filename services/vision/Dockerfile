# RATION's vision service (reading text in photos, picture fingerprints), CPU only.
# Built on the owner's computer by: npm run prod -- vision prepare  (scripts/system/vision.mjs)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 VISION_MODELS=/models VISION_THREADS=2
WORKDIR /app

COPY requirements.txt .
# The text reader asks for the full OpenCV, which needs desktop libraries a server has no use for:
# the headless build of the same version replaces it.
RUN pip install -r requirements.txt \
 && pip uninstall -y opencv-python \
 && pip install opencv-python-headless==4.11.0.86

COPY reading.py app.py fetch_models.py ./
# The models are fetched now, into the image; at run time nothing is downloaded.
RUN python fetch_models.py
ENV HF_HUB_OFFLINE=1

# A plain user: the service needs no rights in the container.
RUN useradd --create-home vision && chown -R vision /models
USER vision
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
