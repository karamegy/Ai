/**
 * karam-media-failover.js
 * نظام عدم التوقف المطلق (Multi-Worker Failover + Direct Browser Fallback)
 * يعمل تلقائياً فوق ai-engine.js و karam-video-studio.js دون أي تعديل عليهما
 */
(function () {
  "use strict";

  if (window.KaramMediaFailover) return;

  // ضع هنا روابط الخوادم بالترتيب (الأساسي ثم الاحتياطي الثاني والثالث)
  const MEDIA_WORKER_POOL = [
    "https://karam-media.eelkady188.workers.dev/",
    "https://karam-media-backup.eelkady188.workers.dev/" // استبدله برابط الـ Worker الثاني بعد رفعه
  ];

  class KaramMediaFailoverRouter {
    constructor(endpoints) {
      this.endpoints = endpoints.map((u) => String(u || "").trim()).filter(Boolean);
      this.activeIndex = 0;
      this.installWrappers();
    }

    getOrderedEndpoints() {
      const list = [];
      for (let i = 0; i < this.endpoints.length; i++) {
        list.push(this.endpoints[(this.activeIndex + i) % this.endpoints.length]);
      }
      return list;
    }

    async postWithFailover(payload, timeoutMs = 70000) {
      const urls = this.getOrderedEndpoints();
      let lastError = "تعذر الاتصال بخوادم الوسائط.";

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
            lastError = "استجابة غير صالحة من الخادم.";
            continue;
          }

          if (!res.ok || data.ok === false || data.error) {
            lastError =
              data.error?.message ||
              (typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
            continue;
          }

          // اعتماد الخادم الناجح كخادم أساسي للطلبات القادمة لتسريع الاستجابة
          const foundIdx = this.endpoints.indexOf(url);
          if (foundIdx !== -1) this.activeIndex = foundIdx;

          return { ok: true, data, workerUrl: url };
        } catch (err) {
          clearTimeout(timer);
          lastError = err?.name === "AbortError" ? "انتهت مهلة الخادم" : (err?.message || lastError);
        }
      }

      return { ok: false, error: lastError };
    }

    // محرك طوارئ مباشر من المتصفح إذا تعذرت جميع خوادم Workers
    async emergencyBrowserFallback(type, prompt, options = {}) {
      const cleanPrompt = String(prompt || "scenic landscape, high quality").trim();
      const seed = Math.floor(Math.random() * 999999);
      const w = options.width || 768;
      const h = options.height || 768;

      const directUrls = [
        `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${w}&height=${h}&model=flux&seed=${seed}&nologo=true`,
        `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?width=${w}&height=${h}&model=turbo&seed=${seed + 1}&nologo=true`
      ];

      for (const imgUrl of directUrls) {
        try {
          const res = await fetch(imgUrl);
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
                return {
                  ok: true,
                  type: "storyboard_video",
                  title: options.title || cleanPrompt,
                  scenes: [
                    { sceneNumber: 1, narration: cleanPrompt, durationSec: 3.5, imageDataUrl: dataUrl },
                    { sceneNumber: 2, narration: "تفاصيل المشهد", durationSec: 3.5, imageDataUrl: dataUrl }
                  ]
                };
              }
              return {
                ok: true,
                provider: "Direct Browser Failover (Pollinations)",
                dataUrl,
                imageUrl: dataUrl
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

          const hasSourceImage = Boolean(options.imageBase64);
          const payload =
            type === "video"
              ? {
                  action: "video",
                  prompt: cleanPrompt,
                  title: String(options.title || "").trim()
                }
              : {
                  action: hasSourceImage ? "edit_image" : "image",
                  prompt: cleanPrompt,
                  ...(hasSourceImage ? { imageBase64: options.imageBase64 } : {}),
                  width: options.width || 1024,
                  height: options.height || 1024
                };

          let workerRes = await self.postWithFailover(payload, 75000);

          if (!workerRes.ok) {
            const fallbackData = await self.emergencyBrowserFallback(type, cleanPrompt, options);
            if (!fallbackData.ok) {
              return { status: "error", message: workerRes.error || fallbackData.error };
            }
            workerRes = { ok: true, data: fallbackData };
          }

          const data = workerRes.data;

          // إذا أعاد الخادم فيديو MP4/WebM مباشر من نماذج Wan2.2 / LTX-Video / Pollinations
          if (type === "video" && (data.type === "direct_video" || data.videoUrl)) {
            return {
              mediaWorkerResult: true,
              mediaType: "edited_video",
              prompt: data.title || cleanPrompt,
              data: {
                videoUrl: data.videoUrl,
                provider: data.provider || "AI Video Generator"
              }
            };
          }

          const textToOverlay = (data.overlayText || data.arabicText || "").trim();
          if (type !== "video" && data.dataUrl && textToOverlay && typeof ai.overlayTextOnImage === "function") {
            data.dataUrl = await ai.overlayTextOnImage(data.dataUrl, textToOverlay);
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
          const prepared = await studio.prepareImageForWorker(sourceDataUrl, 1024);
          if (!prepared?.data) {
            return { ok: false, error: "تعذر قراءة بيانات الصورة المرفقة." };
          }

          const cleanInstruction =
            String(instructionText || "").trim() ||
            "Enhance lighting, clarity, and overall quality naturally.";

          const res = await self.postWithFailover(
            {
              action: "edit",
              prompt: cleanInstruction,
              rawPrompt: studio.lastUserPrompt || cleanInstruction,
              imageBase64: prepared.data,
              mimeType: prepared.mimeType,
              strength: 0.65
            },
            75000
          );

          if (!res.ok) {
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
          const cleanInstruction =
            String(instructionText || "").trim() ||
            "Enhance video lighting, colors and visual quality naturally.";

          const res = await self.postWithFailover(
            {
              action: "edit_video",
              prompt: cleanInstruction,
              rawPrompt: studio.lastUserPrompt || cleanInstruction,
              framesBase64: framesDataUrls.map((u) => (u.includes(",") ? u.split(",")[1] : u)),
              strength: 0.6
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
