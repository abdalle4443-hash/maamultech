/* MaamulTech PWA service worker (Phase 17).
 *
 * Minimal and safe on purpose:
 * - Precaches ONLY static public assets (manifest + icons + favicon).
 * - Runtime-caches ONLY same-origin static assets (images, scripts, styles,
 *   fonts, /assets/*, /icons/*).
 * - NEVER intercepts /api/*, navigations, or auth pages: those are
 *   always network-only, so no user data or login state is ever served stale.
 * - Registered from src/routes/__root.tsx in production builds only, so the
 *   Vite dev server (HMR) is never cached.
 */

const VERSION = "maamultech-pwa-v1";
const STATIC_CACHE = `${VERSION}-static`;

const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon.ico",
];

const STATIC_DESTINATIONS = new Set(["image", "script", "style", "font"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== STATIC_CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API: never intercept, never stored. (The only "/api/" mention in this file.)
  if (url.pathname.startsWith("/api/")) return;

  // Navigations and auth pages: network-only, never served from cache.
  if (request.mode === "navigate") return;

  // Only same-origin static assets reach the cache.
  const isStaticPath =
    url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/");
  if (!STATIC_DESTINATIONS.has(request.destination) && !isStaticPath) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          void caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      // Cache-first for static assets (they are content-hashed by the build,
      // so a new deploy serves new URLs and stale entries are never reused).
      return cached ?? network;
    }),
  );
});
