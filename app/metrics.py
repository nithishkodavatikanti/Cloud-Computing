"""Prometheus metrics registry and helpers.

Exposes HTTP request count, latency histograms (with P50/P95/P99 via
histogram_quantile), in-progress requests, and dependency availability
gauges for Postgres and Redis.
"""

from __future__ import annotations

import os

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
    multiprocess,
)

# uvicorn runs several worker processes. Without this, every scrape reads ONE
# random worker and the numbers are a fraction of the real traffic. With
# PROMETHEUS_MULTIPROC_DIR set (Dockerfile), workers write their values to
# shared files and /metrics adds them up.
MULTIPROCESS = bool(os.environ.get("PROMETHEUS_MULTIPROC_DIR"))

REGISTRY: CollectorRegistry = CollectorRegistry()

REQUEST_COUNT = Counter(
    "http_requests_total",
    "Total HTTP requests by method, path and status code.",
    labelnames=("method", "path", "status"),
    registry=REGISTRY,
)

REQUEST_LATENCY = Histogram(
    "http_request_duration_seconds",
    "HTTP request latency in seconds.",
    labelnames=("method", "path"),
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
    registry=REGISTRY,
)

IN_PROGRESS = Gauge(
    "http_requests_in_progress",
    "In-progress HTTP requests.",
    multiprocess_mode="livesum",  # summed over running workers
    registry=REGISTRY,
)

DB_AVAILABLE = Gauge(
    "app_database_available",
    "1 if the database is reachable, 0 otherwise.",
    multiprocess_mode="mostrecent",
    registry=REGISTRY,
)

REDIS_AVAILABLE = Gauge(
    "app_redis_available",
    "1 if Redis is reachable, 0 otherwise.",
    multiprocess_mode="mostrecent",
    registry=REGISTRY,
)

CACHE_HITS = Counter(
    "app_cache_hits_total",
    "Cache hits.",
    registry=REGISTRY,
)

CACHE_MISSES = Counter(
    "app_cache_misses_total",
    "Cache misses.",
    registry=REGISTRY,
)

STOCK_GATE = Counter(
    "app_stock_gate_total",
    "Order attempts at the Redis stock gate: reserved, sold_out (answered without the DB), "
    "rate_limited or bypass (Redis down).",
    labelnames=("result",),
    registry=REGISTRY,
)

ORDER_GUARD = Counter(
    "app_order_guard_total",
    "Orders stopped or answered early: replayed (same Idempotency-Key), rate_limited, over_limit.",
    labelnames=("result",),
    registry=REGISTRY,
)

STORE_AVAILABLE = Gauge(
    "app_store_available",
    "1 if an optional store (search, reviews, events, vectors) answered its last call, 0 if it failed.",
    labelnames=("store",),
    multiprocess_mode="mostrecent",
    registry=REGISTRY,
)

STORE_ERRORS = Counter(
    "app_store_errors_total",
    "Failed calls to optional stores; each one opens that store's circuit breaker.",
    labelnames=("store", "op"),
    registry=REGISTRY,
)

EVENTS = Counter(
    "app_events_total",
    "Product events by result: written (Cassandra) or dropped (store down).",
    labelnames=("result",),
    registry=REGISTRY,
)

CLOUD_EVENTS = Counter(
    "app_cloud_events_total",
    "Business events published to Amazon EventBridge, by type and result (sent or failed).",
    labelnames=("type", "result"),
    registry=REGISTRY,
)

# Start the flash-sale series at 0, so dashboards can count exactly from the
# first sale instead of from whenever a series first appeared.
for _status in ("200", "201", "409", "429", "500"):
    REQUEST_COUNT.labels(method="POST", path="/orders", status=_status)
for _result in ("reserved", "sold_out", "rate_limited", "bypass"):
    STOCK_GATE.labels(result=_result)
for _result in ("written", "dropped"):
    EVENTS.labels(result=_result)
for _result in ("replayed", "rate_limited", "over_limit"):
    ORDER_GUARD.labels(result=_result)


def metrics_response() -> tuple[bytes, str]:
    """Return (body, content_type) for the /metrics endpoint."""
    if MULTIPROCESS:
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)
        return generate_latest(registry), CONTENT_TYPE_LATEST
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST
