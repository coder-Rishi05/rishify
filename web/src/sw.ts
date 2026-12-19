/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope;

// Clean stale precache versions from older deploys
cleanupOutdatedCaches();

// Precache Vite-built app shell assets (HTML, JS, CSS, SVG, icons, manifest)
precacheAndRoute(self.__WB_MANIFEST);

// Activate immediately on first install / skipWaiting message
clientsClaim();

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

// Never cache API calls or signed /api/stream media — offline audio lives in Dexie IndexedDB
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/'),
  new NetworkOnly(),
);

// Best-effort bounded cache for remote cover art thumbnails
registerRoute(
  ({ url, request }) =>
    request.destination === 'image' &&
    (url.hostname === 'i.ytimg.com' ||
      url.hostname.endsWith('.ytimg.com') ||
      url.hostname === 'lh3.googleusercontent.com' ||
      url.hostname.endsWith('.googleusercontent.com')),
  new CacheFirst({
    cacheName: 'rishify-artwork-v1',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 7 * 24 * 60 * 60, // 7 days
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// Offline SPA fallback for client routes (/, /search, /library, /playlist/:id, /stats)
const navigationHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api\//, /^\/favicon\.ico$/],
  }),
);
