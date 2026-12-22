"""Buying with Payme and CLICK: orders for the app, callbacks for the providers.

App side (signed in): see which providers work, make an order, poll it.
Provider side (no user session): Payme's JSON-RPC endpoint and CLICK's Prepare
and Complete. They authenticate with the merchant key / signature instead.
"""

import html
import json
import logging
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_db
from app.deps import get_current_user
from app.models import BirthdaySurprise, Order, User
from app.payments import click, payme
from app.payments.orders import (
    ORDER_TTL,
    SURPRISE_PRICES_UZS,
    new_order_number,
    now_ms,
    owns_item,
    public_status,
)
from app.routers.birthdays import _get_owned, _surprise_out
from app.routers.wardrobe import user_level
from app.schemas import OrderCreate, OrderOut, PaymentProvidersOut
from app.wardrobe.catalog import BY_ID

logger = logging.getLogger("voicetodo.payments")

router = APIRouter(tags=["Payments"])  # signed-in app endpoints, under /api/v1
callbacks = APIRouter(tags=["Payment callbacks"], include_in_schema=True)

# Unpaid orders one account may open per hour; stops order spam.
MAX_ORDERS_PER_HOUR = 20
# Signs the pretend CLICK calls of the development checkout when no key is set.
FAKE_CLICK_SECRET = "fake-checkout-secret"


def available(settings: Settings) -> list[str]:
    ready = {"payme": settings.payme_ready, "click": settings.click_ready}
    return [name for name in ("payme", "click") if ready[name] or settings.PAYMENTS_FAKE_CHECKOUT]


def _base_url(request: Request, settings: Settings) -> str:
    return (settings.PUBLIC_BASE_URL or str(request.base_url)).rstrip("/")


def return_target(request: Request, settings: Settings) -> str:
    """Where the buyer goes back to: the web app they came from, or the phone app.

    The browser sets Origin itself; only origins the API already trusts count,
    so the return page can't be used to send people to another site.
    """
    origin = request.headers.get("origin")
    return origin if origin and origin in settings.CORS_ORIGINS else "app"


# App pages the buyer may be sent back to after paying (nothing else, so the
# return page can't be pointed anywhere else).
NEXT_PATH = re.compile(r"^/(wardrobe|birthdays|birthday/[0-9a-f-]{36})$")


def return_path(order: Order) -> str:
    """The app page the purchase was made on: the wardrobe, or that friend's birthday."""
    if order.kind == "wardrobe_item":
        return "/wardrobe"
    return f"/birthday/{order.birthday_id}" if order.birthday_id else "/birthdays"


def _web_origin(target: str | None, settings: Settings) -> str | None:
    return target if target and target in settings.CORS_ORIGINS else None


def _pay_url(order: Order, request: Request, settings: Settings, language: str) -> str | None:
    base = _base_url(request, settings)
    back = urlencode(
        {"to": return_target(request, settings), "lang": language, "next": return_path(order)}
    )
    return_url = f"{base}/pay/done?{back}"
    if order.provider == "payme" and settings.payme_ready:
        return payme.checkout_url(order, settings, return_url, language)
    if order.provider == "click" and settings.click_ready:
        return click.checkout_url(order, settings, return_url)
    if settings.PAYMENTS_FAKE_CHECKOUT:
        return f"{base}/payments/test-checkout/{order.id}?{back}"
    return None


def _order_out(
    db: Session, order: Order, request: Request, settings: Settings, language: str = "uz"
) -> OrderOut:
    state = public_status(order)
    surprise = db.get(BirthdaySurprise, order.surprise_id) if order.surprise_id else None
    return OrderOut(
        id=order.id,
        number=order.number,
        kind=order.kind,
        provider=order.provider,
        status=state,
        amount_uzs=order.amount_tiyin // 100,
        item_id=order.item_id,
        surprise=_surprise_out(request, surprise) if surprise else None,
        pay_url=_pay_url(order, request, settings, language) if state == "pending" else None,
        expires_at=order.expires_at,
        created_at=order.created_at,
    )


# --- app endpoints -------------------------------------------------------------


@router.get("/payments/providers", response_model=PaymentProvidersOut)
def payment_providers(
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> PaymentProvidersOut:
    """Providers the app may offer. Empty means "payments open soon"."""
    test_mode = settings.PAYMENTS_FAKE_CHECKOUT or (
        settings.payme_ready and settings.PAYME_TEST_MODE
    )
    return PaymentProvidersOut(providers=available(settings), test_mode=test_mode)


@router.post("/orders", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
def create_order(
    payload: OrderCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderOut:
    """Start buying something. Nothing is unlocked until the provider confirms payment."""
    if payload.provider not in available(settings):
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "This payment method is not open yet"
        )

    since = datetime.now(UTC) - timedelta(hours=1)
    recent = db.scalar(
        select(func.count(Order.id)).where(
            Order.user_id == current_user.id, Order.created_at >= since
        )
    )
    if (recent or 0) >= MAX_ORDERS_PER_HOUR:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many orders; try again later")

    order = Order(
        number=new_order_number(db),
        user_id=current_user.id,
        kind=payload.kind,
        provider=payload.provider,
        expires_at=datetime.now(UTC) + ORDER_TTL,
    )
    if payload.kind == "wardrobe_item":
        item = BY_ID.get(payload.item_id or "")
        if item is None or item.price_uzs is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Not a shop item")
        if owns_item(db, current_user.id, item.id):
            raise HTTPException(status.HTTP_409_CONFLICT, "You already own this item")
        if user_level(db, current_user) < item.level:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Needs level {item.level}")
        order.item_id, order.amount_tiyin = item.id, item.price_uzs * 100
    else:
        birthday = _get_owned(db, current_user, payload.birthday_id)  # type: ignore[arg-type]
        order.birthday_id = birthday.id
        order.style, order.wish = payload.style, payload.wish
        order.language = payload.language or "uz"
        order.voice = payload.voice
        order.amount_tiyin = SURPRISE_PRICES_UZS[payload.style or "party"] * 100

    db.add(order)
    db.commit()
    db.refresh(order)
    logger.info(
        "order_created order=%s kind=%s provider=%s amount_tiyin=%s",
        order.number,
        order.kind,
        order.provider,
        order.amount_tiyin,
    )
    return _order_out(db, order, request, settings, payload.ui_language)


@router.get("/orders/{order_id}", response_model=OrderOut)
def read_order(
    order_id: uuid.UUID,
    request: Request,
    ui_language: str = "uz",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderOut:
    """The order's status; the app polls this while the user pays."""
    order = db.get(Order, order_id)
    if order is None or order.user_id != current_user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    language = ui_language if ui_language in ("uz", "ru", "en") else "uz"
    return _order_out(db, order, request, settings, language)


# --- provider callbacks ----------------------------------------------------------


@callbacks.post("/payments/payme")
async def payme_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    """Payme's merchant API. Always HTTP 200 with a JSON-RPC result or error."""
    try:
        body = json.loads(await request.body())
    except (ValueError, UnicodeDecodeError):
        return JSONResponse(payme.error_body(None, -32700))
    request_id = body.get("id") if isinstance(body, dict) else None
    if not payme.authorized(request.headers.get("Authorization"), settings):
        return JSONResponse(payme.error_body(request_id, -32504))
    answer = payme.handle(db, body, settings)
    if "error" in answer:
        logger.info("payme_error method=%s code=%s", body.get("method"), answer["error"]["code"])
    return JSONResponse(answer)


async def _click_form(request: Request) -> dict[str, str]:
    form = await request.form()
    return {key: str(value) for key, value in form.items()}


@callbacks.post("/payments/click/prepare")
async def click_prepare(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    form = await _click_form(request)
    if not settings.CLICK_SECRET_KEY:
        return JSONResponse(click.answer(form, -1))
    return JSONResponse(click.prepare(db, form, settings, settings.CLICK_SECRET_KEY))


@callbacks.post("/payments/click/complete")
async def click_complete(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    form = await _click_form(request)
    if not settings.CLICK_SECRET_KEY:
        return JSONResponse(click.answer(form, -1))
    return JSONResponse(click.complete(db, form, settings, settings.CLICK_SECRET_KEY))


DONE_TEXT: dict[str, dict[str, str]] = {
    "uz": {
        "title": "Rahmat!",
        "body": "Remi ilovasiga qayting. To‘lov o‘tgan bo‘lsa, xarid o‘zi ochiladi.",
        "button": "Remi’ga qaytish",
    },
    "ru": {
        "title": "Спасибо!",
        "body": "Вернитесь в Remi. Если оплата прошла, покупка откроется сама.",
        "button": "Вернуться в Remi",
    },
    "en": {
        "title": "Thank you!",
        "body": "Go back to Remi. If the payment went through, your purchase unlocks by itself.",
        "button": "Back to Remi",
    },
}

DONE_PAGE = """<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Remi</title>
<style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#A5B27D;font-family:system-ui,sans-serif;color:#1F2A14}}
main{{background:#F5F7EA;border-radius:24px;padding:28px;max-width:340px;text-align:center}}
h1{{font-size:22px;margin:0 0 8px}} p{{margin:4px 0;line-height:1.4}}
a{{display:inline-block;margin-top:18px;background:#2F3A1C;color:#F5F7EA;padding:14px 22px;
border-radius:14px;text-decoration:none;font-weight:700}}
</style></head><body><main>
<h1>{title}</h1>
<p>{body}</p>
<a href="{link}" onclick="window.close()" data-testid="back-to-remi">{button}</a>
</main>
<script>
(function () {{
  var link = {link_json};
  if ({web}) {{
    // The checkout opened in its own tab: close it to land back in Remi,
    // or open Remi here if the browser keeps the tab open.
    setTimeout(function () {{
      window.close();
      setTimeout(function () {{ location.replace(link); }}, 500);
    }}, 1500);
  }} else {{
    // The phone app's checkout browser closes when it sees this address.
    location.replace(link);
  }}
}})();
</script>
</body></html>"""


def app_return_link(settings: Settings, next_path: str) -> str:
    """The address the phone app waits for to close its checkout browser;
    `next` is the page to open if the link starts the app instead."""
    return f"{settings.APP_SCHEME}://payment-done?{urlencode({'next': next_path})}"


@callbacks.get("/pay/done", response_class=HTMLResponse, include_in_schema=False)
def pay_done(
    to: str = "app",
    lang: str = "uz",
    next_path: str = Query("/", alias="next"),
    settings: Settings = Depends(get_settings),
) -> HTMLResponse:
    """Where Payme and CLICK send the buyer back: to the web app or the phone app,
    in the language the app was using."""
    language = lang if lang in DONE_TEXT else "uz"
    origin = _web_origin(to, settings)
    page = next_path if NEXT_PATH.match(next_path) else "/"
    link = f"{origin}{page}" if origin else app_return_link(settings, page)
    return HTMLResponse(
        DONE_PAGE.format(
            lang=language,
            **DONE_TEXT[language],
            link=html.escape(link),
            link_json=json.dumps(link).replace("<", "\\u003c"),
            web="true" if origin else "false",
        )
    )


# --- development checkout ----------------------------------------------------------

FAKE_PAGE = """<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test checkout</title>
<style>
body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
background:#eef1f4;font-family:system-ui,sans-serif}}
main{{background:#fff;border-radius:18px;padding:24px;max-width:340px;width:90%}}
.tag{{background:#ffe7a3;border-radius:8px;padding:4px 8px;font-size:12px;font-weight:700}}
button{{width:100%;margin-top:12px;padding:14px;border-radius:12px;border:0;font-size:16px;
font-weight:700}} .pay{{background:#1c8ed7;color:#fff}}
.no{{display:block;margin-top:12px;padding:14px;border-radius:12px;background:#e6e8eb;
color:#000;text-align:center;text-decoration:none;font-weight:700}}
</style></head><body><main>
<span class="tag">TEST MODE · no real money</span>
<h2>{provider}</h2>
<p>Order <b>{number}</b><br>{what}</p>
<p style="font-size:24px;font-weight:700">{amount} so'm</p>
<form method="post" action="/payments/test-checkout/{order_id}/pay?{back}">
<button class="pay" type="submit" data-testid="fake-pay">Pay</button></form>
<a class="no" href="/pay/done?{back}" data-testid="fake-cancel">Cancel</a>
</main></body></html>"""


def _fake_order(db: Session, order_id: uuid.UUID, settings: Settings) -> Order:
    order = db.get(Order, order_id) if settings.PAYMENTS_FAKE_CHECKOUT else None
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return order


@callbacks.get(
    "/payments/test-checkout/{order_id}", response_class=HTMLResponse, include_in_schema=False
)
def fake_checkout(
    order_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> HTMLResponse:
    """Development only: a pretend Payme/CLICK page for trying the flow."""
    order = _fake_order(db, order_id, settings)
    what = (
        f"Wardrobe: {order.item_id}"
        if order.kind == "wardrobe_item"
        else f"Birthday surprise: {order.style}"
    )
    return HTMLResponse(
        FAKE_PAGE.format(
            provider="Payme" if order.provider == "payme" else "CLICK",
            number=order.number,
            what=html.escape(what),
            amount=f"{order.amount_tiyin // 100:,}".replace(",", " "),
            order_id=order.id,
            back=html.escape(request.url.query),
        )
    )


@callbacks.post("/payments/test-checkout/{order_id}/pay", include_in_schema=False)
def fake_pay(
    order_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RedirectResponse:
    """Run the same provider calls a real payment makes, then return like they do."""
    order = _fake_order(db, order_id, settings)
    if order.provider == "payme":
        account = {payme.ACCOUNT_FIELD: str(order.number)}
        txn_id = secrets.token_hex(12)
        calls = [
            ("CheckPerformTransaction", {"amount": order.amount_tiyin, "account": account}),
            (
                "CreateTransaction",
                {"id": txn_id, "time": now_ms(), "amount": order.amount_tiyin, "account": account},
            ),
            ("PerformTransaction", {"id": txn_id}),
        ]
        for number, (method, params) in enumerate(calls, start=1):
            answer = payme.handle(db, {"id": number, "method": method, "params": params}, settings)
            if "error" in answer:
                logger.info("fake_payme_error method=%s code=%s", method, answer["error"]["code"])
                break
    else:
        secret = settings.CLICK_SECRET_KEY or FAKE_CLICK_SECRET
        form = {
            "click_trans_id": str(secrets.randbelow(10**9)),
            "service_id": str(settings.CLICK_SERVICE_ID or 0),
            "click_paydoc_id": str(secrets.randbelow(10**9)),
            "merchant_trans_id": str(order.number),
            "amount": f"{order.amount_tiyin / 100:.2f}",
            "action": "0",
            "error": "0",
            "error_note": "Success",
            "sign_time": datetime.now(UTC).strftime("%Y-%m-%d %H:%M:%S"),
        }
        form["sign_string"] = click.sign(form, secret, complete=False)
        prepared = click.prepare(db, form, settings, secret)
        if prepared["error"] == 0:
            form |= {"action": "1", "merchant_prepare_id": str(prepared["merchant_prepare_id"])}
            form["sign_string"] = click.sign(form, secret, complete=True)
            click.complete(db, form, settings, secret)
        else:
            logger.info("fake_click_error code=%s", prepared["error"])
    return RedirectResponse(f"/pay/done?{request.url.query}", status_code=status.HTTP_303_SEE_OTHER)
