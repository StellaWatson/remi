import {
  formatUzs,
  ITEMS,
  isUnlocked,
  itemById,
  lockReason,
  outfitForLevel,
  resolveOutfit,
  sameOutfit,
  SHOP_PRICE_RANGE,
} from '@/src/wardrobe/catalog';

const NONE = new Set<string>();

describe('wardrobe catalog', () => {
  it('prices every shop item between 3 000 and 10 000 so‘m and never sells earned items', () => {
    for (const item of ITEMS) {
      if (item.tier === 'earned') {
        expect(item.priceUzs).toBeNull();
      } else {
        expect(item.priceUzs).toBeGreaterThanOrEqual(3_000);
        expect(item.priceUzs).toBeLessThanOrEqual(10_000);
      }
    }
    expect(SHOP_PRICE_RANGE).toEqual({ min: 3_000, max: 10_000 });
  });

  it('uses the agreed prices', () => {
    expect(itemById('red_bow')!.priceUzs).toBe(3_000);
    expect(itemById('doppi')!.priceUzs).toBe(5_000);
    expect(itemById('winter_hat')!.priceUzs).toBe(7_000);
  });

  it('has unique ids', () => {
    expect(new Set(ITEMS.map((item) => item.id)).size).toBe(ITEMS.length);
  });

  it('keeps the old level looks as defaults', () => {
    expect(outfitForLevel(0)).toEqual({});
    expect(outfitForLevel(1)).toEqual({ head: 'sprout' });
    expect(outfitForLevel(2)).toEqual({});
    expect(outfitForLevel(3)).toEqual({ neck: 'green_scarf' });
    expect(outfitForLevel(4)).toEqual({ head: 'scholar_cap', neck: 'green_scarf' });
    expect(outfitForLevel(5)).toEqual({ head: 'golden_crown', neck: 'green_scarf' });
  });

  it('unlocks earned items by level and shop items only when owned', () => {
    const crown = itemById('golden_crown')!;
    const doppi = itemById('doppi')!;
    expect(isUnlocked(crown, 4, NONE)).toBe(false);
    expect(isUnlocked(crown, 5, NONE)).toBe(true);
    expect(isUnlocked(doppi, 5, NONE)).toBe(false);
    expect(isUnlocked(doppi, 1, new Set(['doppi']))).toBe(true);
  });

  it('follows the level until the user picks a look', () => {
    expect(resolveOutfit(null, 4, NONE)).toEqual({ head: 'scholar_cap', neck: 'green_scarf' });
    expect(resolveOutfit({ head: 'sprout' }, 4, NONE)).toEqual({ head: 'sprout' });
    expect(resolveOutfit({}, 4, NONE)).toEqual({});
  });

  it('drops items that are locked or in the wrong slot', () => {
    expect(resolveOutfit({ head: 'golden_crown', neck: 'green_scarf' }, 3, NONE)).toEqual({ neck: 'green_scarf' });
    expect(resolveOutfit({ head: 'doppi' }, 5, NONE)).toEqual({});
    expect(resolveOutfit({ head: 'doppi' }, 1, new Set(['doppi']))).toEqual({ head: 'doppi' });
    expect(resolveOutfit({ face: 'green_scarf' }, 5, NONE)).toEqual({});
  });

  it('explains why an item is locked', () => {
    expect(lockReason(itemById('scholar_cap')!, 2, NONE)).toBe('Scholar cap unlocks at level 4.');
    expect(lockReason(itemById('atlas_scarf')!, 1, NONE)).toBe('Atlas scarf costs 10\u00A0000\u00A0so‘m from level 2.');
    expect(lockReason(itemById('doppi')!, 3, NONE)).toBe('Doppi costs 5\u00A0000\u00A0so‘m.');
    expect(lockReason(itemById('sprout')!, 1, NONE)).toBeNull();
  });

  it('formats prices without wrapping and compares outfits by slot', () => {
    expect(formatUzs(5000)).toBe('5\u00A0000\u00A0so‘m');
    expect(formatUzs(10000)).toBe('10\u00A0000\u00A0so‘m');
    expect(sameOutfit({ head: 'sprout' }, { head: 'sprout', face: undefined })).toBe(true);
    expect(sameOutfit({ head: 'sprout' }, {})).toBe(false);
  });
});
