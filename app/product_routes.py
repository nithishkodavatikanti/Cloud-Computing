"""Admin-only product management. Every change clears the Redis product cache."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Path, Response

from . import cache, database, stock_gate
from .auth import require_admin
from .schemas import MAX_INT, Product, ProductInput, Restock
from .stores import redis_features, reviews, search

router = APIRouter(prefix="/products", tags=["product management"], dependencies=[Depends(require_admin)])

ProductId = Path(..., ge=1, le=MAX_INT)


def _locked_product(session, product_id: int):
    product = session.get(database.Product, product_id, with_for_update=True)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product


def _save(session, product) -> Product:
    session.commit()
    session.refresh(product)
    result = Product.model_validate(product)
    cache.invalidate_products(product.id)
    stock_gate.reset(product.id)  # stock may have changed
    search.upsert(product)
    return result


@router.post("", status_code=201, response_model=Product)
def create_product(body: ProductInput):
    with database.session_scope() as session:
        product = database.Product(**body.model_dump())
        session.add(product)
        return _save(session, product)


@router.put("/{product_id}", response_model=Product)
def update_product(body: ProductInput, product_id: int = ProductId):
    with database.session_scope() as session:
        product = _locked_product(session, product_id)
        # Only fields that were sent, so an edit never wipes image_url or featured.
        for field, value in body.model_dump(exclude_unset=True).items():
            setattr(product, field, value)
        return _save(session, product)


@router.delete("/{product_id}", status_code=204)
def delete_product(product_id: int = ProductId):
    with database.session_scope() as session:
        session.delete(_locked_product(session, product_id))
        session.commit()
    cache.invalidate_products(product_id)
    stock_gate.reset(product_id)
    search.remove(product_id)
    reviews.delete_for_products(product_id)
    redis_features.forget_ratings(product_id)
    return Response(status_code=204)


@router.post("/{product_id}/restock", response_model=Product)
def restock_product(body: Restock, product_id: int = ProductId):
    with database.session_scope() as session:
        product = _locked_product(session, product_id)
        if product.stock + body.quantity > MAX_INT:
            raise HTTPException(status_code=422, detail="Stock would be too large")
        product.stock += body.quantity
        return _save(session, product)
