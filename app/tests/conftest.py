"""Test fixtures.

Tests run fully offline: Postgres is replaced by an in-memory SQLite engine and
Redis is replaced by an in-memory fake. This keeps the unit tests hermetic and
fast while still exercising the real FastAPI routes, metrics and cache fallback
logic.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.cache as cache
import app.database as database
from app import models  # noqa: F401  (ensures Base metadata is imported)


class FakeRedis:
    """Minimal in-memory Redis stand-in implementing the methods we use."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.hashes: dict[str, dict[str, str]] = {}
        self.zsets: dict[str, dict[str, float]] = {}

    def get(self, key: str) -> str | None:
        return self.store.get(key)

    def setex(self, key: str, ttl: int, value: str) -> None:
        self.store[key] = value

    def scan_iter(self, match: str):
        return [k for k in self.store if k.startswith(match.rstrip("*"))]

    def delete(self, *keys: str) -> None:
        for key in keys:
            self.store.pop(key, None)
            self.hashes.pop(key, None)
            self.zsets.pop(key, None)

    def hincrby(self, key: str, field: str, amount: int) -> int:
        h = self.hashes.setdefault(key, {})
        h[field] = str(int(h.get(field, "0")) + amount)
        return int(h[field])

    def hgetall(self, key: str) -> dict[str, str]:
        return dict(self.hashes.get(key, {}))

    def hset(self, key: str, mapping: dict) -> int:
        self.hashes.setdefault(key, {}).update({k: str(v) for k, v in mapping.items()})
        return len(mapping)

    def zadd(self, key: str, mapping: dict) -> int:
        self.zsets.setdefault(key, {}).update({k: float(v) for k, v in mapping.items()})
        return len(mapping)

    def zrem(self, key: str, *members: str) -> int:
        z = self.zsets.get(key, {})
        return sum(z.pop(m, None) is not None for m in members)

    def zrevrange(self, key: str, start: int, end: int, withscores: bool = False):
        ranked = sorted(self.zsets.get(key, {}).items(), key=lambda kv: -kv[1])[start : end + 1]
        return ranked if withscores else [k for k, _ in ranked]

    def pipeline(self, transaction: bool = True):
        return FakePipeline(self)

    def incr(self, key: str) -> int:
        self.store[key] = str(int(self.store.get(key, "0")) + 1)
        return int(self.store[key])

    def expire(self, key: str, ttl: int, nx: bool = False) -> bool:
        return key in self.store

    def ping(self) -> bool:
        return True

    def set(self, key: str, value, nx: bool = False, ex: int | None = None) -> bool:
        if nx and key in self.store:
            return False
        self.store[key] = str(value)
        return True

    def eval(self, script: str, numkeys: int, *args):
        """Runs the two stock-gate Lua scripts (app/stock_gate.py) in Python."""
        keys = args[:numkeys]
        if "DECRBY" in script:  # reserve: KEYS = rate key + gates, ARGV = limit, window, quantities
            rate_key, gates = keys[0], keys[1:]
            limit, window, buyer = int(args[numkeys]), int(args[numkeys + 1]), str(args[numkeys + 2])
            quantities = [int(a) for a in args[numkeys + 3 :]]
            if limit > 0 and self.hincrby(rate_key, buyer, 1) > limit:
                return [-2, window]
            for i, key in enumerate(gates, start=1):
                if key not in self.store:
                    return [-1, i]
                if int(self.store[key]) < quantities[i - 1]:
                    return [0, i, int(self.store[key])]
            for key, quantity in zip(gates, quantities, strict=True):
                self.store[key] = str(int(self.store[key]) - quantity)
            return [1]
        argv = [int(a) for a in args[numkeys:]]
        for key, quantity in zip(keys, argv, strict=True):  # release
            if key in self.store:
                self.store[key] = str(int(self.store[key]) + quantity)
        return 1


class FakePipeline:
    """Queues calls and runs them on execute(), like redis-py's pipeline."""

    def __init__(self, redis: FakeRedis) -> None:
        self.redis, self.calls = redis, []

    def __getattr__(self, name):
        def queue(*args, **kwargs):
            self.calls.append((name, args, kwargs))
            return self

        return queue

    def execute(self):
        return [getattr(self.redis, name)(*args, **kwargs) for name, args, kwargs in self.calls]


@pytest.fixture()
def fake_redis(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(cache, "_client", fake)
    return fake


@pytest.fixture()
def client(fake_redis):
    # Rebuild engine against SQLite in-memory and seed schema.
    database.engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    database.SessionLocal = sessionmaker(bind=database.engine, autoflush=False, autocommit=False)
    database.Base.metadata.create_all(bind=database.engine)
    database.init_db()

    from app.main import app

    with TestClient(app) as c:
        yield c
