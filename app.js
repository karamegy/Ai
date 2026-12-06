import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-analytics.js";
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
  updateDoc,
  addDoc, 
  getDocs, 
  query, 
  where,
  limit, 
  serverTimestamp 
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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
const analytics = getAnalytics(firebaseApp);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

class KaramRadarFirebaseManager {
  constructor() {
    this.currentUser = null;
    this.userProfileData = null;
    this.activeDeviceId = localStorage.getItem('karam_active_device_id') || 'ESP32_S3_DEFAULT';
    this.sidebar = document.getElementById('sidebar');
    this.sessionsListEl = document.getElementById('firebase-sessions-list');

    this.initAuthObserver();
    this.bindEvents();
  }

  initAuthObserver() {
    getRedirectResult(auth).catch((error) => {
      console.error("Redirect Auth Error:", error);
    });

    onAuthStateChanged(auth, async (user) => {
      this.currentUser = user;
      const loginBtn = document.getElementById('login-google-btn');
      const userProfile = document.getElementById('user-profile');
      const userName = document.getElementById('user-name');

      if (user) {
        if (loginBtn) loginBtn.style.display = 'none';
        if (userProfile) userProfile.style.display = 'flex';
        if (userName) userName.innerText = user.displayName || user.email.split('@')[0];

        window.dispatchEvent(new CustomEvent('karamAuthStateChanged', {
          detail: { loggedIn: true, uid: user.uid, email: user.email }
        }));

        await this.syncClientProfileAndDevice(user);
        this.loadRecentDatasets().catch(() => {});
      } else {
        this.userProfileData = null;
        if (loginBtn) loginBtn.style.display = 'flex';
        if (userProfile) userProfile.style.display = 'none';

        window.dispatchEvent(new CustomEvent('karamAuthStateChanged', {
          detail: { loggedIn: false }
        }));
      }
    });
  }

  // التحقق من ملف العميل في users/{uid} وجلب بيانات شريحته ومعايرتها وإعدادات الذكاء الاصطناعي
  async syncClientProfileAndDevice(user) {
    try {
      const userRef = doc(db, "users", user.uid);
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        // إنشاء ملف مبدئي للعميل الجديد بانتظار التفعيل وربط الشريحة من الأدمن
        const newProfile = {
          fullName: user.displayName || user.email.split('@')[0],
          email: user.email,
          role: "client",
          isActive: false,
          assignedDevices: [],
          createdAt: serverTimestamp()
        };
        await setDoc(userRef, newProfile);
        this.userProfileData = newProfile;
      } else {
        this.userProfileData = userSnap.data();
      }

      // مزامنة إعدادات الذكاء الاصطناعي من حساب المستخدم في Firestore
      await this.applyOrBootstrapAiSettings();

      // جلب أول شريحة مربوطة بحساب العميل (إن وجدت)
      const devices = this.userProfileData?.assignedDevices || [];
      if (devices.length > 0) {
        this.activeDeviceId = devices[0];
        localStorage.setItem('karam_active_device_id', this.activeDeviceId);

        const devSnap = await getDoc(doc(db, "devices", this.activeDeviceId));
        if (devSnap.exists()) {
          const devData = devSnap.data();
          if (devData.calibration?.isCalibrated) {
            localStorage.setItem('karam_room_calibration', JSON.stringify(devData.calibration));
            window.dispatchEvent(new CustomEvent('karamCalibrationUpdated', { detail: devData.calibration }));
          }
        }
      }
    } catch (err) {
      console.warn("تعذر مزامنة ملف العميل أو الشريحة:", err.message);
    }
  }

  // تطبيق إعدادات الذكاء الاصطناعي السحابية على الواجهة أو رفع الإعدادات المحلية لأول مرة
  async applyOrBootstrapAiSettings() {
    const cloudAi = this.userProfileData?.aiSettings;

    if (cloudAi && (cloudAi.gasUrl || cloudAi.model || cloudAi.systemPrompt)) {
      const normalizedAi = {
        gasUrl: (cloudAi.gasUrl || '').trim(),
        model: (cloudAi.model || 'gemini-2.0-flash').trim(),
        systemPrompt: (cloudAi.systemPrompt || '').trim(),
        updatedAt: cloudAi.updatedAt || new Date().toISOString()
      };

      if (normalizedAi.gasUrl) {
        localStorage.setItem('karam_ai_gas_endpoint', normalizedAi.gasUrl);
      }
      if (normalizedAi.model) {
        localStorage.setItem('karam_ai_selected_model', normalizedAi.model);
      }
      localStorage.setItem('karam_ai_system_prompt', normalizedAi.systemPrompt);

      window.dispatchEvent(new CustomEvent('karamAiSettingsUpdated', {
        detail: { aiSettings: normalizedAi, source: 'firestore' }
      }));
    } else {
      // في حال وجود إعدادات محلية قبل تسجيل الدخول، يتم نسخها تلقائياً إلى حساب المستخدم في Firestore
      const localGasUrl = (localStorage.getItem('karam_ai_gas_endpoint') || '').trim();
      const localModel = (localStorage.getItem('karam_ai_selected_model') || 'gemini-2.0-flash').trim();
      const localPrompt = (localStorage.getItem('karam_ai_system_prompt') || '').trim();

      if (localGasUrl || localPrompt) {
        await this.saveAiSettings({
          gasUrl: localGasUrl,
          model: localModel,
          systemPrompt: localPrompt
        });
      }
    }
  }

  // حفظ ومزامنة إعدادات الذكاء الاصطناعي في وثيقة المستخدم users/{uid}
  async saveAiSettings(aiSettings) {
    if (!this.currentUser) return false;
    try {
      const cleanSettings = {
        gasUrl: (aiSettings?.gasUrl || '').trim(),
        model: (aiSettings?.model || 'gemini-2.0-flash').trim(),
        systemPrompt: (aiSettings?.systemPrompt || '').trim(),
        updatedAt: new Date().toISOString()
      };

      const userRef = doc(db, "users", this.currentUser.uid);
      await setDoc(userRef, {
        aiSettings: cleanSettings
      }, { merge: true });

      if (!this.userProfileData) this.userProfileData = {};
      this.userProfileData.aiSettings = cleanSettings;
      return true;
    } catch (err) {
      console.warn("تعذر حفظ إعدادات الذكاء الاصطناعي في Firestore:", err.message);
      return false;
    }
  }

  // إعادة جلب إعدادات الذكاء الاصطناعي من Firestore وتحديث التطبيق
  async refreshAiSettings() {
    if (!this.currentUser) return null;
    try {
      const userSnap = await getDoc(doc(db, "users", this.currentUser.uid));
      if (userSnap.exists()) {
        this.userProfileData = userSnap.data();
        await this.applyOrBootstrapAiSettings();
        return this.userProfileData?.aiSettings || null;
      }
      return null;
    } catch (err) {
      console.warn("تعذر تحديث إعدادات الذكاء الاصطناعي من Firestore:", err.message);
      return null;
    }
  }

  bindEvents() {
    document.getElementById('toggle-sidebar')?.addEventListener('click', () => {
      this.sidebar?.classList.toggle('open');
    });

    document.getElementById('toggle-sidebar-close')?.addEventListener('click', () => {
      this.sidebar?.classList.remove('open');
    });

    document.getElementById('login-google-btn')?.addEventListener('click', () => this.loginWithGoogle());
    document.getElementById('logout-btn')?.addEventListener('click', () => this.logoutUser());
    document.getElementById('refresh-fb-sessions-btn')?.addEventListener('click', () => this.loadRecentDatasets());
  }

  async loginWithGoogle() {
    const isCapacitorNative =
      typeof window.Capacitor !== 'undefined' &&
      window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform();

    try {
      if (isCapacitorNative && window.Capacitor.Plugins?.FirebaseAuthentication) {
        const result = await window.Capacitor.Plugins.FirebaseAuthentication.signInWithGoogle();
        const idToken = result?.credential?.idToken;
        if (!idToken) throw new Error('لم يتم استلام رمز التحقق من جوجل.');
        const credential = GoogleAuthProvider.credential(idToken);
        await signInWithCredential(auth, credential);
        return;
      }

      const provider = new GoogleAuthProvider();
      provider.addScope('email');
      provider.addScope('profile');

      try {
        await signInWithPopup(auth, provider);
      } catch (popupErr) {
        if (
          popupErr.code === 'auth/popup-blocked' ||
          popupErr.code === 'auth/operation-not-supported-in-this-environment'
        ) {
          await signInWithRedirect(auth, provider);
        } else {
          throw popupErr;
        }
      }
    } catch (error) {
      console.error("Auth Error:", error);
      alert('تعذر تسجيل الدخول: ' + (error.message || error));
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

  // 1. رفع ملفات التدريب الكاملة (CSV Dataset) مع ربطها بحساب المستخدم
  async uploadCsiDataset(datasetPayload) {
    if (!this.currentUser) {
      throw new Error("يجب تسجيل الدخول أولاً لرفع البيانات إلى السحابة.");
    }

    const {
      fileName,
      label,
      labelArabic,
      packetCount,
      subcarrierCount,
      durationSec,
      avgMotionScore,
      maxMotionScore,
      avgRssi,
      csvContent
    } = datasetPayload;

    const MAX_CHUNK_CHARS = 750000;
    const isChunked = csvContent.length > MAX_CHUNK_CHARS;
    const primaryCsv = isChunked ? csvContent.slice(0, MAX_CHUNK_CHARS) : csvContent;

    const docRef = await addDoc(collection(db, "csi_datasets"), {
      fileName,
      label,
      labelArabic,
      packetCount,
      subcarrierCount,
      durationSec,
      avgMotionScore,
      maxMotionScore,
      avgRssi,
      csvContent: primaryCsv,
      truncated: isChunked,
      userId: this.currentUser.uid,
      userEmail: this.currentUser.email,
      deviceId: this.activeDeviceId,
      createdAt: serverTimestamp(),
      createdAtLocal: new Date().toISOString()
    });

    this.loadRecentDatasets().catch(() => {});
    return docRef.id;
  }

  // 2. حفظ بصمة معايرة المكان الفارغ في وثيقة الشريحة devices/{deviceId}
  async saveDeviceCalibration(calibrationData) {
    if (!this.currentUser) return false;
    try {
      const devRef = doc(db, "devices", this.activeDeviceId);
      await setDoc(devRef, {
        deviceId: this.activeDeviceId,
        ownerId: this.currentUser.uid,
        calibration: calibrationData,
        lastSeen: new Date().toISOString()
      }, { merge: true });
      return true;
    } catch (err) {
      console.warn("تم حفظ المعايرة محلياً وتعذر رفعها للسحابة:", err.message);
      return false;
    }
  }

  // 3. تسجيل تنبيه حركة خفيف عند بداية الحركة (State Transition)
  async startMotionEvent({ peakScore, rssi }) {
    if (!this.currentUser) return null;
    try {
      const eventRef = await addDoc(collection(db, "events"), {
        ownerId: this.currentUser.uid,
        deviceId: this.activeDeviceId,
        type: "motion",
        peakScore,
        durationSec: 0,
        rssi,
        acknowledged: false,
        timestamp: Date.now()
      });
      return eventRef.id;
    } catch (err) {
      console.warn("تعذر إرسال تنبيه الحركة لـ Firestore:", err.message);
      return null;
    }
  }

  // 4. تحديث مدة الحركة وأعلى شدة عند انتهائها
  async endMotionEvent(eventId, durationSec, peakScore) {
    if (!this.currentUser || !eventId) return;
    try {
      await updateDoc(doc(db, "events", eventId), {
        durationSec: Number(durationSec.toFixed(1)),
        peakScore
      });
    } catch (err) {
      console.warn("تعذر تحديث نهاية التنبيه:", err.message);
    }
  }

  // 5. جلب آخر 15 جلسة خاصة بالمستخدم الحالي فقط (عزل العملاء)
  async loadRecentDatasets() {
    if (!this.sessionsListEl) return;
    if (!this.currentUser) {
      this.sessionsListEl.innerHTML = '<li class="empty-list-hint">سجّل الدخول لعرض جلساتك</li>';
      return;
    }

    this.sessionsListEl.innerHTML = '<li class="empty-list-hint">جاري التحميل من Firebase...</li>';

    try {
      const q = query(
        collection(db, "csi_datasets"),
        where("userId", "==", this.currentUser.uid),
        limit(30)
      );
      const snapshot = await getDocs(q);

      if (snapshot.empty) {
        this.sessionsListEl.innerHTML = '<li class="empty-list-hint">لا توجد جلسات مرفوعة بعد</li>';
        return;
      }

      // ترتيب تنازلي حسب الوقت محلياً لتفادي الحاجة لـ Composite Index
      const docs = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtLocal || '').localeCompare(a.createdAtLocal || ''))
        .slice(0, 15);

      this.sessionsListEl.innerHTML = '';
      docs.forEach((data) => {
        const li = document.createElement('li');
        li.className = 'fb-session-item';

        const dateStr = data.createdAtLocal
          ? new Date(data.createdAtLocal).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : '';

        li.innerHTML = `
          <div class="fb-session-top">
            <span>${data.labelArabic || data.label}</span>
            <span>${data.packetCount || 0} حزمة</span>
          </div>
          <div class="fb-session-meta">الحركة: ${data.avgMotionScore ?? 0}% • ${dateStr}</div>
          <button type="button" class="fb-session-dl-btn">
            <i class="fa-solid fa-download"></i> تنزيل CSV للهاتف
          </button>
        `;

        li.querySelector('.fb-session-dl-btn')?.addEventListener('click', () => {
          if (window.downloadCsiCsvDirect && data.csvContent) {
            window.downloadCsiCsvDirect(data.csvContent, data.fileName || `Karam_CSI_${data.id}.csv`);
          }
        });

        this.sessionsListEl.appendChild(li);
      });
    } catch (err) {
      console.error("Firestore Load Error:", err);
      this.sessionsListEl.innerHTML = `<li class="empty-list-hint">تعذر الجلب: ${err.message}</li>`;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const radarFirebase = new KaramRadarFirebaseManager();

  window.KaramFirebase = {
    uploadCsiDataset: (payload) => radarFirebase.uploadCsiDataset(payload),
    loadRecentDatasets: () => radarFirebase.loadRecentDatasets(),
    saveDeviceCalibration: (calData) => radarFirebase.saveDeviceCalibration(calData),
    startMotionEvent: (evt) => radarFirebase.startMotionEvent(evt),
    endMotionEvent: (id, dur, peak) => radarFirebase.endMotionEvent(id, dur, peak),
    saveAiSettings: (settings) => radarFirebase.saveAiSettings(settings),
    refreshAiSettings: () => radarFirebase.refreshAiSettings(),
    getAiSettings: () => radarFirebase.userProfileData?.aiSettings || null,
    isLoggedIn: () => Boolean(radarFirebase.currentUser)
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js')
      .then((reg) => console.log('Service Worker Registered:', reg.scope))
      .catch((err) => console.error('Service Worker Error:', err));
  }
});
