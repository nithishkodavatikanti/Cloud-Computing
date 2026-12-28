"""FastAPI application entrypoint.

Endpoints:
  GET  /health            Liveness probe (always 200 while process is alive).
  GET  /ready             Readiness probe (checks DB + Redis).
  GET  /metrics           Prometheus metrics.
  GET  /products          Product listing with search/category/sort (Redis-cached).
  *    /products...       Admin create/update/delete/restock (product_routes.py).
  *    /orders...         Customer and admin orders (order_routes.py).
  GET  /products/{id}     Product details (Redis-cached).
  POST /admin/seed        Re-seed demo products (dev only).

Reliability features:
  * Request correlation IDs (X-Request-ID) propagated to logs.
  * Prometheus metrics for every request.
  * Redis fallback to degraded DB-only mode.
  * Optional latency/failure injection for incident simulation.
  * Graceful shutdown with a configurable drain timeout.
"""

from __future__ import annotations

import json
import signal
import threading
import time
import uuid
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Path, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, or_, select

from . import cache, database, metrics, stock_gate, store_routes
from .auth import require_admin
from .auth_routes import router as auth_router
from .config import settings
from .logging_config import configure_logging
from .order_routes import router as order_router
from .product_routes import router as product_router
from .schemas import MAX_INT, HealthStatus, Product, ProductList, ReadinessStatus
from .stores import events, redis_features, reviews, search, vectors

logger = configure_logging()

# --- Shutdown coordination --------------------------------------------------
_shutdown_event = threading.Event()


def _request_shutdown(*_: object) -> None:
    logger.info("shutdown.signal_received")
    _shutdown_event.set()


# --- Incident simulation helpers -------------------------------------------
def _maybe_inject_latency() -> None:
    if settings.inject_latency_ms > 0:
        time.sleep(settings.inject_latency_ms / 1000.0)


def _maybe_inject_failure() -> None:
    if settings.inject_failure_rate > 0.0:
        import random

        if random.random() < settings.inject_failure_rate:
            raise HTTPException(status_code=500, detail="Injected 5xx for incident simulation")


def _maybe_burn_cpu() -> None:
    if settings.high_cpu_load:
        end = time.time() + 0.15
        while time.time() < end:
            _ = sum(i * i for i in range(2000))


# --- Application factory ----------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Register signal handlers for graceful shutdown.
    for sig in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(sig, _request_shutdown)
        except (ValueError, OSError):
            # signal.signal only works in the main thread.
            pass
    logger.info(
        "app.starting",
        extra={"environment": settings.environment, "workers": settings.workers},
    )
    database.init_db()
    store_routes.start()
    logger.info("app.ready")
    yield
    logger.info("app.draining")  # in-flight requests finish via ASGI server drain


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url=None,
)


# React development/production origins allowed to call this API.
_allowed_origins = [origin.strip() for origin in settings.frontend_origins.split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)
app.include_router(auth_router)
app.include_router(store_routes.router)  # before /products/{id}, so /products/{id}/reviews etc. match
app.include_router(product_router)
app.include_router(order_router)


# --- Middleware -------------------------------------------------------------
class RequestMiddleware:
    """Request id, Prometheus metrics, one JSON log line and 500 safety net.

    Plain ASGI instead of ``@app.middleware``: Starlette's BaseHTTPMiddleware
    adds a task and memory streams to every request, which costs about a
    third of the throughput during a flash sale.
    """

    def __init__(self, app) -> None:
        self.app = app
        self.header = settings.request_id_header.lower().encode()

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_id = next((v.decode() for k, v in scope["headers"] if k == self.header), "") or str(uuid.uuid4())
        scope.setdefault("state", {})["request_id"] = request_id
        id_header = (self.header, request_id.encode())

        if _shutdown_event.is_set():
            await self._json(send, 503, b'{"detail":"Service shutting down"}', id_header)
            return

        status_code = 500
        started = False

        async def send_with_id(message) -> None:
            nonlocal status_code, started
            if message["type"] == "http.response.start":
                started = True
                status_code = message["status"]
                message["headers"] = [*message.get("headers", []), id_header]
            await send(message)

        start = time.perf_counter()
        metrics.IN_PROGRESS.inc()
        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            logger.exception("http.request.error", extra={"method": scope["method"], "path": scope["path"]})
            status_code = 500
            if started:
                raise
            await self._json(send, 500, b'{"detail":"Internal Server Error"}', id_header)
        finally:
            metrics.IN_PROGRESS.dec()
            elapsed = time.perf_counter() - start
            route = getattr(scope.get("route"), "path", None) or "unmatched"  # bounded metric labels
            metrics.REQUEST_COUNT.labels(method=scope["method"], path=route, status=str(status_code)).inc()
            metrics.REQUEST_LATENCY.labels(method=scope["method"], path=route).observe(elapsed)
            logger.info(
                "http.request.end",
                extra={
                    "method": scope["method"],
                    "path": scope["path"],
                    "route": route,
                    "status": status_code,
                    "duration_ms": round(elapsed * 1000, 2),
                    "request_id": request_id,
                },
            )

    @staticmethod
    async def _json(send, status: int, body: bytes, id_header) -> None:
        headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), id_header]
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})


app.add_middleware(RequestMiddleware)


# --- Endpoints --------------------------------------------------------------
def _store_states() -> dict[str, str]:
    def state(module) -> str:
        if not module.enabled():
            return "off"
        return "down" if module.breaker.is_open else "ok"

    return {"search": state(search), "reviews": state(reviews), "events": state(events), "vectors": state(vectors)}


@app.get("/health", tags=["probes"])
def health() -> HealthStatus:
    """Liveness probe. Always returns 200 while the process is serving."""
    return HealthStatus(
        status="ok",
        database="ok" if database.ping() else "degraded",
        redis="ok" if cache.ping() else "unavailable",
        stores=_store_states(),
        version="1.0.0",
        environment=settings.environment,
    )


@app.get("/ready", tags=["probes"])
def readiness() -> ReadinessStatus:
    """Readiness probe. 503 when the database is unreachable."""
    db_ok = database.ping()
    redis_ok = cache.ping()
    checks = {
        "database": "ok" if db_ok else "down",
        "redis": "ok" if redis_ok else "down",
    }
    if not db_ok:
        raise HTTPException(
            status_code=503,
            detail=ReadinessStatus(status="not ready", checks=checks).model_dump(),
        )
    return ReadinessStatus(status="ready", checks=checks)


@app.get("/metrics", tags=["observability"])
def prometheus_metrics() -> Response:
    body, content_type = metrics.metrics_response()
    return Response(content=body, media_type=content_type)


@app.get("/products", response_model=ProductList, tags=["products"])
def list_products(
    page: int = 1,
    page_size: int = 20,
    search_text: str = Query("", alias="search", max_length=100),
    category: str = Query("", max_length=100),
    sort: Literal["featured", "price-asc", "price-desc", "name-asc"] = "featured",
):
    _maybe_inject_latency()
    _maybe_inject_failure()
    _maybe_burn_cpu()

    page = max(1, min(page, 1_000_000))
    page_size = max(1, min(page_size, 100))
    search_text, category = search_text.strip().lower(), category.strip().lower()
    cache_key = "products:list:" + json.dumps([page, page_size, sort, category, search_text])
    cached = cache.cache_get(cache_key)
    if cached is not None:
        return ProductList(**cached)

    model = database.Product
    filters = []
    if category:
        filters.append(func.lower(model.category) == category)
    if search_text:
        filters.append(
            or_(
                *(
                    func.lower(c).contains(search_text, autoescape=True)
                    for c in (model.name, model.description, model.category)
                )
            )
        )
    ordering = {
        "featured": [model.featured.desc()],
        "price-asc": [model.price.asc()],
        "price-desc": [model.price.desc()],
        "name-asc": [func.lower(model.name).asc()],
    }[sort]

    found = search.search(search_text, category, sort, page, page_size) if search_text else None
    with database.session_scope() as session:
        if found is not None:  # Elasticsearch ranked the ids; rows (and live stock) come from Postgres
            ids, total = found
            by_id = {p.id: p for p in session.execute(select(model).where(model.id.in_(ids))).scalars()}
            rows = [by_id[i] for i in ids if i in by_id]
        else:
            total = session.execute(select(func.count(model.id)).where(*filters)).scalar_one()
            rows = (
                session.execute(
                    select(model)
                    .where(*filters)
                    .order_by(*ordering, model.id)
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
                .scalars()
                .all()
            )
        items = [Product.model_validate(r).model_dump() for r in rows]

    result = ProductList(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        has_next=(page * page_size) < total,
    ).model_dump()
    cache.cache_set(cache_key, result)
    return ProductList(**result)


@app.get("/products/{product_id}", response_model=Product, tags=["products"])
def get_product(product_id: int = Path(..., ge=1, le=MAX_INT)):
    _maybe_inject_latency()
    _maybe_inject_failure()

    cache_key = f"products:detail:{product_id}"
    cached = cache.cache_get(cache_key)
    if cached is not None:
        return Product(**cached)

    with database.session_scope() as session:
        product = session.execute(
            select(database.Product).where(database.Product.id == product_id)
        ).scalar_one_or_none()
        if product is None:
            raise HTTPException(status_code=404, detail="Product not found")
        data = Product.model_validate(product).model_dump()

    cache.cache_set(cache_key, data)
    return Product(**data)


@app.post("/admin/seed", tags=["admin"])
def reseed(_user: dict = Depends(require_admin)):
    """Re-seed demo products. Disabled in prod (it deletes the catalogue)."""
    if settings.environment == "prod":
        raise HTTPException(status_code=404, detail="Not Found")
    with database.session_scope() as session:
        old_ids = [row.id for row in session.query(database.Product.id)]
        session.query(database.Product).delete()
        session.commit()
    database.init_db()
    cache.invalidate_products(*old_ids)
    stock_gate.reset(*old_ids)
    reviews.delete_for_products(*old_ids)
    redis_features.forget_ratings(*old_ids)
    store_routes.rebuild_search()
    return {"status": "reseeded"}


@app.get("/", tags=["root"])
def root():
    return {"service": settings.app_name, "version": "1.0.0", "docs": "/docs"}
