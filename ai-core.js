/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI
 * متوافقة بالكامل مع ai-engine.js (دعم خرائط جوجل Google Maps + منع التحويل الخاطئ ليوتيوب + عرض البطاقات داخل فقاعة الرد + قراءة الروابط)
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

  function hasExplicitYouTubeIntent(text) {
    const q = String(text || "").trim();
    return /(?:يوتيوب|يتيوب|youtube|youtu\.be|فيديو|فيديوهات|مقطع|قناة\s+يوتيوب)/i.test(q);
  }

  function hasMapsIntent(text) {
    const q = String(text || "").trim();
    if (q.length < 3 || hasExplicitYouTubeIntent(q)) return false;
    return /(?:جوجل\s*ماب|قوقل\s*ماب|خرائط\s*جوجل|خرائط\s*قوقل|على\s*الخريطة|في\s*الخريطة|google\s*maps?|maps\.google|maps\.app\.goo\.gl|أقرب|اقرب|اتجاهات|لوكيشن|location|إحداثيات|احداثيات|عنوان|عناوين|موقع|مكان|فرع|فروع)/i.test(q);
  }

  function hasUrlOrAddressIntent(text) {
    const q = String(text || "").trim();
    if (q.length < 3) return false;
    if (/https?:\/\/[^\s]+/i.test(q)) return true;
    if (hasMapsIntent(q)) return true;
    return /(?:تليفون|رقم\s+هاتف|من\s+هو|ما\s+هو|مواصفات|تحديث|إصدار|رابط|لينك|2025|2026)/i.test(q);
  }

  function extractCleanPlaceQuery(text) {
    return String(text || "")
      .replace(/(?:ابحث|دور|هات|اعرض|وريني|فين|أين|اين)\s*(?:لي\s*)?(?:في|على|بـ|ب)?\s*(?:جوجل\s*ماب|قوقل\s*ماب|خرائط\s*جوجل|خرائط\s*قوقل|google\s*maps?)\s*(?:عن)?/gi, "")
      .replace(/^(?:عن|على|في)\s+/i, "")
      .trim() || String(text || "").trim();
  }

  function buildGoogleMapsUrl(placeQuery, rawUri = "") {
    if (rawUri && /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(rawUri)) {
      return rawUri;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery)}`;
  }

  class KaramAiCore {
    constructor() {
      this.apiKey = resolveValidGoogleApiKey();
      this._lastSearchCache = { key: "", time: 0, result: null };
      this._turnSearchExecutedAt = 0;
      this._pendingCardsItems = null;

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

    // ================= البحث الحي عبر Google Search + Google Maps + URL Context =================
    async searchWithGoogleApiKey(cleanQuery, options = {}) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        return { status: "error", message: "مفتاح GOOGLE_API_KEY غير متوفر." };
      }

      const normalizedQuery = String(cleanQuery || "").trim();
      const isMaps = Boolean(options.forceMaps || hasMapsIntent(normalizedQuery));
      const cacheKey = `${isMaps ? "maps:" : "web:"}${normalizedQuery}`;
      const now = Date.now();

      if (
        this._lastSearchCache.key === cacheKey &&
        now - this._lastSearchCache.time < 20000 &&
        this._lastSearchCache.result
      ) {
        return this._lastSearchCache.result;
      }

      const today = new Date().toISOString().split("T")[0];
      const hasUrl = /https?:\/\/[^\s]+/i.test(normalizedQuery);
      const placeQuery = isMaps ? extractCleanPlaceQuery(normalizedQuery) : normalizedQuery;

      let toolConfigs;
      if (isMaps) {
        toolConfigs = [
          [{ google_maps: {} }, { google_search: {} }],
          [{ google_search: {} }]
        ];
      } else if (hasUrl) {
        toolConfigs = [
          [{ google_search: {} }, { url_context: {} }],
          [{ google_search: {} }]
        ];
      } else {
        toolConfigs = [[{ google_search: {} }]];
      }

      const promptText = isMaps
        ? `تاريخ اليوم هو ${today}. ابحث في خرائط جوجل (Google Maps - site:google.com/maps) الآن عن المكان أو النشاط التالي: "${placeQuery}"\n` +
          `الطلب الأصلي: ${normalizedQuery}\n` +
          `قدم اسم المكان الدقيق كما هو مسجل على خرائط جوجل، العنوان التفصيلي، المدينة/المنطقة، رقم الهاتف، مواعيد العمل، التقييم، ورابط الموقع على خرائط جوجل.`
        : `تاريخ اليوم هو ${today}. ابحث في الإنترنت الآن (واقرأ محتوى أي رابط مرفق بدقة) وقدم أحدث النتائج والحقائق والأرقام والعناوين بوضوح حول:\n${normalizedQuery}`;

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
                    parts: [{ text: promptText }]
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
              // 1) استخراج نتائج خرائط جوجل المباشرة (groundingChunks.maps)
              if (ch?.maps) {
                const mapTitle = ch.maps.title || placeQuery;
                const mapUri = buildGoogleMapsUrl(mapTitle, ch.maps.uri || "");
                const mapKey = ch.maps.placeId || mapUri;
                if (!seenKeys.has(mapKey)) {
                  seenKeys.add(mapKey);
                  items.push({
                    title: mapTitle,
                    link: mapUri,
                    url: mapUri,
                    displayLink: "maps.google.com",
                    source: "Google Maps",
                    isMap: true,
                    thumbnail: buildFaviconUrl("maps.google.com"),
                    snippet: summaryText || `موقع مسجل على خرائط جوجل: ${mapTitle}`
                  });
                }
                return;
              }

              // 2) استخراج نتائج الويب / صفحات خرائط جوجل المفهرسة
              const uri = ch?.web?.uri || "";
              const rawTitle = ch?.web?.title || "";
              const domain = extractDomain(uri, rawTitle);
              const isMapWebResult =
                isMaps ||
                /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(uri) ||
                /خرائط\s*Google|Google\s*Maps/i.test(rawTitle);

              const finalUri = isMapWebResult
                ? buildGoogleMapsUrl(rawTitle || placeQuery, uri)
                : uri;
              const dedupeKey = finalUri || domain;

              if (finalUri && !seenKeys.has(dedupeKey)) {
                seenKeys.add(dedupeKey);

                const chunkSnippet = supports
                  .filter((s) => Array.isArray(s.groundingChunkIndices) && s.groundingChunkIndices.includes(idx))
                  .map((s) => s?.segment?.text || "")
                  .join(" ")
                  .trim();

                items.push({
                  title: rawTitle && rawTitle !== domain ? rawTitle : (isMapWebResult ? placeQuery : `نتيجة من ${domain}`),
                  link: finalUri,
                  url: finalUri,
                  displayLink: isMapWebResult ? "maps.google.com" : domain,
                  source: isMapWebResult ? "Google Maps" : domain,
                  isMap: isMapWebResult,
                  thumbnail: buildFaviconUrl(isMapWebResult ? "maps.google.com" : domain),
                  snippet: chunkSnippet || (items.length === 0 ? summaryText : (isMapWebResult ? `عرض الموقع على خرائط جوجل` : `مصدر موثق: ${domain}`))
                });
              }
            });

            const limitedItems = items.slice(0, 6);

            if (summaryText && limitedItems.length === 0) {
              const fallbackUrl = isMaps
                ? buildGoogleMapsUrl(placeQuery)
                : `https://www.google.com/search?q=${encodeURIComponent(normalizedQuery)}`;

              limitedItems.push({
                title: isMaps ? `📍 ${placeQuery} - خرائط جوجل` : `نتيجة بحث جوجل الحية: ${normalizedQuery}`,
                link: fallbackUrl,
                url: fallbackUrl,
                displayLink: isMaps ? "maps.google.com" : "google.com",
                source: isMaps ? "Google Maps" : "Google Search",
                isMap: isMaps,
                thumbnail: buildFaviconUrl(isMaps ? "maps.google.com" : "google.com"),
                snippet: summaryText
              });
            }

            const finalResult = {
              status: "success",
              searchQuery: normalizedQuery,
              mediaType: isMaps ? "maps" : "web",
              summary: summaryText,
              items: limitedItems
            };

            this._lastSearchCache = { key: cacheKey, time: Date.now(), result: finalResult };
            return finalResult;
          } catch (err) {
            lastError = err?.message || lastError;
          }
        }
      }

      return { status: "error", message: lastError };
    }

    // ================= بناء شريط بطاقات البحث لإدراجه داخل فقاعة الرد =================
    buildSearchCardsElement(items) {
      if (!Array.isArray(items) || items.length === 0 || typeof document === "undefined") return null;

      const wrapper = document.createElement("div");
      wrapper.className = "karam-web-cards-strip";
      wrapper.setAttribute("dir", "rtl");
      wrapper.style.cssText = [
        "display:flex",
        "gap:10px",
        "overflow-x:auto",
        "padding:8px 2px 10px",
        "margin:10px 0 6px",
        "scrollbar-width:thin",
        "-webkit-overflow-scrolling:touch"
      ].join(";");

      items.forEach((item) => {
        const isMap = Boolean(item.isMap || /maps\.google\.|google\.com\/maps/i.test(item.link || ""));
        const domain = isMap ? "خرائط جوجل (Google Maps)" : (item.displayLink || extractDomain(item.link || item.url || "", item.title || ""));
        const thumb = item.thumbnail || buildFaviconUrl(isMap ? "maps.google.com" : domain);

        const card = document.createElement("a");
        card.href = item.link || item.url || "#";
        card.target = "_blank";
        card.rel = "noopener noreferrer";
        card.style.cssText = [
          "flex:0 0 230px",
          "background:#0f172a",
          isMap ? "border:1px solid rgba(34,197,94,0.55)" : "border:1px solid rgba(245,158,11,0.38)",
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
        header.style.cssText = "display:flex;align-items:center;gap:7px;";

        if (thumb) {
          const icon = document.createElement("img");
          icon.src = thumb;
          icon.alt = "";
          icon.style.cssText = "width:18px;height:18px;border-radius:4px;object-fit:contain;background:#1e293b;flex-shrink:0;";
          icon.onerror = function () {
            this.style.display = "none";
          };
          header.appendChild(icon);
        }

        const domainEl = document.createElement("span");
        domainEl.textContent = domain || "مصدر ويب";
        domainEl.style.cssText = `font-size:11px;color:${isMap ? "#4ade80" : "#f59e0b"};font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
        header.appendChild(domainEl);

        const titleEl = document.createElement("div");
        titleEl.textContent = item.title || "نتيجة بحث";
        titleEl.style.cssText =
          "font-size:12.5px;font-weight:700;line-height:1.4;color:#ffffff;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;";

        const snippetEl = document.createElement("div");
        snippetEl.textContent = item.snippet || "";
        snippetEl.style.cssText =
          "font-size:11px;line-height:1.45;color:#cbd5e1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;";

        card.appendChild(header);
        card.appendChild(titleEl);
        if (item.snippet) card.appendChild(snippetEl);

        if (isMap) {
          const mapBadge = document.createElement("div");
          mapBadge.textContent = "📍 فتح الموقع في خرائط جوجل ↗";
          mapBadge.style.cssText =
            "margin-top:4px;font-size:11px;font-weight:700;color:#4ade80;background:rgba(34,197,94,0.12);padding:4px 8px;border-radius:6px;text-align:center;";
          card.appendChild(mapBadge);
        }

        wrapper.appendChild(card);
      });

      return wrapper;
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
        for (const toolsList of [
          [{ google_maps: {} }, { google_search: {} }],
          [{ google_search: {} }, { url_context: {} }],
          [{ google_search: {} }],
          []
        ]) {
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

            const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            if (chunks.length > 0 && !this._pendingCardsItems) {
              const cardItems = [];
              const seen = new Set();
              chunks.forEach((ch) => {
                if (ch?.maps) {
                  const mTitle = ch.maps.title || "موقع على خرائط جوجل";
                  const mUri = buildGoogleMapsUrl(mTitle, ch.maps.uri || "");
                  if (!seen.has(mUri)) {
                    seen.add(mUri);
                    cardItems.push({
                      title: mTitle,
                      link: mUri,
                      url: mUri,
                      displayLink: "maps.google.com",
                      isMap: true,
                      thumbnail: buildFaviconUrl("maps.google.com"),
                      snippet: "موقع مسجل على خرائط جوجل"
                    });
                  }
                  return;
                }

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
                this._pendingCardsItems = cardItems.slice(0, 6);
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

    // ================= ربط النواة تلقائياً بمحرك KaramAI بدون أي تضارب =================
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

      // 2) توسيع اكتشاف البحث الحي ليشمل خرائط جوجل والروابط والعناوين والأماكن
      if (typeof assistant.isRealTimeQuery === "function") {
        const origIsRealTime = assistant.isRealTimeQuery.bind(assistant);
        assistant.isRealTimeQuery = function (text, session) {
          if (origIsRealTime(text, session)) return true;
          if (core.hasApiKey() && hasUrlOrAddressIntent(text)) return true;
          return false;
        };
      }

      // 3) اعتراض بحث خرائط جوجل ومنع تحويله إلى يوتيوب + ترقية البحث الحي
      if (typeof assistant.searchGoogleWeb === "function") {
        const origSearchGoogleWeb = assistant.searchGoogleWeb.bind(assistant);
        assistant.searchGoogleWeb = async function (query, type = "web") {
          const cleanQ = String(query || "").trim();
          const isMapsRequest = type === "maps" || hasMapsIntent(cleanQ);

          // إذا كان الطلب يخص خرائط جوجل (حتى لو مرره المحرك بالخطأ كـ youtube)، نمنع YouTube ونبحث في الخرائط
          if (isMapsRequest && !hasExplicitYouTubeIntent(cleanQ)) {
            core._turnSearchExecutedAt = Date.now();
            if (core.hasApiKey()) {
              const mapRes = await core.searchWithGoogleApiKey(cleanQ, { forceMaps: true });
              if (mapRes?.status === "success" && Array.isArray(mapRes.items) && mapRes.items.length > 0) {
                core._pendingCardsItems = mapRes.items;
                return mapRes;
              }
            }
            const placeQ = extractCleanPlaceQuery(cleanQ);
            const directMapUrl = buildGoogleMapsUrl(placeQ);
            const fallbackMapItem = [
              {
                title: `📍 ${placeQ} - خرائط جوجل`,
                link: directMapUrl,
                url: directMapUrl,
                displayLink: "maps.google.com",
                source: "Google Maps",
                isMap: true,
                thumbnail: buildFaviconUrl("maps.google.com"),
                snippet: `اضغط لفتح موقع "${placeQ}" مباشرة على خرائط جوجل.`
              }
            ];
            core._pendingCardsItems = fallbackMapItem;
            return {
              status: "success",
              searchQuery: cleanQ,
              mediaType: "maps",
              summary: "",
              items: fallbackMapItem
            };
          }

          if (type !== "web") {
            return await origSearchGoogleWeb(query, type);
          }

          core._turnSearchExecutedAt = Date.now();

          const [gasSettled, apiSettled] = await Promise.allSettled([
            origSearchGoogleWeb(cleanQ, "web"),
            core.hasApiKey() ? core.searchWithGoogleApiKey(cleanQ) : Promise.resolve(null)
          ]);

          const gasRes = gasSettled.status === "fulfilled" ? gasSettled.value : null;
          const apiRes = apiSettled.status === "fulfilled" ? apiSettled.value : null;

          const gasItems = Array.isArray(gasRes?.items) ? gasRes.items : [];
          const apiItems = Array.isArray(apiRes?.items) ? apiRes.items : [];

          if (apiItems.length > 0 || gasItems.length > 0) {
            const seenLinks = new Set();
            const merged = [];
            [...apiItems, ...gasItems].forEach((it) => {
              const key = it.link || it.title;
              if (key && !seenLinks.has(key)) {
                seenLinks.add(key);
                merged.push(it);
              }
            });

            const limited = merged.slice(0, 6);
            core._pendingCardsItems = limited;

            return {
              status: "success",
              searchQuery: cleanQ,
              mediaType: "web",
              summary: apiRes?.summary || "",
              items: limited
            };
          }

          return gasRes || apiRes || { status: "error", message: "لم يتم العثور على نتائج." };
        };
      }

      // 4) تمرير نتائج البحث والخرائط لكل نماذج GAS + التبديل المباشر عند تعطل GAS
      if (typeof assistant.requestModelWithFallback === "function") {
        const origRequestModel = assistant.requestModelWithFallback.bind(assistant);
        assistant.requestModelWithFallback = async function (primaryModel, systemInstruction, apiContents, signal) {
          let enrichedSystemInstruction = systemInstruction || "";

          const alreadySearchedThisTurn = Date.now() - core._turnSearchExecutedAt < 8000;

          if (!alreadySearchedThisTurn && core.hasApiKey()) {
            const lastUserMsg = Array.isArray(apiContents)
              ? [...apiContents].reverse().find((m) => m && m.role === "user")
              : null;
            const userText = (lastUserMsg?.parts || [])
              .map((p) => p?.text || "")
              .join(" ")
              .trim();

            if (hasUrlOrAddressIntent(userText)) {
              try {
                const isMaps = hasMapsIntent(userText);
                const liveSearch = await core.searchWithGoogleApiKey(userText, { forceMaps: isMaps });
                if (Array.isArray(liveSearch?.items) && liveSearch.items.length > 0) {
                  core._pendingCardsItems = liveSearch.items;

                  const today = new Date().toISOString().split("T")[0];
                  const sourcesContext = liveSearch.items
                    .map((it, i) => `${i + 1}. [${it.displayLink}] ${it.title}: ${it.snippet} (${it.link})`)
                    .join("\n");

                  enrichedSystemInstruction +=
                    `\n\n[نتائج ${isMaps ? "خرائط جوجل (Google Maps)" : "البحث الحي"} المحدثة بتاريخ ${today}]:\n` +
                    `${liveSearch.summary ? "ملخص النتائج: " + liveSearch.summary + "\n" : ""}` +
                    `المصادر والروابط:\n${sourcesContext}\n` +
                    `اعتمد على هذه البيانات الحديثة في إجابتك بدقة ولا تحوّل المستخدم إلى يوتيوب.`;
                }
              } catch (_) {}
            }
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
              signal
            );
          }
        };
      }

      // 5) حقن بطاقات البحث والخرائط داخل فقاعة رد النموذج (.model-content-body) في #chat-messages
      if (typeof assistant.renderMessageBubble === "function") {
        const origRenderBubble = assistant.renderMessageBubble.bind(assistant);
        assistant.renderMessageBubble = function (role, text, attachmentName = "", imageUrl = "") {
          origRenderBubble(role, text, attachmentName, imageUrl);

          if (role === "model" && Array.isArray(core._pendingCardsItems) && core._pendingCardsItems.length > 0) {
            const itemsToRender = core._pendingCardsItems;
            core._pendingCardsItems = null;

            const container = document.getElementById("chat-messages");
            const lastModelBody = container?.querySelector(".msg-row.model:last-child .model-content-body");
            if (lastModelBody) {
              const cardsStrip = core.buildSearchCardsElement(itemsToRender);
              const actionsBar = lastModelBody.querySelector(".model-msg-actions");
              if (cardsStrip) {
                if (actionsBar) {
                  lastModelBody.insertBefore(cardsStrip, actionsBar);
                } else {
                  lastModelBody.appendChild(cardsStrip);
                }
                if (typeof assistant.scrollToBottom === "function") {
                  assistant.scrollToBottom();
                }
              }
            }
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
