const CACHE_NAME = "karam-ai-v1";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./style.css",
  "./ai-style.css",
  "./app.js",
  "./ai-engine.js",
  "./csi-dashboard.js"
];

// تثبيت الـ Service Worker وتخزين الملفات المتاحة بأمان
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map(async (assetUrl) => {
          try {
            const response = await fetch(assetUrl, { cache: "no-cache" });
            if (response && response.ok) {
              await cache.put(assetUrl, response);
            }
          } catch (_) {
            // تجاهل الملفات الاختيارية غير المرفوعة بعد
          }
        })
      );
    })
  );
  self.skipWaiting();
});

// تفعيل النسخة الجديدة وحذف الكاش القديم
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

// استراتيجية التعامل مع الطلبات
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // عدم تخزين طلبات Firebase و Google Apps Script لضمان البيانات الحية
  if (
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("script.googleusercontent.com") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("firebaseapp.com")
  ) {
    return;
  }

  // استراتيجية Network-First لصفحات HTML للحصول على أحدث تحديث من GitHub Pages
  if (req.mode === "navigate" || url.pathname.endsWith(".html")) {
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return networkRes;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html")))
    );
    return;
  }

  // استراتيجية Stale-While-Revalidate لملفات JS و CSS المحلية
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cachedRes) => {
        const fetchPromise = fetch(req)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              const copy = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return networkRes;
          })
          .catch(() => cachedRes);

        return cachedRes || fetchPromise;
      })
    );
  }
});
