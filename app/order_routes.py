"""Customer and admin order endpoints."""

from __future__ import annotations

import uuid
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError

from . import cache, cloud_events, database, order_guard, stock_gate
from .auth import get_user_role, require_admin, require_customer_or_admin
from .config import settings
from .metrics import ORDER_GUARD
from .schemas import OrderCreate, OrderOut, StatusUpdate
from .stores import events

router = APIRouter(tags=["orders"])

# Must match frontend/src/utils/cart.js and format.js.
SHIPPING_FEE = Decimal("4.90")
FREE_SHIPPING_THRESHOLD = Decimal("50.00")
MAX_AMOUNT = Decimal("99999999.99")  # largest NUMERIC(10,2)


def _to_out(order) -> OrderOut:
    created = order.created_at
    if created.tzinfo is None:  # SQLite (tests) drops the timezone; values are UTC
        created = created.replace(tzinfo=UTC)
    return OrderOut(
        id=order.order_number,
        status=order.status,
        createdAt=created,
        items=[
            {"productId": i.product_id, "name": i.name, "price": float(i.price), "quantity": i.quantity}
            for i in order.items
        ],
        shippingAddress={
            "fullName": order.full_name,
            "email": order.email,
            "street": order.street,
            "postalCode": order.postal_code,
            "city": order.city,
            "country": order.country,
        },
        paymentMethod=order.payment_method,
        subtotal=float(order.subtotal),
        shipping=float(order.shipping),
        total=float(order.total),
    )


def _find(session, order_number: str, *, lock: bool = False):
    query = select(database.Order).where(database.Order.order_number == order_number)
    if lock:
        query = query.with_for_update()
    return session.execute(query).scalar_one_or_none()


def _list(*filters) -> list[OrderOut]:
    with database.session_scope() as session:
        query = select(database.Order).where(*filters).order_by(database.Order.id.desc())
        return [_to_out(o) for o in session.execute(query).scalars()]


def _load_stock(ids: list[int]) -> dict[int, int]:
    """Current stock from Postgres, used to load the Redis gate counters."""
    with database.session_scope() as session:
        rows = session.execute(select(database.Product.id, database.Product.stock).where(database.Product.id.in_(ids)))
        return {pid: stock for pid, stock in rows}


class _NotEnough(Exception):
    def __init__(self, product) -> None:
        self.product = product


def _replay(user_id: str, key: str, body_hash: str | None, response: Response) -> OrderOut | None:
    """The order made earlier with this Idempotency-Key, or None."""
    with database.session_scope() as session:
        order = session.execute(
            select(database.Order).where(database.Order.user_id == user_id, database.Order.idempotency_key == key)
        ).scalar_one_or_none()
        if order is None:
            return None
        if order.request_hash != body_hash:
            raise HTTPException(status_code=422, detail="Idempotency-Key was already used for a different order")
        ORDER_GUARD.labels(result="replayed").inc()
        response.status_code = 200
        response.headers["Idempotent-Replayed"] = "true"
        return _to_out(order)


@router.post("/orders", status_code=201, response_model=OrderOut)
def create_order(
    body: OrderCreate,
    response: Response,
    user: dict[str, Any] = Depends(require_customer_or_admin),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
):
    """Place an order. Prices and totals come from the database.

    0. A repeated Idempotency-Key returns the first order (200), never a second
       one; too many attempts from one customer get 429.
    1. The Redis stock gate reserves the items. When they are gone the buyer
       gets 409 at once and Postgres is never touched (flash-sale path).
    2. Postgres takes the stock with ``UPDATE ... WHERE stock >= n`` in ONE
       transaction, so even a wrong gate counter cannot oversell. The same
       transaction checks ``max_per_customer`` and stores the key.
    """
    user_id = str(user["sub"])
    body_hash = order_guard.request_hash(body) if idempotency_key is not None else None
    if idempotency_key is not None:
        if not order_guard.valid_key(idempotency_key):
            raise HTTPException(status_code=422, detail="Idempotency-Key must be 8-64 letters, digits or -_:.")
        earlier = _replay(user_id, idempotency_key, body_hash, response)
        if earlier is not None:
            return earlier

    wanted: Counter[int] = Counter()
    for line in body.items:
        wanted[line.productId] += line.quantity

    try:
        reserved = stock_gate.reserve(
            wanted,
            _load_stock,
            buyer=user_id,
            rate_limit=settings.order_rate_limit,
            window=settings.order_rate_window_seconds,
        )
    except stock_gate.RateLimited as exc:
        ORDER_GUARD.labels(result="rate_limited").inc()
        raise HTTPException(
            status_code=429, detail="Too many orders, try again shortly", headers={"Retry-After": str(exc.retry_after)}
        ) from exc
    except stock_gate.SoldOut as exc:
        raise HTTPException(status_code=409, detail=f"Only {exc.left} left of this product") from exc

    try:
        result = _place_order(body, user_id, wanted, idempotency_key, body_hash)
    except _NotEnough as exc:
        stock_gate.reset(exc.product.id)  # counter was wrong: re-load it from Postgres
        if reserved:
            stock_gate.release({pid: q for pid, q in wanted.items() if pid != exc.product.id})
        raise HTTPException(status_code=409, detail=f"Only {exc.product.stock} left of {exc.product.name}") from exc
    except IntegrityError:
        # Two requests with the same key at the same moment: the other one won.
        if reserved:
            stock_gate.release(wanted)
        earlier = _replay(user_id, idempotency_key, body_hash, response) if idempotency_key else None
        if earlier is None:
            raise
        return earlier
    except BaseException:
        if reserved:
            stock_gate.release(wanted)
        raise

    cache.invalidate_products(*wanted)  # stock changed
    for product_id in wanted:
        events.record(product_id, "order", user_id)
    # Starts the fulfilment workflow on AWS (Step Functions); a no-op locally.
    cloud_events.publish(
        "OrderPlaced",
        {
            "orderNumber": result.id,
            "email": result.shippingAddress.email,
            "total": result.total,
            "items": len(result.items),
        },
    )
    return result


def _count_purchase(session, user_id: str, product, quantity: int) -> None:
    """Add ``quantity`` to what ``user_id`` bought of ``product``, within its limit.

    One atomic upsert, so ten parallel requests from one customer cannot all
    pass the check: the row lock makes them take turns.
    """
    limit = product.max_per_customer
    if limit is None:
        return
    if quantity > limit:
        raise _OverLimit(product)
    table = database.PurchaseCount.__table__
    insert = pg_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert
    statement = insert(table).values(user_id=user_id, product_id=product.id, quantity=quantity)
    statement = statement.on_conflict_do_update(
        index_elements=[table.c.user_id, table.c.product_id],
        set_={"quantity": table.c.quantity + quantity},
        where=table.c.quantity + quantity <= limit,
    )
    # RETURNING, because rowcount is not reliable for upserts on every driver.
    if session.execute(statement.returning(table.c.quantity)).scalar_one_or_none() is None:
        raise _OverLimit(product)


class _OverLimit(Exception):
    def __init__(self, product) -> None:
        self.product = product


def _place_order(
    body: OrderCreate, user_id: str, wanted: Counter[int], idempotency_key: str | None, body_hash: str | None
) -> OrderOut:
    with database.session_scope() as session:
        products = {
            p.id: p for p in session.execute(select(database.Product).where(database.Product.id.in_(wanted))).scalars()
        }
        subtotal = Decimal("0")
        items = []
        for product_id in sorted(wanted):  # id order, so two orders never deadlock
            quantity = wanted[product_id]
            product = products.get(product_id)
            if product is None:
                raise HTTPException(status_code=422, detail=f"Product {product_id} does not exist")
            # Atomic: the row is locked only for this one statement, and the
            # WHERE makes overselling impossible. Any error rolls everything back.
            taken = session.execute(
                update(database.Product)
                .where(database.Product.id == product_id, database.Product.stock >= quantity)
                .values(stock=database.Product.stock - quantity)
                .execution_options(synchronize_session=False)
            ).rowcount
            if taken != 1:
                session.rollback()
                session.refresh(product)
                raise _NotEnough(product)
            try:
                _count_purchase(session, user_id, product, quantity)
            except _OverLimit as exc:
                detail = f"Limit is {product.max_per_customer} per customer for {product.name}"
                session.rollback()
                ORDER_GUARD.labels(result="over_limit").inc()
                raise HTTPException(status_code=409, detail=detail) from exc
            price = Decimal(str(product.price)).quantize(Decimal("0.01"))
            subtotal += price * quantity
            items.append(database.OrderItem(product_id=product_id, name=product.name, price=price, quantity=quantity))

        shipping = Decimal("0") if subtotal >= FREE_SHIPPING_THRESHOLD else SHIPPING_FEE
        if subtotal + shipping > MAX_AMOUNT:
            raise HTTPException(status_code=422, detail="Order total is too large")

        address = body.shippingAddress
        order = database.Order(
            order_number=uuid.uuid4().hex[:20],  # replaced once the id is known
            user_id=user_id,
            status="Processing",
            payment_method=body.paymentMethod,
            subtotal=subtotal,
            shipping=shipping,
            total=subtotal + shipping,
            full_name=address.fullName,
            email=address.email,
            street=address.street,
            postal_code=address.postalCode,
            city=address.city,
            country=address.country,
            items=items,
            idempotency_key=idempotency_key,
            request_hash=body_hash,
        )
        session.add(order)
        session.flush()
        order.order_number = f"CS-{datetime.now(UTC).year}-{order.id:05d}"
        session.commit()
        session.refresh(order)
        return _to_out(order)


@router.get("/orders", response_model=list[OrderOut])
def my_orders(user: dict[str, Any] = Depends(require_customer_or_admin)):
    return _list(database.Order.user_id == str(user["sub"]))


@router.get("/orders/{order_number}", response_model=OrderOut)
def get_order(order_number: str, user: dict[str, Any] = Depends(require_customer_or_admin)):
    with database.session_scope() as session:
        order = _find(session, order_number)
        # 404 (not 403) so nobody can probe which order numbers exist.
        if order is None or (order.user_id != str(user["sub"]) and get_user_role(user) != "admin"):
            raise HTTPException(status_code=404, detail="Order not found")
        return _to_out(order)


@router.get("/admin/orders", response_model=list[OrderOut])
def all_orders(_user: dict[str, Any] = Depends(require_admin)):
    return _list()


@router.put("/orders/{order_number}/status", response_model=OrderOut)
def set_status(order_number: str, body: StatusUpdate, _user: dict[str, Any] = Depends(require_admin)):
    with database.session_scope() as session:
        order = _find(session, order_number, lock=True)
        if order is None:
            raise HTTPException(status_code=404, detail="Order not found")
        order.status = body.status
        session.commit()
        session.refresh(order)
        return _to_out(order)


@router.put("/internal/orders/{order_number}/status", response_model=OrderOut, include_in_schema=False)
def service_set_status(order_number: str, body: StatusUpdate, x_service_key: str = Header("", alias="X-Service-Key")):
    """Status updates from the AWS fulfilment workflow (Step Functions Lambdas).

    Authenticated with a shared key from Secrets Manager instead of a user
    token. Off (404) when no key is configured, as in local runs.
    """
    import hmac

    if not settings.service_key:
        raise HTTPException(status_code=404, detail="Not Found")
    if not hmac.compare_digest(x_service_key, settings.service_key):
        raise HTTPException(status_code=401, detail="Wrong service key")
    with database.session_scope() as session:
        order = _find(session, order_number, lock=True)
        if order is None:
            raise HTTPException(status_code=404, detail="Order not found")
        if order.status != "Cancelled":  # a cancelled order is never shipped
            order.status = body.status
            session.commit()
            session.refresh(order)
        return _to_out(order)
