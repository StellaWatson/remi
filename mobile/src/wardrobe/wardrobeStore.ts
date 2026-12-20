import { create } from 'zustand';

import type { OutfitDto } from '@/src/api/types';
import { syncCacheStorage } from '@/src/offline/storage';
import { itemById, type Outfit, SLOTS } from '@/src/wardrobe/catalog';

/**
 * The look the user picked for Remi, kept on the device so it shows at once and
 * offline. The server keeps the real copy: a pick made on this device is marked
 * `pending` until the server has it, and otherwise the server's pick wins.
 * null means "follow my level" (the default look for each level).
 * Not secret, so plain key-value storage.
 */
const OUTFIT_KEY = 'voicetodo.wardrobe.outfit';

type Stored = { outfit: Outfit | null; pending: boolean };

/** Keep only known items in their own slots. */
export function cleanOutfit(value: unknown): Outfit {
  const outfit: Outfit = {};
  if (!value || typeof value !== 'object') return outfit;
  for (const { id: slot } of SLOTS) {
    const item = itemById((value as Record<string, unknown>)[slot] as string);
    if (item && item.slot === slot) outfit[slot] = item.id;
  }
  return outfit;
}

export function toOutfitDto(outfit: Outfit): OutfitDto {
  return { head: outfit.head ?? null, face: outfit.face ?? null, neck: outfit.neck ?? null };
}

function readStored(): Stored {
  try {
    const raw = syncCacheStorage.getItem(OUTFIT_KEY);
    if (!raw) return { outfit: null, pending: false };
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'pending' in parsed) {
      const { outfit, pending } = parsed as { outfit: unknown; pending: unknown };
      return { outfit: outfit === null ? null : cleanOutfit(outfit), pending: pending === true };
    }
    // Saved before the server kept outfits: upload it once.
    return { outfit: cleanOutfit(parsed), pending: true };
  } catch {
    return { outfit: null, pending: false };
  }
}

function writeStored(value: Stored): void {
  try {
    syncCacheStorage.setItem(OUTFIT_KEY, JSON.stringify(value));
  } catch {
    // Keep the in-memory value if storage is unavailable.
  }
}

type WardrobeState = Stored & {
  /** The user picked a look on this device; it still has to reach the server. */
  wear: (outfit: Outfit) => void;
  /** The server has this look (it is now the saved copy). */
  adopt: (outfit: Outfit | null) => void;
  /** Forget everything on this device (sign-out). */
  reset: () => void;
};

export const useWardrobe = create<WardrobeState>((set) => ({
  ...readStored(),
  wear: (outfit) => {
    const next = { outfit: { ...outfit }, pending: true };
    writeStored(next);
    set(next);
  },
  adopt: (outfit) => {
    const next = { outfit: outfit && { ...outfit }, pending: false };
    writeStored(next);
    set(next);
  },
  reset: () => {
    try {
      syncCacheStorage.removeItem(OUTFIT_KEY);
    } catch {
      // Nothing stored yet.
    }
    set({ outfit: null, pending: false });
  },
}));
