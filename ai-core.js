/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI
 * تدعم: البحث الحي مع نماذج Google Apps Script + قراءة الروابط URL Context + بطاقات البحث + التبديل التلقائي
 */
(function () {
  "use strict";

  // يتم استبدال هذا الوسم تلقائياً بمفتاح GOOGLE_API_KEY أثناء البناء في GitHub Actions
  const BUILTIN_GOOGLE_API_KEY = "__GOOGLE_API_KEY__";
  const STORAGE_API_KEY = "karam_ai_google_api_key";

  const CORE_FLASH_MODEL = "gemini-3-flash-preview";
  const CORE_FALLBACK_MODEL = "gemini-2.5-flash";

  function resolveValidGoogleApiKey(candidateKey = "") {
    const metaKey =
      typeof document !== "undefined"
        ? document.querySelector('meta[name="google-api-key"]')?.getAttribute("content") || ""
        : "";

    let storedKey = "";
    try {
      storedKey = localStorage.getItem(STORAGE_API_KEY) || "";
    } catch (_) {}

    const candidates = [
      candidateKey,
      storedKey,
      window.GOOGLE_API_KEY,
      window.KARAM_ENV?.GOOGLE_API_KEY,
      window.KARAM_CONFIG?.GOOGLE_API_KEY,
      window.KARAM_CONFIG?.googleApiKey,
      metaKey,
      BUILTIN_GOOGLE_API_KEY
    ];

    for (const item of candidates) {
      const clean = String(item || "").trim();
      if (clean && !clean.includes("GOOGLE_API_KEY") && !clean.includes("{{")) {
        return clean;
      }
    }
    return "";
  }

  function extractDomain(urlStr, fallbackTitle = "") {
    try {
      const u = new URL(urlStr);
      if (u.hostname.includes("vertexaisearch.cloud.google.com") && fallbackTitle) {
        return fallbackTitle;
      }
      return u.hostname.replace(/^www\./, "");
    } catch (_) {
      return fallbackTitle || "web";
    }
  }

  function buildFaviconUrl(domain) {
    const cleanDomain = String(domain || "").replace(/[^a-zA-Z0-9.-]/g, "");
    if (!cleanDomain || !cleanDomain.includes(".")) return "";
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(cleanDomain)}&sz=128`;
  }

  function shouldTriggerLiveSearch(text) {
    const q = String(text || "").trim();
    if (q.length < 3) return false;
    // وجود رابط مباشر
    if (/https?:\/\/[^\s]+/i.test(q)) return true;
    // كلمات دالة على البحث أو الأخبار أو الأسعار أو العناوين أو المعلومات الحديثة
    const searchKeywords =
      /(ابحث|بحث|جوجل|google|سعر|أسعار|اسعار|اليوم|الآن|الان|أخبار|اخبار|حديث|جديد|عنوان|موقع|مكان|خريطة|نتيجة|مباراة|طقس|دولار|ذهب|تحديث|إصدار|مواصفات|من هو|ما هو|كم سعر|أين|اين|رابط|لينك|2025|2026)/i;
    return searchKeywords.test(q);
  }

  class KaramAiCore {
    constructor() {
      this.apiKey = resolveValidGoogleApiKey();
      this._lastSearchCache = { query: "", time: 0, result: null };
      window.KARAM_ENV = Object.assign({}, window.KARAM_ENV, {
        GOOGLE_API_KEY: this.apiKey
      });
    }

    getApiKey() {
      this.apiKey = resolveValidGoogleApiKey(this.apiKey);
      return this.apiKey;
    }

    setApiKey(newKey) {
      const valid = resolveValidGoogleApiKey(newKey);
      if (valid) {
        this.apiKey = valid;
        try {
          localStorage.setItem(STORAGE_API_KEY, valid);
        } catch (_) {}
        window.KARAM_ENV = Object.assign({}, window.KARAM_ENV, {
          GOOGLE_API_KEY: valid
        });
      }
      return this.apiKey;
    }

    hasApiKey() {
      return Boolean(this.getApiKey());
    }

    // ================= البحث الحي عبر Google Search + URL Context =================
    async searchWithGoogleApiKey(cleanQuery) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        return { status: "error", message: "مفتاح GOOGLE_API_KEY غير متوفر." };
      }

      const normalizedQuery = String(cleanQuery || "").trim();
      const now = Date.now();
      if (
        this._lastSearchCache.query === normalizedQuery &&
        now - this._lastSearchCache.time < 15000 &&
        this._lastSearchCache.result
      ) {
        return this._lastSearchCache.result;
      }

      const today = new Date().toISOString().split("T")[0];
      const hasUrl = /https?:\/\/[^\s]+/i.test(normalizedQuery);
      const toolConfigs = hasUrl
        ? [[{ google_search: {} }, { url_context: {} }], [{ google_search: {} }]]
        : [[{ google_search: {} }]];

      const candidateModels = [CORE_FLASH_MODEL, CORE_FALLBACK_MODEL];
      let lastError = "تعذر البحث عبر Google API.";

      for (const modelName of candidateModels) {
        for (const toolsList of toolConfigs) {
          try {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(endpoint, {
              method: "POST",
              cache: "no-store",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        text: `تاريخ اليوم هو ${today}. ابحث في الإنترنت الآن (واقرأ محتوى أي رابط مرفق بدقة) وقدم أحدث النتائج والحقائق والأرقام والعناوين بوضوح حول:\n${normalizedQuery}`
                      }
                    ]
                  }
                ],
                tools: toolsList
              })
            });

            const data = await res.json();
            if (!res.ok || data.error) {
              lastError = data.error?.message || `خطأ في Google API (${res.status})`;
              continue;
            }

            const candidate = data?.candidates?.[0] || {};
            const summaryText = (candidate?.content?.parts || [])
              .map((p) => p.text || "")
              .join("")
              .trim();

            const chunks = candidate?.groundingMetadata?.groundingChunks || [];
            const supports = candidate?.groundingMetadata?.groundingSupports || [];
            const items = [];
            const seenKeys = new Set();

            chunks.forEach((ch, idx) => {
              const uri = ch?.web?.uri || "";
              const rawTitle = ch?.web?.title || "";
              const domain = extractDomain(uri, rawTitle);
              const dedupeKey = uri || domain;

              if (uri && !seenKeys.has(dedupeKey)) {
                seenKeys.add(dedupeKey);

                // استخراج المقتطف المرتبط بهذا المصدر تحديداً إن وُجد
                const chunkSnippet = supports
                  .filter((s) => Array.isArray(s.groundingChunkIndices) && s.groundingChunkIndices.includes(idx))
                  .map((s) => s?.segment?.text || "")
                  .join(" ")
                  .trim();

                items.push({
                  title: rawTitle && rawTitle !== domain ? rawTitle : `نتيجة من ${domain}`,
                  link: uri,
                  url: uri,
                  displayLink: domain,
                  source: domain,
                  thumbnail: buildFaviconUrl(domain),
                  image: buildFaviconUrl(domain),
                  snippet: chunkSnippet || (items.length === 0 ? summaryText : `مصدر موثق: ${domain}`)
                });
              }
            });

            const limitedItems = items.slice(0, 6);

            if (summaryText && limitedItems.length === 0) {
              limitedItems.push({
                title: `نتيجة بحث جوجل الحية: ${normalizedQuery}`,
                link: `https://www.google.com/search?q=${encodeURIComponent(normalizedQuery)}`,
                url: `https://www.google.com/search?q=${encodeURIComponent(normalizedQuery)}`,
                displayLink: "google.com",
                source: "Google Search",
                thumbnail: buildFaviconUrl("google.com"),
                image: buildFaviconUrl("google.com"),
                snippet: summaryText
              });
            }

            const finalResult = {
              status: "success",
              searchQuery: normalizedQuery,
              mediaType: "web",
              summary: summaryText,
              items: limitedItems
            };

            this._lastSearchCache = { query: normalizedQuery, time: Date.now(), result: finalResult };
            return finalResult;
          } catch (err) {
            lastError = err?.message || lastError;
          }
        }
      }

      return { status: "error", message: lastError };
    }

    // ================= عرض بطاقات البحث في الواجهة مثل اليوتيوب والصور =================
    renderWebSearchCards(searchResult, assistant) {
      if (!searchResult || !Array.isArray(searchResult.items) || searchResult.items.length === 0) return;

      // 1) إذا كان التطبيق يملك دالة مدمجة لعرض البطاقات نمررها له أولاً
      const renderFn =
        assistant?.renderSearchCards ||
        assistant?.displaySearchResults ||
        assistant?.appendMediaCards ||
        assistant?.renderMediaCards;

      if (typeof renderFn === "function") {
        try {
          renderFn.call(assistant, searchResult);
          return;
        } catch (_) {}
      }

      // 2) عارض بطاقات احترافي متوافق مع هوية Karam AI (داكن + ذهبي)
      if (typeof document === "undefined") return;

      const chatContainer =
        document.querySelector("#chatMessages, #messagesContainer, #chat-box, .messages-container, main") ||
        document.body;

      if (!chatContainer) return;

      const wrapper = document.createElement("div");
      wrapper.className = "karam-web-cards-strip";
      wrapper.setAttribute("dir", "rtl");
      wrapper.style.cssText = [
        "display:flex",
        "gap:10px",
        "overflow-x:auto",
        "padding:10px 4px",
        "margin:8px 0",
        "scrollbar-width:thin",
        "-webkit-overflow-scrolling:touch"
      ].join(";");

      searchResult.items.forEach((item) => {
        const card = document.createElement("a");
        card.href = item.link || item.url || "#";
        card.target = "_blank";
        card.rel = "noopener noreferrer";
        card.style.cssText = [
          "flex:0 0 230px",
          "background:#0f172a",
          "border:1px solid rgba(245,158,11,0.35)",
          "border-radius:12px",
          "padding:10px 12px",
          "text-decoration:none",
          "color:#f8fafc",
          "display:flex",
          "flex-direction:column",
          "justify-content:space-between",
          "gap:6px",
          "box-shadow:0 4px 12px rgba(0,0,0,0.35)"
        ].join(";");

        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;gap:8px;";

        if (item.thumbnail) {
          const icon = document.createElement("img");
          icon.src = item.thumbnail;
          icon.alt = "";
          icon.style.cssText = "width:20px;height:20px;border-radius:4px;object-fit:contain;background:#1e293b;";
          icon.onerror = function () {
            this.style.display = "none";
          };
          header.appendChild(icon);
        }

        const domainEl = document.createElement("span");
        domainEl.textContent = item.displayLink || "مصدر ويب";
        domainEl.style.cssText =
          "font-size:11px;color:#f59e0b;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
        header.appendChild(domainEl);

        const titleEl = document.createElement("div");
        titleEl.textContent = item.title || "نتيجة بحث";
        titleEl.style.cssText =
          "font-size:13px;font-weight:700;line-height:1.4;color:#ffffff;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;";

        const snippetEl = document.createElement("div");
        snippetEl.textContent = item.snippet || "";
        snippetEl.style.cssText =
          "font-size:11.5px;line-height:1.45;color:#cbd5e1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;";

        card.appendChild(header);
        card.appendChild(titleEl);
        if (item.snippet) card.appendChild(snippetEl);
        wrapper.appendChild(card);
      });

      chatContainer.appendChild(wrapper);
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }

    // ================= الاتصال المباشر بنموذج Gemini عند تعطل GAS =================
    async requestDirectGeminiApi(primaryModel, systemInstruction, apiContents, signal, assistant = null) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error("مفتاح GOOGLE_API_KEY غير مضبوط.");
      }

      const modelsToTry = Array.from(
        new Set([primaryModel, CORE_FLASH_MODEL, CORE_FALLBACK_MODEL].filter(Boolean))
      );

      let lastError = null;

      for (const modelName of modelsToTry) {
        for (const toolsList of [[{ google_search: {} }, { url_context: {} }], [{ google_search: {} }], []]) {
          try {
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const bodyPayload = {
              contents: apiContents
            };
            if (systemInstruction) {
              bodyPayload.systemInstruction = {
                parts: [{ text: systemInstruction }]
              };
            }
            if (toolsList.length > 0) {
              bodyPayload.tools = toolsList;
            }

            const response = await fetch(endpoint, {
              method: "POST",
              cache: "no-store",
              signal,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(bodyPayload)
            });

            const rawText = await response.text();
            let data;
            try {
              data = JSON.parse(rawText);
            } catch (_) {
              lastError = new Error("استجابة غير صالحة من Google API.");
              continue;
            }

            if (!response.ok || data.error) {
              const errMsg =
                typeof data.error === "string"
                  ? data.error
                  : data.error?.message || `خطأ في Google API (${response.status})`;
              lastError = new Error(errMsg);
              continue;
            }

            // استخراج وعرض بطاقات المصادر إن عادت مع الرد المباشر
            const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            if (chunks.length > 0) {
              const cardItems = [];
              const seen = new Set();
              chunks.forEach((ch) => {
                const uri = ch?.web?.uri || "";
                const rawTitle = ch?.web?.title || "";
                const domain = extractDomain(uri, rawTitle);
                if (uri && !seen.has(uri)) {
                  seen.add(uri);
                  cardItems.push({
                    title: rawTitle && rawTitle !== domain ? rawTitle : `نتيجة من ${domain}`,
                    link: uri,
                    url: uri,
                    displayLink: domain,
                    thumbnail: buildFaviconUrl(domain),
                    snippet: `مصدر موثق: ${domain}`
                  });
                }
              });
              if (cardItems.length > 0) {
                this.renderWebSearchCards({ mediaType: "web", items: cardItems.slice(0, 6) }, assistant);
              }
            }

            return data;
          } catch (err) {
            if (err?.name === "AbortError") throw err;
            lastError = err;
          }
        }
      }

      throw lastError || new Error("تعذر الاتصال بـ Google API.");
    }

    // ================= ربط النواة تلقائياً بمحرك KaramAI =================
    attachToAssistant(assistant) {
      if (!assistant || assistant.__karamCoreAttached) return;
      assistant.__karamCoreAttached = true;
      assistant.googleApiKey = this.getApiKey();

      const core = this;

      // 1) مزامنة المفتاح من الإعدادات
      if (typeof assistant.applySettings === "function") {
        const origApplySettings = assistant.applySettings.bind(assistant);
        assistant.applySettings = function (s) {
          if (s && typeof s.googleApiKey === "string") {
            assistant.googleApiKey = core.setApiKey(s.googleApiKey);
          }
          return origApplySettings(s);
        };
      }

      // 2) ترقية البحث الحي ليعمل بالتوازي مع GAS ويعرض بطاقات الويب مثل اليوتيوب والصور
      if (typeof assistant.searchGoogleWeb === "function") {
        const origSearchGoogleWeb = assistant.searchGoogleWeb.bind(assistant);
        assistant.searchGoogleWeb = async function (query, type = "web") {
          if (type !== "web") {
            return await origSearchGoogleWeb(query, type);
          }

          const cleanQ = String(query || "").trim();
          const [gasSettled, apiSettled] = await Promise.allSettled([
            origSearchGoogleWeb(cleanQ, "web"),
            core.hasApiKey() ? core.searchWithGoogleApiKey(cleanQ) : Promise.resolve(null)
          ]);

          const gasRes = gasSettled.status === "fulfilled" ? gasSettled.value : null;
          const apiRes = apiSettled.status === "fulfilled" ? apiSettled.value : null;

          const gasItems = Array.isArray(gasRes?.items) ? gasRes.items : [];
          const apiItems = Array.isArray(apiRes?.items) ? apiRes.items : [];

          if (apiItems.length > 0 || gasItems.length > 0) {
            const merged = [...apiItems, ...gasItems].slice(0, 8);
            const finalObj = {
              status: "success",
              searchQuery: cleanQ,
              mediaType: "web",
              summary: apiRes?.summary || "",
              items: merged
            };
            // إذا لم يقم التطبيق الأصلي بعرض البطاقات تلقائياً نعرضها هنا
            if (gasItems.length === 0) {
              core.renderWebSearchCards(finalObj, assistant);
            }
            return finalObj;
          }

          return gasRes || apiRes || { status: "error", message: "لم يتم العثور على نتائج." };
        };
      }

      // 3) إشراك البحث الحي مع جميع النماذج المرتبطة بـ Google Apps Script + التبديل التلقائي عند تعطل GAS
      if (typeof assistant.requestModelWithFallback === "function") {
        const origRequestModel = assistant.requestModelWithFallback.bind(assistant);
        assistant.requestModelWithFallback = async function (primaryModel, systemInstruction, apiContents, signal) {
          let enrichedSystemInstruction = systemInstruction || "";

          // استخراج آخر رسالة من المستخدم
          const lastUserMsg = Array.isArray(apiContents)
            ? [...apiContents].reverse().find((m) => m && m.role === "user")
            : null;
          const userText = (lastUserMsg?.parts || [])
            .map((p) => p?.text || "")
            .join(" ")
            .trim();

          // تنفيذ البحث الحي وتمرير نتائجه لكل النماذج المرتبطة بسكربت جوجل + عرض البطاقات
          if (core.hasApiKey() && shouldTriggerLiveSearch(userText)) {
            try {
              const liveSearch = await core.searchWithGoogleApiKey(userText);
              if (Array.isArray(liveSearch?.items) && liveSearch.items.length > 0) {
                core.renderWebSearchCards(liveSearch, assistant);

                const today = new Date().toISOString().split("T")[0];
                const sourcesContext = liveSearch.items
                  .map((it, i) => `${i + 1}. [${it.displayLink}] ${it.title}: ${it.snippet} (${it.link})`)
                  .join("\n");

                enrichedSystemInstruction +=
                  `\n\n[نتائج البحث الحي المحدثة من الإنترنت بتاريخ ${today}]:\n` +
                  `${liveSearch.summary ? "ملخص البحث: " + liveSearch.summary + "\n" : ""}` +
                  `المصادر:\n${sourcesContext}\n` +
                  `اعتمد على هذه البيانات الحديثة في إجابتك بدقة.`;
              }
            } catch (_) {}
          }

          try {
            return await origRequestModel(primaryModel, enrichedSystemInstruction, apiContents, signal);
          } catch (err) {
            if (err?.name === "AbortError" || !core.hasApiKey()) {
              throw err;
            }
            return await core.requestDirectGeminiApi(
              primaryModel,
              enrichedSystemInstruction,
              apiContents,
              signal,
              assistant
            );
          }
        };
      }
    }
  }

  const coreInstance = new KaramAiCore();
  window.KaramCore = coreInstance;

  function tryBind() {
    if (window.KaramAI) {
      coreInstance.attachToAssistant(window.KaramAI);
      return true;
    }
    return false;
  }

  if (!tryBind()) {
    document.addEventListener("DOMContentLoaded", () => {
      if (!tryBind()) {
        setTimeout(tryBind, 50);
      }
    });
  }
})();
