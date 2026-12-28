"""Extra data stores, each used for the one job it is best at.

=============  =========================================  =====================
Store          Job                                        When it is down
=============  =========================================  =====================
PostgreSQL     orders, stock, products (ACID)              shop is down (truth)
pgvector       product embeddings, "similar products"     same-category picks
Redis          stock gate, cache, ratings, carts, OTP     DB-only mode
Elasticsearch  fuzzy product search ("hedphones")         SQL LIKE search
MongoDB        reviews as JSON documents                  reviews hidden (503)
Cassandra      product events, heavy write traffic        events dropped
=============  =========================================  =====================

Every store sits behind a circuit breaker (``breaker.py``): after a failure
the store is skipped for a few seconds, so a dead store costs one timeout,
not one timeout per request.
"""
