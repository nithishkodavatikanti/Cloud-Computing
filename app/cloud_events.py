"""Business events to Amazon EventBridge (AWS only).

The shop publishes facts ("OrderPlaced", "OtpRequested") to its own event bus.
Rules on the bus start serverless work the web app should not wait for:

* OrderPlaced  -> Step Functions "order fulfilment" (confirmation email,
                  then Shipped, then Delivered, with retries).
* OtpRequested -> Lambda that emails the one-time code through Amazon SES.

Publishing never blocks a request: events go to a small thread pool and a
failure is only logged and counted. With EVENT_BUS_NAME empty (local) nothing
is sent. Credentials come from EKS Pod Identity.
"""

from __future__ import annotations

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from .config import settings
from .metrics import CLOUD_EVENTS

logger = logging.getLogger(settings.app_name)
SOURCE = "cloudshop.api"

_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="eventbridge")
_client = None


def enabled() -> bool:
    return bool(settings.event_bus_name)


def _events():
    global _client
    if _client is None:
        import boto3
        from botocore.config import Config

        _client = boto3.client(
            "events",
            region_name=settings.aws_region or None,
            config=Config(connect_timeout=2, read_timeout=3, retries={"max_attempts": 3, "mode": "standard"}),
        )
    return _client


def _send(detail_type: str, detail: dict[str, Any]) -> None:
    try:
        result = _events().put_events(
            Entries=[
                {
                    "Source": SOURCE,
                    "DetailType": detail_type,
                    "Detail": json.dumps(detail, default=str),
                    "EventBusName": settings.event_bus_name,
                }
            ]
        )
        if result.get("FailedEntryCount"):
            raise RuntimeError(result["Entries"][0].get("ErrorMessage", "rejected"))
        CLOUD_EVENTS.labels(type=detail_type, result="sent").inc()
    except Exception as exc:  # noqa: BLE001
        CLOUD_EVENTS.labels(type=detail_type, result="failed").inc()
        logger.warning("eventbridge.failed", extra={"type": detail_type, "error": str(exc)[:200]})


def publish(detail_type: str, detail: dict[str, Any]) -> bool:
    """Queue an event for EventBridge. Returns False when the bus is not configured."""
    if not enabled():
        return False
    _pool.submit(_send, detail_type, detail)
    return True
