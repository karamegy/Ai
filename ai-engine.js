/**
 * ai-engine.js
 * محرك Karam AI الكامل (يدعم الصور + تحسين الجودة HD محلياً + تحويل الصور المرفقة إلى فيديو + تعديل الصور وتغيير الخلفية بدمج الرؤية الحاسوبية مع Media Worker + الكتابة العربية المتصلة والإنجليزية + الفيديو الحقيقي + الكاميرا + Karam Live + Google Workspace + YouTube + البحث الحي)
 */
const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyqy1lsQ98qXetXpyHldTGrFOEMoADgwwH17SDvwS0B1JxuACZK6z0DBlJ3UiwQM8wj/exec";
const LEGACY_GAS_URLS = [
  "https://script.google.com/macros/s/AKfycbyoOkkX27LATF_rZnFQj_Y8mVaOFG3sYqfTWgmCQrj-EVdqFJ17Nsgn7noFSLJvLspc/exec",
  "https://script.google.com/macros/s/AKfycbwCci8vLV23wITM3rH_PEIFhU8IbKp-s5jUFJoKP8-Zr8LUWI-jis_jQIQ2LIU1hccX/exec",
  "https://script.google.com/macros/s/AKfycbxzvuzGZB62fqrOFdOlV3XAXC9XsJzGRnt4N7KpD0PSSFM0dXDK_o6x20Hmi2o7gbmh/exec"
];

const MEDIA_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FLASH_MODEL = "gemini-3-flash-preview";
const FALLBACK_FLASH_MODEL = "gemini-2.5-flash";
const OWNER_EMAIL = "haretg@gmail.com";

function isOwnerEmail(email) {
  return (email || "").trim().toLowerCase() === OWNER_EMAIL;
}

function resolveValidGasUrl(candidateUrl) {
  const clean = (candidateUrl || "").trim();
  if (clean && clean.includes("/exec") && !LEGACY_GAS_URLS.includes(clean)) {
    return clean;
  }
  return DEFAULT_GAS_URL;
}

function resolveValidModel(candidateModel, isOwner = false) {
  const clean = (candidateModel || "").trim();
  if (isOwner && clean === FLASH_MODEL) {
    return FLASH_MODEL;
  }
  return DEFAULT_MODEL;
}

class KaramAiAssistant {
  constructor() {
    this.keys = {
      gasUrl: "karam_ai_gas_endpoint",
      model: "karam_ai_selected_model",
      systemPrompt: "karam_ai_system_prompt",
      voiceEnabled: "karam_ai_voice_enabled",
      voiceAutoSend: "karam_ai_voice_auto_send",
      voiceRate: "karam_ai_voice_rate",
      localChats: "karam_ai_local_chats"
    };

    this.userEmail = window.KaramFirebase?.getUserEmail?.() || "";
    this.mediaWorkerUrl = MEDIA_WORKER_URL;

    const savedUrl = (localStorage.getItem(this.keys.gasUrl) || "").trim();
    this.gasUrl = resolveValidGasUrl(savedUrl);
    if (this.gasUrl !== savedUrl) {
      localStorage.setItem(this.keys.gasUrl, this.gasUrl);
    }

    const savedModel = (localStorage.getItem(this.keys.model) || "").trim();
    this.model = resolveValidModel(savedModel, this.isOwnerUser());
    if (this.model !== savedModel) {
      localStorage.setItem(this.keys.model, this.model);
    }

    this.systemPrompt = localStorage.getItem(this.keys.systemPrompt) || "";
    this.voiceEnabled = localStorage.getItem(this.keys.voiceEnabled) !== "false";
    this.voiceAutoSend = localStorage.getItem(this.keys.voiceAutoSend) !== "false";
    this.voiceRate = parseFloat(localStorage.getItem(this.keys.voiceRate) || "1.0") || 1.0;

    this.sessions = this.loadLocalChats();
    this.activeSessionId = null;
    this.pendingAttachment = null;
    this.lastImageBase64 = "";
    this.isBusy = false;
    this._mpSegmenter = null;
    this._mpSegmenterFailed = false;

    // الصوت العربي (TTS & STT)
    this.arabicVoice = null;
    this.isSpeaking = false;
    this.recognition = null;
    this.isListening = false;
    this.sttPrefix = "";
    this.sttConfirmed = "";

    // حالة وضع Karam Live (صوت وكاميرا حية)
    this.isLiveActive = false;
    this.liveMuted = false;
    this.liveMicPaused = false;
    this.liveShowCaptions = true;
    this.liveCameraStream = null;
    this.liveCameraFacing = "environment";
    this.liveSilenceTimer = null;

    this.init();

    // ربط فوري مع نواة KaramCore إذا كانت محملة مسبقاً
    if (window.KaramCore && typeof window.KaramCore.attachToAssistant === "function") {
      setTimeout(() => window.KaramCore.attachToAssistant(this), 0);
    }
  }

  isOwnerUser() {
    return isOwnerEmail(this.userEmail) || Boolean(window.KaramFirebase?.isOwner?.());
  }

  init() {
    this.initMobileViewportFix();
    this.initSpeechSynthesis();
    this.initSpeechRecognition();
    this.bindEvents();
    this.syncSettingsToInputs();
    this.renderSidebarHistory();

    const preloaded = window.KaramFirebase?.getAiSettings?.();
    if (preloaded) {
      this.applySettings(preloaded);
    }
  }

  initMobileViewportFix() {
    const updateHeight = () => {
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      if (vh > 0) {
        document.documentElement.style.setProperty("--app-height", `${vh}px`);
      }
    };
    updateHeight();
    window.addEventListener("resize", updateHeight);
    window.visualViewport?.addEventListener("resize", updateHeight);
  }

  // ================= معالجة التواريخ والتوقيت المحلي =================
  getLocalTimezoneOffset() {
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMin);
    const hh = String(Math.floor(abs / 60)).padStart(2, "0");
    const mm = String(abs % 60).padStart(2, "0");
    return `${sign}${hh}:${mm}`;
  }

  formatDateWithOffset(dateObj, tzOffset) {
    const match = (tzOffset || "").match(/^([+-])(\d{2}):(\d{2})$/);
    const sign = match && match[1] === "-" ? -1 : 1;
    const offMins = match ? sign * (parseInt(match[2], 10) * 60 + parseInt(match[3], 10)) : 120;
    const local = new Date(dateObj.getTime() + offMins * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return (
      `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
      `T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}${tzOffset || "+02:00"}`
    );
  }

  normalizeDateTime(rawVal) {
    if (!rawVal || typeof rawVal !== "string") return "";
    const tzOffset = this.getLocalTimezoneOffset();
    let s = rawVal
      .trim()
      .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);

    if (!s || s === "..." || s.includes("YYYY")) return "";

    s = s.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})/, "$1T$2");
    s = s.replace(/T(\d):(\d{2})/, "T0$1:$2");

    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      s += `T09:00:00${tzOffset}`;
    }

    s = s.replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?!:\d{2})/, "$1:00");

    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) {
      s += tzOffset;
    }

    const parsed = new Date(s);
    return Number.isNaN(parsed.getTime()) ? "" : s;
  }

  // ================= تمييز طلبات تحسين الجودة vs تحويل الصورة لفيديو vs تغيير الخلفية vs التعديل =================
  isEnhanceQualityRequest(text) {
    const clean = String(text || "").trim();
    if (!clean) return false;

    if (/(?:فيديو|مقطع|كليب|انيميشن|أنيميشن|خلفية|خلفيه|مشابه|مشال|شبيه|كارتون|كرتون|أنمي|انمي|بدلة|بدله|لبس|ملابس|مكان|سفر|نيويورك|باريس|دبي|بحر|مكتب|غابة|مالديف)/i.test(clean)) {
      return false;
    }

    return /(?:ظبط|اضبط|حسن|حسّن|وضح|وضّح|نقي|نقّي|صفي|صفّي|رمم|رمّم|كبر|كبّر|ارفع|عالج|نور|نوّر)\s*(?:لي\s*)?(?:جود[ةه]|الجود[ةه]|اضاء[ةه]|إضاء[ةه]|الاضاء[ةه]|الإضاء[ةه]|الوان|ألوان|ملامح|دق[ةه]|الصور[ةه]|صوره|صورة|ها)|(?:خليها|اجعلها|حولها)\s*(?:hd|4k|عالية\s*الجودة|واضحة|نقية)|(?:enhance|upscale|sharpen|denoise|fix\s+quality|hd)\b/i.test(clean);
  }

  isImageToVideoRequest(text, hasFreshAttachment = false) {
    const clean = String(text || "").trim();
    if (!clean) return false;

    if (/(?:يوتيوب|اليوتيوب|youtube|أغنية|اغنية|أغاني|اغاني|شغل\s+لي|اسمع)/i.test(clean)) {
      return false;
    }

    const asksVideo =
      /(?:فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد|ستوري|انيميشن|أنيميشن|كليب|ريلز|تحريك|حرك|حرّك|video|animate|animation|motion|reel|storyboard)/i.test(clean);

    if (!asksVideo) return false;

    if (hasFreshAttachment) {
      return true;
    }

    return /(?:الصور[ةه]|صورتي|صورنا|دي|هذه|المرفقة|السابقة|حولها|حوّلها|خليها|اجعلها|اعملها|صممها|حركها|حرّكها|this\s+(?:photo|image)|my\s+(?:photo|image)|from\s+(?:this|the)\s+(?:photo|image))/i.test(clean);
  }

  isBackgroundChangeRequest(text) {
    const clean = String(text || "").trim();
    if (!clean) return false;

    if (/(?:فيديو|مقطع|كارتون|كرتون|أنمي|انمي|رسم|زيتي|بدلة|بدله|ملابس|لبس|cartoon|anime|painting|video)/i.test(clean)) {
      return false;
    }

    return /(?:غير|غيّر|بدل|بدّل|اجعل|خلي|خلّي|ضف|ضيف|ركب|ركّب)\s*(?:لي\s*)?(?:ال)?خلفي[ةه]|(?:خلفي[ةه]\s+(?:الصور[ةه]|جديدة|تانية|أخرى|في|بـ|لـ))|(?:حطني|خليني|ضعني|انقلني|وديني|سفرني|صورني|خليها|اجعلها|اعمل\s+صورتي|صمم\s+صورتي)\s+(?:في|على|أمام|قدام|بجانب|وسط|عند)\s+\S+|(?:change|replace|swap|edit)\s+(?:the\s+)?background/i.test(clean);
  }

  isImageEditOrSimilarRequest(text, hasFreshAttachment = false) {
    const clean = String(text || "").trim();
    if (!clean) return false;

    if (this.isImageToVideoRequest(clean, hasFreshAttachment)) return false;
    if (this.isBackgroundChangeRequest(clean)) return true;

    return /(?:مشابه[ةه]?|مشال[ةه]?|شبيه[ةه]?|زيها|زيه|زيي|نفس\s+(?:الشخص|الأشخاص|الاشخاص|الملامح|الصور[ةه]|الوجه|الشكل|الوقفة)|صورتي|صورنا|الصور[ةه]\s+(?:دي|هذه|المرفقة|السابقة)|عدل\s+(?:على\s+|في\s+)?(?:ال)?صور[ةه]|عدّل\s+(?:على\s+|في\s+)?(?:ال)?صور[ةه]|حول\s+(?:ال)?صور[ةه]|حوّل\s+(?:ال)?صور[ةه]|حولها|حوّلها|خليها|البسني|لبسني|حطني|خليني|ضعني|similar\s+to\s+(?:my|this)\s+(?:photo|image)|edit\s+(?:this\s+)?(?:photo|image)|recreate)/i.test(clean);
  }

  // ================= الكشف الفوري عن طلبات توليد الصور الجديدة والفيديو (عربي + إنجليزي) =================
  detectAiMediaGenerationRequest(text) {
    const clean = String(text || "").trim();
    if (!clean) return null;

    if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|\bapi\b|\bgs\b|\bjs\b|\bhtml\b|github|worker|وركر)/i.test(clean)) {
      return null;
    }

    if (/(?:يوتيوب|اليوتيوب|youtube|أغنية|اغنية|أغاني|اغاني|شغل\s+لي|اسمع)/i.test(clean)) {
      return null;
    }

    if (
      this.lastImageBase64 &&
      (this.isImageToVideoRequest(clean, false) ||
        this.isImageEditOrSimilarRequest(clean, false) ||
        this.isEnhanceQualityRequest(clean))
    ) {
      return null;
    }

    const isAiVideoGen =
      /(?:اصنع|أنشئ|انشئ|ولد|اعمل|اعملي|صمم|صمملي|انتج|أنتج|حول|حوّل|اجعل|خلي|خلّي|تخيل)\s+(?:لي\s+)?(?:هذه\s+|دي\s+)?(?:ال)?(?:صورة|صوره|صور)?\s*(?:إلى\s+|الى\s+|لـ\s*|ل)?(?:فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد)/i.test(clean) ||
      /(?:فيديو\s+بالذكاء\s+الاصطناعي|قصة\s+مصورة|ستوري\s+بورد|storyboard)/i.test(clean) ||
      /^(?:create|generate|make|produce)\s+(?:an?\s+)?(?:ai\s+)?(?:video|animation|storyboard)\b/i.test(clean);

    if (isAiVideoGen) {
      const topic = clean
        .replace(/^(?:من\s+فضلك|لو\s+سمحت|يا\s+صديقي|صديقي|please)[،!؟.,\s]*/gi, "")
        .replace(/(?:عايز|عاوز|محتاج|اريد|أريد)?\s*(?:تعمل|تصنع|تنشئ|تولد|اصنع|أنشئ|انشئ|ولد|اعمل|اعملي|صمم|صمملي|انتج|أنتج|حول|حوّل)\s+(?:لي\s+)?(?:هذه\s+|دي\s+)?(?:ال)?(?:صورة|صوره|صور)?\s*(?:إلى\s+|الى\s+|لـ\s*|ل)?(?:فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد)\s*(?:قصير\s+)?(?:عن\s+|بخصوص\s+|لـ\s*|ل)?/gi, "")
        .replace(/^(?:create|generate|make|produce)\s+(?:an?\s+)?(?:ai\s+)?(?:video|animation|storyboard)\s*(?:about|of|for)?\s*/i, "")
        .replace(/(?:بالذكاء\s+الاصطناعي|بلذكاء\s+الصناعي|\bai\b)/gi, "")
        .replace(/\s+/g, " ")
        .trim() || clean;

      return { type: "video", prompt: topic };
    }

    const isAiImageGen =
      /(?:ارسم|ارسملي|صمم|صمملي|ولد|أنشئ|انشئ|اعمل|اعملي|تخيل|ابتكر)\s+(?:لي\s+)?(?:صورة|صوره|صور|لوجو|شعار|بوستر|إعلان|اعلان|رسمة|تصميم|غلاف|أيقونة|ايقونة|خلفي[ةه])/i.test(clean) ||
      /^(?:ارسم|ارسملي|تخيل)\s+\S+/i.test(clean) ||
      /^(?:اكتب)\s+(?:لي\s+)?(?:اسم|كلمة|عبارة|نص|على\s+صورة|فوق\s+صورة|\S+\s+(?:بالعربي|بالعربية|بلعربي|بالإنجليزية|بالانجليزي))/i.test(clean) ||
      /(?:صورة\s+بالذكاء\s+الاصطناعي|توليد\s+صورة)/i.test(clean) ||
      /^(?:draw|paint|design|illustrate|generate|create|make)\s+(?:an?\s+)?(?:image|picture|photo|logo|poster|banner|art|wallpaper)\b/i.test(clean) ||
      /^(?:draw|paint|illustrate)\s+\S+/i.test(clean) ||
      /^(?:write|render)\s+(?:the\s+)?(?:name|text|word)?\s*["']?[^"'\n]{1,60}["']?\s+(?:in\s+arabic|in\s+english|on\s+(?:an?\s+)?image)/i.test(clean);

    if (isAiImageGen) {
      const prompt = clean
        .replace(/^(?:من\s+فضلك|لو\s+سمحت|يا\s+صديقي|صديقي|please)[،!؟.,\s]*/gi, "")
        .replace(/^(?:عايز|عاوز|محتاج|اريد|أريد)?\s*(?:ترسم|تصمم|تنشئ|تولد|ارسم|ارسملي|صمم|صمملي|ولد|أنشئ|انشئ|اعمل|اعملي|تخيل|ابتكر)\s+(?:لي\s+)?(?:صورة|صوره|صور|رسمة)?\s*(?:عن\s+|لـ\s*|ل)?/gi, "")
        .replace(/^(?:draw|paint|design|illustrate|generate|create|make)\s+(?:an?\s+)?(?:image|picture|photo|art)\s*(?:of|about|for)?\s*/i, "")
        .replace(/(?:بالذكاء\s+الاصطناعي|بلذكاء\s+الصناعي|\bai\b)/gi, "")
        .replace(/\s+/g, " ")
        .trim() || clean;

      return { type: "image", prompt };
    }

    return null;
  }

  // ================= تحسين جودة الصورة المرفقة HD محلياً بالبكسلات مع الحفاظ التام على الملامح =================
  async enhanceImageQualityHD(base64Data) {
    const cleanB64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) return "";

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = Math.max(img.width, img.height);
        const scale = maxSide < 1400 ? Math.min(1.5, 1600 / Math.max(1, maxSide)) : 1.0;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);

        try {
          const imgData = ctx.getImageData(0, 0, w, h);
          const src = imgData.data;

          const contrastFactor = 1.12;
          const brightnessLift = 7;
          const satFactor = 1.12;

          for (let i = 0; i < src.length; i += 4) {
            let r = (src[i] - 128) * contrastFactor + 128 + brightnessLift;
            let g = (src[i + 1] - 128) * contrastFactor + 128 + brightnessLift;
            let b = (src[i + 2] - 128) * contrastFactor + 128 + brightnessLift;

            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            r = lum + (r - lum) * satFactor;
            g = lum + (g - lum) * satFactor;
            b = lum + (b - lum) * satFactor;

            src[i] = r < 0 ? 0 : r > 255 ? 255 : r;
            src[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
            src[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
          }

          const out = new Uint8ClampedArray(src);
          const mix = 0.32;

          for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
              const idx = (y * w + x) * 4;
              for (let c = 0; c < 3; c++) {
                const center = src[idx + c] * 5;
                const neighbors =
                  src[idx - 4 + c] +
                  src[idx + 4 + c] +
                  src[idx - w * 4 + c] +
                  src[idx + w * 4 + c];
                const sharp = center - neighbors;
                const val = src[idx + c] * (1 - mix) + sharp * mix;
                out[idx + c] = val < 0 ? 0 : val > 255 ? 255 : val;
              }
            }
          }

          imgData.data.set(out);
          ctx.putImageData(imgData, 0, 0);
        } catch (_) {}

        resolve(canvas.toDataURL("image/jpeg", 0.95));
      };
      img.onerror = () => resolve(`data:image/jpeg;base64,${cleanB64}`);
      img.src = `data:image/jpeg;base64,${cleanB64}`;
    });
  }

  // ================= إنشاء لقطة سينمائية مقربة من الصورة الحقيقية لإثراء مشاهد الفيديو =================
  async createCinematicCropDataUrl(base64Data, mode = "closeup") {
    const cleanB64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) return "";

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = img.width;
        const h = img.height;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (mode === "closeup") {
          const cropScale = 0.82;
          const sw = Math.round(w * cropScale);
          const sh = Math.round(h * cropScale);
          const sx = Math.round((w - sw) / 2);
          const sy = Math.round((h - sh) * 0.25);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
          ctx.fillStyle = "rgba(245, 158, 11, 0.07)";
          ctx.fillRect(0, 0, w, h);
        } else {
          ctx.drawImage(img, 0, 0, w, h);
          ctx.fillStyle = "rgba(14, 165, 233, 0.06)";
          ctx.fillRect(0, 0, w, h);
        }

        const vig = ctx.createRadialGradient(
          w / 2,
          h / 2,
          Math.min(w, h) * 0.35,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.75
        );
        vig.addColorStop(0, "rgba(0,0,0,0)");
        vig.addColorStop(1, "rgba(0,0,0,0.32)");
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);

        resolve(canvas.toDataURL("image/jpeg", 0.93));
      };
      img.onerror = () => resolve(`data:image/jpeg;base64,${cleanB64}`);
      img.src = `data:image/jpeg;base64,${cleanB64}`;
    });
  }

  // ================= تصغير الصورة المرجعية قبل إرسالها للتحليل البصري لتسريع الاستجابة =================
  async prepareRefImageBase64(base64Data, maxDim = 768) {
    const cleanB64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) return "";

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const resizedUrl = this.resizeImageToDataUrl(img, maxDim, 0.84);
        resolve(resizedUrl.split(",")[1] || cleanB64);
      };
      img.onerror = () => resolve(cleanB64);
      img.src = `data:image/jpeg;base64,${cleanB64}`;
    });
  }

  // ================= تحليل الصورة المرفقة لبناء خطة فيديو سينمائية مخصصة =================
  async buildImageToVideoPlan(refB64, userRequest) {
    const activeModel = resolveValidModel(this.model, this.isOwnerUser());
    const instruction = [
      "You are a creative Arabic video director. Analyze the attached photo (subjects, setting, mood, lighting) and the user's request.",
      "Return ONLY valid JSON with keys:",
      '{"title":"عنوان عربي قصير معبر عن الصورة","narration1":"جملة عربية قصيرة ملهمة للمشهد الأول","narration2":"جملة عربية قصيرة للمشهد الثاني","narration3":"جملة عربية قصيرة ختامية","brollPrompt":"Concise English cinematic atmospheric scenery prompt matching the photo setting and lighting, no text, no watermark"}',
      "Output ONLY raw JSON without markdown fences."
    ].join(" ");

    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 22000);
      const data = await this.requestModelWithFallback(
        activeModel,
        instruction,
        [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: "image/jpeg", data: refB64 } },
              { text: `طلب المستخدم: ${userRequest}` }
            ]
          }
        ],
        controller.signal
      );
      clearTimeout(tid);

      const raw = (data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" ") || "").trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(this.sanitizeJsonString(jsonMatch[0]));
        if (parsed && typeof parsed === "object") {
          return {
            title: String(parsed.title || "ذكريات حية بالذكاء الاصطناعي").trim(),
            narration1: String(parsed.narration1 || "لحظة مميزة تنبض بالحياة").trim(),
            narration2: String(parsed.narration2 || "تفاصيل وأجواء سينمائية رائعة").trim(),
            narration3: String(parsed.narration3 || "ذكريات جميلة تدوم للأبد").trim(),
            brollPrompt: String(parsed.brollPrompt || "").trim()
          };
        }
      }
    } catch (_) {}

    return {
      title: "لحظة مميزة بالذكاء الاصطناعي",
      narration1: "لقطة حية تنبض بالجمال والتفاصيل",
      narration2: "أجواء سينمائية وإضاءة ساحرة",
      narration3: "ذكرى رائعة تبقى في الذاكرة",
      brollPrompt: ""
    };
  }

  // ================= تحويل الصورة المرفقة إلى فيديو حقيقي يضم صورتك الأصلية =================
  async generateVideoFromAttachedImage(prompt, base64Data) {
    const cleanB64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) {
      return { status: "error", message: "لا توجد صورة مرفقة لتحويلها إلى فيديو." };
    }

    const userReq = String(prompt || "صمم الصورة فيديو بالذكاء الاصطناعي").trim();
    const refB64 = await this.prepareRefImageBase64(cleanB64, 768);

    const [heroUrl, closeupUrl, plan] = await Promise.all([
      this.enhanceImageQualityHD(cleanB64),
      this.createCinematicCropDataUrl(cleanB64, "closeup"),
      this.buildImageToVideoPlan(refB64, userReq)
    ]);

    let brollUrl = "";
    if (plan.brollPrompt) {
      try {
        const workerRes = await this.generateCloudflareMedia("image", plan.brollPrompt, {
          width: 768,
          height: 448,
          skipOverlay: true
        });
        if (workerRes?.mediaWorkerResult && workerRes.data?.dataUrl) {
          brollUrl = workerRes.data.dataUrl;
        }
      } catch (_) {}
    }

    const scenes = [
      {
        sceneNumber: 1,
        narration: plan.narration1,
        durationSec: 3.5,
        imageDataUrl: heroUrl
      },
      {
        sceneNumber: 2,
        narration: plan.narration2,
        durationSec: 3.5,
        imageDataUrl: brollUrl || closeupUrl || heroUrl
      },
      {
        sceneNumber: 3,
        narration: plan.narration3,
        durationSec: 3.5,
        imageDataUrl: closeupUrl || heroUrl
      }
    ];

    return {
      mediaWorkerResult: true,
      mediaType: "video",
      prompt: plan.title,
      data: {
        title: plan.title,
        scenes
      }
    };
  }

  // ================= استخراج وصف بصري دقيق عبر Gemini Vision (يعمل على gasUrl الحالي 100%) =================
  async buildVisionGuidedPrompt(refB64, userRequest, isBgOnly = false) {
    const activeModel = resolveValidModel(this.model, this.isOwnerUser());
    const instruction = isBgOnly
      ? [
          "You are a photography director. Look at the attached photo's camera angle, eye-level perspective, framing, and natural lighting direction.",
          "Convert the user's background change request into ONE concise English image-generation prompt (max 45 words) describing ONLY the empty background scenery/environment.",
          "CRITICAL: Do NOT include any people, faces, or foreground subjects in the prompt—only the background scenery that fits behind the subject, plus lighting and lens depth-of-field.",
          "Output ONLY the raw English prompt without quotes or explanations."
        ].join(" ")
      : [
          "You are an expert visual prompt engineer. Analyze the attached photo in detail: exact gender, approximate age, face shape, skin tone, hair color/style, facial hair (beard/mustache), expression, exact body pose, camera angle, and clothing.",
          "Merge those exact visual details with the user's edit request into ONE detailed, photorealistic English prompt (max 65 words) so an AI image generator recreates the same person in the requested scene/style.",
          "Output ONLY the raw English prompt without quotes, Arabic text, or explanations."
        ].join(" ");

    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 25000);
      const data = await this.requestModelWithFallback(
        activeModel,
        instruction,
        [
          {
            role: "user",
            parts: [
              { inlineData: { mimeType: "image/jpeg", data: refB64 } },
              { text: `User request: ${userRequest}` }
            ]
          }
        ],
        controller.signal
      );
      clearTimeout(tid);

      const visionPrompt = (
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join(" ") || ""
      )
        .replace(/["'`\n\r]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      if (visionPrompt && visionPrompt.length > 8) {
        return visionPrompt;
      }
    } catch (_) {}

    return userRequest;
  }

  // ================= عزل الشخص من الصورة ودمجه فوق الخلفية المولدة بالذكاء الاصطناعي =================
  async getMediaPipeSegmenter() {
    if (this._mpSegmenter) return this._mpSegmenter;
    if (this._mpSegmenterFailed) return null;

    try {
      const vision = await Promise.race([
        import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4500))
      ]);
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      );
      this._mpSegmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite",
          delegate: "CPU"
        },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
      return this._mpSegmenter;
    } catch (_) {
      this._mpSegmenterFailed = true;
      return null;
    }
  }

  async compositePersonOnBackground(personB64, bgDataUrl) {
    const cleanB64 = String(personB64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    const loadImage = (src) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      });

    const [personImg, bgImg] = await Promise.all([
      loadImage(`data:image/jpeg;base64,${cleanB64}`),
      loadImage(bgDataUrl)
    ]);

    const w = personImg.width;
    const h = personImg.height;

    const outCanvas = document.createElement("canvas");
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext("2d");

    // 1) رسم الخلفية الجديدة مع ملاءمة الأبعاد وضبابية عدسة طبيعية خفيفة
    const bgScale = Math.max(w / bgImg.width, h / bgImg.height);
    const drawBgW = bgImg.width * bgScale;
    const drawBgH = bgImg.height * bgScale;
    const bgX = (w - drawBgW) / 2;
    const bgY = (h - drawBgH) / 2;

    outCtx.save();
    if ("filter" in outCtx) outCtx.filter = "blur(1.4px) contrast(1.03)";
    outCtx.drawImage(bgImg, bgX, bgY, drawBgW, drawBgH);
    outCtx.restore();

    // 2) تجهيز طبقة الشخص المعزول
    const fgCanvas = document.createElement("canvas");
    fgCanvas.width = w;
    fgCanvas.height = h;
    const fgCtx = fgCanvas.getContext("2d");
    fgCtx.drawImage(personImg, 0, 0, w, h);

    const fgData = fgCtx.getImageData(0, 0, w, h);
    const px = fgData.data;
    let maskedByMp = false;

    // محاولة العزل الدقيق عبر MediaPipe أولاً
    try {
      const segmenter = await this.getMediaPipeSegmenter();
      if (segmenter) {
        const segResult = segmenter.segment(personImg);
        const mask = segResult?.confidenceMasks?.[0]?.getAsFloat32Array?.();
        if (mask && mask.length === w * h) {
          for (let i = 0; i < mask.length; i++) {
            const conf = mask[i];
            const alpha = conf > 0.62 ? 255 : conf < 0.25 ? 0 : Math.round(((conf - 0.25) / 0.37) * 255);
            px[i * 4 + 3] = alpha;
          }
          maskedByMp = true;
        }
        segResult?.close?.();
      }
    } catch (_) {}

    // بديل محلي ذكي على Canvas عند عدم توفر WASM في WebView
    if (!maskedByMp) {
      const visited = new Uint8Array(w * h);
      const maskAlpha = new Uint8Array(w * h);
      maskAlpha.fill(255);

      const samples = [];
      const step = Math.max(2, Math.floor(Math.min(w, h) / 50));
      for (let x = 0; x < w; x += step) {
        samples.push(x * 4);
        samples.push((Math.floor(h * 0.18) * w + x) * 4);
      }
      for (let y = 0; y < Math.floor(h * 0.72); y += step) {
        samples.push((y * w) * 4);
        samples.push((y * w + (w - 1)) * 4);
      }

      const isBgColor = (idx, x, y) => {
        // حماية منطقة الرأس والكتفين والجذع في المنتصف والأسفل
        const nxHead = (x - w * 0.5) / (w * 0.23);
        const nyHead = (y - h * 0.42) / (h * 0.26);
        if (nxHead * nxHead + nyHead * nyHead < 1.0) return false;

        if (y > h * 0.58) {
          const nxTorso = (x - w * 0.5) / (w * 0.36);
          if (Math.abs(nxTorso) < 1.0) return false;
        }

        const r = px[idx];
        const g = px[idx + 1];
        const b = px[idx + 2];
        for (let s = 0; s < samples.length; s++) {
          const si = samples[s];
          const dr = r - px[si];
          const dg = g - px[si + 1];
          const db = b - px[si + 2];
          // مسافة لونية موزونة إدراكياً
          const distSq = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
          if (distSq < 7800) return true;
        }
        return false;
      };

      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;
      const pushSeed = (x, y) => {
        const pos = y * w + x;
        if (!visited[pos] && isBgColor(pos * 4, x, y)) {
          visited[pos] = 1;
          maskAlpha[pos] = 0;
          queue[tail++] = pos;
        }
      };

      for (let x = 0; x < w; x++) {
        pushSeed(x, 0);
        pushSeed(x, 1);
      }
      for (let y = 0; y < Math.floor(h * 0.82); y++) {
        pushSeed(0, y);
        pushSeed(w - 1, y);
      }

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0) pushSeed(cx - 1, cy);
        if (cx < w - 1) pushSeed(cx + 1, cy);
        if (cy > 0) pushSeed(cx, cy - 1);
        if (cy < h - 1) pushSeed(cx, cy + 1);
      }

      // تنعيم مزدوج للحواف (2-Pass Feathering) لدمج طبيعي
      const pass1 = new Uint8Array(maskAlpha);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          pass1[p] = Math.round(
            (maskAlpha[p] * 2 +
              maskAlpha[p - 1] +
              maskAlpha[p + 1] +
              maskAlpha[p - w] +
              maskAlpha[p + w]) /
              6
          );
        }
      }
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          px[p * 4 + 3] = Math.round(
            (pass1[p] * 2 +
              pass1[p - 1] +
              pass1[p + 1] +
              pass1[p - w] +
              pass1[p + w]) /
              6
          );
        }
      }
    }

    fgCtx.putImageData(fgData, 0, 0);

    // 3) دمج الشخص مع ظل خفيف لمواءمة الإضاءة الواقعية
    outCtx.save();
    outCtx.shadowColor = "rgba(0, 0, 0, 0.35)";
    outCtx.shadowBlur = Math.max(8, Math.round(w * 0.015));
    outCtx.drawImage(fgCanvas, 0, 0, w, h);
    outCtx.restore();

    return outCanvas.toDataURL("image/jpeg", 0.94);
  }

  // ================= تعديل الصورة المرفقة أو تغيير خلفيتها (الرؤية البصرية + Media Worker + دمج محلي) =================
  async editAttachedImageWithGemini(prompt, base64Data) {
    const cleanB64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleanB64) {
      return { status: "error", message: "لا توجد صورة مرفقة لتعديلها." };
    }

    const refB64 = await this.prepareRefImageBase64(cleanB64, 768);
    const userReq = String(prompt || "تعديل الصورة مع الحفاظ على الملامح").trim();
    const isBgChange = this.isBackgroundChangeRequest(userReq);
    const arabicOverlay = this.extractArabicOverlayFromPrompt(userReq);

    // 1) استخدام Gemini Vision (على gasUrl الحالي) لبناء وصف بصري دقيق
    const visionPrompt = await this.buildVisionGuidedPrompt(refB64, userReq, isBgChange);

    // 2) توليد الخلفية أو المشهد المطابق عبر MEDIA_WORKER_URL (متوافق 100% مع Cloednew.js)
    const workerRes = await this.generateCloudflareMedia("image", visionPrompt, {
      width: 768,
      height: 768,
      skipOverlay: true
    });

    if (workerRes?.mediaWorkerResult && workerRes.data?.dataUrl) {
      let finalDataUrl = workerRes.data.dataUrl;

      // إذا كان الطلب تغيير خلفية أو نقل لمكان جديد: ندمج الشخص الحقيقي من الصورة الأصلية فوق الخلفية المولدة
      if (isBgChange) {
        try {
          finalDataUrl = await this.compositePersonOnBackground(cleanB64, finalDataUrl);
        } catch (_) {}
      }

      if (arabicOverlay) {
        finalDataUrl = await this.overlayTextOnImage(finalDataUrl, arabicOverlay);
      }

      this.lastImageBase64 = finalDataUrl.split(",")[1] || this.lastImageBase64;

      return {
        mediaWorkerResult: true,
        mediaType: "image",
        prompt: userReq,
        data: {
          dataUrl: finalDataUrl
        }
      };
    }

    // 3) بديل آمن عند انقطاع خادم الصور: تحسين الجودة محلياً مع الحفاظ الكامل على الصورة
    const enhancedFallbackUrl = await this.enhanceImageQualityHD(cleanB64);
    return {
      localPreservedFallback: true,
      imageUrl: enhancedFallbackUrl
    };
  }

  extractArabicOverlayFromPrompt(rawPrompt) {
    const str = String(rawPrompt || "").trim();
    const quoted = str.match(/['"«]([\u0600-\u06FF\s\d]{2,45})['"»]/);
    if (quoted && quoted[1]) return quoted[1].trim();
    const match = str.match(/(?:مكتوب\s+(?:عليها|عليه|فيها|فيه)|اكتب\s+(?:عليها|عليه|فيها|فيه)?|باسم|بعنوان)\s*[:«"']?\s*([^\n،.؟!«»"']+)/i);
    return match && match[1] ? match[1].trim() : "";
  }

  // ================= رسم النص العربي المتصل (عربي مشبك) أو الإنجليزي بدقة فوق الصورة دون حجب الوجه =================
  async overlayTextOnImage(dataUrl, overlayText) {
    let cleanText = String(overlayText || "").trim();
    if (!dataUrl || !cleanText) return dataUrl;

    const embeddedArabic = cleanText.match(/['"«]([\u0600-\u06FF\s\d]{2,45})['"»]/);
    if (embeddedArabic && embeddedArabic[1]) {
      cleanText = embeddedArabic[1].trim();
    } else if (/[a-zA-Z]{12,}/.test(cleanText) && /[\u0600-\u06FF]/.test(cleanText)) {
      const arOnly = cleanText.match(/[\u0600-\u06FF][\u0600-\u06FF\s\d]*/);
      if (arOnly) cleanText = arOnly[0].trim();
    }

    if (!cleanText) return dataUrl;

    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((r) => setTimeout(r, 450))
        ]);
      }
    } catch (_) {}

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");

        ctx.drawImage(img, 0, 0);

        const hasArabic = /[\u0600-\u06FF]/.test(cleanText);
        ctx.direction = hasArabic ? "rtl" : "ltr";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const baseRatio = cleanText.length <= 10 ? 0.082 : cleanText.length <= 22 ? 0.062 : 0.046;
        let fontSize = Math.max(30, Math.round(canvas.width * baseRatio));
        const fontFamily = hasArabic
          ? '"Cairo", "Tajawal", "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif'
          : '"Poppins", "Inter", "Segoe UI", Arial, sans-serif';

        ctx.font = `800 ${fontSize}px ${fontFamily}`;

        const maxTextWidth = canvas.width * 0.84;
        while (ctx.measureText(cleanText).width > maxTextWidth && fontSize > 22) {
          fontSize -= 2;
          ctx.font = `800 ${fontSize}px ${fontFamily}`;
        }

        const x = canvas.width / 2;
        const y = canvas.height * 0.87;

        ctx.save();
        const padX = Math.round(fontSize * 0.7);
        const padY = Math.round(fontSize * 0.42);
        const measuredW = Math.min(maxTextWidth, ctx.measureText(cleanText).width);
        const boxW = measuredW + padX * 2;
        const boxH = fontSize + padY * 2;
        const boxX = x - boxW / 2;
        const boxY = y - boxH / 2;
        const radius = Math.round(boxH * 0.28);

        ctx.fillStyle = "rgba(10, 15, 30, 0.62)";
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(boxX, boxY, boxW, boxH, radius);
        } else {
          ctx.rect(boxX, boxY, boxW, boxH);
        }
        ctx.fill();

        ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
        ctx.shadowBlur = Math.round(fontSize * 0.25);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(3, Math.round(fontSize * 0.06));

        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.09));
        ctx.strokeStyle = "rgba(10, 15, 30, 0.95)";
        ctx.strokeText(cleanText, x, y);

        const textGrad = ctx.createLinearGradient(0, y - fontSize * 0.6, 0, y + fontSize * 0.6);
        textGrad.addColorStop(0, "#ffffff");
        textGrad.addColorStop(0.55, "#fef3c7");
        textGrad.addColorStop(1, "#f59e0b");
        ctx.fillStyle = textGrad;
        ctx.fillText(cleanText, x, y);
        ctx.restore();

        resolve(canvas.toDataURL("image/jpeg", 0.94));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  async generateCloudflareMedia(type, prompt, options = {}) {
    if (options.imageBase64 || options.mode === "img2img") {
      const targetB64 = options.imageBase64 || this.lastImageBase64;
      if (type === "video") {
        return this.generateVideoFromAttachedImage(prompt, targetB64);
      }
      return this.editAttachedImageWithGemini(prompt, targetB64);
    }

    const cleanPrompt = String(prompt || "").trim();
    if (!cleanPrompt) {
      return { status: "error", message: "يرجى إدخال وصف الصورة أو الفيديو." };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 75000);

    try {
      const payload =
        type === "video"
          ? {
              action: "video",
              prompt: cleanPrompt,
              title: String(options.title || "").trim()
            }
          : {
              action: "image",
              prompt: cleanPrompt,
              width: options.width || 768,
              height: options.height || 768
            };

      const res = await fetch(this.mediaWorkerUrl, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      clearTimeout(timeoutId);

      const rawText = await res.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        return { status: "error", message: "تعذر قراءة استجابة خادم الوسائط (Cloudflare Worker)." };
      }

      if (!res.ok || data.ok === false || data.error) {
        return {
          status: "error",
          message: data.error?.message || (typeof data.error === "string" ? data.error : `خطأ في خادم الوسائط (${res.status})`)
        };
      }

      const textToOverlay = options.skipOverlay ? "" : (data.overlayText || data.arabicText || "").trim();
      if (type !== "video" && data.dataUrl && textToOverlay) {
        data.dataUrl = await this.overlayTextOnImage(data.dataUrl, textToOverlay);
      }

      return {
        mediaWorkerResult: true,
        mediaType: type === "video" ? "video" : "image",
        prompt: data.title || cleanPrompt,
        data
      };
    } catch (err) {
      clearTimeout(timeoutId);
      const reason =
        err?.name === "AbortError"
          ? "استغرق توليد الوسائط وقتاً طويلاً، يرجى المحاولة مرة أخرى."
          : err?.message || "تعذر الاتصال بخدمة توليد الوسائط.";
      return { status: "error", message: reason };
    }
  }

  // ================= الكشف الفوري عن طلبات يوتيوب والفيديو =================
  detectDirectMediaRequest(text) {
    const clean = String(text || "").trim();
    if (!clean) return null;

    if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|api|gs|js|html|github)/i.test(clean)) {
      return null;
    }

    if (
      this.isImageToVideoRequest(clean, Boolean(this.pendingAttachment)) ||
      this.detectAiMediaGenerationRequest(clean)?.type === "video"
    ) {
      return null;
    }

    const isVideoReq = /(?:^|[\s،؟!.:"'()\-])(?:أغنية|اغنية|أغاني|اغاني|فيديو|فيديوهات|مقطع|كليب|يوتيوب|اليوتيوب|youtube|شغل\s+لي|اسمع)(?=$|[\s،؟!.:"'()\-])/i.test(clean);
    if (!isVideoReq) return null;

    let topic = clean
      .replace(/site:(?:www\.|m\.)?youtube\.com/gi, "")
      .replace(/(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/\S*/gi, "")
      .replace(/(?:مرحبا|أهلا|اهلا|السلام\s+عليكم|صديقي|يا\s+صديقي|يا\s+صاحبي|كيف\s+حالك|عامل\s+ايه|ازيك|من\s+فضلك|لو\s+سمحت)[،!؟.\s]*/gi, " ")
      .replace(/(?:أنا\s+|انا\s+)?(?:عايز|عاوز|محتاج|هات|هاتلي|شغل|شغل\s+لي|ابحث\s+عن|دور\s+على|جيب|جيبلي)\s*/gi, " ")
      .replace(/(?:على\s+|في\s+|من\s+)?(?:يوتيوب|اليوتيوب|youtube)\s*/gi, " ")
      .replace(/\b(?:يكون|عايزه|عاوزه)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!topic) {
      topic = clean;
    }

    return { type: "video", query: topic };
  }

  // ================= الكشف الذكي عن البحث والبحث المباشر =================
  isRealTimeQuery(text, session) {
    const clean = String(text || "").trim();
    if (!clean) return false;

    const mediaBoundaryRegex = /(?:^|[\s،؟!.:"'()\-])(?:أغنية|اغنية|أغاني|اغاني|فيديو|فيديوهات|مقطع|كليب|يوتيوب|youtube|صورة|صور|صوره)(?=$|[\s،؟!.:"'()\-])/i;
    if (mediaBoundaryRegex.test(clean)) {
      return false;
    }

    if (/^(?:ابحث|بحث|دور|جوجل)(?=$|[\s،؟!.:"'()\-])/i.test(clean)) return true;

    const liveKeywords = /(?:سعر|أسعار|اسعار|بكام|بكم|صرف|الدولار|دولار|الجنيه|جنيه|الذهب|ذهب|عيار|اليورو|الريال|عملة|عملات|اليوم|الآن|الان|حاليا|حالياً|مباشر|أخبار|اخبار|عاجل|طقس|درجة الحرارة|مباراة|نتيجة|بورصة|مقابل)/i;
    if (liveKeywords.test(clean)) return true;

    const msgs = session?.messages || [];
    if (msgs.length >= 2 && clean.length <= 55) {
      const lastModelMsg = [...msgs].reverse().find((m) => m.role === "model")?.text || "";
      if (/(?:محرك البحث|اتصال نشط|نتائج بحث جوجل|أسعار)/i.test(lastModelMsg)) {
        return true;
      }
    }

    return false;
  }

  buildContextualSearchQuery(text, session) {
    let clean = String(text || "")
      .trim()
      .replace(/^(?:ابحث|بحث)\s+(?:في\s+جوجل|في\s+الويب|على\s+جوجل)?\s*(?:عن\s+)?/i, "")
      .trim();

    const msgs = session?.messages || [];
    const priorUserMsgs = msgs.slice(0, -1).filter((m) => m.role === "user");
    const lastUserText = priorUserMsgs.length > 0 ? priorUserMsgs[priorUserMsgs.length - 1].text : "";

    if (clean.length < 32 && lastUserText && !lastUserText.startsWith("صف وحلل")) {
      const cleanPrev = lastUserText
        .replace(/^(?:ابحث|بحث)\s+(?:في\s+جوجل|في\s+الويب|على\s+جوجل)?\s*(?:عن\s+)?/i, "")
        .trim();
      if (cleanPrev && cleanPrev !== clean) {
        clean = `${cleanPrev} ${clean}`;
      }
    }

    if (/(?:سعر|أسعار|اسعار|صرف|الدولار|الذهب|اليورو|الريال)/i.test(clean) && !/(?:اليوم|202\d)/i.test(clean)) {
      clean += " اليوم";
    }

    return clean.trim();
  }

  async searchGoogleWeb(query, type = "web") {
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) {
      return { status: "error", message: "يرجى تحديد عبارة البحث." };
    }

    if (type === "image") {
      try {
        const wikiUrl =
          `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
          `&gsrsearch=filetype:bitmap%20${encodeURIComponent(cleanQuery)}` +
          `&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json&origin=*`;

        const res = await fetch(wikiUrl, { cache: "no-store" });
        const data = await res.json();
        const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

        const items = pages
          .filter((p) => p.imageinfo && p.imageinfo[0])
          .map((p) => ({
            title: (p.title || "").replace(/^File:/i, "").replace(/\.[^.]+$/, ""),
            link: p.imageinfo[0].thumburl || p.imageinfo[0].url,
            snippet: "صورة من الإنترنت"
          }));

        return {
          searchQuery: cleanQuery,
          mediaType: "image",
          items
        };
      } catch (err) {
        return {
          status: "error",
          message: err?.message || "تعذر جلب الصور من الإنترنت."
        };
      }
    }

    if (type === "video") {
      let pureVideoQuery = cleanQuery
        .replace(/site:(?:www\.|m\.)?youtube\.com/gi, "")
        .replace(/(?:على\s+|في\s+|من\s+)?(?:يوتيوب|اليوتيوب|youtube)/gi, "")
        .replace(/\s+/g, " ")
        .trim();

      const vagueVideoRegex = /^(?:فيديو|فيديوهات|مقطع|كليب|أغنية|اغنية|أغاني|اغاني|حاجة|شيء|و)?\s*(?:جميل|حلو|مميز|ممتع|مسلي|رائع|هادئ|للسماع|للمشاهدة|جديد|كويس|تحفة|منوعات|و|\s)+$/i;
      if (!pureVideoQuery || vagueVideoRegex.test(pureVideoQuery)) {
        pureVideoQuery = "أجمل الأغاني العربية الطربية";
      }

      try {
        const searchUrl = `${this.gasUrl}?type=video&q=${encodeURIComponent(pureVideoQuery)}`;
        const res = await fetch(searchUrl, {
          method: "GET",
          redirect: "follow",
          cache: "no-store"
        });

        const rawText = await res.text();
        let data;
        try {
          data = JSON.parse(rawText);
        } catch (_) {
          return {
            status: "error",
            message: "تعذر قراءة نتائج يوتيوب من الخادم."
          };
        }

        if (!res.ok || data.error) {
          return {
            status: "error",
            message:
              typeof data.error === "string"
                ? data.error
                : data.error?.message || "حدث خطأ أثناء البحث في يوتيوب."
          };
        }

        return {
          searchQuery: pureVideoQuery,
          mediaType: "video",
          items: Array.isArray(data.items) ? data.items : []
        };
      } catch (err) {
        return {
          status: "error",
          message: err?.message || "تعذر الاتصال بخدمة البحث عن الفيديو."
        };
      }
    }

    try {
      const searchUrl = `${this.gasUrl}?q=${encodeURIComponent(cleanQuery)}`;
      const res = await fetch(searchUrl, {
        method: "GET",
        redirect: "follow",
        cache: "no-store"
      });

      const rawText = await res.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        return {
          status: "error",
          message: "تعذر قراءة نتائج البحث من الخادم."
        };
      }

      if (!res.ok || data.error) {
        return {
          status: "error",
          message:
            typeof data.error === "string"
              ? data.error
              : data.error?.message || "حدث خطأ أثناء البحث في جوجل."
        };
      }

      return {
        searchQuery: cleanQuery,
        mediaType: type,
        items: Array.isArray(data.items) ? data.items : []
      };
    } catch (err) {
      return {
        status: "error",
        message: err?.message || "تعذر الاتصال بخدمة البحث."
      };
    }
  }

  // ================= ربط أدوات Google Workspace الشخصي + بحث جوجل ويوتيوب + توليد وتعديل الوسائط =================
  getWorkspaceSystemPrompt() {
    const now = new Date();
    const tzOffset = this.getLocalTimezoneOffset();
    const localIso = this.formatDateWithOffset(now, tzOffset);
    const localDate = now.toLocaleString("ar-EG", { dateStyle: "full", timeStyle: "short" });
    const hasWorkspace = Boolean(window.KaramWorkspace || window.KaramWorkspaceTools);

    const lines = [
      `الوقت الحالي للمستخدم: ${localDate} (ISO المحلي: ${localIso}).`,
      "مهم جداً: لا تكتب أبداً أكواد JSON داخل ```json أو كنص عادي للمستخدم. لتنفيذ أي أداة، اكتب الوسم [[WORKSPACE_ACTION:...]] فقط في نهاية ردك.",
      "ممنوع منعاً باتاً كتابة أي رابط يوتيوب أو وسم [video](...) أو ![...](...) من ذاكرتك؛ لأن النظام هو الذي يجلب الفيديو أو الصورة الحقيقية ويعرضها. اكتب سطراً ترحيبياً قصيراً فقط وضع الوسم في النهاية.",
      '1) للبحث النصي في الإنترنت: [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"كلمات البحث","type":"web"}}]]',
      '2) لعرض صور حقيقية موجودة على الإنترنت (اكتب query بالإنجليزية دائماً لأدق النتائج): [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"english keywords","type":"image"}}]]',
      '3) لعرض فيديوهات أو أغاني من يوتيوب: [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"اسم الفيديو أو الأغنية","type":"video"}}]]',
      '4) لتوليد أو رسم أو تصميم صورة جديدة من الصفر (بدون صورة مرفقة): [[WORKSPACE_ACTION:{"tool":"generateAiImage","params":{"prompt":"وصف الصورة والنص المطلوب كتابته"}}]]',
      '5) لإنشاء فيديو متحرك بالذكاء الاصطناعي (اكتب title بالعربية القصيرة و prompt بالإنجليزية لوصف المشهد): [[WORKSPACE_ACTION:{"tool":"generateAiVideo","params":{"title":"عنوان عربي قصير","prompt":"Detailed English visual scene description"}}]]',
      '6) لتصميم صورة مشابهة أو تعديل خلفية/نمط الصورة المرفقة من المستخدم: [[WORKSPACE_ACTION:{"tool":"editAttachedImage","params":{"prompt":"وصف التعديل المطلوب"}}]]'
    ];

    if (hasWorkspace) {
      const sampleStart = this.formatDateWithOffset(new Date(now.getTime() + 24 * 60 * 60 * 1000), tzOffset);
      const sampleEnd = this.formatDateWithOffset(new Date(now.getTime() + 25 * 60 * 60 * 1000), tzOffset);
      lines.push(
        `أدوات Google Workspace المتاحة (استخدم الأرقام الإنجليزية 0-9 وصيغة ISO 8601 الكاملة مع فرق التوقيت ${tzOffset}):`,
        `1) التقويم: [[WORKSPACE_ACTION:{"tool":"createCalendarEvent","params":{"title":"عنوان الموعد","startTime":"${sampleStart}","endTime":"${sampleEnd}","description":"وصف"}}]] | [[WORKSPACE_ACTION:{"tool":"listUpcomingEvents","params":{"maxResults":5}}]] | [[WORKSPACE_ACTION:{"tool":"deleteCalendarEvent","params":{"eventId":"ID"}}]]`,
        '2) المستندات: [[WORKSPACE_ACTION:{"tool":"createGoogleDoc","params":{"title":"عنوان المستند","content":"المحتوى"}}]] | [[WORKSPACE_ACTION:{"tool":"appendToGoogleDoc","params":{"documentId":"ID","text":"النص"}}]]',
        '3) الجداول: [[WORKSPACE_ACTION:{"tool":"createGoogleSheet","params":{"title":"اسم الجدول","headers":["عمود1","عمود2"],"rows":[["قيمة1","قيمة2"]]}}]] | [[WORKSPACE_ACTION:{"tool":"appendSheetRow","params":{"spreadsheetId":"ID","rowValues":["قيمة1","قيمة2"]}}]] | [[WORKSPACE_ACTION:{"tool":"readSheetRows","params":{"spreadsheetId":"ID","range":"A1:Z50"}}]]',
        '4) درايف: [[WORKSPACE_ACTION:{"tool":"listDriveFiles","params":{"query":"كلمة البحث","pageSize":10}}]] | [[WORKSPACE_ACTION:{"tool":"listDriveActivity","params":{"pageSize":10}}]]',
        `5) المهام: [[WORKSPACE_ACTION:{"tool":"createTask","params":{"title":"عنوان المهمة","notes":"ملاحظات","due":"${sampleStart}"}}]] | [[WORKSPACE_ACTION:{"tool":"listTasks","params":{"maxResults":10}}]] | [[WORKSPACE_ACTION:{"tool":"completeTask","params":{"taskId":"ID"}}]]`,
        '6) العروض التقديمية: [[WORKSPACE_ACTION:{"tool":"createGoogleSlide","params":{"title":"عنوان العرض","firstSlideTitle":"عنوان الشريحة","firstSlideBody":"نص الشريحة"}}]] | [[WORKSPACE_ACTION:{"tool":"addSlidePage","params":{"presentationId":"ID","title":"العنوان","bodyText":"النص"}}]]',
        '7) متجر بلاي وفحص الروابط: [[WORKSPACE_ACTION:{"tool":"listPlayAppReviews","params":{"packageName":"io.github.karamegy.Ton2","maxResults":10}}]] | [[WORKSPACE_ACTION:{"tool":"checkUrlSafety","params":{"uri":"https://..."}}]]'
      );
    }

    return lines.join("\n");
  }

  formatWorkspaceResult(res) {
    if (!res || typeof res !== "object") {
      return "تم تنفيذ العملية.";
    }
    if (res.status === "error") {
      return `⚠️ ${res.message || "تعذر تنفيذ الإجراء."}`;
    }

    if (res.localPreservedFallback && res.imageUrl) {
      return `✨ تم الحفاظ على صورتك الأصلية وملامحك بنسبة 100% مع تحسين الإضاءة والوضوح:\n\n![صورتك المحسنة](${res.imageUrl})\n[[AI_IMAGE_DOWNLOAD]]`;
    }

    if (res.mediaWorkerResult) {
      const data = res.data || {};
      if (res.mediaType === "image") {
        const rawImages = Array.isArray(data.images) && data.images.length > 0
          ? data.images
          : [data];
        const safeAlt = (res.prompt || "صورة بالذكاء الاصطناعي").replace(/[\[\]]/g, "");
        const blocks = [];

        rawImages.forEach((item, idx) => {
          const imgUrl =
            typeof item === "string"
              ? item
              : item.dataUrl || (item.imageBase64 ? `data:${item.mimeType || "image/jpeg"};base64,${item.imageBase64}` : "");
          if (imgUrl) {
            const label = rawImages.length > 1 ? `${safeAlt} (${idx + 1})` : safeAlt;
            blocks.push(`![${label}](${imgUrl})\n[[AI_IMAGE_DOWNLOAD]]`);
          }
        });

        if (blocks.length === 0) {
          return "⚠️ تعذر استخراج الصورة المولدة من الخادم.";
        }
        return blocks.join("\n\n");
      }

      if (res.mediaType === "video") {
        const scenes = Array.isArray(data.scenes) ? data.scenes : [];
        if (scenes.length === 0) {
          return "⚠️ لم يتم توليد أي مشاهد للفيديو.";
        }
        const encodedPayload = encodeURIComponent(
          JSON.stringify({
            title: data.title || res.prompt || "فيديو بالذكاء الاصطناعي",
            scenes: scenes.map((sc, idx) => ({
              sceneNumber: sc.sceneNumber || idx + 1,
              narration: sc.narration || "",
              durationSec: sc.durationSec || 3.5,
              imageDataUrl: sc.imageDataUrl || "",
              error: sc.error?.message || sc.error || ""
            }))
          })
        );
        return `[[STORYBOARD_VIDEO:${encodedPayload}]]`;
      }
    }

    if (Array.isArray(res.items)) {
      if (res.items.length === 0) {
        return `🔍 لم يتم العثور على نتائج مطابقة لعبارة: **${res.searchQuery || ""}**`;
      }

      if (res.mediaType === "image") {
        const imgs = res.items
          .filter((item) => item.link)
          .slice(0, 3)
          .map((item) => `![${(item.title || res.searchQuery || "صورة").replace(/[\[\]]/g, "")}](${item.link})`);
        return imgs.join("\n");
      }

      if (res.mediaType === "video") {
        const ytRegex = /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/i;
        const videoBlocks = [];
        const seenIds = new Set();
        for (const item of res.items) {
          const match = (item.link || "").match(ytRegex);
          if (match && match[1] && !seenIds.has(match[1])) {
            seenIds.add(match[1]);
            const title = (item.title || "فيديو يوتيوب").replace(/\s*-\s*YouTube\s*$/i, "");
            videoBlocks.push(`🎬 **${title}**\n[video](https://www.youtube.com/watch?v=${match[1]})`);
          }
          if (videoBlocks.length >= 2) break;
        }
        if (videoBlocks.length > 0) {
          return videoBlocks.join("\n\n");
        }
      }

      const lines = res.items.slice(0, 5).map((item, i) => {
        const title = item.title || item.link || "نتيجة بحث";
        const snippet = item.snippet ? `\n   ${item.snippet}` : "";
        return item.link
          ? `${i + 1}. **[${title}](${item.link})**${snippet}`
          : `${i + 1}. **${title}**${snippet}`;
      });
      return `🔍 **نتائج بحث جوجل${res.searchQuery ? ` (${res.searchQuery})` : ""}:**\n${lines.join("\n\n")}`;
    }

    if (typeof res.isSafe === "boolean") {
      return res.isSafe
        ? `🛡️ **الرابط آمن:** ${res.uri}`
        : `🚨 **تحذير أمني:** ${res.message || "رابط غير آمن"} (${res.uri})`;
    }

    if (Array.isArray(res.events)) {
      if (res.events.length === 0) {
        return "📅 لا توجد مواعيد قادمة مسجلة في تقويم جوجل.";
      }
      const lines = res.events.map((ev, i) => {
        const dt = ev.start ? new Date(ev.start).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" }) : "";
        return `${i + 1}. **${ev.title}**${dt ? ` (${dt})` : ""}`;
      });
      return `📅 **مواعيدك القادمة:**\n${lines.join("\n")}`;
    }

    if (Array.isArray(res.tasks)) {
      if (res.tasks.length === 0) {
        return "✅ لا توجد مهام حالية في Google Tasks.";
      }
      const lines = res.tasks.map((t, i) => {
        const done = t.status === "completed" ? "✔️" : "⬜";
        return `${i + 1}. ${done} **${t.title}**${t.notes ? ` — ${t.notes}` : ""}`;
      });
      return `📋 **قائمة مهامك:**\n${lines.join("\n")}`;
    }

    if (Array.isArray(res.files)) {
      if (res.files.length === 0) {
        return "📂 لم يتم العثور على ملفات مطابقة في Google Drive.";
      }
      const lines = res.files.map((f, i) =>
        f.webViewLink
          ? `${i + 1}. [${f.name}](${f.webViewLink})`
          : `${i + 1}. **${f.name}**`
      );
      return `📁 **ملفات Google Drive:**\n${lines.join("\n")}`;
    }

    if (Array.isArray(res.activities)) {
      if (res.activities.length === 0) {
        return "🕒 لا توجد نشاطات مسجلة مؤخراً على ملفات Drive.";
      }
      return `🕒 تم العثور على **${res.activities.length}** من أحدث التعديلات والنشاطات على ملفات Google Drive.`;
    }

    if (Array.isArray(res.reviews)) {
      if (res.reviews.length === 0) {
        return `⭐ لا توجد تقييمات جديدة للتطبيق (${res.packageName || "GITI للفواتير"}).`;
      }
      const lines = res.reviews.map((r, i) => {
        const comment = r.comments?.[0]?.userComment;
        const stars = comment?.starRating ? `${"⭐".repeat(comment.starRating)} ` : "";
        const text = comment?.text || "تقييم بدون تعليق نصي";
        return `${i + 1}. **${r.authorName || "مستخدم"}**: ${stars}${text}`;
      });
      return `📱 **أحدث تقييمات تطبيقك على Google Play:**\n${lines.join("\n")}`;
    }

    if (Array.isArray(res.values)) {
      if (res.values.length === 0) {
        return "📊 الجدول فارغ ولا يحتوي على بيانات في النطاق المحدد.";
      }
      const preview = res.values.slice(0, 15).map((row, i) => `${i + 1}. ${row.join(" | ")}`);
      return `📊 **بيانات الجدول (${res.values.length} صف):**\n${preview.join("\n")}`;
    }

    let out = res.message ? `✅ ${res.message}` : JSON.stringify(res, null, 2);
    if (res.url) {
      out += `\n[فتح في Google Workspace](${res.url})`;
    }
    return out;
  }

  sanitizeJsonString(raw) {
    let out = "";
    let inStr = false;
    let esc = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (esc) {
        out += ch;
        esc = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        out += ch;
        continue;
      }
      if (inStr) {
        if (ch === "\n") out += "\\n";
        else if (ch === "\r") out += "\\r";
        else if (ch === "\t") out += "\\t";
        else out += ch;
      } else {
        if (ch === ",") {
          let j = i + 1;
          while (j < raw.length && /\s/.test(raw[j])) j++;
          if (raw[j] === "}" || raw[j] === "]") {
            continue;
          }
        }
        out += ch;
      }
    }
    return out;
  }

  async processWorkspaceDirectives(rawReply) {
    if (!rawReply || typeof rawReply !== "string") return "";

    const legacyMap = {
      google_search: "googleSearch",
      web_search: "googleSearch",
      search_google: "googleSearch",
      google_maps: "googleMaps",
      maps_search: "googleMaps",
      generate_ai_image: "generateAiImage",
      generate_image: "generateAiImage",
      edit_attached_image: "editAttachedImage",
      edit_image: "editAttachedImage",
      generate_ai_video: "generateAiVideo",
      generate_video: "generateAiVideo",
      create_calendar_event: "createCalendarEvent",
      list_upcoming_events: "listUpcomingEvents",
      delete_calendar_event: "deleteCalendarEvent",
      create_google_doc: "createGoogleDoc",
      append_to_google_doc: "appendToGoogleDoc",
      create_google_sheet: "createGoogleSheet",
      append_sheet_row: "appendSheetRow",
      read_sheet_rows: "readSheetRows",
      list_drive_files: "listDriveFiles",
      list_drive_activity: "listDriveActivity",
      create_task: "createTask",
      list_tasks: "listTasks",
      complete_task: "completeTask",
      create_google_slide: "createGoogleSlide",
      add_slide_page: "addSlidePage",
      list_play_app_reviews: "listPlayAppReviews",
      check_url_safety: "checkUrlSafety"
    };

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

    if (startIdx === -1) {
      return rawReply.replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "").trim();
    }

    const jsonStart = rawReply.indexOf("{", searchFrom);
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
      if (closeBrackets) {
        endIdx = jsonEnd + 1 + closeBrackets[0].length;
      } else if (closeFence) {
        endIdx = jsonEnd + 1 + closeFence[0].length;
      } else {
        endIdx = jsonEnd + 1;
      }
    }

    let cleanText = (rawReply.slice(0, startIdx) + rawReply.slice(endIdx))
      .replace(/```(?:json)?\s*```/gi, "")
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .replace(/\[video\]\([^)]+\)/gi, "")
      .trim();

    let directive = null;

    if (jsonStart !== -1 && jsonEnd !== -1) {
      try {
        const rawJsonStr = rawReply.slice(jsonStart, jsonEnd + 1);
        const jsonStr = this.sanitizeJsonString(rawJsonStr);
        directive = JSON.parse(jsonStr);
      } catch (_) {}
    }

    if (!directive && jsonStart !== -1) {
      const partialSnippet = rawReply.slice(jsonStart);
      const toolMatch = partialSnippet.match(/"tool"\s*:\s*"([^"]+)"/);
      if (toolMatch) {
        const queryMatch = partialSnippet.match(/"query"\s*:\s*"([^"]+)"/);
        const promptMatch = partialSnippet.match(/"prompt"\s*:\s*"([^"]+)"/);
        const titleMatch = partialSnippet.match(/"title"\s*:\s*"([^"]+)"/);
        const typeMatch = partialSnippet.match(/"type"\s*:\s*"([^"]+)"/);
        directive = {
          tool: toolMatch[1],
          params: {
            ...(queryMatch ? { query: queryMatch[1] } : {}),
            ...(promptMatch ? { prompt: promptMatch[1] } : {}),
            ...(titleMatch ? { title: titleMatch[1] } : {}),
            ...(typeMatch ? { type: typeMatch[1] } : {})
          }
        };
      }
    }

    if (!directive || !directive.tool) {
      return cleanText;
    }

    try {
      const params = { ...(directive.params || {}) };
      const toolName = legacyMap[directive.tool] || directive.tool;
      let res = null;

      if (
        toolName === "editAttachedImage" ||
        (toolName === "generateAiImage" &&
          Boolean(this.lastImageBase64) &&
          this.isImageEditOrSimilarRequest(params.prompt || params.query || "", false))
      ) {
        res = await this.editAttachedImageWithGemini(
          params.prompt || params.query || "",
          this.lastImageBase64
        );
        if (res?.localPreservedFallback || /(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(cleanText)) {
          cleanText = "";
        }
      } else if (toolName === "generateAiImage") {
        res = await this.generateCloudflareMedia("image", params.prompt || params.query || "", {
          width: params.width,
          height: params.height
        });
        if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(cleanText)) {
          cleanText = "";
        }
      } else if (toolName === "generateAiVideo") {
        if (
          Boolean(this.lastImageBase64) &&
          this.isImageToVideoRequest(params.prompt || params.title || "", false)
        ) {
          res = await this.generateVideoFromAttachedImage(
            params.title || params.prompt || "",
            this.lastImageBase64
          );
        } else {
          res = await this.generateCloudflareMedia("video", params.prompt || params.query || "", {
            title: params.title || ""
          });
        }
        if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(cleanText)) {
          cleanText = "";
        }
      } else if (toolName === "googleMaps") {
        res = await this.searchGoogleWeb(params.query || params.q || "", "maps");
      } else if (toolName === "googleSearch") {
        res = await this.searchGoogleWeb(params.query || params.q || "", params.type || "web");
        if (/(?:أعتذر|لا أستطيع|لا يمكنني|عدم توفر اتصال|مساعد ذكي نصي)/i.test(cleanText)) {
          cleanText = "";
        }
      } else if (window.KaramWorkspaceTools || window.KaramWorkspace) {
        if (toolName === "createCalendarEvent") {
          if (!params.title || params.title === "...") {
            params.title = "موعد جديد";
          }
          const fixedStart = this.normalizeDateTime(params.startTime);
          if (fixedStart) {
            params.startTime = fixedStart;
            const fixedEnd = this.normalizeDateTime(params.endTime);
            const startMs = new Date(fixedStart).getTime();
            if (fixedEnd && new Date(fixedEnd).getTime() > startMs) {
              params.endTime = fixedEnd;
            } else {
              params.endTime = this.formatDateWithOffset(
                new Date(startMs + 60 * 60 * 1000),
                this.getLocalTimezoneOffset()
              );
            }
          }
        }

        if (toolName === "createTask" && params.due) {
          const fixedDue = this.normalizeDateTime(params.due);
          if (fixedDue) {
            params.due = fixedDue;
          } else {
            delete params.due;
          }
        }

        if (window.KaramWorkspaceTools?.execute) {
          res = await window.KaramWorkspaceTools.execute(toolName, params);
        } else if (typeof window.KaramWorkspace?.[toolName] === "function") {
          res = await window.KaramWorkspace[toolName](params);
        } else if (typeof window.KaramWorkspace?.executeTool === "function") {
          res = await window.KaramWorkspace.executeTool(toolName, params);
        }
      }

      if (res) {
        const formatted = this.formatWorkspaceResult(res);
        cleanText = cleanText ? `${cleanText}\n\n${formatted}` : formatted;
      }
    } catch (wsErr) {
      cleanText += `\n\n⚠️ ${wsErr?.message || "تعذر تنفيذ الإجراء المطلوب."}`;
    }

    return cleanText.trim();
  }

  // ================= استدعاء النموذج مع تبديل تلقائي عند الضغط =================
  async requestModelWithFallback(primaryModel, systemInstruction, apiContents, signal) {
    const modelsToTry = Array.from(
      new Set([primaryModel, DEFAULT_MODEL, FALLBACK_FLASH_MODEL].filter(Boolean))
    );

    let lastError = null;

    for (let i = 0; i < modelsToTry.length; i++) {
      const modelName = modelsToTry[i];
      const response = await fetch(this.gasUrl, {
        method: "POST",
        redirect: "follow",
        cache: "no-store",
        signal,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          model: modelName,
          systemInstruction,
          contents: apiContents
        })
      });

      const rawResponseText = await response.text();
      let data;
      try {
        data = JSON.parse(rawResponseText);
      } catch (_) {
        throw new Error("استجابة غير صالحة من الخادم، تأكد من صلاحيات النشر.");
      }

      if (!response.ok || data.error) {
        const errMsg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message || `خطأ في الخادم (${response.status})`;
        lastError = new Error(errMsg);

        const canRetryModel =
          /high demand|overloaded|unavailable|not found|not supported|503|429|404|resource_exhausted/i.test(errMsg);
        if (canRetryModel && i < modelsToTry.length - 1) {
          continue;
        }
        throw lastError;
      }

      return data;
    }

    throw lastError || new Error("تعذر الاتصال بالنموذج.");
  }

  // ================= إدارة الجلسات =================
  loadLocalChats() {
    try {
      const parsed = JSON.parse(localStorage.getItem(this.keys.localChats) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  saveLocalChats() {
    const buildTrimmed = (maxMediaItems, maxTotalChars) => {
      let mediaCount = 0;
      let totalBytes = 0;

      return this.sessions.slice(0, 30).map((s) => {
        const msgs = [...(s.messages || [])].reverse().map((m) => {
          const updated = { ...m };

          if (updated.imageUrl) {
            mediaCount++;
            totalBytes += updated.imageUrl.length;
            if (mediaCount > maxMediaItems || totalBytes > maxTotalChars) {
              delete updated.imageUrl;
            }
          }

          if (typeof updated.text === "string") {
            updated.text = updated.text.replace(
              /\[\[AI_IMAGE_DOWNLOAD:data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+\]\]/g,
              "[[AI_IMAGE_DOWNLOAD]]"
            );

            if (updated.text.includes("data:image/") || updated.text.includes("[[STORYBOARD_VIDEO:")) {
              mediaCount++;
              totalBytes += updated.text.length;
              if (mediaCount > maxMediaItems || totalBytes > maxTotalChars) {
                updated.text = updated.text
                  .replace(/\[\[STORYBOARD_VIDEO:[^\]]+\]\]/g, "🎬 *[تم إنشاء فيديو بالذكاء الاصطناعي سابقاً]*")
                  .replace(/!\[([^\]]*)\]\(data:image\/[^)]+\)/g, "🖼️ *[تم توليد صورة: $1]*")
                  .replace(/\[\[AI_IMAGE_DOWNLOAD(?::[^\]]+)?\]\]/g, "");
              }
            }
          }
          return updated;
        }).reverse();

        return { ...s, messages: msgs };
      });
    };

    const tiers = [
      [6, 2200000],
      [3, 1200000],
      [1, 500000],
      [0, 0]
    ];

    for (const [maxItems, maxBytes] of tiers) {
      try {
        const payload = JSON.stringify(buildTrimmed(maxItems, maxBytes));
        localStorage.setItem(this.keys.localChats, payload);
        return;
      } catch (_) {}
    }
  }

  getActiveSession() {
    return this.sessions.find((s) => s.id === this.activeSessionId) || null;
  }

  startNewChat() {
    this.stopSpeaking();
    this.activeSessionId = null;
    this.lastImageBase64 = "";
    this.clearAttachment();
    const chatBox = document.getElementById("chat-messages");
    const welcome = document.getElementById("welcome-screen");
    if (chatBox) chatBox.innerHTML = "";
    if (welcome) welcome.style.display = "flex";
    this.renderSidebarHistory();
    document.getElementById("sidebar")?.classList.remove("open");
  }

  openChatSession(sessionId) {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (!session) return;

    this.stopSpeaking();
    this.activeSessionId = session.id;
    this.lastImageBase64 = "";

    const reversedMsgs = [...(session.messages || [])].reverse();
    for (const m of reversedMsgs) {
      if (typeof m.imageUrl === "string" && m.imageUrl.startsWith("data:image/")) {
        this.lastImageBase64 = m.imageUrl.split(",")[1] || "";
        break;
      }
      if (typeof m.text === "string") {
        const inlineMatch = m.text.match(/data:image\/[a-zA-Z0-9.+-]+;base64,([A-Za-z0-9+/=]+)/);
        if (inlineMatch && inlineMatch[1]) {
          this.lastImageBase64 = inlineMatch[1];
          break;
        }
      }
    }

    const welcome = document.getElementById("welcome-screen");
    if (welcome) welcome.style.display = "none";

    const container = document.getElementById("chat-messages");
    if (container) {
      container.innerHTML = "";
      (session.messages || []).forEach((msg) => {
        this.renderMessageBubble(msg.role, msg.text, msg.attachmentName, msg.imageUrl || "");
      });
    }

    this.renderSidebarHistory();
    this.scrollToBottom();
    document.getElementById("sidebar")?.classList.remove("open");
  }

  async deleteChatSession(sessionId) {
    this.sessions = this.sessions.filter((s) => s.id !== sessionId);
    this.saveLocalChats();

    if (this.activeSessionId === sessionId) {
      this.startNewChat();
    } else {
      this.renderSidebarHistory();
    }

    if (window.KaramFirebase?.isLoggedIn?.()) {
      await window.KaramFirebase.deleteChatSession(sessionId);
    }
  }

  renderSidebarHistory() {
    const list = document.getElementById("chat-history-list");
    if (!list) return;

    if (this.sessions.length === 0) {
      list.innerHTML = '<li class="empty-list-hint">لا توجد محادثات سابقة</li>';
      return;
    }

    list.innerHTML = "";
    this.sessions.forEach((s) => {
      const li = document.createElement("li");
      li.className = `history-item ${s.id === this.activeSessionId ? "active" : ""}`;

      const titleSpan = document.createElement("span");
      titleSpan.className = "history-item-title";
      titleSpan.textContent = s.title || "محادثة";

      const delBtn = document.createElement("button");
      delBtn.className = "history-del-btn";
      delBtn.type = "button";
      delBtn.title = "حذف";
      delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';

      li.addEventListener("click", (e) => {
        if (e.target.closest(".history-del-btn")) return;
        this.openChatSession(s.id);
      });

      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.deleteChatSession(s.id);
      });

      li.appendChild(titleSpan);
      li.appendChild(delBtn);
      list.appendChild(li);
    });
  }

  // ================= إرسال الرسائل =================
  async sendMessage(rawText, options = {}) {
    const text = (rawText || "").trim();
    const liveFrameAttachment = options.liveAttachment || null;
    const isFromLive = Boolean(options.fromLive);

    if (!text && !this.pendingAttachment && !liveFrameAttachment) return;

    if (!this.gasUrl || !this.gasUrl.includes("/exec")) {
      this.renderErrorBubble("يرجى ضبط رابط Google Apps Script الصحيح أولاً.");
      return;
    }

    if (this.isBusy) return;

    let typingNode = null;
    let timeoutId = null;

    try {
      this.isBusy = true;
      this.setBusyState(true);
      this.stopSpeaking();
      this.closeAttachPopover();

      if (isFromLive) {
        this.updateLiveState("thinking", "جاري تحليل رسالتك...");
      }

      const welcome = document.getElementById("welcome-screen");
      if (welcome) welcome.style.display = "none";

      let session = this.getActiveSession();
      if (!session) {
        session = {
          id: "chat_" + Date.now(),
          title: (text || this.pendingAttachment?.name || (isFromLive ? "محادثة Live" : "محادثة جديدة")).slice(0, 42),
          messages: [],
          updatedAtLocal: new Date().toISOString()
        };
        this.sessions.unshift(session);
        this.activeSessionId = session.id;
      }

      if (!Array.isArray(session.messages)) {
        session.messages = [];
      }

      const currentAttachment = liveFrameAttachment || this.pendingAttachment;
      const hasFreshImageAttachment = Boolean(currentAttachment?.type === "image" && currentAttachment.data);
      if (hasFreshImageAttachment) {
        this.lastImageBase64 = currentAttachment.data;
      }

      if (!liveFrameAttachment) {
        this.clearAttachment();
      }

      const displayUserText =
        text ||
        (currentAttachment?.type === "image"
          ? "صف وحلل هذه الصورة بالتفصيل."
          : `تحليل الملف المرفق: ${currentAttachment?.name || "ملف"}`);

      const bubbleImageUrl = currentAttachment?.type === "image" ? currentAttachment.previewUrl || "" : "";
      this.renderMessageBubble("user", displayUserText, currentAttachment?.name || "", bubbleImageUrl);

      session.messages.push({
        role: "user",
        text: displayUserText,
        attachmentName: currentAttachment?.name || "",
        imageUrl: bubbleImageUrl
      });
      session.updatedAtLocal = new Date().toISOString();
      this.saveLocalChats();
      this.renderSidebarHistory();

      // 0) التنفيذ الفوري لتحسين جودة الصورة المرفقة HD محلياً (0% استهلاك حصة)
      const activeImageBase64 = hasFreshImageAttachment
        ? currentAttachment.data
        : this.lastImageBase64;

      if (Boolean(activeImageBase64) && this.isEnhanceQualityRequest(text)) {
        typingNode = this.renderTypingIndicator();
        const enhancedUrl = await this.enhanceImageQualityHD(activeImageBase64);
        typingNode?.remove();
        typingNode = null;

        const replyText = `✨ تم تحسين جودة الصورة وإضاءتها ووضوحها بدقة عالية مع الحفاظ الكامل على الملامح:\n\n![صورة محسنة الجودة](${enhancedUrl})\n[[AI_IMAGE_DOWNLOAD]]`;
        session.messages.push({ role: "model", text: replyText });
        session.updatedAtLocal = new Date().toISOString();
        this.saveLocalChats();
        this.renderMessageBubble("model", replyText);

        if (window.KaramFirebase?.isLoggedIn?.()) {
          window.KaramFirebase.saveChatSession(session).catch(() => {});
        }

        if (isFromLive && this.isLiveActive) {
          const speakMsg = "تم تحسين جودة الصورة وإضاءتها بدقة عالية.";
          const modelCap = document.getElementById("live-model-transcript");
          if (modelCap) modelCap.textContent = speakMsg;
          this.speakArabic(speakMsg, true, () => {
            if (this.isLiveActive && !this.liveMicPaused) {
              this.startLiveListening();
            }
          });
        }
        return;
      }

      // 0.25) التنفيذ الفوري لتحويل الصورة المرفقة إلى فيديو متحرك بالذكاء الاصطناعي
      if (Boolean(activeImageBase64) && this.isImageToVideoRequest(text, hasFreshImageAttachment)) {
        typingNode = this.renderTypingIndicator();
        const videoFromImgRes = await this.generateVideoFromAttachedImage(text, activeImageBase64);
        typingNode?.remove();
        typingNode = null;

        const formatted = this.formatWorkspaceResult(videoFromImgRes);
        const replyText = videoFromImgRes?.mediaWorkerResult
          ? `🎬 تم تصميم الفيديو بالذكاء الاصطناعي من صورتك المرفقة:\n\n${formatted}`
          : formatted;

        session.messages.push({ role: "model", text: replyText });
        session.updatedAtLocal = new Date().toISOString();
        this.saveLocalChats();
        this.renderMessageBubble("model", replyText);

        if (window.KaramFirebase?.isLoggedIn?.()) {
          window.KaramFirebase.saveChatSession(session).catch(() => {});
        }

        if (isFromLive && this.isLiveActive) {
          const speakMsg = "تم تصميم الفيديو من صورتك بنجاح.";
          const modelCap = document.getElementById("live-model-transcript");
          if (modelCap) modelCap.textContent = speakMsg;
          this.speakArabic(speakMsg, true, () => {
            if (this.isLiveActive && !this.liveMicPaused) {
              this.startLiveListening();
            }
          });
        }
        return;
      }

      // 0.5) التنفيذ الفوري لتغيير خلفية الصورة المرفقة أو توليد صورة مطابقة لملامحها
      if (Boolean(activeImageBase64) && this.isImageEditOrSimilarRequest(text, hasFreshImageAttachment)) {
        typingNode = this.renderTypingIndicator();
        const editRes = await this.editAttachedImageWithGemini(text, activeImageBase64);
        typingNode?.remove();
        typingNode = null;

        const formatted = this.formatWorkspaceResult(editRes);
        const intro = editRes?.mediaWorkerResult
          ? (this.isBackgroundChangeRequest(text)
              ? "✨ تم تغيير خلفية الصورة مع الحفاظ على صورتك وملامحك الحقيقية:\n\n"
              : "✨ تم تصميم الصورة المطلوبة بناءً على ملامح صورتك:\n\n")
          : "";
        const replyText = `${intro}${formatted}`;

        session.messages.push({ role: "model", text: replyText });
        session.updatedAtLocal = new Date().toISOString();
        this.saveLocalChats();
        this.renderMessageBubble("model", replyText);

        if (window.KaramFirebase?.isLoggedIn?.()) {
          window.KaramFirebase.saveChatSession(session).catch(() => {});
        }

        if (isFromLive && this.isLiveActive) {
          const speakMsg = "تم تعديل الصورة المطلوبة بنجاح.";
          const modelCap = document.getElementById("live-model-transcript");
          if (modelCap) modelCap.textContent = speakMsg;
          this.speakArabic(speakMsg, true, () => {
            if (this.isLiveActive && !this.liveMicPaused) {
              this.startLiveListening();
            }
          });
        }
        return;
      }

      // 1) التنفيذ الفوري لأوامر Google Workspace المباشرة
      if (!currentAttachment && text && window.KaramWorkspaceTools?.handleQuickVoiceCommand) {
        const quickRes = await window.KaramWorkspaceTools.handleQuickVoiceCommand(text);
        if (quickRes) {
          const replyText = this.formatWorkspaceResult(quickRes);

          session.messages.push({ role: "model", text: replyText });
          session.updatedAtLocal = new Date().toISOString();
          this.saveLocalChats();
          this.renderMessageBubble("model", replyText);

          if (window.KaramFirebase?.isLoggedIn?.()) {
            window.KaramFirebase.saveChatSession(session).catch(() => {});
          }

          if (isFromLive && this.isLiveActive) {
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = replyText;
            this.speakArabic(replyText, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.startLiveListening();
              }
            });
          } else {
            this.speakArabic(replyText);
          }
          return;
        }
      }

      // 2) التنفيذ الفوري لطلبات توليد الصور الجديدة والفيديو بالذكاء الاصطناعي عبر Cloudflare Worker
      if (!currentAttachment && text) {
        const aiGenReq = this.detectAiMediaGenerationRequest(text);
        if (aiGenReq) {
          typingNode = this.renderTypingIndicator();
          const mediaRes = await this.generateCloudflareMedia(
            aiGenReq.type,
            aiGenReq.prompt,
            aiGenReq.type === "video" ? { title: aiGenReq.prompt } : {}
          );
          typingNode?.remove();
          typingNode = null;

          const replyText = this.formatWorkspaceResult(mediaRes);

          session.messages.push({ role: "model", text: replyText });
          session.updatedAtLocal = new Date().toISOString();
          this.saveLocalChats();
          this.renderMessageBubble("model", replyText);

          if (window.KaramFirebase?.isLoggedIn?.()) {
            window.KaramFirebase.saveChatSession(session).catch(() => {});
          }

          if (isFromLive && this.isLiveActive) {
            const speakMsg =
              aiGenReq.type === "video"
                ? "تم تجهيز الفيديو المطلوب بنجاح."
                : "تم تصميم الصورة المطلوبة بنجاح.";
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = speakMsg;
            this.speakArabic(speakMsg, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.startLiveListening();
              }
            });
          }
          return;
        }
      }

      // 3) التنفيذ الفوري لطلبات يوتيوب والفيديو والأغاني عبر Google Apps Script
      if (!currentAttachment && text) {
        const directMedia = this.detectDirectMediaRequest(text);
        if (directMedia) {
          typingNode = this.renderTypingIndicator();
          const videoRes = await this.searchGoogleWeb(directMedia.query, directMedia.type);
          typingNode?.remove();
          typingNode = null;

          const replyText = this.formatWorkspaceResult(videoRes);

          session.messages.push({ role: "model", text: replyText });
          session.updatedAtLocal = new Date().toISOString();
          this.saveLocalChats();
          this.renderMessageBubble("model", replyText);

          if (window.KaramFirebase?.isLoggedIn?.()) {
            window.KaramFirebase.saveChatSession(session).catch(() => {});
          }

          if (isFromLive && this.isLiveActive) {
            const speakMsg = "تفضل، هذه نتائج يوتيوب المطلوبة.";
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = speakMsg;
            this.speakArabic(speakMsg, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.startLiveListening();
              }
            });
          }
          return;
        }
      }

      typingNode = this.renderTypingIndicator();

      // 4) البحث الحي التلقائي في جوجل
      let liveSearchContext = "";
      let liveSearchSourcesBlock = "";

      if (!currentAttachment && text && this.isRealTimeQuery(text, session)) {
        const searchQuery = this.buildContextualSearchQuery(text, session);
        const searchRes = await this.searchGoogleWeb(searchQuery);

        if (Array.isArray(searchRes.items) && searchRes.items.length > 0) {
          const topItems = searchRes.items.slice(0, 5);
          liveSearchContext =
            `[نتائج بحث جوجل الحية الآن حول "${searchQuery}"]\n` +
            topItems
              .map((it, idx) => `${idx + 1}. ${it.title || ""}: ${it.snippet || ""} (${it.link || ""})`)
              .join("\n");

          const linksList = topItems
            .filter((it) => it.link)
            .slice(0, 3)
            .map((it, idx) => `${idx + 1}. [${it.title || "مصدر"}](${it.link})`)
            .join("\n");

          if (linksList) {
            liveSearchSourcesBlock = `\n\n---\n🔍 **مصادر البحث (${searchQuery}):**\n${linksList}`;
          }
        }
      }

      const currentParts = [];
      if (currentAttachment?.type === "image") {
        currentParts.push({
          inlineData: {
            mimeType: currentAttachment.mimeType,
            data: currentAttachment.data
          }
        });
      } else if (currentAttachment?.type === "text") {
        currentParts.push({
          text: `[محتوى الملف المرفق: ${currentAttachment.name}]\n${currentAttachment.data}`
        });
      }

      if (liveSearchContext) {
        currentParts.push({
          text:
            `${liveSearchContext}\n\n` +
            `تعليمات الإجابة: اعتمد على نتائج البحث الحية أعلاه للإجابة على طلب المستخدم التالي بدقة ووضوح وبالأرقام المتوفرة فيها، ولا تعتذر أبداً عن عدم توفر اتصال بالإنترنت.\n` +
            `طلب المستخدم: ${displayUserText}`
        });
      } else if (displayUserText) {
        currentParts.push({ text: displayUserText });
      }

      const apiContents = session.messages.slice(-7, -1).map((m) => {
        const cleanHistoryText = String(m.text || "")
          .replace(/\[\[STORYBOARD_VIDEO:[^\]]+\]\]/g, "[تم إنشاء فيديو بالذكاء الاصطناعي]")
          .replace(/!\[([^\]]*)\]\(data:image\/[^)]+\)/g, "[تم توليد صورة: $1]")
          .replace(/\[\[AI_IMAGE_DOWNLOAD(?::[^\]]+)?\]\]/g, "")
          .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "[صورة]")
          .trim();
        return {
          role: m.role,
          parts: [{ text: cleanHistoryText || "..." }]
        };
      });
      apiContents.push({ role: "user", parts: currentParts });

      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), 55000);

      const activeModel = resolveValidModel(this.model, this.isOwnerUser());
      const baseProfile = (window.KARAM_AI_PROFILE || "").trim();
      const customPrompt = (this.systemPrompt || "").trim();
      const workspacePrompt = this.getWorkspaceSystemPrompt();
      const liveInstruction = isFromLive
        ? "أنت الآن في وضع محادثة صوتية حية (Karam Live). أجب باللغة العربية بأسلوب طبيعي ومباشر ومختصر يناسب الاستماع الصوتي، وتجنب الرموز المعقدة أو الأكواد الطويلة إلا إذا طُلبت."
        : "";

      const finalSystemInstruction =
        [baseProfile, customPrompt, workspacePrompt, liveInstruction]
          .filter(Boolean)
          .join("\n\n---\n") ||
        "أنت مساعد ذكاء اصطناعي ذكي ومفيد اسمك Karam AI. أجب باللغة العربية بوضوح وتنظيم واحترافية.";

      const data = await this.requestModelWithFallback(
        activeModel,
        finalSystemInstruction,
        apiContents,
        controller.signal
      );

      clearTimeout(timeoutId);
      timeoutId = null;

      typingNode?.remove();
      typingNode = null;

      const rawReplyText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim() || "لم يتم استلام رد من النموذج.";

      let replyText = await this.processWorkspaceDirectives(rawReplyText);
      if (liveSearchSourcesBlock && !isFromLive) {
        replyText += liveSearchSourcesBlock;
      }

      session.messages.push({ role: "model", text: replyText });
      session.updatedAtLocal = new Date().toISOString();
      this.saveLocalChats();

      this.renderMessageBubble("model", replyText);

      if (window.KaramFirebase?.isLoggedIn?.()) {
        window.KaramFirebase.saveChatSession(session).catch(() => {});
      }

      if (isFromLive && this.isLiveActive) {
        const modelCap = document.getElementById("live-model-transcript");
        if (modelCap) modelCap.textContent = replyText;
        this.speakArabic(replyText, true, () => {
          if (this.isLiveActive && !this.liveMicPaused) {
            this.startLiveListening();
          }
        });
      } else {
        this.speakArabic(replyText);
      }
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      typingNode?.remove();
      let reason = err?.message || "حدث خطأ غير متوقع.";
      if (err?.name === "AbortError") {
        reason = "انتهت مهلة الاتصال (55 ثانية)، تأكد من سرعة الإنترنت وأعد المحاولة.";
      } else if (reason === "Failed to fetch") {
        reason = "تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت وأعد المحاولة.";
      }
      this.renderErrorBubble(`تعذر الحصول على رد: ${reason}`);

      if (isFromLive && this.isLiveActive) {
        this.updateLiveState("listening", reason);
        setTimeout(() => {
          if (this.isLiveActive && !this.liveMicPaused) this.startLiveListening();
        }, 1200);
      }
    } finally {
      this.isBusy = false;
      this.setBusyState(false);
    }
  }

  // ================= عرض الفقاعات وتنسيق Markdown =================
  renderMessageBubble(role, text, attachmentName = "", imageUrl = "") {
    const container = document.getElementById("chat-messages");
    if (!container) return;

    const row = document.createElement("div");
    row.className = `msg-row ${role}`;

    if (role === "user") {
      const bubble = document.createElement("div");
      bubble.className = "msg-bubble-user";

      if (imageUrl) {
        const imgEl = document.createElement("img");
        imgEl.className = "msg-bubble-image";
        imgEl.src = imageUrl;
        imgEl.alt = attachmentName || "صورة مرفقة";
        imgEl.addEventListener("click", () => this.openLightbox(imageUrl));
        bubble.appendChild(imgEl);
      } else if (attachmentName) {
        const tag = document.createElement("div");
        tag.className = "msg-attachment-tag";
        tag.innerHTML = `<i class="fa-solid fa-paperclip"></i> <span>${this.escapeHtml(attachmentName)}</span>`;
        bubble.appendChild(tag);
      }

      if (text) {
        const textNode = document.createElement("div");
        textNode.textContent = text;
        bubble.appendChild(textNode);
      }

      row.appendChild(bubble);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "model-msg-container";

      const avatar = document.createElement("div");
      avatar.className = "model-avatar";
      avatar.innerHTML = '<i class="fa-solid fa-sparkles"></i>';

      const body = document.createElement("div");
      body.className = "model-content-body";
      body.innerHTML = this.formatRichText(text);

      body.querySelectorAll("img.chat-media-img").forEach((imgEl) => {
        imgEl.addEventListener("click", () => this.openLightbox(imgEl.src));
        imgEl.addEventListener("error", () => {
          imgEl.style.display = "none";
        });
      });

      body.querySelectorAll(".ai-dl-btn").forEach((btn) => {
        btn.addEventListener("click", () => this.downloadBubbleImage(btn));
      });

      body.querySelectorAll(".storyboard-video-host[data-payload]").forEach((hostEl) => {
        this.compileStoryboardToRealVideo(hostEl);
      });

      body.querySelectorAll(".copy-code-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const codeText = btn.closest(".code-block-wrapper")?.querySelector("code")?.innerText || "";
          navigator.clipboard?.writeText(codeText);
          btn.innerHTML = '<i class="fa-solid fa-check"></i> تم النسخ';
          setTimeout(() => {
            btn.innerHTML = '<i class="fa-regular fa-copy"></i> نسخ';
          }, 1500);
        });
      });

      const actions = document.createElement("div");
      actions.className = "model-msg-actions";

      const speakBtn = document.createElement("button");
      speakBtn.type = "button";
      speakBtn.className = "msg-mini-btn";
      speakBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i> استماع';
      speakBtn.addEventListener("click", () => {
        if (this.isSpeaking) {
          this.stopSpeaking();
        } else {
          this.speakArabic(text, true);
        }
      });

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "msg-mini-btn";
      copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> نسخ الرد';
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(text);
        copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> نُسخ';
        setTimeout(() => {
          copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> نسخ الرد';
        }, 1500);
      });

      actions.appendChild(speakBtn);
      actions.appendChild(copyBtn);
      body.appendChild(actions);

      wrap.appendChild(avatar);
      wrap.appendChild(body);
      row.appendChild(wrap);
    }

    container.appendChild(row);
    this.scrollToBottom();
  }

  openLightbox(src) {
    const lb = document.getElementById("image-lightbox");
    const img = document.getElementById("lightbox-img");
    if (lb && img && src) {
      img.src = src;
      lb.style.display = "flex";
    }
  }

  closeLightbox() {
    const lb = document.getElementById("image-lightbox");
    if (lb) lb.style.display = "none";
  }

  // ================= الحفظ والتحميل الفعلي للصور والفيديو (يدعم Android Capacitor + المتصفح) =================
  async saveMediaFile(dataUrlOrBlob, fileName) {
    try {
      let dataUrl = "";
      let blob = null;

      if (dataUrlOrBlob instanceof Blob) {
        blob = dataUrlOrBlob;
        dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } else {
        dataUrl = String(dataUrlOrBlob || "");
      }

      if (!dataUrl) return;

      const capPlugins = window.Capacitor?.Plugins;
      const isNative = Boolean(window.Capacitor?.isNativePlatform?.() || capPlugins?.Filesystem);

      if (isNative && capPlugins?.Filesystem) {
        const base64Data = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;

        try {
          await capPlugins.Filesystem.writeFile({
            path: fileName,
            data: base64Data,
            directory: "DOCUMENTS",
            recursive: true
          });
        } catch (_) {}

        const saved = await capPlugins.Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: "CACHE",
          recursive: true
        });

        if (capPlugins.Share && saved?.uri) {
          try {
            await capPlugins.Share.share({
              title: fileName,
              url: saved.uri,
              dialogTitle: "حفظ أو مشاركة الملف"
            });
          } catch (shareErr) {
            const msg = String(shareErr?.message || shareErr || "").toLowerCase();
            if (!msg.includes("cancel") && !msg.includes("dismiss")) {
              throw shareErr;
            }
          }
          return;
        }
      }

      if (!blob) {
        const parts = dataUrl.split(",");
        const mime = (parts[0].match(/:(.*?);/) || [])[1] || "application/octet-stream";
        const binary = atob(parts[1] || "");
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: mime });
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(blobUrl);
      }, 4000);
    } catch (err) {
      this.renderErrorBubble(`تعذر حفظ الملف: ${err?.message || "حدث خطأ غير متوقع"}`);
    }
  }

  async downloadBubbleImage(btn) {
    const body = btn?.closest(".model-content-body");
    if (!body) return;
    const btns = Array.from(body.querySelectorAll(".ai-dl-btn"));
    const imgs = Array.from(body.querySelectorAll("img.chat-media-img"));
    const idx = btns.indexOf(btn);
    const targetImg = idx >= 0 && imgs[idx] ? imgs[idx] : imgs[0];
    if (!targetImg?.src) return;

    const oldHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';

    try {
      await this.saveMediaFile(targetImg.src, `karam-ai-${Date.now()}.jpg`);
    } finally {
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }
  }

  renderTypingIndicator() {
    const container = document.getElementById("chat-messages");
    if (!container) return null;
    const row = document.createElement("div");
    row.className = "msg-row model";
    row.innerHTML = `
      <div class="model-msg-container">
        <div class="model-avatar"><i class="fa-solid fa-sparkles"></i></div>
        <div class="typing-dots"><span></span><span></span><span></span></div>
      </div>
    `;
    container.appendChild(row);
    this.scrollToBottom();
    return row;
  }

  renderErrorBubble(msg) {
    const container = document.getElementById("chat-messages");
    if (!container) return;
    const welcome = document.getElementById("welcome-screen");
    if (welcome) welcome.style.display = "none";
    const div = document.createElement("div");
    div.className = "msg-error";
    div.textContent = msg;
    container.appendChild(div);
    this.scrollToBottom();
  }

  escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  sanitizeMediaUrl(rawUrl) {
    const clean = String(rawUrl || "").replace(/["'<>\s]/g, "").trim();
    if (/^https?:\/\//i.test(clean)) return clean;
    if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(clean)) return clean;
    return "";
  }

  // ================= تحويل المشاهد إلى ملف فيديو حقيقي قابل للتشغيل والتحميل =================
  renderStoryboardHtml(encodedPayload) {
    const safePayload = this.escapeHtml(encodedPayload);
    return `
      <div class="storyboard-video-host" data-payload="${safePayload}" style="border:1px solid rgba(56,189,248,0.35);border-radius:14px;padding:12px;background:rgba(15,23,42,0.65);margin-top:6px;">
        <div style="display:flex;align-items:center;gap:8px;color:#38bdf8;font-weight:700;font-size:0.95rem;">
          <i class="fa-solid fa-film fa-spin"></i>
          <span class="vid-status-label">جاري دمج المشاهد وإخراج الفيديو... 0%</span>
        </div>
        <div style="width:100%;height:6px;background:rgba(148,163,184,0.2);border-radius:99px;overflow:hidden;margin-top:8px;">
          <div class="vid-progress-bar" style="width:5%;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);transition:width 0.2s;"></div>
        </div>
      </div>
    `;
  }

  wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || "").split(/\s+/);
    const lines = [];
    let current = "";
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 2);
  }

  async compileStoryboardToRealVideo(hostEl) {
    if (!hostEl || hostEl.dataset.compiled === "1") return;
    hostEl.dataset.compiled = "1";

    let payload;
    try {
      payload = JSON.parse(decodeURIComponent(hostEl.dataset.payload || ""));
    } catch (_) {
      hostEl.innerHTML = "⚠️ تعذر قراءة بيانات الفيديو.";
      return;
    }

    const validScenes = (Array.isArray(payload.scenes) ? payload.scenes : []).filter((s) => s.imageDataUrl);
    if (validScenes.length === 0) {
      hostEl.innerHTML = "⚠️ تعذر توليد مشاهد الفيديو من الخادم.";
      return;
    }

    const fullNarration = validScenes.map((s) => s.narration || "").filter(Boolean).join(" . ");
    const safeTitle = this.escapeHtml(payload.title || "فيديو بالذكاء الاصطناعي");

    const loadedImgs = await Promise.all(
      validScenes.map(
        (sc) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = sc.imageDataUrl;
          })
      )
    );

    const readyScenes = validScenes
      .map((sc, i) => ({ ...sc, img: loadedImgs[i] }))
      .filter((s) => s.img);

    if (readyScenes.length === 0) {
      hostEl.innerHTML = "⚠️ تعذر تحميل صور مشاهد الفيديو.";
      return;
    }

    const canRecord =
      typeof MediaRecorder !== "undefined" &&
      typeof HTMLCanvasElement.prototype.captureStream === "function";

    if (!canRecord) {
      this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 854;
    canvas.height = 480;
    canvas.style.cssText =
      "position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;";
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const mimeCandidates = [
      "video/webm;codecs=vp8",
      "video/webm",
      "video/mp4"
    ];
    const selectedMime = mimeCandidates.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch (_) {
        return false;
      }
    }) || "";

    let stream;
    let recorder;
    try {
      stream = canvas.captureStream(20);
      recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime, videoBitsPerSecond: 2000000 })
        : new MediaRecorder(stream);
    } catch (_) {
      try { canvas.remove(); } catch (_) {}
      this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
      return;
    }

    const chunks = [];
    let finished = false;
    let timerId = null;
    let watchdogId = null;

    const cleanupTimers = () => {
      if (timerId) clearInterval(timerId);
      if (watchdogId) clearTimeout(watchdogId);
      try { stream?.getTracks?.().forEach((t) => t.stop()); } catch (_) {}
      try { canvas.remove(); } catch (_) {}
    };

    const fallbackNow = () => {
      if (finished) return;
      finished = true;
      cleanupTimers();
      try { if (recorder.state !== "inactive") recorder.stop(); } catch (_) {}
      this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
    };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onerror = () => fallbackNow();

    const sceneDurationMs = 2600;
    const totalDurationMs = readyScenes.length * sceneDurationMs;
    const statusLabel = hostEl.querySelector(".vid-status-label");
    const progressBar = hostEl.querySelector(".vid-progress-bar");

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      cleanupTimers();

      if (chunks.length === 0) {
        this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
        return;
      }

      const finalMime = recorder.mimeType || selectedMime || "video/webm";
      const ext = finalMime.includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size < 1000) {
        this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
        return;
      }

      const videoUrl = URL.createObjectURL(blob);

      hostEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong style="color:#38bdf8;font-size:0.96rem;">🎬 ${safeTitle}</strong>
          <span style="font-size:0.75rem;color:#94a3b8;background:rgba(56,189,248,0.12);padding:2px 8px;border-radius:99px;">فيديو AI (${readyScenes.length} مشاهد)</span>
        </div>
        <video controls playsinline autoplay muted loop src="${videoUrl}" style="width:100%;border-radius:10px;background:#000;display:block;max-height:360px;"></video>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button type="button" class="msg-mini-btn vid-dl-btn">
            <i class="fa-solid fa-download"></i> تحميل الفيديو
          </button>
          <button type="button" class="msg-mini-btn vid-speak-btn">
            <i class="fa-solid fa-volume-high"></i> تشغيل التعليق الصوتي
          </button>
        </div>
      `;

      hostEl.querySelector(".vid-dl-btn")?.addEventListener("click", async (e) => {
        const dlBtn = e.currentTarget;
        const oldHtml = dlBtn.innerHTML;
        dlBtn.disabled = true;
        dlBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';
        try {
          await this.saveMediaFile(blob, `karam-ai-video-${Date.now()}.${ext}`);
        } finally {
          dlBtn.disabled = false;
          dlBtn.innerHTML = oldHtml;
        }
      });

      hostEl.querySelector(".vid-speak-btn")?.addEventListener("click", () => {
        this.speakArabic(fullNarration, true);
      });
      this.scrollToBottom();
    };

    const renderSceneFrame = (elapsed) => {
      const sceneIdx = Math.min(readyScenes.length - 1, Math.floor(elapsed / sceneDurationMs));
      const sceneProgress = (elapsed % sceneDurationMs) / sceneDurationMs;
      const sc = readyScenes[sceneIdx];

      ctx.fillStyle = "#090d16";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // الحفاظ على نسبة أبعاد الصورة الأصلية مع ملء الكادر بسلاسة
      const baseScale = Math.max(canvas.width / sc.img.width, canvas.height / sc.img.height);
      const zoom = baseScale * (1.0 + sceneProgress * 0.12);
      const panX = (sceneIdx % 2 === 0 ? -1 : 1) * sceneProgress * 18;
      const drawW = sc.img.width * zoom;
      const drawH = sc.img.height * zoom;
      const offsetX = (canvas.width - drawW) / 2 + panX;
      const offsetY = (canvas.height - drawH) / 2;

      let alpha = 1;
      if (sceneProgress < 0.12) alpha = sceneProgress / 0.12;
      else if (sceneProgress > 0.9 && sceneIdx < readyScenes.length - 1) alpha = (1 - sceneProgress) / 0.1;

      ctx.save();
      ctx.globalAlpha = Math.max(0.2, Math.min(1, alpha));
      ctx.drawImage(sc.img, offsetX, offsetY, drawW, drawH);
      ctx.restore();

      const grad = ctx.createLinearGradient(0, canvas.height - 130, 0, canvas.height);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.88)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, canvas.height - 130, canvas.width, 130);

      const caption = String(sc.narration || "").trim();
      if (caption) {
        const isAr = /[\u0600-\u06FF]/.test(caption);
        ctx.save();
        ctx.direction = isAr ? "rtl" : "ltr";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = isAr
          ? 'bold 26px "Cairo", "Tajawal", "Noto Sans Arabic", Tahoma, sans-serif'
          : 'bold 24px "Poppins", "Segoe UI", Arial, sans-serif';

        const lines = this.wrapCanvasText(ctx, caption, canvas.width * 0.86);
        lines.forEach((line, lIdx) => {
          const yPos = canvas.height - (lines.length === 1 ? 42 : 58 - lIdx * 32);
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(0,0,0,0.9)";
          ctx.strokeText(line, canvas.width / 2, yPos);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(line, canvas.width / 2, yPos);
        });
        ctx.restore();
      }
    };

    try {
      renderSceneFrame(0);
      recorder.start(250);
    } catch (_) {
      fallbackNow();
      return;
    }

    const startTime = Date.now();

    watchdogId = setTimeout(() => {
      if (!finished) fallbackNow();
    }, totalDurationMs + 2800);

    timerId = setInterval(() => {
      if (finished) return;
      const elapsed = Date.now() - startTime;

      if (elapsed >= totalDurationMs) {
        clearInterval(timerId);
        if (statusLabel) statusLabel.textContent = "جاري حفظ ملف الفيديو... 100%";
        if (progressBar) progressBar.style.width = "100%";
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch (_) {
          fallbackNow();
        }
        return;
      }

      const pct = Math.min(99, Math.max(1, Math.round((elapsed / totalDurationMs) * 100)));
      if (statusLabel) statusLabel.textContent = `جاري دمج المشاهد وإخراج الفيديو... ${pct}%`;
      if (progressBar) progressBar.style.width = `${pct}%`;

      renderSceneFrame(elapsed);
    }, 50);
  }

  renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration) {
    let idx = 0;
    let playing = true;

    hostEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:#38bdf8;font-size:0.96rem;">🎬 ${safeTitle}</strong>
        <span class="fb-counter" style="font-size:0.78rem;color:#94a3b8;background:rgba(56,189,248,0.12);padding:2px 8px;border-radius:99px;">مشهد 1 / ${readyScenes.length}</span>
      </div>
      <div style="position:relative;border-radius:10px;overflow:hidden;background:#000;aspect-ratio:16/9;">
        <img class="fb-img" src="${readyScenes[0].imageDataUrl}" style="width:100%;height:100%;object-fit:cover;display:block;transform:scale(1.06);transition:transform 3.2s ease-out;">
        <div class="fb-cap" style="position:absolute;bottom:0;inset-inline:0;padding:14px 12px;background:linear-gradient(transparent,rgba(0,0,0,0.9));color:#fff;text-align:center;font-weight:700;font-size:0.95rem;">${this.escapeHtml(readyScenes[0].narration)}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
        <button type="button" class="msg-mini-btn fb-toggle"><i class="fa-solid fa-pause"></i> إيقاف مؤقت</button>
        <button type="button" class="msg-mini-btn fb-next"><i class="fa-solid fa-forward-step"></i> المشهد التالي</button>
        <button type="button" class="msg-mini-btn fb-dl"><i class="fa-solid fa-download"></i> تحميل المشهد</button>
        <button type="button" class="msg-mini-btn fb-speak"><i class="fa-solid fa-volume-high"></i> التعليق الصوتي</button>
      </div>
    `;

    const imgEl = hostEl.querySelector(".fb-img");
    const capEl = hostEl.querySelector(".fb-cap");
    const cntEl = hostEl.querySelector(".fb-counter");
    const toggleBtn = hostEl.querySelector(".fb-toggle");

    const showScene = (newIdx) => {
      idx = (newIdx + readyScenes.length) % readyScenes.length;
      if (imgEl) {
        imgEl.style.transition = "none";
        imgEl.style.transform = "scale(1.0)";
        imgEl.src = readyScenes[idx].imageDataUrl;
        requestAnimationFrame(() => {
          imgEl.style.transition = "transform 3.2s ease-out";
          imgEl.style.transform = "scale(1.08)";
        });
      }
      if (capEl) capEl.textContent = readyScenes[idx].narration;
      if (cntEl) cntEl.textContent = `مشهد ${idx + 1} / ${readyScenes.length}`;
    };

    toggleBtn?.addEventListener("click", () => {
      playing = !playing;
      toggleBtn.innerHTML = playing
        ? '<i class="fa-solid fa-pause"></i> إيقاف مؤقت'
        : '<i class="fa-solid fa-play"></i> تشغيل';
    });

    hostEl.querySelector(".fb-next")?.addEventListener("click", () => showScene(idx + 1));
    hostEl.querySelector(".fb-dl")?.addEventListener("click", async () => {
      await this.saveMediaFile(readyScenes[idx].imageDataUrl, `karam-ai-scene-${idx + 1}-${Date.now()}.jpg`);
    });
    hostEl.querySelector(".fb-speak")?.addEventListener("click", () => this.speakArabic(fullNarration, true));

    const slideTimer = setInterval(() => {
      if (!document.body.contains(hostEl)) {
        clearInterval(slideTimer);
        return;
      }
      if (playing) showScene(idx + 1);
    }, 3200);

    this.scrollToBottom();
  }

  formatRichText(raw) {
    const codeBlocks = [];
    let processed = this.escapeHtml(raw).replace(/```([^\n`]*)\r?\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`
        <div class="code-block-wrapper">
          <div class="code-block-header">
            <span>${lang.trim() || "code"}</span>
            <button type="button" class="copy-code-btn"><i class="fa-regular fa-copy"></i> نسخ</button>
          </div>
          <pre><code>${code.trim()}</code></pre>
        </div>
      `);
      return `__CODE_BLOCK_${idx}__`;
    });

    processed = processed
      .replace(/\[\[STORYBOARD_VIDEO:([^\]]+)\]\]/g, (_, encoded) => this.renderStoryboardHtml(encoded))
      .replace(
        /\[\[AI_IMAGE_DOWNLOAD(?::data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)?\]\]/g,
        '<div style="margin-top:6px;"><button type="button" class="msg-mini-btn ai-dl-btn"><i class="fa-solid fa-download"></i> تحميل الصورة بجودة كاملة</button></div>'
      )
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(
        /!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/g,
        (_, alt, url) => {
          const safeUrl = this.sanitizeMediaUrl(url);
          if (!safeUrl) return "";
          return `<img class="chat-media-img" src="${safeUrl}" alt="${alt}" loading="lazy">`;
        }
      )
      .replace(
        /\[video\]\((?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[^\s)]*)\)/gi,
        '<div class="chat-video-box"><iframe src="https://www.youtube.com/embed/$1" title="YouTube video" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>'
      )
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (_, label, url) => {
          const safeUrl = this.sanitizeMediaUrl(url);
          if (!safeUrl) return label;
          return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;text-decoration:underline;font-weight:600;">${label}</a>`;
        }
      )
      .replace(/\n/g, "<br>");

    codeBlocks.forEach((block, i) => {
      processed = processed.replace(`__CODE_BLOCK_${i}__`, block);
    });

    return processed;
  }

  scrollToBottom() {
    const area = document.getElementById("chat-scroll-area");
    if (area) area.scrollTop = area.scrollHeight;
  }

  // ================= المرفقات (صور + كاميرا + ملفات نصية) =================
  closeAttachPopover() {
    const pop = document.getElementById("attach-popover");
    if (pop) pop.style.display = "none";
  }

  handleFileSelected(file) {
    if (!file) return;
    this.closeAttachPopover();
    const reader = new FileReader();

    if (file.type.startsWith("image/")) {
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const fullUrl = this.resizeImageToDataUrl(img, 1280, 0.85);
          const fullBase64 = fullUrl.split(",")[1] || "";
          const previewUrl = this.resizeImageToDataUrl(img, 480, 0.72);

          this.pendingAttachment = {
            type: "image",
            name: file.name || `camera_${Date.now()}.jpg`,
            mimeType: "image/jpeg",
            data: fullBase64,
            previewUrl
          };
          this.showAttachmentPreview(this.pendingAttachment.name, previewUrl);
        };
        img.onerror = () => {
          const rawUrl = String(reader.result || "");
          const base64 = rawUrl.split(",")[1] || "";
          this.pendingAttachment = {
            type: "image",
            name: file.name,
            mimeType: file.type,
            data: base64,
            previewUrl: rawUrl
          };
          this.showAttachmentPreview(file.name, rawUrl);
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => {
        const content = String(reader.result || "").slice(0, 18000);
        this.pendingAttachment = {
          type: "text",
          name: file.name,
          mimeType: file.type || "text/plain",
          data: content
        };
        this.showAttachmentPreview(file.name, "");
      };
      reader.readAsText(file);
    }
  }

  resizeImageToDataUrl(img, maxDim, quality) {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      if (width > height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
  }

  showAttachmentPreview(name, thumbUrl = "") {
    const box = document.getElementById("attachment-preview");
    const nameEl = document.getElementById("attachment-name");
    const thumbEl = document.getElementById("attachment-thumb");
    const iconEl = document.getElementById("attachment-icon");

    if (nameEl) nameEl.textContent = name;
    if (thumbEl && iconEl) {
      if (thumbUrl) {
        thumbEl.src = thumbUrl;
        thumbEl.style.display = "block";
        iconEl.style.display = "none";
      } else {
        thumbEl.style.display = "none";
        iconEl.style.display = "inline-block";
      }
    }
    if (box) box.style.display = "flex";
  }

  clearAttachment() {
    this.pendingAttachment = null;
    const box = document.getElementById("attachment-preview");
    if (box) box.style.display = "none";
    ["file-input", "image-input", "camera-input"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
  }

  // ================= وضع Karam Live (صوت + كاميرا حية) =================
  async openLiveMode() {
    if (!this.recognition) {
      this.renderErrorBubble("التعرف الصوتي المباشر غير مدعوم في هذا المتصفح.");
      return;
    }

    this.stopSpeaking();
    this.closeAttachPopover();
    this.isLiveActive = true;
    this.liveMicPaused = false;

    const overlay = document.getElementById("live-overlay");
    if (overlay) overlay.style.display = "flex";

    const userCap = document.getElementById("live-user-transcript");
    const modelCap = document.getElementById("live-model-transcript");
    if (userCap) userCap.textContent = "";
    if (modelCap) modelCap.textContent = "";

    this.updateLiveMicButton();
    this.startLiveListening();
  }

  closeLiveMode() {
    this.isLiveActive = false;
    this.liveMicPaused = false;
    clearTimeout(this.liveSilenceTimer);
    this.stopSpeaking();
    this.stopLiveCamera();

    try { this.recognition?.stop(); } catch (_) {}

    const overlay = document.getElementById("live-overlay");
    if (overlay) overlay.style.display = "none";
  }

  updateLiveState(mode, statusMsg) {
    const orb = document.getElementById("live-orb");
    const statusEl = document.getElementById("live-status-text");
    const actionLabel = document.getElementById("live-action-label");

    if (orb) {
      orb.classList.remove("listening", "thinking", "speaking");
      orb.classList.add(mode);
    }
    if (statusEl && statusMsg) {
      statusEl.textContent = statusMsg;
    }
    if (actionLabel) {
      if (mode === "speaking") actionLabel.textContent = "قاطِع للحديث";
      else if (mode === "thinking") actionLabel.textContent = "يفكر...";
      else actionLabel.textContent = this.liveMicPaused ? "متوقف مؤقتاً" : "إرسال الآن";
    }
  }

  updateLiveMicButton() {
    const btn = document.getElementById("live-mic-btn");
    if (!btn) return;
    btn.classList.toggle("active", !this.liveMicPaused);
    btn.innerHTML = this.liveMicPaused
      ? '<i class="fa-solid fa-microphone-slash"></i>'
      : '<i class="fa-solid fa-microphone"></i>';
  }

  startLiveListening() {
    if (!this.isLiveActive || this.liveMicPaused || this.isBusy || this.isSpeaking || this.isListening) return;
    this.sttPrefix = "";
    this.sttConfirmed = "";
    this.updateLiveState("listening", this.liveCameraStream ? "تحدث الآن (الكاميرا نشطة)..." : "تحدث الآن، أنا أستمع إليك...");
    try {
      this.recognition.start();
    } catch (_) {}
  }

  commitLiveTurn() {
    clearTimeout(this.liveSilenceTimer);
    const userCap = document.getElementById("live-user-transcript");
    const spokenText = (this.sttConfirmed || userCap?.textContent || "").trim();

    try { this.recognition?.stop(); } catch (_) {}

    if (!spokenText) {
      if (this.isLiveActive && !this.liveMicPaused) {
        setTimeout(() => this.startLiveListening(), 250);
      }
      return;
    }

    this.sttConfirmed = "";
    let liveAttachment = null;

    if (this.liveCameraStream) {
      liveAttachment = this.captureLiveVideoFrame();
    }

    this.sendMessage(spokenText, { fromLive: true, liveAttachment });
  }

  async toggleLiveCamera() {
    if (this.liveCameraStream) {
      this.stopLiveCamera();
    } else {
      await this.startLiveCamera();
    }
  }

  async startLiveCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.updateLiveState("listening", "الكاميرا غير مدعومة في هذا المتصفح.");
      return;
    }

    this.stopLiveCamera();

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: this.liveCameraFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      this.liveCameraStream = stream;
      const video = document.getElementById("live-video");
      const camStage = document.getElementById("live-camera-stage");
      const orbStage = document.getElementById("live-orb-stage");
      const camBtn = document.getElementById("live-cam-btn");

      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      if (camStage) camStage.style.display = "block";
      if (orbStage) orbStage.style.display = "none";
      if (camBtn) camBtn.classList.add("active");

      this.updateLiveState("listening", "الكاميرا جاهزة، اسألني عما تراه...");
    } catch (_) {
      this.updateLiveState("listening", "تعذر الوصول للكاميرا، تأكد من منح الإذن.");
    }
  }

  stopLiveCamera() {
    if (this.liveCameraStream) {
      this.liveCameraStream.getTracks().forEach((t) => t.stop());
      this.liveCameraStream = null;
    }
    const video = document.getElementById("live-video");
    const camStage = document.getElementById("live-camera-stage");
    const orbStage = document.getElementById("live-orb-stage");
    const camBtn = document.getElementById("live-cam-btn");

    if (video) video.srcObject = null;
    if (camStage) camStage.style.display = "none";
    if (orbStage) orbStage.style.display = "flex";
    if (camBtn) camBtn.classList.remove("active");
  }

  async flipLiveCamera() {
    this.liveCameraFacing = this.liveCameraFacing === "environment" ? "user" : "environment";
    if (this.liveCameraStream) {
      await this.startLiveCamera();
    }
  }

  captureLiveVideoFrame() {
    const video = document.getElementById("live-video");
    if (!video || !video.videoWidth || !video.videoHeight) return null;

    const maxDim = 1024;
    let w = video.videoWidth;
    let h = video.videoHeight;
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
    canvas.getContext("2d").drawImage(video, 0, 0, w, h);
    const fullUrl = canvas.toDataURL("image/jpeg", 0.78);

    const thumbScale = Math.min(1, 420 / Math.max(w, h));
    const tCanvas = document.createElement("canvas");
    tCanvas.width = Math.round(w * thumbScale);
    tCanvas.height = Math.round(h * thumbScale);
    tCanvas.getContext("2d").drawImage(video, 0, 0, tCanvas.width, tCanvas.height);
    const previewUrl = tCanvas.toDataURL("image/jpeg", 0.65);

    return {
      type: "image",
      name: `live_cam_${Date.now()}.jpg`,
      mimeType: "image/jpeg",
      data: fullUrl.split(",")[1] || "",
      previewUrl
    };
  }

  // ================= الصوت العربي (TTS & STT) =================
  initSpeechSynthesis() {
    if (!("speechSynthesis" in window)) return;
    const loadVoice = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.arabicVoice =
        voices.find((v) => /ar[-_]EG/i.test(v.lang)) ||
        voices.find((v) => /ar[-_]SA/i.test(v.lang)) ||
        voices.find((v) => /^ar/i.test(v.lang)) ||
        null;
    };
    loadVoice();
    window.speechSynthesis.onvoiceschanged = loadVoice;
  }

  speakArabic(text, force = false, onComplete = null) {
    if (this.isLiveActive && this.liveMuted) {
      if (typeof onComplete === "function") onComplete();
      return;
    }
    if (!force && !this.voiceEnabled) {
      if (typeof onComplete === "function") onComplete();
      return;
    }
    if (!("speechSynthesis" in window)) {
      if (typeof onComplete === "function") onComplete();
      return;
    }

    this.stopSpeaking();
    const clean = text
      .replace(/```[\s\S]*?```/g, " كود برمجي ")
      .replace(/\[\[STORYBOARD_VIDEO:[^\]]+\]\]/g, " تم إنشاء الفيديو المطلوب. ")
      .replace(/\[\[AI_IMAGE_DOWNLOAD(?::[^\]]+)?\]\]/g, " ")
      .replace(/!\[([^\]]*)\]\((?:https?:\/\/[^\s)]+|data:image\/[^)]+)\)/g, " ")
      .replace(/\[video\]\(https?:\/\/[^\s)]+\)/gi, " ")
      .replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "رابط")
      .replace(/[*#_`~>|[\]()]/g, " ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!clean) {
      if (typeof onComplete === "function") onComplete();
      return;
    }

    const chunks = clean.match(/[^.،؟!\n]{1,150}(?:[.،؟!\n]|$)/g) || [clean];
    this.isSpeaking = true;
    if (this.isLiveActive) {
      this.updateLiveState("speaking", "Karam AI يتحدث...");
    }

    setTimeout(() => {
      if (!this.isSpeaking) return;
      let idx = 0;
      const speakNext = () => {
        if (!this.isSpeaking || idx >= chunks.length) {
          this.isSpeaking = false;
          if (typeof onComplete === "function") onComplete();
          return;
        }
        const chunkText = chunks[idx].trim();
        let advanced = false;
        const advanceOnce = (failed = false) => {
          if (advanced) return;
          advanced = true;
          clearTimeout(chunkWatchdog);
          if (failed) {
            this.isSpeaking = false;
            if (typeof onComplete === "function") onComplete();
            return;
          }
          idx++;
          speakNext();
        };

        const chunkWatchdog = setTimeout(() => {
          try { window.speechSynthesis.cancel(); } catch (_) {}
          advanceOnce(false);
        }, Math.max(4500, chunkText.length * 120));

        const u = new SpeechSynthesisUtterance(chunkText);
        u.lang = this.arabicVoice?.lang || "ar-EG";
        if (this.arabicVoice) u.voice = this.arabicVoice;
        u.rate = this.voiceRate;
        u.onend = () => advanceOnce(false);
        u.onerror = () => advanceOnce(true);
        window.speechSynthesis.speak(u);
      };
      speakNext();
    }, 60);
  }

  stopSpeaking() {
    this.isSpeaking = false;
    try { window.speechSynthesis?.cancel(); } catch (_) {}
  }

  initSpeechRecognition() {
    const API = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!API) return;

    const rec = new API();
    rec.lang = "ar-EG";
    rec.continuous = false;
    rec.interimResults = true;

    rec.onstart = () => {
      this.isListening = true;
      this.sttConfirmed = "";
      document.getElementById("mic-btn")?.classList.add("listening");
    };

    rec.onresult = (e) => {
      const input = document.getElementById("prompt-input");
      let finalStr = "";
      let interimStr = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0]?.transcript || "";
        if (e.results[i].isFinal) finalStr += t;
        else interimStr += t;
      }
      if (finalStr.trim()) {
        this.sttConfirmed = `${this.sttConfirmed} ${finalStr}`.trim();
      }
      const spoken = (this.sttConfirmed || interimStr).trim();

      if (this.isLiveActive) {
        const userCap = document.getElementById("live-user-transcript");
        if (userCap && spoken) userCap.textContent = spoken;

        clearTimeout(this.liveSilenceTimer);
        if (spoken) {
          this.liveSilenceTimer = setTimeout(() => {
            if (this.isLiveActive && !this.isBusy) {
              this.sttConfirmed = spoken;
              this.commitLiveTurn();
            }
          }, 1350);
        }
        return;
      }

      if (input && spoken) {
        input.value = this.sttPrefix ? `${this.sttPrefix} ${spoken}`.trim() : spoken;
        this.autoResizeTextarea(input);
      }
    };

    rec.onerror = (e) => {
      this.isListening = false;
      document.getElementById("mic-btn")?.classList.remove("listening");

      if (this.isLiveActive && !this.liveMicPaused && !this.isBusy && !this.isSpeaking) {
        const err = e?.error || "";
        if (err === "no-speech" || err === "aborted") {
          setTimeout(() => this.startLiveListening(), 350);
        }
      }
    };

    rec.onend = () => {
      this.isListening = false;
      document.getElementById("mic-btn")?.classList.remove("listening");

      if (this.isLiveActive) {
        if (this.sttConfirmed && !this.isBusy) {
          this.commitLiveTurn();
        } else if (!this.liveMicPaused && !this.isBusy && !this.isSpeaking) {
          setTimeout(() => this.startLiveListening(), 300);
        }
        return;
      }

      const input = document.getElementById("prompt-input");
      const fullText = (input?.value || "").trim();
      if (this.voiceAutoSend && this.sttConfirmed && fullText && !this.isBusy) {
        input.value = "";
        this.autoResizeTextarea(input);
        this.sendMessage(fullText);
      }
    };

    this.recognition = rec;
  }

  toggleMic() {
    if (!this.recognition) {
      this.renderErrorBubble("التعرف الصوتي غير مدعوم في هذا المتصفح.");
      return;
    }
    if (this.isListening) {
      try { this.recognition.stop(); } catch (_) {}
      return;
    }
    this.stopSpeaking();
    const input = document.getElementById("prompt-input");
    this.sttPrefix = (input?.value || "").trim();
    this.sttConfirmed = "";
    try { this.recognition.start(); } catch (_) {}
  }

  // ================= الإعدادات والأحداث =================
  applySettings(s) {
    if (!s) return;
    if (typeof s.gasUrl === "string" && s.gasUrl.trim().includes("/exec")) {
      const candidate = resolveValidGasUrl(s.gasUrl);
      if (this.gasUrl !== DEFAULT_GAS_URL || candidate === DEFAULT_GAS_URL) {
        this.gasUrl = candidate;
        localStorage.setItem(this.keys.gasUrl, this.gasUrl);
      }
    }
    if (s.model) {
      this.model = resolveValidModel(s.model, this.isOwnerUser());
      localStorage.setItem(this.keys.model, this.model);
    }
    if (typeof s.systemPrompt === "string") {
      this.systemPrompt = s.systemPrompt;
      localStorage.setItem(this.keys.systemPrompt, this.systemPrompt);
    }
    if (typeof s.voiceEnabled === "boolean") {
      this.voiceEnabled = s.voiceEnabled;
      localStorage.setItem(this.keys.voiceEnabled, String(this.voiceEnabled));
    }
    if (typeof s.voiceAutoSend === "boolean") {
      this.voiceAutoSend = s.voiceAutoSend;
      localStorage.setItem(this.keys.voiceAutoSend, String(this.voiceAutoSend));
    }
    if (s.voiceRate) {
      this.voiceRate = Number(s.voiceRate) || 1.0;
      localStorage.setItem(this.keys.voiceRate, String(this.voiceRate));
    }
    this.syncSettingsToInputs();
  }

  syncSettingsToInputs() {
    const gasEl = document.getElementById("gas-url-input");
    const modelHeadEl = document.getElementById("header-model-select");
    const modelSetEl = document.getElementById("settings-model-select");
    const sysEl = document.getElementById("system-prompt-input");
    const voiceChk = document.getElementById("voice-enabled-chk");
    const autoSendChk = document.getElementById("voice-autosend-chk");
    const rateSel = document.getElementById("voice-rate-select");

    if (gasEl) gasEl.value = this.gasUrl;

    const owner = this.isOwnerUser();
    this.model = resolveValidModel(this.model, owner);

    const buildModelOptions = (sel, isHeader) => {
      if (!sel) return;
      sel.innerHTML = "";

      const liteOpt = document.createElement("option");
      liteOpt.value = DEFAULT_MODEL;
      liteOpt.textContent = isHeader ? "3.5 Lite" : DEFAULT_MODEL;
      sel.appendChild(liteOpt);

      if (owner) {
        const flashOpt = document.createElement("option");
        flashOpt.value = FLASH_MODEL;
        flashOpt.textContent = isHeader ? "3 Flash" : FLASH_MODEL;
        sel.appendChild(flashOpt);
      }

      sel.value = this.model;
    };

    buildModelOptions(modelHeadEl, true);
    buildModelOptions(modelSetEl, false);

    if (sysEl) sysEl.value = this.systemPrompt;
    if (voiceChk) voiceChk.checked = this.voiceEnabled;
    if (autoSendChk) autoSendChk.checked = this.voiceAutoSend;
    if (rateSel) rateSel.value = String(this.voiceRate);

    this.updateVoiceButtonIcon();
  }

  updateVoiceButtonIcon() {
    const btn = document.getElementById("voice-toggle-btn");
    if (!btn) return;
    btn.classList.toggle("active-accent", this.voiceEnabled);
    btn.innerHTML = this.voiceEnabled
      ? '<i class="fa-solid fa-volume-high"></i>'
      : '<i class="fa-solid fa-volume-xmark"></i>';
  }

  autoResizeTextarea(el) {
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 140) + "px";
  }

  setBusyState(busy) {
    const sendBtn = document.getElementById("send-btn");
    if (sendBtn) sendBtn.disabled = busy;
  }

  bindEvents() {
    const sidebar = document.getElementById("sidebar");
    const modal = document.getElementById("settings-modal");
    const input = document.getElementById("prompt-input");

    document.getElementById("toggle-sidebar")?.addEventListener("click", () => sidebar?.classList.toggle("open"));
    document.getElementById("toggle-sidebar-close")?.addEventListener("click", () => sidebar?.classList.remove("open"));
    document.getElementById("new-chat-btn")?.addEventListener("click", () => this.startNewChat());

    document.getElementById("close-settings-btn")?.addEventListener("click", () => modal?.classList.remove("open"));
    modal?.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.remove("open");
    });

    document.getElementById("header-model-select")?.addEventListener("change", (e) => {
      this.model = resolveValidModel(e.target.value, this.isOwnerUser());
      localStorage.setItem(this.keys.model, this.model);
      this.syncSettingsToInputs();

      if (window.KaramFirebase?.isLoggedIn?.()) {
        window.KaramFirebase.saveAiSettings({
          gasUrl: this.gasUrl,
          model: this.model,
          systemPrompt: this.systemPrompt,
          voiceEnabled: this.voiceEnabled,
          voiceAutoSend: this.voiceAutoSend,
          voiceRate: this.voiceRate
        });
      }
    });

    document.getElementById("voice-toggle-btn")?.addEventListener("click", () => {
      this.voiceEnabled = !this.voiceEnabled;
      localStorage.setItem(this.keys.voiceEnabled, String(this.voiceEnabled));
      this.updateVoiceButtonIcon();
      if (!this.voiceEnabled) this.stopSpeaking();
    });

    document.getElementById("save-settings-btn")?.addEventListener("click", async () => {
      const btn = document.getElementById("save-settings-btn");
      const enteredUrl = (document.getElementById("gas-url-input")?.value || "").trim();
      this.gasUrl = resolveValidGasUrl(enteredUrl);
      this.model = resolveValidModel(document.getElementById("settings-model-select")?.value, this.isOwnerUser());
      this.systemPrompt = (document.getElementById("system-prompt-input")?.value || "").trim();
      this.voiceEnabled = Boolean(document.getElementById("voice-enabled-chk")?.checked);
      this.voiceAutoSend = Boolean(document.getElementById("voice-autosend-chk")?.checked);
      this.voiceRate = parseFloat(document.getElementById("voice-rate-select")?.value || "1.0") || 1.0;

      localStorage.setItem(this.keys.gasUrl, this.gasUrl);
      localStorage.setItem(this.keys.model, this.model);
      localStorage.setItem(this.keys.systemPrompt, this.systemPrompt);
      localStorage.setItem(this.keys.voiceEnabled, String(this.voiceEnabled));
      localStorage.setItem(this.keys.voiceAutoSend, String(this.voiceAutoSend));
      localStorage.setItem(this.keys.voiceRate, String(this.voiceRate));

      this.syncSettingsToInputs();

      if (window.KaramFirebase?.isLoggedIn?.()) {
        btn.disabled = true;
        btn.innerText = "جاري الحفظ...";
        await window.KaramFirebase.saveAiSettings({
          gasUrl: this.gasUrl,
          model: this.model,
          systemPrompt: this.systemPrompt,
          voiceEnabled: this.voiceEnabled,
          voiceAutoSend: this.voiceAutoSend,
          voiceRate: this.voiceRate
        });
        btn.disabled = false;
        btn.innerText = "حفظ الإعدادات";
      }

      modal?.classList.remove("open");
    });

    document.querySelectorAll(".suggestion-card[data-prompt]").forEach((card) => {
      card.addEventListener("click", () => {
        const prompt = card.getAttribute("data-prompt");
        if (prompt) this.sendMessage(prompt);
      });
    });

    document.getElementById("welcome-live-card")?.addEventListener("click", () => this.openLiveMode());

    document.getElementById("attach-menu-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = document.getElementById("attach-popover");
      if (pop) {
        pop.style.display = pop.style.display === "none" ? "flex" : "none";
      }
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest("#attach-popover") && !e.target.closest("#attach-menu-btn")) {
        this.closeAttachPopover();
      }
    });

    document.getElementById("open-camera-btn")?.addEventListener("click", () => {
      this.closeAttachPopover();
      document.getElementById("camera-input")?.click();
    });

    document.getElementById("open-gallery-btn")?.addEventListener("click", () => {
      this.closeAttachPopover();
      document.getElementById("image-input")?.click();
    });

    document.getElementById("open-file-btn")?.addEventListener("click", () => {
      this.closeAttachPopover();
      document.getElementById("file-input")?.click();
    });

    ["camera-input", "image-input", "file-input"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", (e) => {
        this.handleFileSelected(e.target.files?.[0]);
      });
    });

    document.getElementById("remove-attachment-btn")?.addEventListener("click", () => {
      this.clearAttachment();
    });

    document.getElementById("lightbox-close")?.addEventListener("click", () => this.closeLightbox());
    document.getElementById("image-lightbox")?.addEventListener("click", (e) => {
      if (e.target.id === "image-lightbox") this.closeLightbox();
    });

    document.getElementById("live-mode-btn")?.addEventListener("click", () => this.openLiveMode());
    document.getElementById("header-live-btn")?.addEventListener("click", () => this.openLiveMode());
    document.getElementById("live-close-btn")?.addEventListener("click", () => this.closeLiveMode());

    document.getElementById("live-mic-btn")?.addEventListener("click", () => {
      this.liveMicPaused = !this.liveMicPaused;
      this.updateLiveMicButton();
      if (this.liveMicPaused) {
        clearTimeout(this.liveSilenceTimer);
        try { this.recognition?.stop(); } catch (_) {}
        this.updateLiveState("listening", "الميكروفون متوقف مؤقتاً");
      } else {
        this.startLiveListening();
      }
    });

    document.getElementById("live-action-pill")?.addEventListener("click", () => {
      if (this.isSpeaking) {
        this.stopSpeaking();
        this.liveMicPaused = false;
        this.updateLiveMicButton();
        this.startLiveListening();
      } else if (!this.isBusy) {
        this.commitLiveTurn();
      }
    });

    document.getElementById("live-cam-btn")?.addEventListener("click", () => this.toggleLiveCamera());
    document.getElementById("live-flip-cam-btn")?.addEventListener("click", () => this.flipLiveCamera());

    document.getElementById("live-mute-btn")?.addEventListener("click", (e) => {
      this.liveMuted = !this.liveMuted;
      const btn = e.currentTarget;
      btn.classList.toggle("active", this.liveMuted);
      btn.innerHTML = this.liveMuted
        ? '<i class="fa-solid fa-volume-xmark"></i>'
        : '<i class="fa-solid fa-volume-high"></i>';
      if (this.liveMuted && this.isSpeaking) {
        this.stopSpeaking();
        if (!this.liveMicPaused) this.startLiveListening();
      }
    });

    document.getElementById("live-captions-btn")?.addEventListener("click", (e) => {
      this.liveShowCaptions = !this.liveShowCaptions;
      e.currentTarget.classList.toggle("active", this.liveShowCaptions);
      const box = document.getElementById("live-caption-box");
      if (box) box.style.display = this.liveShowCaptions ? "flex" : "none";
    });

    document.getElementById("mic-btn")?.addEventListener("click", () => this.toggleMic());

    input?.addEventListener("input", () => this.autoResizeTextarea(input));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        document.getElementById("chat-form")?.requestSubmit();
      }
    });

    document.getElementById("chat-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = input?.value || "";
      if (input) {
        input.value = "";
        this.autoResizeTextarea(input);
      }
      this.sendMessage(val);
    });

    window.addEventListener("karamAiSettingsUpdated", (e) => {
      this.applySettings(e.detail?.aiSettings);
    });

    window.addEventListener("karamAuthStateChanged", (e) => {
      this.userEmail = e.detail?.email || "";
      const owner = Boolean(e.detail?.isOwner) || this.isOwnerUser();
      const storedModel = localStorage.getItem(this.keys.model) || this.model;
      this.model = resolveValidModel(storedModel, owner);
      localStorage.setItem(this.keys.model, this.model);
      this.syncSettingsToInputs();

      const cloudChats = e.detail?.chats || [];
      if (cloudChats.length > 0) {
        const map = new Map();
        [...cloudChats, ...this.sessions].forEach((c) => {
          if (!map.has(c.id)) map.set(c.id, c);
        });
        this.sessions = Array.from(map.values()).sort((a, b) =>
          (b.updatedAtLocal || "").localeCompare(a.updatedAtLocal || "")
        );
        this.saveLocalChats();
        this.renderSidebarHistory();
      }
    });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  window.KaramAI = new KaramAiAssistant();
});
