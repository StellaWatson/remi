import { apiClient } from '@/src/api';
import { ApiError } from '@/src/api/client';
import type { WardrobeResponse } from '@/src/api/types';
import { queryClient } from '@/src/query/client';
import { cleanOutfit, toOutfitDto, useWardrobe } from '@/src/wardrobe/wardrobeStore';

export const wardrobeKey = ['wardrobe'] as const;

let inFlight: Promise<void> | null = null;

/** The server's saved pick as an app outfit (null = level look). */
export function serverOutfit(data: WardrobeResponse) {
  return data.outfit ? cleanOutfit(data.outfit) : null;
}

/**
 * Send a look picked on this device to the server. Offline, it stays pending
 * and is sent next time. If the server refuses it (item not unlocked there),
 * the server's own pick wins.
 */
export function pushPendingOutfit(): Promise<void> {
  if (inFlight) return inFlight;
  const { outfit, pending } = useWardrobe.getState();
  if (!pending || !outfit) return Promise.resolve();

  inFlight = apiClient
    .wearOutfit(toOutfitDto(outfit))
    .then((data) => {
      queryClient.setQueryData(wardrobeKey, data);
      // Only clear `pending` if the user did not pick again meanwhile.
      if (useWardrobe.getState().outfit === outfit) useWardrobe.getState().adopt(serverOutfit(data));
    })
    .catch(async (error: unknown) => {
      if (error instanceof ApiError && (error.status === 403 || error.status === 422)) {
        const data = await apiClient.getWardrobe().catch(() => null);
        if (data) {
          queryClient.setQueryData(wardrobeKey, data);
          useWardrobe.getState().adopt(serverOutfit(data));
        }
      }
      // Network errors: keep it pending and try again later.
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
