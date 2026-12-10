/**
 * karam-image-studio.js
 * الذراع التنفيذي الذكي لتعديل الصور وتغيير الخلفيات وتحويل الصور إلى تصاميم وفيديوهات
 * متوافق 100% مع ai-engine.js و الرمز.gs و Cloednew.js دون تعديل أي ملف خارجي
 */

(function () {
  "use strict";

  if (window.KaramImageStudio) return;

  const FALLBACK_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

  const FILTER_PRESETS = {
    none: { b: 100, c: 100, s: 100, extra: "" },
    studio: { b: 106, c: 111, s: 106, extra: "" },
    vivid: { b: 103, c: 115, s: 134, extra: "" },
    golden: { b: 104, c: 108, s: 120, extra: "sepia(0.2)" },
    cinematic: { b: 97, c: 118, s: 110, extra: "contrast(1.04)" },
    noir: { b: 102, c: 128, s: 0, extra: "grayscale(1)" },
    warm: { b: 104, c: 106, s: 115, extra: "sepia(0.14)" },
    cool: { b: 101, c: 108, s: 105, extra: "hue-rotate(-8deg)" },
    hdr: { b: 105, c: 122, s: 124, extra: "" }
  };

  class KaramAiImageEngine {
    constructor() {
      this.sessionImageCache = new Map();
      this.pendingUploadDataUrl = "";
      this.activeTurnImageUrl = "";
      this.lastUserPrompt = "";

      this.bindFileCapture();
      this.attachToAssistant();
    }

    getWorkerUrl() {
      return (window.KaramAI?.mediaWorkerUrl || FALLBACK_WORKER_URL).trim();
    }

    setCachedSessionImage(sid, url) {
      if (!sid || !url) return;
      if (this.sessionImageCache.has(sid)) {
        this.sessionImageCache.delete(sid);
      } else if (this.sessionImageCache.size >= 8) {
        const oldestKey = this.sessionImageCache.keys().next().value;
        this.sessionImageCache.delete(oldestKey);
      }
      this.sessionImageCache.set(sid, url);
    }

    // ================= 1. التقاط الصورة الأصلية بأعلى جودة قبل التصغير =================
    bindFileCapture() {
      const captureFromInput = (e) => {
        const file = e.target?.files?.[0];
        if (!file || !file.type?.startsWith("image/")) {
          this.pendingUploadDataUrl = "";
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string" && reader.result.startsWith("data:image/")) {
            this.pendingUploadDataUrl = reader.result;
          }
        };
        reader.readAsDataURL(file);
      };

      const attachListeners = () => {
        ["camera-input", "image-input", "file-input"].forEach((id) => {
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
          });
        }
      };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", attachListeners);
      } else {
        attachListeners();
      }
    }

    // ================= 2. استخراج أحدث صورة نشطة في الجلسة =================
    resolveTargetImageDataUrl(aiInstance) {
      const ai = aiInstance || window.KaramAI;
      if (!ai) return this.activeTurnImageUrl || this.pendingUploadDataUrl || "";

      const session = ai.getActiveSession?.();
      const sid = session?.id || ai.activeSessionId || "";

      if (this.activeTurnImageUrl) {
        if (sid) this.setCachedSessionImage(sid, this.activeTurnImageUrl);
        return this.activeTurnImageUrl;
      }

      if (this.pendingUploadDataUrl) {
        if (sid) this.setCachedSessionImage(sid, this.pendingUploadDataUrl);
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
        if (sid) this.setCachedSessionImage(sid, url);
        return url;
      }

      if (ai.lastImageBase64) {
        const url = ai.lastImageBase64.startsWith("data:")
          ? ai.lastImageBase64
          : `data:image/jpeg;base64,${ai.lastImageBase64}`;
        if (sid) this.setCachedSessionImage(sid, url);
        return url;
      }

      const msgs = Array.isArray(session?.messages) ? [...session.messages].reverse() : [];
      for (const m of msgs) {
        if (m.imageUrl && m.imageUrl.startsWith("data:image/")) {
          if (sid) this.setCachedSessionImage(sid, m.imageUrl);
          return m.imageUrl;
        }
        if (typeof m.text === "string") {
          const mdImg = m.text.match(/!\[[^\]]*\]\((data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/);
          if (mdImg && mdImg[1]) {
            if (sid) this.setCachedSessionImage(sid, mdImg[1]);
            return mdImg[1];
          }
        }
      }

      return "";
    }

    hasActiveSessionImage(aiInstance) {
      return Boolean(this.resolveTargetImageDataUrl(aiInstance));
    }

    // ================= 3. تصنيف نوايا المستخدم بدقة دون تقييد النموذج =================
    isCodeOrTechnicalQuery(text) {
      return /(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|\bapi\b|\bgs\b|\bjs\b|\bhtml\b|github|worker|وركر)/i.test(
        String(text || "")
      );
    }

    isExplicitYouTubeQuery(text) {
      return /(?:يوتيوب|اليوتيوب|youtube|أغنية|اغنية|أغاني|اغاني|شغل\s+لي|اسمع)/i.test(String(text || ""));
    }

    isExplicitBrandNewMediaRequest(text) {
      const clean = String(text || "").trim();
      return /(?:صورة\s+جديدة|صوره\s+جديده|فيديو\s+جديد|ارسم\s+لي\s+صورة\s+جديدة|تخيل\s+صورة\s+جديدة)/i.test(clean);
    }

    isExplicitCropRequest(text) {
      return /(?:قص|اقطع|مقاس|أبعاد|ابعاد|مربع|ستوري|عرضي|طولي|1:1|4:5|16:9|9:16|3:4|4:3|crop|aspect|ratio)/i.test(
        String(text || "")
      );
    }

    referencesExistingImage(text) {
      return /(?:الصورة|الصوره|صورتي|عليها|فوقها|فيها|لها|منها|خلفيتها|الخلفية|الخلفيه|خلفية|خلفيه|جودتها|الجودة|الجوده|إضاءتها|اضاءتها|ألوانها|الوانها|قصها|تدويرها|قلبها|عدلها|عدلي|حولها|حوّلها|اعملها|اجعلها|خليها|خلّيها|ملابسي|شكلي|this\s+image|this\s+photo|attached)/i.test(
        String(text || "")
      );
    }

    isQuestionOnlyAboutImage(text) {
      const clean = String(text || "").trim();
      if (!clean) return false;

      const hasActionVerb =
        /(?:عدل|عدّل|تعديل|غير|غيّر|بدل|بدّل|شيل|أزل|ازل|احذف|امسح|فرغ|عزل|اعزل|ضباب|بلور|حسن|حسّن|نقي|وضح|فلتر|قص|اقطع|دور|دوّر|اقلب|اكتب|أضف|اضف|حط|حول|حوّل|صمم|انمي|أنمي|كرتون|فيديو|حرك|حرّك|اعملها|اجعلها|خليها|خلّيها|edit|remove|change|replace|blur|enhance|filter|crop|rotate|flip|write|add|convert|animate|video)/i.test(
          clean
        );
      if (hasActionVerb) return false;

      return /^(?:ما|ماذا|من|أين|اين|متى|كيف|لماذا|ليه|هل|كم|ايه|إيه|شو|شنو|اشرح|وضح\s+لي|صف|اوصف|اقرأ|اقرا|استخرج|لخص|ترجم|حلل|ما\s*رأيك|ما\s*رايك|ايه\s+اللي|إيه\s+اللي|what|who|where|when|how|why|explain|describe|read|extract|analyze|translate)\b/i.test(
        clean
      );
    }

    isImageToVideoIntent(text) {
      const clean = String(text || "").trim();
      if (!clean || this.isCodeOrTechnicalQuery(clean) || this.isExplicitYouTubeQuery(clean)) return false;
      return /(?:فيديو|مقطع|حرك|حرّك|تحريك|انيميشن|أنيميشن|ستوري\s*بورد|اعملها\s+فيديو|حولها\s+لفيديو|صمم\s+فيديو|video|animate|motion)/i.test(
        clean
      );
    }

    isSceneOrStyleReimagineIntent(text) {
      const clean = String(text || "").trim();
      if (!clean || this.isCodeOrTechnicalQuery(clean)) return false;

      const hasBgChange =
        /(?:خلفي[ةه]|خلفيتها|الخلفي[ةه]|حطني\s+في|خليها\s+في|خلّيها\s+في|اجعلها\s+في|مكان|شاطئ|بحر|قمر|فضاء|نجوم|مكتب|غابة|طبيعة|صحراء|استوديو|مدينة|background|scenery)/i.test(
          clean
        ) && !/(?:عزل|ضباب|بلور|blur)/i.test(clean);

      const hasStyleOrOutfitChange =
        /(?:انمي|أنمي|كرتون|كاريكاتير|رسم\s*زيتي|بيكسار|ثلاثي\s*الابعاد|ثلاثي\s*الأبعاد|\b3d\b|بوستر|إعلان|اعلان|غلاف|لوجو|شعار|سايبربانك|خيال|ملابس|بدلة|بدله|زي\s+فرعوني|البس|ألبس|حولها\s+(?:إلى|الى|لـ|ل)|حوّلها\s+(?:إلى|الى|لـ|ل)|حولني|حوّلني|anime|cartoon|pixar|oil\s*painting|poster|reimagine|redesign|outfit|suit)/i.test(
          clean
        );

      return hasBgChange || hasStyleOrOutfitChange;
    }

    isImageEditIntent(text) {
      const clean = String(text || "").trim();
      if (!clean || this.isCodeOrTechnicalQuery(clean)) return false;
      if (this.isExplicitBrandNewMediaRequest(clean)) return false;
      if (this.isQuestionOnlyAboutImage(clean)) return false;

      const hasCurrentTurnImage = Boolean(this.activeTurnImageUrl || this.pendingUploadDataUrl);
      const targetsSessionImage = hasCurrentTurnImage || this.referencesExistingImage(clean);

      if ((this.isImageToVideoIntent(clean) || this.isSceneOrStyleReimagineIntent(clean)) && targetsSessionImage) {
        return true;
      }

      return (
        targetsSessionImage &&
        /(?:الصورة|الصوره|صورتي|عليها|فوقها|فيها|جودتها|الجودة|الجوده|إضاءتها|اضاءتها|الإضاءة|الاضاءة|ألوانها|الوانها|الألوان|الالوان|قصها|تدويرها|قلبها|تعديل|عدلها|عدلي|فلتر|عزل|ضباب|بلور|نقي|وضح|حسن|حسّن|اقلب|دور|دوّر|ابيض\s*واسود|أبيض\s*وأسود|(?:اكتب|أضف|اضف|حط)\s+(?:عليها|فوقها|على|فوق|اسم|كلمة|عبارة|نص))/i.test(
          clean
        )
      );
    }

    // ================= 4. محلل احتياطي ذكي عند نسيان النموذج لوسم التنفيذ =================
    inferFallbackEditsFromText(userText) {
      const t = String(userText || "").trim();
      const edits = {};

      if (/(?:حسن|حسّن|جودة|جوده|وضح|نقي|اضاءة|إضاءة|enhance)/i.test(t)) {
        edits.enhance = true;
      }

      if (/(?:عزل|ضباب|بلور|blur)/i.test(t)) {
        edits.bgBlur = 18;
      }

      if (/ابيض\s*واسود|أبيض\s*وأسود|noir/i.test(t)) edits.filter = "noir";
      else if (/ذهبي|دافئ|golden/i.test(t)) edits.filter = "golden";
      else if (/سينمائي|cinematic/i.test(t)) edits.filter = "cinematic";
      else if (/استوديو|studio/i.test(t)) edits.filter = "studio";
      else if (/vivid|زاهي|مشبع/i.test(t)) edits.filter = "vivid";
      else if (/hdr|اتش\s*دي/i.test(t)) edits.filter = "hdr";

      const rotMatch = t.match(/(?:دور|دوّر|لف|تدوير)\S*\s*(90|180|270)/);
      if (rotMatch) edits.rotate = Number(rotMatch[1]);
      if (/اقلب\s*افقي|أفقي/i.test(t)) edits.flipH = true;
      if (/اقلب\s*عمودي|رأسي/i.test(t)) edits.flipV = true;

      const textMatch = t.match(
        /(?:اكتب|أضف|اضف|حط)\s+(?:عليها|فوقها|فيها|على\s+الصور[ةه]|فوق\s+الصور[ةه]|على|فوق)?\s*[:«"']?\s*([^\n،.؟!«»"']+)/i
      );
      if (textMatch && textMatch[1]) {
        edits.overlayText = textMatch[1]
          .replace(/^(?:اسم|كلمة|عبارة|نص)\s+/i, "")
          .replace(/\s*(?:بالعربي|بالعربية|بلعربي|بخط\s+\S+)\s*$/i, "")
          .trim();
      }

      if (this.isExplicitCropRequest(t)) {
        const asp = t.match(/\b(1:1|4:5|16:9|9:16|3:4|4:3)\b/);
        if (asp) edits.aspect = asp[1];
        else if (/مربع/i.test(t)) edits.aspect = "1:1";
        else if (/ستوري/i.test(t)) edits.aspect = "9:16";
      }

      if (Object.keys(edits).length === 0) {
        edits.enhance = true;
      }
      return edits;
    }

    // ================= 5. تحسين الجودة والحدة والإضاءة مع الحفاظ الكامل على الملامح =================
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
        let acc = 0;
        let minLum = 0;
        let maxLum = 255;

        for (let i = 0; i < 256; i++) {
          acc += hist[i];
          if (acc >= lowCut) {
            minLum = i;
            break;
          }
        }
        acc = 0;
        for (let i = 0; i < 256; i++) {
          acc += hist[i];
          if (acc >= highCut) {
            maxLum = i;
            break;
          }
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

      const src = new Uint8ClampedArray(data);
      const sharpAmt = Math.min(0.45, 0.28 * strength);
      const centerWeight = 1 + 4 * sharpAmt;
      const sideWeight = -sharpAmt;

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;
          if (src[idx + 3] < 20) continue;

          const top = ((y - 1) * w + x) * 4;
          const bot = ((y + 1) * w + x) * 4;
          const left = (y * w + (x - 1)) * 4;
          const right = (y * w + (x + 1)) * 4;

          for (let c = 0; c < 3; c++) {
            const val =
              src[idx + c] * centerWeight +
              (src[top + c] + src[bot + c] + src[left + c] + src[right + c]) * sideWeight;
            data[idx + c] = Math.max(0, Math.min(255, Math.round(val)));
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }

    // ================= 6. تحميل الصورة بأمان على WebView والمتصفحات =================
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

    // ================= 7. استدعاء Cloednew.js لتوليد صورة أو مشهد جديد =================
    async callWorkerImageGeneration(promptText, targetW = 768, targetH = 768, fallbackPrompt = "") {
      const rawPrompt = String(promptText || "").trim();
      if (!rawPrompt) return null;

      const workerUrl = this.getWorkerUrl();
      const attemptPrompts = fallbackPrompt ? [rawPrompt, fallbackPrompt] : [rawPrompt];

      for (const promptToSend of attemptPrompts) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 60000);

        try {
          const res = await fetch(workerUrl, {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "image",
              prompt: promptToSend,
              width: Math.min(1024, Math.max(512, targetW)),
              height: Math.min(1024, Math.max(512, targetH))
            })
          });
          clearTimeout(timer);

          if (!res.ok) continue;
          const data = await res.json();
          if (data?.ok === false) continue;

          const first = Array.isArray(data?.images) && data.images[0] ? data.images[0] : data;
          const dataUrl =
            typeof first === "string"
              ? first
              : first.dataUrl ||
                first.imageUrl ||
                (first.imageBase64 ? `data:${first.mimeType || "image/jpeg"};base64,${first.imageBase64}` : "");

          if (!dataUrl) continue;

          const loadedImg = await this.loadSafeImage(dataUrl);
          if (loadedImg) {
            const overlayText = String(
              first?.overlayText || first?.arabicText || data?.overlayText || data?.arabicText || ""
            ).trim();
            return { img: loadedImg, dataUrl, overlayText };
          }
        } catch (_) {
          clearTimeout(timer);
        }
      }

      return null;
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

    renderCaptionOnCanvas(oCtx, width, height, caption, textPos = "bottom", textColor = "#ffffff", textBg = true) {
      const cleanCaption = String(caption || "").trim();
      if (!cleanCaption) return;

      const isAr = /[\u0600-\u06FF]/.test(cleanCaption);
      const fontSize = Math.max(26, Math.round(width * 0.052));
      oCtx.save();
      oCtx.direction = isAr ? "rtl" : "ltr";
      oCtx.textAlign = "center";
      oCtx.textBaseline = "middle";
      oCtx.font = isAr
        ? `800 ${fontSize}px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif`
        : `800 ${fontSize}px "Poppins", "Segoe UI", Arial, sans-serif`;

      const lines = this.wrapOverlayLines(oCtx, cleanCaption, width * 0.84);
      const lineHeight = Math.round(fontSize * 1.38);
      const totalTextH = lines.length * lineHeight;
      const tx = width * 0.5;
      const baseCenterY =
        textPos === "top"
          ? totalTextH * 0.5 + fontSize * 0.9
          : textPos === "center"
            ? height * 0.5
            : height - totalTextH * 0.5 - fontSize * 0.9;

      if (textBg !== false) {
        let maxLineW = 0;
        for (const ln of lines) {
          maxLineW = Math.max(maxLineW, oCtx.measureText(ln).width);
        }
        const boxW = Math.min(width * 0.92, maxLineW + fontSize * 0.95);
        const boxH = totalTextH + fontSize * 0.55;
        oCtx.fillStyle = "rgba(6, 10, 19, 0.74)";
        oCtx.beginPath();
        this.drawRoundedRect(oCtx, tx - boxW / 2, baseCenterY - boxH / 2, boxW, boxH, 14);
        oCtx.fill();
      }

      oCtx.lineJoin = "round";
      oCtx.lineWidth = Math.max(3, Math.round(fontSize * 0.1));
      oCtx.strokeStyle = "rgba(0, 0, 0, 0.92)";
      oCtx.fillStyle = textColor || "#ffffff";

      const firstLineY = baseCenterY - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((ln, idx) => {
        const ly = firstLineY + idx * lineHeight;
        oCtx.strokeText(ln, tx, ly, width * 0.88);
        oCtx.fillText(ln, tx, ly, width * 0.88);
      });

      oCtx.restore();
    }

    // ================= 8. تطبيق عزل ضبابي بورتريه ناعم دون أي تشويه للوجوه =================
    applyPortraitBokehBlur(oCtx, sourceCanvas, blurPx = 16) {
      const w = sourceCanvas.width;
      const h = sourceCanvas.height;

      // طبقة خلفية مموهة بالكامل
      const blurLayer = document.createElement("canvas");
      blurLayer.width = w;
      blurLayer.height = h;
      const bCtx = blurLayer.getContext("2d");
      try {
        bCtx.filter = `blur(${Math.max(8, Number(blurPx) || 16)}px)`;
      } catch (_) {}
      bCtx.drawImage(sourceCanvas, -16, -16, w + 32, h + 32);

      // قناع تدرج دائري يجعل المركز حاداً والأطراف مموهة بنعومة
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mCtx = maskCanvas.getContext("2d");
      const cx = w * 0.5;
      const cy = h * 0.48;
      const innerR = Math.min(w, h) * 0.28;
      const outerR = Math.max(w, h) * 0.62;

      const grad = mCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.55, "rgba(0,0,0,0.45)");
      grad.addColorStop(1, "rgba(0,0,0,1)");
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, w, h);

      bCtx.globalCompositeOperation = "destination-in";
      bCtx.filter = "none";
      bCtx.drawImage(maskCanvas, 0, 0);

      oCtx.drawImage(blurLayer, 0, 0);
    }

    // ================= 9. تنفيذ التعديلات المباشرة الآمنة على الصورة الأصلية =================
    async applyAiEdits(sourceDataUrl, edits = {}) {
      if (!sourceDataUrl) return "";

      try {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise((r) => setTimeout(r, 400))
          ]);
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

      // 1) القص (فقط عند طلبه صراحة)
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

      // 2) التدوير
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

      // 3) القلب الأفقي أو العمودي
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

      // 4) تحسين الجودة والحدة والإضاءة
      if (edits.enhance) {
        this.enhanceImagePixels(work, 0.85);
      }

      // 5) تطبيق الفلاتر اللونية
      const out = document.createElement("canvas");
      out.width = work.width;
      out.height = work.height;
      const oCtx = out.getContext("2d");

      const preset = FILTER_PRESETS[edits.filter] || FILTER_PRESETS.none;
      const b = Number(edits.brightness) || (edits.enhance ? 104 : preset.b);
      const c = Number(edits.contrast) || (edits.enhance ? 108 : preset.c);
      const s = Number(edits.saturation) || (edits.enhance ? 110 : preset.s);
      const extraFilter = preset.extra;

      oCtx.save();
      try {
        oCtx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) ${extraFilter}`.trim();
      } catch (_) {}
      oCtx.drawImage(work, 0, 0);
      oCtx.restore();

      // 6) عزل ضبابي بورتريه آمن
      if (edits.bgBlur) {
        this.applyPortraitBokehBlur(oCtx, out, Number(edits.bgBlur) || 16);
      }

      // 7) كتابة النص العربي أو الإنجليزي
      if (edits.overlayText) {
        this.renderCaptionOnCanvas(
          oCtx,
          out.width,
          out.height,
          edits.overlayText,
          edits.textPos || "bottom",
          edits.textColor || "#ffffff",
          edits.textBg !== false
        );
      }

      return out.toDataURL("image/jpeg", 0.94);
    }

    // ================= 10. إعادة تصميم الصورة / تغيير الخلفية أو الأسلوب عبر رؤية Gemini + Cloednew.js =================
    async executeReimagineTool(params = {}, aiInstance = null) {
      const ai = aiInstance || window.KaramAI;
      const promptDesc = String(params.prompt || params.stylePrompt || this.lastUserPrompt || "").trim();

      if (!promptDesc) {
        return {
          status: "error",
          message: "يرجى توضيح الخلفية أو الأسلوب المطلوب تصميم الصورة به."
        };
      }

      const cleanGenPrompt = `${promptDesc}, photorealistic, high detail, professional studio lighting, no text, no watermark`;
      const workerRes = await this.callWorkerImageGeneration(cleanGenPrompt, 768, 768);

      if (!workerRes?.dataUrl) {
        return {
          status: "error",
          message: "تعذر توليد التصميم الجديد حالياً، يرجى المحاولة مرة أخرى."
        };
      }

      let finalUrl = workerRes.dataUrl;
      const overlayText = String(params.overlayText || workerRes.overlayText || "").trim();

      if (overlayText) {
        if (typeof ai?.overlayTextOnImage === "function") {
          finalUrl = await ai.overlayTextOnImage(finalUrl, overlayText);
        } else {
          finalUrl = await this.applyAiEdits(finalUrl, {
            overlayText,
            textPos: params.textPos || "bottom",
            textColor: params.textColor || "#ffffff"
          });
        }
      }

      this.activeTurnImageUrl = finalUrl;
      const sid = ai?.activeSessionId;
      if (sid) {
        this.setCachedSessionImage(sid, finalUrl);
      }

      return {
        mediaWorkerResult: true,
        mediaType: "image",
        prompt: overlayText || "تصميم بالذكاء الاصطناعي",
        data: { dataUrl: finalUrl }
      };
    }

    // ================= 11. تحويل الصورة المرفقة إلى فيديو متحرك عبر Cloednew.js =================
    async executeImageToVideoTool(params = {}, aiInstance = null) {
      const ai = aiInstance || window.KaramAI;
      const sourceUrl = this.resolveTargetImageDataUrl(ai);
      const scenePrompt = String(params.prompt || params.motionPrompt || this.lastUserPrompt || "").trim();
      const title = String(params.title || "فيديو بالذكاء الاصطناعي").trim();

      if (!scenePrompt && !sourceUrl) {
        return {
          status: "error",
          message: "يرجى إرفاق صورة أو كتابة وصف الفيديو المطلوب."
        };
      }

      const workerUrl = this.getWorkerUrl();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 70000);

      let workerData = null;
      try {
        const res = await fetch(workerUrl, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "video",
            prompt: scenePrompt || "Cinematic dynamic camera movement, high quality, photorealistic",
            title
          })
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          workerData = await res.json();
        }
      } catch (_) {
        clearTimeout(timeoutId);
      }

      const generatedScenes = Array.isArray(workerData?.scenes)
        ? workerData.scenes.filter((s) => Boolean(s?.imageDataUrl))
        : [];

      const customNarrations = [params.narration1, params.narration2, params.narration3];
      const finalScenes = [];

      // المشهد الأول: الصورة الأصلية المرفقة بعد تحسين جودتها
      if (sourceUrl && params.includeOriginal !== false) {
        const enhancedOpeningUrl = await this.applyAiEdits(sourceUrl, { enhance: true });
        if (enhancedOpeningUrl) {
          finalScenes.push({
            sceneNumber: 1,
            narration: String(customNarrations[0] || title).trim(),
            cameraMotion: "zoom-in",
            durationSec: 3.5,
            imageDataUrl: enhancedOpeningUrl
          });
        }
      }

      // المشاهد التالية: مشاهد مولدة متناسقة من Cloednew.js
      generatedScenes.forEach((sc, idx) => {
        finalScenes.push({
          sceneNumber: finalScenes.length + 1,
          narration: String(
            customNarrations[idx + 1] || sc.narration || (idx === 0 ? "تفاصيل مميزة وجودة عالية" : "رؤية إبداعية متكاملة")
          ).trim(),
          cameraMotion: sc.cameraMotion || (idx % 2 === 0 ? "pan-right" : "zoom-out"),
          durationSec: sc.durationSec || 3.5,
          imageDataUrl: sc.imageDataUrl
        });
      });

      // بديل احتياطي سريع من نفس الصورة في حال تعذر السيرفر
      if (finalScenes.length <= 1 && sourceUrl) {
        const f2 = await this.applyAiEdits(sourceUrl, { enhance: true, filter: "vivid" });
        const f3 = await this.applyAiEdits(sourceUrl, { enhance: true, filter: "cinematic" });
        if (finalScenes.length === 0) {
          finalScenes.push({
            sceneNumber: 1,
            narration: String(customNarrations[0] || title).trim(),
            cameraMotion: "zoom-in",
            durationSec: 3.5,
            imageDataUrl: sourceUrl
          });
        }
        if (f2) {
          finalScenes.push({
            sceneNumber: finalScenes.length + 1,
            narration: String(customNarrations[1] || "تفاصيل واضحة وإضاءة احترافية").trim(),
            cameraMotion: "pan-right",
            durationSec: 3.5,
            imageDataUrl: f2
          });
        }
        if (f3) {
          finalScenes.push({
            sceneNumber: finalScenes.length + 1,
            narration: String(customNarrations[2] || "إخراج سينمائي متكامل").trim(),
            cameraMotion: "zoom-out",
            durationSec: 3.5,
            imageDataUrl: f3
          });
        }
      }

      if (finalScenes.length === 0) {
        return {
          status: "error",
          message: workerData?.error?.message || "تعذر إنشاء مشاهد الفيديو حالياً، يرجى المحاولة مرة أخرى."
        };
      }

      return {
        mediaWorkerResult: true,
        mediaType: "video",
        prompt: title,
        data: {
          title,
          scenes: finalScenes
        }
      };
    }

    // ================= 12. تنفيذ أداة التعديل المباشر لصالح ai-engine.js =================
    async executeEditTool(params = {}, aiInstance = null) {
      const ai = aiInstance || window.KaramAI;
      const sourceUrl = this.resolveTargetImageDataUrl(ai);

      if (!sourceUrl) {
        return {
          status: "error",
          message: "يرجى إرفاق الصورة في المحادثة أولاً ثم طلب التعديل المطلوب عليها."
        };
      }

      const editedDataUrl = await this.applyAiEdits(sourceUrl, params);
      if (!editedDataUrl) {
        return {
          status: "error",
          message: "تعذر معالجة الصورة، يرجى المحاولة مرة أخرى."
        };
      }

      this.activeTurnImageUrl = editedDataUrl;
      const sid = ai?.activeSessionId;
      if (sid) {
        this.setCachedSessionImage(sid, editedDataUrl);
      }

      return {
        mediaWorkerResult: true,
        mediaType: "image",
        prompt: params.overlayText || "صورة معدلة بالذكاء الاصطناعي",
        data: { dataUrl: editedDataUrl }
      };
    }

    // ================= 13. استخراج وسوم الأدوات الصادرة من النموذج اللغوي =================
    extractDirectiveFromReply(rawReply, ai) {
      const marker = "[[WORKSPACE_ACTION:";
      let startIdx = rawReply.indexOf(marker);
      let searchFrom = startIdx !== -1 ? startIdx + marker.length : 0;

      if (startIdx === -1) {
        const fencedMatch = rawReply.match(/```(?:json)?\s*\{[\s\S]*?"tool"\s*:\s*"[^"]+"[\s\S]*?(?:```|$)/i);
        if (fencedMatch) {
          startIdx = fencedMatch.index;
          searchFrom = startIdx;
        } else {
          const rawJsonMatch = rawReply.match(/\{[\s\S]*?"tool"\s*:\s*"[^"]+"/);
          if (rawJsonMatch) {
            startIdx = rawJsonMatch.index;
            searchFrom = startIdx;
          }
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
          if (escapeNext) {
            escapeNext = false;
            continue;
          }
          if (ch === "\\") {
            escapeNext = true;
            continue;
          }
          if (ch === '"') {
            inString = !inString;
            continue;
          }
          if (!inString) {
            if (ch === "{") depth++;
            else if (ch === "}") {
              depth--;
              if (depth === 0) {
                jsonEnd = i;
                break;
              }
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
              .replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "")
              .replace(/```(?:json)?\s*```/gi, "")
              .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
              .replace(/\[video\]\([^)]+\)/gi, "")
              .trim()
          : rawReply.trim();

      if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(cleanText)) {
        cleanText = "";
      }

      let toolName = "";
      let params = {};

      if (jsonStart !== -1 && jsonEnd !== -1) {
        try {
          const rawJson = rawReply.slice(jsonStart, jsonEnd + 1);
          const sanitized = typeof ai?.sanitizeJsonString === "function" ? ai.sanitizeJsonString(rawJson) : rawJson;
          const parsed = JSON.parse(sanitized);
          toolName = String(parsed?.tool || "").trim();
          params = parsed?.params || {};
        } catch (_) {}
      } else if (jsonStart !== -1) {
        const snippet = rawReply.slice(jsonStart);
        const tMatch = snippet.match(/"tool"\s*:\s*"([^"]+)"/);
        if (tMatch) toolName = tMatch[1];

        const strKeys = [
          "prompt",
          "motionPrompt",
          "title",
          "filter",
          "aspect",
          "overlayText",
          "textColor",
          "textPos",
          "narration1",
          "narration2",
          "narration3"
        ];
        for (const k of strKeys) {
          const m = snippet.match(new RegExp(`"${k}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
          if (m) params[k] = m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
        }
        if (/"enhance"\s*:\s*true/i.test(snippet)) params.enhance = true;
        if (/"flipH"\s*:\s*true/i.test(snippet)) params.flipH = true;
        if (/"flipV"\s*:\s*true/i.test(snippet)) params.flipV = true;
        if (/"includeOriginal"\s*:\s*false/i.test(snippet)) params.includeOriginal = false;
        const rotM = snippet.match(/"rotate"\s*:\s*(\d+)/);
        if (rotM) params.rotate = Number(rotM[1]);
        const blurM = snippet.match(/"bgBlur"\s*:\s*(\d+)/);
        if (blurM) params.bgBlur = Number(blurM[1]);
      }

      return { cleanText, toolName, params };
    }

    // ================= 14. الربط التلقائي الشامل مع ai-engine.js دون تعديله =================
    attachToAssistant() {
      const self = this;

      const patchInstance = (ai) => {
        if (!ai || ai._kisPatched) return;
        ai._kisPatched = true;

        // 1) حقن تعليمات استوديو الصور والفيديو في برومبت النظام عند وجود صورة نشطة
        if (typeof ai.getWorkspaceSystemPrompt === "function") {
          const origGetSystemPrompt = ai.getWorkspaceSystemPrompt.bind(ai);
          ai.getWorkspaceSystemPrompt = function () {
            const base = origGetSystemPrompt();
            if (!self.hasActiveSessionImage(ai)) {
              return base;
            }

            const imageStudioRules =
              '6) [استوديو الصور والفيديو الذكي - صورة نشطة في الجلسة]: أنت ترى الصورة المرفقة/النشطة في هذه المحادثة بوضوح. حدد نية المستخدم بدقة:\n' +
              '- أولاً: إذا كان المستخدم يسأل سؤالاً عن الصورة أو يطلب وصفها أو تحليلها أو قراءة النص المكتوب بها، أجب نصياً بوضوح دون إخراج أي وسم WORKSPACE_ACTION.\n' +
              '- ثانياً: إذا طلب تعديلاً مباشراً يحافظ على نفس الصورة الأصلية (تحسين الجودة والإضاءة، فلتر لوني، أبيض وأسود، عزل ضبابي للخلفية، تدوير، قلب، قص، أو كتابة نص/اسم عربي أو إنجليزي عليها)، اكتب رداً قصيراً وضع في نهايته:\n' +
              '[[WORKSPACE_ACTION:{"tool":"editAttachedImage","params":{"enhance":false,"filter":"none","bgBlur":0,"rotate":0,"flipH":false,"flipV":false,"overlayText":"","textColor":"#ffffff","textPos":"bottom"}}]]\n' +
              '  * قيم filter المتاحة: "none" | "studio" | "vivid" | "golden" | "cinematic" | "noir" | "warm" | "cool" | "hdr".\n' +
              '  * قيم textPos المتاحة: "top" | "center" | "bottom". لا تضف aspect إلا إذا طلب قص الصورة صراحةً.\n' +
              '- ثالثاً: إذا طلب تغيير الخلفية لمكان أو مشهد جديد (مثل "خلفية قمر" أو "على شاطئ" أو "في مكتب")، أو تغيير الملابس، أو تحويل الصورة لأسلوب فني جديد (أنمي، كرتون 3D، رسم زيتي، بوستر إعلاني)، فأنت ترى الأشخاص/العناصر في الصورة: اكتب في "prompt" وصفاً إنجليزياً غنياً ودقيقاً يحافظ على نفس الأشخاص/العناصر وملامحهم وملابسهم من الصورة المرفقة داخل المشهد أو الخلفية الجديدة المطلوبة، وضع في نهاية ردك:\n' +
              '[[WORKSPACE_ACTION:{"tool":"reimagineAttachedImage","params":{"prompt":"Detailed English description of the exact person(s)/subject from the attached image placed seamlessly in the requested new background/scene/style","overlayText":"","textPos":"bottom"}}]]\n' +
              '- رابعاً: إذا طلب تحويل الصورة إلى فيديو متحرك، اكتب وصفاً إنجليزياً للصورة والحركة المطلوبة في "prompt" وضع في نهاية ردك:\n' +
              '[[WORKSPACE_ACTION:{"tool":"imageToVideo","params":{"title":"عنوان عربي قصير","prompt":"Detailed English visual description of the subject in the attached image and desired cinematic video motion","narration1":"تعليق المشهد الأول","narration2":"تعليق المشهد الثاني","narration3":"تعليق المشهد الثالث","includeOriginal":true}}]]';

            return `${base}\n${imageStudioRules}`;
          };
        }

        // 2) منع اعتراض طلبات التعديل أو تحويل الصورة لفيديو كأنها توليد نصي أعمى
        if (typeof ai.detectAiMediaGenerationRequest === "function") {
          const origDetectAiMedia = ai.detectAiMediaGenerationRequest.bind(ai);
          ai.detectAiMediaGenerationRequest = function (text) {
            if (self.hasActiveSessionImage(ai) && self.isImageEditIntent(text)) {
              return null;
            }
            return origDetectAiMedia(text);
          };
        }

        // 3) منع اعتراض طلبات تعديل الصور كأنها بحث يوتيوب
        if (typeof ai.detectDirectMediaRequest === "function") {
          const origDetectDirectMedia = ai.detectDirectMediaRequest.bind(ai);
          ai.detectDirectMediaRequest = function (text) {
            if (self.hasActiveSessionImage(ai) && self.isImageEditIntent(text) && !self.isExplicitYouTubeQuery(text)) {
              return null;
            }
            return origDetectDirectMedia(text);
          };
        }

        // 4) منع البحث الحي عند طلب تعديل صورة موجودة
        if (typeof ai.isRealTimeQuery === "function") {
          const origIsRealTimeQuery = ai.isRealTimeQuery.bind(ai);
          ai.isRealTimeQuery = function (text, session) {
            if (self.hasActiveSessionImage(ai) && self.isImageEditIntent(text)) {
              return false;
            }
            return origIsRealTimeQuery(text, session);
          };
        }

        // 5) التقاط النسخة عالية الدقة قبل مسح pendingAttachment داخل ai-engine.js
        if (typeof ai.sendMessage === "function") {
          const origSendMessage = ai.sendMessage.bind(ai);
          ai.sendMessage = async function (rawText, options = {}) {
            self.lastUserPrompt = String(rawText || "").trim();
            const liveAtt = options?.liveAttachment || null;
            const pendingAtt = ai.pendingAttachment || null;
            let capturedTurnUrl = "";

            if (liveAtt?.type === "image" && liveAtt.data) {
              capturedTurnUrl = liveAtt.data.startsWith("data:")
                ? liveAtt.data
                : `data:${liveAtt.mimeType || "image/jpeg"};base64,${liveAtt.data}`;
              self.pendingUploadDataUrl = "";
            } else if (pendingAtt?.type === "image") {
              if (self.pendingUploadDataUrl) {
                capturedTurnUrl = self.pendingUploadDataUrl;
              } else if (pendingAtt.data) {
                capturedTurnUrl = pendingAtt.data.startsWith("data:")
                  ? pendingAtt.data
                  : `data:${pendingAtt.mimeType || "image/jpeg"};base64,${pendingAtt.data}`;
              }
              self.pendingUploadDataUrl = "";
            }

            self.activeTurnImageUrl = capturedTurnUrl;
            if (capturedTurnUrl && ai.activeSessionId) {
              self.setCachedSessionImage(ai.activeSessionId, capturedTurnUrl);
            }

            try {
              return await origSendMessage(rawText, options);
            } finally {
              const finalImg = self.activeTurnImageUrl || capturedTurnUrl;
              if (finalImg && ai.activeSessionId) {
                self.setCachedSessionImage(ai.activeSessionId, finalImg);
              }
              self.activeTurnImageUrl = "";
            }
          };
        }

        // 6) تحديث ذاكرة الجلسة تلقائياً عند توليد أي صورة جديدة
        if (typeof ai.generateCloudflareMedia === "function") {
          const origGenerateMedia = ai.generateCloudflareMedia.bind(ai);
          ai.generateCloudflareMedia = async function (type, prompt, options = {}) {
            const res = await origGenerateMedia(type, prompt, options);
            if (type !== "video" && res?.mediaWorkerResult && res?.data) {
              const first = Array.isArray(res.data.images) && res.data.images[0] ? res.data.images[0] : res.data;
              const imgUrl =
                typeof first === "string"
                  ? first
                  : first.dataUrl ||
                    first.imageUrl ||
                    (first.imageBase64 ? `data:${first.mimeType || "image/jpeg"};base64,${first.imageBase64}` : "");
              if (imgUrl && imgUrl.startsWith("data:image/")) {
                self.pendingUploadDataUrl = "";
                if (ai.activeSessionId) {
                  self.setCachedSessionImage(ai.activeSessionId, imgUrl);
                }
              }
            }
            return res;
          };
        }

        // 7) التقاط وتنفيذ أوامر استوديو الصور والفيديو الصادرة من النموذج اللغوي
        if (typeof ai.processWorkspaceDirectives === "function") {
          const origProcessDirectives = ai.processWorkspaceDirectives.bind(ai);
          ai.processWorkspaceDirectives = async function (rawReply) {
            if (typeof rawReply !== "string") {
              return await origProcessDirectives(rawReply);
            }

            const hasStudioTool =
              /"tool"\s*:\s*"(?:editAttachedImage|edit_attached_image|editImage|edit_image|reimagineAttachedImage|reimagine_attached_image|imageToVideo|image_to_video|animateImage|animate_image)"/i.test(
                rawReply
              );

            const hasActiveImg = self.hasActiveSessionImage(ai);
            const isEditTurn = hasActiveImg && self.isImageEditIntent(self.lastUserPrompt);

            const modelCalledStandardGenOnActiveImg =
              isEditTurn &&
              /"tool"\s*:\s*"(?:generateAiImage|generate_ai_image|generateImage|generateAiVideo|generate_ai_video)"/i.test(
                rawReply
              );

            const modelForgotDirectiveOnEdit =
              isEditTurn && !rawReply.includes("WORKSPACE_ACTION") && !/"tool"\s*:/.test(rawReply);

            if (hasStudioTool || modelCalledStandardGenOnActiveImg || modelForgotDirectiveOnEdit) {
              const { cleanText, toolName, params } = self.extractDirectiveFromReply(rawReply, ai);
              const normalizedTool = toolName.toLowerCase();
              let res = null;

              if (
                normalizedTool === "imagetovideo" ||
                normalizedTool === "image_to_video" ||
                normalizedTool === "animateimage" ||
                normalizedTool === "animate_image" ||
                (isEditTurn && self.isImageToVideoIntent(self.lastUserPrompt))
              ) {
                res = await self.executeImageToVideoTool(
                  {
                    title: params.title || "فيديو بالذكاء الاصطناعي",
                    prompt: params.prompt || params.motionPrompt || self.lastUserPrompt,
                    narration1: params.narration1 || "",
                    narration2: params.narration2 || "",
                    narration3: params.narration3 || "",
                    includeOriginal: params.includeOriginal !== false
                  },
                  ai
                );
              } else if (
                normalizedTool === "reimagineattachedimage" ||
                normalizedTool === "reimagine_attached_image" ||
                (isEditTurn && self.isSceneOrStyleReimagineIntent(self.lastUserPrompt))
              ) {
                res = await self.executeReimagineTool(
                  {
                    ...params,
                    prompt: params.prompt || self.lastUserPrompt
                  },
                  ai
                );
              } else {
                const editParams = { ...params };
                if (Object.keys(editParams).length === 0) {
                  Object.assign(editParams, self.inferFallbackEditsFromText(self.lastUserPrompt));
                }
                res = await self.executeEditTool(editParams, ai);
              }

              if (typeof ai.formatWorkspaceResult === "function") {
                const formatted = ai.formatWorkspaceResult(res);
                return (cleanText ? `${cleanText}\n\n${formatted}` : formatted).trim();
              }
              if (res?.status === "error" && res?.message) {
                return (cleanText ? `${cleanText}\n\n${res.message}` : res.message).trim();
              }
              return cleanText;
            }

            return await origProcessDirectives(rawReply);
          };
        }

        // 8) مزامنة الذاكرة عند بدء محادثة جديدة أو فتح محادثة سابقة أو حذفها
        if (typeof ai.startNewChat === "function") {
          const origStartNewChat = ai.startNewChat.bind(ai);
          ai.startNewChat = function () {
            self.pendingUploadDataUrl = "";
            self.activeTurnImageUrl = "";
            self.lastUserPrompt = "";
            return origStartNewChat();
          };
        }

        if (typeof ai.openChatSession === "function") {
          const origOpenChatSession = ai.openChatSession.bind(ai);
          ai.openChatSession = function (sessionId) {
            self.pendingUploadDataUrl = "";
            self.activeTurnImageUrl = "";
            const out = origOpenChatSession(sessionId);
            self.resolveTargetImageDataUrl(ai);
            return out;
          };
        }

        if (typeof ai.deleteChatSession === "function") {
          const origDeleteChatSession = ai.deleteChatSession.bind(ai);
          ai.deleteChatSession = async function (sessionId) {
            self.sessionImageCache.delete(sessionId);
            return await origDeleteChatSession(sessionId);
          };
        }

        // 9) حقن الصورة النشطة في الجلسة داخل طلب النموذج (الرمز.gs) لكي يراها في كل رسالة متتابعة
        if (typeof ai.requestModelWithFallback === "function") {
          const origRequestModel = ai.requestModelWithFallback.bind(ai);
          ai.requestModelWithFallback = async function (primaryModel, systemInstruction, apiContents, signal) {
            try {
              const lastTurn = Array.isArray(apiContents) ? apiContents[apiContents.length - 1] : null;
              const alreadyHasImage = Boolean(lastTurn?.parts?.some((p) => p && p.inlineData));
              const promptTxt = self.lastUserPrompt;
              const needsVisualContext =
                self.hasActiveSessionImage(ai) &&
                !alreadyHasImage &&
                (self.isImageEditIntent(promptTxt) ||
                  self.referencesExistingImage(promptTxt) ||
                  self.isQuestionOnlyAboutImage(promptTxt));

              if (needsVisualContext && lastTurn && Array.isArray(lastTurn.parts)) {
                const activeUrl = self.resolveTargetImageDataUrl(ai);
                const loaded = await self.loadSafeImage(activeUrl);
                if (loaded) {
                  const maxDim = 768;
                  let w = loaded.naturalWidth || loaded.width;
                  let h = loaded.naturalHeight || loaded.height;
                  if (w > maxDim || h > maxDim) {
                    if (w > h) {
                      h = Math.round((h * maxDim) / w);
                      w = maxDim;
                    } else {
                      w = Math.round((w * maxDim) / h);
                      h = maxDim;
                    }
                  }
                  const c = document.createElement("canvas");
                  c.width = w;
                  c.height = h;
                  c.getContext("2d").drawImage(loaded, 0, 0, w, h);
                  const jpegUrl = c.toDataURL("image/jpeg", 0.78);
                  const b64 = jpegUrl.split(",")[1] || "";
                  if (b64) {
                    lastTurn.parts.unshift({
                      inlineData: {
                        mimeType: "image/jpeg",
                        data: b64
                      }
                    });
                  }
                }
              }
            } catch (_) {}

            return await origRequestModel(primaryModel, systemInstruction, apiContents, signal);
          };
        }
      };

      // اعتراض فوري لحظة تعريف window.KaramAI دون أي تأخير
      if (window.KaramAI) {
        patchInstance(window.KaramAI);
      } else {
        let currentAi = window.KaramAI;
        try {
          Object.defineProperty(window, "KaramAI", {
            configurable: true,
            enumerable: true,
            get() {
              return currentAi;
            },
            set(val) {
              currentAi = val;
              if (val) patchInstance(val);
            }
          });
        } catch (_) {}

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
        }, 80);
        setTimeout(() => clearInterval(pollTimer), 15000);
      }
    }
  }

  window.KaramImageStudio = new KaramAiImageEngine();
})();
