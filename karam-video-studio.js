/**
 * karam-image-studio.js
 * نواة مستقلة لتعديل الصور بالذكاء الاصطناعي ويدوياً على الهاتف (تعمل أوفلاين وأونلاين بدون أي تعارض مع ai-engine.js)
 * المميزات:
 * 1) تنفيذ أوامر الذكاء الاصطناعي تلقائياً على الصور المرفقة (تحسين الجودة والإضاءة والحدة، إزالة/تغيير الخلفية، الفلاتر، القص، الكتابة) مع الحفاظ على الملامح 100%
 * 2) استوديو يدوي متكامل: إزالة الخلفية بضغطة أو باللمس + تنعيم الحواف + استبدال الخلفية (شفافة PNG / لون / تدرج / عزل ضبابي / AI)
 * 3) كتابة نصوص عربية متصلة (مشبكة) وإنجليزية قابلة للسحب بالإصبع + إضافة شعار
 */

(function () {
  "use strict";

  if (window.KaramImageStudio) return;

  const FALLBACK_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

  const FILTER_PRESETS = {
    none: { label: "طبيعي", b: 100, c: 100, s: 100, extra: "" },
    studio: { label: "إضاءة استوديو", b: 108, c: 112, s: 106, extra: "" },
    vivid: { label: "ألوان زاهية HDR", b: 104, c: 116, s: 138, extra: "" },
    golden: { label: "ذهبي دافئ", b: 104, c: 108, s: 122, extra: "sepia(0.22)" },
    cinematic: { label: "سينمائي", b: 96, c: 118, s: 112, extra: "" },
    noir: { label: "أبيض وأسود", b: 102, c: 128, s: 0, extra: "grayscale(1)" }
  };

  const GRADIENT_PRESETS = {
    royal: { label: "ليلي فاخر", colors: ["#0f172a", "#1e3a8a"] },
    sunset: { label: "غروب ذهبي", colors: ["#f59e0b", "#b91c1c"] },
    clean: { label: "استوديو أبيض", colors: ["#ffffff", "#e2e8f0"] },
    emerald: { label: "زمردي", colors: ["#064e3b", "#10b981"] },
    purple: { label: "ملكي بنفسجي", colors: ["#311042", "#7c3aed"] }
  };

  class KaramImageStudioCore {
    constructor() {
      this.activeTab = "bg"; // "bg" | "adjust" | "crop" | "text"

      this.workCanvas = document.createElement("canvas");
      this.workCtx = this.workCanvas.getContext("2d", { willReadFrequently: true });
      this.hasImage = false;
      this.originalImage = null;
      this.undoStack = [];

      // إعدادات إزالة الخلفية
      this.bgTolerance = 36;
      this.bgFeather = 12;
      this.touchEraseMode = false;

      // إعدادات الخلفية البديلة
      this.bgType = "transparent"; // "transparent" | "solid" | "gradient" | "blur" | "image"
      this.bgSolidColor = "#ffffff";
      this.bgGradientKey = "royal";
      this.bgBlurAmount = 18;
      this.bgCustomImage = null;

      // إعدادات الألوان والفلاتر
      this.brightness = 100;
      this.contrast = 100;
      this.saturation = 100;
      this.filterExtra = "";

      // إعدادات النص العربي / الإنجليزي القابل للسحب
      this.overlayText = "";
      this.overlayColor = "#ffffff";
      this.overlayBg = true;
      this.overlaySizeRatio = 0.055;
      this.textNormX = 0.5;
      this.textNormY = 0.86;
      this.isDraggingText = false;

      // شعار / علامة مائية إضافية
      this.watermarkImg = null;
      this.watermarkScale = 0.22;

      this.lastExportDataUrl = "";
      this.lastExportMime = "image/png";

      this.injectStyles();
      this.injectModalDOM();
      this.bindEvents();
      this.hookIntoAssistantUI();
    }

    getWorkerUrl() {
      return window.KaramAI?.mediaWorkerUrl || FALLBACK_WORKER_URL;
    }

    // ================= خوارزميات تحسين الجودة والحدة والإضاءة الذكية =================
    enhanceImagePixels(canvas, strength = 1.0) {
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const w = canvas.width;
      const h = canvas.height;
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      // 1) موازنة الإضاءة الديناميكية (Auto-Levels) لرفع الظلال الليلية دون حرق الإضاءة الساطعة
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

        const span = Math.max(40, maxLum - minLum);
        const blend = Math.min(0.65, 0.45 * strength);

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 10) continue;
          for (let c = 0; c < 3; c++) {
            const orig = data[i + c];
            const stretched = ((orig - minLum) * 255) / span;
            // رفع خفيف للظلال الداكنة (Gamma lift)
            const gammaCorrected = 255 * Math.pow(Math.max(0, Math.min(1, stretched / 255)), 0.88);
            const mixed = orig * (1 - blend) + gammaCorrected * blend;
            data[i + c] = Math.max(0, Math.min(255, Math.round(mixed)));
          }
        }
      }

      // 2) زيادة وضوح التفاصيل والملامح (Unsharp Mask 3x3)
      const src = new Uint8ClampedArray(data);
      const sharpAmt = Math.min(0.55, 0.34 * strength);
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

    // ================= محرك التعديل التلقائي للذكاء الاصطناعي (بدون فتح النافذة) =================
    async applyAiEdits(sourceDataUrl, edits = {}) {
      if (!sourceDataUrl) return "";

      const img = await new Promise((resolve) => {
        const im = new Image();
        im.crossOrigin = "anonymous";
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = sourceDataUrl;
      });

      if (!img) return sourceDataUrl;

      const maxDim = 1600;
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

      // 1) القص حسب المقاس المطلوب إن وُجد
      if (edits.aspect && /^\d+:\d+$/.test(String(edits.aspect))) {
        const [aw, ah] = String(edits.aspect).split(":").map(Number);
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

      // 2) التدوير إن طُلب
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

      // 3) إزالة الخلفية تلقائياً إن طلب الذكاء الاصطناعي ذلك
      if (edits.removeBg || edits.bgColor || edits.bgBlur) {
        const imgData = wCtx.getImageData(0, 0, work.width, work.height);
        const data = imgData.data;
        const ww = work.width;
        const hh = work.height;
        const borderPoints = [
          [2, 2], [ww - 3, 2], [2, hh - 3], [ww - 3, hh - 3],
          [Math.floor(ww / 2), 2], [Math.floor(ww / 2), hh - 3],
          [2, Math.floor(hh / 2)], [ww - 3, Math.floor(hh / 2)]
        ];
        const seeds = [];
        const targets = [];
        for (const [bx, by] of borderPoints) {
          if (bx < 0 || by < 0 || bx >= ww || by >= hh) continue;
          const idx = (by * ww + bx) * 4;
          const col = [data[idx], data[idx + 1], data[idx + 2]];
          seeds.push([bx, by]);
          if (!targets.some((u) => Math.hypot(u[0] - col[0], u[1] - col[1], u[2] - col[2]) < 28)) {
            targets.push(col);
          }
        }
        if (targets.length > 0) {
          this.floodRemoveColors(imgData, seeds, targets, Number(edits.tolerance) || 38, 14);
          wCtx.putImageData(imgData, 0, 0);
        }
      }

      // 4) تحسين الجودة والحدة والإضاءة تلقائياً
      if (edits.enhance) {
        this.enhanceImagePixels(work, 1.0);
      }

      // 5) دمج الطبقة النهائية (خلفية + فلاتر + نص عربي/إنجليزي)
      const out = document.createElement("canvas");
      out.width = work.width;
      out.height = work.height;
      const oCtx = out.getContext("2d");

      if (edits.bgBlur) {
        oCtx.save();
        try {
          oCtx.filter = `blur(${Number(edits.bgBlur) || 18}px) brightness(0.9)`;
        } catch (_) {}
        oCtx.drawImage(img, -20, -20, out.width + 40, out.height + 40);
        oCtx.restore();
      } else if (edits.bgColor) {
        oCtx.fillStyle = String(edits.bgColor);
        oCtx.fillRect(0, 0, out.width, out.height);
      }

      const preset = FILTER_PRESETS[edits.filter] || FILTER_PRESETS.none;
      const b = Number(edits.brightness) || (edits.enhance ? 105 : preset.b);
      const c = Number(edits.contrast) || (edits.enhance ? 110 : preset.c);
      const s = Number(edits.saturation) || (edits.enhance ? 112 : preset.s);

      oCtx.save();
      try {
        oCtx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) ${preset.extra}`.trim();
      } catch (_) {}
      oCtx.drawImage(work, 0, 0);
      oCtx.restore();

      const caption = String(edits.overlayText || "").trim();
      if (caption) {
        const isAr = /[\u0600-\u06FF]/.test(caption);
        const fontSize = Math.max(26, Math.round(out.width * 0.052));
        oCtx.save();
        oCtx.direction = isAr ? "rtl" : "ltr";
        oCtx.textAlign = "center";
        oCtx.textBaseline = "middle";
        oCtx.font = isAr
          ? `800 ${fontSize}px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif`
          : `800 ${fontSize}px "Poppins", "Segoe UI", Arial, sans-serif`;

        const tx = out.width * 0.5;
        const ty = edits.textPos === "top" ? fontSize * 1.8 : edits.textPos === "center" ? out.height * 0.5 : out.height - fontSize * 1.8;
        const textW = Math.min(out.width * 0.9, oCtx.measureText(caption).width + fontSize * 0.9);
        const boxH = fontSize * 1.65;

        oCtx.fillStyle = "rgba(6, 10, 19, 0.72)";
        oCtx.beginPath();
        oCtx.roundRect(tx - textW / 2, ty - boxH / 2, textW, boxH, 12);
        oCtx.fill();

        oCtx.lineWidth = Math.max(3, Math.round(fontSize * 0.1));
        oCtx.strokeStyle = "rgba(0, 0, 0, 0.92)";
        oCtx.strokeText(caption, tx, ty, out.width * 0.88);
        oCtx.fillStyle = edits.textColor || "#ffffff";
        oCtx.fillText(caption, tx, ty, out.width * 0.88);
        oCtx.restore();
      }

      const isTransparentPng = Boolean(edits.removeBg && !edits.bgColor && !edits.bgBlur);
      return isTransparentPng ? out.toDataURL("image/png") : out.toDataURL("image/jpeg", 0.95);
    }

    // ================= حقن التنسيقات المعزولة =================
    injectStyles() {
      if (document.getElementById("kis-styles")) return;
      const style = document.createElement("style");
      style.id = "kis-styles";
      style.textContent = `
        #kis-modal {
          position: fixed;
          inset: 0;
          z-index: 99992;
          background: rgba(6, 10, 19, 0.95);
          backdrop-filter: blur(12px);
          display: none;
          flex-direction: column;
          color: #f8fafc;
          font-family: "Cairo", "Tajawal", system-ui, -apple-system, sans-serif;
          direction: rtl;
          height: 100dvh;
          overflow: hidden;
        }
        #kis-modal.open {
          display: flex;
        }
        .kis-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 11px 16px;
          background: linear-gradient(90deg, #0f172a, #1e293b);
          border-bottom: 1px solid rgba(56, 189, 248, 0.3);
          flex-shrink: 0;
        }
        .kis-title {
          display: flex;
          align-items: center;
          gap: 10px;
          font-weight: 800;
          font-size: 1.02rem;
          color: #38bdf8;
        }
        .kis-header-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .kis-icon-btn {
          background: rgba(148, 163, 184, 0.14);
          border: 1px solid rgba(148, 163, 184, 0.3);
          color: #e2e8f0;
          height: 36px;
          padding: 0 11px;
          border-radius: 10px;
          cursor: pointer;
          font-size: 0.85rem;
          font-family: inherit;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .kis-icon-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .kis-close-btn {
          background: rgba(239, 68, 68, 0.16);
          border: 1px solid rgba(239, 68, 68, 0.4);
          color: #fca5a5;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          cursor: pointer;
          font-size: 1rem;
        }
        .kis-body {
          flex: 1;
          overflow-y: auto;
          padding: 12px 14px 26px;
          display: flex;
          flex-direction: column;
          gap: 11px;
          max-width: 760px;
          width: 100%;
          margin: 0 auto;
        }
        .kis-preview-wrap {
          position: relative;
          background: #020617;
          border: 1px solid rgba(56, 189, 248, 0.35);
          border-radius: 14px;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 220px;
          max-height: 38vh;
          touch-action: none;
        }
        #kis-canvas {
          max-width: 100%;
          max-height: 38vh;
          width: auto;
          height: auto;
          display: block;
          cursor: grab;
        }
        #kis-canvas.erase-cursor {
          cursor: crosshair;
        }
        .kis-hint-badge {
          position: absolute;
          bottom: 8px;
          right: 8px;
          background: rgba(2, 6, 23, 0.78);
          color: #bae6fd;
          border: 1px solid rgba(56, 189, 248, 0.3);
          font-size: 0.74rem;
          padding: 3px 9px;
          border-radius: 99px;
          pointer-events: none;
        }
        .kis-tabs {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 6px;
          background: #0f172a;
          padding: 5px;
          border-radius: 12px;
          border: 1px solid rgba(148, 163, 184, 0.2);
        }
        .kis-tab-btn {
          padding: 8px 6px;
          border: none;
          border-radius: 9px;
          background: transparent;
          color: #94a3b8;
          font-weight: 700;
          font-size: 0.82rem;
          cursor: pointer;
          font-family: inherit;
          transition: all 0.2s;
        }
        .kis-tab-btn.active {
          background: linear-gradient(135deg, #38bdf8, #0284c7);
          color: #04101f;
        }
        .kis-card {
          background: rgba(15, 23, 42, 0.88);
          border: 1px solid rgba(148, 163, 184, 0.18);
          border-radius: 14px;
          padding: 12px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .kis-card-title {
          font-size: 0.88rem;
          font-weight: 700;
          color: #38bdf8;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .kis-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
        }
        .kis-input, .kis-select {
          flex: 1;
          min-width: 135px;
          background: #020617;
          border: 1px solid rgba(148, 163, 184, 0.3);
          color: #f8fafc;
          padding: 9px 11px;
          border-radius: 10px;
          font-size: 0.88rem;
          font-family: inherit;
        }
        .kis-btn {
          padding: 8px 12px;
          border-radius: 10px;
          border: 1px solid rgba(56, 189, 248, 0.35);
          background: rgba(56, 189, 248, 0.14);
          color: #e0f2fe;
          font-weight: 700;
          font-size: 0.84rem;
          cursor: pointer;
          font-family: inherit;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .kis-btn.active-tool {
          background: #ef4444;
          border-color: #fca5a5;
          color: #ffffff;
        }
        .kis-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .kis-btn-sky {
          background: linear-gradient(135deg, #38bdf8, #0284c7);
          color: #061224;
          border: none;
        }
        .kis-btn-gold {
          background: linear-gradient(135deg, #fbbf24, #d97706);
          color: #090d16;
          border: none;
        }
        .kis-btn-green {
          background: linear-gradient(135deg, #10b981, #059669);
          color: #ffffff;
          border: none;
        }
        .kis-range-group {
          display: flex;
          flex-direction: column;
          gap: 4px;
          flex: 1;
          min-width: 130px;
          font-size: 0.8rem;
          color: #cbd5e1;
        }
        .kis-swatch {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          border: 2px solid rgba(255, 255, 255, 0.35);
          cursor: pointer;
          padding: 0;
        }
        .kis-fab-btn {
          position: fixed;
          bottom: 138px;
          left: 14px;
          z-index: 9000;
          width: 44px;
          height: 44px;
          border-radius: 50%;
          background: linear-gradient(135deg, #0f172a, #1e293b);
          border: 1.5px solid #38bdf8;
          color: #38bdf8;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          font-size: 1.05rem;
        }
      `;
      document.head.appendChild(style);
    }

    // ================= بناء واجهة الاستوديو =================
    injectModalDOM() {
      if (document.getElementById("kis-modal")) return;

      const modal = document.createElement("div");
      modal.id = "kis-modal";
      modal.innerHTML = `
        <div class="kis-header">
          <div class="kis-title">
            <i class="fa-solid fa-wand-magic-sparkles"></i>
            <span>استوديو الصور والخلفيات</span>
          </div>
          <div class="kis-header-actions">
            <button type="button" class="kis-icon-btn" id="kis-undo-btn" disabled title="تراجع خطوة">
              <i class="fa-solid fa-rotate-left"></i> تراجع
            </button>
            <button type="button" class="kis-icon-btn" id="kis-reset-btn" disabled title="استعادة الأصل">
              <i class="fa-solid fa-arrows-rotate"></i>
            </button>
            <button type="button" class="kis-close-btn" id="kis-close-btn" title="إغلاق">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        </div>

        <div class="kis-body">
          <div class="kis-preview-wrap">
            <canvas id="kis-canvas" width="900" height="600"></canvas>
            <span class="kis-hint-badge" id="kis-canvas-hint">اختر صورة أو ولّد صورة AI للبدء</span>
          </div>

          <div class="kis-card">
            <div class="kis-row">
              <button type="button" class="kis-btn kis-btn-sky" id="kis-pick-img-btn">
                <i class="fa-solid fa-image"></i> صورة من الهاتف
              </button>
              <button type="button" class="kis-btn" id="kis-cam-img-btn">
                <i class="fa-solid fa-camera"></i> الكاميرا
              </button>
              <button type="button" class="kis-btn kis-btn-green" id="kis-auto-enhance-btn">
                <i class="fa-solid fa-sparkles"></i> تحسين الجودة تلقائياً
              </button>
              <input type="file" id="kis-img-input" accept="image/*" hidden />
              <input type="file" id="kis-cam-input" accept="image/*" capture="environment" hidden />
            </div>
            <div class="kis-row">
              <input type="text" id="kis-ai-prompt" class="kis-input" placeholder="أو اكتب وصفاً لتوليد صورة جديدة بالذكاء الاصطناعي..." />
              <button type="button" class="kis-btn kis-btn-gold" id="kis-ai-gen-btn">
                <i class="fa-solid fa-wand-magic-sparkles"></i> توليد AI
              </button>
            </div>
          </div>

          <div class="kis-tabs">
            <button type="button" class="kis-tab-btn active" data-kis-tab="bg">🪄 الخلفيات</button>
            <button type="button" class="kis-tab-btn" data-kis-tab="adjust">🎨 الألوان</button>
            <button type="button" class="kis-tab-btn" data-kis-tab="crop">✂️ القص</button>
            <button type="button" class="kis-tab-btn" data-kis-tab="text">✍️ النص والشعار</button>
          </div>

          <div class="kis-card" id="kis-panel-bg">
            <div class="kis-card-title">
              <i class="fa-solid fa-eraser"></i>
              <span>إزالة الخلفية الذكية</span>
            </div>
            <div class="kis-row">
              <button type="button" class="kis-btn kis-btn-sky" id="kis-auto-rm-bg-btn">
                <i class="fa-solid fa-wand-magic"></i> إزالة الخلفية تلقائياً
              </button>
              <button type="button" class="kis-btn" id="kis-touch-rm-bg-btn">
                <i class="fa-solid fa-eye-dropper"></i> مسح لون باللمس
              </button>
            </div>
            <div class="kis-row">
              <div class="kis-range-group">
                <label>حساسية العزل: <strong id="kis-tol-lbl">36</strong></label>
                <input type="range" id="kis-tol-range" min="8" max="115" value="36" />
              </div>
              <div class="kis-range-group">
                <label>تنعيم الحواف: <strong id="kis-feather-lbl">12</strong></label>
                <input type="range" id="kis-feather-range" min="0" max="40" value="12" />
              </div>
            </div>

            <div class="kis-card-title" style="margin-top:4px;">
              <i class="fa-solid fa-layer-group"></i>
              <span>الخلفية البديلة</span>
            </div>
            <div class="kis-row">
              <select id="kis-bg-type" class="kis-select">
                <option value="transparent" selected>خلفية شفافة (PNG مفرغ)</option>
                <option value="solid">لون موحد (للمنتجات والصور الشخصية)</option>
                <option value="gradient">تدرج لوني احترافي</option>
                <option value="blur">عزل ضبابي للخلفية (Bokeh)</option>
                <option value="image">صورة خلفية مخصصة / AI</option>
              </select>
            </div>

            <div class="kis-row" id="kis-bg-solid-opts" style="display:none;">
              <button type="button" class="kis-swatch" data-color="#ffffff" style="background:#ffffff;" title="أبيض"></button>
              <button type="button" class="kis-swatch" data-color="#090d16" style="background:#090d16;" title="أسود"></button>
              <button type="button" class="kis-swatch" data-color="#e2e8f0" style="background:#e2e8f0;" title="رمادي استوديو"></button>
              <button type="button" class="kis-swatch" data-color="#0284c7" style="background:#0284c7;" title="أزرق"></button>
              <button type="button" class="kis-swatch" data-color="#f59e0b" style="background:#f59e0b;" title="ذهبي"></button>
              <input type="color" id="kis-bg-color-picker" value="#ffffff" style="width:40px;height:32px;border:none;background:transparent;cursor:pointer;" />
            </div>

            <div class="kis-row" id="kis-bg-grad-opts" style="display:none;">
              <select id="kis-bg-grad-select" class="kis-select">
                <option value="royal">تدرج ليلي فاخر</option>
                <option value="sunset">تدرج غروب ذهبي</option>
                <option value="clean">تدرج استوديو أبيض ناعم</option>
                <option value="emerald">تدرج زمردي</option>
                <option value="purple">تدرج ملكي بنفسجي</option>
              </select>
            </div>

            <div class="kis-row" id="kis-bg-blur-opts" style="display:none;">
              <div class="kis-range-group">
                <label>قوة عزل الخلفية: <strong id="kis-bg-blur-lbl">18px</strong></label>
                <input type="range" id="kis-bg-blur-range" min="4" max="45" value="18" />
              </div>
            </div>

            <div class="kis-row" id="kis-bg-img-opts" style="display:none;">
              <button type="button" class="kis-btn" id="kis-pick-bg-img-btn">
                <i class="fa-solid fa-folder-open"></i> خلفية من الهاتف
              </button>
              <input type="text" id="kis-ai-bg-prompt" class="kis-input" placeholder="وصف خلفية AI (مثال: مكتب عصري فاخر)..." />
              <button type="button" class="kis-btn kis-btn-gold" id="kis-gen-ai-bg-btn">
                <i class="fa-solid fa-sparkles"></i> توليد خلفية
              </button>
              <input type="file" id="kis-bg-img-input" accept="image/*" hidden />
            </div>
          </div>

          <div class="kis-card" id="kis-panel-adjust" style="display:none;">
            <div class="kis-card-title">
              <i class="fa-solid fa-sliders"></i>
              <span>الفلاتر وتصحيح الإضاءة</span>
            </div>
            <div class="kis-row">
              <select id="kis-filter-preset" class="kis-select">
                <option value="none">فلتر: طبيعي</option>
                <option value="studio">فلتر: إضاءة استوديو</option>
                <option value="vivid">فلتر: ألوان زاهية HDR</option>
                <option value="golden">فلتر: ذهبي دافئ</option>
                <option value="cinematic">فلتر: سينمائي</option>
                <option value="noir">فلتر: أبيض وأسود</option>
              </select>
            </div>
            <div class="kis-row">
              <div class="kis-range-group">
                <label>السطوع: <strong id="kis-bright-lbl">100%</strong></label>
                <input type="range" id="kis-bright-range" min="50" max="160" value="100" />
              </div>
              <div class="kis-range-group">
                <label>التباين: <strong id="kis-contrast-lbl">100%</strong></label>
                <input type="range" id="kis-contrast-range" min="50" max="170" value="100" />
              </div>
              <div class="kis-range-group">
                <label>التشبع: <strong id="kis-sat-lbl">100%</strong></label>
                <input type="range" id="kis-sat-range" min="0" max="200" value="100" />
              </div>
            </div>
          </div>

          <div class="kis-card" id="kis-panel-crop" style="display:none;">
            <div class="kis-card-title">
              <i class="fa-solid fa-crop-simple"></i>
              <span>تغيير المقاس والتدوير</span>
            </div>
            <div class="kis-row">
              <button type="button" class="kis-btn" data-kis-aspect="1:1">1:1 مربع</button>
              <button type="button" class="kis-btn" data-kis-aspect="4:5">4:5 بورتريه</button>
              <button type="button" class="kis-btn" data-kis-aspect="16:9">16:9 يوتيوب</button>
              <button type="button" class="kis-btn" data-kis-aspect="9:16">9:16 ستوري</button>
            </div>
            <div class="kis-row">
              <button type="button" class="kis-btn" id="kis-rotate-btn">
                <i class="fa-solid fa-rotate-right"></i> تدوير 90°
              </button>
              <button type="button" class="kis-btn" id="kis-flip-h-btn">
                <i class="fa-solid fa-arrows-left-right"></i> قلب أفقي
              </button>
              <button type="button" class="kis-btn" id="kis-flip-v-btn">
                <i class="fa-solid fa-arrows-up-down"></i> قلب عمودي
              </button>
            </div>
          </div>

          <div class="kis-card" id="kis-panel-text" style="display:none;">
            <div class="kis-card-title">
              <i class="fa-solid fa-font"></i>
              <span>الكتابة العربية المتصلة والشعار (اسحب النص بالإصبع)</span>
            </div>
            <div class="kis-row">
              <input type="text" id="kis-text-input" class="kis-input" placeholder="اكتب نصاً عربياً أو إنجليزياً فوق الصورة..." />
              <input type="color" id="kis-text-color" value="#ffffff" title="لون النص" style="width:40px;height:38px;border:none;background:transparent;cursor:pointer;" />
            </div>
            <div class="kis-row">
              <div class="kis-range-group">
                <label>حجم الخط: <strong id="kis-text-size-lbl">متوسط</strong></label>
                <input type="range" id="kis-text-size" min="0.03" max="0.12" step="0.005" value="0.055" />
              </div>
              <label style="display:flex;align-items:center;gap:6px;font-size:0.84rem;color:#cbd5e1;cursor:pointer;">
                <input type="checkbox" id="kis-text-bg" checked /> خلفية خلف النص
              </label>
            </div>
            <div class="kis-row">
              <button type="button" class="kis-btn" id="kis-pick-logo-btn">
                <i class="fa-solid fa-stamp"></i> إضافة شعار / علامة مائية
              </button>
              <button type="button" class="kis-btn" id="kis-clear-logo-btn" style="display:none;">
                <i class="fa-solid fa-trash"></i> إزالة الشعار
              </button>
              <input type="file" id="kis-logo-input" accept="image/*" hidden />
            </div>
          </div>

          <div class="kis-row" style="justify-content:space-between;">
            <button type="button" class="kis-btn kis-btn-green" id="kis-export-btn" style="flex:1;padding:12px;">
              <i class="fa-solid fa-download"></i> حفظ الصورة النهائية
            </button>
            <button type="button" class="kis-btn kis-btn-sky" id="kis-send-chat-btn" style="padding:12px;">
              <i class="fa-solid fa-paper-plane"></i> للمحادثة
            </button>
            <button type="button" class="kis-btn kis-btn-gold" id="kis-to-video-btn" style="padding:12px;" title="إرسال لاستوديو الفيديو">
              <i class="fa-solid fa-clapperboard"></i> للفيديو
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);
    }

    hookIntoAssistantUI() {
      const attachPopover = document.getElementById("attach-popover");
      if (attachPopover && !document.getElementById("kis-popover-btn")) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "kis-popover-btn";
        btn.className = attachPopover.querySelector("button")?.className || "attach-option-btn";
        btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles" style="color:#38bdf8;"></i> <span>استوديو الصور والخلفيات</span>';
        btn.addEventListener("click", () => {
          attachPopover.style.display = "none";
          this.open();
        });
        attachPopover.appendChild(btn);
      }

      if (!document.getElementById("kis-fab-launch")) {
        const fab = document.createElement("button");
        fab.type = "button";
        fab.id = "kis-fab-launch";
        fab.className = "kis-fab-btn";
        fab.title = "استوديو تعديل الصور والخلفيات";
        fab.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>';
        fab.addEventListener("click", () => this.open());
        document.body.appendChild(fab);
      }
    }

    open(options = {}) {
      const modal = document.getElementById("kis-modal");
      if (!modal) return;
      modal.classList.add("open");

      if (options.tab) this.switchTab(options.tab);
      if (options.prompt) {
        const promptInput = document.getElementById("kis-ai-prompt");
        if (promptInput) promptInput.value = options.prompt;
      }
      if (options.imageDataUrl) {
        this.loadImageFromUrl(options.imageDataUrl);
      } else {
        this.renderDisplayCanvas();
      }
    }

    close() {
      this.touchEraseMode = false;
      this.updateTouchEraseUI();
      const modal = document.getElementById("kis-modal");
      if (modal) modal.classList.remove("open");
    }

    switchTab(tabName) {
      this.activeTab = ["bg", "adjust", "crop", "text"].includes(tabName) ? tabName : "bg";
      document.querySelectorAll(".kis-tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.kisTab === this.activeTab);
      });
      ["bg", "adjust", "crop", "text"].forEach((t) => {
        const panel = document.getElementById(`kis-panel-${t}`);
        if (panel) panel.style.display = t === this.activeTab ? "flex" : "none";
      });
    }

    pushUndoSnapshot() {
      if (!this.hasImage) return;
      try {
        const snap = this.workCtx.getImageData(0, 0, this.workCanvas.width, this.workCanvas.height);
        this.undoStack.push(snap);
        if (this.undoStack.length > 8) this.undoStack.shift();
        this.updateHistoryButtons();
      } catch (_) {}
    }

    undo() {
      if (this.undoStack.length === 0) return;
      const snap = this.undoStack.pop();
      this.workCanvas.width = snap.width;
      this.workCanvas.height = snap.height;
      this.workCtx.putImageData(snap, 0, 0);
      this.updateHistoryButtons();
      this.renderDisplayCanvas();
    }

    resetToOriginal() {
      if (!this.originalImage) return;
      this.pushUndoSnapshot();
      this.setWorkingImage(this.originalImage, false);
    }

    updateHistoryButtons() {
      const undoBtn = document.getElementById("kis-undo-btn");
      const resetBtn = document.getElementById("kis-reset-btn");
      if (undoBtn) undoBtn.disabled = this.undoStack.length === 0;
      if (resetBtn) resetBtn.disabled = !this.hasImage;
    }

    loadImageFromFile(file) {
      if (!file || !file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result) this.loadImageFromUrl(String(reader.result));
      };
      reader.readAsDataURL(file);
    }

    loadImageFromUrl(url) {
      if (!url) return;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        this.originalImage = img;
        this.undoStack = [];
        this.setWorkingImage(img, true);
      };
      img.onerror = () => alert("تعذر تحميل الصورة المختارة.");
      img.src = url;
    }

    setWorkingImage(img, clearUndo = false) {
      const maxDim = 1600;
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
      this.workCanvas.width = w;
      this.workCanvas.height = h;
      this.workCtx.clearRect(0, 0, w, h);
      this.workCtx.drawImage(img, 0, 0, w, h);
      this.hasImage = true;

      if (clearUndo) this.undoStack = [];
      this.updateHistoryButtons();
      this.updateCanvasHint();
      this.renderDisplayCanvas();
    }

    updateCanvasHint() {
      const hint = document.getElementById("kis-canvas-hint");
      if (!hint) return;
      if (!this.hasImage) hint.textContent = "اختر صورة أو ولّد صورة AI للبدء";
      else if (this.touchEraseMode) hint.textContent = "المس أي جزء من الخلفية لإزالته فوراً";
      else if (this.overlayText.trim()) hint.textContent = "اسحب النص بالإصبع لتغيير مكانه";
      else hint.textContent = `${this.workCanvas.width} × ${this.workCanvas.height} px`;
    }

    async generateAiAsset(isBackground = false) {
      const promptInput = document.getElementById(isBackground ? "kis-ai-bg-prompt" : "kis-ai-prompt");
      const btn = document.getElementById(isBackground ? "kis-gen-ai-bg-btn" : "kis-ai-gen-btn");
      const prompt = (promptInput?.value || "").trim();

      if (!prompt) {
        alert(isBackground ? "اكتب وصفاً للخلفية أولاً." : "اكتب وصفاً للصورة أولاً.");
        return;
      }

      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري التوليد...';

      try {
        const res = await fetch(this.getWorkerUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "image", prompt, width: 1024, height: 1024 })
        });
        const data = await res.json();
        const first = Array.isArray(data?.images) && data.images[0] ? data.images[0] : data;
        const dataUrl =
          typeof first === "string"
            ? first
            : first.dataUrl || (first.imageBase64 ? `data:${first.mimeType || "image/jpeg"};base64,${first.imageBase64}` : "");

        if (!dataUrl) {
          alert("لم يتم استلام صورة من الخادم، حاول بوصف أوضح.");
          return;
        }

        if (isBackground) {
          const bgImg = new Image();
          bgImg.onload = () => {
            this.bgCustomImage = bgImg;
            this.bgType = "image";
            const sel = document.getElementById("kis-bg-type");
            if (sel) sel.value = "image";
            this.syncBgOptionPanels();
            this.renderDisplayCanvas();
          };
          bgImg.src = dataUrl;
        } else {
          this.loadImageFromUrl(dataUrl);
        }
      } catch (err) {
        alert("تعذر توليد الصورة: " + (err?.message || "خطأ في الاتصال"));
      } finally {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    }

    autoRemoveBackground() {
      if (!this.hasImage) {
        alert("أضف صورة أولاً.");
        return;
      }

      this.pushUndoSnapshot();
      const w = this.workCanvas.width;
      const h = this.workCanvas.height;
      const imgData = this.workCtx.getImageData(0, 0, w, h);
      const data = imgData.data;

      const seeds = [];
      const borderPoints = [
        [2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3],
        [Math.floor(w / 2), 2], [Math.floor(w / 2), h - 3],
        [2, Math.floor(h / 2)], [w - 3, Math.floor(h / 2)]
      ];

      const sampleColors = [];
      for (const [bx, by] of borderPoints) {
        if (bx < 0 || by < 0 || bx >= w || by >= h) continue;
        const idx = (by * w + bx) * 4;
        if (data[idx + 3] > 20) {
          sampleColors.push([data[idx], data[idx + 1], data[idx + 2]]);
          seeds.push([bx, by]);
        }
      }

      if (sampleColors.length === 0) return;

      const uniqueTargets = [];
      for (const col of sampleColors) {
        const exists = uniqueTargets.some(
          (u) => Math.hypot(u[0] - col[0], u[1] - col[1], u[2] - col[2]) < 28
        );
        if (!exists) uniqueTargets.push(col);
      }

      this.floodRemoveColors(imgData, seeds, uniqueTargets, this.bgTolerance, this.bgFeather);
      this.workCtx.putImageData(imgData, 0, 0);
      this.renderDisplayCanvas();
    }

    removeColorAtPoint(normX, normY) {
      if (!this.hasImage) return;
      const w = this.workCanvas.width;
      const h = this.workCanvas.height;
      const sx = Math.min(w - 1, Math.max(0, Math.floor(normX * w)));
      const sy = Math.min(h - 1, Math.max(0, Math.floor(normY * h)));

      const imgData = this.workCtx.getImageData(0, 0, w, h);
      const idx = (sy * w + sx) * 4;
      if (imgData.data[idx + 3] === 0) return;

      this.pushUndoSnapshot();
      const targetColor = [imgData.data[idx], imgData.data[idx + 1], imgData.data[idx + 2]];
      this.floodRemoveColors(imgData, [[sx, sy]], [targetColor], this.bgTolerance, this.bgFeather);
      this.workCtx.putImageData(imgData, 0, 0);
      this.renderDisplayCanvas();
    }

    floodRemoveColors(imgData, seeds, targetColors, tolerance, feather) {
      const w = imgData.width;
      const h = imgData.height;
      const data = imgData.data;
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const maxDist = tolerance * 1.75;
      const softDist = maxDist + feather * 1.6;

      const colorDist = (idx) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        let minD = 9999;
        for (let i = 0; i < targetColors.length; i++) {
          const tc = targetColors[i];
          const d = Math.sqrt((r - tc[0]) ** 2 + (g - tc[1]) ** 2 + (b - tc[2]) ** 2);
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
          data[idx + 3] = Math.min(data[idx + 3], Math.round(255 * ratio));
        }
      }
    }

    updateTouchEraseUI() {
      const btn = document.getElementById("kis-touch-rm-bg-btn");
      const canvas = document.getElementById("kis-canvas");
      if (btn) {
        btn.classList.toggle("active-tool", this.touchEraseMode);
        btn.innerHTML = this.touchEraseMode
          ? '<i class="fa-solid fa-check"></i> إيقاف المسح باللمس'
          : '<i class="fa-solid fa-eye-dropper"></i> مسح لون باللمس';
      }
      if (canvas) canvas.classList.toggle("erase-cursor", this.touchEraseMode);
      this.updateCanvasHint();
    }

    cropToAspect(aspectStr) {
      if (!this.hasImage) return;
      const [aw, ah] = aspectStr.split(":").map(Number);
      if (!aw || !ah) return;

      const srcW = this.workCanvas.width;
      const srcH = this.workCanvas.height;
      const targetRatio = aw / ah;
      const currentRatio = srcW / srcH;

      let cropW = srcW;
      let cropH = srcH;
      if (currentRatio > targetRatio) cropW = Math.round(srcH * targetRatio);
      else cropH = Math.round(srcW / targetRatio);

      const sx = Math.floor((srcW - cropW) / 2);
      const sy = Math.floor((srcH - cropH) / 2);

      this.pushUndoSnapshot();
      const cropped = this.workCtx.getImageData(sx, sy, cropW, cropH);
      this.workCanvas.width = cropW;
      this.workCanvas.height = cropH;
      this.workCtx.putImageData(cropped, 0, 0);
      this.updateCanvasHint();
      this.renderDisplayCanvas();
    }

    transformWorkCanvas(mode) {
      if (!this.hasImage) return;
      this.pushUndoSnapshot();

      const w = this.workCanvas.width;
      const h = this.workCanvas.height;
      const temp = document.createElement("canvas");
      const tCtx = temp.getContext("2d");

      if (mode === "rotate") {
        temp.width = h;
        temp.height = w;
        tCtx.translate(h / 2, w / 2);
        tCtx.rotate(Math.PI / 2);
        tCtx.drawImage(this.workCanvas, -w / 2, -h / 2);
      } else if (mode === "flipH") {
        temp.width = w;
        temp.height = h;
        tCtx.translate(w, 0);
        tCtx.scale(-1, 1);
        tCtx.drawImage(this.workCanvas, 0, 0);
      } else if (mode === "flipV") {
        temp.width = w;
        temp.height = h;
        tCtx.translate(0, h);
        tCtx.scale(1, -1);
        tCtx.drawImage(this.workCanvas, 0, 0);
      }

      this.workCanvas.width = temp.width;
      this.workCanvas.height = temp.height;
      this.workCtx.clearRect(0, 0, temp.width, temp.height);
      this.workCtx.drawImage(temp, 0, 0);
      this.updateCanvasHint();
      this.renderDisplayCanvas();
    }

    compositeToTargetCanvas(targetCanvas, isPreview = true) {
      const ctx = targetCanvas.getContext("2d");

      if (!this.hasImage) {
        targetCanvas.width = 900;
        targetCanvas.height = 560;
        const grad = ctx.createLinearGradient(0, 0, 900, 560);
        grad.addColorStop(0, "#0f172a");
        grad.addColorStop(1, "#1e293b");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 900, 560);

        ctx.fillStyle = "#94a3b8";
        ctx.direction = "rtl";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = 'bold 26px "Cairo", "Tajawal", Tahoma, sans-serif';
        ctx.fillText("اختر صورة من الهاتف أو ولّد صورة AI لتعديلها", 450, 280);
        return;
      }

      const w = this.workCanvas.width;
      const h = this.workCanvas.height;
      targetCanvas.width = w;
      targetCanvas.height = h;
      ctx.clearRect(0, 0, w, h);

      if (this.bgType === "transparent") {
        if (isPreview) {
          const cell = Math.max(16, Math.round(Math.min(w, h) / 28));
          for (let y = 0; y < h; y += cell) {
            for (let x = 0; x < w; x += cell) {
              const even = ((x / cell + y / cell) & 1) === 0;
              ctx.fillStyle = even ? "#1e293b" : "#0f172a";
              ctx.fillRect(x, y, cell, cell);
            }
          }
        }
      } else if (this.bgType === "solid") {
        ctx.fillStyle = this.bgSolidColor || "#ffffff";
        ctx.fillRect(0, 0, w, h);
      } else if (this.bgType === "gradient") {
        const preset = GRADIENT_PRESETS[this.bgGradientKey] || GRADIENT_PRESETS.royal;
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, preset.colors[0]);
        grad.addColorStop(1, preset.colors[1]);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      } else if (this.bgType === "blur" && this.originalImage) {
        ctx.save();
        try { ctx.filter = `blur(${this.bgBlurAmount}px) brightness(0.92)`; } catch (_) {}
        ctx.drawImage(this.originalImage, -20, -20, w + 40, h + 40);
        ctx.restore();
      } else if (this.bgType === "image" && this.bgCustomImage) {
        const bw = this.bgCustomImage.naturalWidth || this.bgCustomImage.width;
        const bh = this.bgCustomImage.naturalHeight || this.bgCustomImage.height;
        const scale = Math.max(w / bw, h / bh);
        const dw = bw * scale;
        const dh = bh * scale;
        ctx.drawImage(this.bgCustomImage, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }

      ctx.save();
      try {
        ctx.filter = `brightness(${this.brightness}%) contrast(${this.contrast}%) saturate(${this.saturation}%) ${this.filterExtra}`.trim();
      } catch (_) {}
      ctx.drawImage(this.workCanvas, 0, 0, w, h);
      ctx.restore();

      if (this.watermarkImg) {
        const lw = this.watermarkImg.naturalWidth || this.watermarkImg.width;
        const lh = this.watermarkImg.naturalHeight || this.watermarkImg.height;
        const targetW = w * this.watermarkScale;
        const targetH = (lh / lw) * targetW;
        const pad = Math.round(w * 0.035);
        ctx.drawImage(this.watermarkImg, w - targetW - pad, pad, targetW, targetH);
      }

      const cleanText = this.overlayText.trim();
      if (cleanText) {
        const isAr = /[\u0600-\u06FF]/.test(cleanText);
        const fontSize = Math.max(24, Math.round(w * this.overlaySizeRatio));

        ctx.save();
        ctx.direction = isAr ? "rtl" : "ltr";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = isAr
          ? `800 ${fontSize}px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif`
          : `800 ${fontSize}px "Poppins", "Segoe UI", Arial, sans-serif`;

        const tx = this.textNormX * w;
        const ty = this.textNormY * h;

        if (this.overlayBg) {
          const textW = Math.min(w * 0.9, ctx.measureText(cleanText).width + fontSize * 0.9);
          const boxH = fontSize * 1.65;
          ctx.fillStyle = "rgba(6, 10, 19, 0.72)";
          ctx.beginPath();
          ctx.roundRect(tx - textW / 2, ty - boxH / 2, textW, boxH, 12);
          ctx.fill();
        }

        ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.1));
        ctx.strokeStyle = "rgba(0, 0, 0, 0.92)";
        ctx.strokeText(cleanText, tx, ty, w * 0.88);

        ctx.fillStyle = this.overlayColor || "#ffffff";
        ctx.fillText(cleanText, tx, ty, w * 0.88);
        ctx.restore();
      }
    }

    renderDisplayCanvas() {
      const displayCanvas = document.getElementById("kis-canvas");
      if (!displayCanvas) return;
      this.compositeToTargetCanvas(displayCanvas, true);
    }

    buildCleanExportDataUrl() {
      const exportCanvas = document.createElement("canvas");
      this.compositeToTargetCanvas(exportCanvas, false);

      const usePng = this.bgType === "transparent";
      const mime = usePng ? "image/png" : "image/jpeg";
      const dataUrl = usePng
        ? exportCanvas.toDataURL("image/png")
        : exportCanvas.toDataURL("image/jpeg", 0.95);

      this.lastExportDataUrl = dataUrl;
      this.lastExportMime = mime;
      return { dataUrl, mime, ext: usePng ? "png" : "jpg" };
    }

    async exportFinalImage() {
      if (!this.hasImage) {
        alert("أضف صورة أولاً قبل الحفظ.");
        return;
      }

      const btn = document.getElementById("kis-export-btn");
      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';

      try {
        const { dataUrl, ext } = this.buildCleanExportDataUrl();
        const fileName = `karam-photo-${Date.now()}.${ext}`;

        if (window.KaramAI?.saveMediaFile) {
          await window.KaramAI.saveMediaFile(dataUrl, fileName);
        } else {
          const a = document.createElement("a");
          a.href = dataUrl;
          a.download = fileName;
          a.click();
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = oldHtml;
      }
    }

    sendToChat() {
      if (!this.hasImage || !window.KaramAI) {
        alert("أضف صورة أولاً.");
        return;
      }
      const { dataUrl } = this.buildCleanExportDataUrl();
      const container = document.getElementById("chat-messages");
      const welcome = document.getElementById("welcome-screen");
      if (welcome) welcome.style.display = "none";

      if (container) {
        const row = document.createElement("div");
        row.className = "msg-row model";
        row.innerHTML = `
          <div class="model-msg-container">
            <div class="model-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
            <div class="model-content-body">
              <strong style="color:#38bdf8;">✨ تم تعديل الصورة في استوديو Karam AI:</strong>
              <img class="chat-media-img" src="${dataUrl}" alt="صورة معدلة" onclick="window.KaramAI?.openLightbox(this.src)" />
              <div style="margin-top:6px;">
                <button type="button" class="msg-mini-btn ai-dl-btn" onclick="window.KaramAI?.downloadBubbleImage(this)">
                  <i class="fa-solid fa-download"></i> تحميل الصورة بجودة كاملة
                </button>
              </div>
            </div>
          </div>
        `;
        container.appendChild(row);
        window.KaramAI.scrollToBottom?.();
      }
      this.close();
    }

    sendToVideoStudio() {
      if (!this.hasImage) {
        alert("أضف صورة أولاً.");
        return;
      }
      if (!window.KaramVideoStudio) {
        alert("استوديو الفيديو غير محمّل في الصفحة.");
        return;
      }
      const { dataUrl } = this.buildCleanExportDataUrl();
      const img = new Image();
      img.onload = () => {
        window.KaramVideoStudio.slides.push({
          id: "imgst_" + Date.now(),
          img,
          dataUrl,
          caption: ""
        });
        this.close();
        window.KaramVideoStudio.open({ mode: "create" });
        window.KaramVideoStudio.renderSlidesStrip();
        window.KaramVideoStudio.renderStaticPreview();
      };
      img.src = dataUrl;
    }

    syncBgOptionPanels() {
      const solid = document.getElementById("kis-bg-solid-opts");
      const grad = document.getElementById("kis-bg-grad-opts");
      const blur = document.getElementById("kis-bg-blur-opts");
      const imgOpts = document.getElementById("kis-bg-img-opts");

      if (solid) solid.style.display = this.bgType === "solid" ? "flex" : "none";
      if (grad) grad.style.display = this.bgType === "gradient" ? "flex" : "none";
      if (blur) blur.style.display = this.bgType === "blur" ? "flex" : "none";
      if (imgOpts) imgOpts.style.display = this.bgType === "image" ? "flex" : "none";
    }

    bindEvents() {
      document.getElementById("kis-close-btn")?.addEventListener("click", () => this.close());
      document.getElementById("kis-undo-btn")?.addEventListener("click", () => this.undo());
      document.getElementById("kis-reset-btn")?.addEventListener("click", () => this.resetToOriginal());

      document.querySelectorAll(".kis-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => this.switchTab(btn.dataset.kisTab));
      });

      document.getElementById("kis-pick-img-btn")?.addEventListener("click", () => {
        document.getElementById("kis-img-input")?.click();
      });
      document.getElementById("kis-img-input")?.addEventListener("change", (e) => {
        this.loadImageFromFile(e.target.files?.[0]);
        e.target.value = "";
      });

      document.getElementById("kis-cam-img-btn")?.addEventListener("click", () => {
        document.getElementById("kis-cam-input")?.click();
      });
      document.getElementById("kis-cam-input")?.addEventListener("change", (e) => {
        this.loadImageFromFile(e.target.files?.[0]);
        e.target.value = "";
      });

      document.getElementById("kis-auto-enhance-btn")?.addEventListener("click", () => {
        if (!this.hasImage) {
          alert("أضف صورة أولاً.");
          return;
        }
        this.pushUndoSnapshot();
        this.enhanceImagePixels(this.workCanvas, 1.0);
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-ai-gen-btn")?.addEventListener("click", () => this.generateAiAsset(false));
      document.getElementById("kis-gen-ai-bg-btn")?.addEventListener("click", () => this.generateAiAsset(true));

      document.getElementById("kis-auto-rm-bg-btn")?.addEventListener("click", () => this.autoRemoveBackground());
      document.getElementById("kis-touch-rm-bg-btn")?.addEventListener("click", () => {
        if (!this.hasImage) {
          alert("أضف صورة أولاً.");
          return;
        }
        this.touchEraseMode = !this.touchEraseMode;
        this.updateTouchEraseUI();
      });

      document.getElementById("kis-tol-range")?.addEventListener("input", (e) => {
        this.bgTolerance = parseInt(e.target.value, 10) || 36;
        document.getElementById("kis-tol-lbl").textContent = String(this.bgTolerance);
      });

      document.getElementById("kis-feather-range")?.addEventListener("input", (e) => {
        this.bgFeather = parseInt(e.target.value, 10) || 0;
        document.getElementById("kis-feather-lbl").textContent = String(this.bgFeather);
      });

      document.getElementById("kis-bg-type")?.addEventListener("change", (e) => {
        this.bgType = e.target.value;
        this.syncBgOptionPanels();
        this.renderDisplayCanvas();
      });

      document.querySelectorAll(".kis-swatch").forEach((sw) => {
        sw.addEventListener("click", () => {
          this.bgSolidColor = sw.dataset.color || "#ffffff";
          const picker = document.getElementById("kis-bg-color-picker");
          if (picker) picker.value = this.bgSolidColor;
          this.renderDisplayCanvas();
        });
      });

      document.getElementById("kis-bg-color-picker")?.addEventListener("input", (e) => {
        this.bgSolidColor = e.target.value;
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-bg-grad-select")?.addEventListener("change", (e) => {
        this.bgGradientKey = e.target.value;
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-bg-blur-range")?.addEventListener("input", (e) => {
        this.bgBlurAmount = parseInt(e.target.value, 10) || 18;
        document.getElementById("kis-bg-blur-lbl").textContent = `${this.bgBlurAmount}px`;
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-pick-bg-img-btn")?.addEventListener("click", () => {
        document.getElementById("kis-bg-img-input")?.click();
      });
      document.getElementById("kis-bg-img-input")?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (file && file.type.startsWith("image/")) {
          const r = new FileReader();
          r.onload = () => {
            const im = new Image();
            im.onload = () => {
              this.bgCustomImage = im;
              this.renderDisplayCanvas();
            };
            im.src = String(r.result || "");
          };
          r.readAsDataURL(file);
        }
        e.target.value = "";
      });

      document.getElementById("kis-filter-preset")?.addEventListener("change", (e) => {
        const p = FILTER_PRESETS[e.target.value] || FILTER_PRESETS.none;
        this.brightness = p.b;
        this.contrast = p.c;
        this.saturation = p.s;
        this.filterExtra = p.extra;

        document.getElementById("kis-bright-range").value = String(p.b);
        document.getElementById("kis-contrast-range").value = String(p.c);
        document.getElementById("kis-sat-range").value = String(p.s);
        document.getElementById("kis-bright-lbl").textContent = `${p.b}%`;
        document.getElementById("kis-contrast-lbl").textContent = `${p.c}%`;
        document.getElementById("kis-sat-lbl").textContent = `${p.s}%`;
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-bright-range")?.addEventListener("input", (e) => {
        this.brightness = parseInt(e.target.value, 10) || 100;
        document.getElementById("kis-bright-lbl").textContent = `${this.brightness}%`;
        this.renderDisplayCanvas();
      });
      document.getElementById("kis-contrast-range")?.addEventListener("input", (e) => {
        this.contrast = parseInt(e.target.value, 10) || 100;
        document.getElementById("kis-contrast-lbl").textContent = `${this.contrast}%`;
        this.renderDisplayCanvas();
      });
      document.getElementById("kis-sat-range")?.addEventListener("input", (e) => {
        this.saturation = parseInt(e.target.value, 10) || 100;
        document.getElementById("kis-sat-lbl").textContent = `${this.saturation}%`;
        this.renderDisplayCanvas();
      });

      document.querySelectorAll("[data-kis-aspect]").forEach((btn) => {
        btn.addEventListener("click", () => this.cropToAspect(btn.dataset.kisAspect));
      });
      document.getElementById("kis-rotate-btn")?.addEventListener("click", () => this.transformWorkCanvas("rotate"));
      document.getElementById("kis-flip-h-btn")?.addEventListener("click", () => this.transformWorkCanvas("flipH"));
      document.getElementById("kis-flip-v-btn")?.addEventListener("click", () => this.transformWorkCanvas("flipV"));

      document.getElementById("kis-text-input")?.addEventListener("input", (e) => {
        this.overlayText = e.target.value;
        this.updateCanvasHint();
        this.renderDisplayCanvas();
      });
      document.getElementById("kis-text-color")?.addEventListener("input", (e) => {
        this.overlayColor = e.target.value;
        this.renderDisplayCanvas();
      });
      document.getElementById("kis-text-size")?.addEventListener("input", (e) => {
        this.overlaySizeRatio = parseFloat(e.target.value) || 0.055;
        const lbl = document.getElementById("kis-text-size-lbl");
        if (lbl) {
          lbl.textContent =
            this.overlaySizeRatio < 0.045 ? "صغير" : this.overlaySizeRatio > 0.08 ? "كبير" : "متوسط";
        }
        this.renderDisplayCanvas();
      });
      document.getElementById("kis-text-bg")?.addEventListener("change", (e) => {
        this.overlayBg = e.target.checked;
        this.renderDisplayCanvas();
      });

      document.getElementById("kis-pick-logo-btn")?.addEventListener("click", () => {
        document.getElementById("kis-logo-input")?.click();
      });
      document.getElementById("kis-logo-input")?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (file && file.type.startsWith("image/")) {
          const r = new FileReader();
          r.onload = () => {
            const im = new Image();
            im.onload = () => {
              this.watermarkImg = im;
              const clearBtn = document.getElementById("kis-clear-logo-btn");
              if (clearBtn) clearBtn.style.display = "inline-flex";
              this.renderDisplayCanvas();
            };
            im.src = String(r.result || "");
          };
          r.readAsDataURL(file);
        }
        e.target.value = "";
      });
      document.getElementById("kis-clear-logo-btn")?.addEventListener("click", () => {
        this.watermarkImg = null;
        const clearBtn = document.getElementById("kis-clear-logo-btn");
        if (clearBtn) clearBtn.style.display = "none";
        this.renderDisplayCanvas();
      });

      const canvas = document.getElementById("kis-canvas");
      const getNormCoords = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect();
        return {
          nx: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
          ny: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height))
        };
      };

      canvas?.addEventListener("pointerdown", (e) => {
        if (!this.hasImage) return;
        const { nx, ny } = getNormCoords(e.clientX, e.clientY);

        if (this.touchEraseMode) {
          this.removeColorAtPoint(nx, ny);
          return;
        }

        if (this.overlayText.trim()) {
          this.isDraggingText = true;
          this.textNormX = nx;
          this.textNormY = ny;
          this.renderDisplayCanvas();
        }
      });

      canvas?.addEventListener("pointermove", (e) => {
        if (!this.isDraggingText) return;
        const { nx, ny } = getNormCoords(e.clientX, e.clientY);
        this.textNormX = nx;
        this.textNormY = ny;
        this.renderDisplayCanvas();
      });

      window.addEventListener("pointerup", () => {
        this.isDraggingText = false;
      });

      document.getElementById("kis-export-btn")?.addEventListener("click", () => this.exportFinalImage());
      document.getElementById("kis-send-chat-btn")?.addEventListener("click", () => this.sendToChat());
      document.getElementById("kis-to-video-btn")?.addEventListener("click", () => this.sendToVideoStudio());
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    window.KaramImageStudio = new KaramImageStudioCore();
  });
})();
