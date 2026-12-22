"""Orders: what is being bought, at what price, and what paying unlocks.

Prices live here and in the wardrobe catalog, never in the app. Providers only
ever see the order number and amount; the order decides what a payment unlocks.
"""

import logging
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import (
    Birthday,
    BirthdaySurprise,
    Order,
    OrderStatus,
    OwnedWardrobeItem,
    RemiOutfit,
    User,
)
from app.wardrobe.catalog import BY_ID

logger = logging.getLogger("voicetodo.payments")

# Paid birthday styles in so'm. The free style ("simple") needs no order.
SURPRISE_PRICES_UZS: dict[str, int] = {"party": 3_000, "cake": 5_000}
# An unpaid order can be paid for this long; a payment already started may finish later.
ORDER_TTL = timedelta(hours=1)

PROVIDERS = ("payme", "click")


def now_ms(now: datetime | None = None) -> int:
    return int((now or datetime.now(UTC)).timestamp() * 1000)


def new_order_number(db: Session) -> int:
    """A random 9-digit number nobody else's order has; hard to guess, easy to type."""
    while True:
        number = 100_000_000 + secrets.randbelow(900_000_000)
        if db.scalar(select(Order.id).where(Order.number == number)) is None:
            return number


def is_expired(order: Order, now: datetime | None = None) -> bool:
    return order.status == OrderStatus.PENDING and (now or datetime.now(UTC)) >= order.expires_at


def public_status(order: Order, now: datetime | None = None) -> str:
    return "expired" if is_expired(order, now) else order.status


def owns_item(db: Session, user_id: object, item_id: str) -> bool:
    found = db.scalar(
        select(OwnedWardrobeItem.id).where(
            OwnedWardrobeItem.user_id == user_id, OwnedWardrobeItem.item_id == item_id
        )
    )
    return found is not None


def payable_problem(db: Session, order: Order, now: datetime | None = None) -> str | None:
    """Why this order can't take a new payment right now, or None if it can."""
    if order.status == OrderStatus.PAID:
        return "already paid"
    if order.status != OrderStatus.PENDING:
        return "closed"
    if is_expired(order, now):
        return "expired"
    if order.kind == "wardrobe_item" and owns_item(db, order.user_id, order.item_id or ""):
        return "already owned"
    if order.kind == "surprise" and order.birthday_id is None:
        return "birthday removed"
    return None


def fulfil(db: Session, order: Order, now: datetime | None = None) -> None:
    """Mark the order paid and hand over what was bought. Safe to call twice."""
    if order.status == OrderStatus.PAID:
        return
    when = now or datetime.now(UTC)
    order.status = OrderStatus.PAID
    order.paid_at = when
    if order.kind == "wardrobe_item" and order.item_id in BY_ID:
        if not owns_item(db, order.user_id, order.item_id):
            db.add(
                OwnedWardrobeItem(user_id=order.user_id, item_id=order.item_id, source="purchase")
            )
    elif order.kind == "surprise":
        birthday = db.get(Birthday, order.birthday_id) if order.birthday_id else None
        if birthday is None:
            # Paid after the birthday was deleted: keep the payment, make nothing.
            logger.warning("order_paid_without_birthday order=%s", order.number)
            return
        user = db.get(User, order.user_id)
        surprise = BirthdaySurprise(
            birthday_id=birthday.id,
            token=secrets.token_urlsafe(16),
            sender_name=user.display_name if user else None,
            wish=order.wish or "",
            style=order.style or "party",
            language=order.language or "uz",
            voice=order.voice or "woman_cheerful",
        )
        db.add(surprise)
        db.flush()
        order.surprise_id = surprise.id
    logger.info("order_paid order=%s kind=%s provider=%s", order.number, order.kind, order.provider)


def refund(db: Session, order: Order, now: datetime | None = None) -> None:
    """A paid order was cancelled by the provider: take back what it gave."""
    if order.status != OrderStatus.PAID:
        return
    order.status = OrderStatus.REFUNDED
    order.refunded_at = now or datetime.now(UTC)
    if order.kind == "wardrobe_item" and order.item_id:
        db.execute(
            delete(OwnedWardrobeItem).where(
                OwnedWardrobeItem.user_id == order.user_id,
                OwnedWardrobeItem.item_id == order.item_id,
                OwnedWardrobeItem.source == "purchase",
            )
        )
        outfit = db.get(RemiOutfit, order.user_id)
        item = BY_ID.get(order.item_id)
        if outfit is not None and item is not None and getattr(outfit, item.slot) == item.id:
            setattr(outfit, item.slot, None)
    elif order.kind == "surprise" and order.surprise_id:
        surprise = db.get(BirthdaySurprise, order.surprise_id)
        if surprise is not None:
            db.delete(surprise)
        order.surprise_id = None
    logger.info("order_refunded order=%s kind=%s", order.number, order.kind)
