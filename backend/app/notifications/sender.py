"""Sending one web push message to one browser."""

import json
import logging
from enum import StrEnum
from typing import Any, Protocol

from pywebpush import WebPushException, webpush

from app.config import get_settings
from app.models import PushSubscription

logger = logging.getLogger("voicetodo.notifications")


class Outcome(StrEnum):
    SENT = "sent"
    GONE = "gone"  # the browser unsubscribed or the app was removed: forget it
    FAILED = "failed"  # anything else; logged (without the address) and not retried


class PushSender(Protocol):
    def send(self, subscription: PushSubscription, payload: dict[str, Any], ttl: int) -> Outcome:
        """Deliver `payload` (shown by the service worker) to one browser."""
        ...


class WebPushSender:
    """Real sender: signs with the VAPID key and posts to the browser's push service."""

    def send(self, subscription: PushSubscription, payload: dict[str, Any], ttl: int) -> Outcome:
        settings = get_settings()
        try:
            webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                },
                data=json.dumps(payload, ensure_ascii=False),
                vapid_private_key=settings.VAPID_PRIVATE_KEY,
                # pywebpush adds aud/exp to this dict, so pass a fresh one each time.
                vapid_claims={"sub": settings.VAPID_SUBJECT},
                ttl=ttl,
                headers={"Urgency": "high"},
                timeout=10,
            )
        except WebPushException as exc:
            code = exc.response.status_code if exc.response is not None else None
            if code in (404, 410):
                return Outcome.GONE
            # Never log the endpoint or payload: the endpoint identifies a device.
            logger.warning("Web push failed with status %s", code)
            return Outcome.FAILED
        except Exception:  # network errors, bad keys
            logger.exception("Web push failed")
            return Outcome.FAILED
        return Outcome.SENT


def get_push_sender() -> PushSender:
    """FastAPI dependency (tests override it with a fake)."""
    return WebPushSender()
