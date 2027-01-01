/* SAP PWA shell: cache core pages and assets, fall back to offline.html. */
const CACHE = "sap-shell-labels-95";
const CORE = [
  "./",
  "index.html",
  "offline.html",
  "search.html",
  "notifications.html",
  "news.html",
  "stocks.html",
  "hotel.html",
  "nearby.html",
  "english.html",
  "vietnamese.html",
  "translator.html",
  "vehicle.html",
  "learn.html",
  "reading.html",
  "reading/catalog.json",
  "calendar.html",
  "login.html",
  "manifest.webmanifest",
  "manifest-translator.webmanifest",
  "manifest-vehicle.webmanifest",
  "assets/style.css?v=labels-95",
  "assets/common.js?v=labels-95",
  "assets/auth.js?v=labels-95",
  "assets/theme.js?v=labels-95",
  "assets/english.js?v=labels-95",
  "assets/speech.js?v=labels-95",
  "assets/missions.js?v=labels-95",
  "assets/reading.js?v=labels-95",
  "assets/vietnamese.js?v=labels-95",
  "assets/vietnamese-course.js?v=labels-95",
  "assets/feed.js?v=labels-95",
  "assets/notifications.js?v=labels-95",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-512.png",
  "assets/icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(CORE.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("sap-shell-") && key !== CACHE)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return (await caches.match(request))
      || (await caches.match(new URL("offline.html", self.registration.scope).href))
      || Response.error();
  }
}

async function networkFirstJson(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    return new Response(JSON.stringify({ error: "offline" }), {
      status: 503,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  if (/\/reading\/(?:catalog|books\/[^/]+)\.json$/i.test(url.pathname)) {
    event.respondWith(networkFirstJson(request));
    return;
  }

  if (/\.(?:css|js|png|jpe?g|svg|webp|ico|webmanifest)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
