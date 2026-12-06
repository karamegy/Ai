/**
 * ai-engine.js
 * محرك Karam AI الكامل (مستقر ومحصّن للهواتف والويب)
 */
const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyqy1lsQ98qXetXpyHldTGrFOEMoADgwwH17SDvwS0B1JxuACZK6z0DBlJ3UiwQM8wj/exec";
const LEGACY_GAS_URLS = [
  "https://script.google.com/macros/s/AKfycbyoOkkX27LATF_rZnFQj_Y8mVaOFG3sYqfTWgmCQrj-EVdqFJ17Nsgn7noFSLJvLspc/exec",
  "https://script.google.com/macros/s/AKfycbwCci8vLV23wITM3rH_PEIFhU8IbKp-s5jUFJoKP8-Zr8LUWI-jis_jQIQ2LIU1hccX/exec",
  "https://script.google.com/macros/s/AKfycbxzvuzGZB62fqrOFdOlV3XAXC9XsJzGRnt4N7KpD0PSSFM0dXDK_o6x20Hmi2o7gbmh/exec"
];

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FLASH_MODEL = "gemini-3-flash-preview";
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
    this.isBusy = false;

    // الصوت العربي (TTS & STT)
    this.arabicVoice = null;
    this.isSpeaking = false;
    this.recognition = null;
    this.isListening = false;
    this.sttPrefix = "";
    this.sttConfirmed = "";

    this.init();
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
    try {
      localStorage.setItem(this.keys.localChats, JSON.stringify(this.sessions.slice(0, 30)));
    } catch (_) {}
  }

  getActiveSession() {
    return this.sessions.find((s) => s.id === this.activeSessionId) || null;
  }

  startNewChat() {
    this.stopSpeaking();
    this.activeSessionId = null;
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
        this.renderMessageBubble(msg.role, msg.text, msg.attachmentName);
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

  // ================= إرسال الرسائل إلى Gemini =================
  async sendMessage(rawText) {
    const text = (rawText || "").trim();
    if (!text && !this.pendingAttachment) return;

    if (!this.gasUrl) {
      document.getElementById("settings-modal")?.classList.add("open");
      this.renderErrorBubble("يرجى إدخال رابط Google Apps Script في الإعدادات أولاً.");
      return;
    }

    if (!this.gasUrl.includes("/exec")) {
      document.getElementById("settings-modal")?.classList.add("open");
      this.renderErrorBubble("الرابط المدخل غير صحيح. يجب استخدام رابط النشر الذي ينتهي بـ /exec وليس رابط /edit.");
      return;
    }

    if (this.isBusy) return;

    let typingNode = null;
    let timeoutId = null;

    try {
      this.isBusy = true;
      this.setBusyState(true);
      this.stopSpeaking();

      const welcome = document.getElementById("welcome-screen");
      if (welcome) welcome.style.display = "none";

      let session = this.getActiveSession();
      if (!session) {
        session = {
          id: "chat_" + Date.now(),
          title: (text || this.pendingAttachment?.name || "محادثة جديدة").slice(0, 42),
          messages: [],
          updatedAtLocal: new Date().toISOString()
        };
        this.sessions.unshift(session);
        this.activeSessionId = session.id;
      }

      if (!Array.isArray(session.messages)) {
        session.messages = [];
      }

      const currentAttachment = this.pendingAttachment;
      this.clearAttachment();

      const displayUserText = text || `تحليل الملف المرفق: ${currentAttachment?.name || "ملف"}`;
      this.renderMessageBubble("user", displayUserText, currentAttachment?.name);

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
      if (displayUserText) {
        currentParts.push({ text: displayUserText });
      }

      const apiContents = session.messages.slice(-6).map((m) => ({
        role: m.role,
        parts: [{ text: m.text }]
      }));
      apiContents.push({ role: "user", parts: currentParts });

      session.messages.push({
        role: "user",
        text: displayUserText,
        attachmentName: currentAttachment?.name || ""
      });
      session.updatedAtLocal = new Date().toISOString();
      this.saveLocalChats();
      this.renderSidebarHistory();

      typingNode = this.renderTypingIndicator();

      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), 55000);

      const activeModel = resolveValidModel(this.model, this.isOwnerUser());
      const baseProfile = (window.KARAM_AI_PROFILE || "").trim();
      const customPrompt = (this.systemPrompt || "").trim();
      const finalSystemInstruction =
        [baseProfile, customPrompt]
          .filter(Boolean)
          .join("\n\n---\nتعليمات إضافية مخصصة:\n") ||
        "أنت مساعد ذكاء اصطناعي ذكي ومفيد اسمك Karam AI. أجب باللغة العربية بوضوح وتنظيم واحترافية.";

      const response = await fetch(this.gasUrl, {
        method: "POST",
        redirect: "follow",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          model: activeModel,
          systemInstruction: finalSystemInstruction,
          contents: apiContents
        })
      });

      clearTimeout(timeoutId);
      timeoutId = null;

      const rawResponseText = await response.text();
      typingNode?.remove();
      typingNode = null;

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
        throw new Error(errMsg);
      }

      const replyText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim() || "لم يتم استلام رد من النموذج.";

      session.messages.push({ role: "model", text: replyText });
      session.updatedAtLocal = new Date().toISOString();
      this.saveLocalChats();

      this.renderMessageBubble("model", replyText);
      this.speakArabic(replyText);

      if (window.KaramFirebase?.isLoggedIn?.()) {
        window.KaramFirebase.saveChatSession(session).catch(() => {});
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
    } finally {
      this.isBusy = false;
      this.setBusyState(false);
    }
  }

  // ================= عرض الفقاعات وتنسيق Markdown =================
  renderMessageBubble(role, text, attachmentName = "") {
    const container = document.getElementById("chat-messages");
    if (!container) return;

    const row = document.createElement("div");
    row.className = `msg-row ${role}`;

    if (role === "user") {
      const bubble = document.createElement("div");
      bubble.className = "msg-bubble-user";

      if (attachmentName) {
        const tag = document.createElement("div");
        tag.className = "msg-attachment-tag";
        tag.innerHTML = `<i class="fa-solid fa-paperclip"></i> <span>${this.escapeHtml(attachmentName)}</span>`;
        bubble.appendChild(tag);
      }

      const textNode = document.createElement("div");
      textNode.textContent = text;
      bubble.appendChild(textNode);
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
      .replace(/>/g, "&gt;");
  }

  formatRichText(raw) {
    const codeBlocks = [];
    let processed = this.escapeHtml(raw).replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(`
        <div class="code-block-wrapper">
          <div class="code-block-header">
            <span>${lang || "code"}</span>
            <button type="button" class="copy-code-btn"><i class="fa-regular fa-copy"></i> نسخ</button>
          </div>
          <pre><code>${code.trim()}</code></pre>
        </div>
      `);
      return `__CODE_BLOCK_${idx}__`;
    });

    processed = processed
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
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

  // ================= المرفقات (صور مع ضغط تلقائي + ملفات نصية) =================
  handleFileSelected(file) {
    if (!file) return;
    const reader = new FileReader();

    if (file.type.startsWith("image/")) {
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1280;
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
          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          const base64 = dataUrl.split(",")[1] || "";

          this.pendingAttachment = {
            type: "image",
            name: file.name,
            mimeType: "image/jpeg",
            data: base64
          };
          this.showAttachmentPreview(file.name);
        };
        img.onerror = () => {
          const base64 = String(reader.result || "").split(",")[1] || "";
          this.pendingAttachment = {
            type: "image",
            name: file.name,
            mimeType: file.type,
            data: base64
          };
          this.showAttachmentPreview(file.name);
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
        this.showAttachmentPreview(file.name);
      };
      reader.readAsText(file);
    }
  }

  showAttachmentPreview(name) {
    const box = document.getElementById("attachment-preview");
    const nameEl = document.getElementById("attachment-name");
    if (nameEl) nameEl.textContent = name;
    if (box) box.style.display = "flex";
  }

  clearAttachment() {
    this.pendingAttachment = null;
    const box = document.getElementById("attachment-preview");
    const input = document.getElementById("file-input");
    if (box) box.style.display = "none";
    if (input) input.value = "";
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

  speakArabic(text, force = false) {
    if (!force && !this.voiceEnabled) return;
    if (!("speechSynthesis" in window)) return;

    this.stopSpeaking();
    const clean = text
      .replace(/```[\s\S]*?```/g, " كود برمجي ")
      .replace(/https?:\/\/\S+/g, "رابط")
      .replace(/[*#_`~>|[\]()]/g, " ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!clean) return;
    const chunks = clean.match(/[^.،؟!\n]{1,150}(?:[.،؟!\n]|$)/g) || [clean];
    this.isSpeaking = true;

    setTimeout(() => {
      if (!this.isSpeaking) return;
      let idx = 0;
      const speakNext = () => {
        if (!this.isSpeaking || idx >= chunks.length) {
          this.isSpeaking = false;
          return;
        }
        const u = new SpeechSynthesisUtterance(chunks[idx].trim());
        u.lang = this.arabicVoice?.lang || "ar-EG";
        if (this.arabicVoice) u.voice = this.arabicVoice;
        u.rate = this.voiceRate;
        u.onend = () => {
          idx++;
          speakNext();
        };
        u.onerror = () => {
          this.isSpeaking = false;
        };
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
      if (finalStr.trim()) this.sttConfirmed = `${this.sttConfirmed} ${finalStr}`.trim();
      const spoken = (this.sttConfirmed || interimStr).trim();
      if (input && spoken) {
        input.value = this.sttPrefix ? `${this.sttPrefix} ${spoken}`.trim() : spoken;
        this.autoResizeTextarea(input);
      }
    };

    rec.onerror = () => {
      this.isListening = false;
      document.getElementById("mic-btn")?.classList.remove("listening");
    };

    rec.onend = () => {
      this.isListening = false;
      document.getElementById("mic-btn")?.classList.remove("listening");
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
      this.gasUrl = resolveValidGasUrl(s.gasUrl);
      localStorage.setItem(this.keys.gasUrl, this.gasUrl);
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

    document.getElementById("open-settings-btn")?.addEventListener("click", () => {
      sidebar?.classList.remove("open");
      modal?.classList.add("open");
    });
    document.getElementById("header-settings-btn")?.addEventListener("click", () => modal?.classList.add("open"));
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

    document.querySelectorAll(".suggestion-card").forEach((card) => {
      card.addEventListener("click", () => {
        const prompt = card.getAttribute("data-prompt");
        if (prompt) this.sendMessage(prompt);
      });
    });

    document.getElementById("attach-btn")?.addEventListener("click", () => {
      document.getElementById("file-input")?.click();
    });

    document.getElementById("file-input")?.addEventListener("change", (e) => {
      this.handleFileSelected(e.target.files?.[0]);
    });

    document.getElementById("remove-attachment-btn")?.addEventListener("click", () => {
      this.clearAttachment();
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

    // أحداث المزامنة من Firebase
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
