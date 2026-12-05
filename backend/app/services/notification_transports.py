"""Optional notification providers. Transport results distinguish acceptance from delivery."""

import base64
import hmac
import importlib.util
import json
import os
import re
from dataclasses import dataclass, field
from datetime import datetime
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


RESEND_SEND_URL = "https://api.resend.com/emails"
PUSH_ENDPOINTS = {
    "fcm.googleapis.com": "/fcm/send/",
    "updates.push.services.mozilla.com": "/wpush/v2/",
}
MAIL_EVENTS = {
    "email.delivered", "email.failed", "email.bounced", "email.suppressed", "email.complained",
}


@dataclass(frozen=True)
class ChannelSettings:
    site_origin: str = ""
    email_api_key: str = field(default="", repr=False)
    email_from: str = ""
    email_webhook_secret: str = field(default="", repr=False)
    push_key: str = field(default="", repr=False)
    push_subject: str = ""
    push_public_key: str | None = None

    @property
    def channels(self):
        return {
            "in_app": True,
            "email": bool(self.site_origin and self.email_api_key and self.email_from),
            "push": self.push_public_key is not None,
        }


@dataclass(frozen=True)
class TransportResult:
    disposition: str
    status: str
    provider_id: str | None = None
    retry_after: int = 0


def _base64url(value):
    if not re.fullmatch(r"[A-Za-z0-9_-]+={0,2}", value):
        raise ValueError("Invalid base64url value.")
    return base64.b64decode(value + ("=" * (-len(value) % 4)), altchars=b"-_", validate=True)


def _https_origin(value):
    try:
        parsed = urlsplit(value)
        if (parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password
                and parsed.path in ("", "/") and not parsed.query and not parsed.fragment):
            return f"https://{parsed.netloc}"
    except ValueError:
        pass
    return ""


def load_channel_settings():
    site_origin = _https_origin(os.getenv("APP_SITE_URL", "").strip())
    push_key = os.getenv("NOTIFICATION_VAPID_PRIVATE_KEY", "").strip()
    push_subject = os.getenv("NOTIFICATION_VAPID_SUBJECT", "").strip()
    push_public_key = None
    if push_key and (re.fullmatch(r"mailto:[^\s@]+@[^\s@]+", push_subject) or _https_origin(push_subject)):
        try:
            private_bytes = _base64url(push_key)
            if len(private_bytes) == 32 and importlib.util.find_spec("pywebpush"):
                private_key = ec.derive_private_key(int.from_bytes(private_bytes, "big"), ec.SECP256R1())
                public_bytes = private_key.public_key().public_bytes(
                    serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint,
                )
                push_public_key = base64.urlsafe_b64encode(public_bytes).decode().rstrip("=")
        except (ValueError, ImportError):
            pass
    return ChannelSettings(
        site_origin=site_origin,
        email_api_key=os.getenv("NOTIFICATION_RESEND_API_KEY", "").strip(),
        email_from=os.getenv("NOTIFICATION_EMAIL_FROM", "").strip(),
        email_webhook_secret=os.getenv("NOTIFICATION_RESEND_WEBHOOK_SECRET", "").strip(),
        push_key=push_key,
        push_subject=push_subject,
        push_public_key=push_public_key,
    )


def validate_push_subscription(subscription):
    endpoint = subscription["endpoint"]
    if re.search(r"[\x00-\x20\x7f\\]", endpoint):
        raise ValueError("Invalid browser push endpoint.")
    parsed = urlsplit(endpoint)
    prefix = PUSH_ENDPOINTS.get(parsed.hostname)
    if (parsed.scheme != "https" or not prefix or parsed.netloc != parsed.hostname or parsed.query
            or parsed.fragment or not parsed.path.startswith(prefix)
            or not re.fullmatch(r"[A-Za-z0-9_~.:-]{1,1800}", parsed.path[len(prefix):])):
        raise ValueError("This browser push provider is unsupported.")
    keys = subscription["keys"]
    p256dh = _base64url(keys["p256dh"])
    auth = _base64url(keys["auth"])
    if len(auth) != 16 or len(p256dh) != 65 or p256dh[0] != 4:
        raise ValueError("Invalid browser push keys.")
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), p256dh)
    return endpoint


def _http_result(response, *, push=False):
    status = response.status_code
    if 200 <= status < 300:
        if push:
            return TransportResult("sent", f"http_{status}")
        try:
            provider_id = response.json().get("id")
        except (AttributeError, ValueError):
            provider_id = None
        if isinstance(provider_id, str) and 1 <= len(provider_id) <= 160:
            return TransportResult("sent", f"http_{status}", provider_id)
        return TransportResult("temporary", "missing_provider_id")
    if push and status in {404, 410}:
        return TransportResult("permanent", "subscription_expired")
    conflict_retry = False
    if not push and status == 409:
        try:
            conflict_retry = response.json().get("name") == "concurrent_idempotent_requests"
        except (AttributeError, ValueError):
            pass
    if status in {408, 425, 429} or status >= 500 or conflict_retry:
        retry_after = response.headers.get("retry-after", "")
        delay = min(int(retry_after), 3600) if retry_after.isascii() and retry_after.isdecimal() and len(retry_after) <= 8 else 0
        return TransportResult("temporary", f"http_{status}", retry_after=delay)
    return TransportResult("permanent", f"http_{status}")


def send_email(client, settings, delivery_id, address, payload):
    # Resend accepts a stable idempotency key for 24 hours.
    response = client.post(
        RESEND_SEND_URL,
        headers={"Authorization": f"Bearer {settings.email_api_key}",
                 "Idempotency-Key": f"career-compass/{delivery_id}"},
        json={
            "from": settings.email_from,
            "to": [address],
            "subject": payload["title"],
            "text": (f"{payload['summary']}\n\n{settings.site_origin}{payload['url']}\n\n"
                     f"Manage notification preferences: {settings.site_origin}/notifications"),
        },
    )
    return _http_result(response)


def send_push(client, settings, delivery_id, subscription, payload, ttl):
    # Restrict outbound requests to supported push gateways before encoding or sending.
    endpoint = validate_push_subscription(subscription)
    from py_vapid import Vapid, VapidException
    from pywebpush import WebPushException, WebPusher

    parsed = urlsplit(endpoint)
    try:
        signer = Vapid.from_raw(settings.push_key.encode())
        headers = signer.sign({"aud": f"https://{parsed.netloc}", "sub": settings.push_subject})
    except VapidException as error:
        raise ValueError("Browser push signing configuration is invalid.") from error
    topic = base64.urlsafe_b64encode(delivery_id.bytes).decode().rstrip("=")
    headers.update({"TTL": str(ttl), "Topic": topic, "Content-Encoding": "aes128gcm"})
    content = json.dumps({
        "id": str(delivery_id), "title": "Career Compass AI", "body": "A new update is ready in your workspace.",
        "url": "/notifications",
    }).encode()
    try:
        encrypted = WebPusher(subscription).encode(content, "aes128gcm")["body"]
    except WebPushException as error:
        raise ValueError("Browser push payload cannot be encoded.") from error
    return _http_result(client.post(endpoint, headers=headers, content=encrypted), push=True)


def verified_email_receipt(raw, headers, secret, now: datetime):
    message_id = headers.get("svix-id", "")
    timestamp = headers.get("svix-timestamp", "")
    signatures = headers.get("svix-signature", "")
    if not message_id or not timestamp or not signatures or not secret.startswith("whsec_"):
        raise ValueError("Missing receipt signature.")
    if (not timestamp.isascii() or not timestamp.isdecimal() or len(timestamp) > 12
            or abs(now.timestamp() - int(timestamp)) > 300):
        raise ValueError("The receipt timestamp is invalid.")
    key = base64.b64decode(secret[6:], validate=True)
    if not key:
        raise ValueError("Invalid receipt signing key.")
    content = f"{message_id}.{timestamp}.".encode() + raw
    expected = base64.b64encode(hmac.digest(key, content, "sha256")).decode()
    if not any(signature.startswith("v1,") and signature[3:].isascii()
               and hmac.compare_digest(signature[3:], expected) for signature in signatures.split()):
        raise ValueError("The receipt signature is invalid.")
    payload = json.loads(raw)
    if not isinstance(payload, dict) or payload.get("type") not in MAIL_EVENTS:
        return None
    data = payload.get("data")
    provider_id = data.get("email_id") if isinstance(data, dict) else None
    if not isinstance(provider_id, str) or not 1 <= len(provider_id) <= 160:
        raise ValueError("The receipt has no valid email ID.")
    return payload["type"], provider_id, payload.get("created_at")


def notification_client():
    return httpx.Client(timeout=8, follow_redirects=False, trust_env=False)
