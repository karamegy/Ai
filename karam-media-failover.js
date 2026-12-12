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

    syncDynamicEndpoint() {
      const dynamicUrl = window.KaramAI?.mediaWorkerUrl;
      if (dynamicUrl) {
        this.addEndpoint(dynamicUrl);
      }
    }

    isMediaWorkerUrl(inputUrl) {
      this.syncDynamicEndpoint();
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
      this.syncDynamicEndpoint();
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

    async fetchPollinationsImageDataUrl(enPrompt, w, h, seed) {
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
              return { dataUrl, mimeType: cType || "image/jpeg" };
            }
          }
        } catch (_) {}
      }

      return null;
    }

    async buildEmergencyResponse(payload) {
      const action = String(payload?.action || payload?.type || "image").toLowerCase();
      const rawPrompt = String(payload?.prompt || payload?.rawPrompt || "scenic landscape").trim();
      const enPrompt = await this.translateToEnglishQuick(rawPrompt);
      const w = Math.min(1024, Math.max(512, parseInt(payload?.width, 10) || 768));
      const h = Math.min(1024, Math.max(512, parseInt(payload?.height, 10) || 768));
      const baseSeed = Math.floor(Math.random() * 999999);

      // 1. حالة تعديل الفيديو (edit_video): إرجاع مصفوفة إطارات متوافقة مع compileFramesToVideoBlobUrl لإخراج MP4
      if (action === "edit_video" || action === "video_edit") {
        const incomingFrames = Array.isArray(payload?.framesBase64) ? payload.framesBase64 : [];
        const targetCount = Math.min(4, Math.max(1, incomingFrames.length || 3));
        const generatedResults = await Promise.all(
          Array.from({ length: targetCount }, (_, idx) =>
            this.fetchPollinationsImageDataUrl(enPrompt, w, h, baseSeed + idx * 17)
          )
        );

        let editedFrames = generatedResults.filter(Boolean).map((item) => item.dataUrl);

        // احتياطي ذكي: إذا تعذر التوليد السحابي بالكامل، نمرر الإطارات الأصلية ليتم تطبيق الفلاتر والنصوص وحفظها كـ MP4
        if (editedFrames.length === 0 && incomingFrames.length > 0) {
          editedFrames = incomingFrames.map((b64) =>
            String(b64).startsWith("data:") ? b64 : `data:image/jpeg;base64,${b64}`
          );
        }

        if (editedFrames.length > 0) {
          return new Response(
            JSON.stringify({
              ok: true,
              type: "edited_video_frames",
              provider: "Browser Failover",
              overlayText: "",
              editedFrames
            }),
            { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
          );
        }
        return null;
      }

      // 2. حالة توليد فيديو بالمشاهد (storyboard / video)
      if (action === "video" || action === "generate_video" || action === "storyboard") {
        const title = String(payload?.title || rawPrompt).trim();
        const sceneImgs = await Promise.all([
          this.fetchPollinationsImageDataUrl(enPrompt, w, h, baseSeed),
          this.fetchPollinationsImageDataUrl(enPrompt, w, h, baseSeed + 23),
          this.fetchPollinationsImageDataUrl(enPrompt, w, h, baseSeed + 47)
        ]);
        const validImgs = sceneImgs.filter(Boolean);
        if (validImgs.length === 0) return null;

        const bodyObj = {
          ok: true,
          type: "storyboard_video",
          title,
          scenes: [
            {
              sceneNumber: 1,
              narration: `${title} - رؤية متكاملة`,
              cameraMotion: "zoom-in",
              durationSec: 4,
              provider: "Browser Failover",
              imageDataUrl: validImgs[0].dataUrl
            },
            {
              sceneNumber: 2,
              narration: "تفاصيل دقيقة وجودة عالية",
              cameraMotion: "pan-right",
              durationSec: 4,
              provider: "Browser Failover",
              imageDataUrl: (validImgs[1] || validImgs[0]).dataUrl
            },
            {
              sceneNumber: 3,
              narration: "إبداع يصنع الفارق",
              cameraMotion: "zoom-out",
              durationSec: 4,
              provider: "Browser Failover",
              imageDataUrl: (validImgs[2] || validImgs[0]).dataUrl
            }
          ]
        };

        return new Response(JSON.stringify(bodyObj), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" }
        });
      }

      // 3. حالة توليد أو تعديل الصورة (generate / edit)
      const singleImg = await this.fetchPollinationsImageDataUrl(enPrompt, w, h, baseSeed);
      if (!singleImg) return null;

      const b64 = singleImg.dataUrl.split(",")[1] || "";
      const bodyObj = {
        ok: true,
        provider: "Browser Failover (Pollinations)",
        promptUsed: enPrompt,
        overlayText: "",
        mimeType: singleImg.mimeType,
        imageBase64: b64,
        imageUrl: singleImg.dataUrl,
        dataUrl: singleImg.dataUrl
      };

      return new Response(JSON.stringify(bodyObj), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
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
          if (init?.signal?.aborted) break;

          const targetBase = endpoints[i];
          const originalParsed = new URL(reqUrl, window.location.origin);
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

        // إذا فشلت جميع خوادم Workers ولم يُلغَ الطلب، يعيد نفس هيكل JSON المتوافق مع karam-video-studio.js
        if (payload && !init?.signal?.aborted) {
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
