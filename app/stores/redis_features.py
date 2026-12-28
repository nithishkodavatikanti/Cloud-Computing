"""Small, fast, expiring data in Redis: rating summaries, carts and one-time codes.

* Ratings: a hash per product (count, sum) and one sorted set ranking products
  by average rating. MongoDB keeps every review; Redis keeps the numbers the
  shop shows on every product card, so no aggregation runs per page view.
* Carts: one JSON value per customer with a 7-day TTL (a server-side session),
  so a cart follows the customer from laptop to phone.
* One-time codes: 6 digits, stored only as a hash, valid 5 minutes, 5 tries,
  3 codes per 15 minutes per email. Used for guest order look-up.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets
from typing import Any

from redis.exceptions import RedisError

from .. import cache
from ..config import settings
from . import reviews

logger = logging.getLogger(settings.app_name)

CART_TTL = 7 * 24 * 3600
OTP_TTL, OTP_TRIES, OTP_PER_WINDOW, OTP_WINDOW = 300, 5, 3, 900
TOKEN_TTL = 600
TOP_KEY = "ratings:top"


class Unavailable(Exception):
    """Redis is off or down."""


class TooMany(Exception):
    """Too many codes or tries."""


def _redis():
    client = cache.get_client()
    if client is None:
        raise Unavailable()
    return client


# --- ratings -----------------------------------------------------------------
def _rating_key(product_id: int) -> str:
    return f"rating:{product_id}"


def add_rating(product_id: int, rating: int) -> None:
    try:
        r = _redis()
        if not r.hgetall(_rating_key(product_id)):
            _reload_rating(product_id)  # first touch since a restart: count from MongoDB
            return  # the new review is already in MongoDB, so it is counted
        n = r.hincrby(_rating_key(product_id), "n", 1)
        total = r.hincrby(_rating_key(product_id), "sum", rating)
        r.zadd(TOP_KEY, {str(product_id): total / n})
    except (Unavailable, RedisError) as exc:
        logger.warning("ratings.update_skipped", extra={"error": str(exc)})


def _reload_rating(product_id: int) -> tuple[int, int]:
    n, total = reviews.summary(product_id)
    try:
        r = _redis()
        r.hset(_rating_key(product_id), mapping={"n": n, "sum": total})
        if n:
            r.zadd(TOP_KEY, {str(product_id): total / n})
    except (Unavailable, RedisError):
        pass
    return n, total


def rating(product_id: int) -> dict[str, Any]:
    """{"average": 4.3, "count": 12}. Redis first, MongoDB if Redis has nothing."""
    try:
        raw = _redis().hgetall(_rating_key(product_id))
    except (Unavailable, RedisError):
        raw = {}
    if raw:
        n, total = int(raw.get("n", 0)), int(raw.get("sum", 0))
    else:
        try:
            n, total = _reload_rating(product_id)
        except reviews.Unavailable:
            n, total = 0, 0
    return {"average": round(total / n, 2) if n else None, "count": n}


def top_rated(limit: int) -> list[tuple[int, float]]:
    try:
        return [(int(pid), float(score)) for pid, score in _redis().zrevrange(TOP_KEY, 0, limit - 1, withscores=True)]
    except (Unavailable, RedisError):
        return []


def forget_ratings(*product_ids: int) -> None:
    try:
        r = _redis()
        for pid in product_ids:
            r.delete(_rating_key(pid))
            r.zrem(TOP_KEY, str(pid))
    except (Unavailable, RedisError):
        pass


# --- carts -------------------------------------------------------------------
def get_cart(user_id: str) -> list[dict[str, Any]]:
    try:
        raw = _redis().get(f"cart:{user_id}")
    except RedisError as exc:
        raise Unavailable() from exc
    return json.loads(raw) if raw else []


def put_cart(user_id: str, items: list[dict[str, Any]]) -> None:
    try:
        if items:
            _redis().setex(f"cart:{user_id}", CART_TTL, json.dumps(items))
        else:
            _redis().delete(f"cart:{user_id}")
    except RedisError as exc:
        raise Unavailable() from exc


# --- one-time codes ----------------------------------------------------------
def _code_hash(email: str, code: str) -> str:
    return hashlib.sha256(f"{email}:{code}".encode()).hexdigest()


def request_code(email: str) -> str:
    """Make a code for ``email``. Returns it so the caller can deliver it."""
    email = email.strip().lower()
    try:
        r = _redis()
        sent = r.incr(f"otp:rate:{email}")
        if sent == 1:
            r.expire(f"otp:rate:{email}", OTP_WINDOW)
        if sent > OTP_PER_WINDOW:
            raise TooMany()
        code = f"{secrets.randbelow(10**6):06d}"
        r.setex(f"otp:code:{email}", OTP_TTL, _code_hash(email, code))
        r.delete(f"otp:tries:{email}")
    except RedisError as exc:
        raise Unavailable() from exc
    return code


def verify_code(email: str, code: str) -> str | None:
    """A short-lived token for ``email`` if ``code`` is right, else None."""
    email = email.strip().lower()
    try:
        r = _redis()
        tries = r.incr(f"otp:tries:{email}")
        if tries == 1:
            r.expire(f"otp:tries:{email}", OTP_TTL)
        if tries > OTP_TRIES:
            raise TooMany()
        stored = r.get(f"otp:code:{email}")
        if stored is None or not hmac.compare_digest(stored, _code_hash(email, code)):
            return None
        r.delete(f"otp:code:{email}", f"otp:tries:{email}")
        token = secrets.token_urlsafe(24)
        r.setex(f"otp:token:{token}", TOKEN_TTL, email)
        return token
    except RedisError as exc:
        raise Unavailable() from exc


def token_email(token: str) -> str | None:
    try:
        return _redis().get(f"otp:token:{token}")
    except RedisError as exc:
        raise Unavailable() from exc
