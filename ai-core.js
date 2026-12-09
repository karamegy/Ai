/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI (متوافق 100% مع ai-engine.js)
 * - يعترض detectDirectMediaRequest و searchGoogleWeb لمنع تحويل الخرائط إلى يوتيوب
 * - يبحث في خرائط جوجل عبر Generative Language API (Google Maps Grounding)
 * - يعرض خريطة تفاعلية متطورة حرة اللمس والتحكم + وضع ملء الشاشة + بطاقات الأماكن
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
      /^(?:(?:ممكن|لو\s*سمحت|من\s*فضلك|اريد|أريد|عايز|عاوز|محتاج|ابغي|أبغي|ودي)\s*)?(?:ال)?(?:بحث|ابحث|دور|هات|اعرض|وريني|طلع|جيب|فين|أين|اين|عرض|موقع|لوكيشن|مكان|عنوان)\s*(?:لي\s*)?(?:عن|على|علي|في|لـ|ل)?\s*/gi,
      ""
    );

    q = q.replace(
      /^(?:في|على|علي|بـ|ب)?\s*(?:جوجل\s*ماب|قوقل\s*ماب|خرائط\s*جوجل|خرائط\s*قوقل|الخريطة|google\s*maps?)\s*(?:عن|على|علي|في)?\s*/gi,
      ""
    );

    q = q.replace(
      /\s*(?:و\s*)?(?:اعرض\s*البحث|اعرض\s*النتائج|اعرضها|وريني\s*المكان|على\s*الخريطة|علي\s*الخريطة|في\s*الخريطة|(?:فين|أين|اين)\s*(?:خرائط\s*جوجل|جوجل\s*ماب)|(?:في|على|علي|بـ|ب)?\s*(?:خرائط\s*جوجل|خرائط\s*قوقل|جوجل\s*ماب|قوقل\s*ماب|google\s*maps?))\s*$/gi,
      ""
    );

    q = q.replace(/^(?:عن|على|علي|في|لـ|ل)\s+/i, "").replace(/\s+(?:على|علي|في)$/i, "").trim();

    return q || String(text || "").trim();
  }

  function buildGoogleMapsUrl(placeQuery, rawUri = "") {
    if (rawUri && /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(rawUri)) {
      return rawUri;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery)}`;
  }

  function buildGoogleMapsEmbedUrl(placeQuery, mapType = "m") {
    const cleanPlace = extractCleanPlaceQuery(placeQuery);
    const layer = mapType === "h" ? "h" : "m";
    return `https://maps.google.com/maps?q=${encodeURIComponent(cleanPlace)}&hl=ar&t=${layer}&z=16&ie=UTF8&iwloc=&output=embed`;
  }

  function openFullscreenMapModal(placeQuery, initialLayer = "m") {
    if (typeof document === "undefined") return;
    const existing = document.getElementById("karam-fullscreen-map-modal");
    if (existing) existing.remove();

    let currentLayer = initialLayer;

    const overlay = document.createElement("div");
    overlay.id = "karam-fullscreen-map-modal";
    overlay.setAttribute("dir", "rtl");
    overlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "width:100vw",
      "height:100vh",
      "z-index:999999",
      "background:#020617",
      "display:flex",
      "flex-direction:column",
      "touch-action:none"
    ].join(";");

    const header = document.createElement("div");
    header.style.cssText = [
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:8px",
      "padding:10px 12px",
      "background:linear-gradient(135deg,#0f172a,#1e293b)",
      "border-bottom:1px solid rgba(34,197,94,0.4)",
      "flex-shrink:0"
    ].join(";");

    const titleWrap = document.createElement("div");
    titleWrap.style.cssText = "display:flex;align-items:center;gap:6px;min-width:0;flex:1;";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `🗺️ ${placeQuery}`;
    titleSpan.style.cssText =
      "font-size:13px;font-weight:700;color:#4ade80;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    titleWrap.appendChild(titleSpan);

    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;align-items:center;gap:6px;flex-shrink:0;";

    const layerBtn = document.createElement("button");
    layerBtn.type = "button";
    layerBtn.textContent = currentLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
    layerBtn.style.cssText =
      "border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;padding:5px 9px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer;";

    const gmapsLink = document.createElement("a");
    gmapsLink.href = buildGoogleMapsUrl(placeQuery);
    gmapsLink.target = "_blank";
    gmapsLink.rel = "noopener noreferrer";
    gmapsLink.textContent = "جوجل ماب ↗";
    gmapsLink.style.cssText =
      "background:#16a34a;color:#ffffff;padding:5px 10px;border-radius:8px;text-decoration:none;font-size:11.5px;font-weight:700;";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "إغلاق الخريطة");
    closeBtn.style.cssText =
      "border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.16);color:#fca5a5;width:30px;height:30px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;";

    const fullIframe = document.createElement("iframe");
    fullIframe.src = buildGoogleMapsEmbedUrl(placeQuery, currentLayer);
    fullIframe.allow = "geolocation";
    fullIframe.referrerPolicy = "no-referrer-when-downgrade";
    fullIframe.style.cssText =
      "width:100%;flex:1;height:100%;border:0;display:block;background:#0f172a;touch-action:auto;";

    layerBtn.addEventListener("click", () => {
      currentLayer = currentLayer === "m" ? "h" : "m";
      layerBtn.textContent = currentLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
      fullIframe.src = buildGoogleMapsEmbedUrl(placeQuery, currentLayer);
    });

    closeBtn.addEventListener("click", () => {
      overlay.remove();
    });

    controls.appendChild(layerBtn);
    controls.appendChild(gmapsLink);
    controls.appendChild(closeBtn);
    header.appendChild(titleWrap);
    header.appendChild(controls);
    overlay.appendChild(header);
    overlay.appendChild(fullIframe);
    document.body.appendChild(overlay);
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

    // ================= بناء الخريطة التفاعلية المتطورة حرة اللمس + شريط البطاقات =================
    buildSearchCardsElement(items, isMapsContext = false, fallbackPlace = "") {
      if (!Array.isArray(items) || items.length === 0 || typeof document === "undefined") return null;

      const root = document.createElement("div");
      root.className = "karam-maps-web-container";
      root.setAttribute("dir", "rtl");
      root.style.cssText = "margin:12px 0 8px;display:flex;flex-direction:column;gap:12px;width:100%;max-width:100%;";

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
          let activeLayer = "m";

          const mapFrameBox = document.createElement("div");
          mapFrameBox.className = "karam-embedded-map-box";
          mapFrameBox.style.cssText = [
            "width:100%",
            "min-height:415px",
            "flex-shrink:0",
            "border-radius:16px",
            "overflow:hidden",
            "border:1.5px solid rgba(34,197,94,0.6)",
            "background:linear-gradient(180deg,#0f172a 0%,#020617 100%)",
            "box-shadow:0 10px 28px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.05) inset",
            "display:flex",
            "flex-direction:column"
          ].join(";");

          // الشريط العلوي المتطور للإطار
          const mapTopBar = document.createElement("div");
          mapTopBar.style.cssText = [
            "display:flex",
            "align-items:center",
            "justify-content:space-between",
            "gap:6px",
            "padding:9px 11px",
            "background:linear-gradient(90deg,#0f172a,#1e293b)",
            "border-bottom:1px solid rgba(34,197,94,0.3)",
            "flex-wrap:wrap"
          ].join(";");

          const mapLabel = document.createElement("div");
          mapLabel.textContent = `🗺️ ${primaryPlace}`;
          mapLabel.style.cssText =
            "font-size:12.5px;color:#4ade80;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;flex:1 1 auto;";

          const actionsRow = document.createElement("div");
          actionsRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-shrink:0;";

          // زر تبديل خريطة / قمر صناعي
          const toggleLayerBtn = document.createElement("button");
          toggleLayerBtn.type = "button";
          toggleLayerBtn.textContent = "🛰️ قمر صناعي";
          toggleLayerBtn.style.cssText =
            "border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.9);color:#e2e8f0;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;";

          // زر تكبير الخريطة ملء الشاشة
          const fullscreenBtn = document.createElement("button");
          fullscreenBtn.type = "button";
          fullscreenBtn.textContent = "⛶ ملء الشاشة";
          fullscreenBtn.style.cssText =
            "border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.16);color:#7dd3fc;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;";

          // زر الانتقال المباشر لتطبيق خرائط جوجل
          const openExtBtn = document.createElement("a");
          openExtBtn.href = buildGoogleMapsUrl(primaryPlace);
          openExtBtn.target = "_blank";
          openExtBtn.rel = "noopener noreferrer";
          openExtBtn.textContent = "جوجل ماب ↗";
          openExtBtn.style.cssText =
            "color:#ffffff;background:linear-gradient(135deg,#16a34a,#15803d);padding:4px 9px;border-radius:8px;text-decoration:none;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(22,163,74,0.35);";

          actionsRow.appendChild(toggleLayerBtn);
          actionsRow.appendChild(fullscreenBtn);
          actionsRow.appendChild(openExtBtn);

          mapTopBar.appendChild(mapLabel);
          mapTopBar.appendChild(actionsRow);
          mapFrameBox.appendChild(mapTopBar);

          // حاوية الخريطة بأبعاد كبيرة (370px) لمنع ظهور مؤشرات الاتجاهات وضمان اللمس والتدوير الحر
          const iframeWrap = document.createElement("div");
          iframeWrap.style.cssText =
            "position:relative;width:100%;height:370px;min-height:370px;overflow:hidden;touch-action:auto;background:#0f172a;";

          const iframe = document.createElement("iframe");
          iframe.src = buildGoogleMapsEmbedUrl(primaryPlace, activeLayer);
          iframe.loading = "eager";
          iframe.allow = "geolocation; accelerometer; gyroscope; fullscreen";
          iframe.setAttribute("allowfullscreen", "true");
          iframe.referrerPolicy = "no-referrer-when-downgrade";
          iframe.style.cssText =
            "width:100%;height:100%;min-height:370px;border:0;display:block;touch-action:auto;pointer-events:auto;background:#0f172a;";

          toggleLayerBtn.addEventListener("click", () => {
            activeLayer = activeLayer === "m" ? "h" : "m";
            toggleLayerBtn.textContent = activeLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
            iframe.src = buildGoogleMapsEmbedUrl(primaryPlace, activeLayer);
          });

          fullscreenBtn.addEventListener("click", () => {
            openFullscreenMapModal(primaryPlace, activeLayer);
          });

          iframeWrap.appendChild(iframe);
          mapFrameBox.appendChild(iframeWrap);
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
                lastModelBody.style.width = "100%";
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
