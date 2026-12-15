"""Redis stock gate: sold-out buyers never reach Postgres, and nothing oversells."""

from __future__ import annotations

import pytest
from redis.exceptions import RedisError

import app.database as database
import app.order_routes as order_routes
from app.stock_gate import key
from app.tests.test_shop import NEW, login, order, stock  # noqa: F401  (login is a fixture)


@pytest.fixture()
def product(client, login):  # noqa: F811
    login("a1", "admin")
    pid = client.post("/products", json={**NEW, "stock": 2}).json()["id"]
    login("c1", "customer")
    return pid


def test_sold_out_is_answered_without_the_database(client, login, product, fake_redis, monkeypatch):  # noqa: F811
    assert order(client, (product, 2)).status_code == 201
    assert fake_redis.store[key(product)] == "0"

    def no_database():
        raise AssertionError("sold-out request reached Postgres")

    monkeypatch.setattr(database, "session_scope", no_database)
    r = order(client, (product, 1))
    assert r.status_code == 409
    assert r.json()["detail"] == "Only 0 left of this product"


def test_restock_reloads_the_gate(client, login, product):  # noqa: F811
    assert order(client, (product, 2)).status_code == 201
    assert order(client, (product, 1)).status_code == 409
    login("a1", "admin")
    client.post(f"/products/{product}/restock", json={"quantity": 3})
    login("c1", "customer")
    assert order(client, (product, 3)).status_code == 201
    assert stock(client, product) == 0


def test_wrong_gate_counter_cannot_oversell(client, product, fake_redis):
    fake_redis.store[key(product)] = "100"  # counter far too high
    assert order(client, (product, 3)).status_code == 409  # Postgres refuses
    assert stock(client, product) == 2
    assert key(product) not in fake_redis.store  # re-loaded on the next order
    assert order(client, (product, 2)).status_code == 201
    assert fake_redis.store[key(product)] == "0"


def test_redis_down_falls_back_to_postgres(client, product, fake_redis, monkeypatch):
    def broken(*_args, **_kwargs):
        raise RedisError("down")

    monkeypatch.setattr(fake_redis, "eval", broken)
    assert order(client, (product, 2)).status_code == 201
    assert order(client, (product, 1)).status_code == 409
    assert stock(client, product) == 0


def test_failed_order_gives_the_reservation_back(client, product, fake_redis, monkeypatch):
    def crash(*_args):
        raise RuntimeError("database fell over")

    monkeypatch.setattr(order_routes, "_place_order", crash)
    assert order(client, (product, 2)).status_code == 500
    assert fake_redis.store[key(product)] == "2"
