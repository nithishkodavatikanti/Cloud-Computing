"""Move an order to a new status through the shop API (Step Functions task).

Calls PUT {API_URL}/internal/orders/{orderNumber}/status with the service key
from Secrets Manager. Any non-2xx answer raises, so Step Functions retries
with back-off and finally takes the Catch path (alert email).
"""

import json
import os
import urllib.request

import boto3

API_URL = os.environ["API_URL"].rstrip("/")
SECRET_ARN = os.environ["SERVICE_KEY_SECRET_ARN"]
_key = None


def _service_key():
    global _key
    if _key is None:  # cached for the life of the Lambda container
        _key = boto3.client("secretsmanager").get_secret_value(SecretId=SECRET_ARN)["SecretString"]
    return _key


def handler(event, _context):
    number, status = event["orderNumber"], event["status"]
    request = urllib.request.Request(
        f"{API_URL}/internal/orders/{number}/status",
        data=json.dumps({"status": status}).encode(),
        method="PUT",
        headers={"Content-Type": "application/json", "X-Service-Key": _service_key()},
    )
    with urllib.request.urlopen(request, timeout=10) as response:  # raises on 4xx/5xx
        order = json.loads(response.read())
    return {"orderNumber": order["id"], "status": order["status"]}
