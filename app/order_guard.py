"""Checks that run before an order touches stock.

* The rate limit itself (a fixed-window count per customer) runs inside the
  stock gate's Lua script, in the same Redis round trip (app/stock_gate.py).
  If Redis is down it is skipped: losing the limit beats losing the shop.
* ``request_hash``: fingerprint of an order body, so a retry with the same
  Idempotency-Key but a different body is refused instead of replayed.
"""

from __future__ import annotations

import hashlib
import re

from .schemas import OrderCreate

KEY_PATTERN = re.compile(r"^[A-Za-z0-9_\-:.]{8,64}$")


def valid_key(value: str) -> bool:
    return bool(KEY_PATTERN.fullmatch(value))


def request_hash(body: OrderCreate) -> str:
    return hashlib.sha256(body.model_dump_json().encode()).hexdigest()
