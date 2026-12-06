import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getAuth,
  signInWithRedirect,
  signInWithPopup,
  signInWithCredential,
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

const ADMIN_EMAIL = "haretg@gmail.com";

const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbyqy1lsQ98qXetXpyHldTGrFOEMoADgwwH17SDvwS0B1JxuACZK6z0DBlJ3UiwQM8wj/exec";
const LEGACY_GAS_URLS = [
  "https://script.google.com/macros/s/AKfycbyoOkkX27LATF_rZnFQj_Y8mVaOFG3sYqfTWgmCQrj-EVdqFJ17Nsgn7noFSLJvLspc/exec",
  "https://script.google.com/macros/s/AKfycbwCci8vLV23wITM3rH_PEIFhU8IbKp-s5jUFJoKP8-Zr8LUWI-jis_jQIQ2LIU1hccX/exec",
  "https://script.google.com/macros/s/AKfycbxzvuzGZB62fqrOFdOlV3XAXC9XsJzGRnt4N7KpD0PSSFM0dXDK_o6x20Hmi2o7gbmh/exec"
];

const DEFAULT_MODEL = "gemini-3-flash-preview";

function resolveValidGasUrl(candidateUrl) {
  const clean = (candidateUrl || "").trim();
  if (clean && clean.includes("/exec") && !LEGACY_GAS_URLS.includes(clean)) {
    return clean;
  }
  return DEFAULT_GAS_URL;
}

function resolveValidModel(candidateModel) {
  const clean = (candidateModel || "").trim();
  if (
    !clean ||
    clean === "gemini-3.8-flash" ||
    clean.startsWith("gemini-2.0") ||
    clean.startsWith("gemini-1.5")
  ) {
    return clean.includes("pro") ? "gemini-3.1-pro-preview" : DEFAULT_MODEL;
  }
  if (clean === "gemini-3.8-pro") {
    return "gemini-3.1-pro-preview";
  }
  return clean;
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
    this.isAdmin = false;
    this.updateAdminVisibility(null);
    this.initAuthObserver();
    this.bindAuthButtons();
  }

  isAdminEmail(user) {
    return (user?.email || "").trim().toLowerCase() === ADMIN_EMAIL;
  }

  updateAdminVisibility(user) {
    this.isAdmin = Boolean(user && this.isAdminEmail(user));
    document.body.classList.toggle("is-admin", this.isAdmin);

    const headerSettingsBtn = document.getElementById("header-settings-btn");
    const sidebarSettingsBtn = document.getElementById("open-settings-btn");
    const settingsModal = document.getElementById("settings-modal");

    if (headerSettingsBtn) {
      headerSettingsBtn.style.display = this.isAdmin ? "flex" : "none";
    }
    if (sidebarSettingsBtn) {
      sidebarSettingsBtn.style.display = this.isAdmin ? "flex" : "none";
    }
    if (!this.isAdmin && settingsModal) {
      settingsModal.classList.remove("open");
    }
  }

  initAuthObserver() {
    getRedirectResult(auth).catch((err) => console.error("Redirect Auth Error:", err));

    onAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      this.updateAdminVisibility(user);

      const loginBtn = document.getElementById("login-google-btn");
      const userProfile = document.getElementById("user-profile");
      const userName = document.getElementById("user-name");

      if (user) {
        if (loginBtn) loginBtn.style.display = "none";
        if (userProfile) userProfile.style.display = "flex";
        if (userName) userName.innerText = user.displayName || user.email.split("@")[0];

        const [, chats] = await Promise.all([
          this.syncUserSettings(user),
          this.loadChatSessions()
        ]);

        window.dispatchEvent(new CustomEvent("karamAuthStateChanged", {
          detail: { loggedIn: true, isAdmin: this.isAdmin, uid: user.uid, chats }
        }));
      } else {
        this.userProfileData = null;
        if (loginBtn) loginBtn.style.display = "flex";
        if (userProfile) userProfile.style.display = "none";

        window.dispatchEvent(new CustomEvent("karamAuthStateChanged", {
          detail: { loggedIn: false, isAdmin: false, chats: [] }
        }));
      }
    });
  }

  bindAuthButtons() {
    document.getElementById("login-google-btn")?.addEventListener("click", () => this.loginWithGoogle());
    document.getElementById("logout-btn")?.addEventListener("click", () => this.logoutUser());
  }

  async loginWithGoogle() {
    const isCapacitorNative =
      typeof window.Capacitor !== "undefined" &&
      window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform();

    try {
      if (isCapacitorNative && window.Capacitor.Plugins?.FirebaseAuthentication) {
        const result = await window.Capacitor.Plugins.FirebaseAuthentication.signInWithGoogle();
        const idToken = result?.credential?.idToken;
        if (!idToken) throw new Error("لم يتم استلام رمز التحقق من جوجل.");
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
        return;
      }

      const provider = new GoogleAuthProvider();
      provider.addScope("email");
      provider.addScope("profile");

      try {
        await signInWithPopup(auth, provider);
      } catch (popupErr) {
        if (
          popupErr.code === "auth/popup-blocked" ||
          popupErr.code === "auth/operation-not-supported-in-this-environment"
        ) {
          await signInWithRedirect(auth, provider);
        } else {
          throw popupErr;
        }
      }
    } catch (error) {
      alert("تعذر تسجيل الدخول: " + (error.message || error));
    }
  }

  async logoutUser() {
    try {
      if (window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.FirebaseAuthentication) {
        await window.Capacitor.Plugins.FirebaseAuthentication.signOut();
      }
      await signOut(auth);
    } catch (error) {
      console.error("Logout Error:", error);
    }
  }

  // مزامنة إعدادات الذكاء الاصطناعي ورابط Apps Script من وثيقة المستخدم
  async syncUserSettings(user) {
    try {
      const userRef = doc(db, "users", user.uid);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        const newProfile = {
          fullName: user.displayName || user.email.split("@")[0],
          email: user.email,
          createdAt: serverTimestamp()
        };
        await setDoc(userRef, newProfile);
        this.userProfileData = newProfile;
      } else {
        this.userProfileData = snap.data();
      }

      const cloudAi = this.userProfileData?.aiSettings;
      if (cloudAi) {
        const validGasUrl = resolveValidGasUrl(cloudAi.gasUrl);
        const validModel = resolveValidModel(cloudAi.model);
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
        const initialModel = resolveValidModel(localStorage.getItem("karam_ai_selected_model"));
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
      const clean = {
        gasUrl: resolveValidGasUrl(aiSettings?.gasUrl),
        model: resolveValidModel(aiSettings?.model),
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

  // حفظ المحادثة في Firestore
  async saveChatSession(session) {
    if (!this.currentUser || !session?.id) return false;
    try {
      await setDoc(doc(db, "ai_chats", session.id), {
        id: session.id,
        userId: this.currentUser.uid,
        title: session.title || "محادثة جديدة",
        messages: session.messages || [],
        updatedAtLocal: session.updatedAtLocal || new Date().toISOString(),
        updatedAt: serverTimestamp()
      }, { merge: true });
      return true;
    } catch (err) {
      console.warn("Save chat error:", err.message);
      return false;
    }
  }

  // جلب سجل محادثات المستخدم من Firestore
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
}

document.addEventListener("DOMContentLoaded", () => {
  const manager = new KaramAiFirebaseManager();

  window.KaramFirebase = {
    isLoggedIn: () => Boolean(manager.currentUser),
    isAdmin: () => Boolean(manager.isAdmin),
    getAiSettings: () => manager.userProfileData?.aiSettings || null,
    saveAiSettings: (s) => manager.saveAiSettings(s),
    saveChatSession: (c) => manager.saveChatSession(c),
    loadChatSessions: () => manager.loadChatSessions(),
    deleteChatSession: (id) => manager.deleteChatSession(id)
  };

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
});
