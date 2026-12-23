"""Web push: subscriptions, the due check (tasks, birthdays), the cron endpoint."""

from collections.abc import Generator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.main import app
from app.models import Birthday, PushSubscription, ReminderLog, Task, User
from app.notifications.dispatch import falls_on, run_due
from app.notifications.keys import make_keys
from app.notifications.sender import Outcome, get_push_sender

FCM = "https://fcm.googleapis.com/fcm/send/abc123"
KEYS = {"p256dh": "B" * 87, "auth": "a" * 22}


class FakeSender:
    """Records what would be pushed; can pretend a browser is gone or failing."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, dict[str, Any]]] = []
        self.outcome = Outcome.SENT

    def send(self, subscription: PushSubscription, payload: dict[str, Any], ttl: int) -> Outcome:
        if self.outcome is Outcome.SENT:
            self.sent.append((subscription.endpoint, payload))
        return self.outcome


@pytest.fixture
def push_on(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    public, private = make_keys()
    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", public)
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", private)
    monkeypatch.setattr(settings, "CRON_SECRET", "cron-secret-for-tests")
    monkeypatch.setattr(settings, "BIRTHDAY_NOTIFY_HOUR", 9)


@pytest.fixture
def sender() -> Generator[FakeSender, None, None]:
    fake = FakeSender()
    app.dependency_overrides[get_push_sender] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_push_sender, None)


def _register(
    client: TestClient,
    email: str = "pat@example.com",
    timezone: str = "Asia/Tashkent",
    birth_date: str = "1995-05-17",
) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "first-password-1",
            "timezone": timezone,
            "birth_date": birth_date,
        },
    )
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['tokens']['access_token']}"}


def _subscribe(client: TestClient, headers: dict[str, str], endpoint: str = FCM, lang: str = "en"):
    return client.post(
        "/api/v1/notifications/subscriptions",
        headers=headers,
        json={"endpoint": endpoint, "keys": KEYS, "language": lang},
    )


def _user(db: Session, email: str = "pat@example.com") -> User:
    user = db.scalar(select(User).where(User.email == email))
    assert user is not None
    return user


def _task(db: Session, user: User, title: str, due: datetime | None, status: str = "pending"):
    task = Task(user_id=user.id, title=title, due_at_utc=due, status=status)
    db.add(task)
    db.commit()
    return task


# --- config and subscriptions -------------------------------------------------


def test_push_config_off_without_keys(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(get_settings(), "VAPID_PRIVATE_KEY", None)
    resp = client.get("/api/v1/notifications/push-config")
    assert resp.status_code == 200
    assert resp.json() == {"enabled": False, "public_key": None}


def test_push_config_gives_public_key(client: TestClient, push_on: None):
    body = client.get("/api/v1/notifications/push-config").json()
    assert body["enabled"] is True
    assert body["public_key"] == get_settings().VAPID_PUBLIC_KEY


def test_subscribe_refused_when_push_is_off(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(get_settings(), "VAPID_PRIVATE_KEY", None)
    headers = _register(client)
    assert _subscribe(client, headers).status_code == 503


def test_subscribe_needs_login(client: TestClient, push_on: None):
    resp = client.post("/api/v1/notifications/subscriptions", json={"endpoint": FCM, "keys": KEYS})
    assert resp.status_code == 401


def test_subscribe_and_status(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    assert _subscribe(client, headers, lang="uz").status_code == 204
    # The same browser again only updates the row.
    assert _subscribe(client, headers, lang="ru").status_code == 204
    subs = db_session.scalars(select(PushSubscription)).all()
    assert len(subs) == 1 and subs[0].language == "ru"
    status = client.get("/api/v1/notifications/subscriptions", headers=headers).json()
    assert status == {"subscriptions": 1}


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/fcm/send/x",  # not https
        "https://localhost/push",
        "https://169.254.169.254/latest/meta-data",
        "https://fcm.googleapis.com.evil.example/x",
        "https://evilfcm.googleapis.com.example/x",
        "https://fcm.googleapis.com:8443/x",
    ],
)
def test_subscribe_rejects_unknown_push_hosts(client: TestClient, push_on: None, endpoint: str):
    headers = _register(client)
    assert _subscribe(client, headers, endpoint=endpoint).status_code == 422


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/QK1abc",
        "https://wns2-db5p.notify.windows.com/w/?token=abc",
    ],
)
def test_subscribe_accepts_known_push_hosts(client: TestClient, push_on: None, endpoint: str):
    headers = _register(client)
    assert _subscribe(client, headers, endpoint=endpoint).status_code == 204


def test_browser_moves_to_the_account_that_signs_in(
    client: TestClient, db_session: Session, push_on: None
):
    first = _register(client, "a@example.com")
    second = _register(client, "b@example.com")
    _subscribe(client, first)
    _subscribe(client, second)
    sub = db_session.scalar(select(PushSubscription))
    assert sub is not None and sub.user_id == _user(db_session, "b@example.com").id


def test_unsubscribe_only_removes_own(client: TestClient, db_session: Session, push_on: None):
    owner = _register(client, "a@example.com")
    other = _register(client, "b@example.com")
    _subscribe(client, owner)
    resp = client.post(
        "/api/v1/notifications/subscriptions/remove", headers=other, json={"endpoint": FCM}
    )
    assert resp.status_code == 204
    assert db_session.scalar(select(PushSubscription)) is not None
    client.post("/api/v1/notifications/subscriptions/remove", headers=owner, json={"endpoint": FCM})
    assert db_session.scalar(select(PushSubscription)) is None


def test_send_test(client: TestClient, push_on: None, sender: FakeSender):
    headers = _register(client)
    assert client.post("/api/v1/notifications/test", headers=headers).status_code == 404
    _subscribe(client, headers, lang="ru")
    resp = client.post("/api/v1/notifications/test", headers=headers)
    assert resp.json() == {"sent": 1}
    assert sender.sent[0][1]["title"] == "🔔 Напоминания включены"


def test_send_test_forgets_gone_browser(
    client: TestClient, db_session: Session, push_on: None, sender: FakeSender
):
    headers = _register(client)
    _subscribe(client, headers)
    sender.outcome = Outcome.GONE
    assert client.post("/api/v1/notifications/test", headers=headers).json() == {"sent": 0}
    assert db_session.scalar(select(PushSubscription)) is None


def test_deleting_account_removes_subscriptions(
    client: TestClient, db_session: Session, push_on: None
):
    headers = _register(client)
    _subscribe(client, headers)
    user = _user(db_session)
    db_session.delete(user)
    db_session.commit()
    assert db_session.scalar(select(PushSubscription)) is None


# --- the due check: tasks -----------------------------------------------------


def test_due_task_is_sent_once(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    user = _user(db_session)
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    task = _task(db_session, user, "Call mom", now - timedelta(seconds=30))
    _task(db_session, user, "Later", now + timedelta(minutes=5))
    _task(db_session, user, "Done already", now - timedelta(minutes=1), status="done")
    _task(db_session, user, "Long ago", now - timedelta(hours=3))
    _task(db_session, user, "No time", None)

    fake = FakeSender()
    result = run_due(db_session, fake, now)
    assert result.sent == 1
    payload = fake.sent[0][1]
    assert payload["title"] == "⏰ Call mom"
    assert payload["speak"] == "It's time: Call mom"
    assert payload["url"] == f"/task/{task.id}"
    assert payload["kind"] == "task"

    # Next minute: nothing again.
    assert run_due(db_session, fake, now + timedelta(minutes=1)).sent == 0
    log = db_session.scalar(select(ReminderLog))
    assert log is not None and log.delivered is True and log.kind == "task"


def test_snoozed_task_rings_again(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    task = _task(db_session, _user(db_session), "Drink water", now)
    fake = FakeSender()
    run_due(db_session, fake, now)
    task.due_at_utc = now + timedelta(minutes=10)
    task.status = "snoozed"
    db_session.commit()
    assert run_due(db_session, fake, now + timedelta(minutes=10)).sent == 1
    assert len(fake.sent) == 2


def test_task_goes_to_every_browser_in_its_language(
    client: TestClient, db_session: Session, push_on: None
):
    headers = _register(client)
    _subscribe(client, headers, lang="uz")
    _subscribe(client, headers, endpoint="https://web.push.apple.com/phone", lang="ru")
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    _task(db_session, _user(db_session), "Dars", now)
    fake = FakeSender()
    assert run_due(db_session, fake, now).sent == 2
    speaks = sorted(p["speak"] for _, p in fake.sent)
    assert speaks == ["Vaqt bo'ldi: Dars", "Пора: Dars"]


def test_tasks_only_go_to_their_owner(client: TestClient, db_session: Session, push_on: None):
    owner = _register(client, "a@example.com")
    other = _register(client, "b@example.com")
    _subscribe(client, owner)
    _subscribe(client, other, endpoint="https://web.push.apple.com/other")
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    _task(db_session, _user(db_session, "a@example.com"), "Secret plan", now)
    fake = FakeSender()
    run_due(db_session, fake, now)
    assert [endpoint for endpoint, _ in fake.sent] == [FCM]


def test_gone_browser_is_forgotten(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    _task(db_session, _user(db_session), "Call mom", now)
    fake = FakeSender()
    fake.outcome = Outcome.GONE
    result = run_due(db_session, fake, now)
    assert result.removed == 1
    assert db_session.scalar(select(PushSubscription)) is None
    log = db_session.scalar(select(ReminderLog))
    assert log is not None and log.delivered is False


def test_failed_send_is_counted(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    _task(db_session, _user(db_session), "Call mom", now)
    fake = FakeSender()
    fake.outcome = Outcome.FAILED
    assert run_due(db_session, fake, now).failed == 1
    assert db_session.scalar(select(PushSubscription)) is not None


def test_disabled_user_gets_nothing(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    user = _user(db_session)
    now = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    _task(db_session, user, "Call mom", now)
    user.disabled_at = now
    db_session.commit()
    assert run_due(db_session, FakeSender(), now).sent == 0


def test_nothing_to_do_without_subscriptions(db_session: Session):
    assert run_due(db_session, FakeSender()).sent == 0


# --- the due check: birthdays -------------------------------------------------


def _birthday(db: Session, user: User, name: str, month: int, day: int) -> Birthday:
    birthday = Birthday(user_id=user.id, name=name, month=month, day=day)
    db.add(birthday)
    db.commit()
    return birthday


def test_friends_birthday_goes_to_the_user_who_saved_it(
    client: TestClient, db_session: Session, push_on: None
):
    saver = _register(client, "saver@example.com")
    stranger = _register(client, "stranger@example.com")
    _subscribe(client, saver)
    _subscribe(client, stranger, endpoint="https://web.push.apple.com/stranger")
    _birthday(db_session, _user(db_session, "saver@example.com"), "Stella", 12, 23)

    # 04:00 UTC is 09:00 in Tashkent: the notify hour.
    now = datetime(2026, 12, 23, 4, 0, tzinfo=UTC)
    fake = FakeSender()
    assert run_due(db_session, fake, now).sent == 1
    endpoint, payload = fake.sent[0]
    assert endpoint == FCM
    assert payload["title"] == "🎂 Today is Stella's birthday!"
    assert payload["url"] == "/birthdays"
    # Once a day only.
    assert run_due(db_session, fake, now + timedelta(hours=3)).sent == 0


def test_birthday_waits_for_the_local_notify_hour(
    client: TestClient, db_session: Session, push_on: None
):
    headers = _register(client)
    _subscribe(client, headers)
    _birthday(db_session, _user(db_session), "Stella", 12, 23)
    fake = FakeSender()
    # 03:59 UTC is 08:59 in Tashkent.
    assert run_due(db_session, fake, datetime(2026, 12, 23, 3, 59, tzinfo=UTC)).sent == 0
    assert run_due(db_session, fake, datetime(2026, 12, 23, 4, 0, tzinfo=UTC)).sent == 1


def test_birthday_uses_the_users_own_date(client: TestClient, db_session: Session, push_on: None):
    # In New York it is still 22 December when Tashkent is on the 23rd.
    headers = _register(client, timezone="America/New_York")
    _subscribe(client, headers)
    _birthday(db_session, _user(db_session), "Stella", 12, 23)
    fake = FakeSender()
    assert run_due(db_session, fake, datetime(2026, 12, 23, 10, 0, tzinfo=UTC)).sent == 0
    assert run_due(db_session, fake, datetime(2026, 12, 23, 14, 0, tzinfo=UTC)).sent == 1


def test_my_own_birthday(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client, birth_date="1998-12-23")
    client.patch("/api/v1/me", headers=headers, json={"display_name": "Stella"})
    _subscribe(client, headers, lang="ru")
    fake = FakeSender()
    assert run_due(db_session, fake, datetime(2026, 12, 23, 4, 0, tzinfo=UTC)).sent == 1
    assert fake.sent[0][1]["title"] == "🎉 С днём рождения, Stella!"
    assert run_due(db_session, fake, datetime(2026, 12, 23, 18, 0, tzinfo=UTC)).sent == 0


def test_next_year_birthday_is_sent_again(client: TestClient, db_session: Session, push_on: None):
    headers = _register(client)
    _subscribe(client, headers)
    _birthday(db_session, _user(db_session), "Stella", 12, 23)
    fake = FakeSender()
    run_due(db_session, fake, datetime(2026, 12, 23, 5, 0, tzinfo=UTC))
    assert run_due(db_session, fake, datetime(2027, 12, 23, 5, 0, tzinfo=UTC)).sent == 1


def test_leap_day_birthdays():
    assert falls_on(2, 29, date(2027, 2, 28))
    assert not falls_on(2, 29, date(2028, 2, 28))
    assert falls_on(2, 29, date(2028, 2, 29))
    assert falls_on(12, 23, date(2026, 12, 23))
    assert not falls_on(12, 23, date(2026, 12, 24))


# --- the cron endpoint ---------------------------------------------------------


def test_run_needs_cron_secret_set(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(get_settings(), "CRON_SECRET", None)
    assert client.post("/api/v1/notifications/run").status_code == 503


def test_run_rejects_wrong_secret(client: TestClient, push_on: None):
    assert client.post("/api/v1/notifications/run").status_code == 403
    resp = client.post("/api/v1/notifications/run", headers={"X-Cron-Secret": "nope"})
    assert resp.status_code == 403


def test_run_sends_due(client: TestClient, db_session: Session, push_on: None, sender: FakeSender):
    headers = _register(client)
    _subscribe(client, headers)
    _task(db_session, _user(db_session), "Call mom", datetime.now(UTC) - timedelta(seconds=5))
    resp = client.post(
        "/api/v1/notifications/run", headers={"X-Cron-Secret": "cron-secret-for-tests"}
    )
    assert resp.status_code == 200
    assert resp.json() == {"sent": 1, "failed": 0, "removed": 0}


def test_keys_are_valid_for_pywebpush():
    from py_vapid import Vapid

    public, private = make_keys()
    vapid = Vapid.from_string(private)
    assert vapid.private_key is not None
    assert len(public) == 87  # 65 bytes, base64url without padding


class _Resp:
    def __init__(self, code: int) -> None:
        self.status_code = code


@pytest.mark.parametrize(
    ("code", "expected"),
    [(410, Outcome.GONE), (404, Outcome.GONE), (500, Outcome.FAILED), (None, Outcome.FAILED)],
)
def test_web_push_sender_maps_errors(
    monkeypatch: pytest.MonkeyPatch, push_on: None, code: int | None, expected: Outcome
):
    from pywebpush import WebPushException

    from app.notifications import sender as sender_module

    def fake_webpush(**_kwargs: Any) -> None:
        raise WebPushException("push failed", response=_Resp(code) if code else None)

    monkeypatch.setattr(sender_module, "webpush", fake_webpush)
    sub = PushSubscription(endpoint=FCM, p256dh=KEYS["p256dh"], auth=KEYS["auth"], language="en")
    assert sender_module.WebPushSender().send(sub, {"title": "x"}, 60) is expected


def test_web_push_sender_sends(monkeypatch: pytest.MonkeyPatch, push_on: None):
    from app.notifications import sender as sender_module

    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(sender_module, "webpush", lambda **kwargs: calls.append(kwargs))
    sub = PushSubscription(endpoint=FCM, p256dh=KEYS["p256dh"], auth=KEYS["auth"], language="en")
    assert sender_module.WebPushSender().send(sub, {"title": "Çay"}, 60) is Outcome.SENT
    assert calls[0]["subscription_info"]["endpoint"] == FCM
    assert calls[0]["ttl"] == 60
    assert "Çay" in calls[0]["data"]
