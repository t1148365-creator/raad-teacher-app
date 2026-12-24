const CACHE_NAME = "raad-teacher-web-__BUILD_ID__";
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./web-shell.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./fonts.css"
];
// The three programs are precached too, so the whole suite works offline
// after the first visit instead of only the pages already opened.
const PROGRAM_ASSETS = [
  "./sijilli.html",
  "./generator.html",
  "./lesson-plan.html"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // Cache each asset on its own: one missing/failed file (e.g. the large
      // generator page) must not fail the whole precache like addAll would.
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.concat(PROGRAM_ASSETS).map((url) =>
            cache.add(url).catch(() => {})
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("raad-teacher-web-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  // Never intercept cross-origin requests (Telegram Worker, Gemini API, etc.).
  if (url.origin !== self.location.origin) return;

  const isAltStoreSource = url.pathname.endsWith("/altstore-source.json");
  const networkFetch = fetch(req).then((response) => {
    if (response && response.ok && response.type === "basic") {
      const copy = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(req, copy))
        .catch(() => {});
    }
    return response;
  });

  // AltStore metadata must stay fresh. App pages use stale-while-revalidate:
  // open instantly from cache after the first visit, update in background.
  if (isAltStoreSource) {
    event.respondWith(networkFetch.catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) {
        event.waitUntil(networkFetch.catch(() => {}));
        return cached;
      }
      return networkFetch.catch(async () => {
        if (req.mode === "navigate") {
          const home = await caches.match("./index.html");
          if (home) return home;
        }
        throw new Error("Offline and not cached");
      });
    })
  );
});
