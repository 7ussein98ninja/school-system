import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updatePassword,
  signOut as fbSignOut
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
  onSnapshot,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ================== 1. إعدادات Firebase ==================
const firebaseConfig = {
  apiKey: "AIzaSyDkE03f7InmwL3gSFx5WHYm5nYVeDxiiRE",
  authDomain: "school-system-57e8f.firebaseapp.com",
  projectId: "school-system-57e8f",
  storageBucket: "school-system-57e8f.firebasestorage.app",
  messagingSenderId: "996466185841",
  appId: "1:996466185841:web:0f68f2c8f8c7f847fd2dd0"
};

export const SUPER_ADMIN_EMAIL = "7ussein9819ninja@gmail.com";

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

function getSecondaryAuth() {
  const secApp =
    getApps().find((a) => a.name === "SecondaryAuthApp") ||
    initializeApp(firebaseConfig, "SecondaryAuthApp");
  return getAuth(secApp);
}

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
  onSnapshot,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  increment
};

// ================== 2. الحالة العامة للتطبيق ==================
export const DEFAULT_SCHOOL = {
  name: "منصة المدرسة الذكية",
  logoUrl: "",
  cloudName: "",
  uploadPreset: "",
  isFrozen: false,
  subscriptionEnd: ""
};

export const state = {
  user: null,
  profile: null,
  isSuperAdmin: false,
  activeSchoolId: "",
  schools: [],
  schoolAdmins: [],
  school: { ...DEFAULT_SCHOOL },
  pendingLogoData: undefined,
  isAdminPreviewMode: false,
  classes: [],
  teachers: [],
  parents: [],
  students: [],
  announcements: [],
  activeClassId: null,
  activeClassStudents: [],
  activePosts: [],
  activeAttendanceMap: {},
  activeGrades: [],
  activeBadges: [],
  activeSchedules: [],
  unreadByChat: {}
};

// ================== 3. أدوات مساعدة عامة ==================
export const $ = (id) => document.getElementById(id);

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normSearch(str) {
  return String(str ?? "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[\u064B-\u065F]/g, "")
    .trim();
}

export function toast(message, type = "ok") {
  const container = $("toastContainer");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type === "err" ? "toast-err" : "toast-ok"}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-8px)";
    setTimeout(() => el.remove(), 250);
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
  el.textContent = "";
}

export function toEmail(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s.includes("@")) return s;
  return `${s.replace(/\s+/g, "")}@school.local`;
}

export function cleanLoginDisplay(email) {
  return String(email || "").replace(/@school\.local$/i, "");
}

export function todayISO() {
  const d = new Date();
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d - tzOffset).toISOString().slice(0, 10);
}

export function formatDateTime(ts) {
  if (!ts) return "";
  const d = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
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
  return Number.isFinite(num) ? num.toLocaleString("en-US") : "0";
}

export function toWhatsAppUrl(phone, text = "") {
  const digits = String(phone || "").replace(/[^\d+]/g, "");
  if (!digits || digits.length < 7) return "";
  let intl = digits.replace(/^\+/, "");
  if (intl.startsWith("00")) intl = intl.slice(2);
  else if (intl.startsWith("07") && intl.length === 11) intl = "964" + intl.slice(1);
  else if (intl.startsWith("7") && intl.length === 10) intl = "964" + intl;
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${intl}${q}`;
}

export function buildCredentialsMessage({ roleLabel, name, login, password, schoolNameOverride = "" }) {
  const schoolName = schoolNameOverride || state.school?.name || "منصة المدرسة الذكية";
  const siteUrl = window.location.origin + window.location.pathname;
  return [
    `السلام عليكم ورحمة الله وبركاته`,
    `أهلاً بكم في ${schoolName} 🎓`,
    `تم تفعيل حسابكم بصلاحية (${roleLabel}) للاسم: ${name}`,
    `رابط المنصة: ${siteUrl}`,
    `اسم الحساب / رقم الهاتف: ${login}`,
    `كلمة المرور: ${password}`,
    `يمكنكم تغيير كلمة المرور بعد الدخول من الشريط العلوي.`
  ].join("\n");
}

export function openLightbox(url) {
  if (!url) return;
  const lb = $("lightbox");
  const img = $("lightboxImg");
  if (!lb || !img) return;
  img.src = url;
  lb.classList.remove("hidden");
}

// ================== 4. إنشاء الحسابات وترجمة الأخطاء ==================
export async function createAuthAccount(rawLogin, password) {
  const email = toEmail(rawLogin);
  if (!email) throw new Error("أدخل اسم حساب أو رقم هاتف صالح");
  if (!password || password.length < 6) {
    throw new Error("كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل");
  }
  const secAuth = getSecondaryAuth();
  const cred = await createUserWithEmailAndPassword(secAuth, email, password);
  const uid = cred.user.uid;
  try {
    await fbSignOut(secAuth);
  } catch (_) {}
  return { uid, email };
}

export function translateAuthError(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "اسم الحساب أو كلمة المرور غير صحيحة",
    "auth/user-not-found": "الحساب غير موجود",
    "auth/wrong-password": "كلمة المرور غير صحيحة",
    "auth/email-already-in-use": "رقم الهاتف أو البريد مسجّل مسبقاً لحساب آخر",
    "auth/weak-password": "كلمة المرور ضعيفة (يجب أن تكون 6 أحرف فأكثر)",
    "auth/invalid-email": "صيغة الحساب أو البريد غير صحيحة",
    "auth/too-many-requests": "محاولات كثيرة متكررة، انتظر قليلاً ثم حاول مجدداً",
    "auth/network-request-failed": "تعذر الاتصال بالإنترنت",
    "permission-denied": "لا تملك صلاحية لهذا الإجراء أو أن اشتراك المدرسة مجمّد"
  };
  return map[code] || err?.message || "حدث خطأ غير متوقع";
}

// ================== 5. ضغط ورفع الصور والملفات ==================
export function compressImageToDataUrl(file, maxDim = 900, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة الملف"));
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaSmart(file, isImage = true) {
  if (!file) return { url: "", name: "" };
  const cloudName = (state.school?.cloudName || "").trim();
  const uploadPreset = (state.school?.uploadPreset || "").trim();

  if (cloudName && uploadPreset) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("upload_preset", uploadPreset);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
      method: "POST",
      body: fd
    });
    const data = await res.json();
    if (!res.ok || !data.secure_url) {
      throw new Error(data.error?.message || "فشل رفع الملف إلى Cloudinary");
    }
    return { url: data.secure_url, name: file.name };
  }

  if (isImage) {
    const dataUrl = await compressImageToDataUrl(file, 900, 0.78);
    return { url: dataUrl, name: file.name };
  }

  if (file.size > 450 * 1024) {
    throw new Error("حجم الملف أكبر من 450 كيلوبايت؛ أضف إعدادات Cloudinary المجانية من تبويب الرئيسية لرفع ملفات كبيرة.");
  }
  const dataUrl = await fileToDataUrl(file);
  return { url: dataUrl, name: file.name };
}

// ================== 6. توليد وتحميل وصل القبض كصورة PNG ==================
export function downloadReceiptImage({
  studentName = "",
  className = "",
  parentName = "",
  totalFee = 0,
  paidFee = 0,
  remainingFee = 0,
  paymentAmount = null,
  paymentDate = todayISO(),
  receiptNo = "",
  receiver = "الإدارة",
  note = ""
} = {}) {
  const W = 860;
  const H = 640;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0f766e";
  ctx.fillRect(0, 0, W, 118);

  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 30px Cairo, sans-serif";
  ctx.fillText(state.school?.name || "منصة المدرسة الذكية", W - 36, 54);
  ctx.font = "600 18px Cairo, sans-serif";
  ctx.fillStyle = "#ccfbf1";
  ctx.fillText(paymentAmount ? "وصل قبض قسط دراسي" : "كشف خلاصة الأقساط الدراسية", W - 36, 90);

  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 16px Cairo, sans-serif";
  ctx.fillText(`التاريخ: ${paymentDate}`, 36, 52);
  if (receiptNo) ctx.fillText(`رقم الوصل: ${receiptNo}`, 36, 84);

  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 138, W - 48, H - 162);

  const rows = [
    ["اسم الطالب", studentName],
    ["الصف / الشعبة", className || "—"],
    ["ولي الأمر", parentName || "—"],
    ...(paymentAmount ? [["مبلغ هذه الدفعة", `${formatMoney(paymentAmount)} دينار`]] : []),
    ["القسط الكلي", `${formatMoney(totalFee)} دينار`],
    ["إجمالي المبلغ الواصل", `${formatMoney(paidFee)} دينار`],
    ["المبلغ المتبقي", `${formatMoney(remainingFee)} دينار`],
    ["المستلم / المحاسب", receiver || "الإدارة"]
  ];

  let y = 185;
  rows.forEach(([lbl, val], i) => {
    if (i % 2 === 0) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(36, y - 28, W - 72, 42);
    }
    ctx.textAlign = "right";
    ctx.fillStyle = "#475569";
    ctx.font = "bold 18px Cairo, sans-serif";
    ctx.fillText(lbl, W - 52, y);

    ctx.textAlign = "left";
    ctx.fillStyle = lbl === "المبلغ المتبقي" && remainingFee > 0 ? "#dc2626" : "#0f172a";
    ctx.font = "bold 19px Cairo, sans-serif";
    ctx.fillText(String(val), 52, y);
    y += 46;
  });

  if (note) {
    ctx.textAlign = "right";
    ctx.fillStyle = "#0f766e";
    ctx.font = "600 16px Cairo, sans-serif";
    ctx.fillText(`ملاحظة: ${note}`, W - 52, Math.min(y + 18, H - 44));
  }

  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `وصل_${studentName || "طالب"}_${paymentDate}.png`;
  a.click();
  toast("تم حفظ صورة الوصل بنجاح");
}

// ================== 7. الوضع الليلي والهوية البصرية ==================
export function initTheme() {
  const saved = localStorage.getItem("school_theme") || "light";
  document.documentElement.setAttribute("data-theme", saved);
  updateThemeBtn(saved);

  $("themeToggleBtn")?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("school_theme", next);
    updateThemeBtn(next);
  });
}

function updateThemeBtn(theme) {
  const btn = $("themeToggleBtn");
  if (btn) btn.textContent = theme === "dark" ? "☀️ نهاري" : "🌙 ليلي";
}

export function renderLogoBox(el, logoUrl) {
  if (!el) return;
  if (logoUrl) {
    el.innerHTML = `<img src="${esc(logoUrl)}" alt="شعار المدرسة" style="width:100%; height:100%; object-fit:cover; border-radius:inherit;" />`;
  } else {
    el.textContent = "🎓";
  }
}

export function applyBranding(school = DEFAULT_SCHOOL) {
  const name = school?.name || DEFAULT_SCHOOL.name;
  const logoUrl = school?.logoUrl || "";

  document.title = name;
  if ($("loginSchoolTitle")) $("loginSchoolTitle").textContent = name;
  if ($("headerSchoolName")) $("headerSchoolName").textContent = name;
  if ($("settingsNamePreview")) $("settingsNamePreview").textContent = name;
  if ($("setSchoolName")) $("setSchoolName").value = name;
  if ($("setCloudName")) $("setCloudName").value = school?.cloudName || "";
  if ($("setUploadPreset")) $("setUploadPreset").value = school?.uploadPreset || "";

  renderLogoBox($("loginLogoBox"), logoUrl);
  renderLogoBox($("headerLogoFrame"), logoUrl);
  renderLogoBox($("settingsLogoPreview"), logoUrl);
  $("removeLogoBtn")?.classList.toggle("hidden", !logoUrl);

  if ($("lastCleanupDisplay")) {
    $("lastCleanupDisplay").textContent = school?.lastCleanup
      ? `آخر تنظيف: ${formatDateTime(school.lastCleanup)}`
      : "";
  }
}

export async function loadSchoolSettings(schoolId = null) {
  const sid = schoolId || state.activeSchoolId || "";
  if (!sid) {
    state.school = { ...DEFAULT_SCHOOL };
    applyBranding(state.school);
    return state.school;
  }

  try {
    const snap = await getDoc(doc(db, "schools", sid));
    if (snap.exists()) {
      state.school = { ...DEFAULT_SCHOOL, id: snap.id, ...snap.data() };
    } else {
      state.school = { ...DEFAULT_SCHOOL, id: sid };
    }
    applyBranding(state.school);
    return state.school;
  } catch (_) {
    state.school = { ...DEFAULT_SCHOOL, id: sid };
    applyBranding(state.school);
    return state.school;
  }
}

// ================== 8. شريط التبليغات العامة ==================
export function renderGlobalAnnouncements(list = []) {
  const box = $("globalAnnouncementsBox");
  if (!box) return;
  if (!list.length) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  const latest = list.slice(0, 3);
  box.innerHTML = latest
    .map(
      (a) => `
      <div class="announce-item">
        <span>📣</span>
        <div>
          <strong>${esc(a.text)}</strong>
          <div style="font-size:11.5px; opacity:.8;">${formatDateTime(a.createdAt)}</div>
        </div>
      </div>`
    )
    .join("");
  box.classList.remove("hidden");
}

// ================== 9. نافذة التأكيد المخصصة للحذف والتعديل ==================
export function confirmAction({
  title = "تأكيد الإجراء",
  message = "هل أنت متأكد من المتابعة؟",
  confirmText = "نعم، تأكيد",
  cancelText = "إلغاء",
  danger = false
} = {}) {
  const modal = $("confirmModal");
  if (!modal) return Promise.resolve(window.confirm(message));

  return new Promise((resolve) => {
    const iconEl = $("confirmIcon");
    const titleEl = $("confirmTitle");
    const msgEl = $("confirmMessage");
    const okBtn = $("confirmOkBtn");
    const cancelBtn = $("confirmCancelBtn");

    iconEl.textContent = danger ? "⚠️" : "✏️";
    iconEl.classList.toggle("danger", danger);
    titleEl.textContent = title;
    msgEl.textContent = message;
    okBtn.textContent = confirmText;
    cancelBtn.textContent = cancelText;
    okBtn.className = danger ? "btn btn-danger-solid" : "btn btn-primary";

    modal.classList.remove("hidden");

    const cleanup = (result) => {
      modal.classList.add("hidden");
      okBtn.removeEventListener("click", onOk);
      cancelBtn.removeEventListener("click", onCancel);
      modal.removeEventListener("click", onBackdrop);
      document.removeEventListener("keydown", onKey);
      resolve(result);
    };

    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") cleanup(false);
    };

    okBtn.addEventListener("click", onOk);
    cancelBtn.addEventListener("click", onCancel);
    modal.addEventListener("click", onBackdrop);
    document.addEventListener("keydown", onKey);
  });
}

// ================== 10. ربط إعدادات الهوية الخاصة بالمدرسة الحالية ==================
export function bindBrandingControls() {
  $("setSchoolLogoFile")?.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 420, 0.85);
      state.pendingLogoData = dataUrl;
      renderLogoBox($("settingsLogoPreview"), dataUrl);
      $("removeLogoBtn")?.classList.remove("hidden");
    } catch (err) {
      toast(err.message, "err");
    }
  });

  $("removeLogoBtn")?.addEventListener("click", async () => {
    const ok = await confirmAction({
      title: "حذف شعار المدرسة",
      message: "هل أنت متأكد من إزالة شعار المدرسة الحالي؟\n(اضغط حفظ التعديلات بعدها لتثبيت الإزالة)",
      confirmText: "نعم، أزل الشعار",
      danger: true
    });
    if (!ok) return;
    state.pendingLogoData = "";
    renderLogoBox($("settingsLogoPreview"), "");
    $("removeLogoBtn").classList.add("hidden");
    if ($("setSchoolLogoFile")) $("setSchoolLogoFile").value = "";
  });

  $("schoolSettingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeSchoolId) return toast("لم يتم تحديد المدرسة النشطة", "err");

    const newName = ($("setSchoolName").value || "").trim() || "منصة المدرسة";
    const ok = await confirmAction({
      title: "تأكيد تعديل هوية المدرسة",
      message: `هل تريد حفظ التعديلات الجديدة لاسم وشعار المدرسة («${newName}»)?`,
      confirmText: "نعم، احفظ التعديلات"
    });
    if (!ok) return;

    const btn = $("saveSettingsBtn");
    btn.disabled = true;
    try {
      const payload = {
        name: newName,
        cloudName: ($("setCloudName").value || "").trim(),
        uploadPreset: ($("setUploadPreset").value || "").trim(),
        logoUrl: state.pendingLogoData !== undefined ? state.pendingLogoData : (state.school.logoUrl || ""),
        updatedAt: serverTimestamp()
      };
      await updateDoc(doc(db, "schools", state.activeSchoolId), payload);
      state.school = { ...state.school, ...payload };
      state.pendingLogoData = undefined;
      applyBranding(state.school);
      toast("تم حفظ إعدادات وهوية المدرسة بنجاح");
    } catch (err) {
      toast("فشل الحفظ: " + translateAuthError(err), "err");
    } finally {
      btn.disabled = false;
    }
  });
}
