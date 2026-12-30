const CACHE_NAME = 'popdrop-v1.2-cache';
const CORE_ASSETS = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Never intercept Vercel Analytics, local helper API, or Vite dev internals
  if (url.pathname.startsWith('/_vercel/') || url.pathname.startsWith('/api/')) return;

  // Network-first so fresh deployments & lazy chunks always resolve cleanly; cache fallback when offline
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp.ok && resp.type === 'basic' && !url.pathname.endsWith('.map')) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || Response.error()))
  );
});
