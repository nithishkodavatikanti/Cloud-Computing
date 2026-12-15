"""Redis stock gate for flash sales.

When thousands of buyers want the same product, sending them all to Postgres
makes them queue on one row lock. The gate keeps a counter per product in
Redis (``stock:gate:<id>``) and reserves items with one atomic Lua script:

* enough stock  -> counters go down, the order continues to Postgres;
* not enough    -> instant "sold out", Postgres is never touched.

So at most ``stock`` requests reach the database, however many people click.

Postgres stays the source of truth: the order still runs
``UPDATE ... WHERE stock >= n``, so a wrong counter can never oversell.
If Redis is down the gate is skipped and orders go straight to Postgres.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping

from redis.exceptions import RedisError

from . import cache
from .config import settings
from .metrics import STOCK_GATE

logger = logging.getLogger(settings.app_name)

GATE_TTL_SECONDS = 300  # counters re-load from Postgres at least every 5 minutes

# KEYS = gate keys, ARGV = quantities (same order).
# Returns {1} reserved, {0, i, left} not enough of KEYS[i], {-1, i} KEYS[i] not loaded.
_RESERVE = """
for i, key in ipairs(KEYS) do
  local left = redis.call('GET', key)
  if not left then return {-1, i} end
  if tonumber(left) < tonumber(ARGV[i]) then return {0, i, tonumber(left)} end
end
for i, key in ipairs(KEYS) do
  redis.call('DECRBY', key, ARGV[i])
end
return {1}
"""

# Give items back, but only to counters that still exist: a reset counter
# re-loads the true value from Postgres anyway.
_RELEASE = """
for i, key in ipairs(KEYS) do
  if redis.call('EXISTS', key) == 1 then redis.call('INCRBY', key, ARGV[i]) end
end
return 1
"""


class SoldOut(Exception):
    def __init__(self, product_id: int, left: int) -> None:
        super().__init__(f"Only {left} left of product {product_id}")
        self.product_id = product_id
        self.left = left


def key(product_id: int) -> str:
    return f"stock:gate:{product_id}"


def reserve(wanted: Mapping[int, int], load_stock) -> bool:
    """Reserve ``wanted`` ({product_id: quantity}) in Redis.

    ``load_stock(ids)`` returns {product_id: stock} from Postgres for counters
    that are not loaded yet. Returns True when reserved, False when Redis is
    unavailable (the caller then relies on Postgres alone). Raises SoldOut.
    """
    client = cache.get_client()
    if client is None:
        STOCK_GATE.labels(result="bypass").inc()
        return False
    ids = sorted(wanted)
    keys = [key(pid) for pid in ids]
    quantities = [wanted[pid] for pid in ids]
    try:
        for _ in range(3):
            result = client.eval(_RESERVE, len(keys), *keys, *quantities)
            if result[0] == 1:
                STOCK_GATE.labels(result="reserved").inc()
                return True
            if result[0] == 0:
                STOCK_GATE.labels(result="sold_out").inc()
                raise SoldOut(ids[result[1] - 1], int(result[2]))
            # Counters not loaded yet: load from Postgres. NX so a counter that
            # another request just loaded (and maybe already used) is kept.
            for pid, stock in load_stock(ids).items():
                client.set(key(pid), stock, nx=True, ex=GATE_TTL_SECONDS)
        # Products missing from Postgres never get a counter: let Postgres answer.
        return False
    except RedisError as exc:
        STOCK_GATE.labels(result="bypass").inc()
        logger.warning("stock_gate.unavailable", extra={"error": str(exc)})
        return False


def release(wanted: Mapping[int, int]) -> None:
    """Give a reservation back (the order failed after reserving)."""
    client = cache.get_client()
    if client is None:
        return
    try:
        ids = sorted(wanted)
        client.eval(_RELEASE, len(ids), *(key(pid) for pid in ids), *(wanted[pid] for pid in ids))
    except RedisError as exc:
        logger.warning("stock_gate.release_failed", extra={"error": str(exc)})


def reset(*product_ids: int) -> None:
    """Forget counters after an admin change; the next order re-loads them."""
    client = cache.get_client()
    if client is None or not product_ids:
        return
    try:
        client.delete(*(key(pid) for pid in product_ids))
    except RedisError as exc:
        logger.warning("stock_gate.reset_failed", extra={"error": str(exc)})
