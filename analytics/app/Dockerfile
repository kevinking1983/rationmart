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
# The key is mounted read-only from the host. On Windows a shared file looks writable by everyone, and the
# Snowflake connector rightly refuses such a key, so the start copies it to a file only this user can read.
ENV SNOWFLAKE_APP_KEY_PATH=/tmp/app_key.p8
CMD ["sh", "-c", "if [ -f /run/keys/app_key.p8 ]; then install -m 600 /run/keys/app_key.p8 \"$SNOWFLAKE_APP_KEY_PATH\"; fi; exec uvicorn analytics.app.main:app --host 0.0.0.0 --port 8000"]
