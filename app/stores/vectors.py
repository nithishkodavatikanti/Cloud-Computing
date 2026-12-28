"""Product embeddings in PostgreSQL with pgvector, for "similar products".

The ``indexer`` service (indexer/indexer.py) turns each product's text into a
384-number embedding with a small local model and stores it here. Similar
products are its nearest neighbours by cosine distance (``<=>``), served by an
HNSW index. Keeping vectors next to the products means no extra cluster, and
a join gives live stock in the same query.

When pgvector is off, or a product has no embedding yet, the caller falls
back to featured products from the same category.
"""

from __future__ import annotations

from sqlalchemy import text

from .. import database
from ..config import settings
from .breaker import Breaker

breaker = Breaker("vectors")
DIMENSIONS = 384

SCHEMA = [
    "CREATE EXTENSION IF NOT EXISTS vector",
    f"CREATE TABLE IF NOT EXISTS product_embeddings ("
    f"product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, "
    f"embedding vector({DIMENSIONS}) NOT NULL, text_hash VARCHAR(64) NOT NULL, model VARCHAR(100) NOT NULL)",
    "CREATE INDEX IF NOT EXISTS ix_product_embeddings_hnsw ON product_embeddings "
    "USING hnsw (embedding vector_cosine_ops)",
]


def enabled() -> bool:
    return settings.vectors_enabled and database.engine.dialect.name == "postgresql"


def create_schema() -> None:
    if not enabled():
        return

    def run():
        with database.engine.begin() as conn:
            for statement in SCHEMA:
                conn.execute(text(statement))

    breaker.call("schema", run, None)


def similar(product_id: int, limit: int) -> list[int] | None:
    """Ids of the nearest products, or None when there is nothing to compare."""
    if not enabled():
        return None

    def run():
        with database.engine.connect() as conn:
            rows = conn.execute(
                text(
                    "SELECT e.product_id FROM product_embeddings e, "
                    "(SELECT embedding FROM product_embeddings WHERE product_id = :pid) me "
                    "WHERE e.product_id <> :pid ORDER BY e.embedding <=> me.embedding LIMIT :n"
                ),
                {"pid": product_id, "n": limit},
            ).all()
        return [r[0] for r in rows] or None

    return breaker.call("similar", run, None)
