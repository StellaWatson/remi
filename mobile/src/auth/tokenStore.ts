import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { AuthSession, AuthTokens, AuthUser } from '@/src/api/types';

const TOKENS_KEY = 'voicetodo.tokens';
const USER_KEY = 'voicetodo.user';

let cachedTokens: AuthTokens | null = null;
let cachedUser: AuthUser | null = null;

function webStorage(): Storage | null {
  if (Platform.OS !== 'web') {
    return null;
  }
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

async function readValue(key: string): Promise<string | null> {
  const storage = webStorage();
  if (storage) {
    return storage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function writeValue(key: string, value: string): Promise<void> {
  const storage = webStorage();
  if (storage) {
    storage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function deleteValue(key: string): Promise<void> {
  const storage = webStorage();
  if (storage) {
    storage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

function parseJson<T>(value: string | null): T | null {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * In-memory token cache backed by expo-secure-store. Tokens never touch
 * AsyncStorage or SQLite; only the non-secret user profile is stored beside
 * them in the same secure store.
 */
export const tokenStore = {
  getTokens(): AuthTokens | null {
    return cachedTokens;
  },

  getUser(): AuthUser | null {
    return cachedUser;
  },

  async hydrate(): Promise<{ tokens: AuthTokens | null; user: AuthUser | null }> {
    const [tokensRaw, userRaw] = await Promise.all([
      readValue(TOKENS_KEY),
      readValue(USER_KEY),
    ]);
    cachedTokens = parseJson<AuthTokens>(tokensRaw);
    cachedUser = parseJson<AuthUser>(userRaw);

    if (!cachedTokens?.access_token || !cachedTokens.refresh_token) {
      cachedTokens = null;
    }
    if (!cachedUser?.id) {
      cachedUser = null;
    }

    return { tokens: cachedTokens, user: cachedUser };
  },

  async setSession(session: AuthSession): Promise<void> {
    cachedTokens = session.tokens;
    cachedUser = session.user;
    await Promise.all([
      writeValue(TOKENS_KEY, JSON.stringify(session.tokens)),
      writeValue(USER_KEY, JSON.stringify(session.user)),
    ]);
  },

  async setTokens(tokens: AuthTokens): Promise<void> {
    cachedTokens = tokens;
    await writeValue(TOKENS_KEY, JSON.stringify(tokens));
  },

  async setUser(user: AuthUser): Promise<void> {
    cachedUser = user;
    await writeValue(USER_KEY, JSON.stringify(user));
  },

  async clear(): Promise<void> {
    cachedTokens = null;
    cachedUser = null;
    await Promise.all([deleteValue(TOKENS_KEY), deleteValue(USER_KEY)]);
  },
};
