"""Database engine, session management and resilience helpers.

The ORM models live in :mod:`app.models`; this module owns the engine, the
session factory, retry-with-backoff logic and the health-check ping.
"""

from __future__ import annotations

import logging
import time
from contextlib import contextmanager

from sqlalchemy import Numeric, create_engine, inspect, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .config import settings
from .metrics import DB_AVAILABLE
from .models import Base, Order, OrderItem, Product  # noqa: F401  (re-exported)

logger = logging.getLogger(settings.app_name)

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=settings.db_pool_max,
    max_overflow=0,
    pool_timeout=settings.db_pool_timeout_seconds,
    connect_args={"connect_timeout": settings.db_connect_timeout_seconds},
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


_INIT_LOCK_ID = 727274  # arbitrary app-wide Postgres advisory lock id


def init_db() -> None:
    """Create tables and seed demo products, safely with several workers.

    Every uvicorn worker calls this at startup. On a fresh database they would
    all run CREATE TABLE at once and one would crash. A Postgres advisory lock
    makes the workers take turns; later workers find the work already done.
    """
    if engine.dialect.name != "postgresql":
        _init_db_unlocked()
        return
    with engine.connect() as lock_conn:
        lock_conn.execute(text("SELECT pg_advisory_lock(:id)"), {"id": _INIT_LOCK_ID})
        try:
            _init_db_unlocked()
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": _INIT_LOCK_ID})
            lock_conn.commit()


def _upgrade_products_table() -> None:
    """Bring a ``products`` table from an older version up to date.

    ``create_all`` only creates missing tables; it never changes existing ones.
    """
    if engine.dialect.name != "postgresql":
        return
    columns = {c["name"]: c for c in inspect(engine).get_columns("products")}
    price_type = columns["price"]["type"]
    with engine.begin() as conn:
        # Float is a subclass of Numeric in SQLAlchemy, so check the exact scale.
        if not (isinstance(price_type, Numeric) and getattr(price_type, "scale", None) == 2):
            conn.execute(text("ALTER TABLE products ALTER COLUMN price TYPE NUMERIC(10,2)"))
        conn.execute(text("ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url VARCHAR(500)"))
        conn.execute(text("ALTER TABLE products ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false"))


def _init_db_unlocked() -> None:
    """Create tables and seed demo products if empty (local/dev only)."""
    Base.metadata.create_all(bind=engine)
    _upgrade_products_table()
    with session_scope() as session:
        if session.query(Product).count() == 0:
            session.add_all(
                [
                    Product(
                        name="Wireless Mouse",
                        featured=True,
                        description="Ergonomic 2.4GHz mouse.",
                        price=24.99,
                        stock=120,
                        category="accessories",
                    ),
                    Product(
                        name="Mechanical Keyboard",
                        description="Hot-swappable switches.",
                        price=89.0,
                        stock=40,
                        category="accessories",
                    ),
                    Product(
                        name="USB-C Hub",
                        description="7-in-1 adapter.",
                        price=34.5,
                        stock=200,
                        category="accessories",
                    ),
                    Product(
                        name='27" Monitor',
                        featured=True,
                        description="1440p IPS panel.",
                        price=329.0,
                        stock=25,
                        category="displays",
                    ),
                    Product(
                        name="Webcam 1080p",
                        description="Auto-focus webcam.",
                        price=54.99,
                        stock=80,
                        category="accessories",
                    ),
                    Product(
                        name="Laptop Stand",
                        description="Aluminium adjustable stand.",
                        price=39.0,
                        stock=150,
                        category="accessories",
                    ),
                    Product(
                        name="External SSD 1TB",
                        featured=True,
                        description="USB 3.2 NVMe drive.",
                        price=119.0,
                        stock=60,
                        category="storage",
                    ),
                    Product(
                        name="Noise-cancelling Headphones",
                        featured=True,
                        description="Bluetooth over-ear.",
                        price=199.0,
                        stock=35,
                        category="audio",
                    ),
                ]
            )
            session.commit()
            logger.info("database.seeded", extra={"count": 8})


@contextmanager
def session_scope():
    """Yield a Session with automatic rollback on error and close on exit.

    A ``@contextmanager`` may only yield once, so connect-time resilience is
    handled by ``pool_pre_ping`` plus the retry loop in :func:`ping` rather than
    by re-yielding here.
    """
    session: Session = SessionLocal()
    try:
        yield session
        DB_AVAILABLE.set(1)
    except SQLAlchemyError:
        session.rollback()
        DB_AVAILABLE.set(0)
        raise
    finally:
        session.close()


def ping() -> bool:
    """Retry a lightweight ``SELECT 1`` to check DB reachability."""
    for attempt in range(1, settings.db_retry_attempts + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            DB_AVAILABLE.set(1)
            return True
        except SQLAlchemyError as exc:
            if attempt < settings.db_retry_attempts:
                sleep_for = settings.db_retry_backoff_seconds * attempt
                logger.warning(
                    "database.retry",
                    extra={"attempt": attempt, "sleep_seconds": sleep_for, "error": str(exc)},
                )
                time.sleep(sleep_for)
                continue
    DB_AVAILABLE.set(0)
    return False
