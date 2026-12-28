"""The extra stores: each one works, and the shop keeps working when it is down."""

from __future__ import annotations

import dataclasses
import json
from datetime import UTC, date, datetime
from types import SimpleNamespace

import httpx
import pytest
from pymongo.errors import DuplicateKeyError
from redis.exceptions import RedisError

from app.stores import breaker as breaker_module
from app.stores import events, redis_features, reviews, search, vectors
from app.tests.test_order_guard import place
from app.tests.test_shop import NEW, login  # noqa: F401  (login is a fixture)


def configure(monkeypatch, module, **changes):
    monkeypatch.setattr(module, "settings", dataclasses.replace(module.settings, **changes))


@pytest.fixture(autouse=True)
def closed_breakers():
    for module in (search, reviews, events, vectors):
        module.breaker.reset()
    yield
    search._client = None
    reviews._collection = None
    events._session = None


# --- circuit breaker ---------------------------------------------------------
def test_breaker_skips_a_failed_store_for_a_while(monkeypatch):
    b = breaker_module.Breaker("test", cooldown=10)
    calls = []

    def boom():
        calls.append(1)
        raise OSError("down")

    assert b.call("op", boom, "fallback") == "fallback"
    assert b.call("op", boom, "fallback") == "fallback"
    assert len(calls) == 1  # second call never reached the store
    now = breaker_module.time.monotonic()
    monkeypatch.setattr(breaker_module.time, "monotonic", lambda: now + 11)
    assert b.call("op", lambda: "back", "fallback") == "back"


# --- Elasticsearch -----------------------------------------------------------
@pytest.fixture()
def elastic(monkeypatch):
    """A fake search server that returns the ids it is told to."""
    state = {"ids": [], "down": False, "bodies": []}

    def handler(request: httpx.Request) -> httpx.Response:
        if state["down"]:
            raise httpx.ConnectError("down")
        if request.url.path.endswith("/_search"):
            state["bodies"].append(json.loads(request.content))
            hits = [{"_id": str(i)} for i in state["ids"]]
            return httpx.Response(200, json={"hits": {"hits": hits, "total": {"value": len(hits)}}})
        if request.url.path.endswith("/_count"):
            return httpx.Response(200, json={"count": 1})
        return httpx.Response(200, json={"result": "ok", "errors": False})

    configure(monkeypatch, search, search_url="http://search:9200")
    search._client = httpx.Client(base_url="http://search:9200", transport=httpx.MockTransport(handler))
    return state


def test_search_uses_elasticsearch_order_and_postgres_rows(client, elastic):
    elastic["ids"] = [3, 1]
    r = client.get("/products", params={"search": "hedphones"})  # typo on purpose
    body = r.json()
    assert [p["id"] for p in body["items"]] == [3, 1]
    assert body["total"] == 2
    query = elastic["bodies"][0]["query"]["bool"]["must"][0]["multi_match"]
    assert query["fuzziness"] == "AUTO"


def test_search_falls_back_to_sql_when_elasticsearch_is_down(client, elastic):
    elastic["down"] = True
    r = client.get("/products", params={"search": "keyboard"})
    assert r.status_code == 200
    assert any("Keyboard" in p["name"] for p in r.json()["items"])
    assert client.get("/health").json()["stores"]["search"] == "down"


# --- MongoDB reviews + Redis ratings -------------------------------------------
class FakeReviews:
    def __init__(self) -> None:
        self.docs: list[dict] = []
        self.down = False

    def _check(self):
        if self.down:
            raise OSError("mongo down")

    def insert_one(self, doc):
        self._check()
        if any(d["product_id"] == doc["product_id"] and d["user_id"] == doc["user_id"] for d in self.docs):
            raise DuplicateKeyError("dup")
        self.docs.append(doc)
        return SimpleNamespace(inserted_id=f"id{len(self.docs)}")

    def find(self, query):
        self._check()
        found = [d for d in self.docs if d["product_id"] == query["product_id"]]
        cursor = SimpleNamespace()
        cursor.sort = lambda *_: SimpleNamespace(limit=lambda n: list(reversed(found))[:n])
        return cursor

    def aggregate(self, pipeline):
        self._check()
        pid = pipeline[0]["$match"]["product_id"]
        mine = [d["rating"] for d in self.docs if d["product_id"] == pid]
        return [{"n": len(mine), "total": sum(mine)}] if mine else []

    def delete_many(self, query):
        ids = set(query["product_id"]["$in"])
        self.docs = [d for d in self.docs if d["product_id"] not in ids]


@pytest.fixture()
def mongo(monkeypatch):
    fake = FakeReviews()
    configure(monkeypatch, reviews, mongo_url="mongodb://fake")
    reviews._collection = fake
    return fake


REVIEW = {"rating": 5, "title": "Great", "body": "Works well", "pros": ["battery"], "cons": [], "author": "Max"}


def test_reviews_and_ratings(client, login, mongo, fake_redis):  # noqa: F811
    login("c1", "customer")
    assert place(client, 1).status_code == 201
    r = client.post("/products/1/reviews", json=REVIEW)
    assert r.status_code == 201
    assert r.json()["verifiedPurchase"] is True
    assert client.post("/products/1/reviews", json=REVIEW).status_code == 409  # one per customer
    login("c2", "customer")
    r = client.post("/products/1/reviews", json={**REVIEW, "rating": 3})
    assert r.json()["verifiedPurchase"] is False
    listed = client.get("/products/1/reviews").json()
    assert [rv["rating"] for rv in listed["items"]] == [3, 5]
    assert listed["rating"] == {"average": 4.0, "count": 2}
    top = client.get("/ratings/top").json()
    assert top[0]["id"] == 1 and top[0]["averageRating"] == 4.0


def test_rating_summary_is_rebuilt_from_mongodb(client, login, mongo, fake_redis):  # noqa: F811
    login("c1", "customer")
    client.post("/products/2/reviews", json={**REVIEW, "rating": 4})
    fake_redis.hashes.clear()  # Redis restarted
    assert client.get("/products/2/rating").json() == {"average": 4.0, "count": 1}


def test_reviews_down_is_a_clean_503(client, login, mongo):  # noqa: F811
    mongo.down = True
    login("c1", "customer")
    assert client.post("/products/1/reviews", json=REVIEW).status_code == 503
    assert client.get("/products/1/reviews").status_code == 503
    assert client.get("/products/1").status_code == 200  # the shop itself is fine


def test_review_validation(client, login, mongo):  # noqa: F811
    login("c1", "customer")
    assert client.post("/products/1/reviews", json={**REVIEW, "rating": 6}).status_code == 422
    assert client.post("/products/99999/reviews", json=REVIEW).status_code == 404


# --- Cassandra events ----------------------------------------------------------
class FakeCassandra:
    def __init__(self) -> None:
        self.writes: list[tuple] = []
        self.rows: list = []

    def execute_async(self, statement, params):
        self.writes.append((statement, params))
        return SimpleNamespace(add_errback=lambda _fn: None)

    def execute(self, statement, params, timeout=None):
        return self.rows


@pytest.fixture()
def cassandra(monkeypatch):
    fake = FakeCassandra()
    configure(monkeypatch, events, cassandra_hosts="cassandra")
    events._session = fake
    events._statements.update({"event": "event", "count": "count", "daily": "daily"})
    return fake


def test_events_are_written_and_orders_counted(client, login, cassandra):  # noqa: F811
    assert client.post("/events", json={"productId": 1, "type": "view"}).json() == {"accepted": True}
    login("c1", "customer")
    place(client, 1)
    kinds = [params[3] for statement, params in cassandra.writes if statement == "event"]
    assert kinds == ["view", "order"]


def test_events_are_dropped_not_failed_when_cassandra_is_off(client):
    assert client.post("/events", json={"productId": 1, "type": "view"}).json() == {"accepted": False}
    assert client.post("/events", json={"productId": 1, "type": "buy"}).status_code == 422


def test_analytics(client, login, cassandra):  # noqa: F811
    today = date.today()
    cassandra.rows = [
        SimpleNamespace(day=today, type="view", n=40),
        SimpleNamespace(day=today, type="order", n=2),
    ]
    login("a1", "admin")
    body = client.get("/admin/analytics/products/1").json()
    assert body["totals"] == {"view": 40, "add_to_cart": 0, "order": 2}
    assert body["conversion"] == 0.05
    login("c1", "customer")
    assert client.get("/admin/analytics/products/1").status_code == 403


# --- similar products ------------------------------------------------------------
def test_similar_falls_back_to_same_category(client):
    body = client.get("/products/1/similar").json()
    assert body["source"] == "category"
    category = client.get("/products/1").json()["category"]
    assert body["items"] and all(p["category"] == category and p["id"] != 1 for p in body["items"])


# --- carts -----------------------------------------------------------------------
def test_cart_follows_the_customer(client, login, fake_redis, monkeypatch):  # noqa: F811
    login("c1", "customer")
    items = [{"productId": 1, "quantity": 2}]
    assert client.put("/cart", json={"items": items}).status_code == 200
    assert client.get("/cart").json() == {"items": items}
    login("c2", "customer")
    assert client.get("/cart").json() == {"items": []}

    def broken(*_args, **_kwargs):
        raise RedisError("down")

    monkeypatch.setattr(fake_redis, "get", broken)
    assert client.get("/cart").status_code == 503


# --- one-time codes ----------------------------------------------------------------
def test_guest_order_lookup_with_a_code(client, login, monkeypatch):  # noqa: F811
    login("c1", "customer")
    assert place(client, 1).status_code == 201  # ADDRESS email is max@example.com
    monkeypatch.setattr(redis_features.secrets, "randbelow", lambda _n: 123456)
    assert client.post("/auth/otp/request", json={"email": "Max@Example.com"}).status_code == 202
    assert client.post("/auth/otp/verify", json={"email": "max@example.com", "code": "000000"}).status_code == 401
    r = client.post("/auth/otp/verify", json={"email": "max@example.com", "code": "123456"})
    token = r.json()["token"]
    orders = client.get("/guest/orders", headers={"X-Guest-Token": token}).json()
    assert len(orders) == 1
    assert client.post("/auth/otp/verify", json={"email": "max@example.com", "code": "123456"}).status_code == 401
    assert client.get("/guest/orders", headers={"X-Guest-Token": "nope"}).status_code == 401


def test_codes_are_rate_limited(client):
    for _ in range(3):
        assert client.post("/auth/otp/request", json={"email": "a@b.de"}).status_code == 202
    assert client.post("/auth/otp/request", json={"email": "a@b.de"}).status_code == 429
    for _ in range(5):
        client.post("/auth/otp/verify", json={"email": "a@b.de", "code": "111111"})
    assert client.post("/auth/otp/verify", json={"email": "a@b.de", "code": "111111"}).status_code == 429


def test_created_at_is_utc():
    doc = {"_id": 1, "product_id": 1, "rating": 4, "created_at": datetime(2026, 1, 1)}
    assert reviews._out(doc)["createdAt"].tzinfo is UTC
