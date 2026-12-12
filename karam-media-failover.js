/**
 * karam-media-failover.js
 * طبقة توجيه وحماية ذكية على مستوى الشبكة (Zero-Conflict Network Failover)
 * تعمل بصمت دون تعديل أو استبدال أي دوال في ai-engine.js أو karam-video-studio.js
 */
(function () {
  "use strict";

  if (window.KaramMediaFailover) return;

  const MEDIA_WORKER_POOL = [
    "https://karam-media.eelkady188.workers.dev/"
    // أضف رابط الـ Worker الاحتياطي هنا بعد رفعه على Cloudflare
  ];

  const nativeFetch = window.fetch.bind(window);

  class KaramMediaFailoverRouter {
    constructor(endpoints) {
      this.endpoints = endpoints.map((u) => this.normalizeUrl(u)).filter(Boolean);
      this.activeIndex = 0;
      this.installFetchInterceptor();
    }

    normalizeUrl(url) {
      return String(url || "").trim().replace(/\/+$/, "");
    }

    isMediaWorkerUrl(inputUrl) {
      const clean = this.normalizeUrl(inputUrl).split("?")[0];
      return this.endpoints.some((ep) => clean === ep || clean.startsWith(ep + "/"));
    }

    addEndpoint(url) {
      const clean = this.normalizeUrl(url);
      if (clean && !this.endpoints.includes(clean)) {
        this.endpoints.push(clean);
      }
    }

    getOrderedEndpoints() {
      const list = [];
      for (let i = 0; i < this.endpoints.length; i++) {
        list.push(this.endpoints[(this.activeIndex + i) % this.endpoints.length]);
      }
      return list;
    }

    async translateToEnglishQuick(text) {
      const clean = String(text || "").trim();
      if (!clean || !/[\u0600-\u06FF]/.test(clean)) return clean || "modern digital artwork";
      try {
        const res = await nativeFetch(
          `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=ar|en`,
          { signal: AbortSignal.timeout(3500) }
        );
        if (res.ok) {
          const json = await res.json();
          const tr = json?.responseData?.translatedText;
          if (tr && !/MYMEMORY WARNING/i.test(tr)) return tr.trim();
        }
      } catch (_) {}
      return "modern professional design, high quality, vibrant lighting";
    }

    async buildEmergencyResponse(payload) {
      const action = String(payload?.action || payload?.type || "image").toLowerCase();
      const rawPrompt = String(payload?.prompt || payload?.rawPrompt || "scenic landscape").trim();
      const enPrompt = await this.translateToEnglishQuick(rawPrompt);
      const w = Math.min(1024, Math.max(512, parseInt(payload?.width, 10) || 768));
      const h = Math.min(1024, Math.max(512, parseInt(payload?.height, 10) || 768));
      const seed = Math.floor(Math.random() * 999999);

      const fallbackUrls = [
        `https://image.pollinations.ai/prompt/${encodeURIComponent(enPrompt)}?width=${w}&height=${h}&model=flux&seed=${seed}&nologo=true`,
        `https://image.pollinations.ai/prompt/${encodeURIComponent(enPrompt)}?width=${w}&height=${h}&model=turbo&seed=${seed + 1}&nologo=true`
      ];

      for (const imgUrl of fallbackUrls) {
        try {
          const res = await nativeFetch(imgUrl, { signal: AbortSignal.timeout(15000) });
          const cType = (res.headers.get("content-type") || "").toLowerCase();
          if (res.ok && cType.startsWith("image/")) {
            const blob = await res.blob();
            const dataUrl = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ""));
              reader.readAsDataURL(blob);
            });

            if (dataUrl.startsWith("data:image/")) {
              const b64 = dataUrl.split(",")[1] || "";
              let bodyObj;

              if (action === "video" || action === "generate_video" || action === "storyboard") {
                const title = String(payload?.title || rawPrompt).trim();
                bodyObj = {
                  ok: true,
                  type: "storyboard_video",
                  title,
                  scenes: [
                    { sceneNumber: 1, narration: `${title} - رؤية متكاملة`, cameraMotion: "zoom-in", durationSec: 4, provider: "Browser Failover", imageDataUrl: dataUrl },
                    { sceneNumber: 2, narration: "تفاصيل دقيقة وجودة عالية", cameraMotion: "pan-right", durationSec: 4, provider: "Browser Failover", imageDataUrl: dataUrl },
                    { sceneNumber: 3, narration: "إبداع يصنع الفارق", cameraMotion: "zoom-out", durationSec: 4, provider: "Browser Failover", imageDataUrl: dataUrl }
                  ]
                };
              } else if (action === "edit_video" || action === "video_edit") {
                bodyObj = {
                  ok: true,
                  type: "edited_video_frames",
                  provider: "Browser Failover",
                  editedFrames: [dataUrl]
                };
              } else {
                bodyObj = {
                  ok: true,
                  provider: "Browser Failover (Pollinations)",
                  promptUsed: enPrompt,
                  mimeType: cType || "image/jpeg",
                  imageBase64: b64,
                  imageUrl: dataUrl,
                  dataUrl
                };
              }

              return new Response(JSON.stringify(bodyObj), {
                status: 200,
                headers: { "Content-Type": "application/json; charset=utf-8" }
              });
            }
          }
        } catch (_) {}
      }

      return null;
    }

    installFetchInterceptor() {
      const self = this;

      window.fetch = async function (input, init = {}) {
        const reqUrl = typeof input === "string" ? input : input?.url || "";
        if (!self.isMediaWorkerUrl(reqUrl)) {
          return nativeFetch(input, init);
        }

        const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
        if (method !== "POST") {
          return nativeFetch(input, init);
        }

        let payload = null;
        try {
          if (typeof init?.body === "string") {
            payload = JSON.parse(init.body);
          }
        } catch (_) {}

        const endpoints = self.getOrderedEndpoints();
        let lastResponse = null;
        let lastErrorMessage = "تعذر الاتصال بخادم الوسائط.";

        for (let i = 0; i < endpoints.length; i++) {
          const targetBase = endpoints[i];
          const originalParsed = new URL(reqUrl);
          const targetUrl =
            targetBase +
            (originalParsed.pathname !== "/" ? originalParsed.pathname : "/") +
            originalParsed.search;

          try {
            const res = await nativeFetch(targetUrl, init);
            const cloned = res.clone();
            const text = await cloned.text();
            let json = null;
            try {
              json = JSON.parse(text);
            } catch (_) {}

            if (res.ok && json && json.ok !== false && !json.error) {
              const idx = self.endpoints.indexOf(targetBase);
              if (idx !== -1) self.activeIndex = idx;
              return res;
            }

            lastErrorMessage =
              json?.error?.message ||
              (typeof json?.error === "string" ? json.error : `HTTP ${res.status}`);
            lastResponse = new Response(text, {
              status: res.status,
              statusText: res.statusText,
              headers: { "Content-Type": "application/json; charset=utf-8" }
            });
          } catch (err) {
            lastErrorMessage = err?.message || lastErrorMessage;
          }
        }

        // إذا فشلت جميع خوادم Workers، يعيد نفس هيكل JSON لملفات كرم دون أي تضارب
        if (payload) {
          const emergencyRes = await self.buildEmergencyResponse(payload);
          if (emergencyRes) return emergencyRes;
        }

        return (
          lastResponse ||
          new Response(
            JSON.stringify({ ok: false, error: { message: lastErrorMessage } }),
            { status: 502, headers: { "Content-Type": "application/json; charset=utf-8" } }
          )
        );
      };
    }
  }

  window.KaramMediaFailover = new KaramMediaFailoverRouter(MEDIA_WORKER_POOL);
})();
