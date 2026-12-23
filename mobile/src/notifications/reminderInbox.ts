/**
 * The reminder Remi should say now: from a tapped notification (?speak= when the
 * app was closed, or a message from the service worker when it was open).
 *
 * Browsers may block speech on a page that was just opened without a tap, so the
 * reminder also stays on screen with a "Say it" button (ReminderBanner).
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { speakAsRemi } from '@/src/voice/remiSpeaker';

type InboxState = {
  text: string | null;
  show: (text: string) => void;
  clear: () => void;
};

export const useReminderInbox = create<InboxState>((set) => ({
  text: null,
  show: (text) => set({ text }),
  clear: () => set({ text: null }),
}));

/** Keep reminder text short and plain before it is shown or spoken. */
export function cleanReminderText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, 300);
  return text || null;
}

export function deliverReminder(value: unknown): void {
  const text = cleanReminderText(value);
  if (!text) return;
  useReminderInbox.getState().show(text);
  try {
    speakAsRemi(text);
  } catch {
    // Speech blocked or unavailable: the banner's button can still say it.
  }
}

/** Read ?speak= once and drop it from the address bar (so a reload doesn't repeat it). */
export function takeSpeakParam(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const text = url.searchParams.get('speak');
  if (text === null) return null;
  url.searchParams.delete('speak');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return text;
}

type WorkerMessage = { type?: string; text?: unknown; speak?: unknown; url?: unknown };

/** Mount once (root layout, signed in): speaks reminders from notifications. */
export function useReminderListener(enabled: boolean, navigate: (url: string) => void): void {
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    deliverReminder(takeSpeakParam());

    const worker = navigator.serviceWorker;
    if (!worker) return;
    const onMessage = (event: MessageEvent<WorkerMessage>) => {
      const data = event.data ?? {};
      if (data.type === 'remi-speak') {
        deliverReminder(data.text);
      } else if (data.type === 'remi-open') {
        if (typeof data.url === 'string' && data.url.startsWith('/')) navigate(data.url);
        deliverReminder(data.speak);
      }
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, [enabled, navigate]);
}
