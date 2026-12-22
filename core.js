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
  arrayRemove,
  increment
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

const secondaryApp = initializeApp(firebaseConfig, "SecondaryAuthApp");
export const secondaryAuth = getAuth(secondaryApp);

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
  arrayRemove,
  increment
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
  unreadByChat: {}, // { [chatId]: { count, classId, peerId, lastText } }
  isAdminPreviewMode: false,
  pendingLogoData: undefined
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

export function getAppUrl() {
  return `${window.location.origin}${window.location.pathname}`;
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

// تجهيز رسالة واتساب جاهزة لبيانات الدخول
export function buildCredentialsMessage({ roleLabel, name, login, password }) {
  const schoolName = state.school?.name || "منصة المدرسة";
  return [
    `السلام عليكم ورحمة الله وبركاته`,
    `مرحباً بكم في منصة ${schoolName} 🎓`,
    `بيانات الدخول الخاصة بحساب (${roleLabel}): ${name}`,
    `رابط المنصة: ${getAppUrl()}`,
    `اسم الحساب / الهاتف: ${login}`,
    `كلمة المرور: ${password}`,
    `يمكنكم تغيير كلمة المرور بعد الدخول من الشريط العلوي.`
  ].join("\n");
}

export function openLightbox(src) {
  if (!src) return;
  $("lightboxImg").src = src;
  $("lightbox").classList.remove("hidden");
}

// ================== 4. توليد وحفظ وصل القبض كصورة PNG مباشرة ==================
function loadImageSafe(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function downloadReceiptImage({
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
}) {
  try {
    if (document.fonts?.ready) await document.fonts.ready;

    const W = 900;
    const H = note ? 1160 : 1090;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // خلفية عامة
    ctx.fillStyle = "#eaf2f0";
    ctx.fillRect(0, 0, W, H);

    // البطاقة البيضاء الرئيسية
    ctx.save();
    ctx.shadowColor = "rgba(6, 40, 38, 0.14)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    drawRoundedRect(ctx, 36, 36, W - 72, H - 72, 28);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();

    // ترويسة علوية متدرجة
    const grad = ctx.createLinearGradient(36, 36, W - 36, 250);
    grad.addColorStop(0, "#064e3b");
    grad.addColorStop(0.55, "#0f766e");
    grad.addColorStop(1, "#0e7490");
    ctx.save();
    drawRoundedRect(ctx, 36, 36, W - 72, 210, 28);
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(36, 36, W - 72, 210);
    ctx.restore();

    // شعار المدرسة
    const schoolName = state.school?.name || "منصة المدرسة";
    const logoImg = await loadImageSafe(state.school?.logoUrl || "");
    const logoSize = 96;
    const logoX = W - 72 - logoSize - 10;
    const logoY = 82;

    drawRoundedRect(ctx, logoX, logoY, logoSize, logoSize, 20);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.fill();

    if (logoImg) {
      ctx.save();
      drawRoundedRect(ctx, logoX + 6, logoY + 6, logoSize - 12, logoSize - 12, 14);
      ctx.clip();
      ctx.drawImage(logoImg, logoX + 6, logoY + 6, logoSize - 12, logoSize - 12);
      ctx.restore();
    } else {
      ctx.font = "46px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#0f766e";
      ctx.fillText("🎓", logoX + logoSize / 2, logoY + 66);
    }

    // اسم المدرسة وعنوان الوصل
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 34px Cairo, sans-serif";
    ctx.fillText(schoolName, logoX - 24, 128, 560);

    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.font = "600 22px Cairo, sans-serif";
    ctx.fillText("وصل قبض رسمي — الأقساط الدراسية", logoX - 24, 170);

    // شريط رقم الوصل والتاريخ
    drawRoundedRect(ctx, 72, 272, W - 144, 64, 14);
    ctx.fillStyle = "#f2f8f6";
    ctx.fill();
    ctx.strokeStyle = "#d5e6e2";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = "700 21px Cairo, sans-serif";
    ctx.fillStyle = "#0f766e";
    ctx.textAlign = "right";
    ctx.fillText(`رقم الوصل: ${receiptNo || "RCP-" + Date.now().toString().slice(-6)}`, W - 96, 312);
    ctx.textAlign = "left";
    ctx.fillStyle = "#334e54";
    ctx.fillText(`التاريخ: ${paymentDate || todayISO()}`, 96, 312);

    // صندوق المبلغ المستلم البارز
    const isSinglePayment = paymentAmount !== null && Number(paymentAmount) > 0;
    const highlightTitle = isSinglePayment ? "المبلغ المستلم بهذه الدفعة" : "إجمالي المبلغ الواصل";
    const highlightAmount = isSinglePayment ? Number(paymentAmount) : Number(paidFee);

    drawRoundedRect(ctx, 72, 358, W - 144, 118, 18);
    ctx.fillStyle = "#ecfdf5";
    ctx.fill();
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#047857";
    ctx.font = "700 21px Cairo, sans-serif";
    ctx.fillText(highlightTitle, W / 2, 398);

    ctx.fillStyle = "#065f46";
    ctx.font = "800 42px Cairo, sans-serif";
    ctx.fillText(`${formatMoney(highlightAmount)} دينار`, W / 2, 452);

    // جدول التفاصيل
    const rows = [
      { lbl: "اسم الطالب", val: studentName || "—" },
      { lbl: "الصف / الشعبة", val: className || "—" },
      { lbl: "ولي الأمر", val: parentName || "—" },
      { lbl: "القسط الكلي", val: `${formatMoney(totalFee)} دينار` },
      { lbl: "مجموع الواصل الكلي", val: `${formatMoney(paidFee)} دينار`, color: "#059669" },
      {
        lbl: "المبلغ المتبقي",
        val: Number(remainingFee) > 0 ? `${formatMoney(remainingFee)} دينار` : "0 دينار (مسدّد بالكامل ✅)",
        color: Number(remainingFee) > 0 ? "#e11d48" : "#059669"
      },
      { lbl: "المستلم / المحاسب", val: receiver || "الإدارة" }
    ];
    if (note) rows.push({ lbl: "ملاحظات", val: note });

    let y = 516;
    const rowH = 56;
    rows.forEach((r, idx) => {
      if (idx % 2 === 0) {
        drawRoundedRect(ctx, 72, y - 34, W - 144, rowH, 10);
        ctx.fillStyle = "#f8fbfa";
        ctx.fill();
      }
      ctx.font = "700 21px Cairo, sans-serif";
      ctx.textAlign = "right";
      ctx.fillStyle = "#60787d";
      ctx.fillText(r.lbl, W - 96, y + 2);

      ctx.font = "800 22px Cairo, sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = r.color || "#0b1b1e";
      ctx.fillText(String(r.val), 96, y + 2, 480);

      y += rowH;
    });

    // خط فاصل وتوقيع الإدارة
    const footY = H - 140;
    ctx.strokeStyle = "#dce7e5";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, footY);
    ctx.lineTo(W - 72, footY);
    ctx.stroke();

    ctx.font = "700 19px Cairo, sans-serif";
    ctx.fillStyle = "#334e54";
    ctx.textAlign = "right";
    ctx.fillText("توقيع الإدارة / الختم: ___________________", W - 90, footY + 46);

    ctx.textAlign = "left";
    ctx.fillStyle = "#60787d";
    ctx.font = "600 17px Cairo, sans-serif";
    ctx.fillText(`صادر إلكترونياً من ${schoolName}`, 90, footY + 46);

    // تنزيل الصورة مباشرة
    const safeName = (studentName || "طالب").replace(/[^\u0600-\u06FF\w\s-]/g, "").trim().replace(/\s+/g, "_");
    const fileName = `وصل_قبض_${safeName}_${paymentDate || todayISO()}.png`;

    const dataUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();

    toast("تم حفظ صورة الوصل بنجاح 🖼️");
  } catch (err) {
    toast("تعذر حفظ صورة الوصل: " + err.message, "err");
  }
}

// ================== 5. إنشاء حساب دخول فعلي (Auth) ==================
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
  if (code.includes("invalid-email")) return "صيغة اسم الدخول غير صالحة (استخدم أرقاماً أو أحرفاً إنكليزية فقط)";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) {
    return "اسم الحساب أو كلمة المرور غير صحيحة";
  }
  if (code.includes("too-many-requests")) return "تم تجاوز محاولات الدخول، انتظر قليلاً ثم أعد المحاولة";
  if (code.includes("permission-denied")) return "خطأ صلاحيات في قاعدة البيانات (تأكد من تحديث Firestore Rules)";
  return err?.message || "حدث خطأ غير متوقع";
}

// ================== 6. ضغط الصور ورفع الملفات الذكي ==================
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

  if (isImage) {
    const dataUrl = await compressImageToDataUrl(file, 880, 0.74);
    if (dataUrl.length > 850000) {
      const smaller = await compressImageToDataUrl(file, 640, 0.62);
      return { url: smaller, name: file.name };
    }
    return { url: dataUrl, name: file.name };
  }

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

// ================== 7. الثيم الليلي / النهاري ==================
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

// ================== 8. هوية المدرسة (من تبويب الرئيسية والهوية فقط) ==================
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

  renderLogoBox($("loginLogoBox"), logoUrl);
  renderLogoBox($("headerLogoFrame"), logoUrl);
  renderLogoBox($("settingsLogoPreview"), logoUrl);

  if ($("setSchoolName")) $("setSchoolName").value = name;
  if ($("setCloudName")) $("setCloudName").value = settings?.cloudName || "";
  if ($("setUploadPreset")) $("setUploadPreset").value = settings?.uploadPreset || "";

  $("removeLogoBtn")?.classList.toggle("hidden", !logoUrl);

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

// ================== 9. التبليغات العامة ==================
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
// ================== 10. نافذة التأكيد المخصصة للحذف والتعديل ==================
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

// ================== 11. ربط إعدادات الهوية (مع التأكيد) ==================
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
}
