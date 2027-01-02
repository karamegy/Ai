/**
 * ai-engine.js
 * محرك Karam AI الكامل (يدعم الصور + الكتابة العربية المتصلة والإنجليزية + الفيديو الحقيقي MP4 + الكاميرا + Karam Live + Google Workspace + YouTube + البحث الحي + Cloudflare Media Worker)
 */
const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyqy1lsQ98qXetXpyHldTGrFOEMoADgwwH17SDvwS0B1JxuACZK6z0DBlJ3UiwQM8wj/exec";
const LEGACY_GAS_URLS = [
  "https://script.google.com/macros/s/AKfycbyoOkkX27LATF_rZnFQj_Y8mVaOFG3sYqfTWgmCQrj-EVdqFJ17Nsgn7noFSLJvLspc/exec",
  "https://script.google.com/macros/s/AKfycbwCci8vLV23wITM3rH_PEIFhU8IbKp-s5jUFJoKP8-Zr8LUWI-jis_jQIQ2LIU1hccX/exec",
  "https://script.google.com/macros/s/AKfycbyxzvuzGZB62fqrOFdOlV3XAXC9XsJzGRnt4N7KpD0PSSFM0dXDK_o6x20Hmi2o7gbmh/exec"
];

// رابط Cloudflare Worker لتوليد الصور والفيديوهات (مسار مستقل تماماً عن Gemini)
const MEDIA_WORKER_URL = "https://karam-media.eelkady188.workers.dev/";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FLASH_MODEL = "gemini-3-flash-preview";
const OWNER_EMAIL = "haretg@gmail.com";
const DAILY_IMAGE_QUOTA = 2;
const DAILY_VIDEO_QUOTA = 2;
const CODE_FENCE = "\x60\x60\x60";

const KARAM_SVG_ICONS = {
  star: '<svg class="karam-ui-svg karam-star-svg" viewBox="0 0 28 28" fill="none" aria-hidden="true"><defs><linearGradient id="karamStarMini" x1="2" y1="2" x2="26" y2="26" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#f97316"/><stop offset="32%" stop-color="#facc15"/><stop offset="62%" stop-color="#34d399"/><stop offset="100%" stop-color="#3b82f6"/></linearGradient></defs><path d="M14 1.5C14.7 8.4 19.6 13.3 26.5 14C19.6 14.7 14.7 19.6 14 26.5C13.3 19.6 8.4 14.7 1.5 14C8.4 13.3 13.3 8.4 14 1.5Z" fill="url(#karamStarMini)"/></svg>',
  micOn: '<svg class="karam-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0"/><path d="M12 17v4.5"/><path d="M8.5 21.5h7"/></svg>',
  micOff: '<svg class="karam-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2.5" y1="2.5" x2="21.5" y2="21.5"/><path d="M9 9v2a3 3 0 0 0 5.12 2.12"/><path d="M15 9.34V5.5a3 3 0 0 0-5.94-.6"/><path d="M17.5 16.95A6.5 6.5 0 0 1 5.5 10.5"/><path d="M12 17v4.5"/><path d="M8.5 21.5h7"/></svg>',
  volumeOn: '<svg class="karam-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/></svg>',
  volumeOff: '<svg class="karam-ui-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>',
  copy: '<svg class="karam-ui-svg karam-ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  check: '<svg class="karam-ui-svg karam-ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  trash: '<svg class="karam-ui-svg karam-ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  paperclip: '<svg class="karam-ui-svg karam-ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-8.49 8.49a6 6 0 0 1-8.49-8.49l8.49-8.49a4 4 0 0 1 5.66 5.66l-8.48 8.48a2 2 0 0 1-2.83-2.83l7.78-7.78"/></svg>',
  download: '<svg class="karam-ui-svg karam-ui-svg-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'
};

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
      voiceProfile: "karam_ai_voice_profile",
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
    this.voiceProfile = localStorage.getItem(this.keys.voiceProfile) || "auto";

    this.sessions = this.loadLocalChats();
    this.activeSessionId = null;
    this.pendingAttachment = null;
    this.lastImageBase64 = "";
    this.isBusy = false;

    // أصوات Gemini الحقيقية (شاب: Puck / أنثى: Aoede — بدون صوت الجهاز نهائياً)
    this.isSpeaking = false;
    this._speechSeq = 0;
    this._speechTimer = null;
    this._speechWatchdog = null;
    this._studioAudio = null;
    this._studioAudioEl = null;
    this._studioAudioUnlocked = false;
    this._studioAudioUrl = "";
    this._studioAudioAbort = null;
    this._prewarmAbort = null;
    this._ttsBlobCache = new Map();
    this._fastestTtsEndpoint = "";
    this._shownGasVoiceNotice = false;
    this.detectedSpeakerGender = "male";
    this._explicitRequestedVoice = "";
    this._lastPitchGender = "";
    this._lastPitchTs = 0;
    this.recognition = null;
    this.isListening = false;
    this.sttPrefix = "";
    this.sttConfirmed = "";
    this._liveInterimText = "";

    // حالة وضع Karam Live (صوت وكاميرا حية — محمي ضد تكرار النقرات)
    this.isLiveActive = false;
    this.liveMuted = false;
    this.liveMicPaused = false;
    this.liveShowCaptions = true;
    this.liveCameraStream = null;
    this.liveCameraFacing = "environment";
    this.liveSilenceTimer = null;
    this._liveRestartTimer = null;
    this._liveSilentCycles = 0;
    this._liveSessionToken = 0;
    this._lastSttError = "";
    this._liveRmsDecayTimer = null;
    this.livePendingAttachment = null;

    this.init();
  }

  getUserFirstName() {
    let rawName = "";
    try {
      rawName = String(
        window.KaramFirebase?.currentUser?.displayName ||
        document.getElementById("user-name")?.textContent ||
        ""
      ).trim();
    } catch (_) {}
    if (!rawName || rawName === "مستخدم") {
      try {
        const nativeRaw = localStorage.getItem("shabramant_karam_native_user");
        if (nativeRaw) {
          const parsed = JSON.parse(nativeRaw);
          if (parsed?.displayName || parsed?.name) {
            rawName = String(parsed.displayName || parsed.name).trim();
          }
        }
      } catch (_) {}
    }
    if (!rawName || rawName === "مستخدم") return "";
    return rawName.split(/\s+/)[0].slice(0, 18);
  }

  getLiveGreetingText() {
    const firstName = this.getUserFirstName();
    return firstName ? `ما الخطوات التالية، ${firstName}؟` : "ما الخطوات التالية؟";
  }

  syncWelcomeGreeting() {
    const titleEl = document.getElementById("welcome-title");
    if (!titleEl) return;
    const firstName = this.getUserFirstName();
    titleEl.textContent = firstName ? `مرحباً، ${firstName}` : "مرحباً، أنا كرم AI";
  }

  isOwnerUser() {
    const id = this.getMediaUserIdentity();
    return id.isOwner || Boolean(window.KaramFirebase?.isOwner?.());
  }

  getLocalTodayKey() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  getMediaUserIdentity() {
    let email = String(window.KaramFirebase?.getUserEmail?.() || this.userEmail || "").trim();
    if (!email) {
      try {
        const rawNative = localStorage.getItem("shabramant_karam_native_user");
        if (rawNative) {
          const parsed = JSON.parse(rawNative);
          if (parsed && parsed.email) {
            email = String(parsed.email).trim();
          }
        }
      } catch (_) {}
    }
    const cleanEmail = email.toLowerCase();
    const signedIn = Boolean(cleanEmail) || Boolean(window.KaramFirebase?.isLoggedIn?.());
    return {
      signedIn,
      email: cleanEmail,
      accountKey: cleanEmail || String(window.KaramFirebase?.getUserUid?.() || "").trim(),
      isOwner: isOwnerEmail(cleanEmail) || Boolean(window.KaramFirebase?.isOwner?.())
    };
  }

  getQuotaStorageKey(accountKey) {
    return `karam_media_quota_v1_${accountKey || "guest"}`;
  }

  readDailyMediaQuota(accountKey, cloudQuota = null) {
    const today = this.getLocalTodayKey();
    let localObj = { date: today, images: 0, videos: 0 };
    try {
      const raw = localStorage.getItem(this.getQuotaStorageKey(accountKey));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === today) {
          localObj = {
            date: today,
            images: Math.max(0, Number(parsed.images) || 0),
            videos: Math.max(0, Number(parsed.videos) || 0)
          };
        }
      }
    } catch (_) {}

    const cloud = cloudQuota || window.KaramFirebase?.getMediaQuota?.() || null;
    if (cloud && cloud.date === today) {
      localObj.images = Math.max(localObj.images, Math.max(0, Number(cloud.images) || 0));
      localObj.videos = Math.max(localObj.videos, Math.max(0, Number(cloud.videos) || 0));
    }
    return localObj;
  }

  saveLocalMediaQuota(accountKey, quotaObj) {
    try {
      localStorage.setItem(this.getQuotaStorageKey(accountKey), JSON.stringify(quotaObj));
    } catch (_) {}
  }

  syncCloudMediaQuota(cloudQuota = null) {
    const id = this.getMediaUserIdentity();
    if (!id.signedIn || !id.accountKey || id.isOwner) {
      this.updateSidebarQuotaBadge();
      return;
    }
    const merged = this.readDailyMediaQuota(id.accountKey, cloudQuota);
    this.saveLocalMediaQuota(id.accountKey, merged);
    this.updateSidebarQuotaBadge();
  }

  checkMediaQuota(kind = "image") {
    const isVideo = kind === "video";
    const id = this.getMediaUserIdentity();

    if (!id.signedIn) {
      return {
        allowed: false,
        requireLogin: true,
        message: `🔒 يرجى تسجيل الدخول بحساب جوجل أولاً من القائمة الجانبية (☰ ← المزامنة بحساب جوجل) لاستخدام ميزة توليد وتعديل الصور والفيديو (متاح ${DAILY_IMAGE_QUOTA} صورة و ${DAILY_VIDEO_QUOTA} فيديو يومياً لكل حساب).`
      };
    }

    if (id.isOwner) {
      return { allowed: true, isOwner: true, remaining: Infinity };
    }

    const quota = this.readDailyMediaQuota(id.accountKey);
    const used = isVideo ? quota.videos : quota.images;
    const limit = isVideo ? DAILY_VIDEO_QUOTA : DAILY_IMAGE_QUOTA;

    if (used >= limit) {
      const label = isVideo ? "توليد وتعديل الفيديو" : "توليد وتعديل الصور";
      const unit = isVideo ? "فيديو" : "صورة";
      return {
        allowed: false,
        remaining: 0,
        message: `⏳ لقد استنفدت حصتك اليومية من ${label} (${used} من ${limit} ${unit} اليوم).\nتتجدد حصتك تلقائياً كل 24 ساعة (منتصف الليل)، ويمكنك متابعة المحادثة النصية والبحث وخدمات Google Workspace بشكل طبيعي.`
      };
    }

    return {
      allowed: true,
      isOwner: false,
      remaining: Math.max(0, limit - used)
    };
  }

  consumeMediaQuota(kind = "image") {
    const id = this.getMediaUserIdentity();
    if (!id.signedIn || !id.accountKey || id.isOwner) {
      this.updateSidebarQuotaBadge();
      return;
    }
    const quota = this.readDailyMediaQuota(id.accountKey);
    if (kind === "video") {
      quota.videos = Math.min(DAILY_VIDEO_QUOTA, quota.videos + 1);
    } else {
      quota.images = Math.min(DAILY_IMAGE_QUOTA, quota.images + 1);
    }
    this.saveLocalMediaQuota(id.accountKey, quota);
    if (window.KaramFirebase?.saveMediaQuota) {
      window.KaramFirebase.saveMediaQuota(quota).catch(() => {});
    }
    this.updateSidebarQuotaBadge();
  }

  updateSidebarQuotaBadge() {
    const statusEl = document.querySelector("#user-profile .sync-status");
    if (!statusEl) return;
    const id = this.getMediaUserIdentity();
    if (!id.signedIn) {
      statusEl.textContent = "متصل بالسحابة";
      return;
    }
    if (id.isOwner) {
      statusEl.textContent = "✦ حصة وسائط مفتوحة (أدمن)";
      return;
    }
    const q = this.readDailyMediaQuota(id.accountKey);
    const remImg = Math.max(0, DAILY_IMAGE_QUOTA - q.images);
    const remVid = Math.max(0, DAILY_VIDEO_QUOTA - q.videos);
    statusEl.textContent = `متبقي اليوم: 🖼️ ${remImg}/${DAILY_IMAGE_QUOTA} • 🎬 ${remVid}/${DAILY_VIDEO_QUOTA}`;
  }

  init() {
    this.initMobileViewportFix();
    this.initGeminiVoiceSystem();
    this.initSpeechRecognition();
    this.bindEvents();
    this.syncSettingsToInputs();
    this.renderSidebarHistory();

    const preloaded = window.KaramFirebase?.getAiSettings?.();
    if (preloaded) {
      this.applySettings(preloaded);
    }
    this.syncCloudMediaQuota();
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

  // ================= اكتشاف النصوص البرمجية الملصقة وحماية الأكواد الطويلة (حتى 5000+ سطر بدون قص) =================
  looksLikeSourceCode(text) {
    const src = String(text || "");
    if (src.length < 60) return false;
    if (/```[\s\S]{25,}/.test(src)) return true;
    const lines = src.split(/\r?\n/);
    if (lines.length < 4) return false;
    const codeIndicators = [
      /(?:^|\s)(?:function|const|let|var|class|import|export|return|async|await|def|elif|public|private|protected|void|fun|val|package|override|namespace|using|struct|enum|interface)\s+/m,
      /(?::root|--[a-z0-9-]+\s*:|\.[a-z0-9_-]+\s*\{)/i,
      /(?:document\.getElementById|addEventListener|querySelector|fetch\(|console\.log|System\.out|print\(|SELECT\s+.+\s+FROM)/i,
      /<\/?(?:div|script|style|html|body|head|manifest|application|activity|LinearLayout|RelativeLayout|ConstraintLayout|androidx\.)\b/i,
      /(?:<\?php|#include\s*<|@Override|@Composable|Widget\s+build\()/i
    ];
    let hits = 0;
    for (const rx of codeIndicators) {
      if (rx.test(src)) hits++;
    }
    return hits >= 2 || (lines.length >= 10 && /[{};=<>()]/.test(src) && /[a-zA-Z_]{2,}/.test(src));
  }

  guessCodeLanguage(code, fileName = "") {
    const ext = String(fileName || "").toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || "";
    const extMap = {
      js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx",
      ts: "typescript", tsx: "tsx", html: "html", htm: "html", css: "css",
      scss: "scss", py: "python", java: "java", kt: "kotlin", kts: "kotlin",
      dart: "dart", php: "php", sql: "sql", xml: "xml", json: "json",
      yml: "yaml", yaml: "yaml", gs: "javascript", sh: "bash", c: "c",
      cpp: "cpp", cs: "csharp", go: "go", rs: "rust", gradle: "groovy"
    };
    if (ext && extMap[ext]) return extMap[ext];

    const sample = String(code || "").slice(0, 4000);
    if (/<!doctype\s+html|<html\b|<head\b|<body\b/i.test(sample)) return "html";
    if (/<\?xml\b|<manifest\b|<LinearLayout\b|<ConstraintLayout\b/i.test(sample)) return "xml";
    if (/<\?php\b/i.test(sample)) return "php";
    if (/\b(?:package\s+[\w.]+;|public\s+class\s+|@Override|System\.out\.)/.test(sample)) return "java";
    if (/\b(?:fun\s+\w+\(|@Composable|val\s+\w+\s*=|lateinit\s+var)/.test(sample)) return "kotlin";
    if (/\b(?:Widget\s+build\(|extends\s+(?:StatelessWidget|StatefulWidget)|import\s+'package:flutter)/.test(sample)) return "dart";
    if (/^\s*(?:def\s+\w+\(|from\s+\w+\s+import|if\s+__name__\s*==)/m.test(sample)) return "python";
    if (/(?::root\s*\{|@media\s*\(|\.[a-z0-9_-]+\s*\{[^}]*:\s*[^}]*;)/i.test(sample) && !/\b(?:function|const|let|var)\s+/.test(sample)) return "css";
    if (/^\s*[\[{][\s\S]*"[^"]+"\s*:/m.test(sample) && !/\b(?:function|const|let|var)\b/.test(sample)) return "json";
    if (/\b(?:SELECT|INSERT\s+INTO|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(sample)) return "sql";
    if (/\b(?:function|const|let|var|export\s+default|document\.getElementById|addEventListener)\b/.test(sample)) return "javascript";
    return "code";
  }

  extractPrimarySourceCode(text, attachment = null) {
    const isCodeExt = /\.(?:js|mjs|cjs|jsx|ts|tsx|html|htm|css|scss|py|java|kt|kts|dart|php|sql|xml|json|yml|yaml|gs|sh|c|h|cpp|hpp|cs|go|rs|rb|swift|gradle|txt)$/i;
    if (attachment?.type === "text" && attachment.data) {
      const attCode = String(attachment.data).replace(/\r\n/g, "\n");
      if (isCodeExt.test(attachment.name || "") || this.looksLikeSourceCode(attCode)) {
        return {
          code: attCode,
          lang: this.guessCodeLanguage(attCode, attachment.name || ""),
          lineCount: attCode.split("\n").length,
          source: "attachment",
          fileName: attachment.name || ""
        };
      }
    }

    const raw = String(text || "").replace(/\r\n/g, "\n");
    if (!raw.trim()) return null;

    const fenceRe = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/g;
    let bestBlock = null;
    let m;
    while ((m = fenceRe.exec(raw)) !== null) {
      const body = m[2];
      if (!bestBlock || body.length > bestBlock.code.length) {
        const cleanBody = body.replace(/\n$/, "");
        bestBlock = {
          code: cleanBody,
          lang: (m[1] || "").trim() || this.guessCodeLanguage(cleanBody),
          lineCount: cleanBody.split("\n").length,
          source: "fenced",
          fileName: ""
        };
      }
    }
    if (bestBlock && bestBlock.lineCount >= 4) return bestBlock;

    if (!this.looksLikeSourceCode(raw)) return null;
    const lines = raw.split("\n");
    const isLikelyProseDirective = (line) => {
      const t = line.trim();
      if (!t) return true;
      if (t.length > 260) return false;
      if (/[{}();=<>]|^\s*(?:\/\/|\/\*|\*|#|<!--|<!DOCTYPE|import\s|export\s|const\s|let\s|var\s|function\s|class\s|def\s|public\s|private\s|package\s|fun\s|@)/i.test(t)) {
        return false;
      }
      return /[\u0600-\u06FF]/.test(t) || /^(?:please|fix|edit|review|update|change|modify|check)\b/i.test(t);
    };

    let start = 0;
    while (start < lines.length && start < 6 && isLikelyProseDirective(lines[start])) start++;
    let end = lines.length - 1;
    while (end > start && lines.length - 1 - end < 6 && isLikelyProseDirective(lines[end])) end--;

    const extracted = lines.slice(start, end + 1).join("\n");
    const finalCode = extracted.split("\n").length >= 4 ? extracted : raw;
    return {
      code: finalCode,
      lang: this.guessCodeLanguage(finalCode),
      lineCount: finalCode.split("\n").length,
      source: "raw",
      fileName: ""
    };
  }

  getSessionSourceCode(session) {
    if (session?._lastSourceCode?.code) return session._lastSourceCode;
    const msgs = Array.isArray(session?.messages) ? session.messages : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const info = this.extractPrimarySourceCode(msgs[i]?.text || "", null);
      if (info && info.lineCount >= 12) {
        if (session) session._lastSourceCode = info;
        return info;
      }
    }
    return null;
  }

  hasUnclosedCodeFence(text) {
    const matches = String(text || "").match(/^\s*```/gm);
    return Boolean(matches && matches.length % 2 === 1);
  }

  stitchContinuationText(accumulated, continuation) {
    const base = String(accumulated || "").replace(/\r\n/g, "\n");
    let next = String(continuation || "").replace(/\r\n/g, "\n");
    if (!next.trim()) return base;

    if (this.hasUnclosedCodeFence(base)) {
      next = next.replace(/^\s*```[a-zA-Z0-9_-]*\s*\n/, "");
    }

    const baseLines = base.split("\n");
    const nextLines = next.split("\n");
    const maxCheck = Math.min(14, baseLines.length, nextLines.length);

    let overlap = 0;
    for (let k = maxCheck; k >= 1; k--) {
      let matched = true;
      for (let i = 0; i < k; i++) {
        if (baseLines[baseLines.length - k + i].trimEnd() !== nextLines[i].trimEnd()) {
          matched = false;
          break;
        }
      }
      if (matched) {
        overlap = k;
        break;
      }
    }

    if (overlap > 0) {
      const remainder = nextLines.slice(overlap).join("\n");
      return remainder ? `${base}\n${remainder}` : base;
    }
    return base.endsWith("\n") || next.startsWith("\n") ? `${base}${next}` : `${base}\n${next}`;
  }

  applyCodePatches(originalCode, modelReply, fallbackLang = "code") {
    const replyStr = String(modelReply || "").replace(/\r\n/g, "\n");
    const patchRe = /\[\[\s*CODE_PATCH\s*\]\]\s*<<<SEARCH>>>\n?([\s\S]*?)\n?<<<REPLACE>>>\n?([\s\S]*?)\n?<<<END_PATCH>>>/g;
    const patches = [];
    let pm;
    while ((pm = patchRe.exec(replyStr)) !== null) {
      patches.push({ search: pm[1], replace: pm[2] });
    }
    if (!patches.length) return null;

    let working = String(originalCode || "").replace(/\r\n/g, "\n");
    const beforeLines = working.split("\n").length;
    let appliedCount = 0;
    const failedPatches = [];

    for (let idx = 0; idx < patches.length; idx++) {
      const { search, replace } = patches[idx];
      if (!search) {
        failedPatches.push({ index: idx + 1, reason: "empty_search" });
        continue;
      }

      const exactPos = working.indexOf(search);
      if (exactPos !== -1) {
        working = working.slice(0, exactPos) + replace + working.slice(exactPos + search.length);
        appliedCount++;
        continue;
      }

      const srcLines = working.split("\n");
      const searchLines = search.replace(/\n$/, "").split("\n");
      const normSearch = searchLines.map((l) => l.trim());
      const matches = [];
      for (let i = 0; i <= srcLines.length - searchLines.length; i++) {
        let allEq = true;
        for (let j = 0; j < searchLines.length; j++) {
          if (srcLines[i + j].trim() !== normSearch[j]) {
            allEq = false;
            break;
          }
        }
        if (allEq) matches.push(i);
      }

      if (matches.length === 1) {
        const replaceLines = replace.replace(/\n$/, "").split("\n");
        srcLines.splice(matches[0], searchLines.length, ...replaceLines);
        working = srcLines.join("\n");
        appliedCount++;
      } else {
        failedPatches.push({
          index: idx + 1,
          reason: matches.length === 0 ? "not_found" : "ambiguous",
          preview: search.slice(0, 140)
        });
      }
    }

    if (failedPatches.length > 0 || appliedCount === 0) {
      return {
        ok: false,
        appliedCount,
        failedPatches,
        patchedCode: working,
        beforeLines,
        afterLines: working.split("\n").length
      };
    }

    const afterLines = working.split("\n").length;
    const proseOnly = replyStr.replace(patchRe, "").replace(/\n{3,}/g, "\n\n").trim();
    const lang = fallbackLang || this.guessCodeLanguage(working);
    const badge = `✅ **تم تطبيق ${appliedCount} تعديل بنجاح على الكود الأصلي الكامل (${beforeLines.toLocaleString("en-US")} ← ${afterLines.toLocaleString("en-US")} سطر) بدون قص أو حذف أي سطر.**`;
    const finalReply = `${proseOnly ? `${proseOnly}\n\n` : ""}${badge}\n\n\`\`\`${lang}\n${working}\n\`\`\``;
    return { ok: true, appliedCount, failedPatches: [], patchedCode: working, beforeLines, afterLines, finalReply };
  }

  detectLazyCodeTruncation(originalCode, modelReply, userPrompt = "") {
    const src = String(originalCode || "").replace(/\r\n/g, "\n");
    const origLines = src.split("\n").length;
    if (origLines < 60) return { truncated: false };
    if (/(?:احذف\s+(?:نصف|نص|معظم|باقي)|اختصر\s+الكود|لخّ?ص\s+الكود|قص\s+الكود|shorten\s+code|remove\s+half)/i.test(String(userPrompt || ""))) {
      return { truncated: false };
    }
    const replyStr = String(modelReply || "").replace(/\r\n/g, "\n");
    if (/\[\[\s*CODE_PATCH\s*\]\]/.test(replyStr)) return { truncated: false };

    const fenceRe = /```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)```/g;
    let largestCode = "";
    let m;
    while ((m = fenceRe.exec(replyStr)) !== null) {
      if (m[1].length > largestCode.length) largestCode = m[1];
    }
    if (!largestCode) return { truncated: false };

    const lazyMarkerRe = /(?:\/\/|\/\*|#|<!--)\s*(?:\.\.\.|…)?\s*(?:باقي\s+الكود|بقية\s+الكود|باقي\s+الملف|كما\s+هو\s+بدون\s+تغيير|rest\s+of\s+(?:the\s+)?(?:code|file)|remaining\s+(?:code|lines)|unchanged\s+(?:code|lines)|existing\s+code|same\s+as\s+before|omitted\s+for\s+brevity|other\s+lines\s+remain)/i;
    if (lazyMarkerRe.test(largestCode)) return { truncated: true, reason: "lazy_ellipsis_marker" };

    const returnedLines = largestCode.trim().split("\n").length;
    if (returnedLines >= 25 && returnedLines < Math.floor(origLines * 0.65)) {
      const firstOrigLine = src.split("\n").find((l) => l.trim().length >= 8)?.trim() || "";
      if (firstOrigLine && largestCode.slice(0, 600).includes(firstOrigLine)) {
        return { truncated: true, reason: `dropped_lines_${returnedLines}_of_${origLines}` };
      }
    }
    return { truncated: false };
  }

  setTypingStatus(typingNode, statusText = "") {
    if (!typingNode) return;
    let label = typingNode.querySelector(".typing-status-label");
    if (!statusText) {
      if (label) label.remove();
      return;
    }
    if (!label) {
      label = document.createElement("span");
      label.className = "typing-status-label";
      label.style.cssText = "font-size:0.78rem;color:#94a3b8;margin-inline-start:10px;";
      const container = typingNode.querySelector(".model-msg-container");
      if (container) container.appendChild(label);
    }
    label.textContent = statusText;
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

  // ================= إزالة بلوكات الكود بأمان تام دون التداخل مع النصوص =================
  stripFencedCodeBlocks(text) {
    const src = String(text || "");
    const lines = src.split(/\r?\n/);
    const out = [];
    let inFence = false;

    for (const line of lines) {
      if (/^\s*```[a-zA-Z0-9_-]*\s*$/.test(line)) {
        inFence = !inFence;
        continue;
      }
      if (!inFence) {
        out.push(line);
      }
    }
    return out.join("\n");
  }

  // =========================================================================
  // القسم الأول: توليد وتعديل الصور والفيديو بالذكاء الاصطناعي (مستقل عن Gemini)
  // =========================================================================
  detectAiMediaGenerationRequest(text, hasImageAttachment = false) {
    const clean = String(text || "").trim();
    if (!clean || clean.length > 600 || this.looksLikeSourceCode(clean)) return null;

    if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|تطبيق|واجهة|شاشة|زر|صفحة|دالة|متغير|سطر|\bapi\b|\bgs\b|\bjs\b|\bcss\b|\bhtml\b|\bjson\b|\bcode\b|\bbug\b|\berror\b|github|worker|وركر|بنية|بنيه)/i.test(clean)) {
      return null;
    }

    if (/(?:يوتيوب|اليوتيوب|youtube|أغنية|اغنية|أغاني|اغاني|شغل\s+لي|اسمع|كليب)/i.test(clean)) {
      return null;
    }

    if (hasImageAttachment) {
      const isDirectImageEdit =
        /(?:حسن|تحسين|عدل\s+(?:على\s+)?(?:الصورة|الصوره|الإضاءة|الألوان|الخلفية)|تعديل\s+(?:الصورة|الصوره)|ظبط|تظبيط|غير\s+(?:الخلفية|خلفية|لون|ألوان|ملابس)|أضف|اضف|احذف|إزالة|ازالة|رمم|ترميم|لون|تلوين|خلفية|جودة|ملامح|اكتب\s+عليها|enhance|edit\s+(?:the\s+)?(?:image|photo)|upscale|restore|remove|change\s+background|retouch)/i.test(clean);
      if (isDirectImageEdit) {
        return {
          type: "image",
          isEdit: true,
          prompt: clean
        };
      }
      return null;
    }

    const isAiVideoGen =
      /(?:اصنع|أنشئ|انشئ|ولد|اعمل|اعملي|صمم|صمملي|انتج|أنتج|تخيل)\s+(?:لي\s+)?(?:فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد)/i.test(clean) ||
      /(?:فيديو\s+بالذكاء\s+الاصطناعي|قصة\s+مصورة|ستوري\s+بورد|storyboard)/i.test(clean) ||
      /^(?:create|generate|make|produce)\s+(?:an?\s+)?(?:ai\s+)?(?:video|animation|storyboard)\b/i.test(clean);

    if (isAiVideoGen) {
      const topic = clean
        .replace(/^(?:من\s+فضلك|لو\s+سمحت|يا\s+صديقي|صديقي|please)[،!؟.,\s]*/gi, "")
        .replace(/(?:عايز|عاوز|محتاج|اريد|أريد)?\s*(?:تعمل|تصنع|تنشئ|تولد|اصنع|أنشئ|انشئ|ولد|اعمل|اعملي|صمم|صمملي|انتج|أنتج)\s+(?:لي\s+)?(?:فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد)\s*(?:قصير\s+)?(?:عن\s+|بخصوص\s+|لـ\s*|ل)?/gi, "")
        .replace(/^(?:create|generate|make|produce)\s+(?:an?\s+)?(?:ai\s+)?(?:video|animation|storyboard)\s*(?:about|of|for)?\s*/i, "")
        .replace(/(?:بالذكاء\s+الاصطناعي|\bai\b)/gi, "")
        .replace(/\s+/g, " ")
        .trim() || clean;

      return { type: "video", isEdit: false, prompt: topic };
    }

    if (
      this.lastImageBase64 &&
      /(?:صورتي|الصورة\s+السابقة|عدل\s+(?:على\s+)?الصورة|حسن\s+(?:جودة\s+)?الصورة|غير\s+خلفية\s+الصورة|edit\s+(?:the\s+)?image|enhance\s+(?:the\s+)?image)/i.test(clean)
    ) {
      return { type: "image", isEdit: true, prompt: clean };
    }

    const isAiImageGen =
      /(?:ارسم|ارسملي|صمم|صمملي|ولد|أنشئ|انشئ|اعمل|اعملي|تخيل|ابتكر)\s+(?:لي\s+)?(?:صورة|صوره|صور|لوجو|شعار|بوستر|إعلان|اعلان|رسمة|تصميم|غلاف|أيقونة|ايقونة|خلفي[ةه])/i.test(clean) ||
      /^(?:ارسم|ارسملي|تخيل)\s+\S+/i.test(clean) ||
      /^(?:اكتب)\s+(?:لي\s+)?(?:اسم|كلمة|عبارة|نص|على\s+صورة|فوق\s+صورة|\S+\s+(?:بالعربي|بالعربية|بلعربي|بالإنجليزية|بالانجليزي))/i.test(clean) ||
      /(?:صورة\s+بالذكاء\s+الاصطناعي|توليد\s+صورة)/i.test(clean) ||
      /^(?:draw|paint|design|illustrate|generate|create|make)\s+(?:an?\s+)?(?:image|picture|photo|logo|poster|banner|art|wallpaper)\b/i.test(clean) ||
      /^(?:draw|paint|illustrate)\s+\S+/i.test(clean) ||
      /^(?:write|render)\s+(?:the\s+)?(?:name|text|word)?\s*["']?[^"']+["']?\s+(?:in\s+arabic|in\s+english|on\s+(?:an?\s+)?image)/i.test(clean);

    if (isAiImageGen) {
      const prompt = clean
        .replace(/^(?:من\s+فضلك|لو\s+سمحت|يا\s+صديقي|صديقي|please)[،!؟.,\s]*/gi, "")
        .replace(/^(?:عايز|عاوز|محتاج|اريد|أريد)?\s*(?:ترسم|تصمم|تنشئ|تولد|ارسم|ارسملي|صمم|صمملي|ولد|أنشئ|انشئ|اعمل|اعملي|تخيل|ابتكر)\s+(?:لي\s+)?(?:صورة|صوره|صور|رسمة)?\s*(?:عن\s+|لـ\s*|ل)?/gi, "")
        .replace(/^(?:draw|paint|design|illustrate|generate|create|make)\s+(?:an?\s+)?(?:image|picture|photo|art)\s*(?:of|about|for)?\s*/i, "")
        .replace(/(?:بالذكاء\s+الاصطناعي|\bai\b)/gi, "")
        .replace(/\s+/g, " ")
        .trim() || clean;

      return { type: "image", isEdit: false, prompt };
    }

    return null;
  }

  // ================= رسم النص العربي المتصل (عربي مشبك) أو الإنجليزي بدقة فوق الصورة =================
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

        const baseRatio = cleanText.length <= 10 ? 0.092 : cleanText.length <= 22 ? 0.068 : 0.05;
        let fontSize = Math.max(36, Math.round(canvas.width * baseRatio));
        const fontFamily = hasArabic
          ? '"Cairo", "Tajawal", "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif'
          : '"Poppins", "Inter", "Segoe UI", Arial, sans-serif';

        ctx.font = `800 ${fontSize}px ${fontFamily}`;

        const maxTextWidth = canvas.width * 0.84;
        while (ctx.measureText(cleanText).width > maxTextWidth && fontSize > 24) {
          fontSize -= 2;
          ctx.font = `800 ${fontSize}px ${fontFamily}`;
        }

        const x = canvas.width / 2;
        const y = canvas.height * 0.5;

        ctx.save();
        ctx.shadowColor = "rgba(0, 0, 0, 0.9)";
        ctx.shadowBlur = Math.round(fontSize * 0.3);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = Math.max(4, Math.round(fontSize * 0.08));

        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(5, Math.round(fontSize * 0.11));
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

  blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  base64ToBlobUrl(base64OrDataUrl, fallbackMime = "video/mp4") {
    try {
      const raw = String(base64OrDataUrl || "");
      let mime = fallbackMime;
      let b64 = raw;
      if (raw.startsWith("data:")) {
        const parts = raw.split(",");
        mime = (parts[0].match(/:(.*?);/) || [])[1] || fallbackMime;
        b64 = parts[1] || "";
      }
      if (!b64) return "";
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      return URL.createObjectURL(blob);
    } catch (_) {
      return "";
    }
  }

  async generateCloudflareMedia(type, prompt, options = {}) {
    const cleanPrompt = String(prompt || "").trim();
    if (!cleanPrompt) {
      return { status: "error", message: "يرجى إدخال وصف الصورة أو الفيديو." };
    }

    const quotaKind = type === "video" ? "video" : "image";
    const quotaCheck = this.checkMediaQuota(quotaKind);
    if (!quotaCheck.allowed) {
      return { status: "error", message: quotaCheck.message };
    }

    const controller = new AbortController();
    const timeoutMs = type === "video" ? 120000 : 75000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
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

      // استخدام text/plain يتجنب فشل CORS Preflight في WebView مع بقاء request.json() يعمل في Worker
      const res = await fetch(this.mediaWorkerUrl, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });

      clearTimeout(timeoutId);

      const contentType = (res.headers.get("content-type") || "").toLowerCase();

      // في حال أعاد الـ Worker ملف الصورة مباشرة كـ Binary Blob
      if (res.ok && contentType.startsWith("image/")) {
        const imgBlob = await res.blob();
        const directDataUrl = await this.blobToDataUrl(imgBlob);
        this.consumeMediaQuota("image");
        return {
          mediaWorkerResult: true,
          mediaType: "image",
          prompt: cleanPrompt,
          data: { dataUrl: directDataUrl }
        };
      }

      // في حال أعاد الـ Worker ملف فيديو MP4 مباشرة كـ Binary Blob
      if (res.ok && contentType.startsWith("video/")) {
        const vidBlob = await res.blob();
        const blobVideoUrl = URL.createObjectURL(vidBlob);
        this.consumeMediaQuota("video");
        return {
          mediaWorkerResult: true,
          mediaType: "video",
          prompt: cleanPrompt,
          data: {
            type: "real_video",
            title: String(options.title || cleanPrompt),
            videoUrl: blobVideoUrl,
            provider: "Cloudflare Media Worker (MP4)"
          }
        };
      }

      const rawText = await res.text();
      let data = null;

      try {
        data = JSON.parse(rawText);
      } catch (_) {
        // محاولة استخراج Data URL أو رابط صورة إذا عاد كنص خام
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
            status: "error",
            message: `تعذر قراءة استجابة خادم الوسائط (HTTP ${res.status})${plainSnippet ? `: ${plainSnippet}` : ""}`
          };
        }
      }

      if (!res.ok || data.ok === false || data.error) {
        return {
          status: "error",
          message:
            data.error?.message ||
            (typeof data.error === "string" ? data.error : data.message || `خطأ في خادم الوسائط (${res.status})`)
        };
      }

      // تحويل الفيديو الحقيقي MP4 المرسل كـ Base64 إلى Blob URL خفيف في الذاكرة
      if (type === "video" && (data.videoBase64 || (typeof data.videoUrl === "string" && data.videoUrl.startsWith("data:video/")))) {
        const blobUrl = this.base64ToBlobUrl(
          data.videoUrl || data.videoBase64,
          data.mimeType || "video/mp4"
        );
        if (blobUrl) {
          data.videoUrl = blobUrl;
          delete data.videoBase64;
        }
      }

      const textToOverlay = (data.overlayText || data.arabicText || "").trim();
      if (type !== "video" && data.dataUrl && textToOverlay) {
        data.dataUrl = await this.overlayTextOnImage(data.dataUrl, textToOverlay);
      }

      this.consumeMediaQuota(quotaKind);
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
          : err?.message || "تعذر الاتصال بخادم توليد الوسائط.";
      return { status: "error", message: reason };
    }
  }

  // =========================================================================
  // القسم الثاني: يوتيوب والبحث الحي (منفصل عن محادثة Gemini النصية)
  // =========================================================================
  detectDirectMediaRequest(text) {
    const clean = String(text || "").trim();
    if (!clean || clean.length > 140 || this.looksLikeSourceCode(clean)) return null;

    if (/(?:كود|اكواد|أكواد|ملف|برمجة|سكريبت|سكربت|خطأ|مشكلة|\bapi\b|\bgs\b|\bjs\b|\bhtml\b|github|بنية|بنيه)/i.test(clean)) {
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

  isRealTimeQuery(text, session) {
    const clean = String(text || "").trim();
    if (!clean || clean.length > 180 || this.looksLikeSourceCode(clean)) return false;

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

    if (clean.length < 32 && lastUserText && lastUserText.length <= 120 && !lastUserText.startsWith("صف وحلل")) {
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

    return clean.slice(0, 180).trim();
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

  // =========================================================================
  // القسم الثالث: تعليمات ونتائج Google Workspace وأدوات Gemini
  // =========================================================================
  getWorkspaceSystemPrompt() {
    const now = new Date();
    const tzOffset = this.getLocalTimezoneOffset();
    const localIso = this.formatDateWithOffset(now, tzOffset);
    const localDate = now.toLocaleString("ar-EG", { dateStyle: "full", timeStyle: "short" });
    const hasWorkspace = Boolean(window.KaramWorkspace || window.KaramWorkspaceTools);

    const lines = [
      `الوقت الحالي للمستخدم: ${localDate} (ISO المحلي: ${localIso}).`,
      `مهم جداً: لا تكتب أبداً أكواد JSON داخل ${CODE_FENCE}json أو كنص عادي لتنفيذ أداة. لتنفيذ أي أداة، اكتب الوسم [[WORKSPACE_ACTION:...]] فقط في نهاية ردك. وإذا أرسل المستخدم كوداً برمجياً للمراجعة أو الإصلاح فلا تُفعّل أي أداة وسائط.`,
      "ممنوع منعاً باتاً كتابة أي رابط يوتيوب أو وسم [video](...) أو ![...](...) من ذاكرتك؛ لأن النظام هو الذي يجلب الفيديو أو الصورة الحقيقية ويعرضها.",
      '1) للبحث النصي في الإنترنت: [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"كلمات البحث","type":"web"}}]]',
      '2) لعرض صور حقيقية موجودة على الإنترنت (اكتب query بالإنجليزية دائماً لأدق النتائج): [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"english keywords","type":"image"}}]]',
      '3) لعرض فيديوهات أو أغاني من يوتيوب: [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"اسم الفيديو أو الأغنية","type":"video"}}]]',
      '4) لتوليد أو رسم أو تصميم صورة جديدة من الصفر أو كتابة نص/اسم على صورة: [[WORKSPACE_ACTION:{"tool":"generateAiImage","params":{"prompt":"وصف الصورة والنص المطلوب كتابته"}}]]',
      '5) لتعديل أو تحسين جودة صورة أرفقها المستخدم بالفعل في المحادثة: [[WORKSPACE_ACTION:{"tool":"editAiImage","params":{"prompt":"Enhance photo quality, sharp natural details, balanced lighting, strictly preserve the exact faces, identity, expression, hijab, and clothing of the people in the original image"}}]]',
      '6) لإنشاء فيديو متحرك بالذكاء الاصطناعي (اكتب title بالعربية القصيرة و prompt بالإنجليزية لوصف المشهد): [[WORKSPACE_ACTION:{"tool":"generateAiVideo","params":{"title":"عنوان عربي قصير","prompt":"Detailed English visual scene description"}}]]'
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
        `5) المهام (ملاحظة: مهام جوجل تعرض رابط الفتح المباشر تلقائياً بعد التنفيذ، وتحفظ اليوم في حقل الاستحقاق والساعة في الملاحظات؛ وإذا طلب المستخدم مهام جوجل تحديداً فلا تستبدلها بالتقويم إلا إذا طلب منبهاً/موعداً بالتقويم أيضاً): [[WORKSPACE_ACTION:{"tool":"createTask","params":{"title":"عنوان المهمة","notes":"ملاحظات وتفاصيل","due":"${sampleStart}","time":"12:00 م"}}]] | [[WORKSPACE_ACTION:{"tool":"listTasks","params":{"maxResults":10}}]] | [[WORKSPACE_ACTION:{"tool":"completeTask","params":{"taskId":"ID"}}]]`,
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
        // إذا أعاد الخادم فيديو حقيقي بصيغة MP4 مباشرة من ZeroGPU
        if (typeof data.videoUrl === "string" && data.videoUrl) {
          const safeTitle = (data.title || res.prompt || "فيديو بالذكاء الاصطناعي").replace(/[\[\]]/g, "");
          return `[[EDITED_VIDEO:${encodeURIComponent(JSON.stringify({ title: safeTitle, videoUrl: data.videoUrl, provider: data.provider || "HF ZeroGPU MP4" }))}]]`;
        }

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

      if (res.mediaType === "edited_video" && data.videoUrl) {
        const safeTitle = (res.prompt || "فيديو معدل بالذكاء الاصطناعي").replace(/[\[\]]/g, "");
        return `[[EDITED_VIDEO:${encodeURIComponent(JSON.stringify({ title: safeTitle, videoUrl: data.videoUrl, provider: data.provider || "" }))}]]`;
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
        return "✅ لا توجد مهام حالية في Google Tasks.\n[فتح مهام جوجل](https://tasks.google.com/tasks/)";
      }
      const lines = res.tasks.map((t, i) => {
        const done = t.status === "completed" ? "✔️" : "⬜";
        let dueTag = "";
        if (t.due) {
          const dm = String(t.due).match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (dm) {
            const dObj = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
            dueTag = !isNaN(dObj.getTime())
              ? ` (${dObj.toLocaleDateString("ar-EG", { dateStyle: "medium" })})`
              : ` (${dm[1]}-${dm[2]}-${dm[3]})`;
          }
        }
        const titlePart = t.url ? `[${t.title}](${t.url})` : `**${t.title}**`;
        const notesPart = t.notes ? ` — ${t.notes.replace(/\s*\n\s*/g, " • ")}` : "";
        return `${i + 1}. ${done} ${titlePart}${dueTag}${notesPart}`;
      });
      return `📋 **قائمة مهامك:**\n${lines.join("\n")}\n\n[فتح مهام جوجل](${res.url || "https://tasks.google.com/tasks/"})`;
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
      const linkLabel = res.service === "Google Tasks" ? "فتح في مهام جوجل" : "فتح في Google Workspace";
      out += `\n[${linkLabel}](${res.url})`;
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

  async processWorkspaceDirectives(rawReply, userSentCode = false) {
    if (!rawReply || typeof rawReply !== "string") return "";

    const legacyMap = {
      google_search: "googleSearch",
      web_search: "googleSearch",
      search_google: "googleSearch",
      generate_ai_image: "generateAiImage",
      generate_image: "generateAiImage",
      edit_ai_image: "editAiImage",
      edit_image: "editAiImage",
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
    let workingReply = rawReply;
    const executedOutputs = [];

    while (true) {
      let startIdx = -1;
      let searchPos = 0;

      while (searchPos < workingReply.length) {
        const candidateIdx = workingReply.indexOf(marker, searchPos);
        if (candidateIdx === -1) break;

        // التأكد من أن الوسم ليس داخل كتلة كود ```
        const fenceCount = (workingReply.slice(0, candidateIdx).match(/^\s*```/gm) || []).length;
        if (fenceCount % 2 === 0) {
          startIdx = candidateIdx;
          break;
        }
        searchPos = candidateIdx + marker.length;
      }

      if (startIdx === -1) break;

      const searchFrom = startIdx + marker.length;
      const jsonStart = workingReply.indexOf("{", searchFrom);
      let jsonEnd = -1;
      let depth = 0;
      let inString = false;
      let escapeNext = false;

      if (jsonStart !== -1) {
        for (let i = jsonStart; i < workingReply.length; i++) {
          const ch = workingReply[i];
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

      let endIdx = workingReply.length;
      if (jsonEnd !== -1) {
        const afterJson = workingReply.slice(jsonEnd + 1);
        const closeBrackets = afterJson.match(/^\s*\]\]/);
        endIdx = closeBrackets ? jsonEnd + 1 + closeBrackets[0].length : jsonEnd + 1;
      }

      const rawJsonStr = (jsonStart !== -1 && jsonEnd !== -1)
        ? workingReply.slice(jsonStart, jsonEnd + 1)
        : "";

      // حذف الوسم الحالي من النص والمتابعة للوسم التالي
      workingReply = workingReply.slice(0, startIdx) + workingReply.slice(endIdx);

      if (userSentCode || !rawJsonStr) continue;

      let directive = null;
      try {
        directive = JSON.parse(this.sanitizeJsonString(rawJsonStr));
      } catch (_) {}

      if (!directive || !directive.tool) continue;

      try {
        const params = { ...(directive.params || {}) };
        const toolName = legacyMap[directive.tool] || directive.tool;
        let res = null;

        if (toolName === "editAiImage" && !this.lastImageBase64) {
          executedOutputs.push("⚠️ يرجى إرفاق الصورة في المحادثة أولاً ثم طلب التعديل المطلوب عليها.");
          continue;
        }

        if (toolName === "generateAiImage" || toolName === "editAiImage") {
          const shouldAttachOriginal =
            Boolean(this.lastImageBase64) &&
            (toolName === "editAiImage" ||
              /(?:صورتي|الصورة|حافظ|حسن|تحسين|عدل|تعديل|ظبط|تظبيط|جودة|خلفية|ملامح|edit|enhance|preserve|fix)/i.test(
                params.prompt || ""
              ));

          res = await this.generateCloudflareMedia("image", params.prompt || params.query || "", {
            width: params.width,
            height: params.height,
            imageBase64: shouldAttachOriginal ? this.lastImageBase64 : ""
          });
          if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(workingReply)) {
            workingReply = "";
          }
        } else if (toolName === "generateAiVideo") {
          res = await this.generateCloudflareMedia("video", params.prompt || params.query || "", {
            title: params.title || ""
          });
          if (/(?:أعتذر|لا أستطيع|لا يمكنني|مساعد ذكي نصي)/i.test(workingReply)) {
            workingReply = "";
          }
        } else if (toolName === "googleSearch") {
          res = await this.searchGoogleWeb(params.query || params.q || "", params.type || "web");
          if (/(?:أعتذر|لا أستطيع|لا يمكنني|عدم توفر اتصال|مساعد ذكي نصي)/i.test(workingReply)) {
            workingReply = "";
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
            const rawDue = String(params.due)
              .trim()
              .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);
            if (/^\d{4}-\d{2}-\d{2}$/.test(rawDue)) {
              params.due = rawDue;
            } else {
              const fixedDue = this.normalizeDateTime(rawDue);
              if (fixedDue) {
                params.due = fixedDue;
              } else {
                delete params.due;
              }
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
          executedOutputs.push(this.formatWorkspaceResult(res));
        }
      } catch (wsErr) {
        executedOutputs.push(`⚠️ ${wsErr?.message || "تعذر تنفيذ الإجراء المطلوب."}`);
      }
    }

    let cleanText = workingReply
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .replace(/\[video\]\([^)]+\)/gi, "")
      .trim();

    if (executedOutputs.length > 0) {
      const joinedOutputs = executedOutputs.join("\n\n");
      cleanText = cleanText ? `${cleanText}\n\n${joinedOutputs}` : joinedOutputs;
    }

    return cleanText.trim();
  }

  // =========================================================================
  // القسم الرابع: استدعاء نموذج Gemini (مسار مستقل للمحادثة والتحليل والبرمجة)
  // =========================================================================
  async requestModelWithFallback(primaryModel, systemInstruction, apiContents, timeoutMs = 115000, generationConfig = null, extraOptions = null) {
    const modelsToTry =
      primaryModel !== DEFAULT_MODEL ? [primaryModel, DEFAULT_MODEL] : [DEFAULT_MODEL];

    let lastError = null;

    for (let i = 0; i < modelsToTry.length; i++) {
      const modelName = modelsToTry[i];
      const attemptController = new AbortController();
      const attemptTimer = setTimeout(() => attemptController.abort(), timeoutMs);

      try {
        const reqBody = {
          model: modelName,
          systemInstruction,
          contents: apiContents
        };
        if (generationConfig && typeof generationConfig === "object") {
          reqBody.generationConfig = generationConfig;
        }
        if (extraOptions?.ttsPreload && extraOptions.ttsPreload.enabled) {
          reqBody.ttsPreload = extraOptions.ttsPreload;
        }
        const response = await fetch(this.gasUrl, {
          method: "POST",
          redirect: "follow",
          cache: "no-store",
          signal: attemptController.signal,
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(reqBody)
        });

        clearTimeout(attemptTimer);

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

          const isRetryable = /high demand|overloaded|unavailable|deadline_exceeded|500|502|503|504|429|resource_exhausted/i.test(errMsg);
          if (isRetryable && i < modelsToTry.length - 1) {
            continue;
          }
          throw lastError;
        }

        return data;
      } catch (err) {
        clearTimeout(attemptTimer);
        lastError = err;
        if (i < modelsToTry.length - 1 && (err?.name === "AbortError" || /high demand|overloaded|unavailable|503|429/i.test(err?.message || ""))) {
          continue;
        }
        throw err;
      }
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

    try {
      const compactSessions = this.sessions.slice(0, 15).map((s) => ({
        id: s.id,
        title: s.title,
        updatedAtLocal: s.updatedAtLocal,
        messages: (s.messages || []).slice(-12).map((m, idx, arr) => {
          const isLatest = s.id === this.activeSessionId && idx >= arr.length - 2;
          const raw = String(m.text || "");
          const cap = isLatest ? 350000 : 8000;
          return {
            role: m.role,
            text: raw.length > cap ? `${raw.slice(0, cap)}\n\n...[تم حفظ الملخص محلياً لضخامة الحجم]` : raw,
            attachmentName: m.attachmentName || ""
          };
        })
      }));
      localStorage.setItem(this.keys.localChats, JSON.stringify(compactSessions));
    } catch (_) {}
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
      delBtn.innerHTML = KARAM_SVG_ICONS.trash;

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

  // =========================================================================
  // توجيه الرسائل (كل مسار منفصل تماماً: Workspace -> وسائط AI -> يوتيوب -> Gemini)
  // =========================================================================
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

    try {
      this.isBusy = true;
      this.setBusyState(true);
      this.stopSpeaking();
      this.unlockStudioAudio();
      this.closeAttachPopover();
      const directInputGender = this.updateSpeakerGenderFromUserInput(text);

      if (isFromLive) {
        this.clearLiveTimers();
        this.updateLiveState("thinking", "جاري التفكير...");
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
      if (currentAttachment?.type === "image" && currentAttachment.data) {
        this.lastImageBase64 = currentAttachment.data;
      }

      if (!liveFrameAttachment) {
        this.clearAttachment();
      }

      const displayUserText =
        text ||
        (currentAttachment?.type === "image"
          ? "صف وحلل هذه الصورة بالتفصيل."
          : currentAttachment?.type === "video"
            ? "صف وحلل هذا الفيديو بالتفصيل."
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

      const pastedCodeInfo = this.extractPrimarySourceCode(text, currentAttachment);
      if (pastedCodeInfo) {
        session._lastSourceCode = pastedCodeInfo;
      }
      const userSentCode = Boolean(pastedCodeInfo || this.looksLikeSourceCode(text));

      // [المسار 1]: أوامر Google Workspace الصوتية المباشرة
      if (!userSentCode && !currentAttachment && text && text.length <= 160 && window.KaramWorkspaceTools?.handleQuickVoiceCommand) {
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
            this.isBusy = false;
            this.setBusyState(false);
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = replyText;
            this.syncLiveCaptionsVisibility();
            this.speakArabic(replyText, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.scheduleLiveRestart(220);
              }
            });
          } else {
            this.speakArabic(replyText);
          }
          return;
        }
      }

      // [المسار 2]: توليد وتعديل الصور والفيديو بالذكاء الاصطناعي via Cloudflare Worker
      const hasImageAttachment = currentAttachment?.type === "image" && Boolean(currentAttachment.data);
      const isTextOrImageInput = !currentAttachment || hasImageAttachment;
      if (!userSentCode && isTextOrImageInput && text) {
        const aiGenReq = this.detectAiMediaGenerationRequest(text, hasImageAttachment);
        if (aiGenReq) {
          typingNode = this.renderTypingIndicator();
          const sourceBase64 = hasImageAttachment ? currentAttachment.data : this.lastImageBase64;

          const mediaOptions =
            aiGenReq.type === "video"
              ? { title: aiGenReq.prompt }
              : aiGenReq.isEdit && sourceBase64
                ? { imageBase64: sourceBase64 }
                : {};

          const mediaRes = await this.generateCloudflareMedia(
            aiGenReq.type,
            aiGenReq.prompt,
            mediaOptions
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
            this.isBusy = false;
            this.setBusyState(false);
            const speakMsg =
              aiGenReq.type === "video"
                ? "تم تجهيز الفيديو المطلوب بنجاح."
                : "تم تصميم الصورة المطلوبة بنجاح.";
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = speakMsg;
            this.syncLiveCaptionsVisibility();
            this.speakArabic(speakMsg, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.scheduleLiveRestart(220);
              }
            });
          }
          return;
        }
      }

      // [المسار 3]: فيديوهات وأغاني يوتيوب المباشرة
      if (!userSentCode && !currentAttachment && text) {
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
            this.isBusy = false;
            this.setBusyState(false);
            const speakMsg = "تفضل، هذه نتائج يوتيوب المطلوبة.";
            const modelCap = document.getElementById("live-model-transcript");
            if (modelCap) modelCap.textContent = speakMsg;
            this.syncLiveCaptionsVisibility();
            this.speakArabic(speakMsg, true, () => {
              if (this.isLiveActive && !this.liveMicPaused) {
                this.scheduleLiveRestart(220);
              }
            });
          }
          return;
        }
      }

      // [المسار 4]: محادثة Gemini النصية والبرمجية والبصرية
      typingNode = this.renderTypingIndicator();

      let liveSearchContext = "";
      let liveSearchSourcesBlock = "";

      if (!userSentCode && !currentAttachment && text && this.isRealTimeQuery(text, session)) {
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
      } else if (currentAttachment?.type === "video" && currentAttachment.previewUrl && window.KaramMediaStudio) {
        const snap = await window.KaramMediaStudio.extractVideoKeyframes(currentAttachment.previewUrl, 1, 768);
        if (snap.frames?.[0]) {
          currentParts.push({
            inlineData: {
              mimeType: "image/jpeg",
              data: snap.frames[0].split(",")[1]
            }
          });
        }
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

      const isFollowUpCodeEdit = Boolean(
        !pastedCodeInfo &&
        /(?:كود|السطر|سطر|ملف|عدل|عدّل|تعديل|اصلح|أصلح|إصلاح|راجع|دالة|فانكشن|متغير|code|line|fix|edit|update|refactor)/i.test(text || "")
      );
      const activeSourceCodeInfo =
        pastedCodeInfo || (isFollowUpCodeEdit ? this.getSessionSourceCode(session) : null);
      const isCodeTask = Boolean(userSentCode || activeSourceCodeInfo);
      const isLargeCodeTask = Boolean(activeSourceCodeInfo && activeSourceCodeInfo.lineCount >= 60);

      let remainingHistoryBudget = 520000;
      const priorMessages = session.messages.slice(-5, -1);
      const apiContents = priorMessages.map((m, idx) => {
        const isRecentCode = idx >= priorMessages.length - 2 && this.looksLikeSourceCode(m.text || "");
        const perMsgCap = isRecentCode
          ? Math.min(450000, Math.max(16000, remainingHistoryBudget))
          : Math.min(16000, Math.max(4000, remainingHistoryBudget));
        const cleanHistoryText = String(m.text || "")
          .replace(/\[\[STORYBOARD_VIDEO:[^\]]+\]\]/g, "[تم إنشاء فيديو بالذكاء الاصطناعي]")
          .replace(/\[\[EDITED_VIDEO:[^\]]+\]\]/g, "[تم إنشاء أو تعديل الفيديو بالذكاء الاصطناعي]")
          .replace(/!\[([^\]]*)\]\(data:image\/[^)]+\)/g, "[تم توليد صورة: $1]")
          .replace(/\[\[AI_IMAGE_DOWNLOAD(?::[^\]]+)?\]\]/g, "")
          .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g, "[صورة]")
          .trim()
          .slice(0, perMsgCap);
        remainingHistoryBudget = Math.max(0, remainingHistoryBudget - cleanHistoryText.length);
        return {
          role: m.role,
          parts: [{ text: cleanHistoryText || "..." }]
        };
      });
      apiContents.push({ role: "user", parts: currentParts });

      const activeModel = resolveValidModel(this.model, this.isOwnerUser());
      const baseProfile = (window.KARAM_AI_PROFILE || "").trim();
      const customPrompt = (this.systemPrompt || "").trim();
      const workspacePrompt = this.getWorkspaceSystemPrompt();

      let codeReviewHint = "";
      if (isLargeCodeTask && activeSourceCodeInfo) {
        codeReviewHint =
          `قاعدة حماية الأكواد الطويلة (صارمة وإلزامية — الملف يحتوي على ${activeSourceCodeInfo.lineCount} سطر):\n` +
          `1. يُمنع منعاً باتاً قص أو حذف أو اختصار أي سطر من الكود الأصلي أو كتابة تعليقات كسولة مثل "// ... باقي الكود ..." أو "/* ... unchanged ... */".\n` +
          `2. أجب بالتحليل والتعديل المطلوب فقط بدون إطلاق أي وسم [[WORKSPACE_ACTION:...]].\n` +
          `3. إذا طلب المستخدم تعديل سطر أو جزء أو إصلاح أخطاء داخل هذا الملف الكبير، استخدم صيغة الباتش الدقيقة التالية بدلاً من إعادة كتابة آلاف الأسطر، وسيقوم التطبيق تلقائياً بتركيب تعديلك على الكود الأصلي الكامل (الـ ${activeSourceCodeInfo.lineCount} سطر بالكامل) وإظهار الملف النهائي كاملاً 100% للمستخدم بدون حذف حرف واحد:\n` +
          `[[CODE_PATCH]]\n<<<SEARCH>>>\n(الأسطر الأصلية حرفياً كما هي في كود المستخدم مع 2-4 أسطر سياق فريدة)\n<<<REPLACE>>>\n(الأسطر بعد التعديل المطلوب فقط)\n<<<END_PATCH>>>\n` +
          `4. أما إذا طلب المستخدم مراجعة فقط فأجب بالتحليل مباشرة، وإذا أخرجت الملف كاملاً بنفسك فيجب إخراجه كاملاً 100% دون حذف أي سطر.`;
      } else if (isCodeTask) {
        codeReviewHint =
          "تنبيه برمجي صارم: المستخدم لصق كوداً برمجياً للمراجعة أو التعديل. أجب بالتحليل والكود الكامل المصحح فقط دون إطلاق أي وسم [[WORKSPACE_ACTION:...]]. يُمنع قص أو حذف أي سطر من الكود.";
      }

      const liveInstruction = isFromLive
        ? "أنت الآن في وضع محادثة صوتية حية (Karam Live). اسمك هو \"Karam AI\" (كرم إيه آي) فقط. تحدث بلهجة مصرية طبيعية صافية ومهذبة وقريبة جداً من الإنسان تماماً مثل Gemini Live (إلا إذا خاطبك المستخدم بالإنجليزية أو طلب الفصحى). اجعل ردودك سلسة ومختصرة وواضحة ومناسبة للاستماع المباشر بدون رموز أو قوائم معقدة."
        : "";
      const activeUserFirstName = this.getUserFirstName();
      const genderRoutingHint =
        "قاعدة مطابقة صوت المتحدث (إلزامية ومخفية): حلّل صيغة كلام المستخدم وسياقه واسمه" +
        (activeUserFirstName ? ` (الاسم المسجل: ${activeUserFirstName})` : "") +
        ". إذا كان المتحدث امرأة أو فتاة فابدأ ردك بالوسم المخفي [[VOICE:female]] ثم سطر جديد وخاطبها بصيغة المؤنث، وإذا كان المتحدث رجلاً أو شاباً فابدأ ردك بالوسم المخفي [[VOICE:male]] ثم سطر جديد وخاطبه بصيغة المذكر، وإذا كان الكلام محايداً تماماً ولم يتضح الجنس فابدأ بالوسم [[VOICE:keep]] ثم سطر جديد. لا تذكر هذا الوسم للمستخدم أبداً.";

      const finalSystemInstruction =
        [baseProfile, customPrompt, workspacePrompt, codeReviewHint, liveInstruction, genderRoutingHint]
          .filter(Boolean)
          .join("\n\n---\n") ||
        "أنت مساعد ذكاء اصطناعي ذكي ومفيد اسمك Karam AI (كرم إيه آي). أجب باللغة العربية بوضوح وتنظيم واحترافية.";

      const generationConfig = isCodeTask ? { maxOutputTokens: 65536 } : null;
      const reqTimeoutMs = isLargeCodeTask ? 150000 : 115000;

      if (isLargeCodeTask && typingNode) {
        this.setTypingStatus(
          typingNode,
          `جاري مراجعة كامل الكود (${activeSourceCodeInfo.lineCount.toLocaleString("en-US")} سطر) بدون أي قص...`
        );
      }

      const willAutoSpeak =
        !(this.isLiveActive && this.liveMuted) &&
        ((isFromLive && this.isLiveActive) || this.voiceEnabled);
      const preloadVoiceTarget = willAutoSpeak ? this.resolveGeminiVoiceTarget() : null;
      const reqExtraOptions =
        willAutoSpeak && !isLargeCodeTask && !userSentCode && preloadVoiceTarget
          ? {
              ttsPreload: {
                enabled: true,
                gender: preloadVoiceTarget.gender,
                voiceName: preloadVoiceTarget.voiceName,
                locked: this.voiceProfile !== "auto",
                maxChars: 90
              }
            }
          : null;

      const data = await this.requestModelWithFallback(
        activeModel,
        finalSystemInstruction,
        apiContents,
        reqTimeoutMs,
        generationConfig,
        reqExtraOptions
      );

      let modelRawOutput = (
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim() || "لم يتم استلام رد من النموذج."
      ).replace(/كرم\s+[إأا]يهاب/g, "Karam AI (كرم إيه آي)");

      let finishReason = data?.candidates?.[0]?.finishReason || "";
      let continueHops = 0;
      const maxContinueHops = isCodeTask ? 6 : 2;
      while (
        continueHops < maxContinueHops &&
        (finishReason === "MAX_TOKENS" || (isCodeTask && this.hasUnclosedCodeFence(modelRawOutput)))
      ) {
        continueHops++;
        this.setTypingStatus(
          typingNode,
          `جاري استكمال باقي الكود الكامل بدون قص (الجزء ${continueHops + 1})...`
        );
        const tailLines = modelRawOutput.split("\n").slice(-12).join("\n");
        const contContents = [
          ...apiContents,
          { role: "model", parts: [{ text: modelRawOutput.slice(-24000) }] },
          {
            role: "user",
            parts: [
              {
                text:
                  "توقّف ردّك قبل اكتماله بسبب الطول. أكمل مباشرةً من بعد آخر سطر حرفياً بدون أي مقدمات وبدون إعادة الأسطر السابقة وبدون قص حتى نهاية الملف وإغلاق كتلة الكود بـ ```.\n" +
                  `آخر الأسطر التي توقفت عندها:\n${tailLines}`
              }
            ]
          }
        ];
        try {
          const contData = await this.requestModelWithFallback(
            activeModel,
            finalSystemInstruction,
            contContents,
            reqTimeoutMs,
            { maxOutputTokens: 65536 }
          );
          const nextPiece = (
            contData?.candidates?.[0]?.content?.parts
              ?.map((p) => p.text || "")
              .join("") || ""
          ).replace(/\[\[\s*VOICE\s*:\s*(?:male|female|keep)\s*\]\]\s*/gi, "");
          if (!nextPiece.trim()) break;
          modelRawOutput = this.stitchContinuationText(modelRawOutput, nextPiece);
          finishReason = contData?.candidates?.[0]?.finishReason || "";
        } catch (_) {
          break;
        }
      }

      const voiceTagMatch = modelRawOutput.match(/\[\[\s*VOICE\s*:\s*(male|female|keep)\s*\]\]/i);
      if (voiceTagMatch) {
        const tagged = voiceTagMatch[1].toLowerCase();
        if ((tagged === "male" || tagged === "female") && !directInputGender) {
          this.setActiveSpeakerGender(tagged, "llm_context");
        }
      }
      let rawReplyText = modelRawOutput
        .replace(/\[\[\s*VOICE\s*:\s*(?:male|female|keep)\s*\]\]\s*/gi, "")
        .trim() || "لم يتم استلام رد من النموذج.";

      if (activeSourceCodeInfo?.code) {
        const patchResult = this.applyCodePatches(
          activeSourceCodeInfo.code,
          rawReplyText,
          activeSourceCodeInfo.lang
        );

        if (patchResult?.ok) {
          rawReplyText = patchResult.finalReply;
          session._lastSourceCode = {
            ...activeSourceCodeInfo,
            code: patchResult.patchedCode,
            lineCount: patchResult.afterLines
          };
        } else if (patchResult && !patchResult.ok) {
          this.setTypingStatus(typingNode, "جاري مطابقة أسطر التعديل بدقة مع الكود الأصلي الكامل...");
          try {
            const failInfo = patchResult.failedPatches
              .map((f) => `- باتش #${f.index} (${f.reason}): ${f.preview || ""}`)
              .join("\n");
            const repairContents = [
              ...apiContents,
              { role: "model", parts: [{ text: rawReplyText.slice(0, 12000) }] },
              {
                role: "user",
                parts: [
                  {
                    text:
                      `فشلت مطابقة جزء من <<<SEARCH>>> حرفياً مع الكود الأصلي:\n${failInfo}\n` +
                      "أعد إرسال كتل [[CODE_PATCH]] فقط بنسخ أسطر <<<SEARCH>>> حرفياً 100% من الكود الأصلي ثم <<<REPLACE>>> ثم <<<END_PATCH>>>."
                  }
                ]
              }
            ];
            const repData = await this.requestModelWithFallback(
              activeModel,
              finalSystemInstruction,
              repairContents,
              reqTimeoutMs,
              { maxOutputTokens: 65536 }
            );
            const repText = (
              repData?.candidates?.[0]?.content?.parts
                ?.map((p) => p.text || "")
                .join("") || ""
            ).replace(/\[\[\s*VOICE\s*:\s*(?:male|female|keep)\s*\]\]\s*/gi, "").trim();
            const repPatch = this.applyCodePatches(activeSourceCodeInfo.code, repText, activeSourceCodeInfo.lang);
            if (repPatch?.ok) {
              rawReplyText = repPatch.finalReply;
              session._lastSourceCode = {
                ...activeSourceCodeInfo,
                code: repPatch.patchedCode,
                lineCount: repPatch.afterLines
              };
            }
          } catch (_) {}
        } else {
          const truncCheck = this.detectLazyCodeTruncation(activeSourceCodeInfo.code, rawReplyText, text);
          if (truncCheck.truncated) {
            this.setTypingStatus(
              typingNode,
              `تم رصد اختصار في الرد — جاري استرجاع كامل الكود (${activeSourceCodeInfo.lineCount.toLocaleString("en-US")} سطر) بدون أي قص...`
            );
            try {
              const antiTruncContents = [
                ...apiContents,
                { role: "model", parts: [{ text: rawReplyText.slice(0, 12000) }] },
                {
                  role: "user",
                  parts: [
                    {
                      text:
                        `تنبيه مهم: ردك السابق اختصر أو حذف جزءاً من الكود الأصلي (${activeSourceCodeInfo.lineCount} سطر). ممنوع تماماً حذف أو قص أي سطر!\n` +
                        "أرسل التعديلات المطلوبة فقط بصيغة [[CODE_PATCH]] الدقيقة:\n" +
                        "[[CODE_PATCH]]\n<<<SEARCH>>>\n(الأسطر الأصلية حرفياً من الكود)\n<<<REPLACE>>>\n(الأسطر المعدلة)\n<<<END_PATCH>>>"
                    }
                  ]
                }
              ];
              const fixedData = await this.requestModelWithFallback(
                activeModel,
                finalSystemInstruction,
                antiTruncContents,
                reqTimeoutMs,
                { maxOutputTokens: 65536 }
              );
              const fixedRaw = (
                fixedData?.candidates?.[0]?.content?.parts
                  ?.map((p) => p.text || "")
                  .join("") || ""
              ).replace(/\[\[\s*VOICE\s*:\s*(?:male|female|keep)\s*\]\]\s*/gi, "").trim();
              const fixedPatch = this.applyCodePatches(activeSourceCodeInfo.code, fixedRaw, activeSourceCodeInfo.lang);
              if (fixedPatch?.ok) {
                rawReplyText = fixedPatch.finalReply;
                session._lastSourceCode = {
                  ...activeSourceCodeInfo,
                  code: fixedPatch.patchedCode,
                  lineCount: fixedPatch.afterLines
                };
              }
            } catch (_) {}
          } else {
            const returnedCode = this.extractPrimarySourceCode(rawReplyText, null);
            if (returnedCode && returnedCode.lineCount >= Math.floor(activeSourceCodeInfo.lineCount * 0.7)) {
              session._lastSourceCode = returnedCode;
            }
          }
        }
      }

      let replyText = await this.processWorkspaceDirectives(rawReplyText, userSentCode);
      if (liveSearchSourcesBlock && !isFromLive) {
        replyText += liveSearchSourcesBlock;
      }

      const prewarmedVoice = willAutoSpeak
        ? await this.prewarmReplyVoice(replyText, data?.inlineTts || null, typingNode, isFromLive)
        : null;

      typingNode?.remove();
      typingNode = null;

      session.messages.push({ role: "model", text: replyText });
      session.updatedAtLocal = new Date().toISOString();
      this.saveLocalChats();

      this.renderMessageBubble("model", replyText);

      if (window.KaramFirebase?.isLoggedIn?.()) {
        window.KaramFirebase.saveChatSession(session).catch(() => {});
      }

      if (isFromLive && this.isLiveActive) {
        this.isBusy = false;
        this.setBusyState(false);
        const modelCap = document.getElementById("live-model-transcript");
        if (modelCap) modelCap.textContent = replyText;
        this.syncLiveCaptionsVisibility();
        this.speakArabic(
          replyText,
          true,
          () => {
            if (this.isLiveActive && !this.liveMicPaused) {
              this.scheduleLiveRestart(220);
            }
          },
          prewarmedVoice
        );
      } else {
        this.speakArabic(replyText, false, null, prewarmedVoice);
      }
    } catch (err) {
      typingNode?.remove();
      this.isBusy = false;
      this.setBusyState(false);
      let reason = err?.message || "حدث خطأ غير متوقع.";
      if (err?.name === "AbortError") {
        reason = "انتهت مهلة الاتصال (115 ثانية)، تأكد من سرعة الإنترنت وأعد المحاولة.";
      } else if (reason === "Failed to fetch") {
        reason = "تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت وأعد المحاولة.";
      }
      this.renderErrorBubble(`تعذر الحصول على رد: ${reason}`);

      if (isFromLive && this.isLiveActive) {
        this.updateLiveState("paused", reason);
        if (!this.liveMicPaused) {
          this.scheduleLiveRestart(1200);
        }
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
        tag.innerHTML = `${KARAM_SVG_ICONS.paperclip} <span>${this.escapeHtml(attachmentName)}</span>`;
        bubble.appendChild(tag);
      }

      if (text) {
        if (this.looksLikeSourceCode(text)) {
          const preEl = document.createElement("pre");
          preEl.className = "user-code-preview";
          preEl.setAttribute("dir", "ltr");
          preEl.textContent = text;
          bubble.appendChild(preEl);
        } else {
          const textNode = document.createElement("div");
          textNode.textContent = text;
          bubble.appendChild(textNode);
        }
      }

      row.appendChild(bubble);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "model-msg-container";

      const avatar = document.createElement("div");
      avatar.className = "model-avatar";
      avatar.innerHTML = KARAM_SVG_ICONS.star;

      const body = document.createElement("div");
      body.className = "model-content-body";
      body.innerHTML = this.formatRichText(text);

      body.querySelectorAll(".storyboard-video-host[data-payload]").forEach((hostEl) => {
        this.compileStoryboardToRealVideo(hostEl);
      });

      body.querySelectorAll(".copy-code-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const codeText = btn.closest(".code-block-wrapper")?.querySelector("code")?.textContent || "";
          let copied = false;
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(codeText);
              copied = true;
            }
          } catch (_) {}
          if (!copied) {
            try {
              const ta = document.createElement("textarea");
              ta.value = codeText;
              ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;left:-9999px;";
              document.body.appendChild(ta);
              ta.select();
              document.execCommand("copy");
              ta.remove();
            } catch (_) {}
          }
          btn.innerHTML = `${KARAM_SVG_ICONS.check} تم النسخ`;
          setTimeout(() => {
            btn.innerHTML = `${KARAM_SVG_ICONS.copy} نسخ`;
          }, 1500);
        });
      });

      const actions = document.createElement("div");
      actions.className = "model-msg-actions";

      const speakBtn = document.createElement("button");
      speakBtn.type = "button";
      speakBtn.className = "msg-mini-btn";
      speakBtn.innerHTML = `${KARAM_SVG_ICONS.volumeOn} استماع`;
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
      copyBtn.innerHTML = `${KARAM_SVG_ICONS.copy} نسخ الرد`;
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(text);
        copyBtn.innerHTML = `${KARAM_SVG_ICONS.check} نُسخ`;
        setTimeout(() => {
          copyBtn.innerHTML = `${KARAM_SVG_ICONS.copy} نسخ الرد`;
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
    if (role === "model") {
      requestAnimationFrame(() => {
        const lastModelMsg = document.querySelector(".msg-row.model:last-child");
        if (lastModelMsg) {
          lastModelMsg.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    } else {
      this.scrollToBottom();
    }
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

  // ================= الحفظ والتحميل الفعلي للصور والفيديو (يدعم شبرامنت لايف + Android Capacitor + المتصفح) =================
  async saveMediaFile(dataUrlOrBlob, fileName) {
    try {
      let dataUrl = "";
      let blob = null;
      const isRemoteUrl = typeof dataUrlOrBlob === "string" && /^https?:\/\//i.test(dataUrlOrBlob.trim());
      const guessedMime = /\.mp4$/i.test(fileName)
        ? "video/mp4"
        : /\.webm$/i.test(fileName)
          ? "video/webm"
          : /\.png$/i.test(fileName)
            ? "image/png"
            : /\.webp$/i.test(fileName)
              ? "image/webp"
              : "image/jpeg";

      // 1) داخل تطبيق شبرامنت لايف: استخدام جسر الحفظ المباشر في المعرض (MediaStore)
      if (isRemoteUrl && window.ShabramantKaramMedia?.saveUrl) {
        await window.ShabramantKaramMedia.saveUrl(dataUrlOrBlob.trim(), fileName, guessedMime);
        return true;
      }

      if (dataUrlOrBlob instanceof Blob) {
        blob = dataUrlOrBlob;
        dataUrl = await this.blobToDataUrl(blob);
      } else if (isRemoteUrl) {
        try {
          const resp = await fetch(dataUrlOrBlob.trim());
          blob = await resp.blob();
          dataUrl = await this.blobToDataUrl(blob);
        } catch (_) {
          window.open(dataUrlOrBlob.trim(), "_blank", "noopener,noreferrer");
          return true;
        }
      } else {
        dataUrl = String(dataUrlOrBlob || "");
      }

      if (!dataUrl) return false;

      if (window.ShabramantKaramMedia?.saveBase64) {
        const mimeMatch = dataUrl.match(/^data:([^;]+);/i);
        const finalMime = (mimeMatch && mimeMatch[1]) || blob?.type || guessedMime;
        await window.ShabramantKaramMedia.saveBase64(fileName, finalMime, dataUrl);
        return true;
      }

      // 2) داخل تطبيق Karam AI المستقل (Capacitor)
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
            if (!/cancel/i.test(String(shareErr?.message || ""))) {
              throw shareErr;
            }
          }
          return true;
        }
        return true;
      }

      // 3) متصفح الويب
      if (!blob) {
        const parts = dataUrl.split(",");
        const mime = (parts[0].match(/:(.*?);/) || [])[1] || guessedMime;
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
      return true;
    } catch (err) {
      this.renderErrorBubble(`تعذر حفظ الملف: ${err?.message || "حدث خطأ غير متوقع"}`);
      return false;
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

    let ok = false;
    try {
      const ext = /image\/png/i.test(targetImg.src) ? "png" : (/image\/webp/i.test(targetImg.src) ? "webp" : "jpg");
      ok = await this.saveMediaFile(targetImg.src, `karam-ai-${Date.now()}.${ext}`);
    } finally {
      btn.disabled = false;
      if (ok) {
        btn.innerHTML = `${KARAM_SVG_ICONS.check} تم الحفظ في المعرض`;
        setTimeout(() => {
          btn.innerHTML = oldHtml;
        }, 2200);
      } else {
        btn.innerHTML = oldHtml;
      }
    }
  }

  async downloadBubbleVideo(videoUrl, btn) {
    if (!videoUrl) return;
    const oldHtml = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> جاري الحفظ...';
    }
    let ok = false;
    try {
      if (window.ShabramantKaramMedia?.saveUrl && /^https?:\/\//i.test(videoUrl)) {
        ok = await this.saveMediaFile(videoUrl, `karam-ai-video-${Date.now()}.mp4`);
      } else {
        const res = await fetch(videoUrl);
        const blob = await res.blob();
        const ext = (blob.type || "").toLowerCase().includes("webm") ? "webm" : "mp4";
        ok = await this.saveMediaFile(blob, `karam-ai-video-${Date.now()}.${ext}`);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        if (ok) {
          btn.innerHTML = `${KARAM_SVG_ICONS.check} تم الحفظ في المعرض`;
          setTimeout(() => {
            btn.innerHTML = oldHtml;
          }, 2200);
        } else {
          btn.innerHTML = oldHtml;
        }
      }
    }
  }

  renderTypingIndicator() {
    const container = document.getElementById("chat-messages");
    if (!container) return null;
    const row = document.createElement("div");
    row.className = "msg-row model";
    row.innerHTML = `
      <div class="model-msg-container">
        <div class="model-avatar">${KARAM_SVG_ICONS.star}</div>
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
      .replace(/>/g, "&gt;");
  }

  // ================= تحويل المشاهد إلى ملف فيديو حقيقي قابل للتشغيل والتحميل =================
  renderStoryboardHtml(encodedPayload) {
    return `
      <div class="storyboard-video-host" data-payload="${encodedPayload}" style="border:1px solid rgba(56,189,248,0.35);border-radius:14px;padding:12px;background:rgba(15,23,42,0.65);margin-top:6px;">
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
    canvas.style.cssText = "position:fixed;left:-9999px;top:0;width:854px;height:480px;opacity:0;pointer-events:none;";
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const mimeCandidates = [
      "video/mp4;codecs=avc1.42E01E",
      "video/mp4;codecs=h264",
      "video/mp4",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm"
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

      const finalMime = recorder.mimeType || selectedMime || "video/mp4";
      const ext = finalMime.toLowerCase().includes("mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size < 1000) {
        this.renderInteractiveVideoFallback(hostEl, readyScenes, safeTitle, fullNarration);
        return;
      }

      const videoUrl = URL.createObjectURL(blob);

      hostEl.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong style="color:#38bdf8;font-size:0.96rem;">🎬 ${safeTitle}</strong>
          <span style="font-size:0.75rem;color:#94a3b8;background:rgba(56,189,248,0.12);padding:2px 8px;border-radius:99px;">فيديو AI (${readyScenes.length} مشاهد • ${ext.toUpperCase()})</span>
        </div>
        <video controls playsinline autoplay muted loop src="${videoUrl}" style="width:100%;border-radius:10px;background:#000;display:block;max-height:360px;"></video>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
          <button type="button" class="msg-mini-btn vid-dl-btn">
            <i class="fa-solid fa-download"></i> تحميل الفيديو (${ext.toUpperCase()})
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
      const lastModelMsg = document.querySelector(".msg-row.model:last-child");
      if (lastModelMsg) {
        lastModelMsg.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        this.scrollToBottom();
      }
    };

    const renderSceneFrame = (elapsed) => {
      const sceneIdx = Math.min(readyScenes.length - 1, Math.floor(elapsed / sceneDurationMs));
      const sceneProgress = (elapsed % sceneDurationMs) / sceneDurationMs;
      const sc = readyScenes[sceneIdx];

      ctx.fillStyle = "#090d16";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const zoom = 1.0 + sceneProgress * 0.12;
      const panX = (sceneIdx % 2 === 0 ? -1 : 1) * sceneProgress * 18;
      const drawW = canvas.width * zoom;
      const drawH = canvas.height * zoom;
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

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.requestFrame === "function") {
        track.requestFrame();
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
    }, totalDurationMs + 2500);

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

    const lastModelMsg = document.querySelector(".msg-row.model:last-child");
    if (lastModelMsg) {
      lastModelMsg.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      this.scrollToBottom();
    }
  }

  formatRichText(raw) {
    const codeBlocks = [];
    const lines = this.escapeHtml(raw).split(/\r?\n/);
    const rebuiltLines = [];
    let inFence = false;
    let fenceLang = "";
    let fenceBuf = [];

    for (const line of lines) {
      const openMatch = !inFence && line.match(/^\s*```([a-zA-Z0-9_-]*)\s*$/);
      if (openMatch) {
        inFence = true;
        fenceLang = openMatch[1] || "code";
        fenceBuf = [];
        continue;
      }

      if (inFence && /^\s*```\s*$/.test(line)) {
        const idx = codeBlocks.length;
        const lineTotal = fenceBuf.length;
        const lineTag = lineTotal >= 20 ? ` • ${lineTotal.toLocaleString("en-US")} سطر` : "";
        codeBlocks.push(`
          <div class="code-block-wrapper" dir="ltr" style="direction:ltr;text-align:left;">
            <div class="code-block-header">
              <span>${fenceLang}${lineTag}</span>
              <button type="button" class="copy-code-btn"><i class="fa-regular fa-copy"></i> نسخ</button>
            </div>
            <pre dir="ltr" style="direction:ltr;text-align:left;overflow:auto;max-height:70vh;"><code dir="ltr">${fenceBuf.join("\n")}</code></pre>
          </div>
        `);
        rebuiltLines.push(`__CODE_BLOCK_${idx}__`);
        inFence = false;
        fenceLang = "";
        fenceBuf = [];
        continue;
      }

      if (inFence) {
        fenceBuf.push(line);
      } else {
        rebuiltLines.push(line);
      }
    }

    if (inFence) {
      const idx = codeBlocks.length;
      const lineTotal = fenceBuf.length;
      const lineTag = lineTotal >= 20 ? ` • ${lineTotal.toLocaleString("en-US")} سطر` : "";
      codeBlocks.push(`
        <div class="code-block-wrapper" dir="ltr" style="direction:ltr;text-align:left;">
          <div class="code-block-header">
            <span>${fenceLang || "code"}${lineTag}</span>
            <button type="button" class="copy-code-btn"><i class="fa-regular fa-copy"></i> نسخ</button>
          </div>
          <pre dir="ltr" style="direction:ltr;text-align:left;overflow:auto;max-height:70vh;"><code dir="ltr">${fenceBuf.join("\n")}</code></pre>
        </div>
      `);
      rebuiltLines.push(`__CODE_BLOCK_${idx}__`);
    }

    let processed = rebuiltLines.join("\n");

    processed = processed
      .replace(/\[\[STORYBOARD_VIDEO:([^\]]+)\]\]/g, (_, encoded) => this.renderStoryboardHtml(encoded))
      .replace(/\[\[EDITED_VIDEO:([^\]]+)\]\]/g, (_, encoded) => {
        try {
          const info = JSON.parse(decodeURIComponent(encoded));
          const safeTitle = this.escapeHtml(info.title || "فيديو بالذكاء الاصطناعي");
          const safeUrl = String(info.videoUrl || "").replace(/"/g, "&quot;");
          return `
            <div style="border:1px solid rgba(56,189,248,0.35);border-radius:14px;padding:10px;background:rgba(15,23,42,0.7);margin-top:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong style="color:#38bdf8;font-size:0.94rem;">🎬 ${safeTitle}</strong>
                <span style="font-size:0.74rem;color:#94a3b8;">${this.escapeHtml(info.provider || "Cloudflare + HF")}</span>
              </div>
              <video controls playsinline autoplay muted loop src="${safeUrl}" onerror="this.parentElement.innerHTML='🎬 <em>انتهت صلاحية الجلسة المؤقتة لهذا الفيديو.</em>'" style="width:100%;border-radius:10px;background:#000;display:block;max-height:360px;"></video>
              <div style="margin-top:8px;">
                <button type="button" class="msg-mini-btn" onclick="window.KaramAI?.downloadBubbleVideo('${safeUrl}', this)">
                  <i class="fa-solid fa-download"></i> تحميل الفيديو (MP4)
                </button>
              </div>
            </div>
          `;
        } catch (_) {
          return "";
        }
      })
      .replace(
        /\[\[AI_IMAGE_DOWNLOAD(?::data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)?\]\]/g,
        '<div style="margin-top:6px;"><button type="button" class="msg-mini-btn ai-dl-btn" onclick="window.KaramAI?.downloadBubbleImage(this)"><i class="fa-solid fa-download"></i> تحميل الصورة بجودة كاملة</button></div>'
      )
      .replace(/`([^`]+)`/g, '<code class="inline-code" dir="ltr">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(
        /!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/g,
        '<img class="chat-media-img" src="$2" alt="$1" loading="lazy" onclick="window.KaramAI?.openLightbox(this.src)" onerror="this.style.display=\'none\'">'
      )
      .replace(
        /\[video\]\((?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[^\s)]*)\)/gi,
        '<div class="chat-video-box"><iframe src="https://www.youtube.com/embed/$1" title="YouTube video" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe></div>'
      )
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;text-decoration:underline;font-weight:600;">$1</a>'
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
          const fullUrl = this.resizeImageToDataUrl(img, 1280, 0.82);
          const fullBase64 = fullUrl.split(",")[1] || "";
          const previewUrl = this.resizeImageToDataUrl(img, 480, 0.68);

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
    } else if (file.type.startsWith("video/")) {
      const videoObjUrl = URL.createObjectURL(file);
      this.pendingAttachment = {
        type: "video",
        name: file.name || `video_${Date.now()}.mp4`,
        mimeType: file.type,
        data: "",
        previewUrl: videoObjUrl
      };
      this.showAttachmentPreview(this.pendingAttachment.name, "");
    } else {
      reader.onload = () => {
        const content = String(reader.result || "").slice(0, 600000);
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
    ["file-input", "image-input", "video-input", "camera-input"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
  }

  // ================= وضع Karam Live (صوت + كاميرا حية — تصميم Gemini بدون نقرات) =================
  clearLiveTimers() {
    if (this.liveSilenceTimer) {
      clearTimeout(this.liveSilenceTimer);
      this.liveSilenceTimer = null;
    }
    if (this._liveRestartTimer) {
      clearTimeout(this._liveRestartTimer);
      this._liveRestartTimer = null;
    }
    if (this._liveRmsDecayTimer) {
      clearTimeout(this._liveRmsDecayTimer);
      this._liveRmsDecayTimer = null;
    }
  }

  setLiveRmsLevel(level = 0) {
    const overlay = document.getElementById("live-overlay");
    if (!overlay) return;
    const clamped = Math.max(0, Math.min(1, Number(level) || 0));
    overlay.style.setProperty("--live-rms", clamped.toFixed(2));
    if (this._liveRmsDecayTimer) {
      clearTimeout(this._liveRmsDecayTimer);
      this._liveRmsDecayTimer = null;
    }
    if (clamped > 0.02) {
      this._liveRmsDecayTimer = setTimeout(() => {
        overlay.style.setProperty("--live-rms", "0");
      }, 240);
    }
  }

  syncLiveCaptionsVisibility() {
    const box = document.getElementById("live-caption-box");
    const userCap = document.getElementById("live-user-transcript");
    const modelCap = document.getElementById("live-model-transcript");
    if (!box) return;
    const hasText = Boolean((userCap?.textContent || "").trim() || (modelCap?.textContent || "").trim());
    box.classList.toggle("is-empty", !hasText || !this.liveShowCaptions);
  }

  async openLiveMode() {
    this.stopSpeaking();
    this.closeAttachPopover();
    this.clearLiveTimers();
    this._liveSessionToken++;
    this._liveSilentCycles = 0;
    this._lastSttError = "";
    this._liveInterimText = "";
    this.isLiveActive = true;
    this.clearLiveAttachment();

    const overlay = document.getElementById("live-overlay");
    if (overlay) {
      overlay.style.display = "flex";
      overlay.style.setProperty("--live-rms", "0");
    }

    const userCap = document.getElementById("live-user-transcript");
    const modelCap = document.getElementById("live-model-transcript");
    const textInput = document.getElementById("live-text-input");
    if (userCap) userCap.textContent = "";
    if (modelCap) modelCap.textContent = "";
    if (textInput) textInput.value = "";
    this.syncLiveCaptionsVisibility();

    if (!this.recognition) {
      this.liveMicPaused = true;
      this.updateLiveMicButton();
      this.updateLiveState("paused", this.getLiveGreetingText());
      return;
    }

    this.liveMicPaused = false;
    this.updateLiveMicButton();
    this.updateLiveState("listening", this.getLiveGreetingText());
    this.scheduleLiveRestart(180);
  }

  closeLiveMode() {
    this.isLiveActive = false;
    this.liveMicPaused = false;
    this._liveSessionToken++;
    this._liveSilentCycles = 0;
    this._liveInterimText = "";
    this.clearLiveTimers();
    this.setLiveRmsLevel(0);
    this.clearLiveAttachment();
    this.stopSpeaking();
    this.stopLiveCamera();

    try {
      if (typeof this.recognition?.abort === "function") {
        this.recognition.abort();
      } else {
        this.recognition?.stop();
      }
    } catch (_) {}
    this.isListening = false;

    const overlay = document.getElementById("live-overlay");
    if (overlay) overlay.style.display = "none";
  }

  updateLiveState(mode, statusMsg) {
    const overlay = document.getElementById("live-overlay");
    const orb = document.getElementById("live-orb");
    const statusEl = document.getElementById("live-status-text");
    const actionPill = document.getElementById("live-action-pill");
    const actionLabel = document.getElementById("live-action-label");
    const textInput = document.getElementById("live-text-input");

    if (overlay) {
      overlay.classList.remove("state-listening", "state-thinking", "state-speaking", "state-paused");
      overlay.classList.add(`state-${mode}`);
    }
    if (orb) {
      orb.classList.remove("listening", "thinking", "speaking", "paused");
      orb.classList.add(mode);
    }
    if (statusEl && statusMsg) {
      statusEl.textContent = statusMsg;
    }

    const hasDraftText = Boolean((textInput?.value || "").trim());
    const hasSpokenDraft = Boolean((this.sttConfirmed || "").trim());
    if (actionPill && actionLabel) {
      if (mode === "speaking") {
        actionLabel.textContent = "قاطِع";
        actionPill.classList.add("visible");
      } else if (mode === "thinking") {
        actionLabel.textContent = "يفكر...";
        actionPill.classList.add("visible");
      } else if (hasDraftText || hasSpokenDraft || this.livePendingAttachment) {
        actionLabel.textContent = "إرسال";
        actionPill.classList.add("visible");
      } else {
        actionLabel.textContent = "";
        actionPill.classList.remove("visible");
      }
    }
  }

  updateLiveMicButton() {
    const btn = document.getElementById("live-mic-btn");
    if (!btn) return;
    btn.classList.toggle("active", !this.liveMicPaused);
    btn.classList.toggle("muted", this.liveMicPaused);
    btn.innerHTML = this.liveMicPaused ? KARAM_SVG_ICONS.micOff : KARAM_SVG_ICONS.micOn;
  }

  scheduleLiveRestart(delayMs = 450) {
    if (this._liveRestartTimer) {
      clearTimeout(this._liveRestartTimer);
      this._liveRestartTimer = null;
    }
    if (!this.isLiveActive || this.liveMicPaused || this.isBusy || this.isSpeaking || this.isListening || !this.recognition) {
      return;
    }
    const token = this._liveSessionToken;
    this._liveRestartTimer = setTimeout(() => {
      this._liveRestartTimer = null;
      if (token !== this._liveSessionToken) return;
      this.startLiveListening();
    }, delayMs);
  }

  pauseLiveMic(statusMsg = "") {
    this.liveMicPaused = true;
    this._liveSilentCycles = 0;
    this._liveInterimText = "";
    this.clearLiveTimers();
    this.setLiveRmsLevel(0);
    try {
      if (typeof this.recognition?.abort === "function") {
        this.recognition.abort();
      } else {
        this.recognition?.stop();
      }
    } catch (_) {}
    this.isListening = false;
    this.updateLiveMicButton();
    this.updateLiveState("paused", statusMsg || this.getLiveGreetingText());
  }

  resumeLiveMic() {
    if (!this.recognition) {
      this.updateLiveState("paused", "التعرف الصوتي غير مدعوم هنا، اكتب سؤالك بالأسفل.");
      document.getElementById("live-text-input")?.focus();
      return;
    }
    this.stopSpeaking();
    this.liveMicPaused = false;
    this._liveSilentCycles = 0;
    this._lastSttError = "";
    this.sttConfirmed = "";
    this._liveInterimText = "";
    this.updateLiveMicButton();
    document.getElementById("live-text-input")?.blur();
    this.updateLiveState("listening", "أستمع إليك الآن...");
    this.scheduleLiveRestart(140);
  }

  handleLiveBargeIn() {
    if (!this.isLiveActive || this.liveMicPaused || this.isBusy || this.isListening || !this.recognition) {
      return;
    }
    this.stopSpeaking();
    this.clearLiveTimers();
    this._liveSilentCycles = 0;
    this._lastSttError = "";
    this.sttConfirmed = "";
    this._liveInterimText = "";
    this.updateLiveMicButton();
    this.updateLiveState("listening", "تفضل، أستمع إليك...");
    this.scheduleLiveRestart(170);
  }

  startLiveListening() {
    if (!this.isLiveActive || this.liveMicPaused || this.isBusy || this.isSpeaking || this.isListening || !this.recognition) {
      return;
    }
    if (this._liveRestartTimer) {
      clearTimeout(this._liveRestartTimer);
      this._liveRestartTimer = null;
    }
    this.sttPrefix = "";
    this.sttConfirmed = "";
    this._liveInterimText = "";
    this._lastSttError = "";
    this.isListening = true;

    const hasCaption = Boolean((document.getElementById("live-model-transcript")?.textContent || "").trim());
    const listenPrompt = this.liveCameraStream
      ? "الكاميرا نشطة، اسألني عما تراه..."
      : hasCaption
        ? "أستمع إليك الآن..."
        : this.getLiveGreetingText();
    this.updateLiveState("listening", listenPrompt);

    try {
      this.recognition.start();
    } catch (_) {
      this.isListening = false;
    }
  }

  attachLiveImage(file) {
    if (!file || !file.type?.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const fullUrl = this.resizeImageToDataUrl(img, 1280, 0.82);
        const previewUrl = this.resizeImageToDataUrl(img, 360, 0.72);
        this.livePendingAttachment = {
          type: "image",
          name: file.name || `live_photo_${Date.now()}.jpg`,
          mimeType: "image/jpeg",
          data: fullUrl.split(",")[1] || "",
          previewUrl
        };
        const chip = document.getElementById("live-attach-chip");
        const thumb = document.getElementById("live-attach-thumb");
        if (thumb) thumb.src = previewUrl;
        if (chip) chip.style.display = "inline-flex";
        this.updateLiveState(this.liveMicPaused ? "paused" : "listening", "الصورة جاهزة، تحدث أو اكتب سؤالك عنها...");
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  }

  clearLiveAttachment() {
    this.livePendingAttachment = null;
    const chip = document.getElementById("live-attach-chip");
    const thumb = document.getElementById("live-attach-thumb");
    const fileInput = document.getElementById("live-image-input");
    if (chip) chip.style.display = "none";
    if (thumb) thumb.src = "";
    if (fileInput) fileInput.value = "";
  }

  sendLiveTextMessage() {
    const textInput = document.getElementById("live-text-input");
    const typed = (textInput?.value || "").trim();
    if (!typed && !this.livePendingAttachment && !this.liveCameraStream) return;
    if (this.isBusy) return;

    this.clearLiveTimers();
    this._liveInterimText = "";
    try {
      if (typeof this.recognition?.abort === "function") this.recognition.abort();
      else this.recognition?.stop();
    } catch (_) {}
    this.isListening = false;

    if (textInput) textInput.value = "";
    const userCap = document.getElementById("live-user-transcript");
    if (userCap) userCap.textContent = typed || "تحليل الصورة المرفقة";
    this.syncLiveCaptionsVisibility();

    let liveAttachment = this.livePendingAttachment || null;
    if (!liveAttachment && this.liveCameraStream) {
      liveAttachment = this.captureLiveVideoFrame();
    }
    this.clearLiveAttachment();

    this._liveSilentCycles = 0;
    this.sendMessage(typed, { fromLive: true, liveAttachment });
  }

  commitLiveTurn() {
    this.clearLiveTimers();
    const textInput = document.getElementById("live-text-input");
    const typedText = (textInput?.value || "").trim();
    const userCap = document.getElementById("live-user-transcript");
    const spokenText = (typedText || this.sttConfirmed || this._liveInterimText || userCap?.textContent || "").trim();

    if (textInput && typedText) textInput.value = "";

    try {
      if (typeof this.recognition?.abort === "function") this.recognition.abort();
      else this.recognition?.stop();
    } catch (_) {}
    this.isListening = false;

    let liveAttachment = this.livePendingAttachment || null;
    if (!liveAttachment && this.liveCameraStream) {
      liveAttachment = this.captureLiveVideoFrame();
    }

    if (!spokenText && !liveAttachment) {
      if (this.isLiveActive && !this.liveMicPaused) {
        this.scheduleLiveRestart(350);
      }
      return;
    }

    this.sttConfirmed = "";
    this._liveInterimText = "";
    this._liveSilentCycles = 0;
    this.clearLiveAttachment();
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
      this.updateLiveState(this.liveMicPaused ? "paused" : "listening", "الكاميرا غير مدعومة في هذا المتصفح.");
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

      this.updateLiveState(this.liveMicPaused ? "paused" : "listening", "الكاميرا جاهزة، اسألني عما تراه...");
    } catch (_) {
      this.updateLiveState(this.liveMicPaused ? "paused" : "listening", "تعذر الوصول للكاميرا، تأكد من منح الإذن.");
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

  // ================= أصوات Gemini الحقيقية (شاب Puck / أنثى Aoede — بدون صوت الجهاز نهائياً) =================
  initGeminiVoiceSystem() {
    this.detectedSpeakerGender = this.resolveInitialSpeakerGender();
    if (typeof window !== "undefined") {
      window.__karamActiveVoiceGender = this.detectedSpeakerGender;
      if (!this._speakerGenderListenerBound) {
        this._speakerGenderListenerBound = true;
        window.addEventListener("karamSpeakerGender", (ev) => {
          const g = String(ev?.detail?.gender || "").toLowerCase().trim();
          if (g === "female" || g === "male") {
            this._lastPitchGender = g;
            this._lastPitchTs = Date.now();
            this.setActiveSpeakerGender(g, "acoustic_pitch");
          }
        });
      }
      if (!this._audioUnlockBound) {
        this._audioUnlockBound = true;
        const onGesture = () => this.unlockStudioAudio();
        window.addEventListener("pointerdown", onGesture, { passive: true, once: true });
        window.addEventListener("touchstart", onGesture, { passive: true, once: true });
        window.addEventListener("keydown", onGesture, { passive: true, once: true });
      }
    }
  }

  unlockStudioAudio() {
    if (this._studioAudioUnlocked || this.isSpeaking || typeof Audio === "undefined") return;
    try {
      if (!this._studioAudioEl) {
        const el = new Audio();
        el.preload = "auto";
        el.playsInline = true;
        this._studioAudioEl = el;
      }
      const el = this._studioAudioEl;
      el.muted = true;
      el.src = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
      const playRes = el.play();
      if (playRes && typeof playRes.then === "function") {
        playRes
          .then(() => {
            try {
              el.pause();
              el.currentTime = 0;
              el.muted = false;
            } catch (_) {}
            this._studioAudioUnlocked = true;
          })
          .catch(() => {
            try { el.muted = false; } catch (_) {}
          });
      } else {
        el.muted = false;
        this._studioAudioUnlocked = true;
      }
    } catch (_) {}
  }

  detectGenderFromName(fullName) {
    const clean = String(fullName || "")
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي");
    if (!clean) return "";
    const first = clean.split(/[\s._-]+/)[0] || "";
    if (!first) return "";

    const femaleNames = new Set([
      "ساره", "مريم", "فاطمه", "عايشه", "عائشه", "نورهان", "نورين", "نيره", "ندى", "ندي",
      "نهي", "نهال", "نيفين", "ناهد", "نجلاء", "نجوي", "نرمين", "نسرين", "نشوي", "نعمه",
      "هبه", "هند", "هدي", "هدير", "هاجر", "هاله", "هناء", "هويدا", "حبيبه", "حنين",
      "حنان", "حسناء", "خديجه", "خلود", "دعاء", "داليا", "دينا", "دنيا", "رانيا", "رنا",
      "رحمه", "رحاب", "رضوي", "رشا", "ريم", "ريهام", "روان", "رقيه", "رغده", "زينب",
      "زهره", "سلمي", "سمر", "سميه", "سميره", "سماح", "سها", "سهام", "سحر", "سعاد",
      "سندس", "شروق", "شهد", "شيماء", "شيرين", "شذي", "صفاء", "صابرين", "ضحي", "علا",
      "عبير", "علياء", "عفاف", "غاده", "فاتن", "فرح", "فريده", "فيروز", "كريمه", "كوثر",
      "لينا", "ليلي", "لمياء", "لجين", "ملك", "منه", "مني", "منار", "مروه", "مي",
      "ميار", "مياده", "مها", "ماهيتاب", "ماجده", "مادونا", "مارينا", "مونيكا", "ياسمين",
      "يارا", "يسرا", "يمني", "اميره", "امنيه", "ايمان", "اسماء", "اسراء", "ايه", "الاء",
      "اروي", "امل", "امال", "انتصار", "ابتسام", "انجي", "بسنت", "بسمه", "تسنيم", "تقي",
      "جني", "جهاد", "جميله", "جومانه", "جودي", "سالي", "سوزان", "نانسي", "نوران", "وفاء",
      "ولاء", "وداد", "سناء", "سوسن", "سهير", "كريستين", "ميري", "ماري", "سيلينا", "نورا",
      "sara", "sarah", "mariam", "maryam", "fatma", "fatima", "aisha", "aya", "alaa", "asmaa",
      "esraa", "eman", "iman", "amira", "omnia", "nourhan", "nada", "noha", "nehal", "nesreen",
      "heba", "hend", "hoda", "hadeer", "hager", "hagar", "hala", "hanaa", "habiba", "haneen",
      "hanan", "kholoud", "doaa", "dalia", "dina", "donia", "rania", "rana", "rahma", "rehab",
      "radwa", "rasha", "reem", "reham", "rawan", "zeinab", "salma", "samar", "samira", "samah",
      "soha", "sahar", "sondos", "shorouk", "shahd", "shimaa", "shaimaa", "shereen", "safaa",
      "doha", "abeer", "aliaa", "ghada", "farah", "farida", "lina", "laila", "leila", "lamia",
      "malak", "menna", "mona", "manar", "marwa", "mai", "mayar", "maha", "marina", "yasmin",
      "yasmine", "yara", "yousra", "yomna", "basant", "basma", "tasneem", "jana", "joudy",
      "nancy", "noura", "wafaa", "walaa", "mari", "mary", "christine", "sally", "engy"
    ]);

    const maleNames = new Set([
      "كرم", "احمد", "محمد", "محمود", "علي", "عمر", "يوسف", "خالد", "طارق", "مصطفي",
      "حسن", "حسين", "ابراهيم", "اسماعيل", "اسلام", "كريم", "عمرو", "تامر", "وليد", "ياسر",
      "هشام", "ايمن", "سامح", "سامي", "شريف", "هاني", "رامي", "فادي", "مينا", "بيشوي",
      "جرجس", "كيرلس", "مايكل", "معتز", "باسم", "بسام", "اشرف", "علاء", "عماد", "عادل",
      "جمال", "كمال", "سعيد", "سعد", "ناصر", "مجدي", "نبيل", "نادر", "ماجد", "مازن",
      "مروان", "زياد", "ادهم", "سيف", "معاذ", "بلال", "انس", "حمزه", "مالك", "يحيي",
      "اياد", "تيم", "زين", "عبدالله", "عبدالرحمن", "عبدالعزيز", "عبدالحميد", "عبدالمجيد",
      "شعبان", "رمضان", "حسام", "حاتم", "وائل", "محسن", "صلاح", "فتحي", "حمدي", "عصام",
      "صبري", "سيد", "السيد", "رضا",
      "karam", "ahmed", "ahmad", "mohamed", "mohammed", "muhammad", "mahmoud", "ali", "omar",
      "youssef", "yusuf", "khaled", "khalid", "tarek", "tariq", "mostafa", "mustafa", "hassan",
      "hussein", "ibrahim", "islam", "karim", "kareem", "amr", "tamer", "waleed", "walid",
      "yasser", "hesham", "hisham", "ayman", "sameh", "sami", "sherif", "hany", "hani", "rami",
      "ramy", "fady", "mina", "michael", "moataz", "bassem", "ashraf", "alaa", "emad", "adel",
      "gamal", "jamal", "kamal", "saeed", "saad", "nasser", "magdy", "nabil", "nader", "maged",
      "mazen", "marwan", "ziad", "zeyad", "adham", "seif", "saif", "moaz", "bilal", "anas",
      "hamza", "malek", "yahia", "eyad", "abdallah", "abdullah", "abdelrahman", "hossam",
      "hatem", "wael", "salah", "fathy", "hamdy", "essam", "sayed", "reda"
    ]);

    if (femaleNames.has(first)) return "female";
    if (maleNames.has(first)) return "male";
    return "";
  }

  resolveInitialSpeakerGender() {
    const byName = this.detectGenderFromName(this.getUserFirstName());
    if (byName) return byName;
    try {
      const saved = localStorage.getItem("karam_auto_voice_gender");
      if (saved === "female" || saved === "male") return saved;
    } catch (_) {}
    return "male";
  }

  setActiveSpeakerGender(gender, source = "auto") {
    const normalized = String(gender || "").toLowerCase().trim() === "female" ? "female" : "male";
    this.detectedSpeakerGender = normalized;
    if (typeof window !== "undefined") {
      window.__karamActiveVoiceGender = normalized;
    }
    try {
      localStorage.setItem("karam_auto_voice_gender", normalized);
    } catch (_) {}
    return normalized;
  }

  detectGenderFromText(text) {
    const clean = String(text || "").trim();
    if (!clean) return "";

    // 1) طلب صريح لتغيير صوت النموذج (شاب / بنت / اسم صوت جميني محدد)
    if (/(?:بصوت\s+(?:الجيبا|ألجيبا|algieba)|صوت\s+(?:الجيبا|ألجيبا|algieba))/i.test(clean)) {
      this._explicitRequestedVoice = "Algieba";
      return "male";
    }
    if (/(?:بصوت\s+(?:شارون|charon)|صوت\s+(?:شارون|charon))/i.test(clean)) {
      this._explicitRequestedVoice = "Charon";
      return "male";
    }
    if (/(?:بصوت\s+(?:أوروس|اوروس|orus)|صوت\s+(?:أوروس|اوروس|orus))/i.test(clean)) {
      this._explicitRequestedVoice = "Orus";
      return "male";
    }
    if (/(?:بصوت\s+(?:بنت|انثي|أنثى|انثى|فتاة|ست|امرأة|امراة|واحدة|حريمي|أيودي|ايودي|أويدي|اويدي|اويد|أويد|كوري|aoede|kore)|صوت\s+(?:بنت|أنثى|انثى|فتاة|أيودي|ايودي|أويدي|اويدي|اويد|أويد|كوري|aoede|kore)|female\s+voice|girl\s+voice|woman\s+voice)/i.test(clean)) {
      this._explicitRequestedVoice = "Aoede";
      return "female";
    }
    if (/(?:بصوت\s+(?:راجل|رجل|شاب|ولد|ذكر|باك|puck|أشيرد|اشيرد|achird)|صوت\s+(?:راجل|رجل|شاب|ولد|ذكر|رجالي|شبابي|باك|puck)|male\s+voice|man\s+voice|boy\s+voice|puck\s+voice)/i.test(clean)) {
      this._explicitRequestedVoice = "Puck";
      return "male";
    }

    // 2) تصريح مباشر بالاسم داخل الجملة
    const introNameMatch = clean.match(/(?:(?:أنا|انا)\s+اسمي|اسمي|my\s+name\s+is|(?:^|[\s،,.!؟])(?:أنا|انا))\s+([\u0600-\u06FFa-zA-Z]{2,20})/i);
    if (introNameMatch) {
      const nameGender = this.detectGenderFromName(introNameMatch[1]);
      if (nameGender) return nameGender;
    }

    // 3) دلائل لغوية عربية ومصرية وإنجليزية واضحة
    const femaleRe = /(?:^|[\s،,.!؟])و?(?:أنا\s+بنت|انا\s+بنت|أنا\s+فتاة|انا\s+فتاة|أنا\s+ست|انا\s+ست|أنا\s+امرأة|انا\s+امراة|أنا\s+حامل|انا\s+حامل|أنا\s+أم|انا\s+ام|أنا\s+زوجة|انا\s+زوجة|أنا\s+طالبة|انا\s+طالبة|أنا\s+دكتورة|انا\s+دكتورة|أنا\s+مهندسة|انا\s+مهندسة|أنا\s+مدرسة|انا\s+مدرسة|أنا\s+شغالة|انا\s+شغالة|أنا\s+موظفة|انا\s+موظفة|عايزة|عاوزة|محتاجة|تعبانة|متضايقة|مضايقة|زعلانة|فرحانة|مبسوطة|خايفة|حاسة|شايفة|عارفة|فاهمة|متأكدة|متاكدة|مستعدة|رايحة|جاية|قاعدة|نايمة|صاحية|جعانة|عطشانة|مصدعة|مخنوقة|مكسوفة|متوترة|قلقانة|زهقانة|جوزي|خطيبي|حجاب|فستاني|مكياج|i\s+am\s+a\s+(?:girl|woman|female)|i'm\s+a\s+(?:girl|woman|female))(?=$|[\s،,.!؟])/i;
    const maleRe = /(?:^|[\s،,.!؟])و?(?:أنا\s+راجل|انا\s+راجل|أنا\s+رجل|انا\s+رجل|أنا\s+ولد|انا\s+ولد|أنا\s+شاب|انا\s+شاب|أنا\s+أب|انا\s+اب|أنا\s+زوج|انا\s+زوج|أنا\s+طالب|انا\s+طالب|أنا\s+دكتور|انا\s+دكتور|أنا\s+مهندس|انا\s+مهندس|أنا\s+مدرس|انا\s+مدرس|أنا\s+شغال|انا\s+شغال|أنا\s+موظف|انا\s+موظف|عايز|عاوز|محتاج|تعبان|متضايق|مضايق|زعلان|فرحان|مبسوط|خايف|حاسس|شايف|عارف|فاهم|متأكد|متاكد|مستعد|رايح|جاي|قاعد|نايم|صاحي|جعان|عطشان|مصدع|مخنوق|متوتر|قلقان|زهقان|مراتي|زوجتي|خطيبتي|دقني|لحيتي|i\s+am\s+a\s+(?:man|boy|guy|male)|i'm\s+a\s+(?:man|boy|guy|male))(?=$|[\s،,.!؟])/i;

    const hasFemale = femaleRe.test(clean);
    const hasMale = maleRe.test(clean);
    if (hasFemale && !hasMale) return "female";
    if (hasMale && !hasFemale) return "male";
    return "";
  }

  updateSpeakerGenderFromUserInput(text) {
    const fromText = this.detectGenderFromText(text);
    if (fromText) {
      return this.setActiveSpeakerGender(fromText, "linguistic");
    }
    if (this._lastPitchGender && Date.now() - this._lastPitchTs <= 18000) {
      return this.setActiveSpeakerGender(this._lastPitchGender, "acoustic_pitch");
    }
    return "";
  }

  resolveGeminiVoiceTarget() {
    if (this.voiceProfile === "male_puck") {
      return { gender: "male", voiceName: "Puck" };
    }
    if (this.voiceProfile === "male_algieba") {
      return { gender: "male", voiceName: "Algieba" };
    }
    if (this.voiceProfile === "female_aoede") {
      return { gender: "female", voiceName: "Aoede" };
    }

    const gender =
      this.detectedSpeakerGender === "female" || this.detectedSpeakerGender === "male"
        ? this.detectedSpeakerGender
        : this.resolveInitialSpeakerGender();

    if (this._explicitRequestedVoice) {
      return { gender, voiceName: this._explicitRequestedVoice };
    }
    return {
      gender,
      voiceName: gender === "female" ? "Aoede" : "Puck"
    };
  }

  splitStudioSpeechChunks(cleanText, firstMaxLen = 90, restMaxLen = 260) {
    const raw = String(cleanText || "").trim();
    if (!raw) return [];
    const leadLimit = Math.max(40, Math.min(140, Number(firstMaxLen) || 90));
    const tailLimit = Math.max(120, Number(restMaxLen) || 260);
    if (raw.length <= leadLimit) return [raw];

    // استخراج أول جملة/مقطع قصير بنفس منطق GAS حتى يبدأ الصوت فوراً في أقل من ثانية ونصف
    const extractLead = (str, limit) => {
      const sentences = str.match(/[^.؟!\n]+(?:[.؟!\n]+|$)/g) || [str];
      const first = String(sentences[0] || "").trim();
      if (first && first.length <= limit) return first;

      const clauses = first.match(/[^،,؛;:]+(?:[،,؛;:]+|$)/g) || [first];
      let acc = "";
      for (const c of clauses) {
        const part = String(c || "").trim();
        if (!part) continue;
        if (!acc) {
          if (part.length <= limit) acc = part;
          else break;
        } else if (acc.length + 1 + part.length <= limit) {
          acc += ` ${part}`;
        } else {
          break;
        }
      }
      if (acc && acc.length >= 18) return acc;

      const words = str.split(/\s+/);
      let out = "";
      for (const w of words) {
        if (out && out.length + 1 + w.length > limit) break;
        out = out ? `${out} ${w}` : w;
      }
      return out || str.slice(0, limit);
    };

    const firstChunk = extractLead(raw, leadLimit);
    const chunks = [firstChunk];
    const remainder = raw.slice(firstChunk.length).trim();
    if (!remainder) return chunks;

    const restSentences = (remainder.match(/[^.؟!\n]+(?:[.؟!\n]+|$)/g) || [remainder])
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sent of restSentences) {
      if (sent.length > tailLimit) {
        const words = sent.split(/\s+/);
        let cur = "";
        for (const w of words) {
          if (cur && cur.length + 1 + w.length > tailLimit) {
            chunks.push(cur.trim());
            cur = w;
          } else {
            cur = cur ? `${cur} ${w}` : w;
          }
        }
        if (cur.trim()) chunks.push(cur.trim());
      } else if (chunks.length > 1 && chunks[chunks.length - 1].length + 1 + sent.length <= tailLimit) {
        chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${sent}`;
      } else {
        chunks.push(sent);
      }
    }
    return chunks.length ? chunks : [raw.slice(0, leadLimit)];
  }

  pcmBase64ToWavBlob(base64Str, mimeType = "audio/wav") {
    const cleanB64 = String(base64Str || "").replace(/\s+/g, "");
    const binary = atob(cleanB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const isAlreadyRiffWav =
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46;

    if (isAlreadyRiffWav || !/audio\/(?:l16|pcm)/i.test(mimeType)) {
      return new Blob([bytes], { type: isAlreadyRiffWav ? "audio/wav" : (mimeType || "audio/wav") });
    }

    const srMatch = String(mimeType).match(/rate=(\d+)/i);
    const sampleRate = srMatch ? parseInt(srMatch[1], 10) : 24000;
    const dataSize = bytes.byteLength;
    const wav = new Uint8Array(44 + dataSize);
    const view = new DataView(wav.buffer);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) wav[off + i] = s.charCodeAt(i);
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, dataSize, true);
    wav.set(bytes, 44);
    return new Blob([wav], { type: "audio/wav" });
  }

  getCachedTtsBlob(voiceName, cleanText) {
    if (!this._ttsBlobCache || !cleanText) return null;
    const key = `${voiceName || "Puck"}::${cleanText}`;
    if (!this._ttsBlobCache.has(key)) return null;
    const blob = this._ttsBlobCache.get(key);
    this._ttsBlobCache.delete(key);
    this._ttsBlobCache.set(key, blob);
    return blob;
  }

  setCachedTtsBlob(voiceName, cleanText, blob) {
    if (!this._ttsBlobCache || !cleanText || !blob) return;
    const key = `${voiceName || "Puck"}::${cleanText}`;
    if (this._ttsBlobCache.has(key)) this._ttsBlobCache.delete(key);
    this._ttsBlobCache.set(key, blob);
    if (this._ttsBlobCache.size > 24) {
      const oldestKey = this._ttsBlobCache.keys().next().value;
      if (oldestKey) this._ttsBlobCache.delete(oldestKey);
    }
  }

  getOrderedTtsEndpoints() {
    const endpoints = [];
    if (this.mediaWorkerUrl) {
      endpoints.push({ url: this.mediaWorkerUrl, contentType: "application/json", timeoutMs: 12000 });
    }
    if (this.gasUrl && this.gasUrl.includes("/exec")) {
      endpoints.push({ url: this.gasUrl, contentType: "text/plain;charset=utf-8", timeoutMs: 14000 });
    }
    if (this._fastestTtsEndpoint && endpoints.length > 1) {
      endpoints.sort((a, b) =>
        a.url === this._fastestTtsEndpoint ? -1 : b.url === this._fastestTtsEndpoint ? 1 : 0
      );
    }
    return endpoints;
  }

  async requestSingleTtsEndpoint(ep, payload, cleanText, gender, voiceName, signal) {
    if (signal?.aborted) return null;
    const ctrl = new AbortController();
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), ep.timeoutMs);
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        redirect: "follow",
        cache: "no-store",
        signal: ctrl.signal,
        headers: { "Content-Type": ep.contentType },
        body: payload
      });
      clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);

      const raw = await res.text();
      let data = null;
      try { data = JSON.parse(raw); } catch (_) { return null; }
      if (data && data.ok && data.audioBase64) {
        const resolvedVoice = data.voiceName || voiceName;
        const blob = this.pcmBase64ToWavBlob(data.audioBase64, data.mimeType || "audio/wav");
        this.setCachedTtsBlob(resolvedVoice, cleanText, blob);
        this._fastestTtsEndpoint = ep.url;
        const blobUrl = URL.createObjectURL(blob);
        return { blobUrl, voiceName: resolvedVoice, gender };
      }
      if (ep.url === this.gasUrl && data && data.candidates && !data.audioBase64) {
        return { needsGasUpdate: true };
      }
      return null;
    } catch (_) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
      return null;
    }
  }

  async fetchGeminiVoiceAudio(cleanText, gender, voiceName, signal, opts = {}) {
    if (!cleanText) return null;

    const cachedBlob = this.getCachedTtsBlob(voiceName, cleanText);
    if (cachedBlob) {
      return {
        blobUrl: URL.createObjectURL(cachedBlob),
        voiceName,
        gender,
        fromCache: true
      };
    }

    const payload = JSON.stringify({
      action: "tts",
      text: cleanText,
      gender,
      voiceName
    });

    const endpoints = this.getOrderedTtsEndpoints();
    if (!endpoints.length) return null;

    // سباق متوازٍ بين Cloudflare Edge و GAS على المقطع الأول لاقتناص أسرع استجابة فوراً وإلغاء الأبطأ
    if (opts.race && endpoints.length >= 2) {
      const raced = await new Promise((resolve) => {
        const subCtrls = endpoints.map(() => new AbortController());
        const onParentAbort = () => subCtrls.forEach((c) => { try { c.abort(); } catch (_) {} });
        signal?.addEventListener("abort", onParentAbort, { once: true });

        let settled = false;
        let remaining = endpoints.length;
        let sawNeedsGas = false;

        const finish = (val) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener("abort", onParentAbort);
          subCtrls.forEach((c) => { try { c.abort(); } catch (_) {} });
          resolve(val);
        };

        endpoints.forEach((ep, idx) => {
          this.requestSingleTtsEndpoint(ep, payload, cleanText, gender, voiceName, subCtrls[idx].signal)
            .then((res) => {
              if (settled) {
                if (res?.blobUrl) { try { URL.revokeObjectURL(res.blobUrl); } catch (_) {} }
                return;
              }
              if (res?.blobUrl) {
                finish(res);
                return;
              }
              if (res?.needsGasUpdate) sawNeedsGas = true;
              remaining--;
              if (remaining <= 0) {
                finish(sawNeedsGas ? { needsGasUpdate: true } : null);
              }
            })
            .catch(() => {
              remaining--;
              if (!settled && remaining <= 0) {
                finish(sawNeedsGas ? { needsGasUpdate: true } : null);
              }
            });
        });
      });
      if (raced?.blobUrl || raced?.needsGasUpdate || signal?.aborted) {
        return raced;
      }
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      for (const ep of endpoints) {
        if (signal?.aborted) return null;
        const res = await this.requestSingleTtsEndpoint(ep, payload, cleanText, gender, voiceName, signal);
        if (res?.blobUrl || res?.needsGasUpdate) return res;
      }
      if (signal?.aborted) return null;
    }

    return null;
  }

  async prewarmReplyVoice(replyText, inlineTts = null, typingNode = null, isFromLive = false) {
    try {
      const clean = this.prepareSpeechText(replyText || "");
      if (!clean) return null;
      const chunks = this.splitStudioSpeechChunks(clean);
      if (!chunks.length) return null;

      const { gender, voiceName } = this.resolveGeminiVoiceTarget();
      if (this._prewarmAbort) {
        try { this._prewarmAbort.abort(); } catch (_) {}
        this._prewarmAbort = null;
      }
      const ctrl = new AbortController();
      this._prewarmAbort = ctrl;

      // المسار الأسرع: الصوت المدمج العائد مع نفس طلب الرد من GAS (تأخير 0ms بعد ظهور الرد!)
      if (inlineTts && inlineTts.ok && inlineTts.audioBase64) {
        const inlineClean = String(inlineTts.text || "").trim();
        const inlineVoice = inlineTts.voiceName || voiceName;
        const voiceCompatible =
          this.voiceProfile === "auto" ||
          inlineVoice.toLowerCase() === String(voiceName || "").toLowerCase();
        const textCompatible =
          !inlineClean ||
          inlineClean === chunks[0] ||
          clean.indexOf(inlineClean) === 0;

        if (voiceCompatible && textCompatible) {
          const blob = this.pcmBase64ToWavBlob(inlineTts.audioBase64, inlineTts.mimeType || "audio/wav");
          const chunk0Text = inlineClean || chunks[0];
          this.setCachedTtsBlob(inlineVoice, chunk0Text, blob);
          const effectiveChunks =
            inlineClean && inlineClean !== chunks[0] && clean.indexOf(inlineClean) === 0
              ? [inlineClean, ...this.splitStudioSpeechChunks(clean.slice(inlineClean.length).trim(), 260, 260)].filter(Boolean)
              : chunks;

          const chunk1Promise =
            effectiveChunks.length > 1
              ? this.fetchGeminiVoiceAudio(effectiveChunks[1], gender, inlineVoice, ctrl.signal, { race: false })
              : null;

          return {
            clean,
            chunks: effectiveChunks,
            gender,
            voiceName: inlineVoice,
            chunk0: { blobUrl: URL.createObjectURL(blob), voiceName: inlineVoice, gender, fromInline: true },
            chunk0Promise: null,
            chunk1Promise,
            ctrl
          };
        }
      }

      // المسار التلقائي السريع: تجهيز المقطع الأول القصير (<=90 حرف) قبل إظهار الفقاعة لتزامن النص والصوت فوراً
      if (typingNode) {
        this.setTypingStatus(typingNode, "جاري تجهيز صوت كرم...");
      }
      if (isFromLive && this.isLiveActive) {
        this.updateLiveState("thinking", "جاري تجهيز الصوت...");
      }

      const chunk0Promise = this.fetchGeminiVoiceAudio(chunks[0], gender, voiceName, ctrl.signal, { race: true });

      let chunk1Promise = null;
      if (chunks.length > 1) {
        chunk1Promise = new Promise((resolve) => {
          const t = setTimeout(() => {
            if (ctrl.signal.aborted) {
              resolve(null);
              return;
            }
            this.fetchGeminiVoiceAudio(chunks[1], gender, voiceName, ctrl.signal, { race: false })
              .then(resolve)
              .catch(() => resolve(null));
          }, 120);
          ctrl.signal.addEventListener("abort", () => {
            clearTimeout(t);
            resolve(null);
          }, { once: true });
        });
      }

      // انتظار ذكي بحد أقصى 3.4 ثوانٍ حتى يظهر النص ويبدأ الصوت في نفس اللحظة تماماً بدون تعطيل الشات
      const TIMED_OUT = Symbol("timeout");
      const raceResult = await Promise.race([
        chunk0Promise,
        new Promise((resolve) => setTimeout(() => resolve(TIMED_OUT), 3400))
      ]);

      if (raceResult !== TIMED_OUT) {
        return {
          clean,
          chunks,
          gender,
          voiceName,
          chunk0: raceResult,
          chunk0Promise: null,
          chunk1Promise,
          ctrl
        };
      }

      return {
        clean,
        chunks,
        gender,
        voiceName,
        chunk0: null,
        chunk0Promise,
        chunk1Promise,
        ctrl
      };
    } catch (_) {
      return null;
    }
  }

  prepareSpeechText(text) {
    const withoutCode = this.stripFencedCodeBlocks(text || "");
    let clean = withoutCode
      .replace(/\[\[\s*VOICE\s*:\s*(?:male|female|keep)\s*\]\]/gi, " ")
      .replace(/\[\[\s*CODE_PATCH\s*\]\][\s\S]*?<<<END_PATCH>>>/gi, " ")
      .replace(/\[\[STORYBOARD_VIDEO:[^\]]+\]\]/g, " تم إنشاء الفيديو المطلوب. ")
      .replace(/\[\[EDITED_VIDEO:[^\]]+\]\]/g, " تم تجهيز الفيديو المطلوب بنجاح. ")
      .replace(/\[\[AI_IMAGE_DOWNLOAD(?::[^\]]+)?\]\]/g, " ")
      .replace(/!\[([^\]]*)\]\((?:https?:\/\/[^\s)]+|data:image\/[^)]+)\)/g, " ")
      .replace(/\[video\]\(https?:\/\/[^\s)]+\)/gi, " ")
      .replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/g, "$1")
      .replace(/https?:\/\/\S+/g, " ")
      .replace(/[*#_`~>|[\]()]/g, " ");

    try {
      clean = clean.replace(/\p{Extended_Pictographic}/gu, " ");
    } catch (_) {}
    clean = clean
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, " ")
      .replace(/[\u2600-\u27BF\uFE0E\uFE0F\u200D]/g, " ")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/(?:^|\s)(?:ه{3,}|خ{3,}|ها\s*ها(?:\s*ها)*)(?=\s|[.،؟!,]|$)/g, " ")
      .replace(/\bKaram\s*AI\b/gi, "كرم إيه آي")
      .replace(/\bKaram\s*Live\b/gi, "كرم لايف")
      .replace(/\s+/g, " ")
      .trim();

    return clean;
  }

  // نطق حصري 100% بأصوات Gemini الحقيقية (شاب: Puck / أنثى: Aoede) — بدون تأخير وبدون صوت الجهاز نهائياً
  speakArabic(text, force = false, onComplete = null, prewarmed = null) {
    let doneNotified = false;
    const notifyComplete = () => {
      if (doneNotified) return;
      doneNotified = true;
      if (typeof onComplete === "function") onComplete();
    };
    const disposePrewarmed = () => {
      if (prewarmed?.chunk0?.blobUrl) {
        try { URL.revokeObjectURL(prewarmed.chunk0.blobUrl); } catch (_) {}
      }
      if (prewarmed?.ctrl) {
        try { prewarmed.ctrl.abort(); } catch (_) {}
      }
    };
    try {
      if (this.isLiveActive && this.liveMuted) {
        disposePrewarmed();
        setTimeout(notifyComplete, 0);
        return;
      }
      if (!force && !this.voiceEnabled) {
        disposePrewarmed();
        setTimeout(notifyComplete, 0);
        return;
      }

      this.stopSpeaking({ preservePrewarmCtrl: prewarmed?.ctrl || null });
      const seq = ++this._speechSeq;
      const clean = prewarmed?.clean || this.prepareSpeechText(text || "");
      if (!clean) {
        disposePrewarmed();
        setTimeout(notifyComplete, 0);
        return;
      }

      const targetVoice = prewarmed?.voiceName
        ? { gender: prewarmed.gender || "male", voiceName: prewarmed.voiceName }
        : this.resolveGeminiVoiceTarget();
      const activeGender = targetVoice.gender;
      const activeVoiceName = targetVoice.voiceName;
      if (typeof window !== "undefined") {
        window.__karamActiveVoiceGender = activeGender;
      }
      const bargeInActive = Boolean(this.isLiveActive && !this.liveMicPaused);

      const chunks =
        Array.isArray(prewarmed?.chunks) && prewarmed.chunks.length
          ? prewarmed.chunks
          : this.splitStudioSpeechChunks(clean);
      if (!chunks.length) {
        disposePrewarmed();
        setTimeout(notifyComplete, 0);
        return;
      }

      this.isSpeaking = true;
      if (this.isLiveActive) {
        this.updateLiveState("speaking", activeGender === "female" ? "كرم تتحدث..." : "كرم يتحدث...");
      }

      const ctrl = prewarmed?.ctrl || new AbortController();
      this._studioAudioAbort = ctrl;
      if (this._prewarmAbort === ctrl) {
        this._prewarmAbort = null;
      }

      // تشغيل فوري بدون setTimeout(40ms) لتنطلق أول كلمة لحظة ظهور الرد
      (async () => {
        let bargeInStarted = false;

        const playBlobUrl = (blobUrl) =>
          new Promise((resolve, reject) => {
            if (seq !== this._speechSeq || !this.isSpeaking) {
              try { URL.revokeObjectURL(blobUrl); } catch (_) {}
              resolve(false);
              return;
            }
            try {
              let audio = this._studioAudioEl;
              if (!audio) {
                audio = new Audio();
                audio.preload = "auto";
                audio.playsInline = true;
                this._studioAudioEl = audio;
              }
              try {
                audio.onended = null;
                audio.onerror = null;
                audio.pause();
              } catch (_) {}
              audio.muted = false;
              audio.src = blobUrl;
              audio.playbackRate = Math.max(0.75, Math.min(1.4, Number(this.voiceRate) || 1.0));
              this._studioAudio = audio;
              if (this._studioAudioUrl && this._studioAudioUrl !== blobUrl) {
                try { URL.revokeObjectURL(this._studioAudioUrl); } catch (_) {}
              }
              this._studioAudioUrl = blobUrl;

              const cleanupThis = () => {
                if (this._studioAudio === audio) {
                  try {
                    audio.onended = null;
                    audio.onerror = null;
                    audio.pause();
                  } catch (_) {}
                  this._studioAudio = null;
                }
                if (this._studioAudioUrl === blobUrl) {
                  try { URL.revokeObjectURL(blobUrl); } catch (_) {}
                  this._studioAudioUrl = "";
                }
              };

              audio.onended = () => {
                cleanupThis();
                resolve(true);
              };
              audio.onerror = () => {
                cleanupThis();
                reject(new Error("gemini_audio_playback_error"));
              };

              if (bargeInActive && !bargeInStarted) {
                bargeInStarted = true;
                try { window.KaramNativeVoiceBridge?.startBargeInWatch?.(); } catch (_) {}
              }
              Promise.resolve(audio.play()).catch((err) => {
                cleanupThis();
                reject(err);
              });
            } catch (err) {
              try { URL.revokeObjectURL(blobUrl); } catch (_) {}
              reject(err);
            }
          });

        let currentPromise = prewarmed?.chunk0
          ? Promise.resolve(prewarmed.chunk0)
          : prewarmed?.chunk0Promise ||
            this.fetchGeminiVoiceAudio(chunks[0], activeGender, activeVoiceName, ctrl.signal, { race: true });

        let prefetchedChunk1 = prewarmed?.chunk1Promise || null;
        if (!prefetchedChunk1 && chunks.length > 1) {
          prefetchedChunk1 = new Promise((resolve) => {
            const t = setTimeout(() => {
              if (seq !== this._speechSeq || ctrl.signal.aborted) {
                resolve(null);
                return;
              }
              this.fetchGeminiVoiceAudio(chunks[1], activeGender, activeVoiceName, ctrl.signal, { race: false })
                .then(resolve)
                .catch(() => resolve(null));
            }, 120);
            ctrl.signal.addEventListener("abort", () => {
              clearTimeout(t);
              resolve(null);
            }, { once: true });
          });
        }
        if (prefetchedChunk1) {
          prefetchedChunk1.then((res) => {
            if (res?.blobUrl && seq !== this._speechSeq) {
              try { URL.revokeObjectURL(res.blobUrl); } catch (_) {}
            }
          }).catch(() => {});
        }

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          const studioRes = await currentPromise;
          if (seq !== this._speechSeq || !this.isSpeaking) {
            if (studioRes?.blobUrl) {
              try { URL.revokeObjectURL(studioRes.blobUrl); } catch (_) {}
            }
            if (bargeInStarted) {
              try { window.KaramNativeVoiceBridge?.stopBargeInWatch?.(); } catch (_) {}
            }
            return;
          }

          if (!studioRes?.blobUrl) {
            if (studioRes?.needsGasUpdate && !this._shownGasVoiceNotice) {
              this._shownGasVoiceNotice = true;
              if (this.isLiveActive) {
                this.updateLiveState("paused", "يرجى نشر تحديث Google Apps Script لتفعيل صوت Gemini");
              }
            }
            break;
          }

          if (cIdx === 0 && prefetchedChunk1) {
            currentPromise = prefetchedChunk1;
            prefetchedChunk1 = null;
          } else if (cIdx + 1 < chunks.length) {
            currentPromise = this.fetchGeminiVoiceAudio(
              chunks[cIdx + 1],
              activeGender,
              activeVoiceName,
              ctrl.signal,
              { race: false }
            );
            currentPromise.then((prefetched) => {
              if (prefetched?.blobUrl && seq !== this._speechSeq) {
                try { URL.revokeObjectURL(prefetched.blobUrl); } catch (_) {}
              }
            }).catch(() => {});
          } else {
            currentPromise = null;
          }

          try {
            const played = await playBlobUrl(studioRes.blobUrl);
            if (!played || seq !== this._speechSeq || !this.isSpeaking) {
              if (bargeInStarted) {
                try { window.KaramNativeVoiceBridge?.stopBargeInWatch?.(); } catch (_) {}
              }
              return;
            }
          } catch (_) {
            break;
          }
        }

        if (this._studioAudioAbort === ctrl) this._studioAudioAbort = null;
        if (bargeInStarted) {
          try { window.KaramNativeVoiceBridge?.stopBargeInWatch?.(); } catch (_) {}
        }
        if (seq === this._speechSeq) {
          this.isSpeaking = false;
          notifyComplete();
        }
      })();
    } catch (_) {
      this.isSpeaking = false;
      setTimeout(notifyComplete, 0);
    }
  }

  stopSpeaking(opts = null) {
    this._speechSeq++;
    this.isSpeaking = false;
    if (this._speechTimer) {
      clearTimeout(this._speechTimer);
      this._speechTimer = null;
    }
    if (this._speechWatchdog) {
      clearTimeout(this._speechWatchdog);
      this._speechWatchdog = null;
    }
    const keepCtrl = opts?.preservePrewarmCtrl || null;
    if (this._prewarmAbort && this._prewarmAbort !== keepCtrl) {
      try { this._prewarmAbort.abort(); } catch (_) {}
      this._prewarmAbort = null;
    }
    if (this._studioAudioAbort && this._studioAudioAbort !== keepCtrl) {
      try { this._studioAudioAbort.abort(); } catch (_) {}
      this._studioAudioAbort = null;
    }
    if (this._studioAudio) {
      try {
        this._studioAudio.onended = null;
        this._studioAudio.onerror = null;
        this._studioAudio.pause();
        this._studioAudio.currentTime = 0;
      } catch (_) {}
      this._studioAudio = null;
    }
    if (this._studioAudioUrl) {
      try { URL.revokeObjectURL(this._studioAudioUrl); } catch (_) {}
      this._studioAudioUrl = "";
    }
    try { window.KaramNativeVoiceBridge?.stopBargeInWatch?.(); } catch (_) {}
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
      this._liveInterimText = "";
      this._lastSttError = "";
      if (!this.isLiveActive) {
        document.getElementById("mic-btn")?.classList.add("listening");
      }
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
      if (interimStr.trim()) {
        this._liveInterimText = interimStr.trim();
      }
      const spoken = (this.sttConfirmed || interimStr).trim();

      if (this.isLiveActive) {
        if (spoken) {
          this._liveSilentCycles = 0;
          const userCap = document.getElementById("live-user-transcript");
          if (userCap) userCap.textContent = spoken;
          this.syncLiveCaptionsVisibility();
          this.updateLiveState("listening", "أستمع إليك...");
        }

        if (this.liveSilenceTimer) {
          clearTimeout(this.liveSilenceTimer);
          this.liveSilenceTimer = null;
        }
        if (spoken) {
          this.liveSilenceTimer = setTimeout(() => {
            this.liveSilenceTimer = null;
            if (this.isLiveActive && !this.isBusy) {
              this.sttConfirmed = spoken;
              this.commitLiveTurn();
            }
          }, 1250);
        }
        return;
      }

      if (input && spoken) {
        input.value = this.sttPrefix ? `${this.sttPrefix} ${spoken}`.trim() : spoken;
        this.autoResizeTextarea(input);
      }
    };

    // ملاحظة حاسمة: onerror لا يُعيد التشغيل أبداً (لمنع تضاعف المؤقتات وصوت النقرات) لأن onend يُستدعى دائماً بعده.
    rec.onerror = (e) => {
      this.isListening = false;
      this._lastSttError = e?.error || "no-speech";
      document.getElementById("mic-btn")?.classList.remove("listening");
    };

    rec.onend = () => {
      this.isListening = false;
      document.getElementById("mic-btn")?.classList.remove("listening");
      this.setLiveRmsLevel(0);

      if (this.isLiveActive) {
        if (!this.sttConfirmed && this._liveInterimText && this._liveInterimText.length >= 2 && !this.isBusy) {
          this.sttConfirmed = this._liveInterimText;
        }
        this._liveInterimText = "";

        if (this.sttConfirmed && !this.isBusy) {
          this._liveSilentCycles = 0;
          this.commitLiveTurn();
          return;
        }
        if (!this.liveMicPaused && !this.isBusy && !this.isSpeaking) {
          if (this._lastSttError === "not-allowed" || this._lastSttError === "audio-capture") {
            this.pauseLiveMic("يرجى السماح بصلاحية الميكروفون للتحدث");
            return;
          }
          this._liveSilentCycles++;
          if (this._liveSilentCycles >= 6) {
            this.pauseLiveMic(this.getLiveGreetingText());
          } else {
            this.scheduleLiveRestart(650);
          }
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
    if (typeof s.voiceProfile === "string" && s.voiceProfile) {
      this.voiceProfile = s.voiceProfile;
      localStorage.setItem(this.keys.voiceProfile, this.voiceProfile);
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
    const profileSel = document.getElementById("voice-profile-select");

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
    if (profileSel) profileSel.value = this.voiceProfile || "auto";

    this.updateVoiceButtonIcon();
  }

  updateVoiceButtonIcon() {
    const btn = document.getElementById("voice-toggle-btn");
    if (!btn) return;
    btn.classList.toggle("active-accent", this.voiceEnabled);
    btn.innerHTML = this.voiceEnabled ? KARAM_SVG_ICONS.volumeOn : KARAM_SVG_ICONS.volumeOff;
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

    this.syncWelcomeGreeting();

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
          voiceRate: this.voiceRate,
          voiceProfile: this.voiceProfile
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
      this.voiceProfile = document.getElementById("voice-profile-select")?.value || "auto";
      this._explicitRequestedVoice = "";

      localStorage.setItem(this.keys.gasUrl, this.gasUrl);
      localStorage.setItem(this.keys.model, this.model);
      localStorage.setItem(this.keys.systemPrompt, this.systemPrompt);
      localStorage.setItem(this.keys.voiceEnabled, String(this.voiceEnabled));
      localStorage.setItem(this.keys.voiceAutoSend, String(this.voiceAutoSend));
      localStorage.setItem(this.keys.voiceRate, String(this.voiceRate));
      localStorage.setItem(this.keys.voiceProfile, this.voiceProfile);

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
          voiceRate: this.voiceRate,
          voiceProfile: this.voiceProfile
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

    document.getElementById("open-video-btn")?.addEventListener("click", () => {
      this.closeAttachPopover();
      document.getElementById("video-input")?.click();
    });

    document.getElementById("open-file-btn")?.addEventListener("click", () => {
      this.closeAttachPopover();
      document.getElementById("file-input")?.click();
    });

    ["camera-input", "image-input", "video-input", "file-input"].forEach((id) => {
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
      if (this.liveMicPaused) {
        this.resumeLiveMic();
      } else {
        this.pauseLiveMic("الميكروفون متوقف مؤقتاً");
      }
    });

    document.getElementById("live-attach-btn")?.addEventListener("click", () => {
      document.getElementById("live-image-input")?.click();
    });

    document.getElementById("live-image-input")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (f) this.attachLiveImage(f);
    });

    document.getElementById("live-attach-clear")?.addEventListener("click", () => {
      this.clearLiveAttachment();
      this.updateLiveState(this.liveMicPaused ? "paused" : "listening");
    });

    const liveTextInput = document.getElementById("live-text-input");
    liveTextInput?.addEventListener("focus", () => {
      if (this.isLiveActive && !this.liveMicPaused) {
        this.pauseLiveMic(this.getLiveGreetingText());
      }
    });
    liveTextInput?.addEventListener("input", () => {
      this.updateLiveState(this.liveMicPaused ? "paused" : "listening");
    });
    liveTextInput?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.sendLiveTextMessage();
      }
    });

    document.getElementById("live-action-pill")?.addEventListener("click", () => {
      if (this.isSpeaking) {
        this.resumeLiveMic();
      } else if (!this.isBusy) {
        const hasTyped = Boolean((document.getElementById("live-text-input")?.value || "").trim());
        if (hasTyped) {
          this.sendLiveTextMessage();
        } else {
          this.commitLiveTurn();
        }
      }
    });

    document.getElementById("live-cam-btn")?.addEventListener("click", () => this.toggleLiveCamera());
    document.getElementById("live-flip-cam-btn")?.addEventListener("click", () => this.flipLiveCamera());

    document.getElementById("live-mute-btn")?.addEventListener("click", (e) => {
      this.liveMuted = !this.liveMuted;
      const btn = e.currentTarget;
      btn.classList.toggle("active", this.liveMuted);
      btn.innerHTML = this.liveMuted ? KARAM_SVG_ICONS.volumeOff : KARAM_SVG_ICONS.volumeOn;
      if (this.liveMuted && this.isSpeaking) {
        this.stopSpeaking();
        if (!this.liveMicPaused) this.scheduleLiveRestart(320);
      }
    });

    document.getElementById("live-captions-btn")?.addEventListener("click", (e) => {
      this.liveShowCaptions = !this.liveShowCaptions;
      e.currentTarget.classList.toggle("active", this.liveShowCaptions);
      this.syncLiveCaptionsVisibility();
    });

    document.getElementById("live-orb-stage")?.addEventListener("click", () => {
      if (!this.isLiveActive || this.isBusy) return;
      if (this.isSpeaking || this.liveMicPaused) {
        this.resumeLiveMic();
      } else if (!this.isListening) {
        this.scheduleLiveRestart(80);
      }
    });

    window.addEventListener("karamLiveRms", (e) => {
      if (this.isLiveActive && this.isListening) {
        this.setLiveRmsLevel(e.detail?.level || 0);
      }
    });

    window.addEventListener("karamLiveBargeIn", () => {
      this.handleLiveBargeIn();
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
      this.syncWelcomeGreeting();
      this.syncCloudMediaQuota(e.detail?.mediaQuota || null);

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
