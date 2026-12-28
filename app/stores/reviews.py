"""Product reviews as JSON documents in MongoDB.

A review has a free shape (pros and cons lists, optional title, helpful
votes), so it fits a document store better than a fixed SQL table. One review
per customer and product, enforced by a unique index.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from ..config import settings
from .breaker import Breaker

breaker = Breaker("reviews")
_collection = None


class Unavailable(Exception):
    """MongoDB is off or down."""


class Duplicate(Exception):
    """This customer already reviewed this product."""


def enabled() -> bool:
    return bool(settings.mongo_url)


def _reviews():
    global _collection
    if _collection is None:
        from pymongo import ASCENDING, DESCENDING, MongoClient

        timeout_ms = int(settings.store_timeout_seconds * 1000)
        client = MongoClient(
            settings.mongo_url,
            serverSelectionTimeoutMS=timeout_ms,
            connectTimeoutMS=timeout_ms,
            socketTimeoutMS=timeout_ms * 4,
            retryWrites=False,  # DocumentDB-compatible
        )
        collection = client[settings.mongo_db]["reviews"]
        collection.create_index([("product_id", ASCENDING), ("user_id", ASCENDING)], unique=True)
        collection.create_index([("product_id", ASCENDING), ("created_at", DESCENDING)])
        _collection = collection
    return _collection


def _out(doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(doc["_id"]),
        "productId": doc["product_id"],
        "author": doc.get("author", "Customer"),
        "rating": doc["rating"],
        "title": doc.get("title", ""),
        "body": doc.get("body", ""),
        "pros": doc.get("pros", []),
        "cons": doc.get("cons", []),
        "verifiedPurchase": doc.get("verified", False),
        "createdAt": doc["created_at"].replace(tzinfo=UTC),
    }


def _guard(op: str, fn):
    if not enabled() or breaker.is_open:
        raise Unavailable()
    try:
        result = fn()
    except (Duplicate, Unavailable):
        raise
    except Exception as exc:  # noqa: BLE001
        from pymongo.errors import DuplicateKeyError

        if isinstance(exc, DuplicateKeyError):
            raise Duplicate() from exc
        breaker.trip(op, exc)
        raise Unavailable() from exc
    breaker.call(op, lambda: None, None)  # mark available
    return result


def add(product_id: int, user_id: str, author: str, review: dict[str, Any], verified: bool) -> dict[str, Any]:
    doc = {
        "product_id": product_id,
        "user_id": user_id,
        "author": author,
        "verified": verified,
        "created_at": datetime.now(UTC),
        **review,
    }

    def run():
        doc["_id"] = _reviews().insert_one(doc).inserted_id
        return _out(doc)

    return _guard("insert", run)


def latest(product_id: int, limit: int = 20) -> list[dict[str, Any]]:
    return _guard(
        "find",
        lambda: [_out(d) for d in _reviews().find({"product_id": product_id}).sort("created_at", -1).limit(limit)],
    )


def summary(product_id: int) -> tuple[int, int]:
    """(count, sum of ratings) straight from MongoDB, to rebuild the Redis summary."""

    def run():
        rows = list(
            _reviews().aggregate(
                [
                    {"$match": {"product_id": product_id}},
                    {"$group": {"_id": None, "n": {"$sum": 1}, "total": {"$sum": "$rating"}}},
                ]
            )
        )
        return (rows[0]["n"], rows[0]["total"]) if rows else (0, 0)

    return _guard("aggregate", run)


def delete_for_products(*product_ids: int) -> None:
    if enabled():
        breaker.call("delete", lambda: _reviews().delete_many({"product_id": {"$in": list(product_ids)}}), None)
