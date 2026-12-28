"""Pydantic response schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, StringConstraints

MAX_INT = 2_147_483_647
OrderStatus = Literal["Processing", "Shipped", "Delivered", "Cancelled"]


def _text(max_length: int, min_length: int = 1):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


class Product(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    price: float = Field(..., ge=0)
    stock: int = Field(..., ge=0)
    category: str
    # The database column is image_url; the frontend calls it "image".
    image: str | None = Field(None, validation_alias=AliasChoices("image_url", "image"))
    featured: bool = False
    max_per_customer: int | None = None


class ProductInput(BaseModel):
    name: _text(200)
    description: _text(2000, min_length=0) = ""
    price: float = Field(..., ge=0.01, le=1_000_000)
    stock: int = Field(..., ge=0, le=1_000_000)
    category: _text(100)
    image_url: _text(500, min_length=0) | None = None
    featured: bool = False
    max_per_customer: int | None = Field(None, ge=1, le=1000)


class Restock(BaseModel):
    quantity: int = Field(..., gt=0, le=1_000_000)


class OrderLine(BaseModel):
    productId: int = Field(..., gt=0, le=MAX_INT)
    quantity: int = Field(..., gt=0, le=1000)


class ShippingAddress(BaseModel):
    fullName: _text(200)
    email: _text(256, min_length=3)
    street: _text(200)
    postalCode: _text(20)
    city: _text(100)
    country: _text(100)


class OrderCreate(BaseModel):
    items: list[OrderLine] = Field(..., min_length=1, max_length=50)
    shippingAddress: ShippingAddress
    paymentMethod: Literal["card", "paypal", "transfer"]


class StatusUpdate(BaseModel):
    status: OrderStatus


class OrderItemOut(BaseModel):
    productId: int | None
    name: str
    price: float
    quantity: int


class OrderOut(BaseModel):
    id: str
    status: OrderStatus
    createdAt: datetime
    items: list[OrderItemOut]
    shippingAddress: ShippingAddress
    paymentMethod: str
    subtotal: float
    shipping: float
    total: float


class ProductList(BaseModel):
    items: list[Product]
    total: int
    page: int
    page_size: int
    has_next: bool


class HealthStatus(BaseModel):
    status: str
    database: str
    redis: str
    stores: dict[str, str] = Field(default_factory=dict)
    version: str
    environment: str


class ReadinessStatus(BaseModel):
    status: str
    checks: dict[str, str]
