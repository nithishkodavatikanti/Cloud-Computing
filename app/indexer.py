"""Background indexer: keeps the derived stores in line with PostgreSQL.

Runs as its own container (app/indexer.Dockerfile), never inside the web
workers, because the embedding model needs a few hundred MB of memory.

Every INDEXER_INTERVAL_SECONDS it:

1. embeds products whose text changed (or that have no embedding yet) with a
   small local model and stores the vectors in pgvector;
2. rebuilds the search index when its document count differs from the
   number of products (missed updates, a restarted Elasticsearch).

The web app also updates the search index on every product change, so this is
the safety net that makes the stores eventually consistent.
"""

from __future__ import annotations

import hashlib
import logging
import os
import time

from sqlalchemy import select, text

from . import database
from .config import settings
from .logging_config import configure_logging
from .store_routes import rebuild_search
from .stores import search, vectors

MODEL = os.environ.get("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")  # 384 dimensions
INTERVAL = float(os.environ.get("INDEXER_INTERVAL_SECONDS", "30"))

logger = logging.getLogger(settings.app_name)


def _text(p) -> str:
    return f"{p.name}. {p.category}. {p.description}"


def embed_changed(model) -> int:
    with database.session_scope() as session:
        products = list(session.execute(select(database.Product)).scalars())
        known = dict(session.execute(text("SELECT product_id, text_hash FROM product_embeddings")).all())
        todo = []
        for p in products:
            digest = hashlib.sha256(_text(p).encode()).hexdigest()
            if known.get(p.id) != digest:
                todo.append((p.id, _text(p), digest))
    if not todo:
        return 0
    vectors_ = list(model.embed([t for _, t, _ in todo]))
    with database.engine.begin() as conn:
        for (pid, _, digest), vector in zip(todo, vectors_, strict=True):
            conn.execute(
                text(
                    "INSERT INTO product_embeddings (product_id, embedding, text_hash, model) "
                    "VALUES (:pid, CAST(:v AS vector), :h, :m) "
                    "ON CONFLICT (product_id) DO UPDATE SET embedding = EXCLUDED.embedding, "
                    "text_hash = EXCLUDED.text_hash, model = EXCLUDED.model"
                ),
                {"pid": pid, "v": "[" + ",".join(f"{x:.6f}" for x in vector) + "]", "h": digest, "m": MODEL},
            )
    return len(todo)


def sync_search() -> bool:
    if not search.enabled():
        return False
    with database.session_scope() as session:
        n = session.execute(text("SELECT count(*) FROM products")).scalar_one()
    if search.count() == n:
        return False
    search.breaker.reset()
    return rebuild_search()


def main() -> None:
    configure_logging()
    database.init_db()
    model = None
    if vectors.enabled():
        from fastembed import TextEmbedding

        vectors.create_schema()
        model = TextEmbedding(MODEL, cache_dir=os.environ.get("FASTEMBED_CACHE", "/models"))
    logger.info("indexer.started", extra={"model": MODEL if model else None, "search": search.enabled()})
    while True:
        try:
            embedded = embed_changed(model) if model else 0
            rebuilt = sync_search()
            if embedded or rebuilt:
                logger.info("indexer.synced", extra={"embedded": embedded, "search_rebuilt": rebuilt})
        except Exception as exc:  # noqa: BLE001  (keep looping; the next round retries)
            logger.warning("indexer.round_failed", extra={"error": str(exc)[:300]})
        search.breaker.reset()
        time.sleep(INTERVAL)


if __name__ == "__main__":
    main()
