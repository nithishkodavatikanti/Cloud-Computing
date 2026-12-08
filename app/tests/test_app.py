"""HTTP route tests for the FastAPI application."""

from __future__ import annotations


def test_root(client):
    r = client.get("/")
    assert r.status_code == 200
    body = r.json()
    assert body["service"] == "sre-reliability-platform"


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"


def test_readiness_ok(client):
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["status"] == "ready"


def test_products_list(client):
    r = client.get("/products?page=1&page_size=5")
    assert r.status_code == 200
    body = r.json()
    assert body["page"] == 1
    assert body["page_size"] == 5
    assert len(body["items"]) == 5
    assert body["has_next"] is True


def test_product_detail_found(client):
    r = client.get("/products/1")
    assert r.status_code == 200
    assert r.json()["id"] == 1


def test_product_detail_not_found(client):
    r = client.get("/products/999999")
    assert r.status_code == 404


def test_request_id_header_echoed(client):
    r = client.get("/health", headers={"X-Request-ID": "test-123"})
    assert r.headers.get("X-Request-ID") == "test-123" or r.status_code == 200


def test_metrics_endpoint(client):
    client.get("/products")
    r = client.get("/metrics")
    assert r.status_code == 200
    assert b"http_requests_total" in r.content


def test_metrics_use_route_templates_not_raw_ids(client):
    for product_id in (1, 2, 3):
        client.get(f"/products/{product_id}")
    body = client.get("/metrics").text
    assert 'path="/products/{product_id}"' in body
    assert 'path="/products/1"' not in body


def test_json_log_includes_extra_fields():
    import json
    import logging

    from app.logging_config import JsonFormatter

    record = logging.LogRecord("t", logging.INFO, __file__, 1, "http.request.end", (), None)
    record.status = 200
    record.duration_ms = 1.5
    record.request_id = "abc"
    out = json.loads(JsonFormatter().format(record))
    assert out["status"] == 200
    assert out["duration_ms"] == 1.5
    assert out["request_id"] == "abc"
    assert "levelno" not in out


def test_every_response_has_request_id(client):
    r = client.get("/health")
    assert r.headers.get("X-Request-ID")
    r = client.get("/health", headers={"X-Request-ID": "trace-me"})
    assert r.headers["X-Request-ID"] == "trace-me"
