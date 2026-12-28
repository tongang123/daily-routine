/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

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
