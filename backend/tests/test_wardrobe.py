"""Wardrobe: catalog, level from carrots, owned items, outfit rules and isolation."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import OwnedWardrobeItem, RemiOutfit, Task, User
from app.wardrobe.catalog import ITEMS, outfit_for_level
from app.wardrobe.garden import level_for, total_carrots

NOW = datetime(2026, 12, 19, 12, 0, tzinfo=UTC)


def _register(client: TestClient, email: str = "pat@example.com") -> dict:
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
    return resp.json()


def _auth(body: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {body['tokens']['access_token']}"}


def _user_id(body: dict) -> uuid.UUID:
    return uuid.UUID(body["user"]["id"])


def _grant(db: Session, user_id: uuid.UUID, item_id: str) -> None:
    db.add(OwnedWardrobeItem(user_id=user_id, item_id=item_id, source="gift"))
    db.commit()


def _done_task(user_id: uuid.UUID, day: datetime, *, due: bool = True) -> Task:
    """A task added in the morning and finished an hour later (counts for carrots)."""
    return Task(
        user_id=user_id,
        title="Read",
        due_at_utc=day if due else None,
        status="done",
        created_at=day - timedelta(hours=1),
        completed_at_utc=day,
    )


def _give_level_2(db: Session, user_id: uuid.UUID) -> None:
    """10 days of finishing everything planned = 30 carrots (+ weekly bonuses)."""
    for days_ago in range(10):
        db.add(_done_task(user_id, datetime.now(UTC) - timedelta(days=days_ago, hours=1)))
    db.commit()


# --- catalog and level rules --------------------------------------------------------


def test_catalog_prices_match_the_agreed_ones() -> None:
    prices = {item.id: item.price_uzs for item in ITEMS}
    assert prices["red_bow"] == 3_000
    assert prices["doppi"] == 5_000
    assert prices["winter_hat"] == 7_000
    assert prices["atlas_scarf"] == 10_000
    shop = [item.price_uzs for item in ITEMS if item.tier != "earned"]
    assert all(price is not None and 3_000 <= price <= 10_000 for price in shop)
    assert all(item.price_uzs is None for item in ITEMS if item.tier == "earned")


@pytest.mark.parametrize(
    ("carrots", "level"),
    [(0, 1), (29, 1), (30, 2), (119, 2), (120, 3), (300, 4), (699, 4), (700, 5), (5000, 5)],
)
def test_level_thresholds(carrots: int, level: int) -> None:
    assert level_for(carrots) == level


def test_level_looks() -> None:
    assert outfit_for_level(1) == {"head": "sprout"}
    assert outfit_for_level(2) == {}
    assert outfit_for_level(3) == {"neck": "green_scarf"}
    assert outfit_for_level(4) == {"head": "scholar_cap", "neck": "green_scarf"}
    assert outfit_for_level(5) == {"head": "golden_crown", "neck": "green_scarf"}


def test_carrots_for_a_full_day_a_half_day_and_quick_ticks() -> None:
    uid = uuid.uuid4()
    day1 = NOW - timedelta(days=2)
    day2 = NOW - timedelta(days=1)
    tasks = [
        # Day 1: both planned tasks done -> 3 carrots.
        _done_task(uid, day1),
        _done_task(uid, day1),
        # Day 2: one of two planned done -> 2 carrots.
        _done_task(uid, day2),
        Task(user_id=uid, title="Skip", due_at_utc=day2, status="pending", created_at=day1),
        # Today: added and ticked off at once -> nothing.
        Task(
            user_id=uid,
            title="Quick",
            status="done",
            created_at=NOW - timedelta(minutes=2),
            completed_at_utc=NOW,
        ),
        # Cancelled tasks never count.
        Task(user_id=uid, title="Gone", due_at_utc=NOW, status="cancelled", created_at=day1),
    ]
    assert total_carrots(tasks, "Asia/Tashkent", NOW) == 5


def test_future_days_earn_nothing_and_weekly_bonus_adds_five() -> None:
    uid = uuid.uuid4()
    # Mon 14 - Fri 18 Dec 2026: five full days of 3 carrots + a 5-carrot bonus.
    week = [datetime(2026, 12, 14 + i, 10, 0, tzinfo=UTC) for i in range(5)]
    tasks = [_done_task(uid, day) for day in week]
    assert total_carrots(tasks, "UTC", NOW) == 5 * 3 + 5
    # A task finished "tomorrow" (clock skew) does not count yet.
    tasks.append(_done_task(uid, NOW + timedelta(days=1)))
    assert total_carrots(tasks, "UTC", NOW) == 20


def test_local_day_uses_the_user_timezone() -> None:
    uid = uuid.uuid4()
    # 20:00 UTC on the 17th is already the 18th in Tashkent (UTC+5): one day, not two.
    tasks = [
        _done_task(uid, datetime(2026, 12, 17, 20, 0, tzinfo=UTC), due=False),
        _done_task(uid, datetime(2026, 12, 18, 6, 0, tzinfo=UTC), due=False),
    ]
    assert total_carrots(tasks, "Asia/Tashkent", NOW) == 1
    assert total_carrots(tasks, "UTC", NOW) == 2


# --- API ------------------------------------------------------------------------------


def test_wardrobe_requires_auth(client: TestClient) -> None:
    assert client.get("/api/v1/wardrobe").status_code == 401
    assert client.put("/api/v1/wardrobe/outfit", json={}).status_code == 401
    assert client.delete("/api/v1/wardrobe/outfit").status_code == 401


def test_new_user_wardrobe(client: TestClient) -> None:
    body = _register(client)
    resp = client.get("/api/v1/wardrobe", headers=_auth(body))
    assert resp.status_code == 200
    data = resp.json()
    assert data["level"] == 1
    assert data["carrots"] == 0
    assert data["owned"] == []
    assert data["outfit"] is None
    assert len(data["items"]) == len(ITEMS)
    doppi = next(item for item in data["items"] if item["id"] == "doppi")
    assert doppi == {"id": "doppi", "slot": "head", "tier": "basic", "price_uzs": 5000, "level": 1}


def test_wear_an_earned_item_and_nothing_elsewhere(client: TestClient) -> None:
    body = _register(client)
    resp = client.put(
        "/api/v1/wardrobe/outfit",
        headers=_auth(body),
        json={"head": "sprout", "face": None, "neck": None},
    )
    assert resp.status_code == 200
    assert resp.json()["outfit"] == {"head": "sprout", "face": None, "neck": None}
    # An empty look is allowed too: Remi wears nothing.
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={})
    assert resp.json()["outfit"] == {"head": None, "face": None, "neck": None}


def test_cannot_wear_a_shop_item_that_is_not_owned(client: TestClient) -> None:
    body = _register(client)
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "doppi"})
    assert resp.status_code == 403
    assert "doppi" in resp.json()["detail"]


def test_can_wear_a_shop_item_once_owned(client: TestClient, db_session: Session) -> None:
    body = _register(client)
    _grant(db_session, _user_id(body), "doppi")
    _grant(db_session, _user_id(body), "atlas_scarf")
    resp = client.put(
        "/api/v1/wardrobe/outfit",
        headers=_auth(body),
        json={"head": "doppi", "neck": "atlas_scarf"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["owned"] == ["atlas_scarf", "doppi"]
    assert data["outfit"] == {"head": "doppi", "face": None, "neck": "atlas_scarf"}


def test_cannot_wear_an_earned_item_above_the_level(client: TestClient) -> None:
    body = _register(client)
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "golden_crown"})
    assert resp.status_code == 403


def test_level_comes_from_finished_tasks(client: TestClient, db_session: Session) -> None:
    body = _register(client)
    _give_level_2(db_session, _user_id(body))
    data = client.get("/api/v1/wardrobe", headers=_auth(body)).json()
    assert data["carrots"] >= 30
    assert data["level"] == 2


@pytest.mark.parametrize(
    "payload",
    [
        {"head": "no_such_hat"},
        {"face": "doppi"},  # a head item in the face slot
        {"neck": "round_glasses"},
    ],
)
def test_unknown_items_and_wrong_slots_are_rejected(client: TestClient, payload: dict) -> None:
    body = _register(client)
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json=payload)
    assert resp.status_code == 422


def test_unknown_fields_are_rejected(client: TestClient) -> None:
    body = _register(client)
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"tail": "sprout"})
    assert resp.status_code == 422


def test_failed_save_keeps_the_previous_outfit(client: TestClient) -> None:
    body = _register(client)
    client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "sprout"})
    client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "doppi"})
    data = client.get("/api/v1/wardrobe", headers=_auth(body)).json()
    assert data["outfit"]["head"] == "sprout"


def test_reset_brings_back_the_level_look(client: TestClient, db_session: Session) -> None:
    body = _register(client)
    client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "sprout"})
    resp = client.delete("/api/v1/wardrobe/outfit", headers=_auth(body))
    assert resp.status_code == 200
    assert resp.json()["outfit"] is None
    assert db_session.scalars(select(RemiOutfit)).all() == []
    # Resetting twice is fine.
    assert client.delete("/api/v1/wardrobe/outfit", headers=_auth(body)).status_code == 200


def test_owned_items_and_outfits_are_per_user(client: TestClient, db_session: Session) -> None:
    alice = _register(client, "alice@example.com")
    bob = _register(client, "bob@example.com")
    _grant(db_session, _user_id(alice), "doppi")
    client.put("/api/v1/wardrobe/outfit", headers=_auth(alice), json={"head": "doppi"})

    bob_data = client.get("/api/v1/wardrobe", headers=_auth(bob)).json()
    assert bob_data["owned"] == []
    assert bob_data["outfit"] is None
    resp = client.put("/api/v1/wardrobe/outfit", headers=_auth(bob), json={"head": "doppi"})
    assert resp.status_code == 403


def test_deleting_the_account_removes_wardrobe_data(
    client: TestClient, db_session: Session
) -> None:
    body = _register(client)
    _grant(db_session, _user_id(body), "doppi")
    client.put("/api/v1/wardrobe/outfit", headers=_auth(body), json={"head": "doppi"})
    resp = client.post(
        "/api/v1/me/delete", headers=_auth(body), json={"password": "first-password-1"}
    )
    assert resp.status_code == 204
    db_session.expire_all()
    assert db_session.scalars(select(User)).all() == []
    assert db_session.scalars(select(OwnedWardrobeItem)).all() == []
    assert db_session.scalars(select(RemiOutfit)).all() == []
