import {
  db,
  state,
  $,
  esc,
  normSearch,
  toast,
  showAlert,
  hideAlert,
  confirmAction,
  cleanLoginDisplay,
  todayISO,
  toWhatsAppUrl,
  buildCredentialsMessage,
  createAuthAccount,
  translateAuthError,
  collection,
  doc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  writeBatch
} from "./core.js";

let saBound = false;
let enterSchoolCallback = null;

export function setEnterSchoolHandler(fn) {
  enterSchoolCallback = fn;
}

export async function loadSuperAdminDashboard() {
  if (!saBound) {
    bindSuperAdminEvents();
    saBound = true;
  }

  try {
    const [schoolsSnap, adminsSnap] = await Promise.all([
      getDocs(collection(db, "schools")),
      getDocs(query(collection(db, "users"), where("role", "==", "admin")))
    ]);

    state.schools = schoolsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

    state.schoolAdmins = adminsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

    renderSuperAdminStats();
    populateSchoolSelects();
    renderSchoolsList();
    renderSchoolAdminsList();
  } catch (err) {
    toast("خطأ أثناء تحميل لوحة المالك العام: " + translateAuthError(err), "err");
  }
}

function bindSuperAdminEvents() {
  document.querySelectorAll("[data-satab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.satab;
      document.querySelectorAll("[data-satab]").forEach((b) => b.classList.toggle("active", b === btn));
      ["schools", "admins", "migrate"].forEach((t) => {
        $(`satab-${t}`)?.classList.toggle("hidden", t !== target);
      });
    });
  });

  $("saAddSchoolForm")?.addEventListener("submit", handleAddSchool);
  $("saSearchSchools")?.addEventListener("input", renderSchoolsList);
  $("saFilterSchools")?.addEventListener("change", renderSchoolsList);

  $("editSchoolForm")?.addEventListener("submit", handleEditSchool);
  $("closeEditSchoolBtn")?.addEventListener("click", () => $("editSchoolModal").classList.add("hidden"));

  $("saAddAdminForm")?.addEventListener("submit", handleAddSchoolAdmin);
  $("saSearchAdmins")?.addEventListener("input", renderSchoolAdminsList);

  $("runLegacyMigrateBtn")?.addEventListener("click", handleMigrateLegacyData);
}

function renderSuperAdminStats() {
  const total = state.schools.length;
  const frozen = state.schools.filter((s) => s.isFrozen === true).length;
  const active = total - frozen;

  if ($("saStatTotal")) $("saStatTotal").textContent = total;
  if ($("saStatActive")) $("saStatActive").textContent = active;
  if ($("saStatFrozen")) $("saStatFrozen").textContent = frozen;
  if ($("saStatAdmins")) $("saStatAdmins").textContent = state.schoolAdmins.length;
}

function populateSchoolSelects() {
  const opts =
    `<option value="">— اختر المدرسة —</option>` +
    state.schools
      .map((s) => `<option value="${esc(s.id)}">${esc(s.name || s.id)}${s.isFrozen ? " (مجمّدة)" : ""}</option>`)
      .join("");

  if ($("saPickSchoolForAdmin")) $("saPickSchoolForAdmin").innerHTML = opts;
  if ($("saMigrateTargetSchool")) $("saMigrateTargetSchool").innerHTML = opts;
}

function showSaWaBox(containerId, { schoolName, name, login, password, phone }) {
  const box = $(containerId);
  if (!box) return;
  const msg = buildCredentialsMessage({
    roleLabel: `مدير مدرسة ${schoolName}`,
    name,
    login,
    password,
    schoolNameOverride: schoolName
  });
  const waUrl = toWhatsAppUrl(phone || login, msg);

  box.innerHTML = `
    <div class="wa-creds-text">
      ✅ تم تفعيل حساب مدير مدرسة <strong>${esc(schoolName)}</strong><br/>
      الاسم: <strong>${esc(name)}</strong> • الحساب: <code>${esc(login)}</code> • كلمة المرور: <code>${esc(password)}</code>
    </div>
    <div class="row-actions">
      ${waUrl ? `<a href="${waUrl}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">📲 إرسال البيانات واتساب</a>` : ""}
      <button type="button" class="btn btn-outline btn-sm" data-sa-copy="1">📋 نسخ الرسالة</button>
      <button type="button" class="btn btn-secondary btn-sm" data-sa-close="1">✕</button>
    </div>
  `;
  box.classList.remove("hidden");

  box.querySelector("[data-sa-copy]")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(msg);
      toast("تم نسخ رسالة بيانات الدخول");
    } catch (_) {
      toast("تعذر النسخ التلقائي", "err");
    }
  });
  box.querySelector("[data-sa-close]")?.addEventListener("click", () => box.classList.add("hidden"));
}

// ================== 1. إنشاء وتعديل وتجميد المدارس ==================
async function handleAddSchool(e) {
  e.preventDefault();
  const msg = $("saAddSchoolMsg");
  hideAlert(msg);
  $("saAdminWaBox")?.classList.add("hidden");

  const name = ($("saSchoolName").value || "").trim();
  const subscriptionEnd = ($("saSubEnd").value || "").trim();
  const notes = ($("saSchoolNotes").value || "").trim();

  const adminName = ($("saAdminName").value || "").trim();
  const adminLogin = ($("saAdminLogin").value || "").trim();
  const adminPass = ($("saAdminPass").value || "").trim();

  if (!name) return showAlert(msg, "يرجى كتابة اسم المدرسة أولاً");
  if ((adminLogin || adminPass) && (!adminLogin || adminPass.length < 6)) {
    return showAlert(msg, "لإنشاء حساب مدير المدرسة، أدخل رقم الهاتف/البريد وكلمة مرور (6 أحرف فأكثر)");
  }

  const btn = $("saAddSchoolBtn");
  btn.disabled = true;

  try {
    const schoolRef = await addDoc(collection(db, "schools"), {
      name,
      logoUrl: "",
      cloudName: "",
      uploadPreset: "",
      isFrozen: false,
      subscriptionEnd,
      notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    if (adminLogin && adminPass) {
      const cred = await createAuthAccount(adminLogin, adminPass);
      await setDoc(doc(db, "users", cred.uid), {
        role: "admin",
        schoolId: schoolRef.id,
        name: adminName || `مدير ${name}`,
        phone: adminLogin,
        email: cred.email,
        isDisabled: false,
        authCreated: true,
        createdAt: serverTimestamp()
      });

      showSaWaBox("saAdminWaBox", {
        schoolName: name,
        name: adminName || `مدير ${name}`,
        login: adminLogin,
        password: adminPass,
        phone: adminLogin
      });
    }

    $("saAddSchoolForm").reset();
    toast(`تم إنشاء مدرسة «${name}» بنجاح`);
    await loadSuperAdminDashboard();
  } catch (err) {
    showAlert(msg, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderSchoolsList() {
  const box = $("saSchoolsList");
  if (!box) return;

  const q = normSearch($("saSearchSchools")?.value || "");
  const filter = $("saFilterSchools")?.value || "ALL";
  const today = todayISO();

  const filtered = state.schools.filter((s) => {
    if (filter === "ACTIVE" && s.isFrozen === true) return false;
    if (filter === "FROZEN" && s.isFrozen !== true) return false;
    if (!q) return true;
    const adminsTxt = state.schoolAdmins
      .filter((a) => a.schoolId === s.id)
      .map((a) => `${a.name || ""} ${a.phone || ""} ${a.email || ""}`)
      .join(" ");
    return normSearch(`${s.name || ""} ${s.notes || ""} ${s.subscriptionEnd || ""} ${adminsTxt}`).includes(q);
  });

  if ($("saSchoolsCountBadge")) $("saSchoolsCountBadge").textContent = `${filtered.length} مدرسة`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا توجد مدارس مضافة بعد. أضف أول مدرسة من الأعلى.</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((s, idx) => {
      const frozen = s.isFrozen === true;
      const expired = Boolean(s.subscriptionEnd && s.subscriptionEnd < today);
      const admins = state.schoolAdmins.filter((a) => a.schoolId === s.id);

      return `
      <div class="profile-card ${frozen ? "frozen-card" : ""}">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index ${frozen ? "amber" : ""}">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(s.name || "مدرسة")}</div>
              <div class="pcard-sub">المعرّف: ${esc(s.id.slice(0, 10))}</div>
            </div>
          </div>
          <span class="pcard-badge ${frozen ? "danger" : expired ? "warn" : ""}">
            ${frozen ? "❄️ مجمّدة" : expired ? "⏳ انتهى الاشتراك" : "✅ فعّالة"}
          </span>
        </div>

        <div class="pcard-body">
          <div class="info-cell">
            <div class="info-lbl">انتهاء الاشتراك</div>
            <div class="info-val" style="${expired ? "color:var(--danger);" : ""}">${esc(s.subscriptionEnd || "غير محدد")}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">عدد المدراء</div>
            <div class="info-val">${admins.length} مدير</div>
          </div>
          <div class="info-cell full">
            <div class="info-lbl">المدراء المعينون</div>
            <div class="info-val">${admins.length ? esc(admins.map((a) => a.name || cleanLoginDisplay(a.email)).join(" • ")) : "لا يوجد مدير معين بعد"}</div>
          </div>
          ${s.notes ? `<div class="info-cell full"><div class="info-lbl">ملاحظات</div><div class="info-val">${esc(s.notes)}</div></div>` : ""}
        </div>

        <div class="pcard-foot">
          <button class="btn btn-primary btn-sm" data-enter-school="${esc(s.id)}">🔑 إدارة المدرسة</button>
          <button class="btn ${frozen ? "btn-success" : "btn-danger"} btn-sm" data-toggle-freeze="${esc(s.id)}">
            ${frozen ? "✅ تفعيل الاشتراك" : "❄️ تجميد الاشتراك"}
          </button>
          <button class="btn btn-outline btn-sm" data-edit-school="${esc(s.id)}">✏️ تعديل</button>
          <button class="btn btn-danger btn-sm" data-del-school="${esc(s.id)}">🗑️</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-enter-school]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (enterSchoolCallback) enterSchoolCallback(btn.dataset.enterSchool);
    });
  });

  box.querySelectorAll("[data-toggle-freeze]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = state.schools.find((x) => x.id === btn.dataset.toggleFreeze);
      if (!s) return;
      const nextFrozen = !s.isFrozen;

      const ok = await confirmAction({
        title: nextFrozen ? "تجميد اشتراك المدرسة" : "تفعيل اشتراك المدرسة",
        message: nextFrozen
          ? `سيتم إيقاف دخول المدير والمعلمين وأولياء الأمور في مدرسة «${s.name}» فوراً مع بقاء جميع بياناتهم محفوظة.\nهل تريد المتابعة؟`
          : `سيتم إعادة فتح المنصة لجميع مستخدمي مدرسة «${s.name}» فوراً.\nهل تريد التفعيل الآن؟`,
        confirmText: nextFrozen ? "نعم، جمّد المدرسة" : "نعم، فعّل المدرسة",
        danger: nextFrozen
      });
      if (!ok) return;

      await updateDoc(doc(db, "schools", s.id), {
        isFrozen: nextFrozen,
        updatedAt: serverTimestamp()
      });
      toast(nextFrozen ? `تم تجميد مدرسة «${s.name}»` : `تم تفعيل مدرسة «${s.name}»`);
      await loadSuperAdminDashboard();
    });
  });

  box.querySelectorAll("[data-edit-school]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const s = state.schools.find((x) => x.id === btn.dataset.editSchool);
      if (!s) return;
      $("esSchoolId").value = s.id;
      $("esSchoolName").value = s.name || "";
      $("esSubEnd").value = s.subscriptionEnd || "";
      $("esSchoolNotes").value = s.notes || "";
      $("editSchoolModal").classList.remove("hidden");
    });
  });

  box.querySelectorAll("[data-del-school]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = state.schools.find((x) => x.id === btn.dataset.delSchool);
      const ok = await confirmAction({
        title: "حذف المدرسة",
        message: `هل أنت متأكد من حذف بطاقة مدرسة «${s?.name || ""}» نهائياً؟\n(لن يتمكن أي مستخدم تابع لها من الدخول بعد الحذف)`,
        confirmText: "نعم، احذف المدرسة",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "schools", btn.dataset.delSchool));
      toast("تم حذف المدرسة");
      await loadSuperAdminDashboard();
    });
  });
}

async function handleEditSchool(e) {
  e.preventDefault();
  const id = $("esSchoolId").value;
  const name = ($("esSchoolName").value || "").trim() || "مدرسة";
  const subscriptionEnd = ($("esSubEnd").value || "").trim();
  const notes = ($("esSchoolNotes").value || "").trim();

  const ok = await confirmAction({
    title: "تأكيد تعديل بيانات المدرسة",
    message: `هل تريد حفظ التعديلات على مدرسة «${name}»؟`,
    confirmText: "نعم، احفظ التعديلات"
  });
  if (!ok) return;

  const btn = $("saveEditSchoolBtn");
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "schools", id), {
      name,
      subscriptionEnd,
      notes,
      updatedAt: serverTimestamp()
    });
    $("editSchoolModal").classList.add("hidden");
    toast("تم تحديث بيانات المدرسة");
    await loadSuperAdminDashboard();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

// ================== 2. إدارة مدراء المدارس ==================
async function handleAddSchoolAdmin(e) {
  e.preventDefault();
  const msg = $("saAddAdminMsg");
  hideAlert(msg);
  $("saAdminWaBox2")?.classList.add("hidden");

  const schoolId = $("saPickSchoolForAdmin").value || "";
  const name = ($("saNewAdminName").value || "").trim();
  const login = ($("saNewAdminLogin").value || "").trim();
  const pass = ($("saNewAdminPass").value || "").trim();

  if (!schoolId) return showAlert(msg, "اختر المدرسة أولاً");
  if (!login || pass.length < 6) {
    return showAlert(msg, "أدخل رقم الهاتف أو البريد وكلمة مرور (6 أحرف فأكثر)");
  }

  const schoolObj = state.schools.find((s) => s.id === schoolId);
  const btn = $("saAddAdminBtn");
  btn.disabled = true;

  try {
    const cred = await createAuthAccount(login, pass);
    await setDoc(doc(db, "users", cred.uid), {
      role: "admin",
      schoolId,
      name: name || `مدير ${schoolObj?.name || ""}`,
      phone: login,
      email: cred.email,
      isDisabled: false,
      authCreated: true,
      createdAt: serverTimestamp()
    });

    $("saAddAdminForm").reset();
    showSaWaBox("saAdminWaBox2", {
      schoolName: schoolObj?.name || "المدرسة",
      name: name || "مدير المدرسة",
      login,
      password: pass,
      phone: login
    });
    toast("تم إنشاء حساب مدير المدرسة بنجاح");
    await loadSuperAdminDashboard();
  } catch (err) {
    showAlert(msg, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderSchoolAdminsList() {
  const box = $("saAdminsList");
  if (!box) return;

  const q = normSearch($("saSearchAdmins")?.value || "");
  const schoolMap = new Map(state.schools.map((s) => [s.id, s.name || s.id]));

  const filtered = state.schoolAdmins.filter((a) => {
    if (!q) return true;
    return normSearch(`${a.name || ""} ${a.phone || ""} ${a.email || ""} ${schoolMap.get(a.schoolId) || ""}`).includes(q);
  });

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد مدراء مدارس مسجلون بعد</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((a, idx) => {
      const sName = schoolMap.get(a.schoolId) || "مدرسة محذوفة / غير مرتبطة";
      const phone = a.phone || cleanLoginDisplay(a.email) || "";
      const wa = toWhatsAppUrl(phone, `السلام عليكم أستاذ ${a.name || ""}`);
      const disabled = a.isDisabled === true;

      return `
      <div class="profile-card ${disabled ? "frozen-card" : ""}">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index ${disabled ? "amber" : "sky"}">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(a.name || "مدير")}</div>
              <div class="pcard-sub">${esc(phone)}</div>
            </div>
          </div>
          <span class="pcard-badge ${disabled ? "danger" : ""}">${disabled ? "🚫 موقوف" : "✅ فعّال"}</span>
        </div>
        <div class="pcard-body">
          <div class="info-cell full">
            <div class="info-lbl">المدرسة التابعة</div>
            <div class="info-val">🏫 ${esc(sName)}</div>
          </div>
        </div>
        <div class="pcard-foot">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          <button class="btn ${disabled ? "btn-success" : "btn-outline"} btn-sm" data-toggle-admin="${esc(a.id)}">
            ${disabled ? "✅ تفعيل الحساب" : "🚫 إيقاف مؤقت"}
          </button>
          <button class="btn btn-danger btn-sm" data-del-admin="${esc(a.id)}">🗑️ حذف الصلاحية</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-toggle-admin]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const a = state.schoolAdmins.find((x) => x.id === btn.dataset.toggleAdmin);
      if (!a) return;
      const nextDisabled = !a.isDisabled;
      const ok = await confirmAction({
        title: nextDisabled ? "إيقاف حساب المدير" : "إعادة تفعيل حساب المدير",
        message: nextDisabled
          ? `سيُمنع المدير «${a.name}» من الدخول فوراً حتى تعيد تفعيله.`
          : `سيتمكن المدير «${a.name}» من الدخول لمدرسته مجدداً.`,
        confirmText: nextDisabled ? "نعم، أوقف الحساب" : "نعم، فعّل الحساب",
        danger: nextDisabled
      });
      if (!ok) return;
      await updateDoc(doc(db, "users", a.id), { isDisabled: nextDisabled, updatedAt: serverTimestamp() });
      toast(nextDisabled ? "تم إيقاف حساب المدير فوراً" : "تم إعادة تفعيل حساب المدير");
      await loadSuperAdminDashboard();
    });
  });

  box.querySelectorAll("[data-del-admin]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const a = state.schoolAdmins.find((x) => x.id === btn.dataset.delAdmin);
      const ok = await confirmAction({
        title: "حذف مدير المدرسة",
        message: `هل أنت متأكد من إلغاء وحذف صلاحيات المدير «${a?.name || ""}» نهائياً؟\nلن يستطيع الدخول أو قراءة أي بيانات بعد الآن.`,
        confirmText: "نعم، احذف المدير",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "users", btn.dataset.delAdmin));
      toast("تم حذف صلاحيات المدير بنجاح");
      await loadSuperAdminDashboard();
    });
  });
}

// ================== 3. ربط البيانات القديمة بمدرسة (تُستخدم مرة واحدة) ==================
async function handleMigrateLegacyData() {
  const targetSchoolId = $("saMigrateTargetSchool")?.value || "";
  const log = $("saMigrateLog");
  if (!targetSchoolId) return toast("اختر المدرسة التي تريد ربط البيانات القديمة بها", "err");

  const targetName = state.schools.find((s) => s.id === targetSchoolId)?.name || targetSchoolId;
  const ok = await confirmAction({
    title: "ربط البيانات القديمة بالمدرسة",
    message: `سيتم ربط جميع الصفوف والطلاب والمعلمين والدرجات والغيابات القديمة (غير المرتبطة بمدرسة) بمدرسة «${targetName}».\nهل تريد المتابعة؟`,
    confirmText: "نعم، ابدأ الربط"
  });
  if (!ok) return;

  const btn = $("runLegacyMigrateBtn");
  btn.disabled = true;
  log.innerHTML = `<div class="alert alert-info">جاري فحص وربط البيانات القديمة...</div>`;

  const colNames = ["users", "classes", "students", "announcements", "posts", "attendance", "grades", "badges", "schedules", "chats"];
  let totalUpdated = 0;

  try {
    for (const colName of colNames) {
      const snap = await getDocs(collection(db, colName));
      const toUpdate = snap.docs.filter((d) => !d.data().schoolId);

      for (let i = 0; i < toUpdate.length; i += 400) {
        const batch = writeBatch(db);
        toUpdate.slice(i, i + 400).forEach((d) => {
          batch.update(doc(db, colName, d.id), { schoolId: targetSchoolId });
        });
        await batch.commit();
        totalUpdated += toUpdate.slice(i, i + 400).length;
      }
    }

    log.innerHTML = `<div class="alert alert-ok">✅ تم ربط (${totalUpdated}) سجل قديم بمدرسة «${esc(targetName)}» بنجاح.</div>`;
    toast(`تم ربط ${totalUpdated} سجل قديم بنجاح`);
    await loadSuperAdminDashboard();
  } catch (err) {
    log.innerHTML = `<div class="alert alert-err">فشل الربط: ${esc(translateAuthError(err))}</div>`;
  } finally {
    btn.disabled = false;
  }
}
