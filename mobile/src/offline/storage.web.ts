/**
 * Web fallback: expo-sqlite/kv-store is native-oriented. Use localStorage for
 * the query cache on web preview; native uses `storage.ts`.
 */
export const syncCacheStorage = {
  getItem: (key: string): string | null => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore quota/private-mode failures on web preview.
    }
  },
  removeItem: (key: string): void => {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  },
};
