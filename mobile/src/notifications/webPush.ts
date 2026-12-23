/**
 * Reminders for the installable web app (web push).
 *
 * The server sends a push when a task is due or a birthday comes; the service
 * worker (public/sw.js) shows it. A web page cannot schedule a notification for
 * later by itself, so everything goes through the server.
 *
 * Every function is safe to call on native and in tests: it reports
 * "unsupported" when the browser APIs are missing.
 */
import { Platform } from 'react-native';

import { apiClient } from '@/src/api';
import type { Language } from '@/src/i18n';

export type ReminderSupport =
  /** Push works here. */
  | 'supported'
  /** iPhone/iPad Safari tab: push only works after "Add to Home Screen". */
  | 'needs-install'
  /** Old browser, private mode, or not the web app at all. */
  | 'unsupported';

export type EnableResult = 'on' | 'denied' | 'server-off' | 'unsupported' | 'failed';

/** The browser's "install this app" offer (Chrome/Edge/Samsung on Android and desktop). */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const SW_URL = '/sw.js';

function hasWindow(): boolean {
  return Platform.OS === 'web' && typeof window !== 'undefined' && typeof navigator !== 'undefined';
}

export function isIOS(): boolean {
  if (!hasWindow()) return false;
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch points give it away.
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

/** True when opened from the home-screen icon (installed), not a browser tab. */
export function isStandalone(): boolean {
  if (!hasWindow()) return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function reminderSupport(): ReminderSupport {
  if (!hasWindow()) return 'unsupported';
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIOS() && !isStandalone()) return 'needs-install';
  return apis ? 'supported' : 'unsupported';
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!hasWindow() || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/** The VAPID public key (base64url) as the bytes pushManager.subscribe wants. */
export function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '=');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!hasWindow() || !('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration('/');
  return existing ?? navigator.serviceWorker.register(SW_URL, { scope: '/' });
}

/** Register the service worker at start-up (needed for install and for push). */
export function registerServiceWorker(): void {
  if (!hasWindow() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(SW_URL, { scope: '/' }).catch(() => undefined);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (reminderSupport() !== 'supported') return null;
  const reg = await registration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** True when this browser gets reminders (permission given and subscribed). */
export async function remindersOn(): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  return (await currentSubscription().catch(() => null)) !== null;
}

function toInput(sub: PushSubscription, language: Language) {
  const json = sub.toJSON();
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
    language,
  };
}

/** Ask for permission (must be called from a tap) and send this browser to the server. */
export async function enableReminders(language: Language): Promise<EnableResult> {
  if (reminderSupport() !== 'supported') return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';

  try {
    const config = await apiClient.getPushConfig();
    if (!config.enabled || !config.public_key) return 'server-off';
    const reg = await registration();
    if (!reg) return 'unsupported';
    await navigator.serviceWorker.ready;

    const key = keyToBytes(config.public_key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) {
      // The server's keys changed: the old address no longer works.
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await apiClient.subscribePush(toInput(sub, language));
    return 'on';
  } catch {
    return 'failed';
  }
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options?.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((byte, i) => byte === key[i]);
}

/** Stop reminders in this browser (on the server and in the browser). */
export async function disableReminders(): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  await apiClient.unsubscribePush(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe().catch(() => false);
}

/**
 * Tell the server again about this browser (after sign-in or a language change),
 * so reminders go to the right account in the right language. Never asks for
 * permission.
 */
export async function refreshReminders(language: Language): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  if (!sub || notificationPermission() !== 'granted') return;
  await apiClient.subscribePush(toInput(sub, language)).catch(() => undefined);
}

export function sendTestReminder(): Promise<{ sent: number }> {
  return apiClient.sendTestPush();
}

// --- Install offer ---------------------------------------------------------------

let installEvent: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

if (hasWindow()) {
  // The browser fires this once, early: keep it so a button can show the offer later.
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event as InstallPromptEvent;
    installListeners.forEach((listener) => listener());
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    installListeners.forEach((listener) => listener());
  });
}

export function canOfferInstall(): boolean {
  return installEvent !== null && !isStandalone();
}

export function onInstallOfferChange(listener: () => void): () => void {
  installListeners.add(listener);
  return () => installListeners.delete(listener);
}

/** Show the browser's install dialog; true when the user installed. */
export async function offerInstall(): Promise<boolean> {
  const event = installEvent;
  if (!event) return false;
  await event.prompt();
  const choice = await event.userChoice;
  installEvent = null;
  installListeners.forEach((listener) => listener());
  return choice.outcome === 'accepted';
}
