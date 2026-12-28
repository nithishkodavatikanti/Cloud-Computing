"""Checks that run before an order touches stock.

* ``rate_limited``: a fixed-window counter in Redis, so one customer (or a bot
  with one account) cannot fire hundreds of order attempts per second. If
  Redis is down the check is skipped: losing the limit is better than losing
  the shop.
* ``request_hash``: fingerprint of an order body, so a retry with the same
  Idempotency-Key but a different body is refused instead of replayed.
"""

from __future__ import annotations

import hashlib
import logging
import re
import time

from redis.exceptions import RedisError

from . import cache
from .config import settings
from .schemas import OrderCreate

logger = logging.getLogger(settings.app_name)

KEY_PATTERN = re.compile(r"^[A-Za-z0-9_\-:.]{8,64}$")


def valid_key(value: str) -> bool:
    return bool(KEY_PATTERN.fullmatch(value))


def request_hash(body: OrderCreate) -> str:
    return hashlib.sha256(body.model_dump_json().encode()).hexdigest()


def rate_limited(user_id: str) -> int:
    """Seconds to wait if ``user_id`` is over the limit, else 0."""
    limit, window = settings.order_rate_limit, settings.order_rate_window_seconds
    if limit <= 0:
        return 0
    client = cache.get_client()
    if client is None:
        return 0
    now = int(time.time())
    key = f"ratelimit:orders:{user_id}:{now // window}"
    try:
        count = client.incr(key)
        if count == 1:
            client.expire(key, window)
    except RedisError as exc:
        logger.warning("order_guard.rate_limit_skipped", extra={"error": str(exc)})
        return 0
    return window - now % window if count > limit else 0
