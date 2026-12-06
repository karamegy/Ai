// workspace-bridge.js — ربط مباشر بتطبيقات جوجل (Calendar / Docs / Sheets) بدون تعديل Apps Script
window.KaramWorkspace = (() => {
  const TOKEN_KEY = "karam_google_workspace_token";

  function setToken(token) {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    }
  }

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function isConnected() {
    return Boolean(getToken());
  }

  async function ensureToken() {
    let token = getToken();
    if (!token && window.KaramFirebase?.refreshWorkspaceToken) {
      token = await window.KaramFirebase.refreshWorkspaceToken();
    }
    if (!token) {
      throw new Error("يرجى الضغط على (المزامنة بحساب جوجل) أولاً لمنح صلاحية الربط.");
    }
    return token;
  }

  async function googleFetch(url, method = "POST", body = null, retry = true) {
    const token = await ensureToken();

    const res = await fetch(url, {
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: body ? JSON.stringify(body) : null
    });

    // إذا انتهت صلاحية التوكن (بعد ساعة) نجدده تلقائياً ونعيد المحاولة مرة واحدة
    if (res.status === 401 && retry && window.KaramFirebase?.refreshWorkspaceToken) {
      clearToken();
      const newToken = await window.KaramFirebase.refreshWorkspaceToken();
      if (newToken) {
        return googleFetch(url, method, body, false);
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error?.message || "تعذر تنفيذ العملية في خدمات جوجل");
    }
    return data;
  }

  // 1. إضافة موعد في تقويم جوجل (Google Calendar)
  async function createCalendarEvent({ title, startTime, endTime, description = "" }) {
    const start = new Date(startTime);
    if (isNaN(start.getTime())) {
      throw new Error("صيغة وقت بداية الموعد غير صحيحة.");
    }
    const end = endTime
      ? new Date(endTime)
      : new Date(start.getTime() + 60 * 60 * 1000);

    const event = await googleFetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      "POST",
      {
        summary: title || "موعد جديد - Karam AI",
        description: description || "تمت الإضافة عبر Karam AI",
        start: { dateTime: start.toISOString() },
        end: { dateTime: end.toISOString() }
      }
    );

    return {
      status: "success",
      service: "Google Calendar",
      message: `تم تسجيل الموعد "${event.summary}" في تقويم جوجل بنجاح.`,
      url: event.htmlLink
    };
  }

  // 2. عرض المواعيد القادمة من تقويم جوجل
  async function listUpcomingEvents(maxResults = 5) {
    const now = new Date().toISOString();
    const data = await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&maxResults=${maxResults}&singleEvents=true&orderBy=startTime`,
      "GET"
    );

    const events = (data.items || []).map((ev) => ({
      title: ev.summary || "بدون عنوان",
      start: ev.start?.dateTime || ev.start?.date || "",
      link: ev.htmlLink || ""
    }));

    return {
      status: "success",
      service: "Google Calendar",
      events
    };
  }

  // 3. إنشاء مستند جديد في مستندات جوجل (Google Docs)
  async function createGoogleDoc({ title, content = "" }) {
    const doc = await googleFetch("https://docs.googleapis.com/v1/documents", "POST", {
      title: title || "مستند Karam AI"
    });

    if (content) {
      await googleFetch(
        `https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`,
        "POST",
        {
          requests: [{ insertText: { location: { index: 1 }, text: content } }]
        }
      );
    }

    return {
      status: "success",
      service: "Google Docs",
      documentId: doc.documentId,
      message: `تم إنشاء مستند "${doc.title}" بنجاح.`,
      url: `https://docs.google.com/document/d/${doc.documentId}/edit`
    };
  }

  // 4. إنشاء جدول بيانات جديد في جوجل (Google Sheets)
  async function createGoogleSheet({ title, headers = [], rows = [] }) {
    const sheet = await googleFetch("https://sheets.googleapis.com/v4/spreadsheets", "POST", {
      properties: { title: title || "جدول Karam AI" }
    });

    const values = [];
    if (headers.length) values.push(headers);
    if (rows.length) values.push(...rows);

    if (values.length) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${sheet.spreadsheetId}/values/A1:append?valueInputOption=USER_ENTERED`,
        "POST",
        { values }
      );
    }

    return {
      status: "success",
      service: "Google Sheets",
      spreadsheetId: sheet.spreadsheetId,
      message: `تم إنشاء جدول "${title || "جدول Karam AI"}" بنجاح.`,
      url: sheet.spreadsheetUrl
    };
  }

  // 5. إضافة صف بيانات في جدول موجود (Google Sheets)
  async function appendSheetRow({ spreadsheetId, rowValues }) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/A1:append?valueInputOption=USER_ENTERED`,
      "POST",
      { values: [rowValues] }
    );

    return {
      status: "success",
      service: "Google Sheets",
      message: "تمت إضافة البيانات إلى الجدول بنجاح."
    };
  }

  return {
    setToken,
    getToken,
    clearToken,
    isConnected,
    createCalendarEvent,
    listUpcomingEvents,
    createGoogleDoc,
    createGoogleSheet,
    appendSheetRow
  };
})();
