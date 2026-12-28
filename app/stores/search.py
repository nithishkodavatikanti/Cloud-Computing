"""Fuzzy product search in Elasticsearch (OpenSearch on AWS: same REST API).

PostgreSQL stays the source of truth. The index holds only the text fields;
search returns product ids, and the caller reads the rows (with live stock)
from PostgreSQL. If the search store is off or down, ``search`` returns None
and the caller falls back to SQL ``LIKE``.
"""

from __future__ import annotations

import json
from typing import Any

import httpx

from ..config import settings
from .breaker import Breaker

breaker = Breaker("search")
_client: httpx.Client | None = None

MAPPING = {
    "settings": {
        "number_of_shards": 1,
        "number_of_replicas": 0,
        "analysis": {"normalizer": {"lower": {"type": "custom", "filter": ["lowercase"]}}},
    },
    "mappings": {
        "properties": {
            "name": {"type": "text", "fields": {"sort": {"type": "keyword", "normalizer": "lower"}}},
            "description": {"type": "text"},
            "category": {"type": "keyword", "normalizer": "lower", "fields": {"text": {"type": "text"}}},
            "price": {"type": "float"},
            "featured": {"type": "boolean"},
        }
    },
}

SORTS = {
    "featured": [{"featured": "desc"}, "_score"],
    "price-asc": [{"price": "asc"}],
    "price-desc": [{"price": "desc"}],
    "name-asc": [{"name.sort": "asc"}],
}


def enabled() -> bool:
    return bool(settings.search_url)


def _http() -> httpx.Client:
    global _client
    if _client is None:
        _client = httpx.Client(base_url=settings.search_url.rstrip("/"), timeout=settings.store_timeout_seconds)
    return _client


def _url(suffix: str = "") -> str:
    return f"/{settings.search_index}{suffix}"


def doc(product: Any) -> dict[str, Any]:
    return {
        "name": product.name,
        "description": product.description,
        "category": product.category,
        "price": float(product.price),
        "featured": bool(product.featured),
    }


def search(query: str, category: str, sort: str, page: int, page_size: int) -> tuple[list[int], int] | None:
    """(product ids in order, total hits), or None when the store can't answer."""
    if not enabled():
        return None
    body = {
        "from": (page - 1) * page_size,
        "size": page_size,
        "track_total_hits": True,
        "_source": False,
        "query": {
            "bool": {
                "must": [
                    {
                        "multi_match": {
                            "query": query,
                            "fields": ["name^3", "category.text^2", "description"],
                            "fuzziness": "AUTO",  # "hedphones" still finds headphones
                            "prefix_length": 1,
                        }
                    }
                ],
                "filter": [{"term": {"category": category}}] if category else [],
            }
        },
        "sort": SORTS[sort],
    }

    def run() -> tuple[list[int], int]:
        r = _http().post(_url("/_search"), json=body)
        r.raise_for_status()
        hits = r.json()["hits"]
        return [int(h["_id"]) for h in hits["hits"]], int(hits["total"]["value"])

    return breaker.call("search", run, None)


def upsert(product: Any) -> None:
    if enabled():
        breaker.call(
            "index", lambda: _http().put(_url(f"/_doc/{product.id}"), json=doc(product)).raise_for_status(), None
        )


def remove(*product_ids: int) -> None:
    if not enabled():
        return
    for pid in product_ids:
        breaker.call("delete", lambda pid=pid: _http().delete(_url(f"/_doc/{pid}")), None)


def rebuild(products: list[Any]) -> bool:
    """Drop and refill the index from PostgreSQL. True if it worked."""
    if not enabled():
        return False

    def run() -> bool:
        http = _http()
        http.delete(_url())  # 404 when missing is fine
        http.put(_url(), json=MAPPING).raise_for_status()
        if products:
            lines = []
            for p in products:
                lines.append(json.dumps({"index": {"_id": str(p.id)}}))
                lines.append(json.dumps(doc(p)))
            r = http.post(
                _url("/_bulk?refresh=true"),
                content="\n".join(lines) + "\n",
                headers={"Content-Type": "application/x-ndjson"},
                timeout=30,
            )
            r.raise_for_status()
            if r.json().get("errors"):
                raise RuntimeError("bulk index had errors")
        return True

    return breaker.call("rebuild", run, False)


def count() -> int | None:
    if not enabled():
        return None

    def run() -> int:
        r = _http().get(_url("/_count"))
        if r.status_code == 404:
            return 0
        r.raise_for_status()
        return int(r.json()["count"])

    return breaker.call("count", run, None)
