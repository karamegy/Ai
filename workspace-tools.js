// workspace-tools.js — تعريفات الأدوات ومنفّذ الأوامر الصوتية والنصية لـ Karam AI
window.KaramWorkspaceTools = (() => {
  // 1. مخطط تعريفات الأدوات (جاهز للتمرير مباشرة إلى Gemini API functionDeclarations)
  const DECLARATIONS = [
    // --- Calendar ---
    {
      name: "createCalendarEvent",
      description: "إنشاء موعد أو اجتماع جديد في تقويم جوجل (Google Calendar).",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "عنوان الموعد" },
          startTime: { type: "STRING", description: "وقت البداية بصيغة ISO 8601 مثل 2026-12-08T14:00:00+02:00" },
          endTime: { type: "STRING", description: "وقت النهاية بصيغة ISO 8601 (اختياري)" },
          description: { type: "STRING", description: "تفاصيل إضافية للموعد" }
        },
        required: ["title", "startTime"]
      }
    },
    {
      name: "listUpcomingEvents",
      description: "عرض المواعيد القادمة من تقويم جوجل.",
      parameters: {
        type: "OBJECT",
        properties: {
          maxResults: { type: "NUMBER", description: "عدد المواعيد المطلوبة (افتراضي 5)" }
        }
      }
    },
    {
      name: "deleteCalendarEvent",
      description: "حذف موعد محدد من تقويم جوجل باستخدام معرّف الموعد.",
      parameters: {
        type: "OBJECT",
        properties: {
          eventId: { type: "STRING", description: "معرّف الموعد في تقويم جوجل" }
        },
        required: ["eventId"]
      }
    },

    // --- Docs ---
    {
      name: "createGoogleDoc",
      description: "إنشاء مستند نصي جديد في مستندات جوجل (Google Docs) وكتابة محتوى بداخله.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "عنوان المستند" },
          content: { type: "STRING", description: "النص المراد كتابته داخل المستند" }
        },
        required: ["title"]
      }
    },
    {
      name: "appendToGoogleDoc",
      description: "إضافة نص جديد في نهاية مستند جوجل موجود مسبقاً.",
      parameters: {
        type: "OBJECT",
        properties: {
          documentId: { type: "STRING", description: "معرّف مستند جوجل" },
          text: { type: "STRING", description: "النص المراد إضافته" }
        },
        required: ["documentId", "text"]
      }
    },

    // --- Sheets ---
    {
      name: "createGoogleSheet",
      description: "إنشاء جدول بيانات جديد في Google Sheets مع رؤوس أعمدة وصفوف.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "اسم جدول البيانات" },
          headers: { type: "ARRAY", items: { type: "STRING" }, description: "أسماء الأعمدة" },
          rows: { type: "ARRAY", items: { type: "ARRAY", items: { type: "STRING" } }, description: "صفوف البيانات" }
        },
        required: ["title"]
      }
    },
    {
      name: "appendSheetRow",
      description: "إضافة صف بيانات جديد إلى جدول Google Sheets موجود.",
      parameters: {
        type: "OBJECT",
        properties: {
          spreadsheetId: { type: "STRING", description: "معرّف الجدول" },
          rowValues: { type: "ARRAY", items: { type: "STRING" }, description: "قيم خلايا الصف بالترتيب" }
        },
        required: ["spreadsheetId", "rowValues"]
      }
    },
    {
      name: "readSheetRows",
      description: "قراءة البيانات من جدول Google Sheets.",
      parameters: {
        type: "OBJECT",
        properties: {
          spreadsheetId: { type: "STRING", description: "معرّف الجدول" },
          range: { type: "STRING", description: "نطاق الخلايا مثل A1:Z50" }
        },
        required: ["spreadsheetId"]
      }
    },

    // --- Drive & Activity ---
    {
      name: "listDriveFiles",
      description: "البحث عن الملفات أو عرض أحدث الملفات في Google Drive.",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "كلمة البحث في اسم الملف (اختياري)" },
          pageSize: { type: "NUMBER", description: "عدد الملفات المطلوبة" }
        }
      }
    },
    {
      name: "listDriveActivity",
      description: "عرض سجل التعديلات والنشاطات الأخيرة على ملفات Google Drive.",
      parameters: {
        type: "OBJECT",
        properties: {
          pageSize: { type: "NUMBER", description: "عدد السجلات المطلوبة" },
          itemName: { type: "STRING", description: "معرّف العنصر بصيغة items/FILE_ID (اختياري)" }
        }
      }
    },

    // --- Tasks ---
    {
      name: "createTask",
      description: "إضافة مهمة جديدة إلى قائمة مهام جوجل (Google Tasks) مع التاريخ والوقت والملاحظات وإرجاع رابط فتح المهمة.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "عنوان المهمة" },
          notes: { type: "STRING", description: "ملاحظات وتفاصيل المهمة (اختياري)" },
          due: { type: "STRING", description: "تاريخ ووقت الاستحقاق بصيغة ISO (اختياري)" },
          time: { type: "STRING", description: "الوقت المحدد للمهمة مثل 12:00 م أو 5:00 م (اختياري)" }
        },
        required: ["title"]
      }
    },
    {
      name: "listTasks",
      description: "عرض قائمة المهام الحالية من مهام جوجل (Google Tasks).",
      parameters: {
        type: "OBJECT",
        properties: {
          maxResults: { type: "NUMBER", description: "الحد الأقصى للمهام" },
          showCompleted: { type: "BOOLEAN", description: "تضمين المهام المكتملة" }
        }
      }
    },
    {
      name: "completeTask",
      description: "تحديد مهمة في Google Tasks كمكتملة.",
      parameters: {
        type: "OBJECT",
        properties: {
          taskId: { type: "STRING", description: "معرّف المهمة" }
        },
        required: ["taskId"]
      }
    },

    // --- Slides ---
    {
      name: "createGoogleSlide",
      description: "إنشاء عرض تقديمي جديد في Google Slides مع إمكانية إضافة الشريحة الأولى.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "عنوان العرض التقديمي" },
          firstSlideTitle: { type: "STRING", description: "عنوان الشريحة الأولى" },
          firstSlideBody: { type: "STRING", description: "محتوى الشريحة الأولى" }
        },
        required: ["title"]
      }
    },
    {
      name: "addSlidePage",
      description: "إضافة شريحة جديدة بعنواين ونص إلى عرض تقديمي موجود في Google Slides.",
      parameters: {
        type: "OBJECT",
        properties: {
          presentationId: { type: "STRING", description: "معرّف العرض التقديمي" },
          title: { type: "STRING", description: "عنوان الشريحة" },
          bodyText: { type: "STRING", description: "نص الشريحة" }
        },
        required: ["presentationId"]
      }
    },
    {
      name: "getPresentationInfo",
      description: "جلب تفاصيل وعدد شرائح عرض تقديمي في Google Slides.",
      parameters: {
        type: "OBJECT",
        properties: {
          presentationId: { type: "STRING", description: "معرّف العرض التقديمي" }
        },
        required: ["presentationId"]
      }
    },

    // --- Apps Script ---
    {
      name: "createAppsScriptProject",
      description: "إنشاء مشروع برمجي جديد في Google Apps Script لأتمتة المهام.",
      parameters: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING", description: "اسم مشروع السكربت" },
          parentId: { type: "STRING", description: "معرّف ملف درايف المرتبط (اختياري)" }
        },
        required: ["title"]
      }
    },
    {
      name: "runAppsScript",
      description: "تنفيذ دالة برمجية داخل مشروع Google Apps Script.",
      parameters: {
        type: "OBJECT",
        properties: {
          scriptId: { type: "STRING", description: "معرّف مشروع السكربت" },
          functionName: { type: "STRING", description: "اسم الدالة المراد تشغيلها" },
          parameters: { type: "ARRAY", items: { type: "STRING" }, description: "معاملات الدالة" }
        },
        required: ["scriptId", "functionName"]
      }
    },

    // --- Chat & Classroom ---
    {
      name: "listChatSpaces",
      description: "عرض مساحات ومجموعات المحادثة في Google Chat.",
      parameters: {
        type: "OBJECT",
        properties: {
          pageSize: { type: "NUMBER", description: "عدد المساحات" }
        }
      }
    },
    {
      name: "sendChatMessage",
      description: "إرسال رسالة نصية إلى مساحة محادثة في Google Chat.",
      parameters: {
        type: "OBJECT",
        properties: {
          spaceName: { type: "STRING", description: "معرّف مساحة المحادثة" },
          text: { type: "STRING", description: "نص الرسالة" }
        },
        required: ["spaceName", "text"]
      }
    },
    {
      name: "listClassroomCourses",
      description: "عرض الفصول والدورات الدراسية في Google Classroom.",
      parameters: {
        type: "OBJECT",
        properties: {
          pageSize: { type: "NUMBER", description: "عدد الفصول" }
        }
      }
    },
    {
      name: "listCourseWork",
      description: "عرض التكليفات والواجبات داخل فصل دراسي في Google Classroom.",
      parameters: {
        type: "OBJECT",
        properties: {
          courseId: { type: "STRING", description: "معرّف الفصل الدراسي" },
          pageSize: { type: "NUMBER", description: "عدد التكليفات" }
        },
        required: ["courseId"]
      }
    },

    // --- Workspace Enterprise ---
    {
      name: "searchWorkspaceCloud",
      description: "البحث المؤسسي الشامل في بيانات Google Cloud Search.",
      parameters: {
        type: "OBJECT",
        properties: {
          query: { type: "STRING", description: "عبارة البحث" },
          pageSize: { type: "NUMBER", description: "عدد النتائج" }
        },
        required: ["query"]
      }
    },
    {
      name: "getGroupSettings",
      description: "قراءة إعدادات مجموعة في Google Groups.",
      parameters: {
        type: "OBJECT",
        properties: {
          groupEmail: { type: "STRING", description: "البريد الإلكتروني للمجموعة" }
        },
        required: ["groupEmail"]
      }
    },
    {
      name: "listWorkspaceAlerts",
      description: "عرض التنبيهات الأمنية والإدارية من Workspace Alert Center.",
      parameters: {
        type: "OBJECT",
        properties: {
          pageSize: { type: "NUMBER", description: "عدد التنبيهات" }
        }
      }
    },
    {
      name: "listVaultMatters",
      description: "عرض قضايا الأرشفة والامتثال في Google Vault.",
      parameters: {
        type: "OBJECT",
        properties: {
          pageSize: { type: "NUMBER", description: "عدد القضايا" }
        }
      }
    },

    // --- Play Developer & Cloud AI ---
    {
      name: "listPlayAppReviews",
      description: "جلب تقييمات ومراجعات المستخدمين لتطبيقك على متجر Google Play (مثل GITI للفواتير).",
      parameters: {
        type: "OBJECT",
        properties: {
          packageName: { type: "STRING", description: "معرّف حزمة التطبيق (افتراضي io.github.karamegy.Ton2)" },
          maxResults: { type: "NUMBER", description: "عدد التقييمات المطلوبة" }
        }
      }
    },
    {
      name: "analyzeImageText",
      description: "استخراج النصوص العربية والإنجليزية من صورة (OCR) باستخدام Google Cloud Vision.",
      parameters: {
        type: "OBJECT",
        properties: {
          base64Image: { type: "STRING", description: "بيانات الصورة بصيغة Base64" },
          featureType: { type: "STRING", description: "نوع التحليل مثل TEXT_DETECTION أو DOCUMENT_TEXT_DETECTION" }
        },
        required: ["base64Image"]
      }
    },
    {
      name: "checkUrlSafety",
      description: "فحص أمان أي رابط إلكتروني والتأكد من خلوه من البرمجيات الخبيثة والتصيد باستخدام Google Web Risk.",
      parameters: {
        type: "OBJECT",
        properties: {
          uri: { type: "STRING", description: "الرابط الإلكتروني المطلوب فحصه" }
        },
        required: ["uri"]
      }
    }
  ];

  // 2. جدول ربط الأسماء بالدوال الفعلية في window.KaramWorkspace
  const EXECUTORS = {
    createCalendarEvent: (args) => window.KaramWorkspace.createCalendarEvent(args),
    listUpcomingEvents: (args) => window.KaramWorkspace.listUpcomingEvents(args?.maxResults),
    deleteCalendarEvent: (args) => window.KaramWorkspace.deleteCalendarEvent(args?.eventId),

    createGoogleDoc: (args) => window.KaramWorkspace.createGoogleDoc(args),
    appendToGoogleDoc: (args) => window.KaramWorkspace.appendToGoogleDoc(args),

    createGoogleSheet: (args) => window.KaramWorkspace.createGoogleSheet(args),
    appendSheetRow: (args) => window.KaramWorkspace.appendSheetRow(args),
    readSheetRows: (args) => window.KaramWorkspace.readSheetRows(args),

    listDriveFiles: (args) => window.KaramWorkspace.listDriveFiles(args),
    listDriveActivity: (args) => window.KaramWorkspace.listDriveActivity(args),

    createTask: (args) => window.KaramWorkspace.createTask(args),
    listTasks: (args) => window.KaramWorkspace.listTasks(args),
    completeTask: (args) => window.KaramWorkspace.completeTask(args),

    createGoogleSlide: (args) => window.KaramWorkspace.createGoogleSlide(args),
    addSlidePage: (args) => window.KaramWorkspace.addSlidePage(args),
    getPresentationInfo: (args) => window.KaramWorkspace.getPresentationInfo(args?.presentationId),

    createAppsScriptProject: (args) => window.KaramWorkspace.createAppsScriptProject(args),
    runAppsScript: (args) => window.KaramWorkspace.runAppsScript(args),

    listChatSpaces: (args) => window.KaramWorkspace.listChatSpaces(args?.pageSize),
    sendChatMessage: (args) => window.KaramWorkspace.sendChatMessage(args),

    listClassroomCourses: (args) => window.KaramWorkspace.listClassroomCourses(args?.pageSize),
    listCourseWork: (args) => window.KaramWorkspace.listCourseWork(args),

    searchWorkspaceCloud: (args) => window.KaramWorkspace.searchWorkspaceCloud(args),
    getGroupSettings: (args) => window.KaramWorkspace.getGroupSettings(args?.groupEmail),
    listWorkspaceAlerts: (args) => window.KaramWorkspace.listWorkspaceAlerts(args?.pageSize),
    listVaultMatters: (args) => window.KaramWorkspace.listVaultMatters(args?.pageSize),

    listPlayAppReviews: (args) => window.KaramWorkspace.listPlayAppReviews(args),
    analyzeImageText: (args) => window.KaramWorkspace.analyzeImageText(args),
    checkUrlSafety: (args) => window.KaramWorkspace.checkUrlSafety(args?.uri)
  };

  // 3. منفّذ موحّد لأي استدعاء قادم من نموذج الذكاء الاصطناعي
  async function execute(toolName, args = {}) {
    try {
      if (!window.KaramWorkspace) {
        throw new Error("ملف workspace-bridge.js غير محمّل في الصفحة.");
      }
      const fn = EXECUTORS[toolName];
      if (!fn) {
        return { status: "error", message: `الأداة "${toolName}" غير مسجلة في الموجه.` };
      }
      return await fn(args);
    } catch (err) {
      return {
        status: "error",
        tool: toolName,
        message: err?.message || "حدث خطأ غير متوقع أثناء تنفيذ الأداة."
      };
    }
  }

  // 4. موجّه سريع للأوامر الصوتية والنصية المباشرة (بدون انتظار LLM للأوامر الواضحة)
  async function handleQuickVoiceCommand(text = "") {
    const clean = String(text).trim();
    if (!clean) return null;

    // فحص أمان رابط مباشر
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch && /(افحص|فحص|آمن|امان|تأكد|رابط|لينك)/i.test(clean)) {
      return await execute("checkUrlSafety", { uri: urlMatch[0] });
    }

    // جلب تقييمات تطبيقك على Google Play
    if (/(تقييمات|مراجعات|تعليقات).*(تطبيق|المتجر|بلاي|giti|فواتير)/i.test(clean)) {
      return await execute("listPlayAppReviews", { maxResults: 10 });
    }

    // عرض المهام أو إضافة مهمة سريعة
    if (/^(اعرض|هات|ما هي|ايه هي).*(مهامي|المهام)/i.test(clean)) {
      return await execute("listTasks", { maxResults: 10 });
    }
    const addTaskMatch = clean.match(/^(?:اضف|أضف|سجل)\s+مهم[ةه]\s+(.+)/i);
    if (addTaskMatch) {
      const body = addTaskMatch[1].trim();
      const hasDateTimeOrDetails = /(\d{1,2}\s*[:.]\s*\d{2}|الساع[ةه]|صباح|مساء|ظهر|عصر|مغرب|عشاء|غد[ااً]|بكر[ةه]|اليوم|النهارد[ةه]|تفاصيل|ملاحظات|موعد|يوم\s+(?:السبت|الأحد|الاحد|الإثنين|الاثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة))/i.test(body);
      if (!hasDateTimeOrDetails) {
        return await execute("createTask", { title: body });
      }
    }

    // عرض المواعيد القادمة
    if (/^(اعرض|هات|ما هي|ايه هي).*(مواعيدي|المواعيد|جدولي)/i.test(clean)) {
      return await execute("listUpcomingEvents", { maxResults: 5 });
    }

    // عرض أحدث ملفات درايف أو سجل النشاط
    if (/^(اعرض|هات).*(نشاط|تعديلات)\s*(درايف|drive)/i.test(clean)) {
      return await execute("listDriveActivity", { pageSize: 10 });
    }
    if (/^(اعرض|هات).*(ملفاتي|ملفات درايف)/i.test(clean)) {
      return await execute("listDriveFiles", { pageSize: 10 });
    }

    // إنشاء عرض تقديمي سريع
    const slideMatch = clean.match(/^(?:انشئ|أنشئ|اعمل)\s+عرض\s+(?:تقديمي\s+)?(?:بعنوان\s+)?(.+)/i);
    if (slideMatch) {
      return await execute("createGoogleSlide", { title: slideMatch[1].trim() });
    }

    // إنشاء مستند سريع
    const docMatch = clean.match(/^(?:انشئ|أنشئ|اعمل)\s+مستند\s+(?:بعنوان\s+)?(.+)/i);
    if (docMatch) {
      return await execute("createGoogleDoc", { title: docMatch[1].trim() });
    }

    return null; // ليس أمراً سريعاً، يُترك لنموذج الذكاء الاصطناعي ليختار الأداة المناسبة
  }

  return {
    DECLARATIONS,
    execute,
    handleQuickVoiceCommand
  };
})();
