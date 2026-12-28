"""Send CloudShop emails through Amazon SES.

Two callers:
* EventBridge rule "OtpRequested": event["detail"] = {"email", "code"}.
* Step Functions order workflow: {"kind": "order_confirmation", "orderNumber", "email", "total"}.

With no SENDER configured (or SES still in its sandbox and the address not
verified) the email is logged instead, so the workflow never stalls on mail.
"""

import json
import logging
import os

import boto3
from botocore.exceptions import ClientError

log = logging.getLogger()
log.setLevel(logging.INFO)
ses = boto3.client("sesv2")
SENDER = os.environ.get("SENDER", "")
SHOP_URL = os.environ.get("SHOP_URL", "")


def _message(event):
    if "detail" in event:  # straight from EventBridge
        d = event["detail"]
        return d["email"], "Your CloudShop code", (
            f"Your CloudShop code is {d['code']}.\nIt is valid for 5 minutes. If you did not ask for it, ignore this email."
        )
    if event.get("kind") == "order_confirmation":
        return event["email"], f"Order {event['orderNumber']} confirmed", (
            f"Thank you for your order {event['orderNumber']} (total EUR {event['total']:.2f}).\n"
            f"We will email you when it ships. Track it at {SHOP_URL}/orders"
        )
    raise ValueError(f"Unknown email request: {json.dumps(event)[:200]}")


def handler(event, _context):
    to, subject, body = _message(event)
    if not SENDER:
        log.info("email.skipped no SENDER configured: to=%s subject=%s", to, subject)
        return {"sent": False, "reason": "no sender"}
    try:
        ses.send_email(
            FromEmailAddress=SENDER,
            Destination={"ToAddresses": [to]},
            Content={"Simple": {"Subject": {"Data": subject}, "Body": {"Text": {"Data": body}}}},
        )
    except ClientError as exc:
        code = exc.response["Error"]["Code"]
        if code in ("MessageRejected", "MailFromDomainNotVerifiedException"):  # SES sandbox
            log.warning("email.rejected to=%s code=%s", to, code)
            return {"sent": False, "reason": code}
        raise  # throttling and other errors: let the caller retry
    log.info("email.sent to=%s subject=%s", to, subject)
    return {"sent": True}
