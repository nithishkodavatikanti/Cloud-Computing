"""Endpoints backed by the extra stores (see app/stores/__init__.py).

Reviews (MongoDB), ratings and carts (Redis), similar products (pgvector),
product events and analytics (Cassandra), one-time codes for guest order
look-up (Redis). Each one degrades on its own when its store is down.
"""

from __future__ import annotations

import logging
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import func, select, text

from . import cloud_events, database
from .auth import require_admin, require_customer_or_admin
from .config import settings
from .schemas import MAX_INT, Product
from .stores import events, redis_features, reviews, search, vectors

logger = logging.getLogger(settings.app_name)
router = APIRouter(tags=["reviews, ratings, carts, events"])

ProductId = Path(..., ge=1, le=MAX_INT)
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class ReviewIn(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    body: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    pros: list[Short] = Field(default_factory=list, max_length=5)
    cons: list[Short] = Field(default_factory=list, max_length=5)
    author: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] = "Customer"


class EventIn(BaseModel):
    productId: int = Field(..., gt=0, le=MAX_INT)
    type: Literal["view", "add_to_cart"]


class CartLine(BaseModel):
    productId: int = Field(..., gt=0, le=MAX_INT)
    quantity: int = Field(..., gt=0, le=1000)


class CartIn(BaseModel):
    items: list[CartLine] = Field(default_factory=list, max_length=50)


class CodeRequest(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=256, pattern=r"^\S+@\S+$")]


class CodeCheck(CodeRequest):
    code: Annotated[str, StringConstraints(pattern=r"^\d{6}$")]


def _products(ids: list[int]) -> list[dict[str, Any]]:
    """Rows for ``ids`` from PostgreSQL, in the order given."""
    if not ids:
        return []
    with database.session_scope() as session:
        rows = session.execute(select(database.Product).where(database.Product.id.in_(ids))).scalars()
        by_id = {p.id: Product.model_validate(p).model_dump() for p in rows}
    return [by_id[i] for i in ids if i in by_id]


def _exists(product_id: int) -> None:
    with database.session_scope() as session:
        if session.get(database.Product, product_id) is None:
            raise HTTPException(status_code=404, detail="Product not found")


# --- reviews and ratings -----------------------------------------------------
@router.get("/products/{product_id}/reviews")
def list_reviews(product_id: int = ProductId):
    try:
        items = reviews.latest(product_id)
    except reviews.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Reviews are unavailable right now") from exc
    return {"items": items, "rating": redis_features.rating(product_id)}


@router.post("/products/{product_id}/reviews", status_code=201)
def add_review(body: ReviewIn, product_id: int = ProductId, user: dict[str, Any] = Depends(require_customer_or_admin)):
    _exists(product_id)
    user_id = str(user["sub"])
    with database.session_scope() as session:
        bought = session.execute(
            select(database.OrderItem.id)
            .join(database.Order, database.Order.id == database.OrderItem.order_id)
            .where(database.Order.user_id == user_id, database.OrderItem.product_id == product_id)
            .limit(1)
        ).first()
    review = body.model_dump(exclude={"author"})
    try:
        saved = reviews.add(product_id, user_id, body.author, review, verified=bought is not None)
    except reviews.Duplicate as exc:
        raise HTTPException(status_code=409, detail="You have already reviewed this product") from exc
    except reviews.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Reviews are unavailable right now") from exc
    redis_features.add_rating(product_id, body.rating)
    return saved


@router.get("/products/{product_id}/rating")
def product_rating(product_id: int = ProductId):
    return redis_features.rating(product_id)


@router.get("/ratings/top")
def top_rated(limit: int = Query(8, ge=1, le=50)):
    ranked = redis_features.top_rated(limit)
    scores = dict(ranked)
    return [{**p, "averageRating": round(scores[p["id"]], 2)} for p in _products([pid for pid, _ in ranked])]


# --- similar products (pgvector) ----------------------------------------------
@router.get("/products/{product_id}/similar")
def similar_products(product_id: int = ProductId, limit: int = Query(4, ge=1, le=20)):
    ids = vectors.similar(product_id, limit)
    if ids is not None:
        return {"source": "embeddings", "items": _products(ids)}
    with database.session_scope() as session:
        me = session.get(database.Product, product_id)
        if me is None:
            raise HTTPException(status_code=404, detail="Product not found")
        model = database.Product
        rows = session.execute(
            select(model.id)
            .where(model.category == me.category, model.id != product_id)
            .order_by(model.featured.desc(), model.id)
            .limit(limit)
        ).scalars()
        ids = list(rows)
    return {"source": "category", "items": _products(ids)}


# --- events and analytics (Cassandra) -----------------------------------------
@router.post("/events", status_code=202)
def add_event(body: EventIn):
    return {"accepted": events.record(body.productId, body.type)}


@router.get("/admin/analytics/products/{product_id}")
def product_analytics(
    product_id: int = ProductId, days: int = Query(7, ge=1, le=90), _user: dict[str, Any] = Depends(require_admin)
):
    rows = events.daily(product_id, days)
    if rows is None:
        raise HTTPException(status_code=503, detail="Analytics are unavailable right now")
    totals = {t: sum(r[t] for r in rows) for t in events.TYPES}
    views = totals["view"]
    return {
        "productId": product_id,
        "days": rows,
        "totals": totals,
        "conversion": round(totals["order"] / views, 4) if views else None,
    }


# --- carts (Redis sessions) ---------------------------------------------------
@router.get("/cart")
def get_cart(user: dict[str, Any] = Depends(require_customer_or_admin)):
    try:
        return {"items": redis_features.get_cart(str(user["sub"]))}
    except redis_features.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Saved carts are unavailable right now") from exc


@router.put("/cart")
def put_cart(body: CartIn, user: dict[str, Any] = Depends(require_customer_or_admin)):
    items = [line.model_dump() for line in body.items]
    try:
        redis_features.put_cart(str(user["sub"]), items)
    except redis_features.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Saved carts are unavailable right now") from exc
    return {"items": items}


# --- guest order look-up with a one-time code ----------------------------------
@router.post("/auth/otp/request", status_code=202)
def request_code(body: CodeRequest):
    try:
        code = redis_features.request_code(body.email)
    except redis_features.TooMany as exc:
        raise HTTPException(status_code=429, detail="Too many codes, try again in 15 minutes") from exc
    except redis_features.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Codes are unavailable right now") from exc
    extra = {"email": body.email.lower()}
    # AWS: a Lambda emails the code through SES. Locally the code goes to the log.
    if not cloud_events.publish("OtpRequested", {"email": body.email.lower(), "code": code}):
        if settings.environment == "local":
            extra["code"] = code
    logger.info("otp.sent", extra=extra)
    # Same answer whether or not the email has orders, so nobody can probe for customers.
    return {"status": "If this email has orders, a code is on its way."}


@router.post("/auth/otp/verify")
def verify_code(body: CodeCheck):
    try:
        token = redis_features.verify_code(body.email, body.code)
    except redis_features.TooMany as exc:
        raise HTTPException(status_code=429, detail="Too many tries, ask for a new code") from exc
    except redis_features.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Codes are unavailable right now") from exc
    if token is None:
        raise HTTPException(status_code=401, detail="Wrong or expired code")
    return {"token": token, "expiresIn": redis_features.TOKEN_TTL}


@router.get("/guest/orders")
def guest_orders(x_guest_token: str = Header(..., alias="X-Guest-Token", max_length=64)):
    from .order_routes import _list  # late import: order_routes imports stores too

    try:
        email = redis_features.token_email(x_guest_token)
    except redis_features.Unavailable as exc:
        raise HTTPException(status_code=503, detail="Codes are unavailable right now") from exc
    if email is None:
        raise HTTPException(status_code=401, detail="Code expired, ask for a new one")
    return _list(func.lower(database.Order.email) == email)  # exact match, no LIKE wildcards


# --- start-up -----------------------------------------------------------------
_SEARCH_LOCK_ID = 727275


def start() -> None:
    """Per worker: pgvector schema, search index if empty, Cassandra session."""
    vectors.create_schema()
    events.connect_in_background()
    if search.enabled() and search.count() == 0:
        _rebuild_search_once()


def rebuild_search() -> bool:
    with database.session_scope() as session:
        products = list(session.execute(select(database.Product)).scalars())
        return search.rebuild(products)


def _rebuild_search_once() -> None:
    """Only one worker rebuilds; the others find the index filled."""
    if database.engine.dialect.name != "postgresql":
        rebuild_search()
        return
    with database.engine.connect() as conn:
        if conn.execute(text("SELECT pg_try_advisory_lock(:id)"), {"id": _SEARCH_LOCK_ID}).scalar():
            try:
                if search.count() == 0:
                    rebuild_search()
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": _SEARCH_LOCK_ID})
                conn.commit()
