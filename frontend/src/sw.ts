/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { PUSH_SYNC_MESSAGE } from './lib/pushEvents';

declare let self: ServiceWorkerGlobalScope;

self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();

// Precache the built app shell. The manifest is injected by vite-plugin-pwa at build time.
precacheAndRoute(self.__WB_MANIFEST);

// Every in-app navigation is served by the cached shell; if the shell is
// unavailable for any reason, fall back to the static offline page.
const appShell = createHandlerBoundToURL('index.html');
const offlineFallback = createHandlerBoundToURL('offline.html');

registerRoute(
  new NavigationRoute(async (options) => {
    try {
      return await appShell(options);
    } catch {
      return offlineFallback(options);
    }
  }),
);

interface PushPayload {
  title?: unknown;
  body?: unknown;
  url?: unknown;
  tag?: unknown;
  icon?: unknown;
  badge?: unknown;
}

interface NotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  icon: string;
  badge: string;
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

function readPushPayload(event: PushEvent): NotificationPayload {
  let data: PushPayload = {};
  if (event.data) {
    try {
      data = event.data.json() as PushPayload;
    } catch {
      data = { body: event.data.text() };
    }
  }
  const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/today';
  return {
    title: textOr(data.title, 'Daily Routine'),
    body: textOr(data.body, 'A block has ended.'),
    url,
    tag: textOr(data.tag, 'daily-routine'),
    icon: textOr(data.icon, '/icons/icon-192.png'),
    badge: textOr(data.badge, '/badge-96.png'),
  };
}

// Always show the notification (even when the app is focused) and tell any open
// windows so the UI can refresh and show its own in-app toast.
self.addEventListener('push', (event) => {
  const payload = readPushPayload(event);

  event.waitUntil(
    (async () => {
      // `renotify` is supported by browsers for tagged notifications but missing from
      // the TypeScript webworker NotificationOptions typings.
      const options: NotificationOptions & { renotify?: boolean } = {
        body: payload.body,
        icon: payload.icon,
        badge: payload.badge,
        tag: payload.tag,
        renotify: true,
        data: { url: payload.url },
      };
      await self.registration.showNotification(payload.title, options);

      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        client.postMessage({
          type: PUSH_SYNC_MESSAGE,
          title: payload.title,
          body: payload.body,
          url: payload.url,
        });
      }
    })(),
  );
});

// Focus an existing app window and route it to the notification target, or open a new one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = (event.notification.data ?? {}) as { url?: unknown };
  const path = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/today';
  const targetUrl = new URL(path, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windowClients) {
        if (!('focus' in client) || !('navigate' in client)) {
          continue;
        }
        let focused: WindowClient = client;
        try {
          focused = (await client.focus()) ?? client;
        } catch {
          focused = client;
        }
        try {
          if (new URL(focused.url).origin === self.location.origin) {
            await focused.navigate(targetUrl);
          }
        } catch {
          // Navigation can fail while the window is being focused; the app is already open.
        }
        return;
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});
