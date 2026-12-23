import { create } from 'zustand';

import { apiClient } from '@/src/api';
import { ApiError, NetworkError } from '@/src/api/client';
import type { AuthUser, LoginInput, PasswordChangeInput, ProfileUpdate, RegisterInput } from '@/src/api/types';
import { tokenStore } from '@/src/auth/tokenStore';
import { disableReminders } from '@/src/notifications/webPush';
import { resetLocalData } from '@/src/query/client';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  /**
   * True once this session's profile came from the server (sign-in, sign-up, or a
   * refresh after startup). A stored profile can be out of date, so questions like
   * "When is your birthday?" wait for this; offline they are never asked.
   */
  profileChecked: boolean;
  /** Restore the stored session once at startup. */
  hydrate: () => Promise<void>;
  /** Reload the profile from the server (quietly does nothing offline). */
  refreshProfile: () => Promise<void>;
  signIn: (input: LoginInput) => Promise<void>;
  signUp: (input: RegisterInput) => Promise<void>;
  signOut: () => Promise<void>;
  /** Saves name/timezone on the server, then updates the stored profile. */
  updateProfile: (input: ProfileUpdate) => Promise<AuthUser>;
  /** Changes the password; this device stays signed in with the new tokens. */
  changePassword: (input: PasswordChangeInput) => Promise<void>;
  /** Deletes the account on the server, then clears everything on this device. */
  deleteAccount: (password: string) => Promise<void>;
  /** Called by the API client when a refresh token is rejected. */
  sessionExpired: () => void;
};

/** A user-facing auth failure that keeps the HTTP status (409 = email already registered). */
export class AuthError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

function toAuthError(error: unknown): AuthError {
  return new AuthError(describeAuthError(error), error instanceof ApiError ? error.status : null);
}

export function describeAuthError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Email or password is incorrect.';
    }
    if (error.status === 409) {
      return 'An account with that email already exists.';
    }
    if (error.status === 422) {
      return error.detail || 'Check the form and try again.';
    }
    return error.detail;
  }
  if (error instanceof NetworkError) {
    return 'Cannot reach the server. Check your connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  profileChecked: false,

  async hydrate(): Promise<void> {
    try {
      const { tokens, user } = await tokenStore.hydrate();
      if (tokens && user) {
        set({ status: 'signedIn', user, profileChecked: false });
        void get().refreshProfile();
      } else {
        set({ status: 'signedOut', user: null });
      }
    } catch {
      set({ status: 'signedOut', user: null });
    }
  },

  async refreshProfile(): Promise<void> {
    try {
      const user = await apiClient.getProfile();
      if (get().status !== 'signedIn') return;
      await tokenStore.setUser(user);
      set({ user, profileChecked: true });
    } catch {
      // Offline or the server is waking up: keep the stored profile.
    }
  },

  async signIn(input: LoginInput): Promise<void> {
    const session = await apiClient.login(input).catch((error: unknown) => {
      throw toAuthError(error);
    });
    await tokenStore.setSession(session);
    await resetLocalData();
    set({ status: 'signedIn', user: session.user, profileChecked: true });
  },

  async signUp(input: RegisterInput): Promise<void> {
    const session = await apiClient.register(input).catch((error: unknown) => {
      throw toAuthError(error);
    });
    await tokenStore.setSession(session);
    await resetLocalData();
    set({ status: 'signedIn', user: session.user, profileChecked: true });
  },

  async signOut(): Promise<void> {
    // While still signed in: stop this browser's reminders for this account.
    await disableReminders().catch(() => undefined);
    const tokens = tokenStore.getTokens();
    if (tokens?.refresh_token) {
      // Best effort: a revoked or expired token must not block local sign-out.
      await apiClient.logout(tokens.refresh_token).catch(() => undefined);
    }
    await tokenStore.clear();
    await resetLocalData();
    set({ status: 'signedOut', user: null });
  },

  async deleteAccount(password: string): Promise<void> {
    await apiClient.deleteAccount(password).catch((error: unknown) => {
      throw toAuthError(error);
    });
    // The account is gone (the server dropped its reminders); unsubscribe the browser too.
    await disableReminders().catch(() => undefined);
    // The account is gone: drop tokens and every cached task on this device.
    await tokenStore.clear();
    await resetLocalData();
    set({ status: 'signedOut', user: null });
  },

  async updateProfile(input: ProfileUpdate): Promise<AuthUser> {
    const user = await apiClient.updateProfile(input);
    await tokenStore.setUser(user);
    set({ user });
    return user;
  },

  async changePassword(input: PasswordChangeInput): Promise<void> {
    const tokens = await apiClient.changePassword(input);
    await tokenStore.setTokens(tokens);
  },

  sessionExpired(): void {
    void tokenStore.clear();
    void resetLocalData();
    set({ status: 'signedOut', user: null });
  },
}));
