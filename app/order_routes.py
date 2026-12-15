"""Customer and admin order endpoints."""

from __future__ import annotations

import uuid
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update

from . import cache, database, stock_gate
from .auth import get_user_role, require_admin, require_customer_or_admin
from .schemas import OrderCreate, OrderOut, StatusUpdate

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


@router.post("/orders", status_code=201, response_model=OrderOut)
def create_order(body: OrderCreate, user: dict[str, Any] = Depends(require_customer_or_admin)):
    """Place an order. Prices and totals come from the database.

    1. The Redis stock gate reserves the items. When they are gone the buyer
       gets 409 at once and Postgres is never touched (flash-sale path).
    2. Postgres takes the stock with ``UPDATE ... WHERE stock >= n`` in ONE
       transaction, so even a wrong gate counter cannot oversell.
    """
    wanted: Counter[int] = Counter()
    for line in body.items:
        wanted[line.productId] += line.quantity

    try:
        reserved = stock_gate.reserve(wanted, _load_stock)
    except stock_gate.SoldOut as exc:
        raise HTTPException(status_code=409, detail=f"Only {exc.left} left of this product") from exc

    try:
        result = _place_order(body, user, wanted)
    except _NotEnough as exc:
        stock_gate.reset(exc.product.id)  # counter was wrong: re-load it from Postgres
        if reserved:
            stock_gate.release({pid: q for pid, q in wanted.items() if pid != exc.product.id})
        raise HTTPException(status_code=409, detail=f"Only {exc.product.stock} left of {exc.product.name}") from exc
    except BaseException:
        if reserved:
            stock_gate.release(wanted)
        raise

    cache.invalidate_products(*wanted)  # stock changed
    return result


def _place_order(body: OrderCreate, user: dict[str, Any], wanted: Counter[int]) -> OrderOut:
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
            price = Decimal(str(product.price)).quantize(Decimal("0.01"))
            subtotal += price * quantity
            items.append(database.OrderItem(product_id=product_id, name=product.name, price=price, quantity=quantity))

        shipping = Decimal("0") if subtotal >= FREE_SHIPPING_THRESHOLD else SHIPPING_FEE
        if subtotal + shipping > MAX_AMOUNT:
            raise HTTPException(status_code=422, detail="Order total is too large")

        address = body.shippingAddress
        order = database.Order(
            order_number=uuid.uuid4().hex[:20],  # replaced once the id is known
            user_id=str(user["sub"]),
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
