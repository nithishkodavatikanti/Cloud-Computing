"""Idempotency keys, per-customer limits and the order rate limit."""

from __future__ import annotations

import dataclasses

import pytest
from redis.exceptions import RedisError

import app.order_routes as order_routes
from app.stock_gate import key as gate_key
from app.tests.test_shop import ADDRESS, NEW, login, stock  # noqa: F401  (login is a fixture)


def place(client, product, quantity=1, key=None, payment="card"):
    headers = {"Idempotency-Key": key} if key else {}
    body = {
        "items": [{"productId": product, "quantity": quantity}],
        "shippingAddress": ADDRESS,
        "paymentMethod": payment,
    }
    return client.post("/orders", json=body, headers=headers)


@pytest.fixture()
def product(client, login):  # noqa: F811
    def _make(**fields):
        login("a1", "admin")
        pid = client.post("/products", json={**NEW, **fields}).json()["id"]
        login("c1", "customer")
        return pid

    return _make


def test_same_key_returns_the_first_order(client, product):
    pid = product(stock=5)
    first = place(client, pid, key="order-abc-123")
    again = place(client, pid, key="order-abc-123")
    assert first.status_code == 201
    assert again.status_code == 200
    assert again.headers["Idempotent-Replayed"] == "true"
    assert again.json()["id"] == first.json()["id"]
    assert stock(client, pid) == 4  # taken once


def test_same_key_with_another_body_is_refused(client, product):
    pid = product(stock=5)
    assert place(client, pid, key="order-abc-123").status_code == 201
    r = place(client, pid, quantity=2, key="order-abc-123")
    assert r.status_code == 422
    assert stock(client, pid) == 4


def test_keys_are_per_customer(client, login, product):  # noqa: F811
    pid = product(stock=5)
    assert place(client, pid, key="order-abc-123").status_code == 201
    login("c2", "customer")
    assert place(client, pid, key="order-abc-123").status_code == 201
    assert stock(client, pid) == 3


def test_bad_key_is_refused(client, product):
    pid = product(stock=5)
    assert place(client, pid, key="short").status_code == 422
    assert place(client, pid, key="has space in it").status_code == 422


def test_parallel_retry_gives_one_order(client, product, monkeypatch, fake_redis):
    """Both requests miss the replay check; the unique index lets only one in."""
    pid = product(stock=5)
    assert place(client, pid, key="order-abc-123").status_code == 201
    real = order_routes._replay
    calls = {"n": 0}

    def miss_first(*args):
        calls["n"] += 1
        return None if calls["n"] == 1 else real(*args)

    monkeypatch.setattr(order_routes, "_replay", miss_first)
    r = place(client, pid, key="order-abc-123")
    assert r.status_code == 200
    assert stock(client, pid) == 4
    assert fake_redis.store[gate_key(pid)] == "4"  # reservation given back


def test_limit_per_customer(client, login, product, fake_redis):  # noqa: F811
    pid = product(stock=5, max_per_customer=1)
    assert place(client, pid).status_code == 201
    r = place(client, pid)
    assert r.status_code == 409
    assert r.json()["detail"].startswith("Limit is 1 per customer")
    assert place(client, pid, quantity=2).status_code == 409
    login("c2", "customer")
    assert place(client, pid).status_code == 201
    assert stock(client, pid) == 3
    assert fake_redis.store[gate_key(pid)] == "3"  # refused orders gave units back


@pytest.fixture()
def limit(monkeypatch):
    def _set(n):
        monkeypatch.setattr(order_routes, "settings", dataclasses.replace(order_routes.settings, order_rate_limit=n))

    return _set


def test_rate_limit(client, product, limit):
    pid = product(stock=10)
    limit(2)
    assert place(client, pid).status_code == 201
    assert place(client, pid).status_code == 201
    r = place(client, pid)
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) >= 1
    assert stock(client, pid) == 8


def test_rate_limit_is_skipped_when_redis_is_down(client, product, limit, fake_redis, monkeypatch):
    pid = product(stock=10)
    limit(1)

    def broken(*_args, **_kwargs):
        raise RedisError("down")

    monkeypatch.setattr(fake_redis, "eval", broken)
    assert place(client, pid).status_code == 201
    assert place(client, pid).status_code == 201


# --- AWS fulfilment hooks -----------------------------------------------------
def test_order_publishes_an_event(client, product, monkeypatch):
    import app.cloud_events as cloud_events

    sent = []
    monkeypatch.setattr(cloud_events, "settings", dataclasses.replace(cloud_events.settings, event_bus_name="bus"))
    monkeypatch.setattr(cloud_events, "_pool", type("Now", (), {"submit": lambda _s, fn, *a: sent.append(a)})())
    pid = product(stock=5)
    r = place(client, pid)
    assert len(sent) == 1
    detail_type, detail = sent[0]
    assert detail_type == "OrderPlaced"
    assert detail["orderNumber"] == r.json()["id"] and detail["email"] == "max@example.com"


def test_service_key_updates_status(client, product, monkeypatch):
    pid = product(stock=5)
    number = place(client, pid).json()["id"]
    url = f"/internal/orders/{number}/status"
    assert client.put(url, json={"status": "Shipped"}).status_code == 404  # off without a key
    monkeypatch.setattr(order_routes, "settings", dataclasses.replace(order_routes.settings, service_key="k" * 32))
    assert client.put(url, json={"status": "Shipped"}, headers={"X-Service-Key": "wrong"}).status_code == 401
    r = client.put(url, json={"status": "Shipped"}, headers={"X-Service-Key": "k" * 32})
    assert r.json()["status"] == "Shipped"
