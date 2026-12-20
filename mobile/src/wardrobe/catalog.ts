/**
 * Remi's wardrobe: what Remi can wear and how each item is unlocked.
 *
 * Earned items come from levels (carrots) and are never sold. Shop items cost
 * 3,000 to 10,000 so'm; some also need a level, so a purchase still feels
 * earned. Everything can be tried on for free.
 */
import { fmt, type Strings } from '@/src/i18n';
import { en } from '@/src/i18n/strings/en';

export type Slot = 'head' | 'face' | 'neck';

export type Tier = 'earned' | 'basic' | 'special' | 'limited';

export type ItemId =
  | 'sprout'
  | 'green_scarf'
  | 'scholar_cap'
  | 'golden_crown'
  | 'red_bow'
  | 'round_glasses'
  | 'bow_tie'
  | 'doppi'
  | 'heart_glasses'
  | 'winter_hat'
  | 'atlas_scarf';

export type WardrobeItem = {
  id: ItemId;
  name: string;
  slot: Slot;
  tier: Tier;
  /** Price in Uzbek so'm; null for earned items. */
  priceUzs: number | null;
  /** Level needed to wear (earned) or to buy (shop) the item. */
  level: number;
  description: string;
};


export const SLOTS: { id: Slot; label: string }[] = [
  { id: 'head', label: 'Head' },
  { id: 'face', label: 'Face' },
  { id: 'neck', label: 'Neck' },
];

export const ITEMS: WardrobeItem[] = [
  { id: 'sprout', name: 'Sprout', slot: 'head', tier: 'earned', priceUzs: null, level: 1, description: 'Where every garden starts.' },
  { id: 'green_scarf', name: 'Green scarf', slot: 'neck', tier: 'earned', priceUzs: null, level: 3, description: 'For Garden Hoppers.' },
  { id: 'scholar_cap', name: 'Scholar cap', slot: 'head', tier: 'earned', priceUzs: null, level: 4, description: 'For Carrot Scholars.' },
  { id: 'golden_crown', name: 'Golden crown', slot: 'head', tier: 'earned', priceUzs: null, level: 5, description: 'For Garden Keepers.' },
  { id: 'red_bow', name: 'Red bow', slot: 'head', tier: 'basic', priceUzs: 3_000, level: 1, description: 'A little bow by the ear.' },
  { id: 'round_glasses', name: 'Round glasses', slot: 'face', tier: 'basic', priceUzs: 5_000, level: 1, description: 'For reading the plan.' },
  { id: 'bow_tie', name: 'Bow tie', slot: 'neck', tier: 'basic', priceUzs: 5_000, level: 1, description: 'Smart, for big days.' },
  { id: 'doppi', name: 'Doppi', slot: 'head', tier: 'basic', priceUzs: 5_000, level: 1, description: 'A classic Uzbek skullcap.' },
  { id: 'heart_glasses', name: 'Heart glasses', slot: 'face', tier: 'special', priceUzs: 7_000, level: 2, description: 'For days you love.' },
  { id: 'winter_hat', name: 'Winter hat', slot: 'head', tier: 'special', priceUzs: 7_000, level: 1, description: 'Warm, with a pompom. Winter only.' },
  { id: 'atlas_scarf', name: 'Atlas scarf', slot: 'neck', tier: 'limited', priceUzs: 10_000, level: 2, description: 'Bright atlas silk.' },
];

const SHOP_PRICES = ITEMS.map((item) => item.priceUzs).filter((price): price is number => price !== null);

/** Cheapest and dearest shop item, for "items cost X to Y" copy. */
export const SHOP_PRICE_RANGE = { min: Math.min(...SHOP_PRICES), max: Math.max(...SHOP_PRICES) };

const BY_ID = new Map(ITEMS.map((item) => [item.id, item]));

export function itemById(id: string | null | undefined): WardrobeItem | undefined {
  return id ? BY_ID.get(id as ItemId) : undefined;
}

/** One item per slot; a missing slot means Remi wears nothing there. */
export type Outfit = Partial<Record<Slot, ItemId>>;

/** The look each level gives Remi when the user hasn't picked one. */
export function outfitForLevel(level: number): Outfit {
  const outfit: Outfit = {};
  if (level >= 5) outfit.head = 'golden_crown';
  else if (level === 4) outfit.head = 'scholar_cap';
  else if (level === 1) outfit.head = 'sprout';
  if (level >= 3) outfit.neck = 'green_scarf';
  return outfit;
}

/** Earned items unlock with the level; shop items once they are owned. */
export function isUnlocked(item: WardrobeItem, level: number, owned: ReadonlySet<string>): boolean {
  return item.tier === 'earned' ? level >= item.level : owned.has(item.id);
}

/** Why an item can't be worn yet, or null when it can. Uses English unless given strings. */
export function lockReason(
  item: WardrobeItem,
  level: number,
  owned: ReadonlySet<string>,
  s: Strings = en,
): string | null {
  if (isUnlocked(item, level, owned)) return null;
  const name = s.items[item.id].name;
  if (item.tier === 'earned') return fmt(s.wardrobe.lockLevel, { name, level: item.level });
  const price = formatUzs(item.priceUzs ?? 0, s.common.currency);
  return fmt(level < item.level ? s.wardrobe.lockPriceLevel : s.wardrobe.lockPrice, {
    name,
    price,
    level: item.level,
  });
}

/**
 * The outfit Remi actually wears: the saved pick (or the level look when there
 * is none), minus anything no longer unlocked or in the wrong slot.
 */
export function resolveOutfit(
  saved: Outfit | null,
  level: number,
  owned: ReadonlySet<string>,
): Outfit {
  const base = saved ?? outfitForLevel(level);
  const outfit: Outfit = {};
  for (const { id: slot } of SLOTS) {
    const item = itemById(base[slot]);
    if (item && item.slot === slot && isUnlocked(item, level, owned)) outfit[slot] = item.id;
  }
  return outfit;
}

export function sameOutfit(a: Outfit, b: Outfit): boolean {
  return SLOTS.every(({ id }) => (a[id] ?? null) === (b[id] ?? null));
}

/** "5 000 so‘m", with non-breaking spaces so a price never wraps. */
export function formatUzs(amount: number, currency: string = en.common.currency): string {
  const digits = String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${digits}\u00A0${currency}`;
}

export function outfitItems(outfit: Outfit): WardrobeItem[] {
  return SLOTS.map(({ id }) => itemById(outfit[id])).filter((item): item is WardrobeItem => !!item);
}
