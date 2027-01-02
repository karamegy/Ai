const CACHE_NAME = "karam-ai-v54";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./workspace-bridge.js",
  "./workspace-tools.js",
  "./ai-profile.js",
  "./ai-engine.js",
  "./ai-core.js",
  "./karam-video-studio.js",
  "./privacy.html",
  "./manifest.json",
  "./logo.png",
  "./karam-media-failover.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: "reload" }))
            .then((res) => {
              if (res && res.ok) return cache.put(asset, res);
            })
            .catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  if (
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("script.googleusercontent.com") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("accounts.google.com") ||
    url.hostname.includes("firebaseapp.com")
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request).then(
          (cached) => cached || caches.match(event.request, { ignoreSearch: true })
        )
      )
  );
});
// restore-1798879203
