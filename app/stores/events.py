"""Product events (views, add-to-cart, orders) in Cassandra.

Events are many small writes and few reads: exactly what Cassandra is built
for. Writes are fire-and-forget (``execute_async``), so a slow Cassandra never
slows the shop; an event that cannot be written is counted as dropped.

Tables (keyspace from CASSANDRA_KEYSPACE):

* ``product_events``: every event, partitioned by product and day, newest
  first. A partition stays small however long the shop runs.
* ``product_daily``: counters per product, day and type, for the admin
  analytics view without scanning raw events.
"""

from __future__ import annotations

import logging
import threading
from datetime import UTC, date, datetime, timedelta
from typing import Any

from ..config import settings
from ..metrics import EVENTS
from .breaker import Breaker

logger = logging.getLogger(settings.app_name)
breaker = Breaker("events", cooldown=15.0)

TYPES = ("view", "add_to_cart", "order")

_session = None
_statements: dict[str, Any] = {}
_connecting = threading.Lock()


def enabled() -> bool:
    return bool(settings.cassandra_hosts)


def _schema(session, keyspace: str) -> None:
    session.execute(
        f"CREATE KEYSPACE IF NOT EXISTS {keyspace} "
        "WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1}"
    )
    session.execute(
        f"CREATE TABLE IF NOT EXISTS {keyspace}.product_events ("
        "product_id int, day date, at timeuuid, type text, user_id text, "
        "PRIMARY KEY ((product_id, day), at)) WITH CLUSTERING ORDER BY (at DESC)"
    )
    session.execute(
        f"CREATE TABLE IF NOT EXISTS {keyspace}.product_daily ("
        "product_id int, day date, type text, n counter, "
        "PRIMARY KEY ((product_id), day, type)) WITH CLUSTERING ORDER BY (day DESC, type ASC)"
    )


def connect() -> bool:
    """Open the session once per process. Safe to call from a background thread."""
    global _session
    if _session is not None:
        return True
    if not enabled() or breaker.is_open:
        return False
    with _connecting:
        if _session is not None:
            return True
        try:
            from cassandra.cluster import EXEC_PROFILE_DEFAULT, Cluster, ExecutionProfile
            from cassandra.policies import DCAwareRoundRobinPolicy, TokenAwarePolicy

            keyspace = settings.cassandra_keyspace
            # Token-aware: each write goes straight to a replica that owns the partition.
            profile = ExecutionProfile(
                load_balancing_policy=TokenAwarePolicy(DCAwareRoundRobinPolicy(local_dc="datacenter1")),
                request_timeout=2,
            )
            cluster = Cluster(
                [h.strip() for h in settings.cassandra_hosts.split(",") if h.strip()],
                connect_timeout=2,
                protocol_version=4,
                execution_profiles={EXEC_PROFILE_DEFAULT: profile},
            )
            session = cluster.connect()
            _schema(session, keyspace)
            session.set_keyspace(keyspace)
            _statements["event"] = session.prepare(
                "INSERT INTO product_events (product_id, day, at, type, user_id) VALUES (?, ?, ?, ?, ?)"
            )
            _statements["count"] = session.prepare(
                "UPDATE product_daily SET n = n + 1 WHERE product_id = ? AND day = ? AND type = ?"
            )
            _statements["daily"] = session.prepare(
                "SELECT day, type, n FROM product_daily WHERE product_id = ? AND day >= ?"
            )
            _session = session
            logger.info("events.connected")
            return True
        except Exception as exc:  # noqa: BLE001
            breaker.trip("connect", exc)
            return False


_connector: threading.Thread | None = None


def connect_in_background() -> None:
    """Start at most one connect thread per process (not one per request)."""
    global _connector
    if not enabled() or (_connector is not None and _connector.is_alive()):
        return
    _connector = threading.Thread(target=connect, name="cassandra-connect", daemon=True)
    _connector.start()


def _failed(exc: BaseException) -> None:
    EVENTS.labels(result="dropped").inc()
    breaker.trip("write", exc)


def record(product_id: int, kind: str, user_id: str | None = None) -> bool:
    """Queue one event. Never blocks on Cassandra and never raises."""
    if _session is None:
        if enabled() and not breaker.is_open:
            connect_in_background()
        EVENTS.labels(result="dropped").inc()
        return False
    if breaker.is_open:
        EVENTS.labels(result="dropped").inc()
        return False
    now = datetime.now(UTC)
    try:
        from cassandra.util import uuid_from_time

        at = uuid_from_time(now)
        for future in (
            _session.execute_async(_statements["event"], (product_id, now.date(), at, kind, user_id)),
            _session.execute_async(_statements["count"], (product_id, now.date(), kind)),
        ):
            future.add_errback(_failed)
    except Exception as exc:  # noqa: BLE001
        _failed(exc)
        return False
    EVENTS.labels(result="written").inc()
    return True


def daily(product_id: int, days: int) -> list[dict[str, Any]] | None:
    """Counts per day and type for the last ``days`` days, or None if unavailable."""
    if not connect():
        return None
    since = date.today() - timedelta(days=days - 1)

    def run():
        rows = _session.execute(_statements["daily"], (product_id, since), timeout=2)
        out: dict[str, dict[str, Any]] = {}
        for row in rows:
            day = str(row.day)
            out.setdefault(day, {"day": day, **{t: 0 for t in TYPES}})[row.type] = row.n
        return sorted(out.values(), key=lambda d: d["day"])

    return breaker.call("read", run, None)
