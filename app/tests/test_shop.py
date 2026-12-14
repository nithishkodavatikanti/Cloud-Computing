"""Product management, orders, role rules and cache invalidation."""

from __future__ import annotations

import dataclasses

import pytest

import app.auth as auth
from app.auth import get_current_user
from app.main import app
from app.seed_data import SEED_PRODUCTS

NEW = {"name": "Desk Lamp", "description": "LED lamp", "price": 19.99, "stock": 5, "category": "office"}
ADDRESS = {
    "fullName": "Max Mustermann",
    "email": "max@example.com",
    "street": "Hauptstr. 1",
    "postalCode": "74072",
    "city": "Heilbronn",
    "country": "Germany",
}


@pytest.fixture()
def login():
    def _login(sub: str, *groups: str):
        app.dependency_overrides[get_current_user] = lambda: {"sub": sub, "cognito:groups": list(groups)}

    yield _login
    app.dependency_overrides.clear()


def order(client, *lines, **extra):
    body = {
        "items": [{"productId": p, "quantity": q} for p, q in lines],
        "shippingAddress": ADDRESS,
        "paymentMethod": "card",
        **extra,
    }
    return client.post("/orders", json=body)


def stock(client, product_id):
    return client.get(f"/products/{product_id}").json()["stock"]


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("post", "/products", NEW),
        ("put", "/products/1", NEW),
        ("delete", "/products/1", None),
        ("post", "/products/1/restock", {"quantity": 1}),
        ("get", "/admin/orders", None),
        ("put", "/orders/CS-2026-00001/status", {"status": "Shipped"}),
    ],
)
def test_admin_endpoints_reject_others(client, login, method, path, body):
    kwargs = {"json": body} if body else {}
    assert client.request(method, path, **kwargs).status_code == 401
    login("c1", "customer")
    assert client.request(method, path, **kwargs).status_code == 403


def test_product_lifecycle_clears_cache(client, login):
    login("a1", "admin")
    assert client.get("/products?page_size=100").json()["total"] == len(SEED_PRODUCTS)  # fills the cache
    created = client.post("/products", json=NEW)
    assert created.status_code == 201
    pid = created.json()["id"]
    assert client.get("/products?page_size=100").json()["total"] == len(SEED_PRODUCTS) + 1

    assert stock(client, pid) == 5
    assert client.put(f"/products/{pid}", json={**NEW, "price": 25}).json()["price"] == 25
    assert client.get(f"/products/{pid}").json()["price"] == 25
    assert client.post(f"/products/{pid}/restock", json={"quantity": 3}).json()["stock"] == 8
    assert stock(client, pid) == 8

    assert client.delete(f"/products/{pid}").status_code == 204
    assert client.get(f"/products/{pid}").status_code == 404
    assert client.delete(f"/products/{pid}").status_code == 404


def test_product_validation(client, login):
    login("a1", "admin")
    assert client.post("/products", json={**NEW, "price": 0}).status_code == 422
    assert client.post("/products", json={**NEW, "name": "  "}).status_code == 422
    assert client.post("/products/1/restock", json={"quantity": 0}).status_code == 422


def test_edit_keeps_featured_flag(client, login):
    login("a1", "admin")
    assert client.put("/products/1", json=NEW).json()["featured"] is True


def test_search_category_sort(client):
    assert [p["name"] for p in client.get("/products?search=KEYBOARD").json()["items"]] == ["Arc Mechanical Keyboard"]
    with_percent = sum("%" in p["name"] + p["description"] for p in SEED_PRODUCTS)
    assert client.get("/products?search=%25").json()["total"] == with_percent  # "%" is plain text, not a wildcard
    assert client.get("/products?category=books").json()["total"] == 8
    prices = [p["price"] for p in client.get("/products?sort=price-desc").json()["items"]]
    assert prices == sorted(prices, reverse=True)
    assert client.get("/products?sort=nonsense").status_code == 422


def test_order_uses_database_prices_and_reduces_stock(client, login):
    before = stock(client, 1)
    login("c1", "customer")
    r = order(client, (1, 1), (1, 1), total=0.01)  # a faked total is ignored
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "Processing"
    assert (body["subtotal"], body["shipping"], body["total"]) == (49.98, 4.9, 54.88)
    assert body["items"] == [{"productId": 1, "name": "Lumen Wireless Charging Pad", "price": 24.99, "quantity": 2}]
    assert stock(client, 1) == before - 2  # cache was cleared


def test_free_shipping(client, login):
    login("c1", "customer")
    assert order(client, (4, 1)).json()["shipping"] == 0


def test_failed_order_changes_nothing(client, login):
    before = stock(client, 1)
    login("c1", "customer")
    assert order(client, (1, 1), (2, 999)).status_code == 409
    assert order(client, (1, 1), (999, 1)).status_code == 422
    assert order(client).status_code == 422
    assert stock(client, 1) == before
    assert client.get("/orders").json() == []


def test_order_visibility_and_status(client, login):
    login("c1", "customer")
    number = order(client, (1, 1)).json()["id"]
    assert [o["id"] for o in client.get("/orders").json()] == [number]

    login("c2", "customer")
    assert client.get("/orders").json() == []
    assert client.get(f"/orders/{number}").status_code == 404

    login("a1", "admin")
    assert client.get(f"/orders/{number}").status_code == 200
    assert len(client.get("/admin/orders").json()) == 1
    assert client.put(f"/orders/{number}/status", json={"status": "Shipped"}).json()["status"] == "Shipped"
    assert client.put(f"/orders/{number}/status", json={"status": "Lost"}).status_code == 422
    assert client.put("/orders/nope/status", json={"status": "Shipped"}).status_code == 404


def test_user_without_group_is_refused(client, login):
    # Sign-ups get the "customer" group from the Cognito post-confirmation Lambda;
    # a token without any group must not be able to order.
    login("no-group-user")
    assert order(client, (1, 1)).status_code == 403
    assert client.get("/orders").status_code == 403
    assert client.get("/admin/orders").status_code == 403
    login("new-customer", "customer")
    assert order(client, (1, 1)).status_code == 201


@pytest.mark.parametrize(
    ("dev_auth", "environment", "pool", "expected"),
    [
        (True, "local", "", 200),
        (True, "local", "replace-with-pool-id", 200),
        (False, "local", "", 503),
        (True, "prod", "", 503),
        (True, "dev", "", 503),
        (True, "local", "eu-central-1_Real", 503),  # 503: other Cognito values missing
    ],
)
def test_demo_login_only_works_locally(client, monkeypatch, dev_auth, environment, pool, expected):
    monkeypatch.setattr(
        auth,
        "settings",
        dataclasses.replace(
            auth.settings,
            dev_auth=dev_auth,
            environment=environment,
            cognito_region="",
            cognito_user_pool_id=pool,
            cognito_app_client_id="",
        ),
    )
    r = client.get("/auth/me", headers={"Authorization": "Bearer demo:u1:admin"})
    assert r.status_code == expected
