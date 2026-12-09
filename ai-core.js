/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI (تدعم GOOGLE_API_KEY + البحث الحي Google Search Grounding + التبديل التلقائي عند تعطل GAS)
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

  class KaramAiCore {
    constructor() {
      this.apiKey = resolveValidGoogleApiKey();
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

    // ================= البحث الحي عبر Google Search Grounding =================
    async searchWithGoogleApiKey(cleanQuery) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        return { status: "error", message: "مفتاح GOOGLE_API_KEY غير متوفر." };
      }

      const candidateModels = [CORE_FLASH_MODEL, CORE_FALLBACK_MODEL];
      let lastError = "تعذر البحث عبر Google API.";

      for (const modelName of candidateModels) {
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
                      text: `ابحث في الإنترنت الآن وقدم أحدث النتائج والحقائق والأرقام بدقة ووضوح حول: ${cleanQuery}`
                    }
                  ]
                }
              ],
              tools: [{ google_search: {} }]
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
          const items = [];
          const seenUris = new Set();

          for (const ch of chunks) {
            const uri = ch?.web?.uri || "";
            const title = ch?.web?.title || "مصدر بحث جوجل";
            if (uri && !seenUris.has(uri)) {
              seenUris.add(uri);
              items.push({
                title,
                link: uri,
                snippet: ""
              });
            }
            if (items.length >= 5) break;
          }

          if (summaryText) {
            if (items.length > 0) {
              items[0].snippet = summaryText;
            } else {
              items.push({
                title: `نتيجة بحث جوجل الحية: ${cleanQuery}`,
                link: `https://www.google.com/search?q=${encodeURIComponent(cleanQuery)}`,
                snippet: summaryText
              });
            }
          }

          return {
            searchQuery: cleanQuery,
            mediaType: "web",
            items
          };
        } catch (err) {
          lastError = err?.message || lastError;
        }
      }

      return { status: "error", message: lastError };
    }

    // ================= الاتصال المباشر بنموذج Gemini عند تعطل GAS =================
    async requestDirectGeminiApi(primaryModel, systemInstruction, apiContents, signal) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error("مفتاح GOOGLE_API_KEY غير مضبوط.");
      }

      const modelsToTry = Array.from(
        new Set([primaryModel, CORE_FLASH_MODEL, CORE_FALLBACK_MODEL].filter(Boolean))
      );

      let lastError = null;

      for (const modelName of modelsToTry) {
        for (const useSearchTool of [true, false]) {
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
            if (useSearchTool) {
              bodyPayload.tools = [{ google_search: {} }];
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

      // 1) ربط الإعدادات لمزامنة المفتاح إن وُجد
      if (typeof assistant.applySettings === "function") {
        const origApplySettings = assistant.applySettings.bind(assistant);
        assistant.applySettings = function (s) {
          if (s && typeof s.googleApiKey === "string") {
            assistant.googleApiKey = core.setApiKey(s.googleApiKey);
          }
          return origApplySettings(s);
        };
      }

      // 2) ترقية البحث الحي ليدعم Google API Key بجانب GAS
      if (typeof assistant.searchGoogleWeb === "function") {
        const origSearchGoogleWeb = assistant.searchGoogleWeb.bind(assistant);
        assistant.searchGoogleWeb = async function (query, type = "web") {
          const res = await origSearchGoogleWeb(query, type);
          if (type !== "web") return res;

          const hasItems = Array.isArray(res?.items) && res.items.length > 0;
          if (hasItems || !core.hasApiKey()) {
            return res;
          }

          const apiRes = await core.searchWithGoogleApiKey(String(query || "").trim());
          if (Array.isArray(apiRes?.items) && apiRes.items.length > 0) {
            return apiRes;
          }
          return res?.status === "error" ? res : apiRes;
        };
      }

      // 3) ترقية طلبات النموذج للانتقال التلقائي إلى GOOGLE_API_KEY عند تعطل GAS أو نفاد حصته
      if (typeof assistant.requestModelWithFallback === "function") {
        const origRequestModel = assistant.requestModelWithFallback.bind(assistant);
        assistant.requestModelWithFallback = async function (primaryModel, systemInstruction, apiContents, signal) {
          try {
            return await origRequestModel(primaryModel, systemInstruction, apiContents, signal);
          } catch (err) {
            if (err?.name === "AbortError" || !core.hasApiKey()) {
              throw err;
            }
            return await core.requestDirectGeminiApi(primaryModel, systemInstruction, apiContents, signal);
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
