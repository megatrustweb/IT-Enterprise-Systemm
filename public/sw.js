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

/* ------------------------------ Web Push ------------------------------ */

// A new-message notification pushed from the server while the app is closed.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "ميجا تراست", body: event.data ? event.data.text() : "رسالة جديدة" };
  }
  const isCall = data.kind === "call";
  const title = data.title || (isCall ? "📞 مكالمة واردة" : "ميجا تراست — رسالة جديدة");
  const options = {
    body: data.body || "",
    icon: "/app-icons/icon-192-any.png",
    badge: "/app-icons/icon-192.png",
    tag: data.tag || (isCall ? "incoming-call" : "mega-chat"),
    renotify: true,
    dir: "rtl",
    lang: "ar",
    // A call alerts like a ring: a longer vibration pattern, and it stays on
    // screen until the agent acts on it (a message notification auto-dismisses).
    requireInteraction: isCall,
    vibrate: isCall ? [500, 250, 500, 250, 500, 250, 500] : [200],
    actions: isCall ? [{ action: "answer", title: "فتح المكالمة" }] : [],
    data: { url: data.url || "/m", kind: data.kind || "message" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// Tapping the notification focuses the app (or opens it) at the conversation.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/m";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes("/m") && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(target);
    }),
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
