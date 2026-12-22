"""CLICK SHOP API: Prepare (action 0) then Complete (action 1); CLICK calls us.

Spec: https://docs.click.uz/shop-api/requests and /shop-api/errors. Requests are
form-encoded, answers JSON. Amounts are in so'm (e.g. "5000.00"). Every call is
signed with md5 over its fields and our secret key.
"""

import hashlib
import hmac
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Order, PaymentTransaction
from app.payments.orders import fulfil, now_ms, payable_problem

CREATED, PAID, CANCELLED = 1, 2, -1

ERRORS: dict[int, str] = {
    0: "Success",
    -1: "SIGN CHECK FAILED!",
    -2: "Incorrect parameter amount",
    -3: "Action not found",
    -4: "Already paid",
    -5: "User does not exist",
    -6: "Transaction does not exist",
    -7: "Failed to update user",
    -8: "Error in request from click",
    -9: "Transaction cancelled",
}

PREPARE_FIELDS = (
    "click_trans_id",
    "service_id",
    "click_paydoc_id",
    "merchant_trans_id",
    "amount",
    "action",
    "error",
    "error_note",
    "sign_time",
    "sign_string",
)
COMPLETE_FIELDS = (*PREPARE_FIELDS, "merchant_prepare_id")


def sign(form: dict[str, str], secret: str, *, complete: bool) -> str:
    """md5(click_trans_id + service_id + SECRET_KEY + merchant_trans_id
    [+ merchant_prepare_id] + amount + action + sign_time), over the raw strings."""
    parts = [form["click_trans_id"], form["service_id"], secret, form["merchant_trans_id"]]
    if complete:
        parts.append(form["merchant_prepare_id"])
    parts += [form["amount"], form["action"], form["sign_time"]]
    return hashlib.md5("".join(parts).encode()).hexdigest()  # noqa: S324 - CLICK's protocol


def answer(form: dict[str, str], code: int, **extra: object) -> dict:
    body: dict[str, object] = {
        "click_trans_id": _as_int(form.get("click_trans_id")),
        "merchant_trans_id": form.get("merchant_trans_id"),
        "error": code,
        "error_note": ERRORS[code],
    }
    body.update(extra)
    return body


def _as_int(value: str | None) -> int | None:
    try:
        return int(value) if value is not None else None
    except ValueError:
        return None


def _check_request(
    form: dict[str, str], settings: Settings, secret: str, *, complete: bool
) -> int | None:
    """Common checks; returns an error code or None when the request is sound."""
    fields = COMPLETE_FIELDS if complete else PREPARE_FIELDS
    if any(form.get(field) is None for field in fields if field != "error_note"):
        return -8
    expected = sign(form, secret, complete=complete)
    if not hmac.compare_digest(expected, form["sign_string"].lower()):
        return -1
    if settings.CLICK_SERVICE_ID is not None and form["service_id"] != str(
        settings.CLICK_SERVICE_ID
    ):
        return -8
    if form["action"] != ("1" if complete else "0"):
        return -3
    return None


def _order(db: Session, form: dict[str, str]) -> Order | None:
    number = _as_int(form.get("merchant_trans_id"))
    if number is None:
        return None
    return db.scalar(select(Order).where(Order.number == number, Order.provider == "click"))


def _amount_matches(form: dict[str, str], order: Order) -> bool:
    try:
        return Decimal(form["amount"]) * 100 == order.amount_tiyin
    except InvalidOperation:
        return False


def prepare(
    db: Session, form: dict[str, str], settings: Settings, secret: str, now: datetime | None = None
) -> dict:
    """Check the order and the amount, and hold it for this payment."""
    now = now or datetime.now(UTC)
    problem = _check_request(form, settings, secret, complete=False)
    if problem is not None:
        return answer(form, problem)
    order = _order(db, form)
    if order is None:
        return answer(form, -5)

    existing = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.provider == "click",
            PaymentTransaction.provider_txn_id == form["click_trans_id"],
        )
    )
    if existing is not None:
        if existing.state == PAID:
            return answer(form, -4)
        if existing.state == CANCELLED:
            return answer(form, -9)
        return answer(form, 0, merchant_prepare_id=existing.id)

    reason = payable_problem(db, order, now)
    if reason == "already paid":
        return answer(form, -4)
    if reason is not None:
        return answer(form, -5)
    if not _amount_matches(form, order):
        return answer(form, -2)

    txn = PaymentTransaction(
        provider="click",
        provider_txn_id=form["click_trans_id"],
        order_id=order.id,
        order_number=order.number,
        amount_tiyin=order.amount_tiyin,
        state=CREATED,
        create_time_ms=now_ms(now),
        perform_time_ms=0,
        cancel_time_ms=0,
    )
    db.add(txn)
    db.commit()
    return answer(form, 0, merchant_prepare_id=txn.id)


def complete(
    db: Session, form: dict[str, str], settings: Settings, secret: str, now: datetime | None = None
) -> dict:
    """CLICK took the money (error 0) or gave up (error < 0): finish or cancel."""
    now = now or datetime.now(UTC)
    problem = _check_request(form, settings, secret, complete=True)
    if problem is not None:
        return answer(form, problem)
    txn = db.get(PaymentTransaction, _as_int(form["merchant_prepare_id"]) or 0)
    if txn is None or txn.provider != "click" or txn.provider_txn_id != form["click_trans_id"]:
        return answer(form, -6)
    order = db.get(Order, txn.order_id) if txn.order_id else None
    if order is None or str(order.number) != form["merchant_trans_id"]:
        return answer(form, -5)

    if txn.state == PAID:
        return answer(form, -4)
    if txn.state == CANCELLED:
        return answer(form, -9)

    click_error = _as_int(form.get("error")) or 0
    if click_error < 0:
        # The payment failed on CLICK's side: cancel ours and say so with -9.
        txn.state, txn.cancel_time_ms = CANCELLED, now_ms(now)
        db.commit()
        return answer(form, -9)
    if not _amount_matches(form, order):
        return answer(form, -2)
    if order.status != "pending":
        # Another payment already paid this order (or it was refunded).
        return answer(form, -4)

    txn.state, txn.perform_time_ms = PAID, now_ms(now)
    fulfil(db, order, now)
    db.commit()
    return answer(form, 0, merchant_confirm_id=txn.id)


def checkout_url(order: Order, settings: Settings, return_url: str) -> str:
    """CLICK's payment page for this order (link variant of the pay button)."""
    params: dict[str, object] = {
        "service_id": settings.CLICK_SERVICE_ID,
        "merchant_id": settings.CLICK_MERCHANT_ID,
        "amount": f"{order.amount_tiyin / 100:.2f}",
        "transaction_param": order.number,
        "return_url": return_url,
    }
    if settings.CLICK_MERCHANT_USER_ID is not None:
        params["merchant_user_id"] = settings.CLICK_MERCHANT_USER_ID
    return f"https://my.click.uz/services/pay/?{urlencode(params)}"
