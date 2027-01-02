/**
 * ai-core.js
 * نواة الربط المباشر لـ Karam AI (متوافق 100% مع ai-engine.js و Google Apps Script و Android Capacitor و GitHub Secrets)
 * 1) مصنف نوايا ذكي موسع 4 أوضاع: المناقشات (Discussion) / البحث (Search) / المشاهدة (Watch) / الخرائط (Maps)
 * 2) خرائط جوجل فائقة السرعة (Zero-Hang Parallel Geocoding + Gemini Maps Grounding + GPS + خريطة لمس حرة 360°)
 * 3) بحث جوجل للويب عبر GAS doGet (karamGoogleSearch) أو Gemini Grounding عند الطلب أو البيانات اللحظية
 * 4) دعم كامل لمفاتيح AIza (generativelanguage) ومفاتيح AQ. (aiplatform Vertex Express) بالتطابق مع Code.gs
 */
(function () {
  "use strict";

  const BUILTIN_GOOGLE_API_KEY = "__GOOGLE_API_KEY__";
  const STORAGE_API_KEY = "karam_ai_google_api_key";

  const CORE_LITE_MODEL = "gemini-3.5-flash-lite";
  const CORE_FLASH_MODEL = "gemini-3-flash-preview";
  const CORE_MAPS_MODEL = "gemini-2.5-flash";

  // الإحداثيات الافتراضية للتوجيه الجغرافي العام (الجيزة / القاهرة الكبرى - مصر)
  const BIAS_LAT = 29.9355;
  const BIAS_LNG = 31.1985;

  function isValidKeyString(val) {
    const clean = String(val || "").trim();
    return Boolean(
      clean &&
      clean.length > 20 &&
      !clean.includes("GOOGLE_API_KEY") &&
      !clean.includes("{{")
    );
  }

  function isVertexExpressKey(apiKey) {
    return String(apiKey || "").trim().startsWith("AQ.");
  }

  function scanStorageForApiKey() {
    try {
      const direct = localStorage.getItem(STORAGE_API_KEY);
      if (isValidKeyString(direct)) return direct.trim();

      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k);
        if (!v) continue;
        if (isValidKeyString(v) && (v.startsWith("AIza") || v.startsWith("AQ."))) {
          return v.trim();
        }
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

  // طلب شبكة مزود بمهلة زمنية صارمة لمنع أي تعليق نهائياً
  async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
    const controller = new AbortController();
    const externalSignal = options.signal;

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", () => controller.abort(), { once: true });
      }
    }

    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // موجه موحد بين generativelanguage (AIza) و aiplatform Vertex Express (AQ.) مطابق لـ Code.gs
  async function fetchGeminiGenerateContent(
    modelName,
    bodyPayload,
    apiKey,
    signal = null,
    timeoutMs = 15000
  ) {
    const cleanModel = String(modelName || CORE_LITE_MODEL).trim();
    const cleanKey = String(apiKey || "").trim();

    const glUrl =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}` +
      `:generateContent?key=${encodeURIComponent(cleanKey)}`;

    const vertexUrl =
      `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(cleanModel)}` +
      `:generateContent?key=${encodeURIComponent(cleanKey)}`;

    const urls = [glUrl, vertexUrl];
    const reqOptions = {
      method: "POST",
      cache: "no-store",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload)
    };

    let lastResult = null;

    for (let i = 0; i < urls.length; i++) {
      const response = await fetchWithTimeout(urls[i], reqOptions, timeoutMs);
      const rawText = await response.text();
      let data = {};
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = { error: { message: "استجابة غير صالحة من Google API." } };
      }

      lastResult = { ok: response.ok && !data.error, status: response.status, data, rawText };

      if (lastResult.ok) {
        return lastResult;
      }

      // التبديل التلقائي للمسار الآخر إذا كان المفتاح أو المسار مرفوضاً (400/403/404)
      if (
        i === 0 &&
        (response.status === 403 ||
          response.status === 404 ||
          (response.status === 400 && rawText.indexOf("API_KEY_INVALID") !== -1))
      ) {
        continue;
      }

      break;
    }

    return lastResult;
  }

  // جلب موقع المستخدم الحالي (GPS) عند الحاجة للأماكن القريبة بدون تعطيل
  function getUserDeviceCoords(timeoutMs = 3500) {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve(null);
        return;
      }
      let settled = false;
      const done = (val) => {
        if (!settled) {
          settled = true;
          resolve(val);
        }
      };
      const timer = setTimeout(() => done(null), timeoutMs);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          const lat = pos?.coords?.latitude;
          const lng = pos?.coords?.longitude;
          done(isValidCoord(lat, lng) ? { lat, lng } : null);
        },
        () => {
          clearTimeout(timer);
          done(null);
        },
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 120000 }
      );
    });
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

  // =========================================================================
  // 1. محرك تصنيف النوايا وتوسعة الكلمات المفتاحية (مناقشات / بحث / مشاهدة / خرائط)
  // =========================================================================

  // أولاً: توليد الصور أو الفيديو بالذكاء الاصطناعي
  function hasExplicitAiArtIntent(text) {
    const q = String(text || "").trim();
    return (
      /(?:ارسم|ارسملي|صمم|صمملي|ولد|أنشئ|انشئ|ابتكر|تخيل)\s+(?:لي\s+)?(?:صورة|صوره|صور|لوجو|شعار|بوستر|إعلان|اعلان|رسمة|غلاف|أيقونة|ايقونة|فيديو|مقطع|قصة\s+مصورة|ستوري\s+بورد)/i.test(q) ||
      /(?:صورة\s+بالذكاء\s+الاصطناعي|فيديو\s+بالذكاء\s+الاصطناعي|ستوري\s+بورد|storyboard)/i.test(q)
    );
  }

  // ثانياً: وضع المشاهدة والفيديو والصوتيات (Watch / YouTube)
  function hasExplicitWatchIntent(text) {
    const q = String(text || "").trim();
    if (!q || hasExplicitAiArtIntent(q)) return false;

    // استثناء البرمجة
    if (/(?:كود|اكواد|أكواد|برمجة|سكريبت|سكربت|خطأ|\bapi\b|\bjs\b|\bhtml\b|github)/i.test(q)) {
      return false;
    }

    const watchKeywords =
      /(?:^|[\s،؟!.:"'()\-])(?:يوتيوب|يتيوب|youtube|youtu\.be|شاهد|مشاهدة|اتفرج|فرجني|فيديو|فيديوهات|مقطع|مقاطع|كليب|كليبات|فيلم|افلام|أفلام|مسلسل|مسلسلات|حلقة|حلقات|برنامج|بث\s+مباشر|لايف|ملخص\s+مباراة|أهداف\s+مباراة|تلاوة|قرآن\s+بصوت|سورة|نشيد|أناشيد|أغنية|اغنية|أغاني|اغاني|موسيقى|موسيقي|شغل\s+لي|شغل|اسمع|سمعني|بودكاست|podcast|قناة\s+يوتيوب|شرح\s+فيديو|كورس\s+فيديو)(?=$|[\s،؟!.:"'()\-])/i;

    return watchKeywords.test(q);
  }

  // ثالثاً: وضع الخرائط والمواقع والاتجاهات (Maps & Navigation)
  function hasMapsIntent(text) {
    const q = String(text || "").trim();
    if (q.length < 3 || hasExplicitWatchIntent(q) || hasExplicitAiArtIntent(q)) return false;

    // استثناء البرمجة أو تصميم المواقع الإلكترونية
    if (/(?:كود|اكواد|برمجة|تصميم\s+موقع|موقع\s+إلكتروني|موقع\s+ويب|wordpress|html|css|github)/i.test(q)) {
      return false;
    }

    // 1) كلمات الخرائط الصريحة وروابط Google Maps
    const explicitMaps =
      /(?:^|[\s،؟!.:"'()\-])(?:ال)?(?:خرائط|خرايط|خريطة|خريطه)(?:\s*(?:جوجل|قوقل))?(?=$|[\s،؟!.:"'()\-])|(?:جوجل\s*ماب|قوقل\s*ماب|google\s*maps?|maps\.google|maps\.app\.goo\.gl|\bgps\b|جي\s*بي\s*اس)/i;
    if (explicitMaps.test(q)) return true;

    // 2) السؤال عن مكان، عنوان، لوكيشن، إحداثيات، مقر، أو فرع
    const locationAsk =
      /(?:^|[\s،؟!.:"'()\-])(?:فين\s+مكان|أين\s+يقع|اين\s+يقع|فين\s+عنوان|عنوان\s+(?:شركة|مكتب|مستشفى|مستشفي|محل|مقر|فرع|نادي|جامعة|مدرسة|بنك|معهد|مصنع|سوق)|لوكيشن|location|إحداثيات|احداثيات|موقعي\s+الحالي|موقعي\s+فين|حدد\s+موقعي)(?=$|[\s،؟!.:"'()\-])/i;
    if (locationAsk.test(q)) return true;

    // 3) الاتجاهات والطرق والمسافات
    const directionsAsk =
      /(?:^|[\s،؟!.:"'()\-])(?:ازاي\s+اروح|إزاي\s+أروح|كيف\s+أصل|كيف\s+اصل|كيف\s+اذهب|الطريق\s+(?:إلى|الى|لـ|ل)|اتجاهات\s+(?:الوصول|الذهاب|الطريق)|مسار\s+الرحلة|كم\s+يبعد|المسافة\s+بين)(?=$|[\s،؟!.:"'()\-])/i;
    if (directionsAsk.test(q)) return true;

    // 4) البحث عن أماكن قريبة (أقرب مستشفى، صيدلية، بنزينة، مطعم، ATM...)
    const nearbyPlaceAsk =
      /(?:أقرب|اقرب|بالقرب\s+من|حولي|جنبي)\s+(?:مستشفى|مستشفي|صيدلية|صيدليه|مطعم|كافيه|مقهى|مقهي|بنزينة|بنزينه|محطة\s+وقود|بنك|صراف\s+آلي|\batm\b|فندق|مسجد|مدرسة|جامعة|مول|سوبر\s*ماركت|موقف|محطة\s+مترو|محطة\s+قطار|قسم\s+شرطة|مكتب\s+بريد|ورشة|مركز\s+صيانة)/i;
    if (nearbyPlaceAsk.test(q)) return true;

    return false;
  }

  // رابعاً: وضع البحث الحي في الويب (Web Search)
  function isStrictWebSearchIntent(text) {
    const q = String(text || "").trim();
    if (
      q.length < 3 ||
      hasMapsIntent(q) ||
      hasExplicitWatchIntent(q) ||
      hasExplicitAiArtIntent(q)
    ) {
      return false;
    }

    // استثناء طلبات البرمجة والأكواد والتفكير العام لتذهب إلى وضع المناقشات (Gemini) مباشرة
    if (
      /(?:كود|اكواد|أكواد|برمجة|سكريبت|سكربت|دالة|خطأ\s+برمجي|\bapi\b|\bjs\b|\bhtml\b|\bcss\b|github)/i.test(q)
    ) {
      return false;
    }

    // 1) وجود رابط URL صريح
    if (/https?:\/\/[^\s]+/i.test(q)) return true;

    // 2) أوامر البحث الصريحة الموسعة
    if (
      /^(?:ابحث|بحث|دور|دورلي|جوجل|google|هات\s+معلومات|هات\s+أخبار|هات\s+اخبار|مصادر\s+عن|روابط\s+عن|الموقع\s+الرسمي)(?=$|[\s،؟!.:"'()\-])/i.test(q)
    ) {
      return true;
    }
    if (
      /(?:ابحث\s+(?:لي\s+)?(?:في|على|علي)\s+(?:جوجل|الإنترنت|الانترنت|الويب)|بحث\s+جوجل|نتائج\s+بحث)/i.test(q)
    ) {
      return true;
    }

    // 3) استعلامات الأسعار، العملات، الذهب، الطقس، الأخبار العاجلة، والرياضة والبورصة
    const volatileLiveRegex =
      /(?:(?:سعر|أسعار|اسعار|بكام|بكم|تكلفة)\s+(?:الدولار|دولار|الذهب|ذهب|عيار|سبيكة|الفضة|اليورو|الريال|الدرهم|الجنيه|العملات|الصرف|الحديد|الأسمنت|الاسمنت|البنزين|السولار|البيتكوين))|(?:سعر\s+صرف)|(?:الطقس\s+(?:اليوم|الآن|الان|غدا|غداً)|حالة\s+الجو|درجة\s+الحرارة\s+(?:اليوم|الآن|الان))|(?:أخبار\s+عاجلة|اخبار\s+عاجلة|آخر\s+الأخبار|اخر\s+الاخبار|أحداث\s+اليوم|احداث\s+اليوم)|(?:نتيجة\s+مباراة|مباريات\s+اليوم|جدول\s+المباريات|ترتيب\s+الدوري|موعد\s+مباراة)|(?:بورصة\s+مصر|سعر\s+سهم|نتيجة\s+الثانوية|تنسيق\s+الجامعات)/i;

    return volatileLiveRegex.test(q);
  }

  // خامساً: الدالة الموحدة لتحديد وضع الطلب (discussion | search | watch | maps | ai_media)
  function classifyUserIntent(text) {
    const q = String(text || "").trim();
    if (!q) return { mode: "discussion", label: "مناقشة" };
    if (hasExplicitAiArtIntent(q)) return { mode: "ai_media", label: "توليد وسائط" };
    if (hasMapsIntent(q)) return { mode: "maps", label: "خرائط ومواقع" };
    if (hasExplicitWatchIntent(q)) return { mode: "watch", label: "مشاهدة وفيديو" };
    if (isStrictWebSearchIntent(q)) return { mode: "search", label: "بحث ويب" };
    return { mode: "discussion", label: "مناقشة وتحليل" };
  }

  // =========================================================================
  // 2. استخراج وتنظيف اسم المكان بدقة عالية دون حذف الكلمات الجوهرية
  // =========================================================================
  function extractCleanPlaceQuery(text) {
    let q = String(text || "").trim();
    if (!q) return "";

    // إزالة روابط الخرائط المباشرة
    q = q.replace(/https?:\/\/(?:www\.)?(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)\S*/gi, " ");

    // إزالة عبارات الاستهلال والأمر في بداية الجملة فقط
    q = q.replace(
      /^(?:(?:من\s*فضلك|لو\s*سمحت|يا\s*صديقي|صديقي|ممكن|اريد|أريد|عايز|عاوز|محتاج|ابغي|أبغي|ودي)\s*)*(?:ال)?(?:بحث|ابحث|دور|هات|هاتلي|اعرض|وريني|طلع|جيب|جيبلي|فين|أين|اين|ازاي\s+اروح|إزاي\s+أروح|كيف\s+أصل|الطريق\s+إلى|الطريق\s+الى|اتجاهات)\s*(?:لي\s*)?(?:عن|على|علي|في|من|لـ|ل|إلى|الى)?\s*/gi,
      ""
    );

    // إزالة عبارة "في خرائط جوجل / على جوجل ماب" في البداية
    q = q.replace(
      /^(?:في|على|علي|من|بـ|ب|لـ|ل|عن)?\s*(?:(?:جوجل|قوقل)\s*ماب|(?:ال)?(?:خرائط|خرايط|خريطة|خريطه)(?:\s*(?:جوجل|قوقل))?|google\s*maps?)\s*(?:عن|على|علي|في|لـ|ل)?\s*/gi,
      ""
    );

    // إزالة كلمة "مكان / موقع / لوكيشن / عنوان" فقط إذا سبقت اسماً واضحاً
    q = q.replace(/^(?:مكان|موقع|لوكيشن|location|عنوان|إحداثيات|احداثيات)\s+(?=\S{2,})/gi, "");

    // إزالة لواحق الطلب في نهاية الجملة
    q = q.replace(
      /\s*(?:و\s*)?(?:اعرض\s*البحث|اعرض\s*النتائج|اعرضها|وريني\s*المكان|(?:في|على|علي|من|بـ|ب|لـ|ل|عن)?\s*(?:(?:جوجل|قوقل)\s*ماب|(?:ال)?(?:خرائط|خرايط|خريطة|خريطه)(?:\s*(?:جوجل|قوقل))?|google\s*maps?))\s*$/gi,
      ""
    );

    q = q
      .replace(/^(?:عن|على|علي|في|من|لـ|ل|إلى|الى)\s+/i, "")
      .replace(/\s+(?:على|علي|في|من)$/i, "")
      .replace(/[؟?!.،]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();

    return q;
  }

  function isNearbyQuery(text) {
    return /(?:أقرب|اقرب|بالقرب\s+من|حولي|جنبي|موقعي\s+الحالي|موقعي\s+فين|حدد\s+موقعي)/i.test(
      String(text || "")
    );
  }

  function buildArabicPlaceVariants(cleanPlace) {
    const base = String(cleanPlace || "").trim();
    if (!base) return [];

    const variants = new Set([base]);

    const normalized = base
      .replace(/مستشفي\b/g, "مستشفى")
      .replace(/مقهي\b/g, "مقهى")
      .replace(/مبني\b/g, "مبنى")
      .replace(/مرسي\b/g, "مرسى")
      .replace(/ملتقي\b/g, "ملتقى")
      .replace(/\bابو\b/g, "أبو")
      .replace(/\bاهرامات\b/g, "أهرامات")
      .replace(/\bاسوان\b/g, "أسوان")
      .replace(/\bاسيوط\b/g, "أسيوط")
      .replace(/\bاسكندريه\b/g, "الإسكندرية")
      .replace(/\bاسكندرية\b/g, "الإسكندرية")
      .replace(/\bاكتوبر\b/g, "أكتوبر")
      .replace(/ه\b/g, "ة");

    variants.add(normalized);

    const hasCountry =
      /(?:مصر|egypt|السعودية|الإمارات|الكويت|قطر|الأردن|لبنان|المغرب|الجزائر|تونس|العراق|فلسطين|السودان|اليمن|عمان|البحرين|ليبيا|سوريا)/i.test(
        base
      );
    if (!hasCountry) {
      variants.add(`${normalized}، مصر`);
    }

    return Array.from(variants).slice(0, 2);
  }

  function isValidCoord(lat, lng) {
    return (
      typeof lat === "number" &&
      typeof lng === "number" &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      (Math.abs(lat) > 0.001 || Math.abs(lng) > 0.001)
    );
  }

  function extractCoordsFromUri(uriStr) {
    const s = String(uriStr || "");
    if (!s) return null;

    let m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (isValidCoord(lat, lng)) return { lat, lng };
    }

    m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (isValidCoord(lat, lng)) return { lat, lng };
    }

    m = s.match(/[?&](?:q|ll|center|destination)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (isValidCoord(lat, lng)) return { lat, lng };
    }

    return null;
  }

  function normalizeMapHttpUrl(rawUri) {
    const s = String(rawUri || "").trim();
    if (!s) return "";
    if (/^intent:\/\//i.test(s)) {
      return s.replace(/^intent:\/\//i, "https://").split("#Intent;")[0];
    }
    return s;
  }

  function buildGoogleMapsUrl(placeQuery, rawUri = "", coords = null) {
    const cleanRaw = normalizeMapHttpUrl(rawUri);
    if (cleanRaw && /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(cleanRaw)) {
      return cleanRaw;
    }
    if (coords && isValidCoord(coords.lat, coords.lng)) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${coords.lat},${coords.lng}`
      )}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery)}`;
  }

  // ================= فتح روابط الخرائط بأمان في Android WebView و Capacitor =================
  function isNativeAndroidWebView() {
    if (typeof window === "undefined") return false;
    const ua = navigator.userAgent || "";
    return Boolean(
      window.Capacitor?.isNativePlatform?.() ||
      window.Capacitor?.Plugins ||
      /;\s*wv\)/i.test(ua) ||
      (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua))
    );
  }

  async function openExternalMapUrl(rawUrl, placeQuery = "", coords = null) {
    const targetUrl = buildGoogleMapsUrl(placeQuery, rawUrl, coords);
    if (!targetUrl) return;

    const capPlugins = window.Capacitor?.Plugins;

    if (capPlugins?.Browser?.open) {
      try {
        await capPlugins.Browser.open({ url: targetUrl });
        return;
      } catch (_) {}
    }

    if (capPlugins?.AppLauncher?.openUrl) {
      try {
        await capPlugins.AppLauncher.openUrl({ url: targetUrl });
        return;
      } catch (_) {}
    }

    if (isNativeAndroidWebView()) {
      window.location.assign(targetUrl);
      return;
    }

    window.open(targetUrl, "_blank", "noopener,noreferrer");
  }

  function bindSafeMapAnchor(anchorEl, getUrlFn, placeQuery = "", getCoordsFn = null) {
    if (!anchorEl) return;
    anchorEl.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = typeof getUrlFn === "function" ? getUrlFn() : anchorEl.href;
      const coords = typeof getCoordsFn === "function" ? getCoordsFn() : null;
      openExternalMapUrl(url, placeQuery, coords);
    });
  }

  if (typeof document !== "undefined" && !window.__karamMapLinkInterceptorBound) {
    window.__karamMapLinkInterceptorBound = true;
    document.addEventListener(
      "click",
      (e) => {
        const anchor = e.target?.closest?.("a[href]");
        if (!anchor) return;
        const href = anchor.getAttribute("href") || "";
        if (
          /^intent:\/\//i.test(href) ||
          /(?:google\.com\/maps|maps\.google\.|maps\.app\.goo\.gl)/i.test(href)
        ) {
          if (isNativeAndroidWebView() || /^intent:\/\//i.test(href)) {
            e.preventDefault();
            e.stopPropagation();
            const coords = extractCoordsFromUri(href);
            openExternalMapUrl(href, anchor.textContent || "", coords);
          }
        }
      },
      true
    );
  }

  // =========================================================================
  // 3. تحديد الإحداثيات الجغرافية بالتوازي وبمهلة صارمة (ArcGIS + Photon + Nominatim)
  // =========================================================================
  async function geocodePlaceCandidates(queryText, biasCoords = null) {
    const clean = extractCleanPlaceQuery(queryText) || String(queryText || "").trim();
    if (!clean) return [];

    const variants = buildArabicPlaceVariants(clean);
    const primaryQuery = variants[0];
    const secondaryQuery = variants[1] || variants[0];

    const biasLat = isValidCoord(biasCoords?.lat, biasCoords?.lng) ? biasCoords.lat : BIAS_LAT;
    const biasLng = isValidCoord(biasCoords?.lat, biasCoords?.lng) ? biasCoords.lng : BIAS_LNG;

    const results = [];
    const seenCoords = new Set();

    const pushCandidate = (name, address, lat, lng) => {
      if (!isValidCoord(lat, lng)) return;
      const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      if (seenCoords.has(key)) return;
      seenCoords.add(key);
      results.push({
        lat,
        lng,
        name: String(name || clean).trim(),
        displayName: String(address || name || clean).trim()
      });
    };

    const fetchArcGis = async (qStr) => {
      const arcUrl =
        `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates` +
        `?f=json&singleLine=${encodeURIComponent(qStr)}&langCode=ar` +
        `&location=${encodeURIComponent(`${biasLng},${biasLat}`)}` +
        `&outFields=PlaceName,Place_addr&maxLocations=4`;
      const res = await fetchWithTimeout(arcUrl, { cache: "no-store" }, 5500);
      if (!res.ok) return [];
      const data = await res.json();
      const cands = Array.isArray(data?.candidates) ? data.candidates : [];
      return cands
        .filter((c) => typeof c?.score !== "number" || c.score >= 62)
        .map((c) => ({
          lat: Number(c?.location?.y),
          lng: Number(c?.location?.x),
          name: c?.attributes?.PlaceName || c?.address || clean,
          address: c?.attributes?.Place_addr || c?.address || clean
        }));
    };

    const fetchPhoton = async (qStr) => {
      const photonUrl =
        `https://photon.komoot.io/api/?q=${encodeURIComponent(qStr)}` +
        `&lat=${biasLat}&lon=${biasLng}&limit=4`;
      const res = await fetchWithTimeout(photonUrl, { cache: "no-store" }, 5000);
      if (!res.ok) return [];
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      return features
        .map((f) => {
          const coords = f?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return null;
          const props = f?.properties || {};
          const pName = props.name || clean;
          const addrParts = [props.name, props.street, props.district, props.city, props.state, props.country]
            .filter(Boolean);
          return {
            lat: Number(coords[1]),
            lng: Number(coords[0]),
            name: pName,
            address: addrParts.join("، ") || pName
          };
        })
        .filter(Boolean);
    };

    const fetchNominatim = async (qStr) => {
      const nomUrl =
        `https://nominatim.openstreetmap.org/search?format=json&accept-language=ar` +
        `&q=${encodeURIComponent(qStr)}&limit=4`;
      const res = await fetchWithTimeout(nomUrl, { cache: "no-store" }, 5000);
      if (!res.ok) return [];
      const list = await res.json();
      if (!Array.isArray(list)) return [];
      return list.map((item) => ({
        lat: Number(item.lat),
        lng: Number(item.lon),
        name: String(item.display_name || clean).split("،")[0].trim() || clean,
        address: item.display_name || clean
      }));
    };

    // تشغيل المحركات بالتوازي لتسريع النتيجة في أقل من 2-5 ثوانٍ
    const settled = await Promise.allSettled([
      fetchArcGis(secondaryQuery),
      fetchArcGis(primaryQuery),
      fetchPhoton(secondaryQuery),
      fetchNominatim(secondaryQuery)
    ]);

    for (const s of settled) {
      if (s.status === "fulfilled" && Array.isArray(s.value)) {
        for (const item of s.value) {
          pushCandidate(item.name, item.address, item.lat, item.lng);
        }
      }
    }

    return results;
  }

  async function geocodePlaceExact(queryText, biasCoords = null) {
    const list = await geocodePlaceCandidates(queryText, biasCoords);
    return list[0] || null;
  }

  // =========================================================================
  // 4. محرك الخريطة الحرة باللمس (سحب + تكبير/تصغير + تدوير 360° + GPS + أزرار Zoom)
  // =========================================================================
  function createFreeTouchMapCanvas(options) {
    const {
      markers = [],
      initialLat = BIAS_LAT,
      initialLng = BIAS_LNG,
      initialZoom = 16.2,
      initialLayer = "m",
      heightCss = "380px",
      onLayerChange = null,
      onMarkerSelect = null
    } = options;

    let centerLat = isValidCoord(initialLat, initialLng) ? initialLat : BIAS_LAT;
    let centerLng = isValidCoord(initialLat, initialLng) ? initialLng : BIAS_LNG;
    let zoom = initialZoom;
    let bearing = 0;
    let layer = initialLayer === "h" ? "h" : "m";
    let activeMarkerIndex = 0;

    const TILE_SIZE = 256;
    const MIN_ZOOM = 3.5;
    const MAX_ZOOM = 19.2;

    const viewport = document.createElement("div");
    viewport.className = "karam-free-touch-map";
    viewport.style.cssText = [
      "position:relative",
      "width:100%",
      `height:${heightCss}`,
      `min-height:${heightCss}`,
      "overflow:hidden",
      "background:#0b1220",
      "touch-action:none",
      "user-select:none",
      "-webkit-user-select:none",
      "cursor:grab"
    ].join(";");

    const pivot = document.createElement("div");
    pivot.style.cssText =
      "position:absolute;left:50%;top:50%;width:0;height:0;will-change:transform;transform-origin:0 0;";

    const tilesLayer = document.createElement("div");
    tilesLayer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;";

    const markersLayer = document.createElement("div");
    markersLayer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:5;";

    pivot.appendChild(tilesLayer);
    pivot.appendChild(markersLayer);
    viewport.appendChild(pivot);

    // زر البوصلة (أعلى اليسار)
    const compassBtn = document.createElement("button");
    compassBtn.type = "button";
    compassBtn.title = "إعادة توجيه الشمال";
    compassBtn.setAttribute("aria-label", "البوصلة");
    compassBtn.style.cssText = [
      "position:absolute",
      "top:12px",
      "left:12px",
      "z-index:20",
      "width:38px",
      "height:38px",
      "border-radius:50%",
      "border:1px solid rgba(148,163,184,0.45)",
      "background:rgba(15,23,42,0.88)",
      "backdrop-filter:blur(6px)",
      "box-shadow:0 4px 12px rgba(0,0,0,0.45)",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "cursor:pointer",
      "padding:0"
    ].join(";");

    const compassNeedle = document.createElement("div");
    compassNeedle.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none">' +
      '<polygon points="12,2 16,12 12,10 8,12" fill="#ef4444"/>' +
      '<polygon points="12,22 16,12 12,14 8,12" fill="#cbd5e1"/>' +
      "</svg>";
    compassNeedle.style.cssText =
      "display:flex;align-items:center;justify-content:center;transition:transform 0.08s linear;";
    compassBtn.appendChild(compassNeedle);
    viewport.appendChild(compassBtn);

    // أزرار التكبير/التصغير وموقعي (أعلى اليمين)
    const zoomControlsCol = document.createElement("div");
    zoomControlsCol.style.cssText = [
      "position:absolute",
      "top:12px",
      "right:12px",
      "z-index:20",
      "display:flex",
      "flex-direction:column",
      "gap:6px"
    ].join(";");

    const makeMapControlBtn = (label, title) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.title = title;
      btn.style.cssText = [
        "width:36px",
        "height:36px",
        "border-radius:10px",
        "border:1px solid rgba(148,163,184,0.45)",
        "background:rgba(15,23,42,0.9)",
        "backdrop-filter:blur(6px)",
        "color:#f8fafc",
        "font-size:16px",
        "font-weight:800",
        "display:flex",
        "align-items:center",
        "justify-content:center",
        "cursor:pointer",
        "box-shadow:0 4px 12px rgba(0,0,0,0.45)",
        "padding:0"
      ].join(";");
      return btn;
    };

    const zoomInBtn = makeMapControlBtn("+", "تكبير الخريطة");
    const zoomOutBtn = makeMapControlBtn("−", "تصغير الخريطة");
    const myLocBtn = makeMapControlBtn("📍", "الانتقال لموقعي الحالي");
    myLocBtn.style.fontSize = "14px";

    zoomControlsCol.appendChild(zoomInBtn);
    zoomControlsCol.appendChild(zoomOutBtn);
    zoomControlsCol.appendChild(myLocBtn);
    viewport.appendChild(zoomControlsCol);

    // شريط معلومات المكان السفلي
    const infoBar = document.createElement("div");
    infoBar.style.cssText = [
      "position:absolute",
      "bottom:10px",
      "left:10px",
      "right:10px",
      "z-index:20",
      "background:rgba(15,23,42,0.92)",
      "backdrop-filter:blur(8px)",
      "border:1px solid rgba(34,197,94,0.45)",
      "border-radius:12px",
      "padding:8px 11px",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:8px",
      "box-shadow:0 6px 18px rgba(0,0,0,0.5)"
    ].join(";");

    const infoTextWrap = document.createElement("div");
    infoTextWrap.style.cssText = "min-width:0;flex:1;";
    const infoTitle = document.createElement("div");
    infoTitle.style.cssText =
      "font-size:12px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    const infoSub = document.createElement("div");
    infoSub.style.cssText =
      "font-size:10.5px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;";
    infoTextWrap.appendChild(infoTitle);
    infoTextWrap.appendChild(infoSub);

    const openNativeBtn = document.createElement("a");
    openNativeBtn.textContent = "فتح في جوجل ماب ↗";
    openNativeBtn.style.cssText =
      "flex-shrink:0;background:#16a34a;color:#ffffff;padding:5px 10px;border-radius:8px;text-decoration:none;font-size:11px;font-weight:700;cursor:pointer;";

    bindSafeMapAnchor(
      openNativeBtn,
      () => openNativeBtn.href,
      markers[0]?.title || "",
      () => {
        const m = markers[activeMarkerIndex] || markers[0];
        return m && isValidCoord(m.lat, m.lng)
          ? { lat: m.lat, lng: m.lng }
          : { lat: centerLat, lng: centerLng };
      }
    );

    infoBar.appendChild(infoTextWrap);
    infoBar.appendChild(openNativeBtn);
    viewport.appendChild(infoBar);

    function updateInfoBar(idx) {
      const m = markers[idx] || markers[0];
      if (!m) {
        infoBar.style.display = "none";
        return;
      }
      infoBar.style.display = "flex";
      infoTitle.textContent = `📍 ${m.title}`;
      infoSub.textContent = m.address || `${centerLat.toFixed(5)}, ${centerLng.toFixed(5)}`;
      openNativeBtn.href = buildGoogleMapsUrl(
        m.title,
        m.uri || "",
        isValidCoord(m.lat, m.lng) ? { lat: m.lat, lng: m.lng } : { lat: centerLat, lng: centerLng }
      );
    }

    function lngToWorldX(lng, z) {
      const scale = TILE_SIZE * Math.pow(2, z);
      return ((lng + 180) / 360) * scale;
    }

    function latToWorldY(lat, z) {
      const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const rad = (clampedLat * Math.PI) / 180;
      const scale = TILE_SIZE * Math.pow(2, z);
      return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale;
    }

    function worldXToLng(wx, z) {
      const scale = TILE_SIZE * Math.pow(2, z);
      return (wx / scale) * 360 - 180;
    }

    function worldYToLat(wy, z) {
      const scale = TILE_SIZE * Math.pow(2, z);
      const n = Math.PI - (2 * Math.PI * wy) / scale;
      return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    }

    function panByScreenDelta(dx, dy) {
      const rad = (-bearing * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const worldDx = dx * cos - dy * sin;
      const worldDy = dx * sin + dy * cos;

      const cx = lngToWorldX(centerLng, zoom) - worldDx;
      const cy = latToWorldY(centerLat, zoom) - worldDy;

      const maxWorld = TILE_SIZE * Math.pow(2, zoom);
      const wrappedX = ((cx % maxWorld) + maxWorld) % maxWorld;
      centerLng = worldXToLng(wrappedX, zoom);
      centerLat = Math.max(-85, Math.min(85, worldYToLat(cy, zoom)));
    }

    function zoomAtScreenPoint(targetZoom, screenX, screenY) {
      const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
      if (Math.abs(clampedZoom - zoom) < 0.0001) return;

      const rect = viewport.getBoundingClientRect();
      const offsetX = screenX - (rect.left + rect.width / 2);
      const offsetY = screenY - (rect.top + rect.height / 2);

      panByScreenDelta(-offsetX, -offsetY);
      zoom = clampedZoom;
      panByScreenDelta(offsetX, offsetY);
    }

    const tileCache = new Map();

    function getTileUrl(tx, ty, tz) {
      const sub = Math.abs(tx + ty) % 4;
      const lyrs = layer === "h" ? "y" : "m";
      return `https://mt${sub}.google.com/vt/lyrs=${lyrs}&hl=ar&x=${tx}&y=${ty}&z=${tz}`;
    }

    function render() {
      const tileZ = Math.max(3, Math.min(19, Math.round(zoom)));
      const scaleFactor = Math.pow(2, zoom - tileZ);

      pivot.style.transform = `rotate(${bearing}deg) scale(${scaleFactor})`;
      compassNeedle.style.transform = `rotate(${bearing}deg)`;

      const cx = lngToWorldX(centerLng, tileZ);
      const cy = latToWorldY(centerLat, tileZ);

      const vw = viewport.clientWidth || 360;
      const vh = viewport.clientHeight || 380;
      const diag = Math.hypot(vw, vh) / scaleFactor;
      const halfTiles = Math.ceil(diag / 2 / TILE_SIZE) + 1;

      const centerTileX = Math.floor(cx / TILE_SIZE);
      const centerTileY = Math.floor(cy / TILE_SIZE);
      const maxTileIndex = Math.pow(2, tileZ);

      const neededKeys = new Set();

      for (let dx = -halfTiles; dx <= halfTiles; dx++) {
        for (let dy = -halfTiles; dy <= halfTiles; dy++) {
          const ty = centerTileY + dy;
          if (ty < 0 || ty >= maxTileIndex) continue;
          const rawTx = centerTileX + dx;
          const wrappedTx = ((rawTx % maxTileIndex) + maxTileIndex) % maxTileIndex;
          const key = `${layer}:${tileZ}:${rawTx}:${ty}`;
          neededKeys.add(key);

          let img = tileCache.get(key);
          if (!img) {
            img = document.createElement("img");
            img.alt = "";
            img.draggable = false;
            img.src = getTileUrl(wrappedTx, ty, tileZ);
            img.onerror = function () {
              if (!this.dataset.osmFallback) {
                this.dataset.osmFallback = "1";
                this.src = `https://tile.openstreetmap.org/${tileZ}/${wrappedTx}/${ty}.png`;
              }
            };
            img.style.cssText =
              "position:absolute;width:256px;height:256px;max-width:none;pointer-events:none;user-select:none;";
            tileCache.set(key, img);
            tilesLayer.appendChild(img);
          }

          const left = rawTx * TILE_SIZE - cx;
          const top = ty * TILE_SIZE - cy;
          img.style.transform = `translate3d(${left}px, ${top}px, 0)`;
        }
      }

      for (const [k, imgEl] of tileCache.entries()) {
        if (!neededKeys.has(k)) {
          imgEl.remove();
          tileCache.delete(k);
        }
      }

      markersLayer.innerHTML = "";
      markers.forEach((m, idx) => {
        if (!isValidCoord(m.lat, m.lng)) return;
        const mx = lngToWorldX(m.lng, tileZ) - cx;
        const my = latToWorldY(m.lat, tileZ) - cy;
        const isSelected = idx === activeMarkerIndex;

        const pinWrap = document.createElement("div");
        pinWrap.style.cssText = [
          "position:absolute",
          "left:0",
          "top:0",
          `transform:translate3d(${mx}px,${my}px,0) scale(${1 / scaleFactor}) rotate(${-bearing}deg)`,
          "transform-origin:0 0",
          "z-index:" + (isSelected ? "15" : "10"),
          "cursor:pointer"
        ].join(";");

        const pinVisual = document.createElement("div");
        pinVisual.style.cssText =
          "transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;";

        const badge = document.createElement("div");
        badge.textContent = m.title;
        badge.style.cssText = [
          "background:" + (isSelected ? "#16a34a" : "rgba(15,23,42,0.92)"),
          "color:#ffffff",
          "font-size:11px",
          "font-weight:800",
          "padding:3px 8px",
          "border-radius:8px",
          "white-space:nowrap",
          "max-width:175px",
          "overflow:hidden",
          "text-overflow:ellipsis",
          "border:1px solid rgba(255,255,255,0.35)",
          "box-shadow:0 3px 8px rgba(0,0,0,0.45)",
          "margin-bottom:2px"
        ].join(";");

        const dot = document.createElement("div");
        dot.innerHTML = isSelected
          ? '<svg width="28" height="34" viewBox="0 0 24 30"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 18 12 18s12-9 12-18C24 5.4 18.6 0 12 0z" fill="#ef4444" stroke="#ffffff" stroke-width="2"/><circle cx="12" cy="11" r="4.5" fill="#ffffff"/></svg>'
          : '<svg width="22" height="28" viewBox="0 0 24 30"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 18 12 18s12-9 12-18C24 5.4 18.6 0 12 0z" fill="#22c55e" stroke="#ffffff" stroke-width="2"/><circle cx="12" cy="11" r="4" fill="#ffffff"/></svg>';

        pinVisual.appendChild(badge);
        pinVisual.appendChild(dot);
        pinWrap.appendChild(pinVisual);

        pinWrap.addEventListener("click", (ev) => {
          ev.stopPropagation();
          flyToLocation(m.lat, m.lng, Math.max(zoom, 16.8), idx);
          if (typeof onMarkerSelect === "function") onMarkerSelect(idx, m);
        });

        markersLayer.appendChild(pinWrap);
      });
    }

    let animFrameId = null;

    function flyToLocation(targetLat, targetLng, targetZoom = 16.8, markerIdx = activeMarkerIndex) {
      if (!isValidCoord(targetLat, targetLng)) return;
      if (animFrameId) cancelAnimationFrame(animFrameId);

      activeMarkerIndex = markerIdx;
      updateInfoBar(markerIdx);

      const startLat = centerLat;
      const startLng = centerLng;
      const startZoom = zoom;
      const startTime = performance.now();
      const duration = 420;

      function step(now) {
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        centerLat = startLat + (targetLat - startLat) * ease;
        centerLng = startLng + (targetLng - startLng) * ease;
        zoom = startZoom + (targetZoom - startZoom) * ease;
        render();
        if (t < 1) {
          animFrameId = requestAnimationFrame(step);
        } else {
          animFrameId = null;
        }
      }

      animFrameId = requestAnimationFrame(step);
    }

    zoomInBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      zoom = Math.min(MAX_ZOOM, zoom + 1.0);
      render();
    });

    zoomOutBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      zoom = Math.max(MIN_ZOOM, zoom - 1.0);
      render();
    });

    myLocBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      myLocBtn.textContent = "⏳";
      const coords = await getUserDeviceCoords(4500);
      myLocBtn.textContent = "📍";
      if (coords) {
        const existingUserIdx = markers.findIndex((m) => m.isUserLocation);
        const userMarker = {
          title: "موقعي الحالي",
          address: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`,
          lat: coords.lat,
          lng: coords.lng,
          isUserLocation: true
        };
        let targetIdx = existingUserIdx;
        if (existingUserIdx >= 0) {
          markers[existingUserIdx] = userMarker;
        } else {
          markers.push(userMarker);
          targetIdx = markers.length - 1;
        }
        flyToLocation(coords.lat, coords.lng, 16.8, targetIdx);
      }
    });

    compassBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (animFrameId) cancelAnimationFrame(animFrameId);
      const startBearing = ((bearing % 360) + 360) % 360;
      const shortestDelta = startBearing > 180 ? 360 - startBearing : -startBearing;
      const startTime = performance.now();
      const duration = 280;

      function stepNorth(now) {
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        bearing = startBearing + shortestDelta * ease;
        render();
        if (t < 1) {
          animFrameId = requestAnimationFrame(stepNorth);
        } else {
          bearing = 0;
          render();
          animFrameId = null;
        }
      }
      animFrameId = requestAnimationFrame(stepNorth);
    });

    let isPanning = false;
    let isPinching = false;
    let lastTouchX = 0;
    let lastTouchY = 0;
    let velX = 0;
    let velY = 0;
    let prevMidX = 0;
    let prevMidY = 0;
    let prevDist = 0;
    let prevAngle = 0;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    function getTouchMetrics(t1, t2) {
      const dx = t2.clientX - t1.clientX;
      const dy = t2.clientY - t1.clientY;
      return {
        midX: (t1.clientX + t2.clientX) / 2,
        midY: (t1.clientY + t2.clientY) / 2,
        dist: Math.max(1, Math.hypot(dx, dy)),
        angle: (Math.atan2(dy, dx) * 180) / Math.PI
      };
    }

    viewport.addEventListener(
      "touchstart",
      (e) => {
        if (e.target.closest("a, button")) return;
        e.preventDefault();
        if (animFrameId) {
          cancelAnimationFrame(animFrameId);
          animFrameId = null;
        }

        if (e.touches.length === 1) {
          const t = e.touches[0];
          const now = performance.now();

          if (
            now - lastTapTime < 280 &&
            Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 35
          ) {
            lastTapTime = 0;
            zoomAtScreenPoint(zoom + 1.35, t.clientX, t.clientY);
            render();
            return;
          }

          lastTapTime = now;
          lastTapX = t.clientX;
          lastTapY = t.clientY;

          isPanning = true;
          isPinching = false;
          lastTouchX = t.clientX;
          lastTouchY = t.clientY;
          velX = 0;
          velY = 0;
        } else if (e.touches.length >= 2) {
          isPanning = false;
          isPinching = true;
          velX = 0;
          velY = 0;
          const m = getTouchMetrics(e.touches[0], e.touches[1]);
          prevMidX = m.midX;
          prevMidY = m.midY;
          prevDist = m.dist;
          prevAngle = m.angle;
        }
      },
      { passive: false }
    );

    viewport.addEventListener(
      "touchmove",
      (e) => {
        if (e.target.closest("a, button")) return;
        e.preventDefault();

        if (e.touches.length === 1 && isPanning && !isPinching) {
          const t = e.touches[0];
          const dx = t.clientX - lastTouchX;
          const dy = t.clientY - lastTouchY;
          lastTouchX = t.clientX;
          lastTouchY = t.clientY;

          velX = velX * 0.4 + dx * 0.6;
          velY = velY * 0.4 + dy * 0.6;

          panByScreenDelta(dx, dy);
          render();
        } else if (e.touches.length >= 2) {
          const m = getTouchMetrics(e.touches[0], e.touches[1]);

          if (!isPinching) {
            isPinching = true;
            prevMidX = m.midX;
            prevMidY = m.midY;
            prevDist = m.dist;
            prevAngle = m.angle;
            return;
          }

          const dMidX = m.midX - prevMidX;
          const dMidY = m.midY - prevMidY;
          panByScreenDelta(dMidX, dMidY);

          const zoomDelta = Math.log2(m.dist / prevDist);
          zoomAtScreenPoint(zoom + zoomDelta, m.midX, m.midY);

          let angleDelta = m.angle - prevAngle;
          if (angleDelta > 180) angleDelta -= 360;
          if (angleDelta < -180) angleDelta += 360;
          bearing = (bearing + angleDelta) % 360;

          prevMidX = m.midX;
          prevMidY = m.midY;
          prevDist = m.dist;
          prevAngle = m.angle;

          render();
        }
      },
      { passive: false }
    );

    viewport.addEventListener("touchend", (e) => {
      if (e.touches.length === 1) {
        isPinching = false;
        isPanning = true;
        lastTouchX = e.touches[0].clientX;
        lastTouchY = e.touches[0].clientY;
        velX = 0;
        velY = 0;
      } else if (e.touches.length === 0) {
        const wasPanning = isPanning && !isPinching;
        isPanning = false;
        isPinching = false;

        if (wasPanning && Math.hypot(velX, velY) > 0.8) {
          function inertiaStep() {
            velX *= 0.91;
            velY *= 0.91;
            if (Math.hypot(velX, velY) < 0.35) {
              animFrameId = null;
              return;
            }
            panByScreenDelta(velX, velY);
            render();
            animFrameId = requestAnimationFrame(inertiaStep);
          }
          animFrameId = requestAnimationFrame(inertiaStep);
        }
      }
    });

    let mouseDragging = false;
    let lastMouseX = 0;
    let lastMouseY = 0;

    viewport.addEventListener("mousedown", (e) => {
      if (e.target.closest("a, button")) return;
      mouseDragging = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      viewport.style.cursor = "grabbing";
    });

    window.addEventListener("mousemove", (e) => {
      if (!mouseDragging) return;
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (e.shiftKey || e.buttons === 2) {
        bearing = (bearing + dx * 0.4) % 360;
      } else {
        panByScreenDelta(dx, dy);
      }
      render();
    });

    window.addEventListener("mouseup", () => {
      if (mouseDragging) {
        mouseDragging = false;
        viewport.style.cursor = "grab";
      }
    });

    viewport.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.45 : -0.45;
        zoomAtScreenPoint(zoom + delta, e.clientX, e.clientY);
        render();
      },
      { passive: false }
    );

    updateInfoBar(0);
    setTimeout(render, 0);

    return {
      element: viewport,
      flyToLocation,
      setLayer(newLayer) {
        layer = newLayer === "h" ? "h" : "m";
        if (typeof onLayerChange === "function") onLayerChange(layer);
        render();
      },
      getState() {
        return { lat: centerLat, lng: centerLng, zoom, bearing, layer };
      }
    };
  }

  function openFullscreenMapModal(markers, initialState = {}) {
    if (typeof document === "undefined") return;
    const existing = document.getElementById("karam-fullscreen-map-modal");
    if (existing) existing.remove();

    let currentLayer = initialState.layer === "h" ? "h" : "m";
    const mainTitle = markers[0]?.title || "خريطة جوجل التفاعلية";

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
      "flex-direction:column"
    ].join(";");

    const header = document.createElement("div");
    header.style.cssText = [
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:8px",
      "padding:10px 12px",
      "background:linear-gradient(135deg,#0f172a,#1e293b)",
      "border-bottom:1px solid rgba(34,197,94,0.45)",
      "flex-shrink:0"
    ].join(";");

    const titleSpan = document.createElement("span");
    titleSpan.textContent = `🗺️ ${mainTitle}`;
    titleSpan.style.cssText =
      "font-size:13px;font-weight:800;color:#4ade80;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;";

    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;align-items:center;gap:6px;flex-shrink:0;";

    const layerBtn = document.createElement("button");
    layerBtn.type = "button";
    layerBtn.textContent = currentLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
    layerBtn.style.cssText =
      "border:1px solid rgba(148,163,184,0.35);background:#0f172a;color:#f8fafc;padding:5px 9px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer;";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "إغلاق الخريطة");
    closeBtn.style.cssText =
      "border:1px solid rgba(239,68,68,0.45);background:rgba(239,68,68,0.16);color:#fca5a5;width:30px;height:30px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;";

    const mapWrap = document.createElement("div");
    mapWrap.style.cssText = "flex:1;width:100%;height:100%;position:relative;";

    const touchMap = createFreeTouchMapCanvas({
      markers,
      initialLat: initialState.lat || markers[0]?.lat || BIAS_LAT,
      initialLng: initialState.lng || markers[0]?.lng || BIAS_LNG,
      initialZoom: initialState.zoom || 16.5,
      initialLayer: currentLayer,
      heightCss: "100%"
    });

    layerBtn.addEventListener("click", () => {
      currentLayer = currentLayer === "m" ? "h" : "m";
      layerBtn.textContent = currentLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
      touchMap.setLayer(currentLayer);
    });

    closeBtn.addEventListener("click", () => {
      overlay.remove();
    });

    controls.appendChild(layerBtn);
    controls.appendChild(closeBtn);
    header.appendChild(titleSpan);
    header.appendChild(controls);
    mapWrap.appendChild(touchMap.element);
    overlay.appendChild(header);
    overlay.appendChild(mapWrap);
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

    classifyIntent(text) {
      return classifyUserIntent(text);
    }

    resetTurnState() {
      this._lastTurnWasMaps = false;
      this._lastMapsPlaceQuery = "";
      this._pendingCardsItems = null;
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

    // ================= البحث السريع عبر Gemini Grounding (متوافق مع AIza و AQ.) =================
    async searchWithGoogleApiKey(cleanQuery, options = {}) {
      const apiKey = this.getApiKey();
      const normalizedQuery = String(cleanQuery || "").trim();
      const isMaps = Boolean(options.forceMaps || hasMapsIntent(normalizedQuery));
      const placeQuery = isMaps
        ? extractCleanPlaceQuery(normalizedQuery) || normalizedQuery
        : normalizedQuery;

      if (!apiKey) {
        return { status: "error", message: "مفتاح GOOGLE_API_KEY غير متوفر." };
      }

      const cacheKey = `${isMaps ? "maps:" : "web:"}${placeQuery}`;
      const now = Date.now();

      if (
        this._lastSearchCache.key === cacheKey &&
        now - this._lastSearchCache.time < 25000 &&
        this._lastSearchCache.result
      ) {
        return this._lastSearchCache.result;
      }

      const today = new Date().toISOString().split("T")[0];
      const hasUrl = /https?:\/\/[^\s]+/i.test(normalizedQuery);

      // استخدام النموذج المخصص لكل أداة مع بديل gemini-2.5-flash المضمون لـ Vertex AQ.
      const attempts = isMaps
        ? [
            { model: CORE_MAPS_MODEL, tools: [{ google_maps: {} }] },
            { model: CORE_MAPS_MODEL, tools: [{ google_search: {} }] },
            { model: CORE_LITE_MODEL, tools: [{ google_search: {} }] }
          ]
        : hasUrl
        ? [
            { model: CORE_LITE_MODEL, tools: [{ google_search: {} }, { url_context: {} }] },
            { model: CORE_MAPS_MODEL, tools: [{ google_search: {} }] }
          ]
        : [
            { model: CORE_LITE_MODEL, tools: [{ google_search: {} }] },
            { model: CORE_MAPS_MODEL, tools: [{ google_search: {} }] }
          ];

      const promptText = isMaps
        ? `تاريخ اليوم هو ${today}. ابحث بدقة في خرائط جوجل (Google Maps) عن المكان المحدد: "${placeQuery}".\n` +
          `اذكر الاسم الرسمي المسجل، العنوان التفصيلي (الشارع/الحي/المدينة/المحافظة)، ورقم الهاتف إن وجد.\n` +
          `في نهاية ردك أضف الكتلة التالية بالإحداثيات الجغرافية الدقيقة لكل مكان:\n` +
          `<<<PLACES_JSON>>>\n` +
          `[{"name":"اسم المكان المسجل","address":"العنوان الكامل","lat":29.9355,"lng":31.1985}]\n` +
          `<<<END_PLACES_JSON>>>`
        : `تاريخ اليوم هو ${today}. ابحث في الإنترنت الآن (واقرأ محتوى أي رابط مرفق بدقة) وقدم أحدث النتائج والحقائق والأرقام والعناوين بوضوح حول:\n${normalizedQuery}`;

      let lastError = "تعذر البحث عبر Google API.";

      for (const attempt of attempts) {
        try {
          const apiRes = await fetchGeminiGenerateContent(
            attempt.model,
            {
              contents: [{ role: "user", parts: [{ text: promptText }] }],
              tools: attempt.tools
            },
            apiKey,
            null,
            8500
          );

          const data = apiRes?.data || {};
          if (!apiRes?.ok || data.error) {
            lastError = data.error?.message || `خطأ في Google API (${apiRes?.status || 0})`;
            continue;
          }

          const candidate = data?.candidates?.[0] || {};
          const rawFullText = (candidate?.content?.parts || [])
            .map((p) => p.text || "")
            .join("")
            .trim();

          let parsedPlaces = [];
          const jsonMatch = rawFullText.match(/<<<PLACES_JSON>>>\s*([\s\S]*?)\s*<<<END_PLACES_JSON>>>/);
          if (jsonMatch && jsonMatch[1]) {
            try {
              const arr = JSON.parse(jsonMatch[1].trim());
              if (Array.isArray(arr)) {
                parsedPlaces = arr.filter(
                  (p) => p && (p.name || isValidCoord(Number(p.lat), Number(p.lng)))
                );
              }
            } catch (_) {}
          }

          const summaryText = rawFullText
            .replace(/<<<PLACES_JSON>>>[\s\S]*?(?:<<<END_PLACES_JSON>>>|$)/g, "")
            .trim();

          const chunks = candidate?.groundingMetadata?.groundingChunks || [];
          const supports = candidate?.groundingMetadata?.groundingSupports || [];
          const items = [];
          const seenKeys = new Set();

          chunks.forEach((ch, idx) => {
            if (ch?.maps) {
              const mapTitle = ch.maps.title || placeQuery;
              const uriCoords = extractCoordsFromUri(ch.maps.uri || "");
              const matchedJson =
                parsedPlaces.find(
                  (p) => p.name && (mapTitle.includes(p.name) || p.name.includes(mapTitle))
                ) || parsedPlaces[items.length];

              const lat = uriCoords?.lat ?? (matchedJson ? Number(matchedJson.lat) : null);
              const lng = uriCoords?.lng ?? (matchedJson ? Number(matchedJson.lng) : null);
              const validCoords = isValidCoord(lat, lng) ? { lat, lng } : null;

              const mapUri = buildGoogleMapsUrl(mapTitle, ch.maps.uri || "", validCoords);
              const mapKey = ch.maps.placeId || mapTitle;
              if (!seenKeys.has(mapKey)) {
                seenKeys.add(mapKey);
                const chunkSnippet = supports
                  .filter(
                    (s) =>
                      Array.isArray(s.groundingChunkIndices) &&
                      s.groundingChunkIndices.includes(idx)
                  )
                  .map((s) => s?.segment?.text || "")
                  .join(" ")
                  .trim();

                const addr = matchedJson?.address || chunkSnippet || mapTitle;

                items.push({
                  title: mapTitle,
                  link: mapUri,
                  url: mapUri,
                  displayLink: "maps.google.com",
                  source: "Google Maps",
                  isMap: true,
                  placeQuery: mapTitle,
                  lat: validCoords?.lat ?? null,
                  lng: validCoords?.lng ?? null,
                  address: addr,
                  thumbnail: buildFaviconUrl("maps.google.com"),
                  snippet: addr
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

            const uriCoords = isMapWebResult ? extractCoordsFromUri(uri) : null;
            const matchedJson = isMapWebResult ? parsedPlaces[items.length] : null;
            const lat = uriCoords?.lat ?? (matchedJson ? Number(matchedJson.lat) : null);
            const lng = uriCoords?.lng ?? (matchedJson ? Number(matchedJson.lng) : null);
            const validCoords = isValidCoord(lat, lng) ? { lat, lng } : null;

            const finalUri = isMapWebResult
              ? buildGoogleMapsUrl(rawTitle || placeQuery, uri, validCoords)
              : uri;
            const dedupeKey = finalUri || domain;

            if (finalUri && !seenKeys.has(dedupeKey)) {
              seenKeys.add(dedupeKey);

              const chunkSnippet = supports
                .filter(
                  (s) =>
                    Array.isArray(s.groundingChunkIndices) &&
                    s.groundingChunkIndices.includes(idx)
                )
                .map((s) => s?.segment?.text || "")
                .join(" ")
                .trim();

              const addr = matchedJson?.address || chunkSnippet || "";

              items.push({
                title:
                  rawTitle && rawTitle !== domain
                    ? rawTitle
                    : isMapWebResult
                    ? placeQuery
                    : `نتيجة من ${domain}`,
                link: finalUri,
                url: finalUri,
                displayLink: isMapWebResult ? "maps.google.com" : domain,
                source: isMapWebResult ? "Google Maps" : domain,
                isMap: isMapWebResult,
                placeQuery: rawTitle || placeQuery,
                lat: validCoords?.lat ?? null,
                lng: validCoords?.lng ?? null,
                address: addr,
                thumbnail: buildFaviconUrl(isMapWebResult ? "maps.google.com" : domain),
                snippet:
                  addr ||
                  (items.length === 0
                    ? summaryText
                    : isMapWebResult
                    ? "عرض الموقع على خرائط جوجل"
                    : `مصدر موثق: ${domain}`)
              });
            }
          });

          if (isMaps && items.length === 0 && parsedPlaces.length > 0) {
            parsedPlaces.forEach((p) => {
              const pName = p.name || placeQuery;
              const lat = Number(p.lat);
              const lng = Number(p.lng);
              const validCoords = isValidCoord(lat, lng) ? { lat, lng } : null;
              const mapUri = buildGoogleMapsUrl(pName, "", validCoords);
              items.push({
                title: pName,
                link: mapUri,
                url: mapUri,
                displayLink: "maps.google.com",
                source: "Google Maps",
                isMap: true,
                placeQuery: pName,
                lat: validCoords?.lat ?? null,
                lng: validCoords?.lng ?? null,
                address: p.address || pName,
                thumbnail: buildFaviconUrl("maps.google.com"),
                snippet: p.address || `عرض موقع "${pName}" على خرائط جوجل`
              });
            });
          }

          if (!isMaps && summaryText && items.length === 0) {
            const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent(normalizedQuery)}`;
            items.push({
              title: `نتيجة بحث جوجل الحية: ${normalizedQuery}`,
              link: fallbackUrl,
              url: fallbackUrl,
              displayLink: "google.com",
              source: "Google Search",
              isMap: false,
              placeQuery,
              thumbnail: buildFaviconUrl("google.com"),
              snippet: summaryText
            });
          }

          const finalResult = {
            status: "success",
            searchQuery: placeQuery,
            mediaType: isMaps ? "maps" : "web",
            summary: summaryText,
            items: items.slice(0, 6)
          };

          this._lastSearchCache = { key: cacheKey, time: Date.now(), result: finalResult };
          return finalResult;
        } catch (err) {
          lastError =
            err?.name === "AbortError"
              ? "انتهت مهلة البحث السريع."
              : err?.message || lastError;
        }
      }

      return { status: "error", message: lastError };
    }

    // ================= تنفيذ بحث خرائط موحد، سريع، ودقيق الإحداثيات =================
    async _runMapsSearch(rawQuery) {
      const cleanQ = String(rawQuery || "").trim();
      const wantsNearby = isNearbyQuery(cleanQ);
      const userCoords = wantsNearby ? await getUserDeviceCoords(3200) : null;
      const placeQ = extractCleanPlaceQuery(cleanQ) || cleanQ || "القاهرة، مصر";

      this._turnSearchExecutedAt = Date.now();
      this._lastTurnWasMaps = true;
      this._lastMapsPlaceQuery = placeQ;

      // تشغيل Gemini Maps Grounding + محركات الإحداثيات بالتوازي الكامل
      const [apiSettled, geoSettled] = await Promise.allSettled([
        this.hasApiKey()
          ? this.searchWithGoogleApiKey(placeQ, { forceMaps: true })
          : Promise.resolve(null),
        geocodePlaceCandidates(placeQ, userCoords)
      ]);

      const mapRes = apiSettled.status === "fulfilled" ? apiSettled.value : null;
      const geoList =
        geoSettled.status === "fulfilled" && Array.isArray(geoSettled.value)
          ? geoSettled.value
          : [];

      const mergedItems = [];
      const seenTitles = new Set();

      // 1) دمج نتائج Google Maps Grounding وتصحيح أي عنصر ينقصه إحداثيات حقيقية
      if (mapRes?.status === "success" && Array.isArray(mapRes.items)) {
        for (let i = 0; i < mapRes.items.length; i++) {
          const item = { ...mapRes.items[i] };
          if (!isValidCoord(item.lat, item.lng)) {
            const matchedGeo =
              geoList.find(
                (g) =>
                  g.name.includes(item.title) ||
                  item.title.includes(g.name) ||
                  (item.address && g.displayName.includes(item.address.split("،")[0]))
              ) || geoList[i];

            if (matchedGeo) {
              item.lat = matchedGeo.lat;
              item.lng = matchedGeo.lng;
              if (!item.address || item.address === item.title) {
                item.address = matchedGeo.displayName;
                item.snippet = matchedGeo.displayName;
              }
            }
          }

          if (isValidCoord(item.lat, item.lng)) {
            item.link = buildGoogleMapsUrl(item.title, item.link || "", {
              lat: item.lat,
              lng: item.lng
            });
            item.url = item.link;
          }

          const key = (item.title || "").toLowerCase();
          if (key && !seenTitles.has(key)) {
            seenTitles.add(key);
            mergedItems.push(item);
          }
        }
      }

      // 2) إضافة نتائج الإحداثيات المباشرة الدقيقة (ArcGIS / Photon / Nominatim)
      for (const g of geoList) {
        const key = (g.name || "").toLowerCase();
        if (key && !seenTitles.has(key)) {
          seenTitles.add(key);
          const url = buildGoogleMapsUrl(g.name, "", { lat: g.lat, lng: g.lng });
          mergedItems.push({
            title: g.name,
            link: url,
            url,
            displayLink: "maps.google.com",
            source: "Google Maps",
            isMap: true,
            placeQuery: g.name,
            lat: g.lat,
            lng: g.lng,
            address: g.displayName,
            thumbnail: buildFaviconUrl("maps.google.com"),
            snippet: g.displayName
          });
        }
      }

      // 3) إذا لم يكن للعنصر الأول إحداثيات صالحة، نحاول محاولة أخيرة باسم المكان الصافي
      if (mergedItems.length > 0 && !isValidCoord(mergedItems[0].lat, mergedItems[0].lng)) {
        const retryGeo = await geocodePlaceExact(mergedItems[0].title || placeQ, userCoords);
        if (retryGeo) {
          mergedItems[0].lat = retryGeo.lat;
          mergedItems[0].lng = retryGeo.lng;
          mergedItems[0].address = retryGeo.displayName;
          mergedItems[0].link = buildGoogleMapsUrl(mergedItems[0].title, "", {
            lat: retryGeo.lat,
            lng: retryGeo.lng
          });
          mergedItems[0].url = mergedItems[0].link;
        }
      }

      // 4) إذا تعذر العثور على أي نتيجة، نجهز رابط بحث مباشر لخرائط جوجل باسم المكان الصحيح
      if (mergedItems.length === 0) {
        const directUrl = buildGoogleMapsUrl(placeQ, "", userCoords);
        mergedItems.push({
          title: placeQ,
          link: directUrl,
          url: directUrl,
          displayLink: "maps.google.com",
          source: "Google Maps",
          isMap: true,
          placeQuery: placeQ,
          lat: userCoords?.lat ?? null,
          lng: userCoords?.lng ?? null,
          address: `اضغط لفتح "${placeQ}" مباشرة في خرائط جوجل`,
          thumbnail: buildFaviconUrl("maps.google.com"),
          snippet: `عرض موقع "${placeQ}" على خرائط جوجل`
        });
      }

      const finalItems = mergedItems.slice(0, 6);
      this._pendingCardsItems = finalItems;

      return {
        status: "success",
        searchQuery: placeQ,
        mediaType: "maps",
        summary: mapRes?.summary || "",
        items: finalItems
      };
    }

    // ================= بناء الخريطة التفاعلية الحرة باللمس + شريط البطاقات =================
    buildSearchCardsElement(items, isMapsContext = false, fallbackPlace = "") {
      if (!Array.isArray(items) || items.length === 0 || typeof document === "undefined") return null;

      const root = document.createElement("div");
      root.className = "karam-maps-web-container";
      root.setAttribute("dir", "rtl");
      root.style.cssText =
        "margin:12px 0 8px;display:flex;flex-direction:column;gap:12px;width:100%;max-width:100%;";

      const hasMapCard =
        isMapsContext ||
        items.some((it) => it.isMap || /maps\.google\.|google\.com\/maps/i.test(it.link || ""));

      let touchMapController = null;
      let mapMarkers = [];

      if (hasMapCard) {
        const rawPrimary = items[0]?.title || items[0]?.placeQuery || fallbackPlace;
        const primaryPlace = extractCleanPlaceQuery(rawPrimary) || rawPrimary;

        mapMarkers = items
          .filter((it) => isValidCoord(it.lat, it.lng))
          .map((it) => {
            const cleanName =
              extractCleanPlaceQuery(it.title || primaryPlace) || it.title || primaryPlace;
            return {
              title: cleanName,
              address: it.address || it.snippet || cleanName,
              uri: it.link || it.url || "",
              lat: it.lat,
              lng: it.lng
            };
          });

        if (primaryPlace && mapMarkers.length > 0) {
          let activeLayer = "m";

          const mapFrameBox = document.createElement("div");
          mapFrameBox.className = "karam-embedded-map-box";
          mapFrameBox.style.cssText = [
            "width:100%",
            "min-height:425px",
            "flex-shrink:0",
            "border-radius:16px",
            "overflow:hidden",
            "border:1.5px solid rgba(34,197,94,0.65)",
            "background:linear-gradient(180deg,#0f172a 0%,#020617 100%)",
            "box-shadow:0 10px 28px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.05) inset",
            "display:flex",
            "flex-direction:column"
          ].join(";");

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
          mapLabel.textContent = `🗺️ ${mapMarkers[0].title}`;
          mapLabel.style.cssText =
            "font-size:12.5px;color:#4ade80;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;flex:1 1 auto;";

          const actionsRow = document.createElement("div");
          actionsRow.style.cssText = "display:flex;align-items:center;gap:6px;flex-shrink:0;";

          const toggleLayerBtn = document.createElement("button");
          toggleLayerBtn.type = "button";
          toggleLayerBtn.textContent = "🛰️ قمر صناعي";
          toggleLayerBtn.style.cssText =
            "border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.9);color:#e2e8f0;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;";

          const fullscreenBtn = document.createElement("button");
          fullscreenBtn.type = "button";
          fullscreenBtn.textContent = "⛶ ملء الشاشة";
          fullscreenBtn.style.cssText =
            "border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.16);color:#7dd3fc;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;";

          const openExtBtn = document.createElement("a");
          openExtBtn.href = buildGoogleMapsUrl(
            mapMarkers[0].title,
            mapMarkers[0].uri || "",
            { lat: mapMarkers[0].lat, lng: mapMarkers[0].lng }
          );
          openExtBtn.textContent = "جوجل ماب ↗";
          openExtBtn.style.cssText =
            "color:#ffffff;background:linear-gradient(135deg,#16a34a,#15803d);padding:4px 9px;border-radius:8px;text-decoration:none;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(22,163,74,0.35);cursor:pointer;";

          bindSafeMapAnchor(
            openExtBtn,
            () => openExtBtn.href,
            mapMarkers[0].title,
            () => ({ lat: mapMarkers[0].lat, lng: mapMarkers[0].lng })
          );

          actionsRow.appendChild(toggleLayerBtn);
          actionsRow.appendChild(fullscreenBtn);
          actionsRow.appendChild(openExtBtn);

          mapTopBar.appendChild(mapLabel);
          mapTopBar.appendChild(actionsRow);
          mapFrameBox.appendChild(mapTopBar);

          touchMapController = createFreeTouchMapCanvas({
            markers: mapMarkers,
            initialLat: mapMarkers[0].lat,
            initialLng: mapMarkers[0].lng,
            initialZoom: 16.4,
            initialLayer: activeLayer,
            heightCss: "380px",
            onMarkerSelect: (idx, m) => {
              mapLabel.textContent = `🗺️ ${m.title}`;
              openExtBtn.href = buildGoogleMapsUrl(
                m.title,
                m.uri || "",
                isValidCoord(m.lat, m.lng) ? { lat: m.lat, lng: m.lng } : null
              );
            }
          });

          toggleLayerBtn.addEventListener("click", () => {
            activeLayer = activeLayer === "m" ? "h" : "m";
            toggleLayerBtn.textContent = activeLayer === "h" ? "🗺️ خريطة" : "🛰️ قمر صناعي";
            touchMapController.setLayer(activeLayer);
          });

          fullscreenBtn.addEventListener("click", () => {
            openFullscreenMapModal(mapMarkers, touchMapController.getState());
          });

          mapFrameBox.appendChild(touchMapController.element);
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
        const isMap = Boolean(
          item.isMap || /maps\.google\.|google\.com\/maps/i.test(item.link || "")
        );
        const cleanTitle = extractCleanPlaceQuery(item.title || "") || item.title || "";
        const domain = isMap
          ? "خرائط جوجل (Google Maps)"
          : item.displayLink || extractDomain(item.link || item.url || "", cleanTitle);
        const thumb = item.thumbnail || buildFaviconUrl(isMap ? "maps.google.com" : domain);

        const card = document.createElement("div");
        card.style.cssText = [
          "flex:0 0 250px",
          "background:#0f172a",
          isMap
            ? "border:1px solid rgba(34,197,94,0.55)"
            : "border:1px solid rgba(245,158,11,0.38)",
          "border-radius:12px",
          "padding:10px 12px",
          "color:#f8fafc",
          "display:flex",
          "flex-direction:column",
          "justify-content:space-between",
          "gap:6px",
          "box-shadow:0 4px 12px rgba(0,0,0,0.35)",
          isMap ? "cursor:pointer" : ""
        ].join(";");

        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;gap:7px;";

        if (thumb) {
          const icon = document.createElement("img");
          icon.src = thumb;
          icon.alt = "";
          icon.style.cssText =
            "width:18px;height:18px;border-radius:4px;object-fit:contain;background:#1e293b;flex-shrink:0;";
          icon.onerror = function () {
            this.style.display = "none";
          };
          header.appendChild(icon);
        }

        const domainEl = document.createElement("span");
        domainEl.textContent = domain || "مصدر ويب";
        domainEl.style.cssText = `font-size:11px;color:${
          isMap ? "#4ade80" : "#f59e0b"
        };font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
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

        const linkBtn = document.createElement("a");
        linkBtn.href = item.link || item.url || "#";
        if (!isMap) {
          linkBtn.target = "_blank";
          linkBtn.rel = "noopener noreferrer";
        }
        linkBtn.textContent = isMap ? "📍 الانتقال إلى جوجل ماب ↗" : "🌐 فتح الرابط ↗";
        linkBtn.style.cssText = [
          "margin-top:4px",
          "font-size:11px",
          "font-weight:700",
          isMap
            ? "color:#4ade80;background:rgba(34,197,94,0.14)"
            : "color:#fbbf24;background:rgba(245,158,11,0.14)",
          "padding:5px 8px",
          "border-radius:7px",
          "text-align:center",
          "text-decoration:none",
          "display:block",
          "cursor:pointer"
        ].join(";");

        if (isMap) {
          bindSafeMapAnchor(
            linkBtn,
            () => item.link || item.url || "",
            cleanTitle,
            () => (isValidCoord(item.lat, item.lng) ? { lat: item.lat, lng: item.lng } : null)
          );
        }

        card.appendChild(linkBtn);

        if (isMap && touchMapController) {
          card.addEventListener("click", async (ev) => {
            if (ev.target.closest("a")) return;
            const mIdx = mapMarkers.findIndex((m) => m.title === cleanTitle);
            let target = mIdx >= 0 ? mapMarkers[mIdx] : null;
            if (!target && isValidCoord(item.lat, item.lng)) {
              target = { title: cleanTitle, lat: item.lat, lng: item.lng };
            }
            if (!target) {
              const geo = await geocodePlaceExact(`${cleanTitle} ${item.address || ""}`);
              if (geo) {
                target = { title: cleanTitle, lat: geo.lat, lng: geo.lng };
              }
            }
            if (target && isValidCoord(target.lat, target.lng)) {
              touchMapController.flyToLocation(
                target.lat,
                target.lng,
                16.8,
                mIdx >= 0 ? mIdx : 0
              );
            }
          });
        }

        wrapper.appendChild(card);
      });

      root.appendChild(wrapper);
      return root;
    }

    // ================= الاتصال المباشر بنموذج Gemini عند تعطل GAS (متوافق مع AIza و AQ.) =================
    async requestDirectGeminiApi(primaryModel, systemInstruction, apiContents, signalOrTimeout, generationConfig = null) {
      const apiKey = this.getApiKey();
      if (!apiKey) {
        throw new Error("مفتاح GOOGLE_API_KEY غير مضبوط.");
      }

      const abortSignal =
        signalOrTimeout && typeof signalOrTimeout === "object" && "aborted" in signalOrTimeout
          ? signalOrTimeout
          : undefined;
      const effectiveTimeoutMs =
        typeof signalOrTimeout === "number" && Number.isFinite(signalOrTimeout) && signalOrTimeout > 0
          ? Math.max(18000, signalOrTimeout)
          : 18000;

      const alreadySearchedThisTurn = Date.now() - this._turnSearchExecutedAt < 12000;
      const modelsToTry = Array.from(
        new Set([primaryModel, CORE_LITE_MODEL, CORE_FLASH_MODEL, CORE_MAPS_MODEL].filter(Boolean))
      );
      // إذا تم جلب نتائج الخرائط أو البحث مسبقاً في هذا الدور، لا نعيد تفعيل أدوات بطيئة
      const toolConfigs = alreadySearchedThisTurn
        ? [[]]
        : this._lastTurnWasMaps
        ? [[{ google_maps: {} }], []]
        : [[{ google_search: {} }], []];

      let lastError = null;

      for (const modelName of modelsToTry) {
        const activeModel =
          !alreadySearchedThisTurn && this._lastTurnWasMaps ? CORE_MAPS_MODEL : modelName;

        for (const toolsList of toolConfigs) {
          try {
            const bodyPayload = {
              contents: apiContents
            };
            if (systemInstruction) {
              bodyPayload.systemInstruction = {
                parts: [{ text: systemInstruction }]
              };
            }
            if (generationConfig && typeof generationConfig === "object") {
              bodyPayload.generationConfig = generationConfig;
            }
            if (toolsList.length > 0) {
              bodyPayload.tools = toolsList;
            }

            const apiRes = await fetchGeminiGenerateContent(
              activeModel,
              bodyPayload,
              apiKey,
              abortSignal,
              effectiveTimeoutMs
            );

            const data = apiRes?.data || {};
            if (!apiRes?.ok || data.error) {
              const errMsg =
                typeof data.error === "string"
                  ? data.error
                  : data.error?.message || `خطأ في Google API (${apiRes?.status || 0})`;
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

    // ================= ربط النواة تلقائياً بمحرك KaramAI في ai-engine.js =================
    attachToAssistant(assistant) {
      if (!assistant || assistant.__karamCoreAttached) return;
      assistant.__karamCoreAttached = true;
      this._assistant = assistant;
      assistant.googleApiKey = this.getApiKey();

      const core = this;
      const origSearchGoogleWeb =
        typeof assistant.searchGoogleWeb === "function"
          ? assistant.searchGoogleWeb.bind(assistant)
          : null;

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

      // 2) تصفير حالة الدور وتوجيه طلبات الوسائط المولدة بالذكاء الاصطناعي بدقة
      if (typeof assistant.detectAiMediaGenerationRequest === "function") {
        const origDetectAiGen = assistant.detectAiMediaGenerationRequest.bind(assistant);
        assistant.detectAiMediaGenerationRequest = function (text) {
          core.resetTurnState();
          const intent = classifyUserIntent(text);
          if (intent.mode !== "ai_media") {
            return null;
          }
          return origDetectAiGen(text);
        };
      }

      // 3) توجيه وضع المشاهدة (Watch / YouTube) بناءً على الكلمات الموسعة فقط
      if (typeof assistant.detectDirectMediaRequest === "function") {
        const origDetectMedia = assistant.detectDirectMediaRequest.bind(assistant);
        assistant.detectDirectMediaRequest = function (text) {
          if (!hasExplicitWatchIntent(text)) {
            return null;
          }
          return origDetectMedia(text);
        };
      }

      // 4) التوجيه الصارم للخرائط أو البحث الحي في الويب (وترك المناقشات لـ Gemini)
      if (typeof assistant.isRealTimeQuery === "function") {
        assistant.isRealTimeQuery = function (text) {
          const intent = classifyUserIntent(text);
          if (intent.mode === "maps") {
            core._lastTurnWasMaps = true;
            core._lastMapsPlaceQuery = extractCleanPlaceQuery(text);
            return true;
          }
          core._lastTurnWasMaps = false;
          core._lastMapsPlaceQuery = "";
          return intent.mode === "search";
        };
      }

      // 5) استخراج عبارة البحث النظيفة سواء للخرائط أو للبحث الحي مع مراعاة سياق الجلسة
      if (typeof assistant.buildContextualSearchQuery === "function") {
        const origBuildQuery = assistant.buildContextualSearchQuery.bind(assistant);
        assistant.buildContextualSearchQuery = function (text, session) {
          if (hasMapsIntent(text)) {
            let place = extractCleanPlaceQuery(text);
            if ((!place || /^(?:مكانه|عنوانه|فرعه|هناك|المكان|الموقع)$/i.test(place)) && session?.messages?.length) {
              const prevUser = [...session.messages]
                .slice(0, -1)
                .reverse()
                .find((m) => m.role === "user")?.text;
              if (prevUser) {
                place = extractCleanPlaceQuery(prevUser) || prevUser;
              }
            }
            return place || text;
          }

          if (isStrictWebSearchIntent(text)) {
            return (
              String(text || "")
                .replace(
                  /^(?:ابحث|بحث|دور|دورلي|هات\s+معلومات|هات\s+أخبار)\s*(?:لي\s*)?(?:في|على|علي|عن)?\s*(?:جوجل|google|الإنترنت|الانترنت|الويب)?\s*/i,
                  ""
                )
                .trim() || text
            );
          }

          return origBuildQuery(text, session);
        };
      }

      // 6) تنفيذ البحث: الخرائط على محرك الخرائط الدقيق، وبحث الويب عبر GAS أو Gemini Grounding
      if (origSearchGoogleWeb) {
        assistant.searchGoogleWeb = async function (query, type = "web") {
          const cleanQ = String(query || "").trim();
          const isMapsRequest =
            type === "maps" || core._lastTurnWasMaps || hasMapsIntent(cleanQ);

          if (isMapsRequest && !hasExplicitWatchIntent(cleanQ)) {
            return await core._runMapsSearch(cleanQ);
          }

          core._lastTurnWasMaps = false;
          core._lastMapsPlaceQuery = "";

          if (type === "youtube" && !hasExplicitWatchIntent(cleanQ)) {
            type = "web";
          }

          if (type !== "web") {
            return await origSearchGoogleWeb(query, type);
          }

          core._turnSearchExecutedAt = Date.now();

          // البحث عبر GAS doGet (karamGoogleSearch) أولاً
          const gasRes = await origSearchGoogleWeb(cleanQ, "web");
          const gasItems = Array.isArray(gasRes?.items)
            ? gasRes.items
                .filter((it) => !/youtube\.com|youtu\.be/i.test(it.link || ""))
                .map((it) => {
                  const domain = extractDomain(it.link || "", it.title || "");
                  return {
                    ...it,
                    url: it.link || "",
                    displayLink: domain,
                    source: domain,
                    isMap: false,
                    thumbnail: buildFaviconUrl(domain)
                  };
                })
            : [];

          if (gasItems.length > 0) {
            const limited = gasItems.slice(0, 6);
            core._pendingCardsItems = limited;
            return {
              status: "success",
              searchQuery: cleanQ,
              mediaType: "web",
              summary: "",
              items: limited
            };
          }

          // احتياطي: البحث عبر Gemini Grounding
          if (core.hasApiKey()) {
            const apiRes = await core.searchWithGoogleApiKey(cleanQ);
            if (Array.isArray(apiRes?.items) && apiRes.items.length > 0) {
              core._pendingCardsItems = apiRes.items.slice(0, 6);
              return apiRes;
            }
          }

          return gasRes || { status: "error", message: "لم يتم العثور على نتائج." };
        };
      }

      // 7) تزويد النموذج بقواعد فهم الأوضاع الأربعة (مناقشة / بحث / مشاهدة / خرائط) بدقة
      if (typeof assistant.getWorkspaceSystemPrompt === "function") {
        const origGetWsPrompt = assistant.getWorkspaceSystemPrompt.bind(assistant);
        assistant.getWorkspaceSystemPrompt = function () {
          const base = origGetWsPrompt();
          return (
            base +
            "\n\n[قواعد فهم نية السؤال وتوجيه الأوضاع الأربعة بدقة]:" +
            "\n- وضع المناقشات (Discussion): للأسئلة المعرفية والتحليل والشرح والبرمجة والتخطيط؛ أجب مباشرة بوضوح واحترافية دون استدعاء أدوات بحث أو يوتيوب أو خرائط." +
            '\n- وضع البحث الحي (Search): للأسعار اللحظية والأخبار والروابط؛ استخدم [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"كلمات البحث","type":"web"}}]] فقط إذا لم تتوفر نتائج بحث في الرسالة.' +
            '\n- وضع المشاهدة (Watch): فقط عندما يطلب المستخدم مشاهدة أو سماع فيديو/أغنية/شرح مرئي/يوتيوب؛ استخدم [[WORKSPACE_ACTION:{"tool":"googleSearch","params":{"query":"اسم الفيديو أو الأغنية","type":"video"}}]].' +
            '\n- وضع الخرائط (Maps): فقط عندما يسأل المستخدم عن مكان أو عنوان أو خريطة أو اتجاهات؛ استخدم [[WORKSPACE_ACTION:{"tool":"googleMaps","params":{"query":"اسم المكان والمدينة"}}]].'
          );
        };
      }

      // 8) تنسيق نتائج الخرائط في formatWorkspaceResult داخل ai-engine.js
      if (typeof assistant.formatWorkspaceResult === "function") {
        const origFormatResult = assistant.formatWorkspaceResult.bind(assistant);
        assistant.formatWorkspaceResult = function (res) {
          if (res && res.mediaType === "maps" && Array.isArray(res.items)) {
            if (res.items.length === 0) {
              return `📍 لم يتم العثور على مواقع مطابقة لعبارة: **${res.searchQuery || ""}**`;
            }
            const lines = res.items.slice(0, 5).map((item, i) => {
              const addr = item.address || item.snippet || "";
              return `${i + 1}. **${item.title}**${addr ? ` — ${addr}` : ""}`;
            });
            return res.summary
              ? `${res.summary}\n\n📍 **الأماكن المطابقة على الخريطة:**\n${lines.join("\n")}`
              : `📍 **الأماكن المطابقة على الخريطة (${res.searchQuery || ""}):**\n${lines.join("\n")}`;
          }
          return origFormatResult(res);
        };
      }

      // 9) اعتراض أوامر WORKSPACE_ACTION ومنع تكرار البحث أو استدعاء يوتيوب الخاطئ
      if (typeof assistant.processWorkspaceDirectives === "function") {
        const origProcessDirectives = assistant.processWorkspaceDirectives.bind(assistant);
        assistant.processWorkspaceDirectives = async function (rawReply) {
          if (typeof rawReply === "string") {
            const alreadySearchedThisTurn = Date.now() - core._turnSearchExecutedAt < 12000;

            const ytToolMatch = rawReply.match(
              /\[\[WORKSPACE_ACTION:\s*\{\s*"tool"\s*:\s*"(?:youtube|youtubeSearch|youtube_search)"[\s\S]*?\}\s*\]\]/i
            );
            if (ytToolMatch && !hasExplicitWatchIntent(rawReply)) {
              const qMatch = ytToolMatch[0].match(/"query"\s*:\s*"([^"]+)"/);
              const searchQ = qMatch ? qMatch[1] : "";
              const cleanReply = rawReply.replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "").trim();
              if (searchQ && !alreadySearchedThisTurn) {
                const webRes = await assistant.searchGoogleWeb(searchQ, "web");
                const formatted = assistant.formatWorkspaceResult(webRes);
                return cleanReply ? `${cleanReply}\n\n${formatted}` : formatted;
              }
              return cleanReply;
            }

            const mapsToolMatch = rawReply.match(
              /\[\[WORKSPACE_ACTION:\s*\{\s*"tool"\s*:\s*"(?:googleMaps|google_maps|maps_search)"[\s\S]*?\}\s*\]\]/i
            );
            if (mapsToolMatch) {
              const qMatch = mapsToolMatch[0].match(/"query"\s*:\s*"([^"]+)"/);
              const placeName = qMatch ? qMatch[1] : "";
              const cleanReply = rawReply
                .replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "")
                .replace(/```(?:json)?\s*\{[\s\S]*?"tool"[\s\S]*?(?:```|$)/gi, "")
                .trim();

              if (alreadySearchedThisTurn && Array.isArray(core._pendingCardsItems)) {
                return cleanReply;
              }

              if (placeName) {
                const mapRes = await core._runMapsSearch(placeName);
                const formatted = assistant.formatWorkspaceResult(mapRes);
                return cleanReply ? `${cleanReply}\n\n${formatted}` : formatted;
              }
              return cleanReply;
            }

            if (
              alreadySearchedThisTurn &&
              Array.isArray(core._pendingCardsItems) &&
              core._pendingCardsItems.length > 0 &&
              /"tool"\s*:\s*"(?:googleSearch|google_search|web_search)"/i.test(rawReply)
            ) {
              return rawReply
                .replace(/\[\[WORKSPACE_ACTION:[\s\S]*$/g, "")
                .replace(/```(?:json)?\s*\{[\s\S]*?"tool"[\s\S]*?(?:```|$)/gi, "")
                .trim();
            }
          }
          return await origProcessDirectives(rawReply);
        };
      }

      // 10) إرسال المحادثة إلى GAS doPost أولاً مع تمرير نتائج الخرائط/البحث المحقونة
      if (typeof assistant.requestModelWithFallback === "function") {
        const origRequestModel = assistant.requestModelWithFallback.bind(assistant);
        assistant.requestModelWithFallback = async function (
          primaryModel,
          systemInstruction,
          apiContents,
          signalOrTimeout,
          generationConfig = null,
          extraOptions = null
        ) {
          let enrichedSystemInstruction = systemInstruction || "";

          if (
            core._lastTurnWasMaps &&
            Array.isArray(core._pendingCardsItems) &&
            core._pendingCardsItems.length > 0
          ) {
            const placesContext = core._pendingCardsItems
              .map(
                (it, i) =>
                  `${i + 1}. ${it.title} — ${it.address || it.snippet || ""} (${
                    isValidCoord(it.lat, it.lng) ? `${it.lat}, ${it.lng}` : ""
                  })`
              )
              .join("\n");

            enrichedSystemInstruction +=
              `\n\n[تم جلب الموقع من خرائط جوجل بنجاح وسيُعرض للمستخدم كخريطة تفاعلية أسفل ردك]:\n` +
              `${placesContext}\n` +
              `اكتب رداً عربياً مختصراً ومفيداً يوضح اسم المكان وعنوانه الدقيق من القائمة أعلاه فقط، ولا تكتب أي وسم [[WORKSPACE_ACTION:...]].`;
          }

          try {
            return await origRequestModel(
              primaryModel,
              enrichedSystemInstruction,
              apiContents,
              signalOrTimeout,
              generationConfig,
              extraOptions
            );
          } catch (err) {
            if (err?.name === "AbortError" || !core.hasApiKey()) {
              throw err;
            }
            return await core.requestDirectGeminiApi(
              primaryModel,
              enrichedSystemInstruction,
              apiContents,
              signalOrTimeout,
              generationConfig
            );
          }
        };
      }

      // 11) تنظيف أي وسوم إحداثيات مخفية قبل النطق الصوتي في ai-engine.js
      if (typeof assistant.speakArabic === "function") {
        const origSpeakArabic = assistant.speakArabic.bind(assistant);
        assistant.speakArabic = function (text, force = false, onComplete = null, prewarmed = null) {
          const cleaned = String(text || "")
            .replace(/<<<PLACES_JSON>>>[\s\S]*?(?:<<<END_PLACES_JSON>>>|$)/g, "")
            .trim();
          return origSpeakArabic(cleaned, force, onComplete, prewarmed);
        };
      }

      // 12) حقن الخريطة التفاعلية والبطاقات وإزالة كتل المصادر المكررة
      if (typeof assistant.renderMessageBubble === "function") {
        const origRenderBubble = assistant.renderMessageBubble.bind(assistant);
        assistant.renderMessageBubble = function (
          role,
          text,
          attachmentName = "",
          imageUrl = ""
        ) {
          let cleanedText = text;

          if (role === "model" && typeof cleanedText === "string") {
            cleanedText = cleanedText
              .replace(/<<<PLACES_JSON>>>[\s\S]*?(?:<<<END_PLACES_JSON>>>|$)/g, "")
              .trim();

            if (Array.isArray(core._pendingCardsItems) && core._pendingCardsItems.length > 0) {
              cleanedText = cleanedText
                .replace(/\n*(?:---\s*\n*)?🔍\s*\*\*مصادر البحث[\s\S]*$/m, "")
                .replace(/\n*(?:---\s*\n*)?🔍\s*مصادر البحث[\s\S]*$/m, "")
                .trim();
            }
          }

          origRenderBubble(role, cleanedText, attachmentName, imageUrl);

          if (role === "model") {
            const container = document.getElementById("chat-messages");
            const lastModelBody = container?.querySelector(
              ".msg-row.model:last-child .model-content-body"
            );

            if (lastModelBody) {
              if (core._lastTurnWasMaps) {
                lastModelBody.style.width = "100%";
                lastModelBody
                  .querySelectorAll(".chat-video-box, a[href*='youtube.com'], a[href*='youtu.be']")
                  .forEach((el) => {
                    const cardContainer =
                      el.closest("[class*='card'], [class*='strip'], .chat-video-box") || el;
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
      if (tryBind() || attempts > 100) {
        clearInterval(bindTimer);
      }
    }, 30);
  }
})();
