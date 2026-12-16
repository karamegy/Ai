/**
 * karam-video-studio.js
 * الذراع التنفيذي الموحد لتعديل الصور والفيديوهات المرفقة عبر Cloudflare Worker + Hugging Face + الكتابة العربية المتصلة
 */

(function () {
  "use strict";

  if (window.KaramMediaStudio) return;

  const FALLBACK_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

  const FILTER_PRESETS = {
    none: { b: 100, c: 100, s: 100, extra: "" },
    studio: { b: 107, c: 110, s: 105, extra: "" },
    vivid: { b: 103, c: 114, s: 132, extra: "" },
    golden: { b: 104, c: 107, s: 120, extra: "sepia(0.2)" },
    cinematic: { b: 97, c: 116, s: 110, extra: "" },
    noir: { b: 102, c: 126, s: 0, extra: "grayscale(1)" }
  };

  class KaramAiMediaStudioEngine {
    constructor() {
      this.sessionImageCache = new Map();
      this.sessionVideoCache = new Map();

      this.pendingUploadDataUrl = "";
      this.activeTurnImageUrl = "";

      this.pendingVideoUrl = "";
      this.activeTurnVideoUrl = "";

      this.lastUserPrompt = "";

      this.bindFileCapture();
      this.attachToAssistant();
    }

    looksLikeSourceCode(text) {
      if (typeof window.KaramAI?.looksLikeSourceCode === "function") {
        return window.KaramAI.looksLikeSourceCode(text);
      }
      const src = String(text || "");
      if (src.length < 80) return false;
      const lines = src.split(/\r?\n/);
      if (lines.length < 4) return false;
      const codeIndicators = [
        /(?:function|const|let|var|class|import|export|return)\s+/,
        /(?::root|--[a-z0-9-]+\s*:|\.[a-z0-9_-]+\s*\{)/i,
        /(?:document\.getElementById|addEventListener|querySelector|fetch\()/,
        /<\/?(?:div|script|style|html|body|head)\b/i
      ];
      let hits = 0;
      for (const rx of codeIndicators) {
        if (rx.test(src)) hits++;
      }
      return hits >= 2 || (lines.length >= 12 && /[{};]/.test(src));
    }

    stripFencedCodeBlocks(text) {
      if (typeof window.KaramAI?.stripFencedCodeBlocks === "function") {
        return window.KaramAI.stripFencedCodeBlocks(text);
      }
      const lines = String(text || "").split(/\r?\n/);
      const out = [];
      let inFence = false;
      for (const line of lines) {
        if (/^\s*```[a-zA-Z0-9_-]*\s*$/.test(line)) {
          inFence = !inFence;
          continue;
        }
        if (!inFence) out.push(line);
      }
      return out.join("\n");
    }

    blobToDataUrl(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    setBoundedCache(cacheMap, key, value, maxEntries = 10) {
      if (!cacheMap || !key || !value) return;
      if (cacheMap.has(key)) {
        cacheMap.delete(key);
      }
      cacheMap.set(key, value);
      while (cacheMap.size > maxEntries) {
        const oldestKey = cacheMap.keys().next().value;
        cacheMap.delete(oldestKey);
      }
    }

    getWorkerUrl(aiInstance = null) {
      const rawUrl = String(
        aiInstance?.mediaWorkerUrl ||
        window.KaramAI?.mediaWorkerUrl ||
        FALLBACK_WORKER_URL
      ).trim();
      const mdMatch = rawUrl.match(/\((https?:\/\/[^)]+)\)/);
      return mdMatch ? mdMatch[1].trim() : rawUrl;
    }

    // ================= التقاط الصورة أو الفيديو المرفق بأعلى جودة =================
    bindFileCapture() {
      const captureFromInput = (e) => {
        const file = e.target?.files?.[0];
        if (!file) {
          this.pendingUploadDataUrl = "";
          this.pendingVideoUrl = "";
          return;
        }

        if (file.type?.startsWith("video/")) {
          this.pendingUploadDataUrl = "";
          try {
            this.pendingVideoUrl = URL.createObjectURL(file);
          } catch (_) {
            this.pendingVideoUrl = "";
          }
          return;
        }

        if (file.type?.startsWith("image/")) {
          this.pendingVideoUrl = "";
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string" && reader.result.startsWith("data:image/")) {
              this.pendingUploadDataUrl = reader.result;
            }
          };
          reader.readAsDataURL(file);
          return;
        }

        this.pendingUploadDataUrl = "";
        this.pendingVideoUrl = "";
      };

      const attachListeners = () => {
        ["camera-input", "image-input", "video-input", "file-input"].forEach((id) => {
          const el = document.getElementById(id);
          if (el && !el.dataset.kisBound) {
            el.dataset.kisBound = "1";
            el.addEventListener("change", captureFromInput);
          }
        });

        const removeBtn = document.getElementById("remove-attachment-btn");
        if (removeBtn && !removeBtn.dataset.kisRemoveBound) {
          removeBtn.dataset.kisRemoveBound = "1";
          removeBtn.addEventListener("click", () => {
            this.pendingUploadDataUrl = "";
            this.pendingVideoUrl = "";
          });
        }
      };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", attachListeners);
      } else {
        attachListeners();
      }
    }

    // ================= استخراج أحدث صورة نشطة في الجلسة =================
    resolveTargetImageDataUrl(aiInstance) {
      const ai = aiInstance || window.KaramAI;
      if (!ai) return this.activeTurnImageUrl || this.pendingUploadDataUrl || "";

      const session = ai.getActiveSession?.();
      const sid = session?.id || ai.activeSessionId || "";

      if (this.activeTurnImageUrl) {
        if (sid) this.setBoundedCache(this.sessionImageCache, sid, this.activeTurnImageUrl);
        return this.activeTurnImageUrl;
      }

      if (this.pendingUploadDataUrl) {
        if (sid) this.setBoundedCache(this.sessionImageCache, sid, this.pendingUploadDataUrl);
        return this.pendingUploadDataUrl;
      }

      if (sid && this.sessionImageCache.has(sid)) {
        const cached = this.sessionImageCache.get(sid);
        if (cached) return cached;
      }

      if (ai.pendingAttachment?.type === "image" && ai.pendingAttachment.data) {
        const mime = ai.pendingAttachment.mimeType || "image/jpeg";
        const url = ai.pendingAttachment.data.startsWith("data:")
          ? ai.pendingAttachment.data
          : `data:${mime};base64,${ai.pendingAttachment.data}`;
        if (sid) this.setBoundedCache(this.sessionImageCache, sid, url);
        return url;
      }

      if (ai.lastImageBase64) {
        const url = ai.lastImageBase64.startsWith("data:")
          ? ai.lastImageBase64
          : `data:image/jpeg;base64,${ai.lastImageBase64}`;
        if (sid) this.setBoundedCache(this.sessionImageCache, sid, url);
        return url;
      }

      const msgs = Array.isArray(session?.messages) ? [...session.messages].reverse() : [];
      for (const m of msgs) {
        if (m.imageUrl && m.imageUrl.startsWith("data:image/")) {
          if (sid) this.setBoundedCache(this.sessionImageCache, sid, m.imageUrl);
          return m.imageUrl;
        }
        if (typeof m.text === "string") {
          const mdImg = m.text.match(/!\[[^\]]*\]\((data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/);
          if (mdImg && mdImg[1]) {
            if (sid) this.setBoundedCache(this.sessionImageCache, sid, mdImg[1]);
            return mdImg[1];
          }
        }
      }

      return "";
    }

    // ================= استخراج أحدث فيديو نشط في الجلسة =================
    resolveTargetVideoUrl(aiInstance) {
      const ai = aiInstance || window.KaramAI;
      const session = ai?.getActiveSession?.();
      const sid = session?.id || ai?.activeSessionId || "";

      if (this.activeTurnVideoUrl) {
        if (sid) this.setBoundedCache(this.sessionVideoCache, sid, this.activeTurnVideoUrl);
        return this.activeTurnVideoUrl;
      }

      if (this.pendingVideoUrl) {
        if (sid) this.setBoundedCache(this.sessionVideoCache, sid, this.pendingVideoUrl);
        return this.pendingVideoUrl;
      }

      if (ai?.pendingAttachment?.type === "video" && ai.pendingAttachment.previewUrl) {
        if (sid) this.setBoundedCache(this.sessionVideoCache, sid, ai.pendingAttachment.previewUrl);
        return ai.pendingAttachment.previewUrl;
      }

      if (sid && this.sessionVideoCache.has(sid)) {
        const cached = this.sessionVideoCache.get(sid);
        if (cached) return cached;
      }

      const msgs = Array.isArray(session?.messages) ? [...session.messages].reverse() : [];
      for (const m of msgs) {
        if (m.videoUrl) {
          if (sid) this.setBoundedCache(this.sessionVideoCache, sid, m.videoUrl);
          return m.videoUrl;
        }
      }

      return "";
    }

    hasActiveSessionImage(aiInstance) {
      return Boolean(this.resolveTargetImageDataUrl(aiInstance));
    }

    hasActiveSessionVideo(aiInstance) {
      return Boolean(this.resolveTargetVideoUrl(aiInstance));
    }

    isExplicitCropRequest(text) {
      return /(?:قص|اقطع|مقاس|أبعاد|ابعاد|مربع|ستوري|عرضي|طولي|1:1|4:5|16:9|9:16|3:4|4:3|crop|aspect|ratio)/i.test(
        String(text || "")
      );
    }

    // استخراج معاملات التعديل المحلية (كتابة نص / تدوير / قلب / قص / فلتر) مباشرة دون الاعتماد على Gemini
    parseLocalMediaEditParams(rawText) {
      const clean = String(rawText || "").trim();
      const params = {};
      if (!clean) return params;

      const textOverlayMatch = clean.match(
        /(?:اكتب|أكتب|ضع\s+نص|أضف\s+نص|اضف\s+نص)\s+(?:عليها|عليه|فوقها|فوقه|فيها|فيه|على\s+(?:الصورة|الصوره|الفيديو)|فوق\s+(?:الصورة|الصوره|الفيديو))?\s*[:«"']?\s*([^\n،.؟!«»"']+)/i
      );
      if (textOverlayMatch?.[1]) {
        const extracted = textOverlayMatch[1]
          .replace(/^(?:اسم|كلمة|عبارة|نص)\s+/i, "")
          .replace(/\s*(?:بالعربي|بالعربية|بلعربي|بالإنجليزية|بالانجليزي|بخط\s+\S+)\s*$/i, "")
          .trim();
        if (extracted) {
          params.overlayText = extracted;
        }
      }

      if (/(?:دور|دوّر|تدوير|لف)\s*(?:الصورة|الصوره|الفيديو)?/i.test(clean)) {
        if (/180/.test(clean)) params.rotate = 180;
        else if (/270/.test(clean)) params.rotate = 270;
        else params.rotate = 90;
      }

      if (/(?:اقلب|اعكس|flip)/i.test(clean)) {
        if (/(?:رأسي|راسي|عمودي|vertical)/i.test(clean)) params.flipV = true;
        else params.flipH = true;
      }

      if (this.isExplicitCropRequest(clean)) {
        if (/9:16|ستوري|طولي/i.test(clean)) params.aspect = "9:16";
        else if (/16:9|عرضي/i.test(clean)) params.aspect = "16:9";
        else if (/4:5/i.test(clean)) params.aspect = "4:5";
        else if (/1:1|مربع/i.test(clean)) params.aspect = "1:1";
      }

      if (/(?:ابيض\s*واسود|أبيض\s*وأسود|black\s*and\s*white|noir|grayscale)/i.test(clean)) {
        params.filter = "noir";
      } else if (/(?:سينمائي|cinematic)/i.test(clean)) {
        params.filter = "cinematic";
      } else if (/(?:ذهبي|دافئ|golden)/i.test(clean)) {
        params.filter = "golden";
      } else if (/(?:ألوان\s*زاهية|الوان\s*زاهيه|vivid)/i.test(clean)) {
        params.filter = "vivid";
      }

      const strippedLocalOnly = clean
        .replace(/(?:اكتب|أكتب|ضع\s+نص|أضف\s+نص|اضف\s+نص)\s+(?:عليها|عليه|فوقها|فوقه|فيها|فيه|على\s+(?:الصورة|الصوره|الفيديو)|فوق\s+(?:الصورة|الصوره|الفيديو))?\s*[:«"']?\s*[^\n،.؟!«»"']+/gi, "")
        .replace(/(?:دور|دوّر|تدوير|لف|اقلب|اعكس|قص|اقطع)\s*(?:الصورة|الصوره|الفيديو)?\s*(?:90|180|270|درجة|أفقي|افقي|رأسي|راسي|مربع|ستوري|عرضي|طولي|1:1|4:5|16:9|9:16)?/gi, "")
        .replace(/(?:فلتر\s*)?(?:ابيض\s*واسود|أبيض\s*وأسود|سينمائي|ذهبي|ألوان\s*زاهية|الوان\s*زاهيه)/gi, "")
        .replace(/[،,.!؟\s]+/g, " ")
        .trim();

      if (strippedLocalOnly.length >= 2) {
        params.editPrompt = clean;
      }

      return params;
    }

    // تمييز طلبات تعديل الصورة الحقيقية عن السؤال العادي أو الرسائل الطويلة والأكواد
    isImageEditIntent(text) {
      const clean = String(text || "").trim();
      if (!clean || clean.length > 350 || this.looksLikeSourceCode(clean)) return false;

      if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|\bapi\b|\bgs\b|\bjs\b|\bcss\b|\bhtml\b|github|worker|وركر)/i.test(clean)) {
        return false;
      }

      const explicitNewGen =
        /(?:صورة\s+جديدة|صوره\s+جديده|ارسم\s+لي|ارسملي|تخيل\s+لي|ولد\s+صورة|أنشئ\s+صورة|انشئ\s+صورة)/i.test(clean);
      if (explicitNewGen) return false;

      const isQuestionOnly =
        /^(?:ما|ماذا|مين|من|هل|كم|كيف|أين|فين|اشرح|صف|حلل|اقرأ|استخرج|لخص|ترجم)\b/i.test(clean) &&
        !/(?:عدل|عدّل|تعديل|غير|غيّر|بدل|بدّل|حول|حوّل|شيل|احذف|امسح|اضف|أضف|حط|لبس|لبّس|اجعل|خلي|خلّي|حسن|حسّن|تحسين|ظبط|تظبيط|رمم|ترميم|لون|تلوين|قص|دور|اقلب|اعكس|اكتب)/i.test(clean);
      if (isQuestionOnly) return false;

      return /(?:تعديل|عدل|عدّل|عدلي|غير|غيّر|بدل|بدّل|حول|حوّل|شيل|احذف|امسح|إزالة|ازالة|اضف|أضف|حط|لبس|لبّس|اجعل|خلي|خلّي|خلفيتها|الخلفية|الخلفيه|جودتها|إضاءتها|اضاءتها|ألوانها|الوانها|قصها|تدويرها|قلبها|فلتر|عزل|نقي|وضح|حسن|حسّن|تحسين|ظبط|تظبيط|رمم|ترميم|لون|تلوين|اقلب|اعكس|دور|دوّر|ابيض\s*واسود|أبيض\s*وأسود|كرتون|انمي|أنمي|رسمة|اكتب\s+(?:عليها|فوقها|على|فوق|اسم|كلمة|عبارة|نص)|\b(?:edit|modify|change|replace|convert|transform|remove|delete|erase|add|enhance|upscale|restore|sharpen|retouch|crop|rotate|flip)\b)/i.test(
        clean
      );
    }

    // تمييز طلبات تعديل الفيديو المرفق عن السؤال عنه أو الرسائل الطويلة والأكواد
    isVideoEditIntent(text) {
      const clean = String(text || "").trim();
      if (!clean || clean.length > 350 || this.looksLikeSourceCode(clean)) return false;

      if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|\bapi\b|\bgs\b|\bjs\b|\bcss\b|\bhtml\b|github|worker|وركر)/i.test(clean)) {
        return false;
      }

      const isQuestionOnly =
        /^(?:ما|ماذا|مين|من|هل|كم|كيف|أين|فين|اشرح|صف|حلل|لخص|ترجم)\b/i.test(clean) &&
        !/(?:عدل|عدّل|تعديل|غير|غيّر|بدل|بدّل|حول|حوّل|شيل|احذف|امسح|اضف|أضف|حط|اجعل|خلي|خلّي|حسن|حسّن|تحسين|قص|دور|اقلب|اعكس|اكتب|منتج)/i.test(clean);
      if (isQuestionOnly) return false;

      return /(?:تعديل|عدل|عدّل|عدلي|منتج|مونتاج|غير|غيّر|بدل|بدّل|حول|حوّل|شيل|احذف|امسح|اضف|أضف|حط|اجعل|خلي|خلّي|خلفيته|الخلفية|الخلفيه|جودته|إضاءته|اضاءته|ألوانه|الوانه|قصه|تدويره|قلبه|فلتر|نقي|وضح|حسن|حسّن|تحسين|اقلب|اعكس|دور|دوّر|ابيض\s*واسود|أبيض\s*وأسود|كرتون|انمي|أنمي|سينمائي|ذهبي|اكتب\s+(?:عليه|فوقه|على|فوق|اسم|كلمة|عبارة|نص)|\b(?:edit|modify|change|replace|convert|transform|remove|enhance|upscale|crop|rotate|flip)\b)/i.test(
        clean
      );
    }

    isPureLocalTransform(params = {}, userText = "") {
      const hasSemanticInstruction = Boolean(
        (params.editPrompt && String(params.editPrompt).trim()) ||
        (params.bgPrompt && String(params.bgPrompt).trim()) ||
        params.removeBg ||
        params.bgColor ||
        params.bgGradient ||
        Number(params.bgBlur) > 0
      );
      if (hasSemanticInstruction) return false;

      const hasLocalOp = Boolean(
        params.rotate ||
        params.flipH ||
        params.flipV ||
        params.aspect ||
        params.overlayText ||
        (params.filter && params.filter !== "none") ||
        params.enhance
      );

      if (!hasLocalOp) return false;

      if (/(?:خلفية|خلفيه|ملابس|بدلة|قميص|شعر|نظارة|ابتسامة|كرتون|انمي|أنمي|شخص|مكان|شقة|شقه|منزل|بيت|بحر|قمر|ليل|سيارة|حول|حوّل|غير|غيّر|بدل|بدّل|اضف|أضف|شيل|احذف|امسح|اجعل|خلي)/i.test(userText)) {
        return false;
      }

      return true;
    }

    loadSafeImage(src) {
      return new Promise((resolve) => {
        if (!src) {
          resolve(null);
          return;
        }
        const im = new Image();
        if (!src.startsWith("data:")) {
          im.crossOrigin = "anonymous";
        }
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });
    }

    async prepareImageForWorker(sourceDataUrl, maxDim = 1024) {
      const img = await this.loadSafeImage(sourceDataUrl);
      if (!img) {
        const mime = (sourceDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/) || [])[1] || "image/jpeg";
        const base64 = sourceDataUrl.includes(",") ? sourceDataUrl.split(",")[1] : sourceDataUrl;
        return { mimeType: mime, data: base64 };
      }

      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      const jpegUrl = canvas.toDataURL("image/jpeg", 0.9);
      return {
        mimeType: "image/jpeg",
        data: jpegUrl.split(",")[1]
      };
    }

    // ================= استخراج إطارات رئيسية عالية الدقة من الفيديو المرفق =================
    async extractVideoKeyframes(videoUrl, frameCount = 4, maxDim = 768) {
      return new Promise((resolve) => {
        if (!videoUrl) {
          resolve({ frames: [], duration: 0, width: 768, height: 432 });
          return;
        }

        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.crossOrigin = "anonymous";
        video.src = videoUrl;

        const cleanup = () => {
          try {
            video.pause();
            video.removeAttribute("src");
            video.load();
          } catch (_) {}
        };

        const timeoutTimer = setTimeout(() => {
          cleanup();
          resolve({ frames: [], duration: 0, width: 768, height: 432 });
        }, 18000);

        video.onerror = () => {
          clearTimeout(timeoutTimer);
          cleanup();
          resolve({ frames: [], duration: 0, width: 768, height: 432 });
        };

        video.onloadedmetadata = async () => {
          const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 3;
          let w = video.videoWidth || 768;
          let h = video.videoHeight || 432;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }

          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");

          const frames = [];
          const timestamps = [];
          for (let i = 0; i < frameCount; i++) {
            const ratio = (i + 0.5) / frameCount;
            timestamps.push(Math.min(Math.max(0.05, duration * ratio), Math.max(0.1, duration - 0.08)));
          }

          const seekTo = (t) =>
            new Promise((resSeek) => {
              let done = false;
              const finish = () => {
                if (!done) {
                  done = true;
                  resSeek();
                }
              };
              const st = setTimeout(finish, 2500);
              video.onseeked = () => {
                clearTimeout(st);
                finish();
              };
              try {
                video.currentTime = t;
              } catch (_) {
                clearTimeout(st);
                finish();
              }
            });

          for (const t of timestamps) {
            await seekTo(t);
            try {
              ctx.drawImage(video, 0, 0, w, h);
              const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
              frames.push(dataUrl);
            } catch (_) {}
          }

          clearTimeout(timeoutTimer);
          cleanup();
          resolve({ frames, duration, width: w, height: h });
        };
      });
    }

    // ================= إرسال الصورة المرفقة إلى Cloudflare Worker + Hugging Face =================
    async editImageWithCloudflareAI(sourceDataUrl, instructionText, aiInstance = null) {
      const workerUrl = this.getWorkerUrl(aiInstance);
      if (!workerUrl) {
        return { ok: false, error: "رابط خادم Cloudflare Worker غير مضبوط." };
      }

      const prepared = await this.prepareImageForWorker(sourceDataUrl, 1024);
      if (!prepared?.data) {
        return { ok: false, error: "تعذر قراءة بيانات الصورة المرفقة." };
      }

      const cleanInstruction =
        String(instructionText || "").trim() ||
        "Enhance lighting, clarity, and overall quality naturally.";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 75000);

      try {
        const res = await fetch(workerUrl, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "edit",
            prompt: cleanInstruction,
            rawPrompt: this.lastUserPrompt || cleanInstruction,
            imageBase64: prepared.data,
            mimeType: prepared.mimeType,
            strength: 0.65
          })
        });

        clearTimeout(timer);

        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        if (res.ok && contentType.startsWith("image/")) {
          const imgBlob = await res.blob();
          const directDataUrl = await this.blobToDataUrl(imgBlob);
          return {
            ok: true,
            dataUrl: directDataUrl,
            overlayText: "",
            provider: "Cloudflare + Hugging Face"
          };
        }

        const rawText = await res.text();
        let data = {};
        try {
          data = JSON.parse(rawText);
        } catch (_) {
          const dataUrlMatch = rawText.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/);
          if (res.ok && dataUrlMatch) {
            data = { dataUrl: dataUrlMatch[0] };
          } else {
            const plainSnippet = rawText
              .replace(/<[^>]*>/g, " ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 140);
            return {
              ok: false,
              error: `تعذر قراءة استجابة خادم Cloudflare Worker (HTTP ${res.status})${plainSnippet ? `: ${plainSnippet}` : ""}`
            };
          }
        }

        if (!res.ok || data.ok === false || data.error) {
          const msg =
            data.error?.message ||
            (typeof data.error === "string" ? data.error : data.message || `خطأ من خادم Cloudflare (${res.status})`);
          return { ok: false, error: msg };
        }

        const resultDataUrl =
          data.dataUrl ||
          data.imageUrl ||
          (data.imageBase64
            ? `data:${data.mimeType || "image/png"};base64,${data.imageBase64}`
            : "");

        if (!resultDataUrl) {
          return { ok: false, error: "لم يُرجع خادم Cloudflare الصورة المعدلة." };
        }

        return {
          ok: true,
          dataUrl: resultDataUrl,
          overlayText: String(data.overlayText || data.arabicText || "").trim(),
          provider: data.provider || "Cloudflare + Hugging Face"
        };
      } catch (err) {
        clearTimeout(timer);
        return {
          ok: false,
          error:
            err?.name === "AbortError"
              ? "استغرق تعديل الصورة على Cloudflare وقتاً طويلاً، يرجى المحاولة مرة أخرى."
              : err?.message || "تعذر الاتصال بخادم Cloudflare Worker."
        };
      }
    }

    // ================= إرسال إطارات الفيديو المرفق إلى Cloudflare + Hugging Face =================
    async editVideoFramesWithCloudflareAI(framesDataUrls, instructionText, aiInstance = null) {
      const workerUrl = this.getWorkerUrl(aiInstance);
      if (!workerUrl) {
        return { ok: false, error: "رابط خادم Cloudflare Worker غير مضبوط." };
      }

      const cleanInstruction =
        String(instructionText || "").trim() ||
        "Enhance video lighting, colors and visual quality naturally.";

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 85000);

      try {
        const res = await fetch(workerUrl, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "edit_video",
            prompt: cleanInstruction,
            rawPrompt: this.lastUserPrompt || cleanInstruction,
            framesBase64: framesDataUrls.map((u) => (u.includes(",") ? u.split(",")[1] : u)),
            strength: 0.6
          })
        });

        clearTimeout(timer);

        const rawText = await res.text();
        let data = {};
        try {
          data = JSON.parse(rawText);
        } catch (_) {
          const plainSnippet = rawText
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 140);
          return {
            ok: false,
            error: `تعذر قراءة استجابة خادم Cloudflare Worker للفيديو (HTTP ${res.status})${plainSnippet ? `: ${plainSnippet}` : ""}`
          };
        }

        if (!res.ok || data.ok === false || data.error) {
          const msg =
            data.error?.message ||
            (typeof data.error === "string" ? data.error : data.message || `خطأ من خادم Cloudflare (${res.status})`);
          return { ok: false, error: msg };
        }

        const editedFrames = Array.isArray(data.editedFrames) ? data.editedFrames : [];
        if (editedFrames.length === 0) {
          return { ok: false, error: "لم يُرجع خادم Cloudflare إطارات الفيديو المعدلة." };
        }

        return {
          ok: true,
          editedFrames,
          overlayText: String(data.overlayText || data.arabicText || "").trim(),
          provider: data.provider || "Cloudflare + Hugging Face"
        };
      } catch (err) {
        clearTimeout(timer);
        return {
          ok: false,
          error:
            err?.name === "AbortError"
              ? "استغرق تعديل الفيديو وقتاً طويلاً، يرجى المحاولة مرة أخرى."
              : err?.message || "تعذر الاتصال بخادم Cloudflare Worker."
        };
      }
    }

    // ================= دمج الإطارات المعدلة في ملف فيديو حقيقي مع الحفاظ على الأبعاد =================
    async compileFramesToVideoBlobUrl(frameDataUrls, params = {}) {
      const loadedImgs = await Promise.all(frameDataUrls.map((u) => this.loadSafeImage(u)));
      const readyImgs = loadedImgs.filter(Boolean);
      if (readyImgs.length === 0) return "";

      const canRecord =
        typeof MediaRecorder !== "undefined" &&
        typeof HTMLCanvasElement.prototype.captureStream === "function";

      if (!canRecord) return "";

      const firstImg = readyImgs[0];
      const srcW = firstImg.naturalWidth || firstImg.width || 854;
      const srcH = firstImg.naturalHeight || firstImg.height || 480;
      const maxSide = 854;
      const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
      const outW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
      const outH = Math.max(2, Math.round((srcH * scale) / 2) * 2);

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      canvas.style.cssText = `position:fixed;left:-9999px;top:0;width:${outW}px;height:${outH}px;opacity:0;pointer-events:none;`;
      document.body.appendChild(canvas);
      const ctx = canvas.getContext("2d");

      const mimeCandidates = ["video/webm;codecs=vp8", "video/webm", "video/mp4"];
      const selectedMime =
        mimeCandidates.find((m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch (_) {
            return false;
          }
        }) || "";

      let stream;
      let recorder;
      try {
        stream = canvas.captureStream(24);
        recorder = selectedMime
          ? new MediaRecorder(stream, { mimeType: selectedMime, videoBitsPerSecond: 2200000 })
          : new MediaRecorder(stream);
      } catch (_) {
        try { canvas.remove(); } catch (_) {}
        return "";
      }

      const chunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const preset = FILTER_PRESETS[params.filter] || FILTER_PRESETS.none;
      const caption = String(params.overlayText || "").trim();
      const sceneDurationMs = 1800;
      const totalDurationMs = readyImgs.length * sceneDurationMs;

      const drawFrame = (elapsed) => {
        const idx = Math.min(readyImgs.length - 1, Math.floor(elapsed / sceneDurationMs));
        const progress = (elapsed % sceneDurationMs) / sceneDurationMs;
        const img = readyImgs[idx];

        ctx.fillStyle = "#060a13";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const zoom = 1.0 + progress * 0.08;
        const panX = (idx % 2 === 0 ? -1 : 1) * progress * 12;
        const drawW = canvas.width * zoom;
        const drawH = canvas.height * zoom;
        const ox = (canvas.width - drawW) / 2 + panX;
        const oy = (canvas.height - drawH) / 2;

        ctx.save();
        try {
          ctx.filter = `brightness(${preset.b}%) contrast(${preset.c}%) saturate(${preset.s}%) ${preset.extra}`.trim();
        } catch (_) {}
        if (params.flipH || params.flipV) {
          ctx.translate(params.flipH ? canvas.width : 0, params.flipV ? canvas.height : 0);
          ctx.scale(params.flipH ? -1 : 1, params.flipV ? -1 : 1);
        }
        ctx.drawImage(img, ox, oy, drawW, drawH);
        ctx.restore();

        if (caption) {
          const isAr = /[\u0600-\u06FF]/.test(caption);
          const fontSize = Math.max(20, Math.round(canvas.width * 0.042));
          ctx.save();
          ctx.direction = isAr ? "rtl" : "ltr";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = isAr
            ? `800 ${fontSize}px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif`
            : `800 ${fontSize}px "Poppins", "Segoe UI", Arial, sans-serif`;

          const tx = canvas.width / 2;
          const ty = canvas.height - Math.max(36, Math.round(fontSize * 1.8));
          const boxW = Math.min(canvas.width * 0.88, ctx.measureText(caption).width + fontSize * 1.2);
          const boxH = Math.round(fontSize * 1.6);
          ctx.fillStyle = "rgba(6, 10, 19, 0.72)";
          ctx.beginPath();
          this.drawRoundedRect(ctx, tx - boxW / 2, ty - boxH / 2, boxW, boxH, 12);
          ctx.fill();

          ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.12));
          ctx.strokeStyle = "rgba(0,0,0,0.9)";
          ctx.strokeText(caption, tx, ty, canvas.width * 0.84);
          ctx.fillStyle = params.textColor || "#ffffff";
          ctx.fillText(caption, tx, ty, canvas.width * 0.84);
          ctx.restore();
        }

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.requestFrame === "function") {
          track.requestFrame();
        }
      };

      return await new Promise((resolve) => {
        let settled = false;
        const finish = (url) => {
          if (settled) return;
          settled = true;
          try { canvas.remove(); } catch (_) {}
          resolve(url);
        };

        recorder.onerror = () => finish("");
        recorder.onstop = () => {
          if (chunks.length === 0) {
            finish("");
            return;
          }
          const finalMime = recorder.mimeType || selectedMime || "video/webm";
          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 800) {
            finish("");
            return;
          }
          finish(URL.createObjectURL(blob));
        };

        try {
          drawFrame(0);
          recorder.start(200);
        } catch (_) {
          finish("");
          return;
        }

        const start = Date.now();
        const interval = setInterval(() => {
          const elapsed = Date.now() - start;
          if (elapsed >= totalDurationMs) {
            clearInterval(interval);
            try {
              if (recorder.state !== "inactive") recorder.stop();
            } catch (_) {
              finish("");
            }
            return;
          }
          drawFrame(elapsed);
        }, 42);

        setTimeout(() => {
          clearInterval(interval);
          try {
            if (recorder.state !== "inactive") recorder.stop();
          } catch (_) {
            finish("");
          }
        }, totalDurationMs + 2500);
      });
    }

    // ================= تحسين الجودة المحلي السريع =================
    enhanceImagePixels(canvas, strength = 0.85) {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const w = canvas.width;
      const h = canvas.height;
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const hist = new Uint32Array(256);
      let totalPixels = 0;
      for (let i = 0; i < data.length; i += 16) {
        if (data[i + 3] < 20) continue;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        hist[lum]++;
        totalPixels++;
      }

      if (totalPixels > 0) {
        const lowCut = totalPixels * 0.02;
        const highCut = totalPixels * 0.985;
        let acc = 0, minLum = 0, maxLum = 255;

        for (let i = 0; i < 256; i++) {
          acc += hist[i];
          if (acc >= lowCut) { minLum = i; break; }
        }
        acc = 0;
        for (let i = 0; i < 256; i++) {
          acc += hist[i];
          if (acc >= highCut) { maxLum = i; break; }
        }

        const span = Math.max(45, maxLum - minLum);
        const blend = Math.min(0.55, 0.4 * strength);

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 10) continue;
          for (let c = 0; c < 3; c++) {
            const orig = data[i + c];
            const stretched = ((orig - minLum) * 255) / span;
            const gammaCorrected = 255 * Math.pow(Math.max(0, Math.min(1, stretched / 255)), 0.9);
            const mixed = orig * (1 - blend) + gammaCorrected * blend;
            data[i + c] = Math.max(0, Math.min(255, Math.round(mixed)));
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }

    drawRoundedRect(ctx, x, y, w, h, r) {
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, w, h, r);
        return;
      }
      const radius = Math.min(r, w / 2, h / 2);
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }

    wrapOverlayLines(ctx, text, maxWidth) {
      const words = String(text || "").split(/\s+/).filter(Boolean);
      const lines = [];
      let current = "";
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
          lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
      return lines.slice(0, 3);
    }

    async applyLocalPostEdits(sourceDataUrl, edits = {}) {
      if (!sourceDataUrl) return "";

      try {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 400))]);
        }
      } catch (_) {}

      const img = await this.loadSafeImage(sourceDataUrl);
      if (!img) return sourceDataUrl;

      const maxDim = 1400;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      const work = document.createElement("canvas");
      work.width = w;
      work.height = h;
      const wCtx = work.getContext("2d", { willReadFrequently: true });
      wCtx.drawImage(img, 0, 0, w, h);

      if (
        edits.aspect &&
        /^\d+:\d+$/.test(String(edits.aspect).trim()) &&
        this.isExplicitCropRequest(this.lastUserPrompt)
      ) {
        const [aw, ah] = String(edits.aspect).trim().split(":").map(Number);
        if (aw && ah) {
          const targetRatio = aw / ah;
          const currentRatio = work.width / work.height;
          let cw = work.width;
          let ch = work.height;
          if (currentRatio > targetRatio) cw = Math.round(work.height * targetRatio);
          else ch = Math.round(work.width / targetRatio);
          const sx = Math.floor((work.width - cw) / 2);
          const sy = Math.floor((work.height - ch) / 2);
          const cropped = wCtx.getImageData(sx, sy, cw, ch);
          work.width = cw;
          work.height = ch;
          wCtx.putImageData(cropped, 0, 0);
        }
      }

      const rot = Number(edits.rotate) || 0;
      if (rot === 90 || rot === 180 || rot === 270) {
        const temp = document.createElement("canvas");
        const tCtx = temp.getContext("2d");
        if (rot === 180) {
          temp.width = work.width;
          temp.height = work.height;
          tCtx.translate(work.width / 2, work.height / 2);
          tCtx.rotate(Math.PI);
          tCtx.drawImage(work, -work.width / 2, -work.height / 2);
        } else {
          temp.width = work.height;
          temp.height = work.width;
          tCtx.translate(temp.width / 2, temp.height / 2);
          tCtx.rotate((rot * Math.PI) / 180);
          tCtx.drawImage(work, -work.width / 2, -work.height / 2);
        }
        work.width = temp.width;
        work.height = temp.height;
        wCtx.clearRect(0, 0, work.width, work.height);
        wCtx.drawImage(temp, 0, 0);
      }

      if (edits.flipH || edits.flipV) {
        const temp = document.createElement("canvas");
        temp.width = work.width;
        temp.height = work.height;
        const tCtx = temp.getContext("2d");
        tCtx.translate(edits.flipH ? work.width : 0, edits.flipV ? work.height : 0);
        tCtx.scale(edits.flipH ? -1 : 1, edits.flipV ? -1 : 1);
        tCtx.drawImage(work, 0, 0);
        wCtx.clearRect(0, 0, work.width, work.height);
        wCtx.drawImage(temp, 0, 0);
      }

      if (edits.enhance) {
        this.enhanceImagePixels(work, 0.85);
      }

      const out = document.createElement("canvas");
      out.width = work.width;
      out.height = work.height;
      const oCtx = out.getContext("2d");

      const preset = FILTER_PRESETS[edits.filter] || FILTER_PRESETS.none;
      oCtx.save();
      try {
        oCtx.filter = `brightness(${preset.b}%) contrast(${preset.c}%) saturate(${preset.s}%) ${preset.extra}`.trim();
      } catch (_) {}
      oCtx.drawImage(work, 0, 0);
      oCtx.restore();

      const caption = String(edits.overlayText || "").trim();
      if (caption) {
        const isAr = /[\u0600-\u06FF]/.test(caption);
        const fontSize = Math.max(26, Math.round(out.width * 0.05));
        oCtx.save();
        oCtx.direction = isAr ? "rtl" : "ltr";
        oCtx.textAlign = "center";
        oCtx.textBaseline = "middle";
        oCtx.font = isAr
          ? `800 ${fontSize}px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif`
          : `800 ${fontSize}px "Poppins", "Segoe UI", Arial, sans-serif`;

        const lines = this.wrapOverlayLines(oCtx, caption, out.width * 0.84);
        const lineHeight = Math.round(fontSize * 1.38);
        const totalTextH = lines.length * lineHeight;
        const tx = out.width * 0.5;
        const baseCenterY =
          edits.textPos === "top"
            ? totalTextH * 0.5 + fontSize * 0.9
            : edits.textPos === "center"
              ? out.height * 0.5
              : out.height - totalTextH * 0.5 - fontSize * 0.9;

        if (edits.textBg !== false) {
          let maxLineW = 0;
          for (const ln of lines) maxLineW = Math.max(maxLineW, oCtx.measureText(ln).width);
          const boxW = Math.min(out.width * 0.92, maxLineW + fontSize * 0.95);
          const boxH = totalTextH + fontSize * 0.55;
          oCtx.fillStyle = "rgba(6, 10, 19, 0.74)";
          oCtx.beginPath();
          this.drawRoundedRect(oCtx, tx - boxW / 2, baseCenterY - boxH / 2, boxW, boxH, 14);
          oCtx.fill();
        }

        oCtx.lineJoin = "round";
        oCtx.lineWidth = Math.max(3, Math.round(fontSize * 0.1));
        oCtx.strokeStyle = "rgba(0, 0, 0, 0.92)";
        oCtx.fillStyle = edits.textColor || "#ffffff";

        const firstLineY = baseCenterY - ((lines.length - 1) * lineHeight) / 2;
        lines.forEach((ln, idx) => {
          const ly = firstLineY + idx * lineHeight;
          oCtx.strokeText(ln, tx, ly, out.width * 0.88);
          oCtx.fillText(ln, tx, ly, out.width * 0.88);
        });

        oCtx.restore();
      }

      return out.toDataURL("image/jpeg", 0.95);
    }

    // ================= تنفيذ تعديل الصورة لصالح ai-engine.js =================
    async executeEditTool(params = {}, aiInstance = null) {
      const ai = aiInstance || window.KaramAI;
      const sourceUrl = this.resolveTargetImageDataUrl(ai);

      if (!sourceUrl) {
        return {
          status: "error",
          message: "يرجى إرفاق الصورة في المحادثة أولاً ثم طلب التعديل المطلوب عليها."
        };
      }

      const rawUserOrParamText = String(params.editPrompt || params.bgPrompt || this.lastUserPrompt || "").trim();
      const parsedLocal = this.parseLocalMediaEditParams(rawUserOrParamText);
      const mergedParams = { ...parsedLocal, ...params };
      if (!params.overlayText && parsedLocal.overlayText) {
        mergedParams.overlayText = parsedLocal.overlayText;
      }
      if (!parsedLocal.editPrompt && params.editPrompt === rawUserOrParamText) {
        delete mergedParams.editPrompt;
      }

      const instruction =
        String(mergedParams.editPrompt || mergedParams.bgPrompt || this.lastUserPrompt || "").trim();

      let currentResultUrl = sourceUrl;

      if (!this.isPureLocalTransform(mergedParams, this.lastUserPrompt || rawUserOrParamText)) {
        const cfEditRes = await this.editImageWithCloudflareAI(sourceUrl, instruction, ai);
        if (!cfEditRes.ok || !cfEditRes.dataUrl) {
          return {
            status: "error",
            message: cfEditRes.error || "تعذر تعديل الصورة عبر خادم Cloudflare."
          };
        }
        currentResultUrl = cfEditRes.dataUrl;
        if (!mergedParams.overlayText && cfEditRes.overlayText) {
          mergedParams.overlayText = cfEditRes.overlayText;
        }
      }

      const needsPostLocal = Boolean(
        mergedParams.rotate ||
        mergedParams.flipH ||
        mergedParams.flipV ||
        mergedParams.aspect ||
        mergedParams.overlayText ||
        (mergedParams.filter && mergedParams.filter !== "none") ||
        (this.isPureLocalTransform(mergedParams, this.lastUserPrompt || rawUserOrParamText) && mergedParams.enhance)
      );

      if (needsPostLocal) {
        currentResultUrl = await this.applyLocalPostEdits(currentResultUrl, mergedParams);
      }

      this.activeTurnImageUrl = currentResultUrl;
      const sid = ai?.activeSessionId;
      if (sid) {
        this.setBoundedCache(this.sessionImageCache, sid, currentResultUrl);
      }
      if (ai && typeof currentResultUrl === "string" && currentResultUrl.includes(",")) {
        ai.lastImageBase64 = currentResultUrl.split(",")[1];
      }

      return {
        mediaWorkerResult: true,
        mediaType: "image",
        prompt: mergedParams.overlayText || instruction || "صورة معدلة بالذكاء الاصطناعي",
        data: { dataUrl: currentResultUrl }
      };
    }

    // ================= تنفيذ تعديل الفيديو لصالح ai-engine.js =================
    async executeVideoEditTool(params = {}, aiInstance = null) {
      const ai = aiInstance || window.KaramAI;
      const sourceVideoUrl = this.resolveTargetVideoUrl(ai);

      if (!sourceVideoUrl) {
        return {
          status: "error",
          message: "يرجى إرفاق الفيديو في المحادثة أولاً ثم طلب التعديل المطلوب عليه."
        };
      }

      const rawUserOrParamText = String(params.editPrompt || params.bgPrompt || this.lastUserPrompt || "").trim();
      const parsedLocal = this.parseLocalMediaEditParams(rawUserOrParamText);
      const mergedParams = { ...parsedLocal, ...params };
      if (!params.overlayText && parsedLocal.overlayText) {
        mergedParams.overlayText = parsedLocal.overlayText;
      }
      if (!parsedLocal.editPrompt && params.editPrompt === rawUserOrParamText) {
        delete mergedParams.editPrompt;
      }

      const instruction =
        String(mergedParams.editPrompt || mergedParams.bgPrompt || this.lastUserPrompt || "").trim();

      const extracted = await this.extractVideoKeyframes(sourceVideoUrl, 4, 768);
      if (!extracted.frames || extracted.frames.length === 0) {
        return {
          status: "error",
          message: "تعذر قراءة إطارات الفيديو المرفق، تأكد من صيغة الفيديو وأعد المحاولة."
        };
      }

      let finalFrames = extracted.frames;
      let providerLabel = "Cloudflare + Hugging Face";

      if (!this.isPureLocalTransform(mergedParams, this.lastUserPrompt || rawUserOrParamText)) {
        const cfVidRes = await this.editVideoFramesWithCloudflareAI(
          extracted.frames,
          instruction,
          ai
        );
        if (!cfVidRes.ok || !cfVidRes.editedFrames?.length) {
          return {
            status: "error",
            message: cfVidRes.error || "تعذر تعديل الفيديو عبر خادم Cloudflare."
          };
        }
        finalFrames = cfVidRes.editedFrames;
        providerLabel = cfVidRes.provider || providerLabel;
        if (!mergedParams.overlayText && cfVidRes.overlayText) {
          mergedParams.overlayText = cfVidRes.overlayText;
        }
      }

      const compiledVideoUrl = await this.compileFramesToVideoBlobUrl(finalFrames, mergedParams);
      const sid = ai?.activeSessionId;

      if (compiledVideoUrl) {
        this.activeTurnVideoUrl = compiledVideoUrl;
        if (sid) {
          this.setBoundedCache(this.sessionVideoCache, sid, compiledVideoUrl);
        }

        return {
          mediaWorkerResult: true,
          mediaType: "edited_video",
          prompt: mergedParams.overlayText || instruction || "فيديو معدل بالذكاء الاصطناعي",
          data: {
            videoUrl: compiledVideoUrl,
            provider: providerLabel,
            framesCount: finalFrames.length
          }
        };
      }

      return {
        mediaWorkerResult: true,
        mediaType: "video",
        prompt: mergedParams.overlayText || instruction || "فيديو معدل بالذكاء الاصطناعي",
        data: {
          title: mergedParams.overlayText || instruction || "فيديو معدل بالذكاء الاصطناعي",
          scenes: finalFrames.map((imgUrl, idx) => ({
            sceneNumber: idx + 1,
            narration: mergedParams.overlayText || `مشهد معدل ${idx + 1}`,
            durationSec: 3,
            imageDataUrl: imgUrl
          }))
        }
      };
    }

    // ================= ربط المحرك بـ KaramAI =================
    attachToAssistant() {
      const self = this;

      const patchInstance = (ai) => {
        if (!ai || ai._kisPatched) return;
        ai._kisPatched = true;

        const origGetSystemPrompt = ai.getWorkspaceSystemPrompt.bind(ai);
        ai.getWorkspaceSystemPrompt = function () {
          let base = origGetSystemPrompt();

          if (self.looksLikeSourceCode(self.lastUserPrompt)) {
            return base;
          }

          if (self.hasActiveSessionImage(ai)) {
            base = base.replace(/"tool"\s*:\s*"editAiImage"/gi, '"tool":"editAttachedImage"');
            base +=
              '\n[أمر تنفيذي لتعديل الصورة المرفقة]: توجد صورة نشطة في المحادثة. إذا طلب المستخدم تعديلها (تغيير الخلفية، الملابس، الإضاءة، الأسلوب، حذف/إضافة عنصر، تحسين، فلتر، تدوير، أو كتابة نص)، يُمنع استخدام generateAiImage أو الاعتذار، وأخرج الوسم التالي فوراً:\n' +
              '[[WORKSPACE_ACTION:{"tool":"editAttachedImage","params":{"editPrompt":"وصف التعديل المطلوب بدقة بالإنجليزية","filter":"none","rotate":0,"flipH":false,"flipV":false,"overlayText":"","textColor":"#ffffff","textPos":"bottom"}}]]';
          }

          if (self.hasActiveSessionVideo(ai)) {
            base +=
              '\n[أمر تنفيذي لتعديل الفيديو المرفق]: يوجد فيديو نشط في المحادثة. إذا طلب المستخدم تعديله (تغيير الخلفية، تحويله لكرتون/أنمي/سينمائي، تحسين الجودة، فلتر، أو كتابة نص عربي عليه)، يُمنع استخدام generateAiVideo أو البحث في يوتيوب أو الاعتذار، وأخرج الوسم التالي فوراً:\n' +
              '[[WORKSPACE_ACTION:{"tool":"editAttachedVideo","params":{"editPrompt":"وصف التعديل المطلوب على الفيديو بدقة بالإنجليزية","filter":"none","flipH":false,"flipV":false,"overlayText":"","textColor":"#ffffff"}}]]';
          }

          return base;
        };

        // المسار المباشر: توجيه تعديلات الصور والفيديوهات المرفقة فوراً إلى Cloudflare Worker دون المرور على Gemini النصي
        const origDetectAiMedia = ai.detectAiMediaGenerationRequest.bind(ai);
        ai.detectAiMediaGenerationRequest = function (text, hasImageAttachment = false, ...args) {
          if (self.looksLikeSourceCode(text)) {
            return null;
          }
          const clean = String(text || "").trim();
          const hasImg = Boolean(hasImageAttachment) || self.hasActiveSessionImage(ai);
          const hasVid = Boolean(ai.pendingAttachment?.type === "video") || self.hasActiveSessionVideo(ai);

          if (hasImg && self.isImageEditIntent(clean)) {
            return {
              type: "image",
              isEdit: true,
              prompt: clean
            };
          }

          if (hasVid && self.isVideoEditIntent(clean)) {
            return {
              type: "video",
              isEdit: true,
              prompt: clean
            };
          }

          return origDetectAiMedia(text, hasImageAttachment, ...args);
        };

        if (typeof ai.detectDirectMediaRequest === "function") {
          const origDetectDirectMedia = ai.detectDirectMediaRequest.bind(ai);
          ai.detectDirectMediaRequest = function (text, ...args) {
            if (
              self.looksLikeSourceCode(text) ||
              (self.isImageEditIntent(text) && self.hasActiveSessionImage(ai)) ||
              (self.isVideoEditIntent(text) && self.hasActiveSessionVideo(ai))
            ) {
              return null;
            }
            return origDetectDirectMedia(text, ...args);
          };
        }

        const origIsRealTimeQuery = ai.isRealTimeQuery.bind(ai);
        ai.isRealTimeQuery = function (text, session, ...args) {
          if (
            self.looksLikeSourceCode(text) ||
            (self.isImageEditIntent(text) && self.hasActiveSessionImage(ai)) ||
            (self.isVideoEditIntent(text) && self.hasActiveSessionVideo(ai))
          ) {
            return false;
          }
          return origIsRealTimeQuery(text, session, ...args);
        };

        const origSendMessage = ai.sendMessage.bind(ai);
        ai.sendMessage = async function (rawText, options = {}) {
          self.lastUserPrompt = String(rawText || "").trim();
          const liveAtt = options?.liveAttachment || null;
          const pendingAtt = ai.pendingAttachment || null;
          let capturedTurnImgUrl = "";
          let capturedTurnVidUrl = "";

          if (liveAtt?.type === "image" && liveAtt.data) {
            capturedTurnImgUrl = liveAtt.data.startsWith("data:")
              ? liveAtt.data
              : `data:${liveAtt.mimeType || "image/jpeg"};base64,${liveAtt.data}`;
            self.pendingUploadDataUrl = "";
          } else if (pendingAtt?.type === "image") {
            if (self.pendingUploadDataUrl) {
              capturedTurnImgUrl = self.pendingUploadDataUrl;
            } else if (pendingAtt.data) {
              capturedTurnImgUrl = pendingAtt.data.startsWith("data:")
                ? pendingAtt.data
                : `data:${pendingAtt.mimeType || "image/jpeg"};base64,${pendingAtt.data}`;
            }
            self.pendingUploadDataUrl = "";
          } else if (pendingAtt?.type === "video") {
            capturedTurnVidUrl = self.pendingVideoUrl || pendingAtt.previewUrl || "";
            self.pendingVideoUrl = "";
          }

          self.activeTurnImageUrl = capturedTurnImgUrl;
          self.activeTurnVideoUrl = capturedTurnVidUrl;

          if (capturedTurnImgUrl && ai.activeSessionId) {
            self.setBoundedCache(self.sessionImageCache, ai.activeSessionId, capturedTurnImgUrl);
          }
          if (capturedTurnVidUrl && ai.activeSessionId) {
            self.setBoundedCache(self.sessionVideoCache, ai.activeSessionId, capturedTurnVidUrl);
          }

          try {
            return await origSendMessage(rawText, options);
          } finally {
            const finalImg = self.activeTurnImageUrl || capturedTurnImgUrl;
            if (finalImg && ai.activeSessionId) {
              self.setBoundedCache(self.sessionImageCache, ai.activeSessionId, finalImg);
            }
            const finalVid = self.activeTurnVideoUrl || capturedTurnVidUrl;
            if (finalVid && ai.activeSessionId) {
              self.setBoundedCache(self.sessionVideoCache, ai.activeSessionId, finalVid);
            }
            self.activeTurnImageUrl = "";
            self.activeTurnVideoUrl = "";
          }
        };

        const origProcessDirectives = ai.processWorkspaceDirectives.bind(ai);
        ai.processWorkspaceDirectives = async function (rawReply, userSentCode = false, ...args) {
          const isCodeTurn = Boolean(userSentCode) || self.looksLikeSourceCode(self.lastUserPrompt);
          if (isCodeTurn) {
            return await origProcessDirectives(rawReply, true, ...args);
          }

          const replyOutsideCode =
            typeof rawReply === "string" ? self.stripFencedCodeBlocks(rawReply) : "";

          const hasImageEditTool =
            typeof replyOutsideCode === "string" &&
            /"tool"\s*:\s*"(?:editAttachedImage|edit_attached_image|editAiImage|edit_ai_image|editImage|edit_image)"/i.test(replyOutsideCode);

          const hasVideoEditTool =
            typeof replyOutsideCode === "string" &&
            /"tool"\s*:\s*"(?:editAttachedVideo|edit_attached_video|editVideo|edit_video)"/i.test(replyOutsideCode);

          const modelMistakenlyCalledGenImg =
            typeof replyOutsideCode === "string" &&
            /"tool"\s*:\s*"(?:generateAiImage|generate_ai_image|generateImage)"/i.test(replyOutsideCode) &&
            self.hasActiveSessionImage(ai) &&
            self.isImageEditIntent(self.lastUserPrompt);

          const modelMistakenlyCalledGenVid =
            typeof replyOutsideCode === "string" &&
            /"tool"\s*:\s*"(?:generateAiVideo|generate_ai_video|generateVideo)"/i.test(replyOutsideCode) &&
            self.hasActiveSessionVideo(ai) &&
            self.isVideoEditIntent(self.lastUserPrompt);

          const modelForgotDirectiveOnImgEdit =
            typeof replyOutsideCode === "string" &&
            !replyOutsideCode.includes("WORKSPACE_ACTION") &&
            self.hasActiveSessionImage(ai) &&
            self.isImageEditIntent(self.lastUserPrompt);

          const modelForgotDirectiveOnVidEdit =
            typeof replyOutsideCode === "string" &&
            !replyOutsideCode.includes("WORKSPACE_ACTION") &&
            self.hasActiveSessionVideo(ai) &&
            self.isVideoEditIntent(self.lastUserPrompt);

          const isVideoMode =
            hasVideoEditTool || modelMistakenlyCalledGenVid || modelForgotDirectiveOnVidEdit;
          const isImageMode =
            !isVideoMode &&
            (hasImageEditTool || modelMistakenlyCalledGenImg || modelForgotDirectiveOnImgEdit);

          if (isVideoMode || isImageMode) {
            const marker = "[[WORKSPACE_ACTION:";
            let startIdx = replyOutsideCode.indexOf(marker) !== -1 ? rawReply.lastIndexOf(marker) : -1;
            let searchFrom = startIdx !== -1 ? startIdx + marker.length : 0;

            if (startIdx === -1) {
              const rawJsonMatch = replyOutsideCode.match(/\{\s*"tool"\s*:\s*"[^"]+"/);
              if (rawJsonMatch) {
                startIdx = rawReply.lastIndexOf(rawJsonMatch[0]);
                searchFrom = startIdx;
              }
            }

            const jsonStart = startIdx !== -1 ? rawReply.indexOf("{", searchFrom) : -1;
            let jsonEnd = -1;
            let depth = 0;
            let inString = false;
            let escapeNext = false;

            if (jsonStart !== -1) {
              for (let i = jsonStart; i < rawReply.length; i++) {
                const ch = rawReply[i];
                if (escapeNext) { escapeNext = false; continue; }
                if (ch === "\\") { escapeNext = true; continue; }
                if (ch === '"') { inString = !inString; continue; }
                if (!inString) {
                  if (ch === "{") depth++;
                  else if (ch === "}") {
                    depth--;
                    if (depth === 0) { jsonEnd = i; break; }
                  }
                }
              }
            }

            let endIdx = rawReply.length;
            if (jsonEnd !== -1) {
              const afterJson = rawReply.slice(jsonEnd + 1);
              const closeBrackets = afterJson.match(/^\s*\]\]/);
              const closeFence = afterJson.match(/^\s*```/);
              if (closeBrackets) endIdx = jsonEnd + 1 + closeBrackets[0].length;
              else if (closeFence) endIdx = jsonEnd + 1 + closeFence[0].length;
              else endIdx = jsonEnd + 1;
            }

            let cleanText =
              startIdx !== -1
                ? (rawReply.slice(0, startIdx) + rawReply.slice(endIdx))
                    .replace(/```(?:json)?\s*```/gi, "")
                    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
                    .trim()
                : "";

            let params = {};
            if (jsonStart !== -1 && jsonEnd !== -1) {
              try {
                const rawJson = rawReply.slice(jsonStart, jsonEnd + 1);
                const sanitized =
                  typeof ai.sanitizeJsonString === "function" ? ai.sanitizeJsonString(rawJson) : rawJson;
                const parsed = JSON.parse(sanitized);
                params = parsed?.params || {};
              } catch (_) {}
            }

            if ((modelMistakenlyCalledGenImg || modelMistakenlyCalledGenVid) && params.prompt && !params.editPrompt) {
              params.editPrompt = params.prompt;
            }

            if (!params.editPrompt && !params.overlayText && !params.rotate && !params.flipH && !params.flipV) {
              params.editPrompt = self.lastUserPrompt;
            }

            const res = isVideoMode
              ? await self.executeVideoEditTool(params, ai)
              : await self.executeEditTool(params, ai);

            const formatted = ai.formatWorkspaceResult(res);
            return (cleanText ? `${cleanText}\n\n${formatted}` : formatted).trim();
          }

          return await origProcessDirectives(rawReply, userSentCode, ...args);
        };

        const origStartNewChat = ai.startNewChat.bind(ai);
        ai.startNewChat = function () {
          self.pendingUploadDataUrl = "";
          self.activeTurnImageUrl = "";
          self.pendingVideoUrl = "";
          self.activeTurnVideoUrl = "";
          self.lastUserPrompt = "";
          return origStartNewChat();
        };

        const origOpenChatSession = ai.openChatSession.bind(ai);
        ai.openChatSession = function (sessionId) {
          self.pendingUploadDataUrl = "";
          self.activeTurnImageUrl = "";
          self.pendingVideoUrl = "";
          self.activeTurnVideoUrl = "";
          return origOpenChatSession(sessionId);
        };

        const origDeleteChatSession = ai.deleteChatSession.bind(ai);
        ai.deleteChatSession = async function (sessionId) {
          self.sessionImageCache.delete(sessionId);
          self.sessionVideoCache.delete(sessionId);
          return await origDeleteChatSession(sessionId);
        };
      };

      if (window.KaramAI) {
        patchInstance(window.KaramAI);
      } else {
        document.addEventListener("DOMContentLoaded", () => {
          setTimeout(() => {
            if (window.KaramAI) patchInstance(window.KaramAI);
          }, 0);
        });
        const pollTimer = setInterval(() => {
          if (window.KaramAI) {
            patchInstance(window.KaramAI);
            clearInterval(pollTimer);
          }
        }, 120);
        setTimeout(() => clearInterval(pollTimer), 12000);
      }
    }
  }

  const studioInstance = new KaramAiMediaStudioEngine();
  window.KaramImageStudio = studioInstance;
  window.KaramMediaStudio = studioInstance;
})();
