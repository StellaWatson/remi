"""Web push: turn reminders on/off for a browser, send a test, run the due check."""

import secrets
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.deps import get_current_user
from app.models import PushSubscription, User
from app.notifications.dispatch import RunResult, run_due, test_payload
from app.notifications.sender import Outcome, PushSender, get_push_sender
from app.schemas import (
    NotificationRunOut,
    PushConfigOut,
    PushStatusOut,
    PushSubscriptionIn,
    PushTestOut,
    PushUnsubscribeIn,
)

router = APIRouter(prefix="/notifications", tags=["Notifications"])

PUSH_OFF = "Notifications are not set up on this server"


def _require_push() -> None:
    if not get_settings().push_ready:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail=PUSH_OFF)


@router.get("/push-config", response_model=PushConfigOut)
def push_config() -> PushConfigOut:
    """The public key browsers need to subscribe (not a secret)."""
    settings = get_settings()
    return PushConfigOut(
        enabled=settings.push_ready,
        public_key=settings.VAPID_PUBLIC_KEY if settings.push_ready else None,
    )


@router.get("/subscriptions", response_model=PushStatusOut)
def push_status(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> PushStatusOut:
    count = db.scalar(
        select(func.count())
        .select_from(PushSubscription)
        .where(PushSubscription.user_id == user.id)
    )
    return PushStatusOut(subscriptions=count or 0)


@router.post("/subscriptions", status_code=status.HTTP_204_NO_CONTENT)
def subscribe(
    payload: PushSubscriptionIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Save this browser's push address for the signed-in user.

    A browser has one address: if another account used it before (signed out and
    someone else signed in), it moves to this account.
    """
    _require_push()
    sub = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == payload.endpoint))
    if sub is None:
        sub = PushSubscription(endpoint=payload.endpoint, user_id=user.id)
        db.add(sub)
    sub.user_id = user.id
    sub.p256dh = payload.keys.p256dh
    sub.auth = payload.keys.auth
    sub.language = payload.language
    sub.last_seen_at = datetime.now(UTC)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/subscriptions/remove", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe(
    payload: PushUnsubscribeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Stop reminders in this browser (also used on sign-out)."""
    db.execute(
        delete(PushSubscription).where(
            PushSubscription.endpoint == payload.endpoint,
            PushSubscription.user_id == user.id,
        )
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/test", response_model=PushTestOut)
def send_test(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    sender: PushSender = Depends(get_push_sender),
) -> PushTestOut:
    """Send "Reminders are on" to every browser of this account."""
    _require_push()
    subs = db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)).all()
    if not subs:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Reminders are not on in any browser")
    sent = 0
    for sub in subs:
        outcome = sender.send(sub, test_payload(sub.language), 300)
        if outcome is Outcome.SENT:
            sent += 1
        elif outcome is Outcome.GONE:
            db.delete(sub)
    db.commit()
    return PushTestOut(sent=sent)


@router.post("/run", response_model=NotificationRunOut)
def run_now(
    x_cron_secret: Annotated[str | None, Header()] = None,
    db: Session = Depends(get_db),
    sender: PushSender = Depends(get_push_sender),
) -> NotificationRunOut:
    """Send everything due now. Called every minute by an outside timer."""
    settings = get_settings()
    if not settings.CRON_SECRET:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="CRON_SECRET is not set")
    if not x_cron_secret or not secrets.compare_digest(x_cron_secret, settings.CRON_SECRET):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Wrong cron secret")
    _require_push()
    result: RunResult = run_due(db, sender)
    return NotificationRunOut(sent=result.sent, failed=result.failed, removed=result.removed)
