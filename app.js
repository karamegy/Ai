import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth,
  signInWithRedirect,
  signInWithPopup,
  signInWithCredential,
  reauthenticateWithPopup,
  getRedirectResult,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyqy1lsQ98qXetXpyHldTGrFOEMoADgwwH17SDvwS0B1JxuACZK6z0DBlJ3UiwQM8wj/exec";
const LEGACY_GAS_URLS = [
  "https://script.google.com/macros/s/AKfycbyoOkkX27LATF_rZnFQj_Y8mVaOFG3sYqfTWgmCQrj-EVdqFJ17Nsgn7noFSLJvLspc/exec",
  "https://script.google.com/macros/s/AKfycbwCci8vLV23wITM3rH_PEIFhU8IbKp-s5jUFJoKP8-Zr8LUWI-jis_jQIQ2LIU1hccX/exec",
  "https://script.google.com/macros/s/AKfycbxzvuzGZB62fqrOFdOlV3XAXC9XsJzGRnt4N7KpD0PSSFM0dXDK_o6x20Hmi2o7gbmh/exec"
];

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const FLASH_MODEL = "gemini-3-flash-preview";
const OWNER_EMAIL = "haretg@gmail.com";
const WORKSPACE_TOKEN_KEY = "karam_google_workspace_token";
const WORKSPACE_TOKEN_TIME_KEY = "karam_google_workspace_token_time";

const CORE_WORKSPACE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/tasks",
  "https://www.googleapis.com/auth/presentations",
  "https://www.googleapis.com/auth/drive.activity.readonly"
];

const FULL_WORKSPACE_SCOPES = [
  ...CORE_WORKSPACE_SCOPES,
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/androidpublisher"
];

function getDesiredWorkspaceScopes(extraScopes = []) {
  const fromBridge = window.KaramWorkspace?.getAllActiveScopes?.() || FULL_WORKSPACE_SCOPES;
  return Array.from(new Set([...fromBridge, ...(Array.isArray(extraScopes) ? extraScopes : [])]));
}

function isCapacitorApp() {
  return (
    typeof window.Capacitor !== "undefined" &&
    typeof window.Capacitor.isNativePlatform === "function" &&
    window.Capacitor.isNativePlatform()
  );
}

function saveWorkspaceToken(token) {
  if (!token) return;
  localStorage.setItem(WORKSPACE_TOKEN_KEY, token);
  localStorage.setItem(WORKSPACE_TOKEN_TIME_KEY, String(Date.now()));
  sessionStorage.setItem(WORKSPACE_TOKEN_KEY, token);
  if (window.KaramWorkspace?.setToken) {
    window.KaramWorkspace.setToken(token);
  }
}

function clearWorkspaceToken() {
  localStorage.removeItem(WORKSPACE_TOKEN_KEY);
  localStorage.removeItem(WORKSPACE_TOKEN_TIME_KEY);
  sessionStorage.removeItem(WORKSPACE_TOKEN_KEY);
  if (window.KaramWorkspace?.clearToken) {
    window.KaramWorkspace.clearToken();
  }
}

// مزود تسجيل الدخول الأساسي (بدون صلاحيات حساسة لتجنب تحذير جوجل)
function createBasicGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.addScope("email");
  provider.addScope("profile");
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

// مزود صلاحيات Workspace (يُستخدم فقط عند طلب أداة مرتبطة بخدمات جوجل)
function createWorkspaceGoogleProvider(scopes = getDesiredWorkspaceScopes()) {
  const provider = new GoogleAuthProvider();
  provider.addScope("email");
  provider.addScope("profile");
  scopes.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

function isOwnerEmail(email) {
  return (email || "").trim().toLowerCase() === OWNER_EMAIL;
}

function resolveValidGasUrl(candidateUrl) {
  const clean = (candidateUrl || "").trim();
  if (clean && clean.includes("/exec") && !LEGACY_GAS_URLS.includes(clean)) {
    return clean;
  }
  return DEFAULT_GAS_URL;
}

function resolveValidModel(candidateModel, isOwner = false) {
  const clean = (candidateModel || "").trim();
  if (isOwner && clean === FLASH_MODEL) {
    return FLASH_MODEL;
  }
  return DEFAULT_MODEL;
}

const firebaseConfig = {
  apiKey: "AIzaSyDemCQ7uW5tdT61rgeNm00cDf0EnufxAoc",
  authDomain: "karam-b32b3.firebaseapp.com",
  projectId: "karam-b32b3",
  storageBucket: "karam-b32b3.firebasestorage.app",
  messagingSenderId: "238809165647",
  appId: "1:238809165647:web:020f01da0f40d1d60c5f3a",
  measurementId: "G-R64X46B4W1"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

class KaramAiFirebaseManager {
  constructor() {
    this.currentUser = null;
    this.userProfileData = null;
    this.isSigningIn = false;
    this.initAuthObserver();
    this.bindAuthButtons();
  }

  initAuthObserver() {
    if (!isCapacitorApp()) {
      getRedirectResult(auth)
        .then((result) => {
          if (result) {
            const credential = GoogleAuthProvider.credentialFromResult(result);
            if (credential?.accessToken) {
              saveWorkspaceToken(credential.accessToken);
            }
          }
        })
        .catch((err) => {
          console.warn("Redirect Auth Info:", err?.code || err?.message);
        });
    }

    onAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      const loginBtn = document.getElementById("login-google-btn");
      const userProfile = document.getElementById("user-profile");
      const userName = document.getElementById("user-name");
      const owner = isOwnerEmail(user?.email);

      if (user) {
        if (loginBtn) loginBtn.style.display = "none";
        if (userProfile) userProfile.style.display = "flex";
        if (userName) userName.innerText = user.displayName || user.email?.split("@")[0] || "مستخدم";

        if (!owner) {
          localStorage.setItem("karam_ai_selected_model", DEFAULT_MODEL);
        }

        window.dispatchEvent(new CustomEvent("karamAuthStateChanged", {
          detail: { loggedIn: true, uid: user.uid, email: user.email || "", isOwner: owner, chats: [] }
        }));

        try {
          const [, chats] = await Promise.all([
            this.syncUserSettings(user),
            this.loadChatSessions()
          ]);

          window.dispatchEvent(new CustomEvent("karamAuthStateChanged", {
            detail: {
              loggedIn: true,
              uid: user.uid,
              email: user.email || "",
              isOwner: owner,
              chats,
              mediaQuota: this.userProfileData?.mediaQuota || null
            }
          }));
        } catch (syncErr) {
          console.warn("Post-login sync warning:", syncErr?.message);
        }
      } else {
        this.userProfileData = null;
        clearWorkspaceToken();
        localStorage.setItem("karam_ai_selected_model", DEFAULT_MODEL);
        if (loginBtn) loginBtn.style.display = "flex";
        if (userProfile) userProfile.style.display = "none";

        window.dispatchEvent(new CustomEvent("karamAuthStateChanged", {
          detail: { loggedIn: false, email: "", isOwner: false, chats: [] }
        }));
      }
    });
  }

  bindAuthButtons() {
    document.getElementById("login-google-btn")?.addEventListener("click", () => this.loginWithGoogle());
    document.getElementById("logout-btn")?.addEventListener("click", () => this.logoutUser());
  }

  notifyAuthError(message) {
    if (window.KaramAI?.renderErrorBubble) {
      document.getElementById("sidebar")?.classList.remove("open");
      window.KaramAI.renderErrorBubble(message);
    } else {
      console.error(message);
    }
  }

  async triggerNativeGoogleAccountPicker(scopes = []) {
    const plugin = window.Capacitor?.Plugins?.FirebaseAuthentication;
    if (!plugin) {
      throw new Error("إضافة المصادقة الأصلية غير متوفرة في هذه النسخة.");
    }

    if (!Array.isArray(scopes) || scopes.length === 0) {
      return await plugin.signInWithGoogle();
    }

    try {
      return await plugin.signInWithGoogle({ scopes });
    } catch (firstErr) {
      const msg = String(firstErr?.message || "").toLowerCase();
      if (msg.includes("cancel") || msg.includes("12501")) {
        throw firstErr;
      }
      return await plugin.signInWithGoogle({ scopes: CORE_WORKSPACE_SCOPES });
    }
  }

  async loginWithGoogle() {
    if (this.isSigningIn) return;
    this.isSigningIn = true;

    const loginBtn = document.getElementById("login-google-btn");
    const originalHtml = loginBtn ? loginBtn.innerHTML : "";
    if (loginBtn) {
      loginBtn.disabled = true;
      loginBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>جاري تسجيل الدخول...</span>';
    }

    try {
      // 1) الأندرويد: دخول أساسي عبر حسابات الهاتف بدون صلاحيات حساسة (لا يظهر تحذير جوجل)
      if (isCapacitorApp()) {
        const result = await this.triggerNativeGoogleAccountPicker([]);
        const idToken = result?.credential?.idToken || result?.idToken;
        if (!idToken) {
          throw new Error("لم يتم استلام رمز الهوية من حساب جوجل.");
        }
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
        return;
      }

      // 2) الويب: دخول أساسي بدون صلاحيات حساسة
      const provider = createBasicGoogleProvider();
      try {
        await signInWithPopup(auth, provider);
      } catch (popupErr) {
        const code = popupErr?.code || "";
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          return;
        }
        if (
          code === "auth/popup-blocked" ||
          code === "auth/operation-not-supported-in-this-environment" ||
          code === "auth/internal-error"
        ) {
          await signInWithRedirect(auth, provider);
          return;
        }
        throw popupErr;
      }
    } catch (error) {
      const msg = String(error?.message || "").toLowerCase();
      const code = error?.code || "";
      if (
        code !== "auth/popup-closed-by-user" &&
        code !== "auth/cancelled-popup-request" &&
        !msg.includes("cancel") &&
        !msg.includes("12501")
      ) {
        this.notifyAuthError(
          isCapacitorApp()
            ? `تعذر إتمام تسجيل الدخول عبر حسابات الجهاز (${error?.message || "خطأ غير معروف"}).`
            : "تعذر إتمام تسجيل الدخول بحساب جوجل، يمكنك متابعة المحادثة بشكل طبيعي أو إعادة المحاولة."
        );
      }
    } finally {
      this.isSigningIn = false;
      if (loginBtn) {
        loginBtn.disabled = false;
        loginBtn.innerHTML = originalHtml;
      }
    }
  }

  // يُستدعى تلقائياً من workspace-bridge.js فقط عند تنفيذ أمر يخص Google Workspace
  async refreshWorkspaceToken(extraScopes = []) {
    const scopes = getDesiredWorkspaceScopes(extraScopes);

    if (isCapacitorApp()) {
      try {
        const result = await this.triggerNativeGoogleAccountPicker(scopes);
        const accessToken = result?.credential?.accessToken || result?.accessToken || "";
        if (accessToken) {
          saveWorkspaceToken(accessToken);
        }
        const idToken = result?.credential?.idToken || result?.idToken;
        if (idToken && !this.currentUser) {
          const credential = GoogleAuthProvider.credential(idToken);
          await signInWithCredential(auth, credential).catch(() => {});
        }
        return accessToken;
      } catch (err) {
        console.warn("Native Workspace token refresh warning:", err?.message);
        return "";
      }
    }

    if (!this.currentUser) return "";
    try {
      const provider = createWorkspaceGoogleProvider(scopes);
      const result = await reauthenticateWithPopup(this.currentUser, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        saveWorkspaceToken(credential.accessToken);
        return credential.accessToken;
      }
    } catch (err) {
      if (err?.code === "auth/popup-blocked") {
        this.notifyAuthError("المتصفح حظر نافذة صلاحيات Google Workspace. اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة.");
      }
      console.warn("Workspace token refresh warning:", err?.message);
    }
    return "";
  }

  async logoutUser() {
    try {
      clearWorkspaceToken();
      if (isCapacitorApp() && window.Capacitor.Plugins?.FirebaseAuthentication) {
        await window.Capacitor.Plugins.FirebaseAuthentication.signOut().catch(() => {});
      }
      await signOut(auth);
    } catch (error) {
      console.error("Logout Error:", error);
    }
  }

  async syncUserSettings(user) {
    try {
      const owner = isOwnerEmail(user?.email);
      const userRef = doc(db, "users", user.uid);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        const newProfile = {
          fullName: user.displayName || user.email?.split("@")[0] || "مستخدم",
          email: user.email || "",
          createdAt: serverTimestamp()
        };
        await setDoc(userRef, newProfile).catch(() => {});
        this.userProfileData = newProfile;
      } else {
        this.userProfileData = snap.data();
      }

      const cloudAi = this.userProfileData?.aiSettings;
      if (cloudAi) {
        const validGasUrl = resolveValidGasUrl(cloudAi.gasUrl);
        const validModel = resolveValidModel(cloudAi.model, owner);
        const normalizedAi = { ...cloudAi, gasUrl: validGasUrl, model: validModel };

        localStorage.setItem("karam_ai_gas_endpoint", validGasUrl);
        localStorage.setItem("karam_ai_selected_model", validModel);
        if (typeof normalizedAi.systemPrompt === "string") {
          localStorage.setItem("karam_ai_system_prompt", normalizedAi.systemPrompt);
        }

        if (cloudAi.gasUrl !== validGasUrl || cloudAi.model !== validModel) {
          await this.saveAiSettings(normalizedAi);
        }

        window.dispatchEvent(new CustomEvent("karamAiSettingsUpdated", {
          detail: { aiSettings: normalizedAi }
        }));
      } else {
        const initialGasUrl = resolveValidGasUrl(localStorage.getItem("karam_ai_gas_endpoint"));
        const initialModel = resolveValidModel(localStorage.getItem("karam_ai_selected_model"), owner);
        localStorage.setItem("karam_ai_gas_endpoint", initialGasUrl);
        localStorage.setItem("karam_ai_selected_model", initialModel);

        await this.saveAiSettings({
          gasUrl: initialGasUrl,
          model: initialModel,
          systemPrompt: localStorage.getItem("karam_ai_system_prompt") || ""
        });
      }
    } catch (err) {
      console.warn("Settings sync warning:", err.message);
    }
  }

  async saveAiSettings(aiSettings) {
    if (!this.currentUser) return false;
    try {
      const owner = isOwnerEmail(this.currentUser?.email);
      const clean = {
        gasUrl: resolveValidGasUrl(aiSettings?.gasUrl),
        model: resolveValidModel(aiSettings?.model, owner),
        systemPrompt: (aiSettings?.systemPrompt || "").trim(),
        voiceEnabled: aiSettings?.voiceEnabled !== false,
        voiceAutoSend: aiSettings?.voiceAutoSend !== false,
        voiceRate: Number(aiSettings?.voiceRate || 1.0),
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, "users", this.currentUser.uid), { aiSettings: clean }, { merge: true });
      if (!this.userProfileData) this.userProfileData = {};
      this.userProfileData.aiSettings = clean;
      return true;
    } catch (err) {
      console.warn("Save AI settings error:", err.message);
      return false;
    }
  }

  sanitizeMessagesForCloud(messages = []) {
    let imageCounter = 0;
    return [...messages].reverse().map((m) => {
      if (m.imageUrl) {
        imageCounter++;
        if (imageCounter > 5) {
          return {
            role: m.role,
            text: m.text,
            attachmentName: m.attachmentName || ""
          };
        }
      }
      return {
        role: m.role,
        text: m.text,
        attachmentName: m.attachmentName || "",
        imageUrl: m.imageUrl || ""
      };
    }).reverse();
  }

  async saveChatSession(session) {
    if (!this.currentUser || !session?.id) return false;
    try {
      await setDoc(doc(db, "ai_chats", session.id), {
        id: session.id,
        userId: this.currentUser.uid,
        title: session.title || "محادثة جديدة",
        messages: this.sanitizeMessagesForCloud(session.messages || []),
        updatedAtLocal: session.updatedAtLocal || new Date().toISOString(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      return true;
    } catch (err) {
      console.warn("Save chat error:", err.message);
      return false;
    }
  }

  async loadChatSessions() {
    if (!this.currentUser) return [];
    try {
      const q = query(
        collection(db, "ai_chats"),
        where("userId", "==", this.currentUser.uid),
        limit(30)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data())
        .sort((a, b) => (b.updatedAtLocal || "").localeCompare(a.updatedAtLocal || ""));
    } catch (err) {
      console.warn("Load chats error:", err.message);
      return [];
    }
  }

  async deleteChatSession(chatId) {
    if (!this.currentUser || !chatId) return false;
    try {
      await deleteDoc(doc(db, "ai_chats", chatId));
      return true;
    } catch (err) {
      console.warn("Delete chat error:", err.message);
      return false;
    }
  }

  async saveMediaQuota(quota) {
    if (!this.currentUser || !quota || !quota.date) return false;
    try {
      const clean = {
        date: String(quota.date),
        images: Math.max(0, Number(quota.images) || 0),
        videos: Math.max(0, Number(quota.videos) || 0),
        updatedAt: new Date().toISOString()
      };
      await setDoc(doc(db, "users", this.currentUser.uid), { mediaQuota: clean }, { merge: true });
      if (!this.userProfileData) this.userProfileData = {};
      this.userProfileData.mediaQuota = clean;
      return true;
    } catch (err) {
      console.warn("Save media quota warning:", err.message);
      return false;
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const manager = new KaramAiFirebaseManager();

  window.KaramFirebase = {
    isLoggedIn: () => Boolean(manager.currentUser),
    getUserUid: () => manager.currentUser?.uid || "",
    getUserEmail: () => manager.currentUser?.email || "",
    isOwner: () => isOwnerEmail(manager.currentUser?.email),
    getAiSettings: () => manager.userProfileData?.aiSettings || null,
    saveAiSettings: (s) => manager.saveAiSettings(s),
    getMediaQuota: () => manager.userProfileData?.mediaQuota || null,
    saveMediaQuota: (q) => manager.saveMediaQuota(q),
    saveChatSession: (c) => manager.saveChatSession(c),
    loadChatSessions: () => manager.loadChatSessions(),
    deleteChatSession: (id) => manager.deleteChatSession(id),
    refreshWorkspaceToken: (extraScopes) => manager.refreshWorkspaceToken(extraScopes),
    signInWithGoogle: () => manager.loginWithGoogle()
  };

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
});
