/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI (متوافق 100% مع ai-engine.js)
 * - يعترض detectDirectMediaRequest و searchGoogleWeb لمنع تحويل الخرائط إلى يوتيوب
 * - يبحث في خرائط جوجل عبر Generative Language API (Google Maps Grounding)
 * - يعرض خريطة تفاعلية مدمجة (Maps Embed API) + بطاقات الأماكن والعناوين
 */
(function () {
  "use strict";

  const BUILTIN_GOOGLE_API_KEY = "__GOOGLE_API_KEY__";
  const STORAGE_API_KEY = "karam_ai_google_api_key";

  const CORE_MAPS_MODEL = "gemini-2.5-flash";
  const CORE_FLASH_MODEL = "gemini-3-flash-preview";

  function isValidKeyString(val) {
    const clean = String(val || "").trim();
    return Boolean(
      clean &&
      clean.length > 20 &&
      !clean.includes("GOOGLE_API_KEY") &&
      !clean.includes("{{")
    );
  }

  function scanStorageForApiKey() {
    try {
      const direct = localStorage.getItem(STORAGE_API_KEY);
      if (isValidKeyString(direct)) return direct.trim();

      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k);
        if (!v) continue;
        if (isValidKeyString(v) && v.startsWith("AIza")) return v.trim();
        if (v.startsWith("{")) {
          try {
            const parsed = JSON.parse(v);
            const found =
              parsed?.googleApiKey ||
              parsed?.GOOGLE_API_KEY ||
              parsed?.apiKey ||
              parsed?.geminiApiKey;
            if (isValidKeyString(found)) return String(found).trim();
          } catch (_) {}
        }
      }
    } catch (_) {}
    return "";
  }

  function resolveValidGoogleApiKey(candidateKey = "", assistantRef = null) {
    const metaKey =
      typeof document !== "undefined"
        ? document.querySelector('meta[name="google-api-key"]')?.getAttribute("content") || ""
        : "";

    const assistantKey =
      assistantRef?.googleApiKey ||
      assistantRef?.settings?.googleApiKey ||
      assistantRef?.settings?.apiKey ||
      assistantRef?.config?.googleApiKey ||
      "";

    const candidates = [
      candidateKey,
      assistantKey,
      scanStorageForApiKey(),
      window.GOOGLE_API_KEY,
      window.KARAM_ENV?.GOOGLE_API_KEY,
      window.KARAM_CONFIG?.GOOGLE_API_KEY,
      window.KARAM_CONFIG?.googleApiKey,
      metaKey,
      BUILTIN_GOOGLE_API_KEY
    ];

    for (const item of candidates) {
      if (isValidKeyString(item)) {
        return String(item).trim();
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
    return /(?:يوتيوب|يتيوب|youtube|youtu\.be|أغنية|اغنية|أغاني|اغاني|كليب|شغل\s+لي|اسمع|قناة\s+يوتيوب)/i.test(q);
  }

  function hasMapsIntent(text) {
    const q = String(text || "").trim();
    if (q.length < 3 || hasExplicitYouTubeIntent(q)) return false;
    return /(?:جوجل\s*ماب|قوقل\s*ماب|خرائط\s*جوجل|خرائط\s*قوقل|خرائط|الخريطة|خريطة|google\s*maps?|maps\.google|maps\.app\.goo\.gl|أقرب|اقرب|اتجاهات|لوكيشن|location|إحداثيات|احداثيات|عنوان|عناوين|موقع|مكان|فرع|فروع)/i.test(q);
  }

  function hasUrlOrAddressIntent(text) {
    const q = String(text || "").trim();
    if (q.length < 3) return false;
    if (/https?:\/\/[^\s]+/i.test(q)) return true;
    if (hasMapsIntent(q)) return true;
    return /(?:تليفون|رقم\s+هاتف|من\s+هو|ما\s+هو|مواصفات|تحديث|إصدار|رابط|لينك|2025|2026)/i.test(q);
  }

  function extractCleanPlaceQuery(text) {
    let q = String(text || "").trim();

    q = q.replace(
      /^(?:(?:ابحث|دور|هات|اعرض|وريني|طلع|جيب|فين|أين|اين)\s*(?:لي\s*)?)?(?:في|على|بـ|ب)?\s*(?:جوجل\s*ماب|قوقل\s*ماب|خرائط\s*جوجل|خرائط\s*قوقل|الخريطة|google\s*maps?)\s*(?:عن|على|في)?\s*/gi,
      ""
    );

    q = q.replace(
      /\s*(?:و\s*)?(?:اعرض\s*البحث|اعرض\s*النتائج|اعرضها|وريني\s*المكان|على\s*الخريطة|في\s*الخريطة|(?:فين|أين|اين)\s*(?:خرائط\s*جوجل|جوجل\s*ماب)|(?:في|على|بـ|ب)?\s*(?:خرائط\s*جوجل|خرائط\s*قوقل|جوجل\s*ماب|قوقل\s*ماب|google\s*maps?))\s*$/gi,
      ""
    );

    q = q.replace(/^(?:عن|على|في|لـ|ل)\s+/i, "").trim();

    return q || String(text || "").trim();
  }

  function buildGoogleMapsUrl(placeQuery, rawUri = "") {
    if (rawUri && /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(rawUri)) {
      return rawUri;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery)}`;
  }

  function buildGoogleMapsEmbedUrl(placeQuery, apiKey = "") {
    const cleanPlace = extractCleanPlaceQuery(placeQuery);
    if (isValidKeyString(apiKey)) {
      return `https://www.google.com/maps/embed/v1/search?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(cleanPlace)}&language=ar&region=EG`;
    }
    return `https://maps.google.com/maps?q=${encodeURIComponent(cleanPlace)}&hl=ar&t=&z=15&ie=UTF8&iwloc=&output=embed`;
  }

  class KaramAiCore {
    constructor() {
      this._assistant = null;
      this.apiKey = resolveValidGoogleApiKey();
      this._lastSearchCache = { key: "", time: 0, result: null };
      this._turnSearchExecutedAt = 0;
      this._lastTurnWasMaps = false;
      this._lastMapsPlaceQuery = "";
      this._pendingCardsItems = null;

      window.KARAM_ENV = Object.assign({}, window.KARAM_ENV, {
        GOOGLE_API_KEY: this.apiKey
      });
    }

    getApiKey() {
      this.apiKey = resolveValidGoogleApiKey(this.apiKey, this._assistant);
      return this.apiKey;
    }

    setApiKey(newKey) {
      const valid = resolveValidGoogleApiKey(newKey, this._assistant);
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

    // ================= البحث الحي عبر Google Search + Google Maps Grounding =================
    async searchWithGoogleApiKey(cleanQuery, options = {}) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        return { status: "error", message: "مفتاح GOOGLE_API_KEY غير متوفر." };
      }

      const normalizedQuery = String(cleanQuery || "").trim();
      const isMaps = Boolean(options.forceMaps || hasMapsIntent(normalizedQuery));
      const placeQuery = isMaps ? extractCleanPlaceQuery(normalizedQuery) : normalizedQuery;
      const cacheKey = `${isMaps ? "maps:" : "web:"}${placeQuery}`;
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

      let toolConfigs;
      let candidateModels;
      if (isMaps) {
        candidateModels = [CORE_MAPS_MODEL, CORE_FLASH_MODEL];
        toolConfigs = [
          [{ google_maps: {} }],
          [{ google_maps: {} }, { google_search: {} }],
          [{ google_search: {} }]
        ];
      } else if (hasUrl) {
        candidateModels = [CORE_FLASH_MODEL, CORE_MAPS_MODEL];
        toolConfigs = [
          [{ google_search: {} }, { url_context: {} }],
          [{ google_search: {} }]
        ];
      } else {
        candidateModels = [CORE_FLASH_MODEL, CORE_MAPS_MODEL];
        toolConfigs = [[{ google_search: {} }]];
      }

      const promptText = isMaps
        ? `تاريخ اليوم هو ${today}. ابحث في خرائط جوجل (Google Maps) عن: "${placeQuery}" في مصر.\n` +
          `اذكر قائمة بالأماكن المطابقة على خرائط جوجل مع: الاسم الدقيق للمكان، العنوان التفصيلي، المنطقة/المدينة، ورقم الهاتف إن وجد.`
        : `تاريخ اليوم هو ${today}. ابحث في الإنترنت الآن (واقرأ محتوى أي رابط مرفق بدقة) وقدم أحدث النتائج والحقائق والأرقام والعناوين بوضوح حول:\n${normalizedQuery}`;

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
              if (ch?.maps) {
                const mapTitle = ch.maps.title || placeQuery;
                const mapUri = buildGoogleMapsUrl(mapTitle, ch.maps.uri || "");
                const mapKey = ch.maps.placeId || mapUri;
                if (!seenKeys.has(mapKey)) {
                  seenKeys.add(mapKey);
                  const chunkSnippet = supports
                    .filter((s) => Array.isArray(s.groundingChunkIndices) && s.groundingChunkIndices.includes(idx))
                    .map((s) => s?.segment?.text || "")
                    .join(" ")
                    .trim();

                  items.push({
                    title: mapTitle,
                    link: mapUri,
                    url: mapUri,
                    displayLink: "maps.google.com",
                    source: "Google Maps",
                    isMap: true,
                    placeQuery: mapTitle,
                    thumbnail: buildFaviconUrl("maps.google.com"),
                    snippet: chunkSnippet || `موقع مسجل على خرائط جوجل: ${mapTitle}`
                  });
                }
                return;
              }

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
                  placeQuery: rawTitle || placeQuery,
                  thumbnail: buildFaviconUrl(isMapWebResult ? "maps.google.com" : domain),
                  snippet:
                    chunkSnippet ||
                    (items.length === 0
                      ? summaryText
                      : isMapWebResult
                      ? `عرض الموقع على خرائط جوجل`
                      : `مصدر موثق: ${domain}`)
                });
              }
            });

            const limitedItems = items.slice(0, 6);

            if (summaryText && limitedItems.length === 0) {
              const fallbackUrl = isMaps
                ? buildGoogleMapsUrl(placeQuery)
                : `https://www.google.com/search?q=${encodeURIComponent(normalizedQuery)}`;

              limitedItems.push({
                title: isMaps ? `📍 ${placeQuery}` : `نتيجة بحث جوجل الحية: ${normalizedQuery}`,
                link: fallbackUrl,
                url: fallbackUrl,
                displayLink: isMaps ? "maps.google.com" : "google.com",
                source: isMaps ? "Google Maps" : "Google Search",
                isMap: isMaps,
                placeQuery,
                thumbnail: buildFaviconUrl(isMaps ? "maps.google.com" : "google.com"),
                snippet: summaryText
              });
            }

            const finalResult = {
              status: "success",
              searchQuery: placeQuery,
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

    // ================= بناء الخريطة التفاعلية المدمجة + شريط البطاقات =================
    buildSearchCardsElement(items, isMapsContext = false, fallbackPlace = "") {
      if (!Array.isArray(items) || items.length === 0 || typeof document === "undefined") return null;

      const root = document.createElement("div");
      root.className = "karam-maps-web-container";
      root.setAttribute("dir", "rtl");
      root.style.cssText = "margin:10px 0 6px;display:flex;flex-direction:column;gap:10px;width:100%;";

      const hasMapCard =
        isMapsContext ||
        items.some((it) => it.isMap || /maps\.google\.|google\.com\/maps/i.test(it.link || ""));

      if (hasMapCard) {
        const rawPrimary =
          items[0]?.placeQuery ||
          (items[0]?.title || "").replace(/^📍\s*|\s*-\s*خرائط جوجل$/g, "").trim() ||
          fallbackPlace;
        const primaryPlace = extractCleanPlaceQuery(rawPrimary);

        if (primaryPlace) {
          const mapFrameBox = document.createElement("div");
          mapFrameBox.className = "karam-embedded-map-box";
          mapFrameBox.style.cssText =
            "width:100%;min-height:245px;flex-shrink:0;border-radius:12px;overflow:hidden;border:1px solid rgba(34,197,94,0.55);background:#0f172a;box-shadow:0 4px 14px rgba(0,0,0,0.4);display:flex;flex-direction:column;";

          const mapTopBar = document.createElement("div");
          mapTopBar.style.cssText =
            "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;background:#1e293b;border-bottom:1px solid rgba(34,197,94,0.25);font-size:11.5px;color:#4ade80;font-weight:700;";

          const mapLabel = document.createElement("span");
          mapLabel.textContent = `🗺️ ${primaryPlace}`;
          mapLabel.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";

          const openExtBtn = document.createElement("a");
          openExtBtn.href = buildGoogleMapsUrl(primaryPlace);
          openExtBtn.target = "_blank";
          openExtBtn.rel = "noopener noreferrer";
          openExtBtn.textContent = "فتح الخريطة ↗";
          openExtBtn.style.cssText =
            "flex-shrink:0;color:#ffffff;background:#16a34a;padding:3px 9px;border-radius:6px;text-decoration:none;font-size:11px;";

          mapTopBar.appendChild(mapLabel);
          mapTopBar.appendChild(openExtBtn);
          mapFrameBox.appendChild(mapTopBar);

          const apiKey = this.getApiKey();
          const iframe = document.createElement("iframe");
          iframe.src = buildGoogleMapsEmbedUrl(primaryPlace, apiKey);
          iframe.loading = "eager";
          iframe.allow = "geolocation";
          iframe.referrerPolicy = "no-referrer-when-downgrade";
          iframe.style.cssText = "width:100%;height:220px;min-height:220px;border:0;display:block;background:#0f172a;";

          // في حال رفض Embed API v1 لأي سبب، التبديل تلقائياً للتضمين المباشر
          iframe.onerror = () => {
            if (!iframe.dataset.fallbackUsed) {
              iframe.dataset.fallbackUsed = "1";
              iframe.src = buildGoogleMapsEmbedUrl(primaryPlace, "");
            }
          };

          mapFrameBox.appendChild(iframe);
          root.appendChild(mapFrameBox);
        }
      }

      const wrapper = document.createElement("div");
      wrapper.className = "karam-web-cards-strip";
      wrapper.style.cssText = [
        "display:flex",
        "gap:10px",
        "overflow-x:auto",
        "padding:2px 2px 6px",
        "scrollbar-width:thin",
        "-webkit-overflow-scrolling:touch"
      ].join(";");

      items.forEach((item) => {
        const isMap = Boolean(item.isMap || /maps\.google\.|google\.com\/maps/i.test(item.link || ""));
        const cleanTitle = extractCleanPlaceQuery(item.title || "");
        const domain = isMap
          ? "خرائط جوجل (Google Maps)"
          : item.displayLink || extractDomain(item.link || item.url || "", cleanTitle);
        const thumb = item.thumbnail || buildFaviconUrl(isMap ? "maps.google.com" : domain);

        const card = document.createElement("a");
        card.href = item.link || item.url || "#";
        card.target = "_blank";
        card.rel = "noopener noreferrer";
        card.style.cssText = [
          "flex:0 0 250px",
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
        titleEl.textContent = cleanTitle || "نتيجة بحث";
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

      root.appendChild(wrapper);
      return root;
    }

    // ================= الاتصال المباشر بنموذج Gemini عند تعطل GAS =================
    async requestDirectGeminiApi(primaryModel, systemInstruction, apiContents, signal) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error("مفتاح GOOGLE_API_KEY غير مضبوط.");
      }

      const modelsToTry = Array.from(
        new Set([CORE_MAPS_MODEL, primaryModel, CORE_FLASH_MODEL].filter(Boolean))
      );

      let lastError = null;

      for (const modelName of modelsToTry) {
        for (const toolsList of [
          [{ google_maps: {} }],
          [{ google_maps: {} }, { google_search: {} }],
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
                      placeQuery: mTitle,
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

    // ================= تنفيذ بحث خرائط موحد =================
    async _runMapsSearch(rawQuery) {
      const cleanQ = String(rawQuery || "").trim();
      const placeQ = extractCleanPlaceQuery(cleanQ);
      this._turnSearchExecutedAt = Date.now();
      this._lastTurnWasMaps = true;
      this._lastMapsPlaceQuery = placeQ;

      if (this.hasApiKey()) {
        const mapRes = await this.searchWithGoogleApiKey(placeQ, { forceMaps: true });
        if (mapRes?.status === "success" && Array.isArray(mapRes.items) && mapRes.items.length > 0) {
          this._pendingCardsItems = mapRes.items;
          return mapRes;
        }
      }

      const directMapUrl = buildGoogleMapsUrl(placeQ);
      const fallbackMapItem = [
        {
          title: `📍 ${placeQ}`,
          link: directMapUrl,
          url: directMapUrl,
          displayLink: "maps.google.com",
          source: "Google Maps",
          isMap: true,
          placeQuery: placeQ,
          thumbnail: buildFaviconUrl("maps.google.com"),
          snippet: `عرض موقع "${placeQ}" على خرائط جوجل.`
        }
      ];
      this._pendingCardsItems = fallbackMapItem;
      return {
        status: "success",
        searchQuery: placeQ,
        mediaType: "maps",
        summary: "",
        items: fallbackMapItem
      };
    }

    // ================= ربط النواة تلقائياً بمحرك KaramAI بدون أي تضارب =================
    attachToAssistant(assistant) {
      if (!assistant || assistant.__karamCoreAttached) return;
      assistant.__karamCoreAttached = true;
      this._assistant = assistant;
      assistant.googleApiKey = this.getApiKey();

      const core = this;

      // 1) مزامنة المفتاح من الإعدادات
      if (typeof assistant.applySettings === "function") {
        const origApplySettings = assistant.applySettings.bind(assistant);
        assistant.applySettings = function (s) {
          if (s) {
            const keyFromSettings = s.googleApiKey || s.apiKey || s.geminiApiKey;
            if (typeof keyFromSettings === "string" && keyFromSettings.trim()) {
              assistant.googleApiKey = core.setApiKey(keyFromSettings);
            }
          }
          return origApplySettings(s);
        };
      }

      // 2) منع detectDirectMediaRequest من تحويل طلبات الخرائط إلى يوتيوب
      if (typeof assistant.detectDirectMediaRequest === "function") {
        const origDetectMedia = assistant.detectDirectMediaRequest.bind(assistant);
        assistant.detectDirectMediaRequest = function (text) {
          if (hasMapsIntent(text) && !hasExplicitYouTubeIntent(text)) {
            return null;
          }
          return origDetectMedia(text);
        };
      }

      // 3) توسيع اكتشاف البحث الحي ليشمل خرائط جوجل والروابط والعناوين والأماكن
      if (typeof assistant.isRealTimeQuery === "function") {
        const origIsRealTime = assistant.isRealTimeQuery.bind(assistant);
        assistant.isRealTimeQuery = function (text, session) {
          if (hasMapsIntent(text)) {
            core._lastTurnWasMaps = true;
            core._lastMapsPlaceQuery = extractCleanPlaceQuery(text);
            return true;
          }
          core._lastTurnWasMaps = false;
          if (origIsRealTime(text, session)) return true;
          if (core.hasApiKey() && hasUrlOrAddressIntent(text)) return true;
          return false;
        };
      }

      // 4) تنظيف عبارة البحث في buildContextualSearchQuery عند طلب الخرائط
      if (typeof assistant.buildContextualSearchQuery === "function") {
        const origBuildQuery = assistant.buildContextualSearchQuery.bind(assistant);
        assistant.buildContextualSearchQuery = function (text, session) {
          if (hasMapsIntent(text)) {
            return extractCleanPlaceQuery(text);
          }
          return origBuildQuery(text, session);
        };
      }

      // 5) اعتراض searchGoogleWeb لتنفيذ بحث خرائط جوجل الفعلي
      if (typeof assistant.searchGoogleWeb === "function") {
        const origSearchGoogleWeb = assistant.searchGoogleWeb.bind(assistant);
        assistant.searchGoogleWeb = async function (query, type = "web") {
          const cleanQ = String(query || "").trim();
          const isMapsRequest =
            type === "maps" ||
            core._lastTurnWasMaps ||
            hasMapsIntent(cleanQ);

          if (isMapsRequest && !hasExplicitYouTubeIntent(cleanQ)) {
            return await core._runMapsSearch(cleanQ);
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

      // 6) منع تكرار بحث الخرائط إذا حاول النموذج استدعاء googleSearch مرة ثانية في نفس الدور
      if (typeof assistant.processWorkspaceDirectives === "function") {
        const origProcessDirectives = assistant.processWorkspaceDirectives.bind(assistant);
        assistant.processWorkspaceDirectives = async function (rawReply) {
          if (
            core._lastTurnWasMaps &&
            Array.isArray(core._pendingCardsItems) &&
            core._pendingCardsItems.length > 0 &&
            typeof rawReply === "string" &&
            /"tool"\s*:\s*"(?:googleSearch|google_search|web_search)"/i.test(rawReply)
          ) {
            return rawReply
              .replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "")
              .replace(/```(?:json)?\s*\{[\s\S]*?"tool"[\s\S]*?(?:```|$)/gi, "")
              .trim();
          }
          return await origProcessDirectives(rawReply);
        };
      }

      // 7) تمرير نتائج البحث والخرائط للنموذج + التبديل المباشر عند تعطل GAS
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
                    `اعتمد على هذه البيانات الحديثة في إجابتك بدقة ولا تضع وسوم [[WORKSPACE_ACTION:...]].`;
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

      // 8) حقن الخريطة والبطاقات وإزالة أي كتل مصادر نصية مكررة
      if (typeof assistant.renderMessageBubble === "function") {
        const origRenderBubble = assistant.renderMessageBubble.bind(assistant);
        assistant.renderMessageBubble = function (role, text, attachmentName = "", imageUrl = "") {
          let cleanedText = text;

          if (role === "model" && Array.isArray(core._pendingCardsItems) && core._pendingCardsItems.length > 0 && typeof cleanedText === "string") {
            cleanedText = cleanedText
              .replace(/\n*(?:---\s*\n*)?🔍\s*\*\*مصادر البحث[\s\S]*$/m, "")
              .replace(/\n*(?:---\s*\n*)?🔍\s*مصادر البحث[\s\S]*$/m, "")
              .trim();
          }

          origRenderBubble(role, cleanedText, attachmentName, imageUrl);

          if (role === "model") {
            const container = document.getElementById("chat-messages");
            const lastModelBody = container?.querySelector(".msg-row.model:last-child .model-content-body");

            if (lastModelBody) {
              if (core._lastTurnWasMaps) {
                lastModelBody.querySelectorAll(".chat-video-box, a[href*='youtube.com'], a[href*='youtu.be']").forEach((el) => {
                  const cardContainer = el.closest("[class*='card'], [class*='strip'], .chat-video-box") || el;
                  cardContainer.remove();
                });
              }

              if (Array.isArray(core._pendingCardsItems) && core._pendingCardsItems.length > 0) {
                const itemsToRender = core._pendingCardsItems;
                core._pendingCardsItems = null;

                const cardsStrip = core.buildSearchCardsElement(
                  itemsToRender,
                  core._lastTurnWasMaps,
                  core._lastMapsPlaceQuery
                );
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
            core._lastTurnWasMaps = false;
            core._lastMapsPlaceQuery = "";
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
    document.addEventListener("DOMContentLoaded", tryBind);
    let attempts = 0;
    const bindTimer = setInterval(() => {
      attempts++;
      if (tryBind() || attempts > 80) {
        clearInterval(bindTimer);
      }
    }, 50);
  }
})();
