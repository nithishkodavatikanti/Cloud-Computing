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
import time
from collections.abc import Mapping

from redis.exceptions import RedisError

from . import cache
from .config import settings
from .metrics import STOCK_GATE

logger = logging.getLogger(settings.app_name)

GATE_TTL_SECONDS = 300  # counters re-load from Postgres at least every 5 minutes

# KEYS[1] = this window's rate-limit hash, KEYS[2..] = gate keys.
# ARGV[1] = rate limit (0 = no check), ARGV[2] = window seconds, ARGV[3] = buyer,
# ARGV[4..] = quantities.
# Returns {1} reserved, {0, i, left} not enough of product i, {-1, i} product i
# not loaded, {-2, ttl} buyer over the rate limit.
# The rate limit lives in the same script so a flash-sale attempt costs ONE
# Redis round trip, and all buyers share ONE hash per window: a key with its
# own expiry per buyer (25,000 in a sale) cost about 15 % of the throughput.
_RESERVE = """
local limit = tonumber(ARGV[1])
if limit > 0 then
  local count = redis.call('HINCRBY', KEYS[1], ARGV[3], 1)
  if count == 1 and redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
  if count > limit then return {-2, redis.call('TTL', KEYS[1])} end
end
for i = 2, #KEYS do
  local left = redis.call('GET', KEYS[i])
  if not left then return {-1, i - 1} end
  if tonumber(left) < tonumber(ARGV[i + 2]) then return {0, i - 1, tonumber(left)} end
end
for i = 2, #KEYS do
  redis.call('DECRBY', KEYS[i], ARGV[i + 2])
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


class RateLimited(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__(f"Rate limited for {retry_after} s")
        self.retry_after = retry_after


class SoldOut(Exception):
    def __init__(self, product_id: int, left: int) -> None:
        super().__init__(f"Only {left} left of product {product_id}")
        self.product_id = product_id
        self.left = left


def key(product_id: int) -> str:
    return f"stock:gate:{product_id}"


def reserve(wanted: Mapping[int, int], load_stock, buyer: str = "", rate_limit: int = 0, window: int = 10) -> bool:
    """Reserve ``wanted`` ({product_id: quantity}) in Redis.

    ``load_stock(ids)`` returns {product_id: stock} from Postgres for counters
    that are not loaded yet. Returns True when reserved, False when Redis is
    unavailable (the caller then relies on Postgres alone). Raises SoldOut,
    or RateLimited when ``buyer`` made more than ``rate_limit`` attempts in
    the current ``window``.
    """
    client = cache.get_client()
    if client is None:
        STOCK_GATE.labels(result="bypass").inc()
        return False
    ids = sorted(wanted)
    keys = [key(pid) for pid in ids]
    quantities = [wanted[pid] for pid in ids]
    limit = rate_limit if buyer else 0
    rate_key = f"ratelimit:orders:{int(time.time()) // window}"
    try:
        for _ in range(3):
            result = client.eval(_RESERVE, len(keys) + 1, rate_key, *keys, limit, window, buyer or "-", *quantities)
            limit = 0  # a retry after loading counters is the same attempt
            if result[0] == -2:
                STOCK_GATE.labels(result="rate_limited").inc()
                raise RateLimited(max(1, int(result[1])))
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
