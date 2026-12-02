"""Tests for Cognito-protected API behavior without calling AWS."""

from __future__ import annotations

from app.auth import get_current_user


def test_auth_me_requires_bearer_token(client):
    response = client.get("/auth/me")
    assert response.status_code == 401


def test_auth_me_returns_customer_role(client):
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: {
        "sub": "customer-test-id",
        "username": "customer@example.com",
        "email": "customer@example.com",
        "cognito:groups": ["customer"],
    }
    try:
        response = client.get("/auth/me")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["role"] == "customer"
    assert response.json()["authenticated"] is True


def test_customer_cannot_call_admin_seed(client):
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: {
        "sub": "customer-test-id",
        "cognito:groups": ["customer"],
    }
    try:
        response = client.post("/admin/seed")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 403


def test_admin_can_call_admin_seed(client):
    from app.main import app

    app.dependency_overrides[get_current_user] = lambda: {
        "sub": "admin-test-id",
        "cognito:groups": ["admin"],
    }
    try:
        response = client.post("/admin/seed")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()["status"] == "reseeded"
