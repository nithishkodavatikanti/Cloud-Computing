"""SQLAlchemy ORM models.

Kept separate from the engine/session layer so tests and other modules can
import the table metadata (`Base.metadata`) without triggering a database
connection.
"""

from __future__ import annotations

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    false,
    func,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(200), nullable=False)
    description = Column(String(2000), nullable=False, default="")
    price = Column(Numeric(10, 2), nullable=False, default=0)
    stock = Column(Integer, nullable=False, default=0)
    category = Column(String(100), nullable=False, default="general")
    image_url = Column(String(500), nullable=True)
    featured = Column(Boolean, nullable=False, default=False, server_default=false())
    # Flash-sale fairness: most units one customer may buy in total. None = no limit.
    max_per_customer = Column(Integer, nullable=True)

    __table_args__ = (
        Index("ix_products_category", "category"),
        Index("ix_products_name", "name"),
    )


class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, autoincrement=True)
    order_number = Column(String(20), unique=True, nullable=False)
    user_id = Column(String(64), nullable=False)  # Cognito "sub"
    status = Column(String(20), nullable=False, default="Processing", server_default="Processing")
    payment_method = Column(String(20), nullable=False)
    subtotal = Column(Numeric(10, 2), nullable=False)
    shipping = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")
    total = Column(Numeric(10, 2), nullable=False)
    full_name = Column(String(200), nullable=False)
    email = Column(String(256), nullable=False)
    street = Column(String(200), nullable=False)
    postal_code = Column(String(20), nullable=False)
    city = Column(String(100), nullable=False)
    country = Column(String(100), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    # Idempotency-Key header: a retried request returns this order instead of a second one.
    idempotency_key = Column(String(64), nullable=True)
    request_hash = Column(String(64), nullable=True)

    items = relationship("OrderItem", cascade="all, delete-orphan", order_by="OrderItem.id", lazy="selectin")

    __table_args__ = (
        Index("ix_orders_user_id", "user_id"),
        Index("ix_orders_created_at", created_at.desc()),
        # NULLs never collide, so orders without a key are not affected.
        Index("uq_orders_user_idempotency", "user_id", "idempotency_key", unique=True),
    )


class OrderItem(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(200), nullable=False)  # copy at purchase time
    price = Column(Numeric(10, 2), nullable=False)  # copy at purchase time
    quantity = Column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_order_items_quantity"),
        Index("ix_order_items_order_id", "order_id"),
    )


class PurchaseCount(Base):
    """Units each customer has bought of a product, for ``max_per_customer``."""

    __tablename__ = "purchase_counts"

    user_id = Column(String(64), primary_key=True)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    quantity = Column(Integer, nullable=False)
