# The warehouse API as a small container. Build from the repo root:
#   docker build -f analytics/app/Dockerfile -t rationmart-warehouse-api .
FROM python:3.11-slim
WORKDIR /srv
COPY analytics/app/requirements-serve.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY analytics/app/__init__.py analytics/app/main.py /srv/analytics/app/
RUN useradd --system --uid 10001 api
USER api
EXPOSE 8000
CMD ["uvicorn", "analytics.app.main:app", "--host", "0.0.0.0", "--port", "8000"]
