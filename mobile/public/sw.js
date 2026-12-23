/* Remi service worker: shows reminders sent by the server, opens the app on tap.
 *
 * A push message is JSON: {kind, title, body, tag, url, speak?}. When the tapped
 * notification has `speak`, the app says it aloud once it is open.
 * No caching here: the app itself keeps tasks offline (see src/offline).
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_err) {
    data = { title: 'Remi', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Remi';
  const options = {
    body: data.body || '',
    icon: '/icons/remi-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || undefined,
    // A newer reminder with the same tag still rings and vibrates.
    renotify: Boolean(data.tag),
    // Ring with the phone's notification sound (a page cannot pick its own sound).
    silent: false,
    vibrate: [200, 100, 200, 100, 400],
    requireInteraction: data.kind === 'task',
    data: { url: data.url || '/', speak: data.speak || null, kind: data.kind || null },
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // Tier 1: when Remi is open on screen, it speaks right away as well.
      if (data.speak) {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windows) {
          if (client.visibilityState === 'visible') {
            client.postMessage({ type: 'remi-speak', text: data.speak, url: data.url });
          }
        }
      }
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url = '/', speak = null } = event.notification.data || {};
  const target = new URL(url, self.location.origin);
  if (speak) target.searchParams.set('speak', speak);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        // Tier 2: the app is open in the background; bring it up and speak.
        await open.focus();
        open.postMessage({ type: 'remi-open', url, speak });
        return;
      }
      // The app was closed: open it; it reads ?speak= on start.
      await self.clients.openWindow(target.href);
    })(),
  );
});
