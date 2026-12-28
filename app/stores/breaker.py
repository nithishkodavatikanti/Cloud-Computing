"""A small circuit breaker for optional stores.

closed  -> calls go through.
open    -> after a failure, calls return the fallback at once for
           ``cooldown`` seconds (no waiting on a dead server).
half-open -> after the cooldown the next call tries again; success closes.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from typing import TypeVar

from ..config import settings
from ..metrics import STORE_AVAILABLE, STORE_ERRORS

logger = logging.getLogger(settings.app_name)
T = TypeVar("T")


class Breaker:
    def __init__(self, name: str, cooldown: float = 10.0) -> None:
        self.name = name
        self.cooldown = cooldown
        self._open_until = 0.0
        self._lock = threading.Lock()

    @property
    def is_open(self) -> bool:
        return time.monotonic() < self._open_until

    def call(self, op: str, fn: Callable[[], T], fallback: T) -> T:
        if self.is_open:
            return fallback
        try:
            result = fn()
        except Exception as exc:  # noqa: BLE001  (any driver error opens the breaker)
            self.trip(op, exc)
            return fallback
        STORE_AVAILABLE.labels(store=self.name).set(1)
        return result

    def trip(self, op: str, exc: BaseException) -> None:
        with self._lock:
            self._open_until = time.monotonic() + self.cooldown
        STORE_AVAILABLE.labels(store=self.name).set(0)
        STORE_ERRORS.labels(store=self.name, op=op).inc()
        logger.warning("store.failed", extra={"store": self.name, "op": op, "error": str(exc)[:200]})

    def reset(self) -> None:
        self._open_until = 0.0
