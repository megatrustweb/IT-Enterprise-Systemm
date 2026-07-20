/*
 * MegaTrust Support — service worker.
 *
 * Deliberately minimal. A support inbox must always show LIVE data, so this does
 * NOT cache API responses or HTML — caching a conversation list would risk an
 * agent replying against a stale thread. Its only jobs are to satisfy the PWA
 * installability requirement and to keep the app shell openable so the launcher
 * icon behaves like a native app.
 */

const SHELL_CACHE = "mega-support-shell-v1";
const SHELL_ASSETS = [
  "/manifest.webmanifest",
  "/mega-trust-logo.png",
  "/app-icons/icon-192.png",
  "/app-icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Never touch API traffic or non-GET — it must hit the network every time.
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;

  // Static brand assets: cache-first (they're immutable enough).
  if (url.pathname.startsWith("/app-icons/") || url.pathname === "/mega-trust-logo.png" || url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      caches.match(event.request).then((hit) => hit || fetch(event.request)),
    );
    return;
  }

  // Everything else (the app pages/chunks): network-first, fall back to cache so
  // the app still opens offline enough to show a "no connection" state.
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request)),
  );
});
