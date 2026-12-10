/**
 * karam-image-studio.js
 * الذراع التنفيذي لتعديل الصور عبر أوامر النموذج اللغوي ومولّد الخلفيات (متوافق 100% مع ai-engine.js و Cloednew.js)
 */

(function () {
  "use strict";

  if (window.KaramImageStudio) return;

  const FALLBACK_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

  const FILTER_PRESETS = {
    none: { b: 100, c: 100, s: 100, extra: "" },
    studio: { b: 107, c: 110, s: 105, extra: "" },
    vivid: { b: 103, c: 114, s: 132, extra: "" },
    golden: { b: 104, c: 107, s: 120, extra: "sepia(0.2)" },
    cinematic: { b: 97, c: 116, s: 110, extra: "" },
    noir: { b: 102, c: 126, s: 0, extra: "grayscale(1)" }
  };

  const GRADIENT_PRESETS = {
    royal: ["#0f172a", "#1e3a8a"],
    sunset: ["#f59e0b", "#b91c1c"],
    clean: ["#ffffff", "#e2e8f0"],
    emerald: ["#064e3b", "#10b981"],
    purple: ["#311042", "#7c3aed"]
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

    // ================= التقاط الصورة الأصلية بأعلى جودة قبل التصغير =================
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

    // ================= استخراج أحدث صورة نشطة في الجلسة =================
    resolveTargetImageDataUrl(aiInstance) {
      const ai = aiInstance || window.KaramAI;
      if (!ai) return this.activeTurnImageUrl || this.pendingUploadDataUrl || "";

      const session = ai.getActiveSession?.();
      const sid = session?.id || ai.activeSessionId || "";

      if (this.activeTurnImageUrl) {
        if (sid) this.sessionImageCache.set(sid, this.activeTurnImageUrl);
        return this.activeTurnImageUrl;
      }

      if (this.pendingUploadDataUrl) {
        if (sid) this.sessionImageCache.set(sid, this.pendingUploadDataUrl);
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
        if (sid) this.sessionImageCache.set(sid, url);
        return url;
      }

      if (ai.lastImageBase64) {
        const url = ai.lastImageBase64.startsWith("data:")
          ? ai.lastImageBase64
          : `data:image/jpeg;base64,${ai.lastImageBase64}`;
        if (sid) this.sessionImageCache.set(sid, url);
        return url;
      }

      const msgs = Array.isArray(session?.messages) ? [...session.messages].reverse() : [];
      for (const m of msgs) {
        if (m.imageUrl && m.imageUrl.startsWith("data:image/")) {
          if (sid) this.sessionImageCache.set(sid, m.imageUrl);
          return m.imageUrl;
        }
        if (typeof m.text === "string") {
          const mdImg = m.text.match(/!\[[^\]]*\]\((data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/);
          if (mdImg && mdImg[1]) {
            if (sid) this.sessionImageCache.set(sid, mdImg[1]);
            return mdImg[1];
          }
        }
      }

      return "";
    }

    hasActiveSessionImage(aiInstance) {
      return Boolean(this.resolveTargetImageDataUrl(aiInstance));
    }

    isExplicitCropRequest(text) {
      return /(?:قص|اقطع|مقاس|أبعاد|ابعاد|مربع|ستوري|عرضي|طولي|1:1|4:5|16:9|9:16|3:4|4:3|crop|aspect|ratio)/i.test(
        String(text || "")
      );
    }

    isImageEditIntent(text) {
      const clean = String(text || "").trim();
      if (!clean) return false;

      const explicitNewGen =
        /(?:صورة\s+جديدة|صوره\s+جديده|ارسم\s+لي|ارسملي|تخيل\s+لي|ولد\s+صورة|أنشئ\s+صورة|انشئ\s+صورة)/i.test(clean);
      if (explicitNewGen) return false;

      return /(?:الصورة|الصوره|عليها|فوقها|فيها|خلفيتها|الخلفية|الخلفيه|خلفية|خلفيه|جودتها|الجودة|الجوده|إضاءتها|اضاءتها|الإضاءة|الاضاءة|ألوانها|الوانها|الألوان|الالوان|قصها|تدويرها|قلبها|تعديل|عدلها|عدلي|فلتر|عزل|شيل|احذف|امسح|نقي|وضح|حسن|حسّن|اقلب|دور|دوّر|ابيض\s*واسود|أبيض\s*وأسود|اكتب\s+(?:عليها|فوقها|على|فوق|اسم|كلمة|عبارة|نص))/i.test(
        clean
      );
    }

    // ================= محلل احتياطي في حال نسي النموذج كتابة وسم التنفيذ =================
    inferFallbackEditsFromText(userText) {
      const t = String(userText || "").trim();
      const edits = {};

      if (/(?:حسن|حسّن|جودة|جوده|وضح|نقي|اضاءة|إضاءة|enhance)/i.test(t)) {
        edits.enhance = true;
      }

      if (/(?:شيل|احذف|امسح|فرغ|تفريغ)\s*(?:ال)?خلفي[ةه]/i.test(t)) {
        edits.removeBg = true;
      }

      if (/(?:عزل|ضباب|بلور|blur)/i.test(t)) {
        edits.bgBlur = 18;
      }

      const bgMatch = t.match(
        /(?:اضاف[ةه]|اضف|أضف|حط|غير|غيّر|بدل|بدّل|خلي|اجعل)?\s*(?:لها\s+|ال)?خلفي[ةه]\s*(?:لـ|ل|من|في|على|بـ|ب)?\s*([^\n،.؟!]+)/i
      );
      if (bgMatch && bgMatch[1] && !edits.bgBlur && !edits.removeBg) {
        const bgDesc = bgMatch[1].trim();
        if (/بيضاء|ابيض|أبيض/i.test(bgDesc)) edits.bgColor = "#ffffff";
        else if (/سوداء|اسود|أسود/i.test(bgDesc)) edits.bgColor = "#090d16";
        else if (/زرقاء|ازرق|أزرق/i.test(bgDesc)) edits.bgColor = "#1e3a8a";
        else if (/خضراء|اخضر|أخضر/i.test(bgDesc)) edits.bgColor = "#065f46";
        else edits.bgPrompt = bgDesc;
      }

      if (/ابيض\s*واسود|أبيض\s*وأسود|noir/i.test(t)) edits.filter = "noir";
      else if (/ذهبي|دافئ|golden/i.test(t)) edits.filter = "golden";
      else if (/سينمائي|cinematic/i.test(t)) edits.filter = "cinematic";
      else if (/استوديو|studio/i.test(t)) edits.filter = "studio";

      const rotMatch = t.match(/(?:دور|دوّر|لف|تدوير)\S*\s*(90|180|270)/);
      if (rotMatch) edits.rotate = Number(rotMatch[1]);
      if (/اقلب\s*افقي|أفقي/i.test(t)) edits.flipH = true;
      if (/اقلب\s*عمودي|رأسي/i.test(t)) edits.flipV = true;

      const textMatch = t.match(/اكتب\s+(?:عليها|فوقها|على|فوق)?\s*[:«"']?\s*([^\n،.؟!«»"']+)/i);
      if (textMatch && textMatch[1]) {
        edits.overlayText = textMatch[1].replace(/^(?:اسم|كلمة|عبارة)\s+/i, "").trim();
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

    // ================= تحسين الجودة والحدة والإضاءة الذكية مع الحفاظ على الملامح =================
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

    // ================= خوارزمية عزل الخلفية الذكية + تنظيف الحواف من الهالة =================
    floodRemoveColors(imgData, seeds, targetColors, tolerance, feather) {
      const w = imgData.width;
      const h = imgData.height;
      const data = imgData.data;
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const maxDist = tolerance * 1.48;
      const softDist = maxDist + feather * 1.35;

      const colorDist = (idx) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        let minD = 9999;
        for (let i = 0; i < targetColors.length; i++) {
          const tc = targetColors[i];
          const dr = r - tc[0];
          const dg = g - tc[1];
          const db = b - tc[2];
          const d = Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db) * 1.72;
          if (d < minD) minD = d;
        }
        return minD;
      };

      for (const [x, y] of seeds) {
        const pos = y * w + x;
        if (!visited[pos]) {
          visited[pos] = 1;
          queue[tail++] = pos;
        }
      }

      while (head < tail) {
        const pos = queue[head++];
        const idx = pos * 4;
        if (data[idx + 3] === 0) continue;

        const d = colorDist(idx);
        if (d <= maxDist) {
          data[idx + 3] = 0;
          const x = pos % w;
          const y = (pos - x) / w;

          if (x > 0 && !visited[pos - 1]) { visited[pos - 1] = 1; queue[tail++] = pos - 1; }
          if (x < w - 1 && !visited[pos + 1]) { visited[pos + 1] = 1; queue[tail++] = pos + 1; }
          if (y > 0 && !visited[pos - w]) { visited[pos - w] = 1; queue[tail++] = pos - w; }
          if (y < h - 1 && !visited[pos + w]) { visited[pos + w] = 1; queue[tail++] = pos + w; }
        } else if (d <= softDist && feather > 0) {
          const ratio = (d - maxDist) / (softDist - maxDist);
          data[idx + 3] = Math.min(data[idx + 3], Math.round(255 * ratio * ratio));
        }
      }

      // تنظيف الحواف من الهالة البيضاء/الرمادية (Color Decontamination)
      const copy = new Uint8ClampedArray(data);
      for (let y = 2; y < h - 2; y++) {
        for (let x = 2; x < w - 2; x++) {
          const idx = (y * w + x) * 4;
          const alpha = copy[idx + 3];
          if (alpha > 0 && alpha < 245) {
            let bestR = copy[idx];
            let bestG = copy[idx + 1];
            let bestB = copy[idx + 2];
            let foundSolid = false;

            for (let dy = -2; dy <= 2 && !foundSolid; dy++) {
              for (let dx = -2; dx <= 2; dx++) {
                const nIdx = ((y + dy) * w + (x + dx)) * 4;
                if (copy[nIdx + 3] >= 250) {
                  bestR = copy[nIdx];
                  bestG = copy[nIdx + 1];
                  bestB = copy[nIdx + 2];
                  foundSolid = true;
                  break;
                }
              }
            }

            if (foundSolid) {
              data[idx] = bestR;
              data[idx + 1] = bestG;
              data[idx + 2] = bestB;
            }
          }
        }
      }
    }

    // ================= تحميل الصورة بأمان تام على WebView الأندرويد والمتصفحات =================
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

    // ================= توليد خلفية نقية عبر Cloednew.js بدون أي أشخاص إضافيين =================
    async generateBackgroundImage(bgPrompt, targetW = 768, targetH = 768) {
      const rawPrompt = String(bgPrompt || "").trim();
      if (!rawPrompt) return null;

      const sceneryPrompt = /no\s+people/i.test(rawPrompt)
        ? rawPrompt
        : `${rawPrompt}, empty background scenery only, no people, no humans, no faces, photorealistic`;

      const workerUrl = this.getWorkerUrl();
      const attemptPrompts = [
        sceneryPrompt,
        "glowing full moon in a starry night sky, empty background scenery only, no people, realistic"
      ];

      for (const promptToSend of attemptPrompts) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 32000);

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
          if (loadedImg) return loadedImg;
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

    // ================= تنفيذ جميع أوامر التعديل الواردة من النموذج بدقة =================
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

      // 1) القص فقط إذا طُلِب صراحةً في رسالة المستخدم لمنع بتر الجسم أو الرأس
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

      // 2) التدوير (90 / 180 / 270)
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

      // 3) القلب الأفقي والعمودي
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

      // 4) عزل الخلفية بعينات آمنة من الأعلى والجانبين العلويين بعيداً عن الشعر والملابس
      const hasBgReplacement = Boolean(
        edits.removeBg || edits.bgColor || edits.bgGradient || edits.bgBlur || edits.bgPrompt
      );
      if (hasBgReplacement) {
        const imgData = wCtx.getImageData(0, 0, work.width, work.height);
        const data = imgData.data;
        const ww = work.width;
        const hh = work.height;

        const safeBorderPoints = [
          [2, 2],
          [ww - 3, 2],
          [Math.floor(ww * 0.25), 2],
          [Math.floor(ww * 0.75), 2],
          [2, Math.floor(hh * 0.18)],
          [ww - 3, Math.floor(hh * 0.18)],
          [2, Math.floor(hh * 0.35)],
          [ww - 3, Math.floor(hh * 0.35)]
        ];

        const seeds = [];
        const targets = [];
        for (const [bx, by] of safeBorderPoints) {
          if (bx < 0 || by < 0 || bx >= ww || by >= hh) continue;
          const idx = (by * ww + bx) * 4;
          if (data[idx + 3] > 20) {
            const col = [data[idx], data[idx + 1], data[idx + 2]];
            seeds.push([bx, by]);
            if (!targets.some((u) => Math.hypot(u[0] - col[0], u[1] - col[1], u[2] - col[2]) < 22)) {
              targets.push(col);
            }
          }
        }

        const primaryTargets = targets.slice(0, 2);
        if (primaryTargets.length > 0) {
          this.floodRemoveColors(imgData, seeds, primaryTargets, Number(edits.tolerance) || 26, 12);
          wCtx.putImageData(imgData, 0, 0);
        }
      }

      // 5) تحسين الجودة والحدة والإضاءة
      if (edits.enhance) {
        this.enhanceImagePixels(work, 0.85);
      }

      // 6) تجميع الصورة النهائية ومواءمة إضاءة الشخص مع الخلفية المولّدة
      const out = document.createElement("canvas");
      out.width = work.width;
      out.height = work.height;
      const oCtx = out.getContext("2d");

      let generatedBgImg = null;
      if (edits.bgPrompt) {
        generatedBgImg = await this.generateBackgroundImage(edits.bgPrompt, out.width, out.height);
      }

      if (generatedBgImg) {
        const bw = generatedBgImg.naturalWidth || generatedBgImg.width;
        const bh = generatedBgImg.naturalHeight || generatedBgImg.height;
        const scale = Math.max(out.width / bw, out.height / bh);
        const dw = bw * scale;
        const dh = bh * scale;
        oCtx.drawImage(generatedBgImg, (out.width - dw) / 2, (out.height - dh) / 2, dw, dh);
      } else if (edits.bgBlur) {
        oCtx.save();
        try {
          oCtx.filter = `blur(${Number(edits.bgBlur) || 18}px) brightness(0.9)`;
        } catch (_) {}
        oCtx.drawImage(img, -20, -20, out.width + 40, out.height + 40);
        oCtx.restore();
      } else if (edits.bgGradient && GRADIENT_PRESETS[edits.bgGradient]) {
        const colors = GRADIENT_PRESETS[edits.bgGradient];
        const grad = oCtx.createLinearGradient(0, 0, out.width, out.height);
        grad.addColorStop(0, colors[0]);
        grad.addColorStop(1, colors[1]);
        oCtx.fillStyle = grad;
        oCtx.fillRect(0, 0, out.width, out.height);
      } else if (edits.bgColor) {
        oCtx.fillStyle = String(edits.bgColor);
        oCtx.fillRect(0, 0, out.width, out.height);
      } else if (edits.bgPrompt && !generatedBgImg) {
        const grad = oCtx.createLinearGradient(0, 0, out.width, out.height);
        grad.addColorStop(0, "#090d16");
        grad.addColorStop(1, "#1e293b");
        oCtx.fillStyle = grad;
        oCtx.fillRect(0, 0, out.width, out.height);
      }

      // مواءمة ذكية لإضاءة الشخص حسب طبيعة الخلفية (ليلية / دافئة / عادية)
      const bgTextLower = String(edits.bgPrompt || "").toLowerCase();
      const isNightBg = /(?:moon|night|star|galaxy|space|dark|neon|evening|قمر|ليل|نجوم|فضاء)/.test(bgTextLower);
      const isSunsetBg = /(?:sunset|sunrise|golden|desert|warm|غروب|شروق|صحراء)/.test(bgTextLower);

      const preset = FILTER_PRESETS[edits.filter] || FILTER_PRESETS.none;
      let b = Number(edits.brightness) || (edits.enhance ? 104 : preset.b);
      let c = Number(edits.contrast) || (edits.enhance ? 108 : preset.c);
      let s = Number(edits.saturation) || (edits.enhance ? 110 : preset.s);
      let extraFilter = preset.extra;

      if (!edits.brightness && isNightBg) {
        b = Math.min(b, 93);
        c = Math.max(c, 108);
      } else if (!edits.filter && isSunsetBg) {
        extraFilter = `${extraFilter} sepia(0.14)`.trim();
      }

      oCtx.save();
      try {
        oCtx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) ${extraFilter}`.trim();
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
          for (const ln of lines) {
            maxLineW = Math.max(maxLineW, oCtx.measureText(ln).width);
          }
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

      const isTransparentPng = Boolean(
        edits.removeBg && !edits.bgColor && !edits.bgGradient && !edits.bgBlur && !generatedBgImg && !edits.bgPrompt
      );
      return isTransparentPng ? out.toDataURL("image/png") : out.toDataURL("image/jpeg", 0.95);
    }

    // ================= تنفيذ الأداة لصالح ai-engine.js =================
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
        this.sessionImageCache.set(sid, editedDataUrl);
      }

      return {
        mediaWorkerResult: true,
        mediaType: "image",
        prompt: params.overlayText || "صورة معدلة بالذكاء الاصطناعي",
        data: { dataUrl: editedDataUrl }
      };
    }

    // ================= تمرير أوامر التنفيذ للنموذج اللغوي واستلامها منه =================
    attachToAssistant() {
      const self = this;

      const patchInstance = (ai) => {
        if (!ai || ai._kisPatched) return;
        ai._kisPatched = true;

        // 1) تمرير تعليمات الأوامر التنفيذية كاملة للنموذج اللغوي عند وجود صورة نشطة
        const origGetSystemPrompt = ai.getWorkspaceSystemPrompt.bind(ai);
        ai.getWorkspaceSystemPrompt = function () {
          const base = origGetSystemPrompt();
          if (!self.hasActiveSessionImage(ai)) {
            return base;
          }
          const imageEditRule =
            '6) [أمر تنفيذي للصور المرفقة]: توجد صورة نشطة في هذه المحادثة. عندما يطلب المستخدم أي تعديل عليها (تغيير أو إزالة الخلفية، عزل ضبابي، تحسين الجودة والإضاءة، فلتر، تدوير، قلب، أو كتابة نص عربي/إنجليزي)، يُمنع تماماً استخدام generateAiImage أو الاعتذار، ويجب تنفيذ التعديل فوراً بإخراج الوسم التالي بدقة:\n' +
            '[[WORKSPACE_ACTION:{"tool":"editAttachedImage","params":{"bgPrompt":"","bgColor":"","bgGradient":"","bgBlur":0,"removeBg":false,"enhance":false,"filter":"none","rotate":0,"flipH":false,"flipV":false,"overlayText":"","textColor":"#ffffff","textPos":"bottom"}}]]\n' +
            'قواعد ملء المفاتيح: ' +
            '(أ) اكتب bgPrompt بالإنجليزية لوصف مشهد خلفية فارغ فقط بدون أي أشخاص أو وجوه نهائياً مثل "glowing full moon in starry night sky, empty background scenery only, no people" ليقوم مولّد الخلفيات برسمه خلف الشخص الأصلي. ' +
            '(ب) القيم المتاحة لـ filter هي: "none" | "studio" | "vivid" | "golden" | "cinematic" | "noir". ' +
            '(ج) القيم المتاحة لـ bgGradient هي: "royal" | "sunset" | "clean" | "emerald" | "purple". ' +
            '(د) القيم المتاحة لـ textPos هي: "top" | "center" | "bottom". ' +
            '(هـ) لا تضف مفتاح aspect إلا إذا طلب المستخدم قص الصورة أو تغيير مقاسها صراحةً.';
          return `${base}\n${imageEditRule}`;
        };

        // 2) منع اعتراض طلبات التعديل كأنها توليد صورة جديدة
        const origDetectAiMedia = ai.detectAiMediaGenerationRequest.bind(ai);
        ai.detectAiMediaGenerationRequest = function (text) {
          if (self.isImageEditIntent(text) && self.hasActiveSessionImage(ai)) {
            return null;
          }
          return origDetectAiMedia(text);
        };

        // 3) منع اعتراض طلبات التعديل كأنها بحث يوتيوب
        if (typeof ai.detectDirectMediaRequest === "function") {
          const origDetectDirectMedia = ai.detectDirectMediaRequest.bind(ai);
          ai.detectDirectMediaRequest = function (text) {
            if (self.isImageEditIntent(text) && self.hasActiveSessionImage(ai)) {
              return null;
            }
            return origDetectDirectMedia(text);
          };
        }

        // 4) منع البحث الحي عند طلب تعديل صورة موجودة
        const origIsRealTimeQuery = ai.isRealTimeQuery.bind(ai);
        ai.isRealTimeQuery = function (text, session) {
          if (self.isImageEditIntent(text) && self.hasActiveSessionImage(ai)) {
            return false;
          }
          return origIsRealTimeQuery(text, session);
        };

        // 5) التقاط النسخة عالية الدقة قبل مسح pendingAttachment داخل ai-engine.js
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
            self.sessionImageCache.set(ai.activeSessionId, capturedTurnUrl);
          }

          try {
            return await origSendMessage(rawText, options);
          } finally {
            const finalImg = self.activeTurnImageUrl || capturedTurnUrl;
            if (finalImg && ai.activeSessionId) {
              self.sessionImageCache.set(ai.activeSessionId, finalImg);
            }
            self.activeTurnImageUrl = "";
          }
        };

        // 6) تحديث ذاكرة الجلسة تلقائياً عند توليد أي صورة جديدة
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
                self.sessionImageCache.set(ai.activeSessionId, imgUrl);
              }
            }
          }
          return res;
        };

        // 7) التقاط وتنفيذ أمر editAttachedImage الصادر من النموذج اللغوي
        const origProcessDirectives = ai.processWorkspaceDirectives.bind(ai);
        ai.processWorkspaceDirectives = async function (rawReply) {
          const hasEditTool =
            typeof rawReply === "string" &&
            /"tool"\s*:\s*"(?:editAttachedImage|edit_attached_image|editImage|edit_image)"/i.test(rawReply);

          const modelMistakenlyCalledGen =
            typeof rawReply === "string" &&
            /"tool"\s*:\s*"(?:generateAiImage|generate_ai_image|generateImage)"/i.test(rawReply) &&
            self.hasActiveSessionImage(ai) &&
            self.isImageEditIntent(self.lastUserPrompt);

          const modelForgotDirectiveOnEdit =
            typeof rawReply === "string" &&
            !rawReply.includes("WORKSPACE_ACTION") &&
            self.hasActiveSessionImage(ai) &&
            self.isImageEditIntent(self.lastUserPrompt);

          if (hasEditTool || modelMistakenlyCalledGen || modelForgotDirectiveOnEdit) {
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
                    .replace(/```(?:json)?\s*```/gi, "")
                    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
                    .trim()
                : rawReply.trim();

            if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(cleanText)) {
              cleanText = "";
            }

            let params = {};
            if (jsonStart !== -1 && jsonEnd !== -1) {
              try {
                const rawJson = rawReply.slice(jsonStart, jsonEnd + 1);
                const sanitized =
                  typeof ai.sanitizeJsonString === "function" ? ai.sanitizeJsonString(rawJson) : rawJson;
                const parsed = JSON.parse(sanitized);
                params = parsed?.params || {};
              } catch (_) {}
            } else if (jsonStart !== -1) {
              const snippet = rawReply.slice(jsonStart);
              const strKeys = ["bgColor", "bgGradient", "bgPrompt", "filter", "aspect", "overlayText", "textColor", "textPos"];
              for (const k of strKeys) {
                const m = snippet.match(new RegExp(`"${k}"\\s*:\\s*"([^"]+)"`));
                if (m) params[k] = m[1];
              }
              if (/"enhance"\s*:\s*true/i.test(snippet)) params.enhance = true;
              if (/"removeBg"\s*:\s*true/i.test(snippet)) params.removeBg = true;
              const rotM = snippet.match(/"rotate"\s*:\s*(\d+)/);
              if (rotM) params.rotate = Number(rotM[1]);
            }

            if (modelMistakenlyCalledGen && params.prompt && !params.bgPrompt) {
              params.bgPrompt = params.prompt;
            }

            if (Object.keys(params).length === 0) {
              params = self.inferFallbackEditsFromText(self.lastUserPrompt);
            }

            const res = await self.executeEditTool(params, ai);
            const formatted = ai.formatWorkspaceResult(res);
            return (cleanText ? `${cleanText}\n\n${formatted}` : formatted).trim();
          }

          return await origProcessDirectives(rawReply);
        };

        // 8) تنظيف الذاكرة عند بدء محادثة جديدة أو التبديل أو الحذف
        const origStartNewChat = ai.startNewChat.bind(ai);
        ai.startNewChat = function () {
          self.pendingUploadDataUrl = "";
          self.activeTurnImageUrl = "";
          self.lastUserPrompt = "";
          return origStartNewChat();
        };

        const origOpenChatSession = ai.openChatSession.bind(ai);
        ai.openChatSession = function (sessionId) {
          self.pendingUploadDataUrl = "";
          self.activeTurnImageUrl = "";
          return origOpenChatSession(sessionId);
        };

        const origDeleteChatSession = ai.deleteChatSession.bind(ai);
        ai.deleteChatSession = async function (sessionId) {
          self.sessionImageCache.delete(sessionId);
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

  window.KaramImageStudio = new KaramAiImageEngine();
})();
