// workspace-bridge.js — جسر الربط المباشر الكامل مع خدمات Google Workspace و Google Cloud
window.KaramWorkspace = (() => {
  const TOKEN_KEY = "karam_google_workspace_token";
  const TOKEN_TIME_KEY = "karam_google_workspace_token_time";
  const TOKEN_MAX_AGE_MS = 50 * 60 * 1000; // 50 دقيقة

  const REQUIRED_SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/documents",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/tasks",
    "https://www.googleapis.com/auth/presentations",
    "https://www.googleapis.com/auth/drive.activity.readonly"
  ];

  const EXTENDED_SCOPES = {
    script: "https://www.googleapis.com/auth/script.projects",
    chat: "https://www.googleapis.com/auth/chat.messages.create",
    chatSpaces: "https://www.googleapis.com/auth/chat.spaces.readonly",
    classroom: "https://www.googleapis.com/auth/classroom.courses.readonly",
    classroomWork: "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
    cloudSearch: "https://www.googleapis.com/auth/cloud_search.query",
    groups: "https://www.googleapis.com/auth/apps.groups.settings",
    alertCenter: "https://www.googleapis.com/auth/apps.alerts",
    vault: "https://www.googleapis.com/auth/ediscovery.readonly",
    androidPublisher: "https://www.googleapis.com/auth/androidpublisher",
    cloudPlatform: "https://www.googleapis.com/auth/cloud-platform"
  };

  function setToken(token) {
    if (!token) return;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(TOKEN_TIME_KEY, String(Date.now()));
    sessionStorage.setItem(TOKEN_KEY, token);
  }

  function getToken() {
    const token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || "";
    if (!token) return "";
    const savedAt = Number(localStorage.getItem(TOKEN_TIME_KEY) || 0);
    if (savedAt && (Date.now() - savedAt) > TOKEN_MAX_AGE_MS) {
      clearToken();
      return "";
    }
    return token;
  }

  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_TIME_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function isConnected() {
    return Boolean(getToken());
  }

  function getRequiredScopes() {
    return [...REQUIRED_SCOPES];
  }

  function getExtendedScopes(keys = []) {
    if (!Array.isArray(keys) || !keys.length) {
      return Object.values(EXTENDED_SCOPES);
    }
    return keys.map((k) => EXTENDED_SCOPES[k]).filter(Boolean);
  }

  function getAllActiveScopes() {
    return [
      ...REQUIRED_SCOPES,
      EXTENDED_SCOPES.cloudPlatform,
      EXTENDED_SCOPES.androidPublisher
    ];
  }

  async function ensureToken(forceRefresh = false, extraScopes = []) {
    let token = forceRefresh ? "" : getToken();

    if (!token && window.KaramFirebase?.refreshWorkspaceToken) {
      token = await window.KaramFirebase.refreshWorkspaceToken(extraScopes);
    }

    if (!token && window.KaramFirebase?.signInWithGoogle) {
      await window.KaramFirebase.signInWithGoogle();
      token = getToken();
      if (!token && window.KaramFirebase?.refreshWorkspaceToken) {
        token = await window.KaramFirebase.refreshWorkspaceToken(extraScopes);
      }
    }

    if (!token) {
      throw new Error("يرجى الموافقة على صلاحيات Google Workspace لإتمام هذا الطلب.");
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
  async function createCalendarEvent(params = {}) {
    const title = params.title || params.summary || "موعد جديد - Karam AI";
    const startRaw = params.startTime || params.start;
    const endRaw = params.endTime || params.end;
    const description = params.description || "تمت الإضافة عبر Karam AI";

    const start = new Date(startRaw);
    if (isNaN(start.getTime())) {
      throw new Error("صيغة وقت بداية الموعد غير صحيحة.");
    }
    const end = endRaw
      ? new Date(endRaw)
      : new Date(start.getTime() + 60 * 60 * 1000);

    const event = await googleFetch(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
      "POST",
      {
        summary: title,
        description,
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

  async function listUpcomingEvents(params = 10) {
    const rawLimit = typeof params === "object" && params !== null ? params.maxResults : params;
    const maxResults = Math.min(Math.max(Number(rawLimit) || 10, 1), 50);
    const now = new Date().toISOString();

    const data = await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(now)}&maxResults=${maxResults}&singleEvents=true&orderBy=startTime`,
      "GET"
    );

    const events = (data.items || []).map((ev) => ({
      id: ev.id || "",
      title: ev.summary || "بدون عنوان",
      start: ev.start?.dateTime || ev.start?.date || "",
      end: ev.end?.dateTime || ev.end?.date || "",
      link: ev.htmlLink || ""
    }));

    return {
      status: "success",
      service: "Google Calendar",
      count: events.length,
      events
    };
  }

  async function deleteCalendarEvent(params) {
    const eventId = typeof params === "object" && params !== null ? params.eventId : params;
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
  async function createGoogleDoc(params = {}) {
    const title = params.title || "مستند Karam AI";
    const content = params.content ?? params.text ?? "";

    const doc = await googleFetch("https://docs.googleapis.com/v1/documents", "POST", { title });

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

  async function appendToGoogleDoc(params = {}) {
    const documentId = params.documentId;
    const text = params.text ?? params.content ?? "";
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
  async function createGoogleSheet(params = {}) {
    const title = params.title || "جدول Karam AI";
    const headers = Array.isArray(params.headers) ? params.headers : [];
    const rows = Array.isArray(params.rows) ? params.rows : [];

    const sheet = await googleFetch("https://sheets.googleapis.com/v4/spreadsheets", "POST", {
      properties: { title }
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
      message: `تم إنشاء جدول "${title}" بنجاح.`,
      url: sheet.spreadsheetUrl
    };
  }

  async function appendSheetRow(params = {}) {
    const spreadsheetId = params.spreadsheetId;
    const rowValues = params.rowValues || params.values || params.row;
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

  async function readSheetRows(params = {}) {
    const spreadsheetId = params.spreadsheetId;
    const range = params.range || "A1:Z100";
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
  async function listDriveFiles(params = {}) {
    const query = params.query ?? params.q ?? "";
    const pageSize = Math.min(Number(params.pageSize) || 10, 50);
    const qParts = ["trashed = false"];
    if (query) {
      const safeQ = String(query).replace(/'/g, "\\'");
      qParts.push(`name contains '${safeQ}'`);
    }
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(" and "))}&pageSize=${pageSize}&fields=files(id,name,mimeType,webViewLink,modifiedTime)&orderBy=modifiedTime desc`;
    const data = await googleFetch(url, "GET");
    return {
      status: "success",
      service: "Google Drive",
      files: data.files || []
    };
  }

  // ================= 5. مهام جوجل (Google Tasks) =================
  function parseTaskDueAndTime(rawDue, explicitTime = "") {
    const cleanTime = String(explicitTime || "").trim();
    if (!rawDue) {
      return { dueIsoUtc: "", dateLabel: "", timeLabel: cleanTime };
    }
    const normalized = String(rawDue)
      .trim()
      .replace(/[٠-٩]/g, (d) => "0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);

    const match = normalized.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2}))?/);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const hasClock = match[4] !== undefined && match[5] !== undefined;
      const hour = hasClock ? Number(match[4]) : 12;
      const minute = hasClock ? Number(match[5]) : 0;

      // Google Tasks API يحفظ التاريخ فقط في حقل due ويتجاهل جزء الساعة؛ نرسل التاريخ المحلي مباشرة كـ UTC منتصف الليل لتجنب ترحيل اليوم
      const dueIsoUtc = `${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`;
      const localDateObj = new Date(year, month - 1, day, hour, minute, 0);
      const dateLabel = isNaN(localDateObj.getTime())
        ? `${match[1]}-${match[2]}-${match[3]}`
        : localDateObj.toLocaleDateString("ar-EG", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

      let timeLabel = cleanTime;
      if (!timeLabel && hasClock && !isNaN(localDateObj.getTime())) {
        timeLabel = localDateObj.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
      }
      return { dueIsoUtc, dateLabel, timeLabel };
    }

    const fallbackDate = new Date(normalized);
    if (isNaN(fallbackDate.getTime())) {
      return { dueIsoUtc: "", dateLabel: "", timeLabel: cleanTime };
    }
    const pad = (n) => String(n).padStart(2, "0");
    const dueIsoUtc = `${fallbackDate.getFullYear()}-${pad(fallbackDate.getMonth() + 1)}-${pad(fallbackDate.getDate())}T00:00:00.000Z`;
    const dateLabel = fallbackDate.toLocaleDateString("ar-EG", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const timeLabel = cleanTime || fallbackDate.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
    return { dueIsoUtc, dateLabel, timeLabel };
  }

  async function createTask(params = {}) {
    const title = params.title;
    if (!title) {
      throw new Error("يرجى تحديد عنوان المهمة.");
    }
    const tasklist = params.tasklist || "@default";
    const { dueIsoUtc, dateLabel, timeLabel } = parseTaskDueAndTime(params.due, params.time);

    const payload = { title: String(title).trim() };
    let finalNotes = params.notes ? String(params.notes).trim() : "";
    if (timeLabel) {
      const timeTag = `⏰ الوقت المحدد: ${timeLabel}`;
      if (!finalNotes.includes(timeLabel) && !payload.title.includes(timeLabel)) {
        finalNotes = finalNotes ? `${timeTag}\n${finalNotes}` : timeTag;
      }
    }
    if (finalNotes) payload.notes = finalNotes;
    if (dueIsoUtc) payload.due = dueIsoUtc;

    const task = await googleFetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks`,
      "POST",
      payload
    );

    const taskUrl = task.webViewLink || "https://tasks.google.com/tasks/";
    let message = `تمت إضافة المهمة "${task.title}" في مهام جوجل بنجاح.`;
    if (dateLabel && timeLabel) {
      message = `تمت إضافة المهمة "${task.title}" في مهام جوجل ليوم ${dateLabel} (⏰ ${timeLabel}) بنجاح.`;
    } else if (dateLabel) {
      message = `تمت إضافة المهمة "${task.title}" في مهام جوجل ليوم ${dateLabel} بنجاح.`;
    } else if (timeLabel) {
      message = `تمت إضافة المهمة "${task.title}" في مهام جوجل (⏰ ${timeLabel}) بنجاح.`;
    }

    return {
      status: "success",
      service: "Google Tasks",
      taskId: task.id,
      due: task.due || dueIsoUtc || "",
      time: timeLabel || "",
      url: taskUrl,
      message
    };
  }

  async function listTasks(params = {}) {
    const maxResults = Math.min(Number(params.maxResults) || 10, 100);
    const showCompleted = Boolean(params.showCompleted);
    const tasklist = params.tasklist || "@default";

    const data = await googleFetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks?maxResults=${maxResults}&showCompleted=${showCompleted}`,
      "GET"
    );

    return {
      status: "success",
      service: "Google Tasks",
      url: "https://tasks.google.com/tasks/",
      tasks: (data.items || []).map((t) => ({
        id: t.id,
        title: t.title || "مهمة بدون عنوان",
        notes: t.notes || "",
        status: t.status || "needsAction",
        due: t.due || "",
        url: t.webViewLink || "https://tasks.google.com/tasks/"
      }))
    };
  }

  async function completeTask(params = {}) {
    const taskId = typeof params === "object" && params !== null ? params.taskId : params;
    const tasklist = (typeof params === "object" && params?.tasklist) || "@default";
    if (!taskId) {
      throw new Error("يرجى تحديد معرّف المهمة لإتمامها.");
    }
    const task = await googleFetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks/${encodeURIComponent(taskId)}`,
      "PATCH",
      { status: "completed" }
    );
    return {
      status: "success",
      service: "Google Tasks",
      taskId: task.id,
      url: task.webViewLink || "https://tasks.google.com/tasks/",
      message: `تم تحديد المهمة "${task.title}" كمكتملة.`
    };
  }

  // ================= 6. عروض جوجل التقديمية (Google Slides) =================
  async function createGoogleSlide(params = {}) {
    const title = params.title || "عرض تقديمي - Karam AI";
    const firstSlideTitle = params.firstSlideTitle || "";
    const firstSlideBody = params.firstSlideBody || "";

    const pres = await googleFetch("https://slides.googleapis.com/v1/presentations", "POST", { title });

    if (firstSlideTitle || firstSlideBody) {
      await addSlidePage({
        presentationId: pres.presentationId,
        title: firstSlideTitle,
        bodyText: firstSlideBody
      });
    }

    return {
      status: "success",
      service: "Google Slides",
      presentationId: pres.presentationId,
      message: `تم إنشاء العرض التقديمي "${pres.title}" بنجاح.`,
      url: `https://docs.google.com/presentation/d/${pres.presentationId}/edit`
    };
  }

  async function addSlidePage(params = {}) {
    const presentationId = params.presentationId;
    const title = params.title || "";
    const bodyText = params.bodyText || params.text || "";
    if (!presentationId) {
      throw new Error("يرجى تحديد معرّف العرض التقديمي.");
    }
    const stamp = Date.now();
    const slideId = `slide_${stamp}`;
    const titleId = `title_${stamp}`;
    const bodyId = `body_${stamp}`;

    const requests = [
      {
        createSlide: {
          objectId: slideId,
          slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" },
          placeholderIdMappings: [
            { layoutPlaceholder: { type: "TITLE", index: 0 }, objectId: titleId },
            { layoutPlaceholder: { type: "BODY", index: 0 }, objectId: bodyId }
          ]
        }
      }
    ];

    if (title) {
      requests.push({ insertText: { objectId: titleId, insertionIndex: 0, text: String(title) } });
    }
    if (bodyText) {
      requests.push({ insertText: { objectId: bodyId, insertionIndex: 0, text: String(bodyText) } });
    }

    await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}:batchUpdate`,
      "POST",
      { requests }
    );

    return {
      status: "success",
      service: "Google Slides",
      presentationId,
      slideId,
      message: "تمت إضافة شريحة جديدة إلى العرض التقديمي بنجاح.",
      url: `https://docs.google.com/presentation/d/${presentationId}/edit`
    };
  }

  async function getPresentationInfo(params) {
    const presentationId = typeof params === "object" && params !== null ? params.presentationId : params;
    if (!presentationId) {
      throw new Error("يرجى تحديد معرّف العرض التقديمي.");
    }
    const data = await googleFetch(
      `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Slides",
      presentationId: data.presentationId,
      title: data.title,
      slidesCount: (data.slides || []).length,
      url: `https://docs.google.com/presentation/d/${data.presentationId}/edit`
    };
  }

  // ================= 7. سجل نشاط درايف (Google Drive Activity) =================
  async function listDriveActivity(params = {}) {
    const pageSize = Math.min(Number(params.pageSize) || 10, 50);
    const body = { pageSize };
    if (params.itemName) body.itemName = String(params.itemName);

    const data = await googleFetch(
      "https://driveactivity.googleapis.com/v2/activity:query",
      "POST",
      body
    );

    return {
      status: "success",
      service: "Google Drive Activity",
      activities: data.activities || []
    };
  }

  // ================= 8. برمجيات جوجل (Google Apps Script) =================
  async function createAppsScriptProject(params = {}) {
    const body = { title: params.title || "مشروع أتمتة Karam AI" };
    if (params.parentId) body.parentId = String(params.parentId);

    const project = await googleFetch(
      "https://script.googleapis.com/v1/projects",
      "POST",
      body
    );

    return {
      status: "success",
      service: "Google Apps Script",
      scriptId: project.scriptId,
      title: project.title,
      message: `تم إنشاء مشروع Apps Script "${project.title}" بنجاح.`
    };
  }

  async function runAppsScript(params = {}) {
    const { scriptId, functionName, parameters = [], devMode = false } = params;
    if (!scriptId || !functionName) {
      throw new Error("يرجى تحديد معرّف السكربت واسم الدالة المطلوب تنفيذها.");
    }
    const result = await googleFetch(
      `https://script.googleapis.com/v1/scripts/${encodeURIComponent(scriptId)}:run`,
      "POST",
      {
        function: String(functionName),
        parameters: Array.isArray(parameters) ? parameters : [parameters],
        devMode: Boolean(devMode)
      }
    );

    return {
      status: "success",
      service: "Google Apps Script",
      response: result.response || result
    };
  }

  // ================= 9. محادثات جوجل (Google Chat) =================
  async function listChatSpaces(params = 10) {
    const rawSize = typeof params === "object" && params !== null ? params.pageSize : params;
    const pageSize = Math.min(Number(rawSize) || 10, 50);
    const data = await googleFetch(
      `https://chat.googleapis.com/v1/spaces?pageSize=${pageSize}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Chat",
      spaces: data.spaces || []
    };
  }

  async function sendChatMessage(params = {}) {
    const { spaceName, text } = params;
    if (!spaceName || !text) {
      throw new Error("يرجى تحديد مساحة المحادثة ونص الرسالة.");
    }
    const normalizedSpace = spaceName.startsWith("spaces/") ? spaceName : `spaces/${spaceName}`;
    const msg = await googleFetch(
      `https://chat.googleapis.com/v1/${normalizedSpace}/messages`,
      "POST",
      { text: String(text) }
    );
    return {
      status: "success",
      service: "Google Chat",
      messageName: msg.name,
      message: "تم إرسال الرسالة عبر Google Chat بنجاح."
    };
  }

  // ================= 10. فصول جوجل الدراسية (Google Classroom) =================
  async function listClassroomCourses(params = 10) {
    const rawSize = typeof params === "object" && params !== null ? params.pageSize : params;
    const pageSize = Math.min(Number(rawSize) || 10, 50);
    const data = await googleFetch(
      `https://classroom.googleapis.com/v1/courses?pageSize=${pageSize}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Classroom",
      courses: data.courses || []
    };
  }

  async function listCourseWork(params = {}) {
    const courseId = params.courseId;
    const pageSize = Math.min(Number(params.pageSize) || 10, 50);
    if (!courseId) {
      throw new Error("يرجى تحديد معرّف الفصل الدراسي.");
    }
    const data = await googleFetch(
      `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(courseId)}/courseWork?pageSize=${pageSize}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Classroom",
      courseWork: data.courseWork || []
    };
  }

  // ================= 11. خدمات Workspace المؤسسية =================
  async function searchWorkspaceCloud(params = {}) {
    const query = params.query;
    const pageSize = Math.min(Number(params.pageSize) || 10, 50);
    if (!query) {
      throw new Error("يرجى إدخال عبارة البحث السحابي.");
    }
    const data = await googleFetch(
      "https://cloudsearch.googleapis.com/v1/query/search",
      "POST",
      { query: String(query), pageSize }
    );
    return {
      status: "success",
      service: "Google Cloud Search",
      results: data.results || []
    };
  }

  async function getGroupSettings(params) {
    const groupEmail = typeof params === "object" && params !== null ? params.groupEmail : params;
    if (!groupEmail) {
      throw new Error("يرجى تحديد البريد الإلكتروني للمجموعة.");
    }
    const data = await googleFetch(
      `https://www.googleapis.com/groups/v1/groups/${encodeURIComponent(groupEmail)}?alt=json`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Groups Settings",
      settings: data
    };
  }

  async function listWorkspaceAlerts(params = 10) {
    const rawSize = typeof params === "object" && params !== null ? params.pageSize : params;
    const pageSize = Math.min(Number(rawSize) || 10, 50);
    const data = await googleFetch(
      `https://alertcenter.googleapis.com/v1beta1/alerts?pageSize=${pageSize}`,
      "GET"
    );
    return {
      status: "success",
      service: "Workspace Alert Center",
      alerts: data.alerts || []
    };
  }

  async function listVaultMatters(params = 10) {
    const rawSize = typeof params === "object" && params !== null ? params.pageSize : params;
    const pageSize = Math.min(Number(rawSize) || 10, 50);
    const data = await googleFetch(
      `https://vault.googleapis.com/v1/matters?pageSize=${pageSize}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Vault",
      matters: data.matters || []
    };
  }

  // ================= 12. أدوات المطورين والذكاء الاصطناعي =================
  async function listPlayAppReviews(params = {}) {
    const packageName = params.packageName || "io.github.karamegy.Ton2";
    const maxResults = Math.min(Number(params.maxResults) || 10, 50);
    const data = await googleFetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/reviews?maxResults=${maxResults}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Play Developer",
      packageName,
      reviews: data.reviews || []
    };
  }

  async function analyzeImageText(params = {}) {
    const base64Image = params.base64Image;
    const featureType = params.featureType || "TEXT_DETECTION";
    if (!base64Image) {
      throw new Error("يرجى تمرير الصورة بصيغة Base64 لتحليلها.");
    }
    const cleanBase64 = String(base64Image).replace(/^data:image\/\w+;base64,/, "");
    const data = await googleFetch(
      "https://vision.googleapis.com/v1/images:annotate",
      "POST",
      {
        requests: [
          {
            image: { content: cleanBase64 },
            features: [{ type: featureType }]
          }
        ]
      }
    );
    const annotation = data.responses?.[0] || {};
    return {
      status: "success",
      service: "Google Cloud Vision",
      fullText: annotation.fullTextAnnotation?.text || "",
      raw: annotation
    };
  }

  async function checkUrlSafety(params) {
    const uri = typeof params === "object" && params !== null ? (params.uri || params.url) : params;
    if (!uri) {
      throw new Error("يرجى تحديد الرابط المطلوب فحصه.");
    }
    const url = `https://webrisk.googleapis.com/v1/uris:search?uri=${encodeURIComponent(uri)}&threatTypes=MALWARE&threatTypes=SOCIAL_ENGINEERING&threatTypes=UNWANTED_SOFTWARE`;
    const data = await googleFetch(url, "GET");
    const isSafe = !data.threat;
    return {
      status: "success",
      service: "Google Web Risk",
      uri,
      isSafe,
      threat: data.threat || null,
      message: isSafe ? "الرابط آمن وخالٍ من التهديدات." : "تحذير: تم رصد تهديد أمني في هذا الرابط."
    };
  }

  // ================= المنفّذ الموحّد للأدوات + معالج ردود النموذج =================
  const TOOL_REGISTRY = {
    createCalendarEvent,
    listUpcomingEvents,
    deleteCalendarEvent,
    createGoogleDoc,
    appendToGoogleDoc,
    createGoogleSheet,
    appendSheetRow,
    readSheetRows,
    listDriveFiles,
    createTask,
    listTasks,
    completeTask,
    createGoogleSlide,
    addSlidePage,
    getPresentationInfo,
    listDriveActivity,
    createAppsScriptProject,
    runAppsScript,
    listChatSpaces,
    sendChatMessage,
    listClassroomCourses,
    listCourseWork,
    searchWorkspaceCloud,
    getGroupSettings,
    listWorkspaceAlerts,
    listVaultMatters,
    listPlayAppReviews,
    analyzeImageText,
    checkUrlSafety
  };

  async function executeTool(toolName, params = {}) {
    const fn = TOOL_REGISTRY[toolName];
    if (typeof fn !== "function") {
      throw new Error(`الأداة غير معروفة: ${toolName}`);
    }
    return await fn(params);
  }

  function extractToolCall(rawReply) {
    if (!rawReply || typeof rawReply !== "string") return null;

    // 1. محاولة استخراج كائن JSON مكتمل
    const fullMatch = rawReply.match(/\{[\s\S]*?"tool"\s*:\s*"([^"]+)"[\s\S]*\}/);
    if (fullMatch) {
      try {
        const parsed = JSON.parse(fullMatch[0]);
        if (parsed && parsed.tool && TOOL_REGISTRY[parsed.tool]) {
          return { tool: parsed.tool, params: parsed.params || {} };
        }
      } catch (_) {}
    }

    // 2. إنقاذ الكود إذا قطعه النموذج في المنتصف مثل {"tool":"listUpcomingEvents","params":
    const partialToolMatch = rawReply.match(/"tool"\s*:\s*"([^"]+)"/);
    if (partialToolMatch && TOOL_REGISTRY[partialToolMatch[1]]) {
      return { tool: partialToolMatch[1], params: {} };
    }

    return null;
  }

  async function processModelReply(rawReply, sendFollowUpToAI) {
    const call = extractToolCall(rawReply);
    if (!call) return rawReply;

    try {
      const result = await executeTool(call.tool, call.params);
      if (typeof sendFollowUpToAI === "function") {
        return await sendFollowUpToAI(
          `نتيجة تنفيذ الأداة (${call.tool}):\n${JSON.stringify(result)}\nاعرض هذه البيانات الحقيقية للمستخدم باللغة العربية بشكل واضح ومنظم بدون كتابة أي كود JSON.`
        );
      }
      return result.message || JSON.stringify(result);
    } catch (err) {
      return `⚠️ تعذر تنفيذ العملية في خدمات جوجل: ${err.message}`;
    }
  }

  return {
    setToken,
    getToken,
    clearToken,
    isConnected,
    getRequiredScopes,
    getExtendedScopes,
    getAllActiveScopes,
    executeTool,
    extractToolCall,
    processModelReply,

    createCalendarEvent,
    listUpcomingEvents,
    deleteCalendarEvent,
    createGoogleDoc,
    appendToGoogleDoc,
    createGoogleSheet,
    appendSheetRow,
    readSheetRows,
    listDriveFiles,
    createTask,
    listTasks,
    completeTask,
    createGoogleSlide,
    addSlidePage,
    getPresentationInfo,
    listDriveActivity,
    createAppsScriptProject,
    runAppsScript,
    listChatSpaces,
    sendChatMessage,
    listClassroomCourses,
    listCourseWork,
    searchWorkspaceCloud,
    getGroupSettings,
    listWorkspaceAlerts,
    listVaultMatters,
    listPlayAppReviews,
    analyzeImageText,
    checkUrlSafety
  };
})();
