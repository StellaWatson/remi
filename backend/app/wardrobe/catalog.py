"""What Remi can wear and how each item unlocks.

Keep in step with mobile/src/wardrobe/catalog.ts. The server copy is the one
that counts: prices and unlock rules are checked here, never trusted from the app.
Earned items come from levels and are never sold. Shop items are worn once owned;
buying one may also need a level.
"""

from dataclasses import dataclass
from typing import Literal

Slot = Literal["head", "face", "neck"]
Tier = Literal["earned", "basic", "special", "limited"]

SLOTS: tuple[Slot, ...] = ("head", "face", "neck")


@dataclass(frozen=True)
class WardrobeItem:
    id: str
    slot: Slot
    tier: Tier
    price_uzs: int | None
    level: int


ITEMS: tuple[WardrobeItem, ...] = (
    WardrobeItem("sprout", "head", "earned", None, 1),
    WardrobeItem("green_scarf", "neck", "earned", None, 3),
    WardrobeItem("scholar_cap", "head", "earned", None, 4),
    WardrobeItem("golden_crown", "head", "earned", None, 5),
    WardrobeItem("red_bow", "head", "basic", 3_000, 1),
    WardrobeItem("round_glasses", "face", "basic", 5_000, 1),
    WardrobeItem("bow_tie", "neck", "basic", 5_000, 1),
    WardrobeItem("doppi", "head", "basic", 5_000, 1),
    WardrobeItem("heart_glasses", "face", "special", 7_000, 2),
    WardrobeItem("winter_hat", "head", "special", 7_000, 1),
    WardrobeItem("atlas_scarf", "neck", "limited", 10_000, 2),
)

BY_ID: dict[str, WardrobeItem] = {item.id: item for item in ITEMS}


def is_unlocked(item: WardrobeItem, level: int, owned: set[str]) -> bool:
    """Earned items unlock with the level; shop items once owned."""
    return level >= item.level if item.tier == "earned" else item.id in owned


def outfit_for_level(level: int) -> dict[Slot, str]:
    """The look each level gives Remi when the user has not picked one."""
    outfit: dict[Slot, str] = {}
    if level >= 5:
        outfit["head"] = "golden_crown"
    elif level == 4:
        outfit["head"] = "scholar_cap"
    elif level == 1:
        outfit["head"] = "sprout"
    if level >= 3:
        outfit["neck"] = "green_scarf"
    return outfit
