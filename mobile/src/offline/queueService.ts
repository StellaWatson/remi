import { create } from 'zustand';

import { apiClient } from '@/src/api';
import { ApiError, NetworkError } from '@/src/api/client';
import {
  type FlushResult,
  type NewQueuedMutation,
  flushQueue,
} from '@/src/offline/queue';
import { sqliteQueueBackend } from '@/src/offline/sqliteQueue';

type SyncState = {
  pending: number;
  syncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  refresh: () => Promise<void>;
  sync: () => Promise<FlushResult>;
  clear: () => Promise<void>;
};

function describeError(error: unknown): string {
  if (error instanceof NetworkError) {
    return 'Still offline. Changes are saved and will sync later.';
  }
  if (error instanceof ApiError) {
    return `Sync failed (${error.status}): ${error.detail}`;
  }
  return 'Sync failed. Changes are saved and will retry.';
}

export const useSyncStore = create<SyncState>((set, get) => ({
  pending: 0,
  syncing: false,
  lastSyncedAt: null,
  lastError: null,

  async refresh(): Promise<void> {
    try {
      set({ pending: await sqliteQueueBackend.count() });
    } catch {
      // A local database error must not crash the UI.
    }
  },

  async sync(): Promise<FlushResult> {
    if (get().syncing) {
      return { processed: 0, dropped: 0, remaining: get().pending };
    }
    set({ syncing: true, lastError: null });
    try {
      const result = await flushQueue(sqliteQueueBackend, apiClient);
      set((state) => ({
        pending: result.remaining,
        // A clean pass means this device and the server agree, even if nothing was queued.
        lastSyncedAt: result.error ? state.lastSyncedAt : new Date().toISOString(),
        lastError: result.error ? describeError(result.error) : null,
      }));
      return result;
    } catch (error) {
      set({ lastError: describeError(error) });
      return {
        processed: 0,
        dropped: 0,
        remaining: get().pending,
        error,
      };
    } finally {
      set({ syncing: false });
    }
  },

  async clear(): Promise<void> {
    await sqliteQueueBackend.clear();
    set({ pending: 0, lastSyncedAt: null, lastError: null });
  },
}));

export async function enqueueMutation(mutation: NewQueuedMutation): Promise<void> {
  await sqliteQueueBackend.add(mutation);
  await useSyncStore.getState().refresh();
}
