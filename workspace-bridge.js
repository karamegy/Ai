// workspace-bridge.js — جسر الربط المباشر الكامل مع خدمات Google Workspace (Calendar / Docs / Sheets / Drive)
window.KaramWorkspace = (() => {
  const TOKEN_KEY = "karam_google_workspace_token";

  const REQUIRED_SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/documents",
    "https://www.googleapis.com/auth/spreadsheets"
  ];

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

  function getRequiredScopes() {
    return [...REQUIRED_SCOPES];
  }

  async function ensureToken(forceRefresh = false) {
    let token = forceRefresh ? "" : getToken();

    if (!token && window.KaramFirebase?.refreshWorkspaceToken) {
      token = await window.KaramFirebase.refreshWorkspaceToken();
    }

    if (!token && window.KaramFirebase?.connectWorkspace) {
      token = await window.KaramFirebase.connectWorkspace();
    }

    if (!token && window.KaramFirebase?.signInWithGoogle) {
      await window.KaramFirebase.signInWithGoogle();
      token = getToken();
    }

    if (!token) {
      throw new Error("يرجى الضغط على (المزامنة بحساب جوجل) أولاً لمنح صلاحية الربط.");
    }
    return token;
  }

  async function googleFetch(url, method = "POST", body = null, retry = true) {
    const token = await ensureToken(false);

    const res = await fetch(url, {
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: body ? JSON.stringify(body) : null
    });

    // تجديد التوكن تلقائياً عند انتهاء صلاحيته أو نقص الصلاحيات وإعادة المحاولة مرة واحدة
    if ((res.status === 401 || res.status === 403) && retry) {
      const errPreview = await res.clone().json().catch(() => ({}));
      const rawMsg = errPreview?.error?.message || "";
      const isApiDisabled = /has not been used in project|it is disabled/i.test(rawMsg);

      if (!isApiDisabled) {
        clearToken();
        const refreshed = await ensureToken(true).catch(() => "");
        if (refreshed) {
          return googleFetch(url, method, body, false);
        }
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const apiMsg = data.error?.message || "";
      if (/has not been used in project|it is disabled/i.test(apiMsg)) {
        throw new Error("الواجهة مفعّلة حديثاً وتحتاج دقيقة واحدة لتعميم التفعيل في خوادم جوجل، أعد المحاولة بعد قليل.");
      }
      throw new Error(apiMsg || "تعذر تنفيذ العملية في خدمات جوجل.");
    }
    return data;
  }

  // ================= 1. تقويم جوجل (Google Calendar) =================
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
      eventId: event.id,
      message: `تم تسجيل الموعد "${event.summary}" في تقويم جوجل بنجاح.`,
      url: event.htmlLink
    };
  }

  async function listUpcomingEvents(maxResults = 5) {
    const now = new Date().toISOString();
    const data = await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&maxResults=${maxResults}&singleEvents=true&orderBy=startTime`,
      "GET"
    );

    const events = (data.items || []).map((ev) => ({
      id: ev.id || "",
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

  async function deleteCalendarEvent(eventId) {
    if (!eventId) {
      throw new Error("يرجى تحديد معرّف الموعد المطلوب حذفه.");
    }
    await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      "DELETE"
    );
    return {
      status: "success",
      service: "Google Calendar",
      message: "تم حذف الموعد من تقويم جوجل بنجاح."
    };
  }

  // ================= 2. مستندات جوجل (Google Docs) =================
  async function createGoogleDoc({ title, content = "" }) {
    const doc = await googleFetch("https://docs.googleapis.com/v1/documents", "POST", {
      title: title || "مستند Karam AI"
    });

    if (content) {
      await googleFetch(
        `https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`,
        "POST",
        {
          requests: [{ insertText: { location: { index: 1 }, text: String(content) } }]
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

  async function appendToGoogleDoc({ documentId, text }) {
    if (!documentId || !text) {
      throw new Error("يرجى تحديد معرّف المستند والنص المراد إضافته.");
    }
    await googleFetch(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
      "POST",
      {
        requests: [
          {
            insertText: {
              endOfSegmentLocation: { segmentId: "" },
              text: `\n${String(text)}`
            }
          }
        ]
      }
    );

    return {
      status: "success",
      service: "Google Docs",
      documentId,
      message: "تمت إضافة المحتوى إلى المستند بنجاح.",
      url: `https://docs.google.com/document/d/${documentId}/edit`
    };
  }

  // ================= 3. جداول بيانات جوجل (Google Sheets) =================
  async function createGoogleSheet({ title, headers = [], rows = [] }) {
    const sheet = await googleFetch("https://sheets.googleapis.com/v4/spreadsheets", "POST", {
      properties: { title: title || "جدول Karam AI" }
    });

    const values = [];
    if (Array.isArray(headers) && headers.length) values.push(headers);
    if (Array.isArray(rows) && rows.length) values.push(...rows);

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

  async function appendSheetRow({ spreadsheetId, rowValues }) {
    if (!spreadsheetId || !Array.isArray(rowValues)) {
      throw new Error("يرجى تحديد معرّف الجدول وقيم الصف.");
    }
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/A1:append?valueInputOption=USER_ENTERED`,
      "POST",
      { values: [rowValues] }
    );

    return {
      status: "success",
      service: "Google Sheets",
      message: "تمت إضافة البيانات إلى الجدول بنجاح."
    };
  }

  async function readSheetRows({ spreadsheetId, range = "A1:Z100" }) {
    if (!spreadsheetId) {
      throw new Error("يرجى تحديد معرّف الجدول.");
    }
    const data = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Sheets",
      values: data.values || []
    };
  }

  // ================= 4. ملفات جوجل درايف (Google Drive) =================
  async function listDriveFiles({ query = "", pageSize = 10 } = {}) {
    const qParts = ["trashed = false"];
    if (query) {
      const safeQ = String(query).replace(/'/g, "\\'");
      qParts.push(`name contains '${safeQ}'`);
    }
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(" and "))}&pageSize=${Math.min(Number(pageSize) || 10, 50)}&fields=files(id,name,mimeType,webViewLink,modifiedTime)&orderBy=modifiedTime desc`;
    const data = await googleFetch(url, "GET");
    return {
      status: "success",
      service: "Google Drive",
      files: data.files || []
    };
  }

  return {
    setToken,
    getToken,
    clearToken,
    isConnected,
    getRequiredScopes,
    createCalendarEvent,
    listUpcomingEvents,
    deleteCalendarEvent,
    createGoogleDoc,
    appendToGoogleDoc,
    createGoogleSheet,
    appendSheetRow,
    readSheetRows,
    listDriveFiles
  };
})();
