"""Remi's wardrobe: catalog, owned items and the outfit Remi wears.

Shop items are bought through orders (app/routers/payments.py); a paid order
adds the item to owned_wardrobe_items.
"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import OwnedWardrobeItem, RemiOutfit, Task, User
from app.schemas import OutfitBody, WardrobeItemOut, WardrobeOut
from app.wardrobe.catalog import BY_ID, ITEMS, SLOTS, is_unlocked
from app.wardrobe.garden import level_for, total_carrots

router = APIRouter(prefix="/wardrobe", tags=["Wardrobe"])


def _owned(db: Session, user: User) -> set[str]:
    rows = db.scalars(select(OwnedWardrobeItem.item_id).where(OwnedWardrobeItem.user_id == user.id))
    return set(rows)


def _carrots(db: Session, user: User) -> int:
    tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
    return total_carrots(tasks, user.timezone, datetime.now(UTC))


def user_level(db: Session, user: User) -> int:
    return level_for(_carrots(db, user))


def _wardrobe(db: Session, user: User) -> WardrobeOut:
    carrots = _carrots(db, user)
    saved = db.get(RemiOutfit, user.id)
    return WardrobeOut(
        level=level_for(carrots),
        carrots=carrots,
        owned=sorted(_owned(db, user)),
        outfit=OutfitBody(head=saved.head, face=saved.face, neck=saved.neck) if saved else None,
        items=[
            WardrobeItemOut(
                id=item.id,
                slot=item.slot,
                tier=item.tier,
                price_uzs=item.price_uzs,
                level=item.level,
            )
            for item in ITEMS
        ],
    )


@router.get("", response_model=WardrobeOut)
def read_wardrobe(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WardrobeOut:
    """Return the catalog, the user's level, owned items and saved outfit."""
    return _wardrobe(db, current_user)


@router.put("/outfit", response_model=WardrobeOut)
def wear_outfit(
    payload: OutfitBody,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WardrobeOut:
    """Save the look Remi wears. Every item must exist, fit its slot and be unlocked."""
    picks = {slot: getattr(payload, slot) for slot in SLOTS}
    for slot, item_id in picks.items():
        if item_id is None:
            continue
        item = BY_ID.get(item_id)
        if item is None or item.slot != slot:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"'{item_id}' is not a {slot} item",
            )

    level = level_for(_carrots(db, current_user))
    owned = _owned(db, current_user)
    for item_id in picks.values():
        if item_id is not None and not is_unlocked(BY_ID[item_id], level, owned):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"'{item_id}' is not unlocked yet",
            )

    saved = db.get(RemiOutfit, current_user.id)
    if saved is None:
        saved = RemiOutfit(user_id=current_user.id)
        db.add(saved)
    saved.head, saved.face, saved.neck = picks["head"], picks["face"], picks["neck"]
    db.commit()
    return _wardrobe(db, current_user)


@router.delete("/outfit", response_model=WardrobeOut)
def reset_outfit(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WardrobeOut:
    """Forget the saved pick so Remi wears the level look again."""
    saved = db.get(RemiOutfit, current_user.id)
    if saved is not None:
        db.delete(saved)
        db.commit()
    return _wardrobe(db, current_user)
