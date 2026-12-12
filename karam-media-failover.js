/**
 * karam-media-failover.js
 * نظام عدم التوقف المطلق (Multi-Worker Failover + Direct Browser Fallback)
 * متناغم 100% مع Karam AI Media Studio Worker (Cloudflare AI + Hugging Face)
 */
(function () {
  "use strict";

  if (window.KaramMediaFailover) return;

  // ضع هنا روابط الخوادم المرفوعة والفعالة فقط
  const MEDIA_WORKER_POOL = [
    "https://karam-media.eelkady188.workers.dev/"
    // أضف رابط الـ Worker الاحتياطي هنا بعد رفعه فعلياً على Cloudflare
  ];

  class KaramMediaFailoverRouter {
    constructor(endpoints) {
      this.endpoints = endpoints.map((u) => String(u || "").trim()).filter(Boolean);
      this.activeIndex = 0;
      this.installWrappers();
      this.warmUpActiveWorker();
    }

    addEndpoint(url) {
      const clean = String(url || "").trim();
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

    // تنشيط الخادم عبر طلب GET المتوافق مع Worker
    async warmUpActiveWorker() {
      const primaryUrl = this.endpoints[this.activeIndex];
      if (!primaryUrl) return;
      try {
        const res = await fetch(primaryUrl, {
          method: "GET",
          signal: AbortSignal.timeout(5000)
        });
        if (res.ok) {
          const info = await res.json();
          if (info && info.status === "ok") {
            this.lastHealth = info;
          }
        }
      } catch (_) {}
    }

    stripBase64Prefix(b64) {
      return String(b64 || "")
        .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "")
        .trim();
    }

    snapDimension(val, fallback = 768) {
      const num = parseInt(val, 10) || fallback;
      const clamped = Math.min(1024, Math.max(512, num));
      return Math.round(clamped / 64) * 64;
    }

    async postWithFailover(payload, timeoutMs = 75000) {
      const urls = this.getOrderedEndpoints();
      const errors = [];

      for (let i = 0; i < urls.length; i++) {
        const url = urls[i];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const res = await fetch(url, {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
          clearTimeout(timer);

          const rawText = await res.text();
          let data;
          try {
            data = JSON.parse(rawText);
          } catch (_) {
            errors.push("استجابة غير صالحة من الخادم.");
            continue;
          }

          if (!res.ok || data.ok === false || data.error) {
            const msg =
              data.error?.message ||
              (typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
            errors.push(msg);
            continue;
          }

          const foundIdx = this.endpoints.indexOf(url);
          if (foundIdx !== -1) this.activeIndex = foundIdx;

          return { ok: true, data, workerUrl: url };
        } catch (err) {
          clearTimeout(timer);
          const msg =
            err?.name === "AbortError"
              ? "انتهت مهلة استجابة الخادم"
              : "تعذر الاتصال بالخادم (تحقق من الإنترنت أو حجم الصورة)";
          errors.push(msg);
        }
      }

      return { ok: false, error: errors[0] || "تعذر الاتصال بخوادم الوسائط." };
    }

    // محرك طوارئ مباشر من المتصفح بنفس هيكل استجابة Worker
    async emergencyBrowserFallback(type, prompt, options = {}) {
      const cleanPrompt = String(prompt || "scenic landscape, high quality").trim();
      const seed = Math.floor(Math.random() * 999999);
      const w = this.snapDimension(options.width, 768);
      const h = this.snapDimension(options.height, 768);

      const directUrls = [
        `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${w}&height=${h}&model=flux&seed=${seed}&nologo=true`,
        `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${w}&height=${h}&model=turbo&seed=${seed + 1}&nologo=true`
      ];

      for (const imgUrl of directUrls) {
        try {
          const res = await fetch(imgUrl, { signal: AbortSignal.timeout(15000) });
          const cType = (res.headers.get("content-type") || "").toLowerCase();
          if (res.ok && cType.startsWith("image/")) {
            const blob = await res.blob();
            const dataUrl = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ""));
              reader.readAsDataURL(blob);
            });

            if (dataUrl.startsWith("data:image/")) {
              if (type === "video") {
                const displayTitle = String(options.title || cleanPrompt).trim();
                return {
                  ok: true,
                  type: "storyboard_video",
                  title: displayTitle,
                  scenes: [
                    {
                      sceneNumber: 1,
                      narration: `${displayTitle} - رؤية متكاملة`,
                      cameraMotion: "zoom-in",
                      durationSec: 4,
                      provider: "Direct Browser Failover",
                      imageDataUrl: dataUrl
                    },
                    {
                      sceneNumber: 2,
                      narration: "تفاصيل دقيقة وجودة عالية",
                      cameraMotion: "pan-right",
                      durationSec: 4,
                      provider: "Direct Browser Failover",
                      imageDataUrl: dataUrl
                    },
                    {
                      sceneNumber: 3,
                      narration: "إبداع يصنع الفارق",
                      cameraMotion: "zoom-out",
                      durationSec: 4,
                      provider: "Direct Browser Failover",
                      imageDataUrl: dataUrl
                    }
                  ]
                };
              }

              const rawB64 = this.stripBase64Prefix(dataUrl);
              return {
                ok: true,
                provider: "Direct Browser Failover (Pollinations)",
                mimeType: cType || "image/jpeg",
                imageBase64: rawB64,
                imageUrl: dataUrl,
                dataUrl
              };
            }
          }
        } catch (_) {}
      }

      return { ok: false, error: "تعذر الوصول لجميع المحركات، يرجى التحقق من اتصال الإنترنت." };
    }

    installWrappers() {
      const self = this;

      const patchAi = (ai) => {
        if (!ai || ai._failoverPatched) return;
        ai._failoverPatched = true;

        ai.generateCloudflareMedia = async function (type, prompt, options = {}) {
          const cleanPrompt = String(prompt || "").trim();
          if (!cleanPrompt) {
            return { status: "error", message: "يرجى إدخال وصف الصورة أو الفيديو." };
          }

          const cleanSourceB64 = self.stripBase64Prefix(options.imageBase64);
          const hasSourceImage = Boolean(cleanSourceB64);
          const w = self.snapDimension(options.width, hasSourceImage ? 512 : 768);
          const h = self.snapDimension(options.height, hasSourceImage ? 512 : 768);

          const payload =
            type === "video"
              ? {
                  action: "video",
                  prompt: cleanPrompt,
                  title: String(options.title || "").trim()
                }
              : hasSourceImage
              ? {
                  action: "edit",
                  prompt: cleanPrompt,
                  imageBase64: cleanSourceB64,
                  width: w,
                  height: h,
                  strength: Number(options.strength) || 0.65
                }
              : {
                  action: "image",
                  prompt: cleanPrompt,
                  width: w,
                  height: h
                };

          let workerRes = await self.postWithFailover(payload, 75000);

          if (!workerRes.ok) {
            const fallbackData = await self.emergencyBrowserFallback(type, cleanPrompt, {
              ...options,
              width: 768,
              height: 768
            });
            if (!fallbackData.ok) {
              return { status: "error", message: workerRes.error || fallbackData.error };
            }
            workerRes = { ok: true, data: fallbackData };
          }

          const data = workerRes.data;

          if (type === "video" && Array.isArray(data.scenes)) {
            data.scenes = data.scenes.filter((s) => s && Boolean(s.imageDataUrl));
            if (data.scenes.length === 0) {
              return { status: "error", message: "تعذر توليد مشاهد الفيديو حالياً." };
            }
          }

          const textToOverlay = String(data.overlayText || data.arabicText || "").trim();
          if (
            type !== "video" &&
            data.dataUrl &&
            textToOverlay &&
            typeof ai.overlayTextOnImage === "function"
          ) {
            const stampedUrl = await ai.overlayTextOnImage(data.dataUrl, textToOverlay);
            data.dataUrl = stampedUrl;
            data.imageUrl = stampedUrl;
          }

          return {
            mediaWorkerResult: true,
            mediaType: type === "video" ? "video" : "image",
            prompt: data.title || cleanPrompt,
            data
          };
        };
      };

      const patchStudio = (studio) => {
        if (!studio || studio._failoverStudioPatched) return;
        studio._failoverStudioPatched = true;

        studio.editImageWithCloudflareAI = async function (sourceDataUrl, instructionText) {
          // تقليص أبعاد الصورة المرفقة إلى 512px لتفادي تجاوز حد ذاكرة Cloudflare Worker
          const prepared = await studio.prepareImageForWorker(sourceDataUrl, 512);
          if (!prepared?.data) {
            return { ok: false, error: "تعذر قراءة بيانات الصورة المرفقة." };
          }

          const fullPrompt =
            String(studio.lastUserPrompt || instructionText || "").trim() ||
            "Enhance lighting, clarity, and overall quality naturally.";

          const res = await self.postWithFailover(
            {
              action: "edit",
              prompt: fullPrompt,
              imageBase64: self.stripBase64Prefix(prepared.data),
              width: 512,
              height: 512,
              strength: 0.65
            },
            75000
          );

          // خطة طوارئ تلقائية في حال تعذر التعديل عبر Worker
          if (!res.ok) {
            const fallback = await self.emergencyBrowserFallback("image", fullPrompt, {
              width: 768,
              height: 768
            });
            if (fallback.ok && fallback.dataUrl) {
              return {
                ok: true,
                dataUrl: fallback.dataUrl,
                overlayText: "",
                provider: fallback.provider
              };
            }
            return { ok: false, error: res.error };
          }

          const data = res.data;
          const resultDataUrl =
            data.dataUrl ||
            data.imageUrl ||
            (data.imageBase64 ? `data:${data.mimeType || "image/png"};base64,${data.imageBase64}` : "");

          if (!resultDataUrl) {
            return { ok: false, error: "لم يُرجع الخادم الصورة المعدلة." };
          }

          return {
            ok: true,
            dataUrl: resultDataUrl,
            overlayText: String(data.overlayText || data.arabicText || "").trim(),
            provider: data.provider || "Cloudflare + HF Failover"
          };
        };

        studio.editVideoFramesWithCloudflareAI = async function (framesDataUrls, instructionText) {
          const fullPrompt =
            String(studio.lastUserPrompt || instructionText || "").trim() ||
            "Enhance video lighting, colors and visual quality naturally.";

          const cleanFrames = (Array.isArray(framesDataUrls) ? framesDataUrls : [])
            .slice(0, 4)
            .map((u) => self.stripBase64Prefix(u))
            .filter(Boolean);

          if (cleanFrames.length === 0) {
            return { ok: false, error: "لم يتم العثور على إطارات صالحة للتعديل." };
          }

          const res = await self.postWithFailover(
            {
              action: "edit_video",
              prompt: fullPrompt,
              framesBase64: cleanFrames,
              strength: 0.62
            },
            85000
          );

          if (!res.ok) {
            return { ok: false, error: res.error };
          }

          const editedFrames = Array.isArray(res.data?.editedFrames) ? res.data.editedFrames : [];
          if (editedFrames.length === 0) {
            return { ok: false, error: "لم يُرجع الخادم إطارات الفيديو المعدلة." };
          }

          return {
            ok: true,
            editedFrames,
            overlayText: String(res.data?.overlayText || res.data?.arabicText || "").trim(),
            provider: res.data?.provider || "Cloudflare + HF Failover"
          };
        };
      };

      const checkInterval = setInterval(() => {
        if (window.KaramAI) patchAi(window.KaramAI);
        if (window.KaramMediaStudio) patchStudio(window.KaramMediaStudio);
        if (window.KaramAI?._failoverPatched && window.KaramMediaStudio?._failoverStudioPatched) {
          clearInterval(checkInterval);
        }
      }, 100);

      setTimeout(() => clearInterval(checkInterval), 15000);
    }
  }

  window.KaramMediaFailover = new KaramMediaFailoverRouter(MEDIA_WORKER_POOL);
})();
