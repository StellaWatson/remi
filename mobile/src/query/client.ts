import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { QueryClient } from '@tanstack/react-query';

import { useSyncStore } from '@/src/offline/queueService';
import { syncCacheStorage } from '@/src/offline/storage';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
      gcTime: WEEK_MS,
      // Serve cached tasks immediately; a failed fetch must not blank the list.
      networkMode: 'offlineFirst',
      refetchOnWindowFocus: false,
    },
    mutations: {
      // Mutations decide themselves whether to call the API or queue offline.
      networkMode: 'always',
      retry: 0,
    },
  },
});

export const persister = createSyncStoragePersister({
  storage: syncCacheStorage,
  key: 'voicetodo-query-cache',
  throttleTime: 1000,
});

export const CACHE_MAX_AGE_MS = WEEK_MS;

/** Remove everything user-specific: query cache, persisted copy, sync queue. */
export async function resetLocalData(): Promise<void> {
  queryClient.clear();
  useWardrobe.getState().reset();
  try {
    persister.removeClient();
  } catch {
    // The persisted cache may not exist yet.
  }
  try {
    await useSyncStore.getState().clear();
  } catch {
    // SQLite may be unavailable on web; the in-memory store is still reset.
  }
}
