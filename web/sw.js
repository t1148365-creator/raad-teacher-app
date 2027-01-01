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
// Program shells and the light programs' scripts are precached so they
// work offline after the first visit. The generator bank/app scripts and
// drawing images are NOT precached on every update: re-downloading them
// in the background on each publish made the phone stutter. They are
// cached when first opened (versioned file names, so never stale) and
// drawings are fetched lazily only when a solution shows them.
const PROGRAM_ASSETS = [
  "./sijilli.html",
  "./sijilli-app1-__BUILD_ID__.js",
  "./sijilli-app2-__BUILD_ID__.js",
  "./lesson-plan.html",
  "./lesson-plan-app1-__BUILD_ID__.js",
  "./generator.html"
];
const CARRY_OVER = [];
// Content-hash generator chunks and the lazy PDF/OCR payloads live in a
// persistent cache that survives shell updates: unchanged chunks are
// never re-downloaded just because a new build published. Their file
// names carry a content hash or a library version, so cache-first here
// can never serve a stale payload.
const PAYLOAD_CACHE = "raad-teacher-payloads-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // Cache each asset on its own: one missing/failed file must not fail
      // the whole precache like addAll would.
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.concat(PROGRAM_ASSETS).map((url) =>
            // Retry once; a silently missing program script left a blank
            // white page on the phone. If precaching still fails, install
            // fails too and the previous complete version keeps serving.
            cache.add(url).catch(() => cache.add(url))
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
        if (!key.startsWith("raad-teacher-web-") || key === CACHE_NAME || key === PAYLOAD_CACHE) continue;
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
  // Versioned generator payloads and lazy drawings: cache-first with no
  // background revalidation (their names change with each build).
  const isGeneratorPayload =
    /\/generator-(bank|app\d+)-[^/]+\.js$/.test(url.pathname) ||
    /\/(pdf-solver|pdfjs)-[a-z0-9]{10}\.(js|mjs)$/.test(url.pathname) ||
    url.pathname.includes("/assets/gen-") ||
    url.pathname.includes("/ocr/");

  const networkFetch = () =>
    fetch(req).then((response) => {
      if (response && response.ok && response.type === "basic") {
        const copy = response.clone();
        caches
          .open(isGeneratorPayload ? PAYLOAD_CACHE : CACHE_NAME)
          .then((cache) => cache.put(req, copy))
          .catch(() => {});
      }
      return response;
    });

  // Boot-gate retries ("?r=N") and rescue reloads ("?raad-reload=...")
  // must reach the network: the cache-first match below uses
  // ignoreSearch, so without this a retry would be served the very
  // cached chunk that just failed. Fall back to cache only offline.
  const isRetryBypass =
    url.searchParams.has("r") || url.searchParams.has("raad-reload");
  if (isRetryBypass) {
    event.respondWith(
      networkFetch().catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // AltStore metadata is tiny and must stay fresh: network-first.
  if (isAltStoreSource) {
    event.respondWith(
      networkFetch().catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }

  // Everything else is cache-first for an instant open (no waiting on the
  // network, no 3.5s timeout hang). Light pages revalidate in the
  // background so the next open is fresh; versioned generator payloads
  // are never re-downloaded just for opening them.
  event.respondWith(
    (isGeneratorPayload
      ? caches.open(PAYLOAD_CACHE).then((c) => c.match(req, { ignoreSearch: true }))
      : caches.match(req, { ignoreSearch: true })
    ).then((cached) => {
      if (cached) {
        if (!isGeneratorPayload) event.waitUntil(networkFetch().catch(() => {}));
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
