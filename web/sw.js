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
// Light programs are precached so they work offline after the first visit.
// generator.html is ~10.4MB raw / ~3.1MB gzipped (6003-question bank), so it
// is NOT precached on every update: re-downloading it in the background on
// each publish made the phone stutter. It is cached when first opened,
// carried over across shell updates (see activate), and refreshed by a
// light HEAD/ETag check from the home page when idle.
const PROGRAM_ASSETS = ["./sijilli.html", "./lesson-plan.html"];
const CARRY_OVER = ["./generator.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // Cache each asset on its own: one missing/failed file must not fail
      // the whole precache like addAll would.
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
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const keys = await caches.keys();
      for (const key of keys) {
        if (!key.startsWith("raad-teacher-web-") || key === CACHE_NAME) continue;
        const old = await caches.open(key);
        // Carry the heavy generator page over so a shell-only update does
        // not force a fresh ~3.1MB download before it can open instantly.
        for (const url of CARRY_OVER) {
          if (!(await cache.match(url))) {
            const hit = await old.match(url);
            if (hit) await cache.put(url, hit);
          }
        }
        await caches.delete(key);
      }
      await self.clients.claim();
    })()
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
  const isGenerator = url.pathname.endsWith("/generator.html");

  const networkFetch = () =>
    fetch(req).then((response) => {
      if (response && response.ok && response.type === "basic") {
        const copy = response.clone();
        caches
          .open(CACHE_NAME)
          .then((cache) => cache.put(req, copy))
          .catch(() => {});
      }
      return response;
    });

  // AltStore metadata is tiny and must stay fresh: network-first.
  if (isAltStoreSource) {
    event.respondWith(
      networkFetch().catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // Everything else is cache-first for an instant open (no waiting on the
  // network, no 3.5s timeout hang). Light pages revalidate in the
  // background so the next open is fresh; the heavy generator page is
  // never re-downloaded just for opening it — the home page refreshes it
  // when idle only if its ETag changed.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) {
        if (!isGenerator) event.waitUntil(networkFetch().catch(() => {}));
        return cached;
      }
      return networkFetch().catch(async () => {
        if (req.mode === "navigate") {
          const home = await caches.match("./index.html");
          if (home) return home;
        }
        throw new Error("Offline and not cached");
      });
    })
  );
});
