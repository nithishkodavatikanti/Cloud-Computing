# syntax=docker/dockerfile:1
# Background indexer (app/indexer.py): embeddings into pgvector, search index sync.
# Separate image so the web app stays small; the model is baked in at build time.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    FASTEMBED_CACHE=/models

WORKDIR /srv
COPY requirements.txt .
RUN pip install -r requirements.txt fastembed==0.10.0 \
 && python -c "from fastembed import TextEmbedding; TextEmbedding('BAAI/bge-small-en-v1.5', cache_dir='/models')"

COPY . /srv/app
RUN useradd --create-home --uid 10001 appuser && chown -R appuser:appuser /srv /models
USER appuser

CMD ["python", "-m", "app.indexer"]
