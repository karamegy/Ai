// workspace-bridge.js — جسر الربط المباشر الكامل مع خدمات Google Workspace و Google Cloud
window.KaramWorkspace = (() => {
  const TOKEN_KEY = "karam_google_workspace_token";
  const TOKEN_TIME_KEY = "karam_google_workspace_token_time";
  const TOKEN_TTL_MS = 50 * 60 * 1000;

  // الصلاحيات الأساسية الآمنة لحسابات Gmail العادية و Workspace دون تعطيل تسجيل الدخول
  const REQUIRED_SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/drive.file",
    "https://www.googleapis.com/auth/documents",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/tasks",
    "https://www.googleapis.com/auth/presentations",
    "https://www.googleapis.com/auth/drive.activity.readonly"
  ];

  // خريطة الصلاحيات الإضافية للخدمات المتقدمة والمؤسسية (تُطلب عند الحاجة)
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
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_TIME_KEY, String(Date.now()));
      sessionStorage.setItem(TOKEN_KEY, token);
    }
  }

  function getToken() {
    const localTok = localStorage.getItem(TOKEN_KEY) || "";
    const savedAt = Number(localStorage.getItem(TOKEN_TIME_KEY) || 0);
    if (localTok && (!savedAt || Date.now() - savedAt < TOKEN_TTL_MS)) {
      return localTok;
    }
    return sessionStorage.getItem(TOKEN_KEY) || "";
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

  function detectScopesForUrl(url) {
    if (url.includes("webrisk.googleapis.com") || url.includes("vision.googleapis.com")) {
      return [EXTENDED_SCOPES.cloudPlatform];
    }
    if (url.includes("androidpublisher.googleapis.com")) {
      return [EXTENDED_SCOPES.androidPublisher];
    }
    if (url.includes("script.googleapis.com")) {
      return [EXTENDED_SCOPES.script];
    }
    if (url.includes("chat.googleapis.com")) {
      return [EXTENDED_SCOPES.chat, EXTENDED_SCOPES.chatSpaces];
    }
    if (url.includes("classroom.googleapis.com")) {
      return [EXTENDED_SCOPES.classroom, EXTENDED_SCOPES.classroomWork];
    }
    return [];
  }

  async function ensureToken(forceRefresh = false, extraScopes = []) {
    let token = forceRefresh ? "" : getToken();

    if (!token && window.KaramFirebase?.refreshWorkspaceToken) {
      token = await window.KaramFirebase.refreshWorkspaceToken(extraScopes);
    }

    if (!token && window.KaramFirebase?.connectWorkspace) {
      token = await window.KaramFirebase.connectWorkspace();
    }

    if (!token && window.KaramFirebase?.signInWithGoogle) {
      await window.KaramFirebase.signInWithGoogle();
      token = getToken();
    }

    if (!token) {
      throw new Error("يرجى اختيار حساب جوجل أو تسجيل الدخول أولاً لمنح صلاحية الربط.");
    }
    return token;
  }

  async function googleFetch(url, method = "POST", body = null, retry = true) {
    const neededScopes = detectScopesForUrl(url);
    const token = await ensureToken(false, neededScopes);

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
        const refreshed = await ensureToken(true, neededScopes).catch(() => "");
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
      if (/insufficient authentication scopes/i.test(apiMsg)) {
        throw new Error("الحساب الحالي يحتاج لتجديد الصلاحيات، سجل الخروج وأعد تسجيل الدخول لاختيار الحساب ومنح الصلاحيات.");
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

  // ================= 5. مهام جوجل (Google Tasks) =================
  async function createTask({ title, notes = "", due = null, tasklist = "@default" }) {
    if (!title) {
      throw new Error("يرجى تحديد عنوان المهمة.");
    }
    const payload = { title: String(title) };
    if (notes) payload.notes = String(notes);
    if (due) {
      const dueDate = new Date(due);
      if (!isNaN(dueDate.getTime())) payload.due = dueDate.toISOString();
    }

    const task = await googleFetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks`,
      "POST",
      payload
    );

    return {
      status: "success",
      service: "Google Tasks",
      taskId: task.id,
      message: `تمت إضافة المهمة "${task.title}" في مهام جوجل بنجاح.`
    };
  }

  async function listTasks({ maxResults = 10, showCompleted = false, tasklist = "@default" } = {}) {
    const data = await googleFetch(
      `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(tasklist)}/tasks?maxResults=${Math.min(Number(maxResults) || 10, 100)}&showCompleted=${Boolean(showCompleted)}`,
      "GET"
    );

    return {
      status: "success",
      service: "Google Tasks",
      tasks: (data.items || []).map((t) => ({
        id: t.id,
        title: t.title || "مهمة بدون عنوان",
        notes: t.notes || "",
        status: t.status || "needsAction",
        due: t.due || ""
      }))
    };
  }

  async function completeTask({ taskId, tasklist = "@default" }) {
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
      message: `تم تحديد المهمة "${task.title}" كمكتملة.`
    };
  }

  // ================= 6. عروض جوجل التقديمية (Google Slides) =================
  async function createGoogleSlide({ title, firstSlideTitle = "", firstSlideBody = "" }) {
    const pres = await googleFetch("https://slides.googleapis.com/v1/presentations", "POST", {
      title: title || "عرض تقديمي - Karam AI"
    });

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

  async function addSlidePage({ presentationId, title = "", bodyText = "" }) {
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

  async function getPresentationInfo(presentationId) {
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
  async function listDriveActivity({ pageSize = 10, itemName = "" } = {}) {
    const body = { pageSize: Math.min(Number(pageSize) || 10, 50) };
    if (itemName) body.itemName = String(itemName);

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
  async function createAppsScriptProject({ title, parentId = "" }) {
    const body = { title: title || "مشروع أتمتة Karam AI" };
    if (parentId) body.parentId = String(parentId);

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

  async function runAppsScript({ scriptId, functionName, parameters = [], devMode = false }) {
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
  async function listChatSpaces(pageSize = 10) {
    const data = await googleFetch(
      `https://chat.googleapis.com/v1/spaces?pageSize=${Math.min(Number(pageSize) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Chat",
      spaces: data.spaces || []
    };
  }

  async function sendChatMessage({ spaceName, text }) {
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
  async function listClassroomCourses(pageSize = 10) {
    const data = await googleFetch(
      `https://classroom.googleapis.com/v1/courses?pageSize=${Math.min(Number(pageSize) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Classroom",
      courses: data.courses || []
    };
  }

  async function listCourseWork({ courseId, pageSize = 10 }) {
    if (!courseId) {
      throw new Error("يرجى تحديد معرّف الفصل الدراسي.");
    }
    const data = await googleFetch(
      `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(courseId)}/courseWork?pageSize=${Math.min(Number(pageSize) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Classroom",
      courseWork: data.courseWork || []
    };
  }

  // ================= 11. خدمات Workspace المؤسسية (Cloud Search / Groups / Alerts / Vault) =================
  async function searchWorkspaceCloud({ query, pageSize = 10 }) {
    if (!query) {
      throw new Error("يرجى إدخال عبارة البحث السحابي.");
    }
    const data = await googleFetch(
      "https://cloudsearch.googleapis.com/v1/query/search",
      "POST",
      { query: String(query), pageSize: Math.min(Number(pageSize) || 10, 50) }
    );
    return {
      status: "success",
      service: "Google Cloud Search",
      results: data.results || []
    };
  }

  async function getGroupSettings(groupEmail) {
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

  async function listWorkspaceAlerts(pageSize = 10) {
    const data = await googleFetch(
      `https://alertcenter.googleapis.com/v1beta1/alerts?pageSize=${Math.min(Number(pageSize) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Workspace Alert Center",
      alerts: data.alerts || []
    };
  }

  async function listVaultMatters(pageSize = 10) {
    const data = await googleFetch(
      `https://vault.googleapis.com/v1/matters?pageSize=${Math.min(Number(pageSize) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Vault",
      matters: data.matters || []
    };
  }

  // ================= 12. أدوات المطورين والذكاء الاصطناعي (Play Console / Vision / Web Risk) =================
  async function listPlayAppReviews({ packageName = "io.github.karamegy.Ton2", maxResults = 10 } = {}) {
    const data = await googleFetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/reviews?maxResults=${Math.min(Number(maxResults) || 10, 50)}`,
      "GET"
    );
    return {
      status: "success",
      service: "Google Play Developer",
      packageName,
      reviews: data.reviews || []
    };
  }

  async function analyzeImageText({ base64Image, featureType = "TEXT_DETECTION" }) {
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

  async function checkUrlSafety(uri) {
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

  return {
    // إدارة الجلسة والصلاحيات (الأصلية + الموسّعة)
    setToken,
    getToken,
    clearToken,
    isConnected,
    getRequiredScopes,
    getExtendedScopes,
    getAllActiveScopes,

    // 1. Calendar (الأصلية)
    createCalendarEvent,
    listUpcomingEvents,
    deleteCalendarEvent,

    // 2. Docs (الأصلية)
    createGoogleDoc,
    appendToGoogleDoc,

    // 3. Sheets (الأصلية)
    createGoogleSheet,
    appendSheetRow,
    readSheetRows,

    // 4. Drive (الأصلية)
    listDriveFiles,

    // 5. Tasks (جديد)
    createTask,
    listTasks,
    completeTask,

    // 6. Slides (جديد)
    createGoogleSlide,
    addSlidePage,
    getPresentationInfo,

    // 7. Drive Activity (جديد)
    listDriveActivity,

    // 8. Apps Script (جديد)
    createAppsScriptProject,
    runAppsScript,

    // 9. Chat (جديد)
    listChatSpaces,
    sendChatMessage,

    // 10. Classroom (جديد)
    listClassroomCourses,
    listCourseWork,

    // 11. Workspace Enterprise (جديد)
    searchWorkspaceCloud,
    getGroupSettings,
    listWorkspaceAlerts,
    listVaultMatters,

    // 12. Play Developer & Cloud AI (جديد)
    listPlayAppReviews,
    analyzeImageText,
    checkUrlSafety
  };
})();
