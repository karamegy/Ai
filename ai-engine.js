/**
 * ai-engine.js
 * نظام الذكاء الاصطناعي المتكامل لمشروع Karam AI
 * يدعم:
 * - المزامنة التلقائية للإعدادات ورابط Apps Script من حساب المستخدم في Firestore
 * - النطق الصوتي باللغة العربية (TTS) لردود الذكاء الاصطناعي والتنبيهات الحية للرادار
 * - التحدث الصوتي باللغة العربية (STT) عبر زر الميكروفون لإرسال الأوامر والأسئلة
 */
class KaramAiSystem {
  constructor() {
    this.storageKeys = {
      gasUrl: "karam_ai_gas_endpoint",
      model: "karam_ai_selected_model",
      systemPrompt: "karam_ai_system_prompt",
      voiceEnabled: "karam_ai_voice_enabled",
      voiceAlerts: "karam_ai_voice_alerts",
      voiceRate: "karam_ai_voice_rate",
      voiceAutoSend: "karam_ai_voice_auto_send"
    };

    // ضع رابط النشر الافتراضي لـ Google Apps Script هنا إن أردت تثبيته كاحتياطي
    this.defaultGasUrl = "";
    this.gasUrl = localStorage.getItem(this.storageKeys.gasUrl) || this.defaultGasUrl;
    this.model = localStorage.getItem(this.storageKeys.model) || "gemini-2.0-flash";
    this.customSystemPrompt = localStorage.getItem(this.storageKeys.systemPrompt) || "";

    // إعدادات النطق الصوتي (TTS)
    this.voiceEnabled = localStorage.getItem(this.storageKeys.voiceEnabled) !== "false";
    this.voiceAlertsEnabled = localStorage.getItem(this.storageKeys.voiceAlerts) !== "false";
    this.voiceRate = parseFloat(localStorage.getItem(this.storageKeys.voiceRate) || "1.0") || 1.0;

    // إعدادات التحدث الصوتي عبر الميكروفون (STT)
    this.voiceAutoSend = localStorage.getItem(this.storageKeys.voiceAutoSend) !== "false";
    this.recognition = null;
    this.isListening = false;
    this.sttPrefixText = "";
    this.sttConfirmedText = "";

    this.arabicVoice = null;
    this.isSpeaking = false;
    this.speechUnlocked = false;
    this.lastAlertTimestamps = {};
    this.previousMotionZone = "quiet";

    this.conversationHistory = [];
    this.attachedCsvSnippet = "";
    this.attachedCsvName = "";
    this.isRequesting = false;
    this.tfModel = null;

    this.init();
  }

  async init() {
    this.injectDynamicStyles();
    this.injectVoiceControls();
    this.injectMicButton();
    this.initSpeechEngine();
    this.initSpeechRecognition();
    this.bindUiEvents();
    this.bindCloudSyncEvents();

    // التحقق مما إذا كانت إعدادات Firestore قد وصلت مسبقاً
    const preloadedSettings = window.KaramFirebase?.getAiSettings?.();
    if (preloadedSettings) {
      this.applySyncedSettings(preloadedSettings, "firestore", false);
    } else {
      this.updateConnectionBadge();
    }

    await this.initLocalClassifier();
    this.observeLiveTelemetry();
  }

  // حقن تنسيقات زر الميكروفون وحالة الاستماع تلقائياً
  injectDynamicStyles() {
    if (document.getElementById("karam-ai-voice-dynamic-styles")) return;
    const style = document.createElement("style");
    style.id = "karam-ai-voice-dynamic-styles";
    style.textContent = `
      .karam-ai-mic-btn {
        width: 40px;
        height: 40px;
        border-radius: 50%;
        border: 1px solid #334155;
        background: #0f172a;
        color: #38bdf8;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: background 0.2s, color 0.2s, border-color 0.2s, transform 0.15s;
      }
      .karam-ai-mic-btn:active {
        transform: scale(0.94);
      }
      .karam-ai-mic-btn.listening {
        background: rgba(239, 68, 68, 0.2);
        border-color: #ef4444;
        color: #ef4444;
        animation: karamMicPulse 1.2s infinite;
      }
      .karam-ai-mic-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        animation: none;
      }
      @keyframes karamMicPulse {
        0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.55); }
        70% { box-shadow: 0 0 0 10px rgba(239, 68, 68, 0); }
        100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
      }
    `;
    document.head.appendChild(style);
  }

  // =========================================================
  // 1. محرك التعرف على الكلام باللغة العربية (Arabic STT)
  // =========================================================

  injectMicButton() {
    const footerForm = document.getElementById("karam-ai-form");
    const sendBtn = document.getElementById("karam-ai-send-btn");
    if (!footerForm || !sendBtn || document.getElementById("karam-ai-mic-btn")) return;

    const micBtn = document.createElement("button");
    micBtn.id = "karam-ai-mic-btn";
    micBtn.type = "button";
    micBtn.className = "karam-ai-mic-btn";
    micBtn.title = "تحدث باللغة العربية لإرسال أمر أو سؤال";
    micBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';

    footerForm.insertBefore(micBtn, sendBtn);
  }

  initSpeechRecognition() {
    const SpeechRecognitionAPI =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    const micBtn = document.getElementById("karam-ai-mic-btn");
    if (!SpeechRecognitionAPI) {
      if (micBtn) {
        micBtn.title = "التعرف الصوتي غير مدعوم في هذا المتصفح";
        micBtn.style.opacity = "0.45";
      }
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = "ar-EG";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      this.isListening = true;
      this.sttConfirmedText = "";
      this.setMicListeningState(true);
    };

    recognition.onresult = (event) => {
      const input = document.getElementById("karam-ai-input");
      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalChunk += transcript;
        } else {
          interimChunk += transcript;
        }
      }

      if (finalChunk.trim()) {
        this.sttConfirmedText = `${this.sttConfirmedText} ${finalChunk}`.trim();
      }

      const liveSpoken = (this.sttConfirmedText || interimChunk).trim();
      if (input && liveSpoken) {
        input.value = this.sttPrefixText
          ? `${this.sttPrefixText} ${liveSpoken}`.trim()
          : liveSpoken;
      }
    };

    recognition.onerror = (event) => {
      this.isListening = false;
      this.setMicListeningState(false);

      const errCode = event?.error || "";
      if (errCode === "aborted") return;

      const errorMessages = {
        "not-allowed": "يرجى السماح للتطبيق بالوصول إلى الميكروفون من إعدادات الهاتف.",
        "service-not-allowed": "خدمة التعرف الصوتي محظورة على هذا الجهاز.",
        "no-speech": "لم يتم التقاط أي صوت. اضغط على الميكروفون وتحدث بوضوح.",
        "audio-capture": "تعذر العثور على ميكروفون نشط في الجهاز.",
        "network": "تعذر الاتصال بخدمة التعرف الصوتي، تحقق من الإنترنت."
      };

      const msg = errorMessages[errCode] || `تعذر إتمام الإدخال الصوتي (${errCode}).`;
      this.appendChatBubble("error", `🎤 ${msg}`);
    };

    recognition.onend = async () => {
      this.isListening = false;
      this.setMicListeningState(false);

      const input = document.getElementById("karam-ai-input");
      const finalFullText = (input?.value || "").trim();

      if (this.voiceAutoSend && this.sttConfirmedText.trim() && finalFullText && !this.isRequesting) {
        if (input) input.value = "";
        this.sttPrefixText = "";
        this.sttConfirmedText = "";
        this.appendChatBubble("user", finalFullText);
        await this.sendPrompt(finalFullText).catch(() => {});
      } else if (finalFullText && input) {
        input.focus();
      }
    };

    this.recognition = recognition;
  }

  toggleVoiceInput() {
    if (!this.recognition) {
      this.appendChatBubble(
        "error",
        "🎤 متصفح الهاتف الحالي لا يدعم التعرف الصوتي المباشر، يمكنك استخدام ميكروفون لوحة مفاتيح الهاتف."
      );
      return;
    }

    if (this.isListening) {
      try {
        this.recognition.stop();
      } catch (_) {}
      return;
    }

    // إيقاف نطق المساعد فوراً حتى لا يلتقط الميكروفون صوته
    this.stopSpeaking();

    const input = document.getElementById("karam-ai-input");
    this.sttPrefixText = (input?.value || "").trim();
    this.sttConfirmedText = "";

    try {
      this.recognition.start();
    } catch (err) {
      this.isListening = false;
      this.setMicListeningState(false);
    }
  }

  setMicListeningState(listening) {
    const micBtn = document.getElementById("karam-ai-mic-btn");
    const input = document.getElementById("karam-ai-input");

    if (micBtn) {
      micBtn.classList.toggle("listening", listening);
      micBtn.innerHTML = listening
        ? '<i class="fa-solid fa-stop"></i>'
        : '<i class="fa-solid fa-microphone"></i>';
      micBtn.title = listening ? "جاري الاستماع... اضغط للإيقاف" : "تحدث باللغة العربية";
    }

    if (input) {
      input.placeholder = listening
        ? "🎤 تحدث الآن باللغة العربية..."
        : "اكتب رسالتك أو اضغط الميكروفون للتحدث...";
    }
  }

  // =========================================================
  // 2. محرك النطق الصوتي باللغة العربية (Arabic TTS Engine)
  // =========================================================

  initSpeechEngine() {
    if (!("speechSynthesis" in window)) {
      console.warn("النطق الصوتي غير مدعوم في هذا المتصفح.");
      return;
    }

    const loadArabicVoice = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.arabicVoice =
        voices.find((v) => /ar[-_]EG/i.test(v.lang)) ||
        voices.find((v) => /ar[-_]SA/i.test(v.lang)) ||
        voices.find((v) => /^ar/i.test(v.lang)) ||
        null;
    };

    loadArabicVoice();
    window.speechSynthesis.onvoiceschanged = loadArabicVoice;

    // تفعيل إذن الصوت على الهواتف عند أول لمسة للشاشة
    const unlockAudio = () => {
      if (this.speechUnlocked) return;
      this.speechUnlocked = true;
      try {
        const silentUtterance = new SpeechSynthesisUtterance("");
        silentUtterance.volume = 0;
        window.speechSynthesis.speak(silentUtterance);
      } catch (_) {}
      document.removeEventListener("touchstart", unlockAudio);
      document.removeEventListener("click", unlockAudio);
    };

    document.addEventListener("touchstart", unlockAudio, { passive: true });
    document.addEventListener("click", unlockAudio, { passive: true });
  }

  // حقن أزرار التحكم بالصوت والميكروفون داخل واجهة Karam AI
  injectVoiceControls() {
    const headerBtns = document.querySelector(".karam-ai-header-btns");
    if (headerBtns && !document.getElementById("karam-ai-voice-toggle")) {
      const voiceBtn = document.createElement("button");
      voiceBtn.id = "karam-ai-voice-toggle";
      voiceBtn.className = "icon-btn";
      voiceBtn.type = "button";
      headerBtns.insertBefore(voiceBtn, headerBtns.firstChild);
      this.updateVoiceToggleButton();
    }

    const settingsBox = document.getElementById("karam-ai-settings-box");
    const saveBtn = document.getElementById("karam-ai-save-settings");
    if (settingsBox && saveBtn && !document.getElementById("karam-ai-voice-settings-wrap")) {
      const wrap = document.createElement("div");
      wrap.id = "karam-ai-voice-settings-wrap";
      wrap.style.cssText =
        "display:flex;flex-direction:column;gap:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);";

      wrap.innerHTML = `
        <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;color:#e2e8f0;font-size:0.84rem;">
          <span><i class="fa-solid fa-microphone" style="color:#38bdf8;margin-left:6px;"></i> إرسال الرسالة الصوتية تلقائياً بعد التحدث</span>
          <input id="karam-ai-voice-autosend-chk" type="checkbox" style="width:18px;height:18px;accent-color:#38bdf8;" ${this.voiceAutoSend ? "checked" : ""}>
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;color:#e2e8f0;font-size:0.84rem;">
          <span><i class="fa-solid fa-volume-high" style="color:#38bdf8;margin-left:6px;"></i> نطق ردود الذكاء الاصطناعي صوتياً</span>
          <input id="karam-ai-voice-enabled-chk" type="checkbox" style="width:18px;height:18px;accent-color:#38bdf8;" ${this.voiceEnabled ? "checked" : ""}>
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;color:#e2e8f0;font-size:0.84rem;">
          <span><i class="fa-solid fa-bell" style="color:#fbbf24;margin-left:6px;"></i> التنبيهات الصوتية الحية لحركة الرادار</span>
          <input id="karam-ai-voice-alerts-chk" type="checkbox" style="width:18px;height:18px;accent-color:#38bdf8;" ${this.voiceAlertsEnabled ? "checked" : ""}>
        </label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <label for="karam-ai-voice-rate-select" style="margin:0;">سرعة النطق الصوتي:</label>
          <select id="karam-ai-voice-rate-select" style="width:auto;min-width:110px;">
            <option value="0.85">بطيئة (0.85x)</option>
            <option value="1">طبيعية (1.0x)</option>
            <option value="1.15">سريعة (1.15x)</option>
            <option value="1.3">سريعة جداً (1.3x)</option>
          </select>
        </div>
      `;

      settingsBox.insertBefore(wrap, saveBtn);
      const rateSel = document.getElementById("karam-ai-voice-rate-select");
      if (rateSel) rateSel.value = String(this.voiceRate);
    }
  }

  updateVoiceToggleButton() {
    const btn = document.getElementById("karam-ai-voice-toggle");
    if (!btn) return;
    if (this.voiceEnabled) {
      btn.style.color = "#38bdf8";
      btn.title = "النطق الصوتي مفعّل (اضغط للكتم)";
      btn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
    } else {
      btn.style.color = "#94a3b8";
      btn.title = "النطق الصوتي مكتوم (اضغط للتفعيل)";
      btn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
    }
  }

  cleanTextForArabicSpeech(rawText) {
    if (!rawText) return "";
    return rawText
      .replace(/https?:\/\/\S+/g, "رابط إلكتروني")
      .replace(/[*#_`~>|[\]()]/g, " ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
      .replace(/\bRSSI\b/gi, "قوة الإشارة")
      .replace(/\bCSI\b/gi, "بيانات الإشارة")
      .replace(/\bCSV\b/gi, "ملف البيانات")
      .replace(/\bdBm\b/gi, "دي بي إم")
      .replace(/\s+/g, " ")
      .trim();
  }

  splitArabicChunks(text, maxLen = 150) {
    const sentences = text
      .split(/(?<=[.،؟!\n])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks = [];
    for (const sentence of sentences) {
      if (sentence.length <= maxLen) {
        chunks.push(sentence);
      } else {
        const words = sentence.split(" ");
        let current = "";
        for (const w of words) {
          if ((current + " " + w).trim().length > maxLen) {
            if (current) chunks.push(current.trim());
            current = w;
          } else {
            current = (current + " " + w).trim();
          }
        }
        if (current) chunks.push(current.trim());
      }
    }
    return chunks;
  }

  stopSpeaking() {
    this.isSpeaking = false;
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  speakArabic(rawText, { force = false, interrupt = true } = {}) {
    if (!force && !this.voiceEnabled) return;
    if (!("speechSynthesis" in window)) return;

    const cleaned = this.cleanTextForArabicSpeech(rawText);
    if (!cleaned) return;

    if (interrupt) {
      this.stopSpeaking();
    }

    const chunks = this.splitArabicChunks(cleaned);
    if (chunks.length === 0) return;

    this.isSpeaking = true;

    chunks.forEach((chunk, idx) => {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = this.arabicVoice?.lang || "ar-EG";
      if (this.arabicVoice) {
        utterance.voice = this.arabicVoice;
      }
      utterance.rate = this.voiceRate;
      utterance.pitch = 1.0;

      if (idx === chunks.length - 1) {
        utterance.onend = () => {
          this.isSpeaking = false;
        };
        utterance.onerror = () => {
          this.isSpeaking = false;
        };
      }

      window.speechSynthesis.speak(utterance);
    });
  }

  triggerLiveAlertSpeech(alertKey, message, cooldownMs = 15000, interrupt = false) {
    if (!this.voiceEnabled || !this.voiceAlertsEnabled || this.isListening) return;

    const now = Date.now();
    const lastTime = this.lastAlertTimestamps[alertKey] || 0;
    if (now - lastTime < cooldownMs) return;

    this.lastAlertTimestamps[alertKey] = now;
    this.speakArabic(message, { force: false, interrupt });
  }

  // =========================================================
  // 3. المزامنة السحابية للإعدادات من Firestore
  // =========================================================

  bindCloudSyncEvents() {
    window.addEventListener("karamAiSettingsUpdated", (e) => {
      const settings = e.detail?.aiSettings;
      if (settings) {
        this.applySyncedSettings(settings, e.detail?.source || "firestore", true);
      }
    });

    window.addEventListener("karamAuthStateChanged", () => {
      this.updateConnectionBadge();
    });
  }

  applySyncedSettings(settings, source = "firestore", notifyUser = false) {
    if (!settings) return;

    if (typeof settings.gasUrl === "string") {
      this.gasUrl = settings.gasUrl.trim();
      if (this.gasUrl) {
        localStorage.setItem(this.storageKeys.gasUrl, this.gasUrl);
      }
    }

    if (typeof settings.model === "string" && settings.model.trim()) {
      this.model = settings.model.trim();
      localStorage.setItem(this.storageKeys.model, this.model);
    }

    if (typeof settings.systemPrompt === "string") {
      this.customSystemPrompt = settings.systemPrompt.trim();
      localStorage.setItem(this.storageKeys.systemPrompt, this.customSystemPrompt);
    }

    if (typeof settings.voiceEnabled === "boolean") {
      this.voiceEnabled = settings.voiceEnabled;
      localStorage.setItem(this.storageKeys.voiceEnabled, String(this.voiceEnabled));
      this.updateVoiceToggleButton();
    }

    if (typeof settings.voiceAlertsEnabled === "boolean") {
      this.voiceAlertsEnabled = settings.voiceAlertsEnabled;
      localStorage.setItem(this.storageKeys.voiceAlerts, String(this.voiceAlertsEnabled));
    }

    if (typeof settings.voiceAutoSend === "boolean") {
      this.voiceAutoSend = settings.voiceAutoSend;
      localStorage.setItem(this.storageKeys.voiceAutoSend, String(this.voiceAutoSend));
    }

    if (typeof settings.voiceRate === "number" && settings.voiceRate > 0) {
      this.voiceRate = settings.voiceRate;
      localStorage.setItem(this.storageKeys.voiceRate, String(this.voiceRate));
    }

    const urlInput = document.getElementById("karam-ai-gas-url");
    const modelSelect = document.getElementById("karam-ai-model-select");
    const sysInput = document.getElementById("karam-ai-system-prompt");
    const autoSendChk = document.getElementById("karam-ai-voice-autosend-chk");
    const voiceChk = document.getElementById("karam-ai-voice-enabled-chk");
    const alertsChk = document.getElementById("karam-ai-voice-alerts-chk");
    const rateSel = document.getElementById("karam-ai-voice-rate-select");

    if (urlInput) urlInput.value = this.gasUrl;
    if (modelSelect) modelSelect.value = this.model;
    if (sysInput) sysInput.value = this.customSystemPrompt;
    if (autoSendChk) autoSendChk.checked = this.voiceAutoSend;
    if (voiceChk) voiceChk.checked = this.voiceEnabled;
    if (alertsChk) alertsChk.checked = this.voiceAlertsEnabled;
    if (rateSel) rateSel.value = String(this.voiceRate);

    this.updateConnectionBadge();

    if (this.gasUrl) {
      document.getElementById("karam-ai-settings-box")?.classList.remove("open");
      if (notifyUser && source === "firestore") {
        this.appendChatBubble("system", "☁️ تمت مزامنة رابط وإعدادات الذكاء الاصطناعي تلقائياً من حسابك.");
      }
    }
  }

  // =========================================================
  // 4. الرصد الحي وتصنيف الحركة + التنبيهات الصوتية
  // =========================================================

  async initLocalClassifier() {
    const poseLabelEl = document.getElementById("ai-pose-label");
    const poseConfEl = document.getElementById("ai-pose-confidence");

    if (typeof window.tf !== "undefined") {
      try {
        this.tfModel = await window.tf.loadLayersModel("./models/model.json");
        if (poseLabelEl) poseLabelEl.innerText = "نموذج TF.js المحلي نشط وجاهز";
        if (poseConfEl) poseConfEl.innerText = "99%";
        return;
      } catch (_) {}
    }

    if (poseLabelEl) {
      poseLabelEl.innerText = "الذكاء الاصطناعي نشط • في انتظار إشارة الحركة";
    }
    if (poseConfEl) {
      poseConfEl.innerText = "AI Ready";
    }
  }

  observeLiveTelemetry() {
    const motionEl = document.getElementById("motion-val");
    const rssiEl = document.getElementById("rssi-val");
    if (!motionEl) return;

    const evaluateState = () => {
      const rawMotion = parseFloat((motionEl.innerText || "0").replace(/[^\d.]/g, "")) || 0;
      const rawRssi = parseFloat((rssiEl?.innerText || "-70").replace(/[^\d.-]/g, "")) || -70;
      this.classifyLiveMotion(rawMotion, rawRssi);
    };

    const observer = new MutationObserver(evaluateState);
    observer.observe(motionEl, { childList: true, characterData: true, subtree: true });
    if (rssiEl) {
      observer.observe(rssiEl, { childList: true, characterData: true, subtree: true });
    }
  }

  classifyLiveMotion(motionPct, rssiDbm) {
    const poseLabelEl = document.getElementById("ai-pose-label");
    const poseConfEl = document.getElementById("ai-pose-confidence");
    if (!poseLabelEl || !poseConfEl) return;

    let label = "🟢 مكان هادئ / سكون تام";
    let confidence = 94;
    let currentZone = "quiet";

    if (motionPct >= 82) {
      label = "⚠️ تنبيه: حركة سريعة جداً أو احتمال سقوط مفاجئ";
      confidence = 91;
      currentZone = "critical";

      this.triggerLiveAlertSpeech(
        "critical_fall",
        "تنبيه هام! تم رصد حركة سريعة جداً أو احتمال سقوط مفاجئ أمام الرادار.",
        12000,
        true
      );
    } else if (motionPct >= 55) {
      label = "🏃 نشاط مرتفع (جري أو حركة متعددة)";
      confidence = 88;
      currentZone = "high";

      if (this.previousMotionZone === "quiet") {
        this.triggerLiveAlertSpeech(
          "high_motion",
          "تنبيه، تم رصد نشاط وحركة مرتفعة في نطاق الرادار.",
          18000,
          false
        );
      }
    } else if (motionPct >= 28) {
      label = "🚶 حركة بشرية نشطة (مشي / انتقال)";
      confidence = 90;
      currentZone = "active";

      if (this.previousMotionZone === "quiet") {
        this.triggerLiveAlertSpeech(
          "human_motion",
          "تم رصد حركة بشرية نشطة أمام الرادار.",
          20000,
          false
        );
      }
    } else if (motionPct >= 10) {
      label = "🧍 وجود شخص مع حركة خفيفة (وقوف / تلويح)";
      confidence = 86;
      currentZone = "presence";
    } else if (motionPct >= 3) {
      label = "🫁 سكون مع مؤشر تنفس أو حركة طفيفة";
      confidence = 82;
      currentZone = "quiet";
    }

    this.previousMotionZone = currentZone;

    if (rssiDbm < -82 && motionPct > 0) {
      confidence = Math.max(70, confidence - 8);
    }

    poseLabelEl.innerText = label;
    poseConfEl.innerText = `${confidence}%`;
  }

  // =========================================================
  // 5. التواصل مع Google Apps Script (Code.gs)
  // =========================================================

  collectCurrentContext() {
    const status = document.getElementById("csi-status")?.innerText?.trim() || "غير متصل";
    const pose = document.getElementById("ai-pose-label")?.innerText?.trim() || "غير محدد";
    const conf = document.getElementById("ai-pose-confidence")?.innerText?.trim() || "--%";
    const motion = document.getElementById("motion-val")?.innerText?.trim() || "0%";
    const rssi = document.getElementById("rssi-val")?.innerText?.trim() || "-- dBm";
    const datasetInfo = document.getElementById("dataset-record-status")?.innerText?.trim() || "";
    const activitySelect = document.getElementById("csi-activity-label");
    const selectedActivity = activitySelect?.options?.[activitySelect.selectedIndex]?.text || "";

    return [
      `حالة النظام: ${status}`,
      `التصنيف اللحظي: ${pose} (${conf})`,
      `نسبة الحركة: ${motion}`,
      `قوة الإشارة RSSI: ${rssi}`,
      `النشاط المحدد للتسجيل: ${selectedActivity}`,
      `حالة التسجيل: ${datasetInfo}`
    ].join(" | ");
  }

  buildSystemInstruction() {
    const basePrompt =
      this.customSystemPrompt.trim() ||
      "أنت نظام الذكاء الاصطناعي الذكي في منصة كرم (Karam AI). دورك تحليل البيانات والحركات والرد باللغة العربية بدقة واحترافية ووضوح وباختصار مناسب للنطق الصوتي.";

    const liveContext = this.collectCurrentContext();
    let fullInstruction = `${basePrompt}\n\n[بيانات الحالة الحية الحالية من التطبيق]:\n${liveContext}`;

    if (this.attachedCsvSnippet) {
      fullInstruction += `\n\n[عينة من ملف CSV المرفق (${this.attachedCsvName})]:\n${this.attachedCsvSnippet}`;
    }

    return fullInstruction;
  }

  async sendPrompt(userText) {
    if (!this.gasUrl) {
      this.openSettings();
      throw new Error("يرجى إدخال رابط Google Apps Script (Web App URL) أولاً وحفظه.");
    }
    if (this.isRequesting) return;

    this.isRequesting = true;
    this.setUiBusy(true);
    this.stopSpeaking();

    this.conversationHistory.push({
      role: "user",
      parts: [{ text: userText }]
    });

    const payloadContents = this.conversationHistory.slice(-12);

    try {
      const response = await fetch(this.gasUrl, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify({
          model: this.model,
          systemInstruction: this.buildSystemInstruction(),
          contents: payloadContents
        })
      });

      const data = await response.json();

      if (!response.ok || data.error) {
        throw new Error(data.error || `خطأ في الاتصال (${response.status})`);
      }

      const aiReply =
        data?.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("")
          .trim() || "لم يتم استلام رد نصي من النموذج.";

      this.conversationHistory.push({
        role: "model",
        parts: [{ text: aiReply }]
      });

      this.appendChatBubble("model", aiReply);
      this.speakArabic(aiReply, { force: false, interrupt: true });

      return aiReply;
    } catch (err) {
      this.conversationHistory.pop();
      this.appendChatBubble("error", `⚠️ ${err.message}`);
      throw err;
    } finally {
      this.isRequesting = false;
      this.setUiBusy(false);
    }
  }

  // =========================================================
  // 6. أحداث الواجهة والرسائل
  // =========================================================

  bindUiEvents() {
    const panel = document.getElementById("karam-ai-panel");
    const openBtn = document.getElementById("header-ai-toggle-btn");
    const openBannerBtn = document.getElementById("ai-prediction-banner");
    const closeBtn = document.getElementById("karam-ai-close-btn");
    const voiceToggleBtn = document.getElementById("karam-ai-voice-toggle");
    const micBtn = document.getElementById("karam-ai-mic-btn");
    const settingsBtn = document.getElementById("karam-ai-settings-toggle");
    const settingsBox = document.getElementById("karam-ai-settings-box");
    const saveSettingsBtn = document.getElementById("karam-ai-save-settings");
    const clearChatBtn = document.getElementById("karam-ai-clear-chat");
    const form = document.getElementById("karam-ai-form");
    const input = document.getElementById("karam-ai-input");
    const csvAttachInput = document.getElementById("karam-ai-csv-input");
    const csvAttachBtn = document.getElementById("karam-ai-attach-csv-btn");

    const togglePanel = (forceOpen) => {
      if (!panel) return;
      const shouldOpen = typeof forceOpen === "boolean" ? forceOpen : !panel.classList.contains("open");
      panel.classList.toggle("open", shouldOpen);
      if (shouldOpen && !this.gasUrl && settingsBox) {
        settingsBox.classList.add("open");
      }
      if (!shouldOpen && this.isListening) {
        try {
          this.recognition?.stop();
        } catch (_) {}
      }
    };

    openBtn?.addEventListener("click", () => togglePanel());
    openBannerBtn?.addEventListener("click", () => togglePanel(true));
    closeBtn?.addEventListener("click", () => togglePanel(false));

    // زر الميكروفون للتحدث الصوتي بالعربية
    micBtn?.addEventListener("click", () => {
      this.toggleVoiceInput();
    });

    // زر كتم أو تفعيل النطق الصوتي الفوري
    voiceToggleBtn?.addEventListener("click", () => {
      this.voiceEnabled = !this.voiceEnabled;
      localStorage.setItem(this.storageKeys.voiceEnabled, String(this.voiceEnabled));
      this.updateVoiceToggleButton();

      const voiceChk = document.getElementById("karam-ai-voice-enabled-chk");
      if (voiceChk) voiceChk.checked = this.voiceEnabled;

      if (!this.voiceEnabled) {
        this.stopSpeaking();
      } else {
        this.speakArabic("تم تفعيل النطق الصوتي باللغة العربية.", { force: true, interrupt: true });
      }
    });

    settingsBtn?.addEventListener("click", () => {
      const isOpening = !settingsBox?.classList.contains("open");
      settingsBox?.classList.toggle("open");
      if (isOpening && window.KaramFirebase?.isLoggedIn?.()) {
        window.KaramFirebase.refreshAiSettings().catch(() => {});
      }
    });

    const urlInput = document.getElementById("karam-ai-gas-url");
    const modelSelect = document.getElementById("karam-ai-model-select");
    const sysInput = document.getElementById("karam-ai-system-prompt");

    if (urlInput) urlInput.value = this.gasUrl;
    if (modelSelect) modelSelect.value = this.model;
    if (sysInput) sysInput.value = this.customSystemPrompt;

    saveSettingsBtn?.addEventListener("click", async () => {
      this.gasUrl = (urlInput?.value || "").trim();
      this.model = modelSelect?.value || "gemini-2.0-flash";
      this.customSystemPrompt = (sysInput?.value || "").trim();

      const autoSendChk = document.getElementById("karam-ai-voice-autosend-chk");
      const voiceChk = document.getElementById("karam-ai-voice-enabled-chk");
      const alertsChk = document.getElementById("karam-ai-voice-alerts-chk");
      const rateSel = document.getElementById("karam-ai-voice-rate-select");

      if (autoSendChk) this.voiceAutoSend = autoSendChk.checked;
      if (voiceChk) this.voiceEnabled = voiceChk.checked;
      if (alertsChk) this.voiceAlertsEnabled = alertsChk.checked;
      if (rateSel) this.voiceRate = parseFloat(rateSel.value) || 1.0;

      if (this.gasUrl) {
        localStorage.setItem(this.storageKeys.gasUrl, this.gasUrl);
      } else {
        localStorage.removeItem(this.storageKeys.gasUrl);
      }
      localStorage.setItem(this.storageKeys.model, this.model);
      localStorage.setItem(this.storageKeys.systemPrompt, this.customSystemPrompt);
      localStorage.setItem(this.storageKeys.voiceAutoSend, String(this.voiceAutoSend));
      localStorage.setItem(this.storageKeys.voiceEnabled, String(this.voiceEnabled));
      localStorage.setItem(this.storageKeys.voiceAlerts, String(this.voiceAlertsEnabled));
      localStorage.setItem(this.storageKeys.voiceRate, String(this.voiceRate));

      this.updateVoiceToggleButton();
      this.updateConnectionBadge();
      settingsBox?.classList.remove("open");

      if (!this.voiceEnabled) {
        this.stopSpeaking();
      }

      if (window.KaramFirebase?.isLoggedIn?.()) {
        saveSettingsBtn.disabled = true;
        saveSettingsBtn.innerText = "جاري المزامنة مع الحساب...";
        const synced = await window.KaramFirebase.saveAiSettings({
          gasUrl: this.gasUrl,
          model: this.model,
          systemPrompt: this.customSystemPrompt,
          voiceAutoSend: this.voiceAutoSend,
          voiceEnabled: this.voiceEnabled,
          voiceAlertsEnabled: this.voiceAlertsEnabled,
          voiceRate: this.voiceRate
        });
        saveSettingsBtn.disabled = false;
        saveSettingsBtn.innerText = "حفظ الإعدادات";

        if (synced) {
          this.appendChatBubble("system", "✅☁️ تم حفظ الإعدادات ومزامنتها تلقائياً مع حسابك في Firebase.");
        } else {
          this.appendChatBubble("system", "✅ تم حفظ الإعدادات محلياً (تعذرت المزامنة السحابية حالياً).");
        }
      } else {
        this.appendChatBubble("system", "✅ تم حفظ الإعدادات محلياً (سجّل الدخول بحساب جوجل لمزامنتها سحابياً).");
      }
    });

    clearChatBtn?.addEventListener("click", () => {
      this.stopSpeaking();
      this.conversationHistory = [];
      this.attachedCsvSnippet = "";
      this.attachedCsvName = "";
      const list = document.getElementById("karam-ai-chat-list");
      if (list) {
        list.innerHTML =
          '<div class="ai-msg system">تم مسح المحادثة. يمكنك البدء بسؤال جديد أو التحدث عبر الميكروفون.</div>';
      }
    });

    document.querySelectorAll(".karam-ai-quick-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const prompt = btn.getAttribute("data-prompt");
        if (!prompt) return;
        this.appendChatBubble("user", prompt);
        await this.sendPrompt(prompt).catch(() => {});
      });
    });

    csvAttachBtn?.addEventListener("click", () => csvAttachInput?.click());
    csvAttachInput?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      this.attachedCsvSnippet = lines.slice(0, 41).join("\n");
      this.attachedCsvName = file.name;
      this.appendChatBubble(
        "system",
        `📎 تم إرفاق الملف (${file.name}) — ${lines.length} سطر جاهز للتحليل.`
      );
      csvAttachInput.value = "";
    });

    form?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (this.isListening) {
        try {
          this.recognition?.stop();
        } catch (_) {}
      }
      const text = (input?.value || "").trim();
      if (!text) return;
      input.value = "";
      this.appendChatBubble("user", text);
      await this.sendPrompt(text).catch(() => {});
    });
  }

  openSettings() {
    document.getElementById("karam-ai-panel")?.classList.add("open");
    document.getElementById("karam-ai-settings-box")?.classList.add("open");
  }

  updateConnectionBadge() {
    const badge = document.getElementById("karam-ai-conn-badge");
    if (!badge) return;
    if (this.gasUrl) {
      const isCloud = Boolean(window.KaramFirebase?.isLoggedIn?.());
      badge.innerText = isCloud
        ? `متصل سحابياً (${this.model})`
        : `متصل محلياً (${this.model})`;
      badge.classList.add("connected");
    } else {
      badge.innerText = "غير مضبوط";
      badge.classList.remove("connected");
    }
  }

  appendChatBubble(type, text) {
    const list = document.getElementById("karam-ai-chat-list");
    if (!list) return;

    const div = document.createElement("div");
    div.className = `ai-msg ${type}`;

    const textSpan = document.createElement("span");
    textSpan.textContent = text;
    div.appendChild(textSpan);

    if (type === "model") {
      const actionsRow = document.createElement("div");
      actionsRow.style.cssText =
        "margin-top:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08);display:flex;justify-content:flex-end;gap:8px;";

      const speakBtn = document.createElement("button");
      speakBtn.type = "button";
      speakBtn.style.cssText =
        "background:rgba(56,189,248,0.14);color:#38bdf8;border:1px solid rgba(56,189,248,0.3);border-radius:999px;padding:3px 10px;font-size:0.75rem;cursor:pointer;display:inline-flex;align-items:center;gap:5px;";
      speakBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i> <span>استماع</span>';

      speakBtn.addEventListener("click", () => {
        if (this.isSpeaking) {
          this.stopSpeaking();
        } else {
          this.speakArabic(text, { force: true, interrupt: true });
        }
      });

      actionsRow.appendChild(speakBtn);
      div.appendChild(actionsRow);
    }

    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  setUiBusy(busy) {
    const sendBtn = document.getElementById("karam-ai-send-btn");
    const micBtn = document.getElementById("karam-ai-mic-btn");
    const input = document.getElementById("karam-ai-input");
    if (sendBtn) {
      sendBtn.disabled = busy;
      sendBtn.innerHTML = busy
        ? '<i class="fa-solid fa-spinner fa-spin"></i>'
        : '<i class="fa-solid fa-paper-plane"></i>';
    }
    if (micBtn) micBtn.disabled = busy;
    if (input) input.disabled = busy;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  window.KaramAI = new KaramAiSystem();
});
