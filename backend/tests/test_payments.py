"""Orders and the Payme / CLICK callbacks: pricing, unlocking, refunds, idempotency."""

import base64
import uuid
from collections.abc import Generator
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.main import app
from app.models import BirthdaySurprise, Order, OwnedWardrobeItem, RemiOutfit
from app.payments import click, payme
from app.payments.orders import now_ms

PAYME_KEY = "test-payme-key"
CLICK_SECRET = "test-click-secret"


def _settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "PAYME_MERCHANT_ID": "merchant-1",
        "PAYME_KEY": PAYME_KEY,
        "PAYME_TEST_MODE": True,
        "PAYME_IKPU_CODE": None,
        "PAYME_PACKAGE_CODE": None,
        "CLICK_SERVICE_ID": 31,
        "CLICK_MERCHANT_ID": 46,
        "CLICK_SECRET_KEY": CLICK_SECRET,
        "CLICK_MERCHANT_USER_ID": None,
        "PAYMENTS_FAKE_CHECKOUT": False,
        "PUBLIC_BASE_URL": "https://remi.example",
    }
    return Settings(**(base | overrides))  # type: ignore[arg-type]


@pytest.fixture
def settings() -> Generator[Settings, None, None]:
    value = _settings()
    app.dependency_overrides[get_settings] = lambda: value
    yield value
    app.dependency_overrides.pop(get_settings, None)


def _use(settings: Settings) -> None:
    app.dependency_overrides[get_settings] = lambda: settings


def _register(client: TestClient, email: str = "pat@example.com") -> tuple[dict, uuid.UUID]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "first-password-1",
            "timezone": "Asia/Tashkent",
            "birth_date": "1995-05-17",
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    return {"Authorization": f"Bearer {body['tokens']['access_token']}"}, uuid.UUID(
        body["user"]["id"]
    )


@pytest.fixture
def user(client: TestClient, settings: Settings) -> tuple[dict, uuid.UUID]:
    return _register(client)


def _order(client: TestClient, headers: dict, **body: object) -> dict:
    payload = {"kind": "wardrobe_item", "provider": "payme", "item_id": "doppi"} | body
    resp = client.post("/api/v1/orders", headers=headers, json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _birthday(client: TestClient, headers: dict) -> dict:
    resp = client.post(
        "/api/v1/birthdays", headers=headers, json={"name": "Malika", "month": 12, "day": 22}
    )
    assert resp.status_code == 201
    return resp.json()


def _rpc(client: TestClient, method: str, params: dict, key: str = PAYME_KEY) -> dict:
    auth = base64.b64encode(f"Paycom:{key}".encode()).decode()
    resp = client.post(
        "/payments/payme",
        json={"jsonrpc": "2.0", "id": 7, "method": method, "params": params},
        headers={"Authorization": f"Basic {auth}"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["id"] == 7
    return body


def _account(order: dict) -> dict:
    return {"order_id": str(order["number"])}


def _pay_with_payme(client: TestClient, order: dict, txn_id: str = "payme-txn-1") -> dict:
    created = _rpc(
        client,
        "CreateTransaction",
        {
            "id": txn_id,
            "time": now_ms(),
            "amount": order["amount_uzs"] * 100,
            "account": _account(order),
        },
    )
    assert "result" in created, created
    performed = _rpc(client, "PerformTransaction", {"id": txn_id})
    assert performed["result"]["state"] == 2
    return performed["result"]


# --- the app's order endpoints ----------------------------------------------------


def test_providers_follow_settings(client: TestClient, settings: Settings) -> None:
    headers, _ = _register(client)
    resp = client.get("/api/v1/payments/providers", headers=headers)
    assert resp.json() == {"providers": ["payme", "click"], "test_mode": True}

    _use(_settings(PAYME_KEY=None, CLICK_SECRET_KEY=None))
    resp = client.get("/api/v1/payments/providers", headers=headers)
    assert resp.json()["providers"] == []
    resp = client.post(
        "/api/v1/orders",
        headers=headers,
        json={"kind": "wardrobe_item", "provider": "payme", "item_id": "doppi"},
    )
    assert resp.status_code == 503

    _use(_settings(PAYME_KEY=None, CLICK_SECRET_KEY=None, PAYMENTS_FAKE_CHECKOUT=True))
    resp = client.get("/api/v1/payments/providers", headers=headers)
    assert resp.json() == {"providers": ["payme", "click"], "test_mode": True}


def test_providers_need_sign_in(client: TestClient, settings: Settings) -> None:
    assert client.get("/api/v1/payments/providers").status_code == 401


def test_wardrobe_order_price_comes_from_the_server(client: TestClient, user) -> None:
    headers, _ = user
    order = _order(client, headers, item_id="winter_hat")
    assert order["status"] == "pending"
    assert order["amount_uzs"] == 7_000
    assert 100_000_000 <= order["number"] < 1_000_000_000
    assert order["pay_url"].startswith("https://test.paycom.uz/")
    decoded = base64.b64decode(order["pay_url"].removeprefix("https://test.paycom.uz/")).decode()
    assert decoded == (
        f"m=merchant-1;ac.order_id={order['number']};a=700000;l=uz;"
        "c=https://remi.example/pay/done?to=app&lang=uz&next=%2Fwardrobe"
    )


def test_payme_production_checkout(client: TestClient, user) -> None:
    _use(_settings(PAYME_TEST_MODE=False))
    order = _order(client, user[0], ui_language="ru")
    assert order["pay_url"].startswith("https://checkout.paycom.uz/")
    assert (
        ";l=ru;"
        in base64.b64decode(order["pay_url"].removeprefix("https://checkout.paycom.uz/")).decode()
    )


def test_click_checkout_link(client: TestClient, user) -> None:
    order = _order(client, user[0], provider="click", item_id="red_bow")
    assert order["pay_url"] == (
        "https://my.click.uz/services/pay/?service_id=31&merchant_id=46&amount=3000.00"
        f"&transaction_param={order['number']}"
        "&return_url=https%3A%2F%2Fremi.example%2Fpay%2Fdone%3Fto%3Dapp%26lang%3Duz"
        "%26next%3D%252Fwardrobe"
    )


@pytest.mark.parametrize(
    ("item_id", "code"),
    [("sprout", 422), ("no_such_item", 422), ("heart_glasses", 403)],
)
def test_items_that_cannot_be_bought(client: TestClient, user, item_id: str, code: int) -> None:
    resp = client.post(
        "/api/v1/orders",
        headers=user[0],
        json={"kind": "wardrobe_item", "provider": "payme", "item_id": item_id},
    )
    assert resp.status_code == code


def test_an_owned_item_is_not_sold_twice(client: TestClient, user, db_session: Session) -> None:
    headers, user_id = user
    db_session.add(OwnedWardrobeItem(user_id=user_id, item_id="doppi", source="gift"))
    db_session.commit()
    resp = client.post(
        "/api/v1/orders",
        headers=headers,
        json={"kind": "wardrobe_item", "provider": "payme", "item_id": "doppi"},
    )
    assert resp.status_code == 409


def test_price_cannot_be_sent_by_the_app(client: TestClient, user) -> None:
    resp = client.post(
        "/api/v1/orders",
        headers=user[0],
        json={"kind": "wardrobe_item", "provider": "payme", "item_id": "doppi", "amount": 1},
    )
    assert resp.status_code == 422


def test_surprise_order_needs_its_fields(client: TestClient, user) -> None:
    resp = client.post(
        "/api/v1/orders", headers=user[0], json={"kind": "surprise", "provider": "payme"}
    )
    assert resp.status_code == 422


def test_surprise_order_for_someone_elses_birthday(client: TestClient, user) -> None:
    other, _ = _register(client, "other@example.com")
    birthday = _birthday(client, other)
    resp = client.post(
        "/api/v1/orders",
        headers=user[0],
        json={
            "kind": "surprise",
            "provider": "payme",
            "birthday_id": birthday["id"],
            "style": "cake",
            "wish": "Hi",
        },
    )
    assert resp.status_code == 404


def test_orders_are_private(client: TestClient, user) -> None:
    order = _order(client, user[0])
    other, _ = _register(client, "other@example.com")
    assert client.get(f"/api/v1/orders/{order['id']}", headers=other).status_code == 404
    assert client.get(f"/api/v1/orders/{order['id']}", headers=user[0]).status_code == 200


def test_too_many_orders(client: TestClient, user) -> None:
    for _ in range(20):
        _order(client, user[0])
    resp = client.post(
        "/api/v1/orders",
        headers=user[0],
        json={"kind": "wardrobe_item", "provider": "payme", "item_id": "doppi"},
    )
    assert resp.status_code == 429


def test_expired_order_reads_as_expired(client: TestClient, user, db_session: Session) -> None:
    order = _order(client, user[0])
    row = db_session.get(Order, uuid.UUID(order["id"]))
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db_session.commit()
    body = client.get(f"/api/v1/orders/{order['id']}", headers=user[0]).json()
    assert body["status"] == "expired"
    assert body["pay_url"] is None


# --- Payme ---------------------------------------------------------------------------


def test_payme_rejects_a_wrong_key(client: TestClient, user) -> None:
    body = _rpc(client, "CheckTransaction", {"id": "x"}, key="wrong")
    assert body["error"]["code"] == -32504
    assert set(body["error"]["message"]) == {"ru", "uz", "en"}


def test_payme_without_a_key_configured(client: TestClient, user) -> None:
    _use(_settings(PAYME_KEY=None))
    body = _rpc(client, "CheckTransaction", {"id": "x"}, key="")
    assert body["error"]["code"] == -32504


def test_payme_bad_json_and_unknown_method(client: TestClient, user) -> None:
    resp = client.post("/payments/payme", content=b"{not json")
    assert resp.json()["error"]["code"] == -32700
    body = _rpc(client, "DoSomethingElse", {})
    assert body["error"]["code"] == -32601
    assert body["error"]["data"] == "DoSomethingElse"


def test_payme_check_perform(client: TestClient, user) -> None:
    order = _order(client, user[0])
    ok = _rpc(client, "CheckPerformTransaction", {"amount": 500_000, "account": _account(order)})
    assert ok["result"] == {"allow": True}

    wrong_amount = _rpc(
        client, "CheckPerformTransaction", {"amount": 100, "account": _account(order)}
    )
    assert wrong_amount["error"]["code"] == -31001

    missing = _rpc(
        client, "CheckPerformTransaction", {"amount": 500_000, "account": {"order_id": "123"}}
    )
    assert missing["error"]["code"] == -31050
    assert missing["error"]["data"] == "order_id"


def test_payme_receipt_details_when_codes_are_set(client: TestClient, user) -> None:
    _use(_settings(PAYME_IKPU_CODE="10305008002000000", PAYME_PACKAGE_CODE="1545643"))
    order = _order(client, user[0])
    ok = _rpc(client, "CheckPerformTransaction", {"amount": 500_000, "account": _account(order)})
    item = ok["result"]["detail"]["items"][0]
    assert ok["result"]["detail"]["receipt_type"] == 0
    assert item["price"] == 500_000
    assert item["code"] == "10305008002000000"
    assert item["package_code"] == "1545643"
    assert item["vat_percent"] == 0


def test_payme_click_order_is_not_payable_with_payme(client: TestClient, user) -> None:
    order = _order(client, user[0], provider="click")
    body = _rpc(client, "CheckPerformTransaction", {"amount": 500_000, "account": _account(order)})
    assert body["error"]["code"] == -31050


def test_payme_full_payment_unlocks_the_item(client: TestClient, user) -> None:
    headers, _ = user
    order = _order(client, headers)
    result = _pay_with_payme(client, order)
    assert result["perform_time"] > 0

    assert client.get(f"/api/v1/orders/{order['id']}", headers=headers).json()["status"] == "paid"
    wardrobe = client.get("/api/v1/wardrobe", headers=headers).json()
    assert "doppi" in wardrobe["owned"]
    worn = client.put(
        "/api/v1/wardrobe/outfit",
        headers=headers,
        json={"head": "doppi", "face": None, "neck": None},
    )
    assert worn.status_code == 200

    # Payme repeats calls: the same answer comes back.
    again = _rpc(client, "PerformTransaction", {"id": "payme-txn-1"})
    assert again["result"] == result
    check = _rpc(client, "CheckTransaction", {"id": "payme-txn-1"})
    assert check["result"]["state"] == 2
    assert check["result"]["cancel_time"] == 0
    # A paid transaction can't be created again, and the order takes no new payment.
    recreate = _rpc(
        client,
        "CreateTransaction",
        {"id": "payme-txn-1", "time": now_ms(), "amount": 500_000, "account": _account(order)},
    )
    assert recreate["error"]["code"] == -31008
    other = _rpc(
        client,
        "CreateTransaction",
        {"id": "payme-txn-2", "time": now_ms(), "amount": 500_000, "account": _account(order)},
    )
    assert other["error"]["code"] == -31051


def test_payme_create_is_idempotent_and_one_at_a_time(client: TestClient, user) -> None:
    order = _order(client, user[0])
    params = {"id": "t-1", "time": now_ms(), "amount": 500_000, "account": _account(order)}
    first = _rpc(client, "CreateTransaction", params)
    second = _rpc(client, "CreateTransaction", params)
    assert first["result"] == second["result"]
    assert first["result"]["state"] == 1

    busy = _rpc(client, "CreateTransaction", params | {"id": "t-2"})
    assert busy["error"]["code"] == -31008


def test_payme_cancel_before_paying_frees_the_order(client: TestClient, user) -> None:
    order = _order(client, user[0])
    params = {"id": "t-1", "time": now_ms(), "amount": 500_000, "account": _account(order)}
    _rpc(client, "CreateTransaction", params)
    cancelled = _rpc(client, "CancelTransaction", {"id": "t-1", "reason": 3})
    assert cancelled["result"]["state"] == -1
    assert _rpc(client, "CheckTransaction", {"id": "t-1"})["result"]["reason"] == 3
    # Cancelling twice answers the same.
    assert _rpc(client, "CancelTransaction", {"id": "t-1", "reason": 3}) == cancelled
    # The order can be paid with a new transaction.
    assert "result" in _rpc(client, "CreateTransaction", params | {"id": "t-2"})
    # A cancelled transaction can't be performed.
    assert _rpc(client, "PerformTransaction", {"id": "t-1"})["error"]["code"] == -31008


def test_payme_refund_takes_the_item_back(client: TestClient, user, db_session: Session) -> None:
    headers, user_id = user
    order = _order(client, headers)
    _pay_with_payme(client, order)
    client.put(
        "/api/v1/wardrobe/outfit",
        headers=headers,
        json={"head": "doppi", "face": None, "neck": None},
    )

    refunded = _rpc(client, "CancelTransaction", {"id": "payme-txn-1", "reason": 5})
    assert refunded["result"]["state"] == -2
    assert client.get(f"/api/v1/orders/{order['id']}", headers=headers).json()["status"] == (
        "refunded"
    )
    assert "doppi" not in client.get("/api/v1/wardrobe", headers=headers).json()["owned"]
    db_session.expire_all()
    assert db_session.get(RemiOutfit, user_id).head is None


def test_payme_transaction_times_out_after_12_hours(
    client: TestClient, user, db_session: Session, settings: Settings
) -> None:
    order = _order(client, user[0])
    start = datetime.now(UTC)
    params = {"id": "t-1", "time": now_ms(start), "amount": 500_000, "account": _account(order)}
    payme.handle(
        db_session, {"id": 1, "method": "CreateTransaction", "params": params}, settings, start
    )
    later = start + timedelta(milliseconds=payme.TRANSACTION_TIMEOUT_MS + 1)
    answer = payme.handle(
        db_session,
        {"id": 2, "method": "PerformTransaction", "params": {"id": "t-1"}},
        settings,
        later,
    )
    assert answer["error"]["code"] == -31008
    check = _rpc(client, "CheckTransaction", {"id": "t-1"})["result"]
    assert (check["state"], check["reason"]) == (-1, 4)


def test_payme_started_payment_finishes_after_the_order_expires(
    client: TestClient, user, db_session: Session
) -> None:
    order = _order(client, user[0])
    params = {"id": "t-1", "time": now_ms(), "amount": 500_000, "account": _account(order)}
    _rpc(client, "CreateTransaction", params)
    row = db_session.get(Order, uuid.UUID(order["id"]))
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db_session.commit()
    assert _rpc(client, "PerformTransaction", {"id": "t-1"})["result"]["state"] == 2
    # But a new payment for an expired order is refused.
    order2 = _order(client, user[0], item_id="red_bow")
    row2 = db_session.get(Order, uuid.UUID(order2["id"]))
    row2.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    db_session.commit()
    body = _rpc(client, "CheckPerformTransaction", {"amount": 300_000, "account": _account(order2)})
    assert body["error"]["code"] == -31051


def test_payme_statement(client: TestClient, user) -> None:
    order = _order(client, user[0])
    start = now_ms()
    _pay_with_payme(client, order)
    body = _rpc(client, "GetStatement", {"from": start - 1000, "to": now_ms() + 1000})
    [txn] = body["result"]["transactions"]
    assert txn["id"] == "payme-txn-1"
    assert txn["account"] == {"order_id": str(order["number"])}
    assert txn["state"] == 2
    assert txn["amount"] == 500_000
    empty = _rpc(client, "GetStatement", {"from": 0, "to": 1})
    assert empty["result"]["transactions"] == []


def test_payme_paid_surprise_is_made_and_refund_removes_it(
    client: TestClient, user, db_session: Session
) -> None:
    headers, _ = user
    birthday = _birthday(client, headers)
    order = _order(
        client,
        headers,
        kind="surprise",
        item_id=None,
        birthday_id=birthday["id"],
        style="cake",
        wish="  Happy birthday, Malika!  ",
        language="ru",
    )
    assert order["amount_uzs"] == 5_000
    _pay_with_payme(client, order)

    paid = client.get(f"/api/v1/orders/{order['id']}", headers=headers).json()
    assert paid["status"] == "paid"
    surprise = paid["surprise"]
    assert surprise["style"] == "cake"
    assert surprise["language"] == "ru"
    assert surprise["wish"] == "Happy birthday, Malika!"
    path = "/s/" + surprise["url"].rsplit("/s/", 1)[1]
    page = client.get(path)
    assert page.status_code == 200

    _rpc(client, "CancelTransaction", {"id": "payme-txn-1", "reason": 5})
    assert db_session.scalars(select(BirthdaySurprise)).all() == []


# --- CLICK ---------------------------------------------------------------------------


def _click_form(order: dict, **overrides: str) -> dict[str, str]:
    form = {
        "click_trans_id": "555001",
        "service_id": "31",
        "click_paydoc_id": "777001",
        "merchant_trans_id": str(order["number"]),
        "amount": f"{order['amount_uzs']}.00",
        "action": "0",
        "error": "0",
        "error_note": "Success",
        "sign_time": "2026-12-21 17:00:00",
    } | overrides
    form["sign_string"] = click.sign(form, CLICK_SECRET, complete=False)
    return form


def _complete_form(prepare_form: dict[str, str], prepare_id: int, **overrides: str) -> dict:
    form = prepare_form | {"action": "1", "merchant_prepare_id": str(prepare_id)} | overrides
    form["sign_string"] = click.sign(form, CLICK_SECRET, complete=True)
    return form


def test_click_sign_formula() -> None:
    form = {
        "click_trans_id": "1",
        "service_id": "2",
        "merchant_trans_id": "3",
        "amount": "4.00",
        "action": "0",
        "sign_time": "t",
        "merchant_prepare_id": "9",
    }
    import hashlib

    assert click.sign(form, "S", complete=False) == hashlib.md5(b"12S34.000t").hexdigest()
    assert click.sign(form | {"action": "1"}, "S", complete=True) == (
        hashlib.md5(b"12S394.001t").hexdigest()
    )


def test_click_full_payment(client: TestClient, user) -> None:
    headers, _ = user
    order = _order(client, headers, provider="click")
    form = _click_form(order)
    prepared = client.post("/payments/click/prepare", data=form).json()
    assert prepared["error"] == 0, prepared
    assert prepared["click_trans_id"] == 555001
    assert prepared["merchant_trans_id"] == str(order["number"])
    # Prepare again with the same CLICK transaction: same answer.
    assert client.post("/payments/click/prepare", data=form).json() == prepared

    done = client.post(
        "/payments/click/complete", data=_complete_form(form, prepared["merchant_prepare_id"])
    ).json()
    assert done["error"] == 0
    assert done["merchant_confirm_id"] == prepared["merchant_prepare_id"]
    assert "doppi" in client.get("/api/v1/wardrobe", headers=headers).json()["owned"]

    again = client.post(
        "/payments/click/complete", data=_complete_form(form, prepared["merchant_prepare_id"])
    ).json()
    assert again["error"] == -4
    # A new prepare for the paid order says "already paid".
    second = client.post(
        "/payments/click/prepare", data=_click_form(order, click_trans_id="555002")
    ).json()
    assert second["error"] == -4


def test_click_bad_requests(client: TestClient, user) -> None:
    order = _order(client, user[0], provider="click")
    form = _click_form(order)
    tampered = form | {"amount": "1.00"}
    assert client.post("/payments/click/prepare", data=tampered).json()["error"] == -1
    assert (
        client.post("/payments/click/prepare", data=_click_form(order, amount="1.00")).json()[
            "error"
        ]
        == -2
    )
    assert (
        client.post("/payments/click/prepare", data=_click_form(order, action="1")).json()["error"]
        == -3
    )
    assert (
        client.post(
            "/payments/click/prepare", data=_click_form(order, merchant_trans_id="123")
        ).json()["error"]
        == -5
    )
    assert (
        client.post("/payments/click/prepare", data=_click_form(order, service_id="99")).json()[
            "error"
        ]
        == -8
    )
    missing = {k: v for k, v in form.items() if k != "sign_time"}
    assert client.post("/payments/click/prepare", data=missing).json()["error"] == -8
    # A Payme order is not a CLICK order.
    payme_order = _order(client, user[0], item_id="red_bow")
    assert (
        client.post("/payments/click/prepare", data=_click_form(payme_order)).json()["error"] == -5
    )


def test_click_failed_payment_cancels(client: TestClient, user) -> None:
    headers, _ = user
    order = _order(client, headers, provider="click")
    form = _click_form(order)
    prepared = client.post("/payments/click/prepare", data=form).json()
    failed = client.post(
        "/payments/click/complete",
        data=_complete_form(form, prepared["merchant_prepare_id"], error="-5017"),
    ).json()
    assert failed["error"] == -9
    assert client.get(f"/api/v1/orders/{order['id']}", headers=headers).json()["status"] == (
        "pending"
    )
    # The cancelled transaction stays cancelled.
    retry = client.post(
        "/payments/click/complete", data=_complete_form(form, prepared["merchant_prepare_id"])
    ).json()
    assert retry["error"] == -9


def test_click_complete_unknown_prepare(client: TestClient, user) -> None:
    order = _order(client, user[0], provider="click")
    form = _click_form(order)
    assert (
        client.post("/payments/click/complete", data=_complete_form(form, 999)).json()["error"]
        == -6
    )


def test_click_without_a_secret_configured(client: TestClient, user) -> None:
    order = _order(client, user[0], provider="click")
    _use(_settings(CLICK_SECRET_KEY=None))
    assert client.post("/payments/click/prepare", data=_click_form(order)).json()["error"] == -1


# --- the development checkout ----------------------------------------------------------


def test_fake_checkout_is_off_by_default(client: TestClient, user) -> None:
    order = _order(client, user[0])
    assert client.get(f"/payments/test-checkout/{order['id']}").status_code == 404
    assert client.post(f"/payments/test-checkout/{order['id']}/pay").status_code == 404


@pytest.mark.parametrize("provider", ["payme", "click"])
def test_fake_checkout_runs_the_real_flow(client: TestClient, user, provider: str) -> None:
    headers, _ = user
    _use(_settings(PAYME_KEY=None, CLICK_SECRET_KEY=None, PAYMENTS_FAKE_CHECKOUT=True))
    order = _order(client, headers, provider=provider)
    assert order["pay_url"] == (
        f"https://remi.example/payments/test-checkout/{order['id']}?to=app&lang=uz&next=%2Fwardrobe"
    )
    page = client.get(f"/payments/test-checkout/{order['id']}")
    assert str(order["number"]) in page.text
    assert "TEST MODE" in page.text

    query = "to=app&lang=ru&next=%2Fwardrobe"
    resp = client.post(f"/payments/test-checkout/{order['id']}/pay?{query}", follow_redirects=False)
    assert resp.status_code == 303
    assert resp.headers["location"] == f"/pay/done?{query}"
    assert client.get(f"/api/v1/orders/{order['id']}", headers=headers).json()["status"] == "paid"
    assert "doppi" in client.get("/api/v1/wardrobe", headers=headers).json()["owned"]


@pytest.mark.parametrize(
    ("lang", "title", "button"),
    [
        ("en", "Thank you!", "Back to Remi"),
        ("ru", "Спасибо!", "Вернуться в Remi"),
        ("uz", "Rahmat!", "Remi’ga qaytish"),
        ("xx", "Rahmat!", "Remi’ga qaytish"),
    ],
)
def test_done_page_speaks_the_app_language(
    client: TestClient, settings: Settings, lang: str, title: str, button: str
) -> None:
    resp = client.get(f"/pay/done?lang={lang}")
    assert resp.status_code == 200
    assert f"<h1>{title}</h1>" in resp.text
    assert button in resp.text
    # Only one language on the page.
    other = {"en": "Thank you!", "ru": "Спасибо!", "uz": "Rahmat!"}
    assert sum(text in resp.text for text in other.values()) == 1


def test_done_page_returns_to_the_phone_app(client: TestClient, settings: Settings) -> None:
    resp = client.get("/pay/done?to=app")
    assert 'href="voicetodo://payment-done?next=%2F"' in resp.text
    assert "if (false)" in resp.text
    birthday = "/birthday/" + str(uuid.uuid4())
    resp = client.get("/pay/done", params={"to": "app", "next": birthday})
    assert f'href="voicetodo://payment-done?next=%2Fbirthday%2F{birthday[10:]}"' in resp.text


def test_done_page_returns_to_the_web_app(client: TestClient) -> None:
    _use(_settings(CORS_ORIGINS=["http://localhost:8081"]))
    resp = client.get("/pay/done?to=http://localhost:8081&lang=en&next=/wardrobe")
    assert 'href="http://localhost:8081/wardrobe"' in resp.text
    assert "if (true)" in resp.text
    assert "window.close()" in resp.text


def test_done_page_never_sends_people_to_other_sites(client: TestClient) -> None:
    _use(_settings(CORS_ORIGINS=["http://localhost:8081"]))
    resp = client.get("/pay/done?to=https://evil.example")
    assert "evil.example" not in resp.text
    assert 'href="voicetodo://payment-done?next=%2F"' in resp.text
    # Only the app's own pages: anything else goes to the start page.
    for bad in ("//evil.example", "/birthday/../../x", "https://evil.example", "/settings"):
        resp = client.get("/pay/done", params={"to": "http://localhost:8081", "next": bad})
        assert 'href="http://localhost:8081/"' in resp.text, bad


def test_surprise_orders_return_to_that_birthday(client: TestClient, user) -> None:
    headers, _ = user
    birthday = _birthday(client, headers)
    order = _order(
        client,
        headers,
        kind="surprise",
        item_id=None,
        provider="click",
        birthday_id=birthday["id"],
        style="party",
        wish="Hi!",
        language="uz",
    )
    assert f"next%3D%252Fbirthday%252F{birthday['id']}" in order["pay_url"]


def test_web_orders_return_to_the_web_app(client: TestClient) -> None:
    _use(_settings(CORS_ORIGINS=["http://localhost:8081"]))
    headers, _ = _register(client)
    order = _order(
        client, {**headers, "Origin": "http://localhost:8081"}, provider="click", ui_language="ru"
    )
    assert (
        "return_url=https%3A%2F%2Fremi.example%2Fpay%2Fdone%3Fto%3Dhttp%253A%252F%252F"
        in (order["pay_url"])
    )
    assert "lang%3Dru" in order["pay_url"]
    # An origin the API doesn't trust is treated like the phone app.
    other = _order(client, {**headers, "Origin": "https://evil.example"}, provider="click")
    assert "to%3Dapp" in other["pay_url"]


def test_fake_checkout_refused_in_production() -> None:
    with pytest.raises(ValueError, match="PAYMENTS_FAKE_CHECKOUT"):
        Settings(
            APP_ENV="production",
            JWT_SECRET_KEY="x" * 40,
            PAYMENTS_FAKE_CHECKOUT=True,
        )


def test_blank_settings_mean_unset() -> None:
    value = Settings(CLICK_SERVICE_ID="", PAYME_KEY=" ")  # type: ignore[arg-type]
    assert value.CLICK_SERVICE_ID is None
    assert value.PAYME_KEY is None
    assert not value.payme_ready
