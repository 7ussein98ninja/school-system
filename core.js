import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  updatePassword,
  onAuthStateChanged,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  arrayRemove
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ================== 1. إعدادات Firebase الخاصة بمشروعك ==================
export const firebaseConfig = {
  apiKey: "AIzaSyDkE03f7InmwL3gSFx5WHYm5nYVeDxiiRE",
  authDomain: "school-system-57e8f.firebaseapp.com",
  projectId: "school-system-57e8f",
  storageBucket: "school-system-57e8f.firebasestorage.app",
  messagingSenderId: "996466185841",
  appId: "1:996466185841:web:0f68f2c8f8c7f847fd2dd0"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// تطبيق ثانوي لإنشاء حسابات المعلمين وأولياء الأمور دون تسجيل خروج المدير
const secondaryApp = initializeApp(firebaseConfig, "SecondaryAuthApp");
export const secondaryAuth = getAuth(secondaryApp);

// إعادة تصدير دوال Firebase لتستخدمها باقي الملفات بسهولة
export {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  updatePassword,
  fbSignOut,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  arrayRemove
};

// ================== 2. الحالة المشتركة للتطبيق ==================
export const state = {
  user: null,
  profile: null,
  school: {
    name: "منصة المدرسة",
    logoUrl: "",
    cloudName: "",
    uploadPreset: "",
    lastCleanup: null
  },
  classes: [],
  teachers: [],
  parents: [],
  students: [],
  announcements: [],
  activeClassId: null,
  activeClassStudents: [],
  activePosts: [],
  activeGrades: [],
  activeBadges: [],
  activeSchedules: [],
  activeAttendanceMap: {},
  isAdminPreviewMode: false,
  pendingLogoData: undefined // undefined = لا تغيير، "" = حذف، string = صورة جديدة
};

// ================== 3. دوال مساعدة سريعة ==================
export const $ = (id) => document.getElementById(id);

export function esc(str = "") {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// تطبيع النص العربي للبحث الدقيق (توحيد الألف والهاء والياء وإزالة التشكيل)
export function normSearch(str = "") {
  return String(str ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export function toast(msg, type = "ok") {
  const box = $("toastContainer");
  if (!box) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${type === "err" ? "⚠️" : "✅"}</span><span>${esc(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-8px)";
    el.style.transition = "0.25s";
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

export function showAlert(el, msg, type = "err") {
  if (!el) return;
  el.className = `alert alert-${type}`;
  el.textContent = msg;
  el.classList.remove("hidden");
}

export function hideAlert(el) {
  if (!el) return;
  el.classList.add("hidden");
}

export function toEmail(rawLogin = "") {
  const clean = String(rawLogin).trim().toLowerCase().replace(/\s+/g, "");
  if (!clean) return "";
  if (clean.includes("@")) return clean;
  // تحويل الأرقام العربية إلى إنكليزية
  const en = clean.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  return `${en}@school.local`;
}

export function cleanLoginDisplay(emailOrLogin = "") {
  return String(emailOrLogin || "").replace(/@school\.local$/i, "");
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatDateTime(ts) {
  if (!ts) return "";
  const d = ts?.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("ar-IQ", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatMoney(n) {
  const num = Number(n || 0);
  return num.toLocaleString("en-US");
}

export function toWhatsAppUrl(phone = "", text = "") {
  const en = String(phone || "")
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/\D/g, "");
  if (!en || en.length < 7) return "";
  let intl = en;
  if (en.startsWith("07") && en.length === 11) intl = "964" + en.slice(1);
  else if (en.startsWith("00")) intl = en.slice(2);
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${intl}${q}`;
}

export function openLightbox(src) {
  if (!src) return;
  $("lightboxImg").src = src;
  $("lightbox").classList.remove("hidden");
}

// ================== 4. إنشاء حساب دخول فعلي (Auth) ==================
export async function createAuthAccount(login, password) {
  const email = toEmail(login);
  if (!email) throw new Error("يرجى كتابة اسم دخول أو رقم هاتف صالح");
  if (!password || String(password).length < 6) {
    throw new Error("كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل");
  }
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, String(password));
  const uid = cred.user.uid;
  await fbSignOut(secondaryAuth);
  return { uid, email };
}

export function translateAuthError(err) {
  const code = err?.code || "";
  if (code.includes("email-already-in-use")) return "اسم الدخول أو رقم الهاتف مستخدم مسبقاً بحساب آخر";
  if (code.includes("weak-password")) return "كلمة المرور ضعيفة (يجب أن تكون 6 أحرف فأكثر)";
  if (code.includes("invalid-email")) return "صيغة اسم الدخول أو الرقم غير صالحة";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) {
    return "اسم الحساب أو كلمة المرور غير صحيحة";
  }
  if (code.includes("too-many-requests")) return "تم تجاوز محاولات الدخول، انتظر قليلاً ثم أعد المحاولة";
  return err?.message || "حدث خطأ غير متوقع";
}

// ================== 5. ضغط الصور ورفع الملفات الذكي ==================
export function compressImageToDataUrl(file, maxW = 920, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxW) {
          height = Math.round((height * maxW) / width);
          width = maxW;
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(mime, quality));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaSmart(file, isImage = true) {
  if (!file) return { url: "", name: "" };
  const cloudName = (state.school.cloudName || "").trim();
  const uploadPreset = (state.school.uploadPreset || "").trim();

  // إذا كان Cloudinary مضبوطاً نرفع عليه مباشرة
  if (cloudName && uploadPreset) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", uploadPreset);
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`;
    const res = await fetch(endpoint, { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok || !data.secure_url) {
      throw new Error(data?.error?.message || "فشل رفع الملف على Cloudinary");
    }
    return { url: data.secure_url, name: file.name };
  }

  // بديل مجاني مدمج للصور: ضغط وحفظ مباشر داخل قاعدة البيانات
  if (isImage) {
    const dataUrl = await compressImageToDataUrl(file, 880, 0.74);
    if (dataUrl.length > 850000) {
      const smaller = await compressImageToDataUrl(file, 640, 0.62);
      return { url: smaller, name: file.name };
    }
    return { url: dataUrl, name: file.name };
  }

  // بديل للملفات الصغيرة (< 450KB) بدون Cloudinary
  if (file.size > 450 * 1024) {
    throw new Error("حجم الملف أكبر من 450KB؛ لرفع ملفات كبيرة أضف إعدادات Cloudinary في الرئيسية");
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("تعذر قراءة الملف"));
    r.readAsDataURL(file);
  });
  return { url: dataUrl, name: file.name };
}

// ================== 6. الثيم الليلي / النهاري ==================
export function initTheme() {
  const saved = localStorage.getItem("school_theme") || "light";
  applyTheme(saved);
  $("themeToggleBtn")?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    applyTheme(cur === "dark" ? "light" : "dark");
  });
}

export function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("school_theme", theme);
  const btn = $("themeToggleBtn");
  if (btn) btn.textContent = theme === "dark" ? "☀️ نهاري" : "🌙 ليلي";
}

// ================== 7. هوية المدرسة (الاسم والشعار) ==================
function renderLogoBox(el, logoUrl) {
  if (!el) return;
  if (logoUrl) {
    el.classList.add("has-img");
    el.innerHTML = `<img src="${esc(logoUrl)}" alt="شعار المدرسة" />`;
  } else {
    el.classList.remove("has-img");
    el.textContent = "🎓";
  }
}

export function applyBranding(settings = state.school) {
  const name = (settings?.name || "منصة المدرسة").trim() || "منصة المدرسة";
  const logoUrl = settings?.logoUrl || "";
  document.title = name;

  if ($("loginSchoolTitle")) $("loginSchoolTitle").textContent = name;
  if ($("headerSchoolName")) $("headerSchoolName").textContent = name;
  if ($("settingsNamePreview")) $("settingsNamePreview").textContent = name;
  if ($("modalNamePreview")) $("modalNamePreview").textContent = name;

  renderLogoBox($("loginLogoBox"), logoUrl);
  renderLogoBox($("headerLogoFrame"), logoUrl);
  renderLogoBox($("settingsLogoPreview"), logoUrl);
  renderLogoBox($("modalLogoPreview"), logoUrl);

  if ($("setSchoolName")) $("setSchoolName").value = name;
  if ($("modalSchoolNameInput")) $("modalSchoolNameInput").value = name;
  if ($("setCloudName")) $("setCloudName").value = settings?.cloudName || "";
  if ($("setUploadPreset")) $("setUploadPreset").value = settings?.uploadPreset || "";

  $("removeLogoBtn")?.classList.toggle("hidden", !logoUrl);
  $("modalRemoveLogoBtn")?.classList.toggle("hidden", !logoUrl);

  if ($("lastCleanupDisplay")) {
    $("lastCleanupDisplay").textContent = settings?.lastCleanup
      ? `آخر تنظيف: ${formatDateTime(settings.lastCleanup)}`
      : "";
  }
}

export async function loadSchoolSettings() {
  try {
    const snap = await getDoc(doc(db, "settings", "school"));
    if (snap.exists()) {
      state.school = { ...state.school, ...snap.data() };
    }
  } catch (e) {
    console.warn("Settings load skipped:", e.message);
  }
  applyBranding(state.school);
}

// ================== 8. التبليغات العامة ==================
export function renderGlobalAnnouncements(list = state.announcements) {
  const box = $("globalAnnouncementsBox");
  if (!box) return;
  if (!list.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");
  box.innerHTML = `
    <h4>📣 تبليغات الإدارة العامة</h4>
    ${list
      .slice(0, 5)
      .map(
        (a) => `
      <div class="announce-item">
        <div>${esc(a.text)}</div>
        <div class="post-time">${formatDateTime(a.createdAt)}</div>
      </div>`
      )
      .join("")}
  `;
}

// ================== 9. نافذة تعديل الشعار السريع وإعدادات الهوية ==================
export function bindBrandingControls() {
  let modalPendingLogo = undefined;

  const handleFilePreview = async (file, previewEl, removeBtn, onReady) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 420, 0.85);
      renderLogoBox(previewEl, dataUrl);
      removeBtn?.classList.remove("hidden");
      onReady(dataUrl);
    } catch (e) {
      toast(e.message, "err");
    }
  };

  // من داخل لوحة المدير (تبويب الرئيسية)
  $("setSchoolLogoFile")?.addEventListener("change", (e) => {
    handleFilePreview(
      e.target.files[0],
      $("settingsLogoPreview"),
      $("removeLogoBtn"),
      (url) => { state.pendingLogoData = url; }
    );
  });

  $("removeLogoBtn")?.addEventListener("click", () => {
    state.pendingLogoData = "";
    renderLogoBox($("settingsLogoPreview"), "");
    $("removeLogoBtn").classList.add("hidden");
    if ($("setSchoolLogoFile")) $("setSchoolLogoFile").value = "";
  });

  $("schoolSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("saveSettingsBtn");
    btn.disabled = true;
    try {
      const payload = {
        name: ($("setSchoolName").value || "").trim() || "منصة المدرسة",
        cloudName: ($("setCloudName").value || "").trim(),
        uploadPreset: ($("setUploadPreset").value || "").trim(),
        logoUrl: state.pendingLogoData !== undefined ? state.pendingLogoData : (state.school.logoUrl || ""),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "settings", "school"), payload, { merge: true });
      state.school = { ...state.school, ...payload };
      state.pendingLogoData = undefined;
      applyBranding(state.school);
      toast("تم حفظ إعدادات وهوية المدرسة بنجاح");
    } catch (err) {
      toast("فشل الحفظ: " + err.message, "err");
    } finally {
      btn.disabled = false;
    }
  });

  // نافذة التعديل السريع من الشريط العلوي
  $("quickBrandEditBtn")?.addEventListener("click", () => {
    modalPendingLogo = undefined;
    applyBranding(state.school);
    $("brandModal").classList.remove("hidden");
  });

  $("closeBrandModalBtn")?.addEventListener("click", () => {
    $("brandModal").classList.add("hidden");
  });

  $("modalLogoFileInput")?.addEventListener("change", (e) => {
    handleFilePreview(
      e.target.files[0],
      $("modalLogoPreview"),
      $("modalRemoveLogoBtn"),
      (url) => { modalPendingLogo = url; }
    );
  });

  $("modalRemoveLogoBtn")?.addEventListener("click", () => {
    modalPendingLogo = "";
    renderLogoBox($("modalLogoPreview"), "");
    $("modalRemoveLogoBtn").classList.add("hidden");
    if ($("modalLogoFileInput")) $("modalLogoFileInput").value = "";
  });

  $("brandModalForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("saveBrandModalBtn");
    btn.disabled = true;
    try {
      const payload = {
        name: ($("modalSchoolNameInput").value || "").trim() || "منصة المدرسة",
        logoUrl: modalPendingLogo !== undefined ? modalPendingLogo : (state.school.logoUrl || ""),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "settings", "school"), payload, { merge: true });
      state.school = { ...state.school, ...payload };
      applyBranding(state.school);
      $("brandModal").classList.add("hidden");
      toast("تم تحديث شعار واسم المدرسة");
    } catch (err) {
      toast("فشل الحفظ: " + err.message, "err");
    } finally {
      btn.disabled = false;
    }
  });
}
