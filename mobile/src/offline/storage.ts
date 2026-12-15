import Storage from 'expo-sqlite/kv-store';

/**
 * Synchronous key-value storage backed by SQLite (`expo-sqlite/kv-store`).
 * TanStack's persist client needs a synchronous storage adapter.
 */
export const syncCacheStorage = {
  getItem: (key: string): string | null => Storage.getItemSync(key),
  setItem: (key: string, value: string): void => {
    Storage.setItemSync(key, value);
  },
  removeItem: (key: string): void => {
    Storage.removeItemSync(key);
  },
};
