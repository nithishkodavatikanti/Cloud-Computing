"""Locust load test for the shop API.

Simulates the real customer journey: browse the catalogue, open products and,
for a share of users, sign in and place an order.

Local Docker stack (demo login, API at the root):

    locust -f load-testing/locustfile.py --host http://localhost:8080

AWS (API behind CloudFront under /api, real Cognito tokens):

    export COGNITO_REGION=eu-central-1
    export COGNITO_CLIENT_ID=$(terraform -chdir=terraform/environments/dev output -raw cognito_user_pool_client_id)
    export LOADTEST_USERNAME=loadtest@example.com LOADTEST_PASSWORD='...'   # a confirmed customer
    locust -f load-testing/locustfile.py --host "$(terraform -chdir=terraform/environments/dev output -raw api_base_url)"

Headless run with CSV + HTML report (see scripts/load-test.sh):

    locust -f load-testing/locustfile.py --host <url> --headless -u 300 -r 10 -t 15m \
        --csv load-testing/results/run --html load-testing/results/run.html

Without Cognito settings the buyers use the local demo token, which only
works against a local backend (DEV_AUTH). Browsing works everywhere.
"""

from __future__ import annotations

import os
import random

import requests
from locust import HttpUser, between, events, task

ADDRESS = {
    "fullName": "Load Test",
    "email": "loadtest@example.com",
    "street": "Teststrasse 1",
    "postalCode": "10115",
    "city": "Berlin",
    "country": "Germany",
}

_token: str | None = None
_product_ids: list[int] = []


def _cognito_token() -> str | None:
    """Get one access token for the whole run (Cognito USER_PASSWORD_AUTH, plain HTTPS)."""
    client_id = os.environ.get("COGNITO_CLIENT_ID")
    username = os.environ.get("LOADTEST_USERNAME")
    password = os.environ.get("LOADTEST_PASSWORD")
    if not (client_id and username and password):
        return None
    region = os.environ.get("COGNITO_REGION", "eu-central-1")
    response = requests.post(
        f"https://cognito-idp.{region}.amazonaws.com/",
        headers={
            "Content-Type": "application/x-amz-json-1.1",
            "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
        },
        json={
            "AuthFlow": "USER_PASSWORD_AUTH",
            "ClientId": client_id,
            "AuthParameters": {"USERNAME": username, "PASSWORD": password},
        },
        timeout=10,
    )
    response.raise_for_status()
    return response.json()["AuthenticationResult"]["AccessToken"]


@events.test_start.add_listener
def _setup(environment, **_kwargs):
    global _token
    _token = _cognito_token() or "demo:loadtest:customer"
    try:
        listing = requests.get(f"{environment.host}/products?page_size=100", timeout=10).json()
        _product_ids.extend(p["id"] for p in listing["items"])
    except Exception:  # noqa: BLE001 - fall back to the seeded ids
        _product_ids.extend(range(1, 9))


class Shopper(HttpUser):
    """Browses most of the time; about one request in ten is an order."""

    wait_time = between(1, 3)

    @task(6)
    def list_products(self):
        page = random.randint(1, 3)
        self.client.get(f"/products?page={page}&page_size=12", name="/products")

    @task(2)
    def search(self):
        term = random.choice(["shirt", "lamp", "mug", "bag", "book"])
        self.client.get(f"/products?search={term}", name="/products?search")

    @task(4)
    def product_detail(self):
        self.client.get(f"/products/{random.choice(_product_ids)}", name="/products/:id")

    @task(1)
    def checkout(self):
        headers = {"Authorization": f"Bearer {_token}"}
        body = {
            "items": [{"productId": random.choice(_product_ids), "quantity": 1}],
            "shippingAddress": ADDRESS,
            "paymentMethod": "card",
        }
        with self.client.post("/orders", json=body, headers=headers, name="/orders", catch_response=True) as r:
            if r.status_code == 409:  # sold out is correct shop behaviour, not a failure
                r.success()
        self.client.get("/orders", headers=headers, name="/orders (history)")
