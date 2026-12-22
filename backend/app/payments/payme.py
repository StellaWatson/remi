"""Payme Business merchant API (JSON-RPC 2.0; Payme calls us).

Spec: https://developer.help.paycom.uz/ (Merchant API methods and errors).
Amounts are in tiyin, times in milliseconds. Every answer is HTTP 200 with a
`result` or an `error`; repeated calls with the same transaction id return the
same answer as the first one.
"""

import base64
import binascii
import hmac
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Order, PaymentTransaction
from app.payments.orders import fulfil, now_ms, payable_problem, refund

ACCOUNT_FIELD = "order_id"
# Payme cancels a created transaction it hasn't paid within 12 hours.
TRANSACTION_TIMEOUT_MS = 43_200_000

CREATED, PAID, CANCELLED, REFUNDED = 1, 2, -1, -2
REASON_TIMEOUT = 4

MESSAGES: dict[int, dict[str, str]] = {
    -32504: {
        "ru": "Недостаточно привилегий для выполнения метода",
        "uz": "Usulni bajarish uchun huquq yetarli emas",
        "en": "Not enough privileges to perform this method",
    },
    -32700: {"ru": "Ошибка разбора JSON", "uz": "JSON xato", "en": "Could not parse JSON"},
    -32600: {
        "ru": "Неверный RPC-запрос",
        "uz": "RPC so'rovi noto'g'ri",
        "en": "Invalid RPC request",
    },
    -32601: {"ru": "Метод не найден", "uz": "Usul topilmadi", "en": "Method not found"},
    -32400: {"ru": "Системная ошибка", "uz": "Tizim xatosi", "en": "System error"},
    -31001: {"ru": "Неверная сумма", "uz": "Noto'g'ri summa", "en": "Incorrect amount"},
    -31003: {
        "ru": "Транзакция не найдена",
        "uz": "Tranzaksiya topilmadi",
        "en": "Transaction not found",
    },
    -31007: {
        "ru": "Невозможно отменить транзакцию",
        "uz": "Tranzaksiyani bekor qilib bo'lmaydi",
        "en": "Unable to cancel the transaction",
    },
    -31008: {
        "ru": "Невозможно выполнить операцию",
        "uz": "Amalni bajarib bo'lmaydi",
        "en": "Unable to perform the operation",
    },
    -31050: {"ru": "Заказ не найден", "uz": "Buyurtma topilmadi", "en": "Order not found"},
    -31051: {
        "ru": "Заказ нельзя оплатить",
        "uz": "Buyurtmani to'lab bo'lmaydi",
        "en": "This order can't be paid",
    },
}


class PaymeError(Exception):
    def __init__(self, code: int, data: str | None = None) -> None:
        super().__init__(code)
        self.code = code
        self.data = data


def error_body(request_id: Any, code: int, data: str | None = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": MESSAGES[code]}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": request_id, "error": error}


def authorized(header: str | None, settings: Settings) -> bool:
    """Payme sends `Authorization: Basic base64(login:key)`; the key is what counts."""
    if not settings.PAYME_KEY or not header or not header.startswith("Basic "):
        return False
    try:
        decoded = base64.b64decode(header[6:], validate=True).decode()
    except (binascii.Error, UnicodeDecodeError):
        return False
    _, _, key = decoded.partition(":")
    return hmac.compare_digest(key.encode(), settings.PAYME_KEY.encode())


def handle(db: Session, body: Any, settings: Settings, now: datetime | None = None) -> dict:
    """Answer one JSON-RPC call from Payme (after the key was checked)."""
    if not isinstance(body, dict):
        return error_body(None, -32600)
    request_id = body.get("id")
    method, params = body.get("method"), body.get("params")
    if not isinstance(method, str) or not isinstance(params, dict):
        return error_body(request_id, -32600)
    handler = METHODS.get(method)
    if handler is None:
        return error_body(request_id, -32601, method)
    try:
        result = handler(db, params, settings, now or datetime.now(UTC))
    except PaymeError as exc:
        db.rollback()
        return error_body(request_id, exc.code, exc.data)
    db.commit()
    return {"jsonrpc": "2.0", "id": request_id, "result": result}


# --- helpers -----------------------------------------------------------------


def _int(params: dict, key: str) -> int:
    value = params.get(key)
    if isinstance(value, bool) or not isinstance(value, int):
        raise PaymeError(-32600, key)
    return value


def _txn_id(params: dict) -> str:
    value = params.get("id")
    if not isinstance(value, str) or not value or len(value) > 64:
        raise PaymeError(-32600, "id")
    return value


def _order_for(db: Session, params: dict, now: datetime) -> Order:
    """Find the order in `account` and check it can be paid with this amount."""
    account = params.get("account")
    raw = account.get(ACCOUNT_FIELD) if isinstance(account, dict) else None
    try:
        number = int(str(raw))
    except ValueError:
        raise PaymeError(-31050, ACCOUNT_FIELD) from None
    order = db.scalar(select(Order).where(Order.number == number, Order.provider == "payme"))
    if order is None:
        raise PaymeError(-31050, ACCOUNT_FIELD)
    if payable_problem(db, order, now) is not None:
        raise PaymeError(-31051, ACCOUNT_FIELD)
    amount = params.get("amount")
    if isinstance(amount, bool) or not isinstance(amount, int) or amount != order.amount_tiyin:
        raise PaymeError(-31001, "amount")
    return order


def _find(db: Session, txn_id: str) -> PaymentTransaction:
    txn = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.provider == "payme", PaymentTransaction.provider_txn_id == txn_id
        )
    )
    if txn is None:
        raise PaymeError(-31003, "id")
    return txn


def _timed_out(txn: PaymentTransaction, now: datetime) -> bool:
    return txn.state == CREATED and now_ms(now) - txn.create_time_ms > TRANSACTION_TIMEOUT_MS


def _cancel_for_timeout(db: Session, txn: PaymentTransaction, now: datetime) -> None:
    txn.state, txn.reason, txn.cancel_time_ms = CANCELLED, REASON_TIMEOUT, now_ms(now)
    db.commit()  # keep the cancellation even though the call answers with an error


def _detail(order: Order, settings: Settings) -> dict | None:
    """Receipt lines for fiscalisation, once the IKPU and package codes are set."""
    if not (settings.PAYME_IKPU_CODE and settings.PAYME_PACKAGE_CODE):
        return None
    title = (
        f"Remi wardrobe: {order.item_id}"
        if order.kind == "wardrobe_item"
        else f"Remi birthday surprise: {order.style}"
    )
    return {
        "receipt_type": 0,
        "items": [
            {
                "title": title,
                "price": order.amount_tiyin,
                "count": 1,
                "code": settings.PAYME_IKPU_CODE,
                "package_code": settings.PAYME_PACKAGE_CODE,
                "vat_percent": settings.PAYME_VAT_PERCENT,
            }
        ],
    }


# --- methods -----------------------------------------------------------------


def check_perform(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    order = _order_for(db, params, now)
    result: dict[str, Any] = {"allow": True}
    detail = _detail(order, settings)
    if detail is not None:
        result["detail"] = detail
    return result


def create(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    txn_id = _txn_id(params)
    existing = db.scalar(
        select(PaymentTransaction).where(
            PaymentTransaction.provider == "payme", PaymentTransaction.provider_txn_id == txn_id
        )
    )
    if existing is not None:
        if existing.state != CREATED:
            raise PaymeError(-31008, "id")
        if _timed_out(existing, now):
            _cancel_for_timeout(db, existing, now)
            raise PaymeError(-31008, "id")
        return _created(existing)

    order = _order_for(db, params, now)
    busy = db.scalar(
        select(PaymentTransaction.id).where(
            PaymentTransaction.order_id == order.id,
            PaymentTransaction.state.in_((CREATED, PAID)),
        )
    )
    if busy is not None:
        # Another payment for this order is already in progress.
        raise PaymeError(-31008, ACCOUNT_FIELD)
    txn = PaymentTransaction(
        provider="payme",
        provider_txn_id=txn_id,
        order_id=order.id,
        order_number=order.number,
        amount_tiyin=order.amount_tiyin,
        state=CREATED,
        provider_time_ms=_int(params, "time"),
        create_time_ms=now_ms(now),
        perform_time_ms=0,
        cancel_time_ms=0,
    )
    db.add(txn)
    db.flush()
    return _created(txn)


def _created(txn: PaymentTransaction) -> dict:
    return {"create_time": txn.create_time_ms, "transaction": str(txn.id), "state": txn.state}


def perform(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    txn = _find(db, _txn_id(params))
    if txn.state == CREATED:
        if _timed_out(txn, now):
            _cancel_for_timeout(db, txn, now)
            raise PaymeError(-31008, "id")
        txn.state, txn.perform_time_ms = PAID, now_ms(now)
        order = db.get(Order, txn.order_id) if txn.order_id else None
        if order is not None:
            fulfil(db, order, now)
    elif txn.state != PAID:
        raise PaymeError(-31008, "id")
    return {"transaction": str(txn.id), "perform_time": txn.perform_time_ms, "state": txn.state}


def cancel(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    txn = _find(db, _txn_id(params))
    reason = params.get("reason")
    if txn.state == CREATED:
        txn.state, txn.cancel_time_ms = CANCELLED, now_ms(now)
        txn.reason = reason if isinstance(reason, int) else None
    elif txn.state == PAID:
        txn.state, txn.cancel_time_ms = REFUNDED, now_ms(now)
        txn.reason = reason if isinstance(reason, int) else None
        order = db.get(Order, txn.order_id) if txn.order_id else None
        if order is not None:
            refund(db, order, now)
    return {"transaction": str(txn.id), "cancel_time": txn.cancel_time_ms, "state": txn.state}


def check(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    txn = _find(db, _txn_id(params))
    return {
        "create_time": txn.create_time_ms,
        "perform_time": txn.perform_time_ms,
        "cancel_time": txn.cancel_time_ms,
        "transaction": str(txn.id),
        "state": txn.state,
        "reason": txn.reason,
    }


def statement(db: Session, params: dict, settings: Settings, now: datetime) -> dict:
    start, end = _int(params, "from"), _int(params, "to")
    rows = db.scalars(
        select(PaymentTransaction)
        .where(
            PaymentTransaction.provider == "payme",
            PaymentTransaction.provider_time_ms >= start,
            PaymentTransaction.provider_time_ms <= end,
        )
        .order_by(PaymentTransaction.create_time_ms)
    ).all()
    return {
        "transactions": [
            {
                "id": txn.provider_txn_id,
                "time": txn.provider_time_ms,
                "amount": txn.amount_tiyin,
                "account": {ACCOUNT_FIELD: str(txn.order_number)},
                "create_time": txn.create_time_ms,
                "perform_time": txn.perform_time_ms,
                "cancel_time": txn.cancel_time_ms,
                "transaction": str(txn.id),
                "state": txn.state,
                "reason": txn.reason,
                "receivers": None,
            }
            for txn in rows
        ]
    }


METHODS = {
    "CheckPerformTransaction": check_perform,
    "CreateTransaction": create,
    "PerformTransaction": perform,
    "CancelTransaction": cancel,
    "CheckTransaction": check,
    "GetStatement": statement,
}


def checkout_url(order: Order, settings: Settings, return_url: str, language: str) -> str:
    """Payme's hosted checkout for this order (GET form: base64 of `k=v;k=v`)."""
    base = "https://test.paycom.uz" if settings.PAYME_TEST_MODE else "https://checkout.paycom.uz"
    params = ";".join(
        [
            f"m={settings.PAYME_MERCHANT_ID}",
            f"ac.{ACCOUNT_FIELD}={order.number}",
            f"a={order.amount_tiyin}",
            f"l={language}",
            f"c={return_url}",
        ]
    )
    return f"{base}/{base64.b64encode(params.encode()).decode()}"
