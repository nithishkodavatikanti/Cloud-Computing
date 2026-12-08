"""Customer and admin order endpoints."""

from __future__ import annotations

import uuid
from collections import Counter
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from . import cache, database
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


@router.post("/orders", status_code=201, response_model=OrderOut)
def create_order(body: OrderCreate, user: dict[str, Any] = Depends(require_customer_or_admin)):
    """Place an order in ONE transaction. Prices and totals come from the database."""
    wanted: Counter[int] = Counter()
    for line in body.items:
        wanted[line.productId] += line.quantity

    with database.session_scope() as session:
        # Row locks (taken in id order to avoid deadlocks) stop two buyers
        # from both taking the last item. Any error rolls everything back.
        query = (
            select(database.Product)
            .where(database.Product.id.in_(wanted))
            .order_by(database.Product.id)
            .with_for_update()
        )
        products = {p.id: p for p in session.execute(query).scalars()}

        subtotal = Decimal("0")
        items = []
        for product_id, quantity in wanted.items():
            product = products.get(product_id)
            if product is None:
                raise HTTPException(status_code=422, detail=f"Product {product_id} does not exist")
            if product.stock < quantity:
                raise HTTPException(status_code=409, detail=f"Only {product.stock} left of {product.name}")
            product.stock -= quantity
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
        result = _to_out(order)

    cache.invalidate_products(*wanted)  # stock changed
    return result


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
