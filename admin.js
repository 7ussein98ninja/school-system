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
  toEmail,
  cleanLoginDisplay,
  todayISO,
  formatDateTime,
  formatMoney,
  toWhatsAppUrl,
  buildCredentialsMessage,
  downloadReceiptImage,
  createAuthAccount,
  translateAuthError,
  loadSchoolSettings,
  renderGlobalAnnouncements,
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
  writeBatch,
  arrayUnion
} from "./core.js";

let adminBound = false;
let previewClassCallback = null;
let activePaymentStudentId = null;

export function setPreviewClassHandler(fn) {
  previewClassCallback = fn;
}

function getSid() {
  return state.activeSchoolId || "";
}

// ================== 1. تحميل بيانات لوحة مدير المدرسة ==================
export async function loadAdminDashboard() {
  const sid = getSid();
  if (!sid) {
    toast("لم يتم تحديد المدرسة النشطة", "err");
    return;
  }

  if (!adminBound) {
    bindAdminEvents();
    adminBound = true;
  }

  try {
    await loadSchoolSettings(sid);

    const [clsSnap, usersSnap, stuSnap, annSnap] = await Promise.all([
      getDocs(query(collection(db, "classes"), where("schoolId", "==", sid))),
      getDocs(query(collection(db, "users"), where("schoolId", "==", sid))),
      getDocs(query(collection(db, "students"), where("schoolId", "==", sid))),
      getDocs(query(collection(db, "announcements"), where("schoolId", "==", sid)))
    ]);

    state.classes = clsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || a.code || a.id).localeCompare(b.name || b.code || b.id, "ar"));

    const allUsers = usersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    state.teachers = allUsers
      .filter((u) => u.role === "teacher")
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));
    state.parents = allUsers
      .filter((u) => u.role === "parent")
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

    state.students = stuSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

    state.announcements = annSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

    renderAdminStats();
    renderGlobalAnnouncements(state.announcements);
    renderAdminAnnouncements();
    populateAllAdminDropdowns();
    renderAdminTeachers();
    renderAdminClasses();
    renderAdminStudents();
    updatePromotePreview();

    if ($("tAssignmentsList") && !$("tAssignmentsList").children.length) {
      appendTeacherAssignRow($("tAssignmentsList"));
    }
  } catch (err) {
    toast("خطأ أثناء تحميل بيانات المدير: " + translateAuthError(err), "err");
  }
}

function renderAdminStats() {
  if ($("statClasses")) $("statClasses").textContent = state.classes.length;
  if ($("statTeachers")) $("statTeachers").textContent = state.teachers.length;
  if ($("statStudents")) $("statStudents").textContent = state.students.length;
  if ($("statAnnouncements")) $("statAnnouncements").textContent = state.announcements.length;
}

// ================== 2. ربط أحداث لوحة المدير ==================
function bindAdminEvents() {
  document.querySelectorAll("[data-admtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.admtab;
      document.querySelectorAll("[data-admtab]").forEach((b) => b.classList.toggle("active", b === btn));
      ["overview", "teachers", "classes", "students", "import"].forEach((t) => {
        $(`admtab-${t}`)?.classList.toggle("hidden", t !== target);
      });
    });
  });

  $("adminAnnForm")?.addEventListener("submit", handleAddAnnouncement);
  $("searchAnnInput")?.addEventListener("input", renderAdminAnnouncements);
  $("runCleanupBtn")?.addEventListener("click", handleRunCleanup);

  $("addTeacherAssignBtn")?.addEventListener("click", () => appendTeacherAssignRow($("tAssignmentsList")));
  $("etAddAssignBtn")?.addEventListener("click", () => appendTeacherAssignRow($("etAssignmentsList")));
  $("addTeacherForm")?.addEventListener("submit", handleAddTeacher);
  $("editTeacherForm")?.addEventListener("submit", handleEditTeacher);
  $("closeEditTeacherBtn")?.addEventListener("click", () => $("editTeacherModal").classList.add("hidden"));
  $("searchTeachersInput")?.addEventListener("input", renderAdminTeachers);

  $("addClassForm")?.addEventListener("submit", handleAddClass);
  $("editClassForm")?.addEventListener("submit", handleEditClass);
  $("closeEditClassBtn")?.addEventListener("click", () => $("editClassModal").classList.add("hidden"));
  $("searchClassesInput")?.addEventListener("input", renderAdminClasses);
  $("promoteFromClass")?.addEventListener("change", updatePromotePreview);
  $("promoteToClass")?.addEventListener("change", updatePromotePreview);
  $("runPromoteBtn")?.addEventListener("click", handlePromoteStudents);

  $("sParentMode")?.addEventListener("change", () => {
    const isExisting = $("sParentMode").value === "existing";
    $("newParentFields").classList.toggle("hidden", isExisting);
    $("existingParentFields").classList.toggle("hidden", !isExisting);
  });
  $("addStudentForm")?.addEventListener("submit", handleAddStudent);
  $("editStudentForm")?.addEventListener("submit", handleEditStudent);
  $("closeEditStudentBtn")?.addEventListener("click", () => $("editStudentModal").classList.add("hidden"));
  $("esTotalFee")?.addEventListener("input", updateEditRemainingPreview);
  $("esPaidFee")?.addEventListener("input", updateEditRemainingPreview);
  $("filterStudentsClass")?.addEventListener("change", renderAdminStudents);
  $("filterStudentsDebt")?.addEventListener("change", renderAdminStudents);
  $("searchAdminStudentsInput")?.addEventListener("input", renderAdminStudents);
  $("syncPhonesBtn")?.addEventListener("click", handleSyncPhones);

  $("closePaymentModalBtn")?.addEventListener("click", () => {
    activePaymentStudentId = null;
    $("paymentModal").classList.add("hidden");
  });
  $("addPaymentForm")?.addEventListener("submit", handleAddPayment);
  $("saveOverallReceiptBtn")?.addEventListener("click", handleSaveOverallReceipt);

  $("downloadCsvTemplateBtn")?.addEventListener("click", downloadCsvTemplate);
  $("startCsvImportBtn")?.addEventListener("click", handleCsvImport);
}

// ================== 3. تعبئة القوائم المنسدلة ==================
function classOptionsHtml(includeEmpty = true, emptyLabel = "— بدون صف حالياً —") {
  return (
    (includeEmpty ? `<option value="">${emptyLabel}</option>` : "") +
    state.classes
      .map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.code || c.id)} (${esc(c.code || c.id)})</option>`)
      .join("")
  );
}

function teacherOptionsHtml() {
  return (
    `<option value="">— بدون معلم رئيسي حالياً —</option>` +
    state.teachers.map((t) => `<option value="${esc(t.id)}">${esc(t.name || "معلم بدون اسم")}</option>`).join("")
  );
}

function teacherCheckboxesHtml(container, selectedIds = []) {
  if (!container) return;
  const set = new Set(selectedIds);
  if (!state.teachers.length) {
    container.innerHTML = `<span class="hint-text">لا يوجد معلمون مضافون بعد</span>`;
    return;
  }
  container.innerHTML = state.teachers
    .map(
      (t) => `
    <label class="checkbox-pill">
      <input type="checkbox" value="${esc(t.id)}" ${set.has(t.id) ? "checked" : ""} />
      <span>${esc(t.name || "معلم")}</span>
    </label>`
    )
    .join("");
}

function populateAllAdminDropdowns() {
  if ($("cPrimaryTeacher")) $("cPrimaryTeacher").innerHTML = teacherOptionsHtml();
  teacherCheckboxesHtml($("cExtraTeachersCheckboxes"), []);

  if ($("sClassId")) $("sClassId").innerHTML = classOptionsHtml(true);

  if ($("existingParentSelect")) {
    $("existingParentSelect").innerHTML =
      `<option value="">— اختر ولي أمر مسجل —</option>` +
      state.parents
        .map((p) => {
          const ph = p.phone || cleanLoginDisplay(p.email);
          return `<option value="${esc(p.id)}">${esc(p.name || "ولي أمر")} ${ph ? `(${esc(ph)})` : ""}</option>`;
        })
        .join("");
  }

  const prevFilter = $("filterStudentsClass")?.value || "ALL";
  if ($("filterStudentsClass")) {
    $("filterStudentsClass").innerHTML =
      `<option value="ALL">كل الصفوف</option>` +
      state.classes.map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.code || c.id)}</option>`).join("") +
      `<option value="NONE">بدون صف</option>`;
    $("filterStudentsClass").value = prevFilter;
  }

  const prevFrom = $("promoteFromClass")?.value || "";
  const prevTo = $("promoteToClass")?.value || "";
  if ($("promoteFromClass")) {
    $("promoteFromClass").innerHTML = classOptionsHtml(true, "— اختر الصف الحالي —");
    $("promoteFromClass").value = prevFrom;
  }
  if ($("promoteToClass")) {
    $("promoteToClass").innerHTML = classOptionsHtml(true, "— اختر الصف الجديد —");
    $("promoteToClass").value = prevTo;
  }

  $("tAssignmentsList")?.querySelectorAll(".ta-class").forEach((sel) => {
    const val = sel.value;
    sel.innerHTML = classOptionsHtml(true, "— اختر الصف —");
    sel.value = val;
  });
}

// ================== 4. التبليغات العامة ==================
async function handleAddAnnouncement(e) {
  e.preventDefault();
  const sid = getSid();
  const text = ($("annText").value || "").trim();
  if (!text) return toast("اكتب نص التبليغ أولاً", "err");
  try {
    await addDoc(collection(db, "announcements"), {
      schoolId: sid,
      text,
      authorName: state.profile?.name || "الإدارة",
      createdAt: serverTimestamp()
    });
    $("annText").value = "";
    toast("تم نشر التبليغ العام للجميع");
    await loadAdminDashboard();
  } catch (err) {
    toast("فشل النشر: " + translateAuthError(err), "err");
  }
}

function renderAdminAnnouncements() {
  const box = $("adminAnnList");
  if (!box) return;
  const q = normSearch($("searchAnnInput")?.value || "");
  const list = state.announcements.filter((a) => !q || normSearch(a.text).includes(q));
  if (!list.length) {
    box.innerHTML = `<div class="empty">لا توجد تبليغات عامة</div>`;
    return;
  }
  box.innerHTML = list
    .map(
      (a) => `
    <div class="list-row">
      <div class="row-main">
        <h4>${esc(a.text)}</h4>
        <p>${formatDateTime(a.createdAt)}</p>
      </div>
      <button class="btn btn-danger btn-sm" data-del-ann="${esc(a.id)}">🗑️ حذف</button>
    </div>`
    )
    .join("");

  box.querySelectorAll("[data-del-ann]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ok = await confirmAction({
        title: "حذف التبليغ العام",
        message: "هل أنت متأكد من حذف هذا التبليغ نهائياً من شاشة الجميع؟",
        confirmText: "نعم، احذف",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "announcements", btn.dataset.delAnn));
      toast("تم حذف التبليغ");
      await loadAdminDashboard();
    });
  });
}

// ================== 5. تنظيف المساحة (خاص بالمدرسة الحالية فقط) ==================
async function handleRunCleanup() {
  const sid = getSid();
  const days = Math.max(1, Number($("cleanupDays").value || 15));
  const cleanMsgs = $("cleanMessagesChk").checked;
  const cleanPosts = $("cleanPostsChk").checked;
  if (!cleanMsgs && !cleanPosts) return toast("اختر عنصراً واحداً على الأقل للتنظيف", "err");

  const ok = await confirmAction({
    title: "تأكيد تنظيف المساحة",
    message: `سيتم حذف العناصر المحددة الأقدم من (${days}) يوماً بشكل نهائي من هذه المدرسة.\nهل تريد المتابعة؟`,
    confirmText: "نعم، ابدأ التنظيف",
    danger: true
  });
  if (!ok) return;

  const btn = $("runCleanupBtn");
  const log = $("cleanupLog");
  btn.disabled = true;
  btn.textContent = "جاري التنظيف...";

  try {
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    let deletedPosts = 0;
    let deletedMsgs = 0;

    if (cleanPosts) {
      const pSnap = await getDocs(query(collection(db, "posts"), where("schoolId", "==", sid)));
      const oldPosts = pSnap.docs.filter((d) => {
        const ms = d.data().createdAt?.toMillis?.() || 0;
        return ms > 0 && ms < cutoff;
      });
      for (const p of oldPosts) {
        await deleteDoc(doc(db, "posts", p.id));
        deletedPosts++;
      }
    }

    if (cleanMsgs) {
      const cSnap = await getDocs(query(collection(db, "chats"), where("schoolId", "==", sid)));
      for (const chatDoc of cSnap.docs) {
        const mSnap = await getDocs(collection(db, "chats", chatDoc.id, "messages"));
        for (const m of mSnap.docs) {
          const ms = m.data().createdAt?.toMillis?.() || 0;
          if (ms > 0 && ms < cutoff) {
            await deleteDoc(doc(db, "chats", chatDoc.id, "messages", m.id));
            deletedMsgs++;
          }
        }
      }
    }

    await updateDoc(doc(db, "schools", sid), { lastCleanup: serverTimestamp() });
    await loadSchoolSettings(sid);
    log.innerHTML = `<div class="alert alert-ok">✅ تم التنظيف بنجاح: حُذف ${deletedPosts} واجب/منشور و ${deletedMsgs} رسالة قديمة.</div>`;
    toast("اكتمل تنظيف المساحة");
  } catch (err) {
    log.innerHTML = `<div class="alert alert-err">فشل التنظيف: ${esc(translateAuthError(err))}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "🧹 تنظيف العناصر المنتهية الآن";
  }
}

// ================== 6. عرض صندوق واتساب لبيانات الدخول ==================
function renderWaCredentialsBox(containerId, { roleLabel, name, login, password, phone }) {
  const box = $(containerId);
  if (!box) return;
  const msg = buildCredentialsMessage({ roleLabel, name, login, password });
  const waUrl = toWhatsAppUrl(phone || login, msg);

  box.innerHTML = `
    <div class="wa-creds-text">
      ✅ تم تفعيل حساب <strong>${esc(name)}</strong><br/>
      الحساب: <code>${esc(login)}</code> • كلمة المرور: <code>${esc(password)}</code>
    </div>
    <div class="row-actions">
      ${
        waUrl
          ? `<a href="${waUrl}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">📲 إرسال بيانات الدخول واتساب</a>`
          : ""
      }
      <button type="button" class="btn btn-outline btn-sm" data-copy-creds="1">📋 نسخ الرسالة</button>
      <button type="button" class="btn btn-secondary btn-sm" data-close-creds="1">✕</button>
    </div>
  `;
  box.classList.remove("hidden");

  box.querySelector("[data-copy-creds]")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(msg);
      toast("تم نسخ رسالة بيانات الدخول");
    } catch (_) {
      toast("تعذر النسخ التلقائي", "err");
    }
  });
  box.querySelector("[data-close-creds]")?.addEventListener("click", () => box.classList.add("hidden"));
}

// ================== 7. إدارة المعلمين ==================
function appendTeacherAssignRow(container, subjectVal = "", classIdVal = "") {
  if (!container) return;
  const row = document.createElement("div");
  row.className = "dyn-row";
  row.innerHTML = `
    <input type="text" class="ta-subject" placeholder="المادة (مثال: الرياضيات)" value="${esc(subjectVal)}" />
    <select class="ta-class">${classOptionsHtml(true, "— اختر الصف —")}</select>
    <button type="button" class="btn btn-danger btn-sm ta-del" title="حذف">✕</button>
  `;
  row.querySelector(".ta-class").value = classIdVal || "";
  row.querySelector(".ta-del").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function readAssignmentsFrom(container) {
  const arr = [];
  container?.querySelectorAll(".dyn-row").forEach((row) => {
    const subject = (row.querySelector(".ta-subject")?.value || "").trim();
    const classId = (row.querySelector(".ta-class")?.value || "").trim();
    if (subject || classId) arr.push({ subject, classId });
  });
  return arr;
}

async function syncTeacherToClasses(teacherId, assignments) {
  const classIds = [...new Set(assignments.map((a) => a.classId).filter(Boolean))];
  for (const cid of classIds) {
    try {
      await updateDoc(doc(db, "classes", cid), { teacherIds: arrayUnion(teacherId) });
    } catch (_) {}
  }
}

async function handleAddTeacher(e) {
  e.preventDefault();
  const sid = getSid();
  const msg = $("addTeacherMsg");
  hideAlert(msg);
  $("teacherWaActionBox")?.classList.add("hidden");

  const name = ($("tName").value || "").trim();
  const login = ($("tLogin").value || "").trim();
  const pass = ($("tPass").value || "").trim();
  const assignments = readAssignmentsFrom($("tAssignmentsList"));

  if (!name && !login && !assignments.length) {
    return showAlert(msg, "أدخل اسم المعلم أو رقم الهاتف أو مادة واحدة على الأقل");
  }

  const btn = $("addTeacherBtn");
  btn.disabled = true;

  try {
    let uid = `draft_t_${Date.now()}`;
    let email = login ? toEmail(login) : "";
    let authCreated = false;

    if (login && pass) {
      const cred = await createAuthAccount(login, pass);
      uid = cred.uid;
      email = cred.email;
      authCreated = true;
    } else if (pass && !login) {
      throw new Error("لتفعيل كلمة المرور يرجى إدخال رقم الهاتف أو اسم الدخول");
    }

    await setDoc(doc(db, "users", uid), {
      role: "teacher",
      schoolId: sid,
      isDisabled: false,
      name: name || login || "معلم بدون اسم",
      phone: login,
      email,
      assignments,
      subject: [...new Set(assignments.map((a) => a.subject).filter(Boolean))].join("، "),
      authCreated,
      createdAt: serverTimestamp()
    });

    await syncTeacherToClasses(uid, assignments);

    $("addTeacherForm").reset();
    $("tAssignmentsList").innerHTML = "";
    appendTeacherAssignRow($("tAssignmentsList"));

    if (authCreated) {
      renderWaCredentialsBox("teacherWaActionBox", {
        roleLabel: "معلم",
        name: name || login,
        login,
        password: pass,
        phone: login
      });
    } else {
      showAlert(msg, "تم حفظ بيانات المعلم (بدون تفعيل دخول بعد؛ يمكنك تفعيله لاحقاً من زر تعديل).", "ok");
    }

    toast("تم حفظ المعلم بنجاح");
    await loadAdminDashboard();
  } catch (err) {
    showAlert(msg, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderAdminTeachers() {
  const box = $("adminTeachersList");
  if (!box) return;

  const q = normSearch($("searchTeachersInput")?.value || "");
  const classNameMap = new Map(state.classes.map((c) => [c.id, c.name || c.code || c.id]));

  const filtered = state.teachers.filter((t) => {
    if (!q) return true;
    const assignTxt = (t.assignments || [])
      .map((a) => `${a.subject || ""} ${classNameMap.get(a.classId) || a.classId || ""}`)
      .join(" ");
    return normSearch(`${t.name || ""} ${t.phone || ""} ${cleanLoginDisplay(t.email)} ${t.subject || ""} ${assignTxt}`).includes(q);
  });

  if ($("teachersCountBadge")) $("teachersCountBadge").textContent = `${filtered.length} معلم`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد معلمون مطابقون</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((t, idx) => {
      const phone = t.phone || cleanLoginDisplay(t.email) || "";
      const wa = toWhatsAppUrl(phone, `السلام عليكم أستاذ ${t.name || ""}`);
      const isDraft = t.authCreated === false || t.id.startsWith("draft_");
      const assigns = Array.isArray(t.assignments) ? t.assignments : [];

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(t.name || "معلم بدون اسم")}</div>
              <div class="pcard-sub">${esc(phone || "بدون رقم/حساب بعد")}</div>
            </div>
          </div>
          <span class="pcard-badge ${isDraft ? "warn" : ""}">${isDraft ? "⏳ غير مفعّل" : "✅ مفعّل"}</span>
        </div>
        <div class="pcard-body">
          <div class="info-cell full">
            <div class="info-lbl">المواد والصفوف</div>
            ${
              assigns.length
                ? `<div class="mini-pills">${assigns
                    .map(
                      (a) =>
                        `<span class="mini-pill">📘 ${esc(a.subject || "مادة")}${
                          a.classId ? ` • ${esc(classNameMap.get(a.classId) || a.classId)}` : ""
                        }</span>`
                    )
                    .join("")}</div>`
                : `<div class="info-val">${esc(t.subject || "لم تُحدد مواد بعد")}</div>`
            }
          </div>
        </div>
        <div class="pcard-foot">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          <button class="btn btn-outline btn-sm" data-edit-teacher="${esc(t.id)}">✏️ تعديل${isDraft ? " / تفعيل" : ""}</button>
          <button class="btn btn-danger btn-sm" data-del-teacher="${esc(t.id)}">🗑️ حذف</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-edit-teacher]").forEach((btn) => {
    btn.addEventListener("click", () => openEditTeacherModal(btn.dataset.editTeacher));
  });

  box.querySelectorAll("[data-del-teacher]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const t = state.teachers.find((x) => x.id === btn.dataset.delTeacher);
      const ok = await confirmAction({
        title: "حذف المعلم",
        message: `هل أنت متأكد من حذف المعلم «${t?.name || "المحدد"}» من القائمة؟`,
        confirmText: "نعم، احذف المعلم",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "users", btn.dataset.delTeacher));
      toast("تم حذف المعلم");
      await loadAdminDashboard();
    });
  });
}

function openEditTeacherModal(tid) {
  const t = state.teachers.find((x) => x.id === tid);
  if (!t) return;
  const isDraft = t.authCreated === false || t.id.startsWith("draft_");

  $("etId").value = t.id;
  $("etName").value = t.name || "";
  $("etPhone").value = t.phone || cleanLoginDisplay(t.email) || "";
  $("etNewPass").value = "";
  $("etPassWrap").classList.toggle("hidden", !isDraft);

  const list = $("etAssignmentsList");
  list.innerHTML = "";
  const assigns = Array.isArray(t.assignments) && t.assignments.length ? t.assignments : [];
  if (assigns.length) {
    assigns.forEach((a) => appendTeacherAssignRow(list, a.subject || "", a.classId || ""));
  } else {
    appendTeacherAssignRow(list, t.subject || "", "");
  }

  $("editTeacherModal").classList.remove("hidden");
}

async function handleEditTeacher(e) {
  e.preventDefault();
  const sid = getSid();
  const oldId = $("etId").value;
  const oldTeacher = state.teachers.find((x) => x.id === oldId);
  if (!oldTeacher) return;

  const name = ($("etName").value || "").trim() || "معلم بدون اسم";
  const phone = ($("etPhone").value || "").trim();
  const newPass = ($("etNewPass").value || "").trim();
  const assignments = readAssignmentsFrom($("etAssignmentsList"));
  const subjectStr = [...new Set(assignments.map((a) => a.subject).filter(Boolean))].join("، ");
  const isDraft = oldTeacher.authCreated === false || oldId.startsWith("draft_");

  if (isDraft && newPass && !phone) {
    return toast("أدخل رقم الهاتف أو اسم الدخول لتفعيل الحساب", "err");
  }

  const ok = await confirmAction({
    title: "تأكيد تعديل بيانات المعلم",
    message: `هل أنت متأكد من حفظ التعديلات على بيانات المعلم «${name}»؟`,
    confirmText: "نعم، احفظ التعديلات"
  });
  if (!ok) return;

  const btn = $("saveEditTeacherBtn");
  btn.disabled = true;

  try {
    let finalId = oldId;
    let finalEmail = oldTeacher.email || (phone ? toEmail(phone) : "");
    let authCreated = !isDraft;

    if (isDraft && newPass) {
      const cred = await createAuthAccount(phone, newPass);
      finalId = cred.uid;
      finalEmail = cred.email;
      authCreated = true;

      await setDoc(doc(db, "users", finalId), {
        role: "teacher",
        schoolId: sid,
        isDisabled: false,
        name,
        phone,
        email: finalEmail,
        assignments,
        subject: subjectStr,
        authCreated: true,
        updatedAt: serverTimestamp()
      });

      for (const c of state.classes) {
        const patch = {};
        if (c.teacherId === oldId) patch.teacherId = finalId;
        if (Array.isArray(c.teacherIds) && c.teacherIds.includes(oldId)) {
          patch.teacherIds = c.teacherIds.map((id) => (id === oldId ? finalId : id));
        }
        if (Object.keys(patch).length) await updateDoc(doc(db, "classes", c.id), patch);
      }

      await deleteDoc(doc(db, "users", oldId));
      renderWaCredentialsBox("teacherWaActionBox", {
        roleLabel: "معلم",
        name,
        login: phone,
        password: newPass,
        phone
      });
    } else {
      await updateDoc(doc(db, "users", oldId), {
        name,
        phone,
        assignments,
        subject: subjectStr,
        updatedAt: serverTimestamp()
      });
    }

    await syncTeacherToClasses(finalId, assignments);
    $("editTeacherModal").classList.add("hidden");
    toast(authCreated && isDraft ? "تم تفعيل حساب المعلم وتحديث بياناته" : "تم تحديث بيانات المعلم");
    await loadAdminDashboard();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

// ================== 8. إدارة الصفوف وترحيل الطلاب ==================
async function handleAddClass(e) {
  e.preventDefault();
  const sid = getSid();
  const msg = $("addClassMsg");
  hideAlert(msg);

  const rawId = ($("cId").value || "").trim().replace(/[\/\s]+/g, "_");
  const name = ($("cName").value || "").trim();
  const teacherId = $("cPrimaryTeacher").value || "";
  const extraIds = [...$("cExtraTeachersCheckboxes").querySelectorAll("input:checked")].map((x) => x.value);

  if (!rawId && !name) {
    return showAlert(msg, "أدخل اسم الصف أو رمزه على الأقل");
  }

  const code = rawId || `C_${Date.now().toString().slice(-5)}`;
  const classDocId = `${sid}_${code}`;
  const teacherIds = [...new Set([teacherId, ...extraIds].filter(Boolean))];

  const btn = $("addClassBtn");
  btn.disabled = true;

  try {
    await setDoc(
      doc(db, "classes", classDocId),
      {
        schoolId: sid,
        code,
        name: name || code,
        teacherId,
        teacherIds,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    $("addClassForm").reset();
    toast("تم حفظ الصف بنجاح");
    await loadAdminDashboard();
  } catch (err) {
    showAlert(msg, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderAdminClasses() {
  const box = $("adminClassesList");
  if (!box) return;

  const q = normSearch($("searchClassesInput")?.value || "");
  const teacherMap = new Map(state.teachers.map((t) => [t.id, t.name || "معلم"]));

  const filtered = state.classes.filter((c) => {
    if (!q) return true;
    const tNames = [teacherMap.get(c.teacherId), ...(c.teacherIds || []).map((id) => teacherMap.get(id))]
      .filter(Boolean)
      .join(" ");
    return normSearch(`${c.name || ""} ${c.code || ""} ${c.id || ""} ${tNames}`).includes(q);
  });

  if ($("classesCountBadge")) $("classesCountBadge").textContent = `${filtered.length} صف`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا توجد صفوف مطابقة</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((c, idx) => {
      const stuCount = state.students.filter((s) => s.classId === c.id).length;
      const mainT = teacherMap.get(c.teacherId) || "غير محدد";
      const allT = [...new Set([c.teacherId, ...(c.teacherIds || [])].filter(Boolean))]
        .map((id) => teacherMap.get(id))
        .filter(Boolean);

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index sky">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(c.name || c.code || c.id)}</div>
              <div class="pcard-sub">الرمز: ${esc(c.code || c.id)}</div>
            </div>
          </div>
          <span class="pcard-badge">${stuCount} طالب</span>
        </div>
        <div class="pcard-body">
          <div class="info-cell full">
            <div class="info-lbl">معلم الصف الرئيسي</div>
            <div class="info-val">${esc(mainT)}</div>
          </div>
          <div class="info-cell full">
            <div class="info-lbl">معلمو الصف (${allT.length})</div>
            <div class="info-val">${allT.length ? esc(allT.join(" • ")) : "لا يوجد معلمون مرتبطون بعد"}</div>
          </div>
        </div>
        <div class="pcard-foot">
          <button class="btn btn-primary btn-sm" data-preview-class="${esc(c.id)}">👁️ معاينة الصف</button>
          <button class="btn btn-outline btn-sm" data-edit-class="${esc(c.id)}">✏️ تعديل</button>
          <button class="btn btn-danger btn-sm" data-del-class="${esc(c.id)}">🗑️ حذف</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-preview-class]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (previewClassCallback) previewClassCallback(btn.dataset.previewClass);
    });
  });

  box.querySelectorAll("[data-edit-class]").forEach((btn) => {
    btn.addEventListener("click", () => openEditClassModal(btn.dataset.editClass));
  });

  box.querySelectorAll("[data-del-class]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const c = state.classes.find((x) => x.id === btn.dataset.delClass);
      const ok = await confirmAction({
        title: "حذف الصف",
        message: `هل أنت متأكد من حذف صف «${c?.name || c?.code || btn.dataset.delClass}»؟\n(لن يُحذف الطلاب بل سيبقون بدون صف)`,
        confirmText: "نعم، احذف الصف",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "classes", btn.dataset.delClass));
      toast("تم حذف الصف");
      await loadAdminDashboard();
    });
  });
}

function openEditClassModal(cid) {
  const c = state.classes.find((x) => x.id === cid);
  if (!c) return;
  $("ecId").value = c.id;
  $("ecIdBadge").textContent = c.code || c.id;
  $("ecName").value = c.name || "";
  $("ecPrimaryTeacher").innerHTML = teacherOptionsHtml();
  $("ecPrimaryTeacher").value = c.teacherId || "";
  teacherCheckboxesHtml($("ecExtraTeachersCheckboxes"), c.teacherIds || []);
  $("editClassModal").classList.remove("hidden");
}

async function handleEditClass(e) {
  e.preventDefault();
  const cid = $("ecId").value;
  const oldC = state.classes.find((x) => x.id === cid);
  const name = ($("ecName").value || "").trim() || oldC?.code || cid;
  const teacherId = $("ecPrimaryTeacher").value || "";
  const extraIds = [...$("ecExtraTeachersCheckboxes").querySelectorAll("input:checked")].map((x) => x.value);
  const teacherIds = [...new Set([teacherId, ...extraIds].filter(Boolean))];

  const ok = await confirmAction({
    title: "تأكيد تعديل الصف",
    message: `هل تريد حفظ التعديلات على صف «${name}» ومعلميه؟`,
    confirmText: "نعم، احفظ التعديلات"
  });
  if (!ok) return;

  const btn = $("saveEditClassBtn");
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "classes", cid), {
      name,
      teacherId,
      teacherIds,
      updatedAt: serverTimestamp()
    });
    $("editClassModal").classList.add("hidden");
    toast("تم تحديث الصف بنجاح");
    await loadAdminDashboard();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

function updatePromotePreview() {
  const info = $("promotePreviewInfo");
  if (!info) return;
  const fromId = $("promoteFromClass")?.value || "";
  const toId = $("promoteToClass")?.value || "";
  if (!fromId || !toId) {
    info.classList.add("hidden");
    return;
  }
  if (fromId === toId) {
    showAlert(info, "اختر صفاً مختلفاً للترحيل إليه", "err");
    return;
  }
  const fromName = state.classes.find((c) => c.id === fromId)?.name || fromId;
  const toName = state.classes.find((c) => c.id === toId)?.name || toId;
  const count = state.students.filter((s) => s.classId === fromId).length;
  showAlert(info, `سيتم ترحيل (${count}) طالب من صف «${fromName}» إلى صف «${toName}».`, "info");
}

async function handlePromoteStudents() {
  const fromId = $("promoteFromClass")?.value || "";
  const toId = $("promoteToClass")?.value || "";
  const resetFees = $("promoteResetFeesChk")?.checked || false;

  if (!fromId || !toId) return toast("اختر الصف الحالي والصف الجديد أولاً", "err");
  if (fromId === toId) return toast("الصف الحالي والصف الجديد متطابقان", "err");

  const targets = state.students.filter((s) => s.classId === fromId);
  if (!targets.length) return toast("لا يوجد طلاب في الصف الحالي للترحيل", "err");

  const fromName = state.classes.find((c) => c.id === fromId)?.name || fromId;
  const toName = state.classes.find((c) => c.id === toId)?.name || toId;
  const feeNote = resetFees ? "\nمع تصفير الواصل وسجل الدفعات للعام الجديد." : "\nمع الإبقاء على بيانات الأقساط كما هي.";

  const ok = await confirmAction({
    title: "تأكيد ترحيل الطلاب",
    message: `سيتم ترحيل (${targets.length}) طالب من «${fromName}» إلى «${toName}».${feeNote}`,
    confirmText: "نعم، رحّل الطلاب",
    danger: resetFees
  });
  if (!ok) return;

  const btn = $("runPromoteBtn");
  btn.disabled = true;
  btn.textContent = "جاري ترحيل الطلاب...";

  try {
    for (let i = 0; i < targets.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = targets.slice(i, i + 400);
      chunk.forEach((stu) => {
        const patch = { classId: toId, updatedAt: serverTimestamp() };
        if (resetFees) {
          patch.paidFee = 0;
          patch.payments = [];
        }
        batch.update(doc(db, "students", stu.id), patch);
      });
      await batch.commit();
    }

    toast(`تم ترحيل ${targets.length} طالب إلى «${toName}» بنجاح 🎓`);
    if ($("promoteResetFeesChk")) $("promoteResetFeesChk").checked = false;
    await loadAdminDashboard();
  } catch (err) {
    toast("فشل الترحيل: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "🚀 ترحيل جميع طلاب الصف الآن";
  }
}

// ================== 9. إدارة الطلاب وأولياء الأمور والأقساط ==================
async function handleAddStudent(e) {
  e.preventDefault();
  const sid = getSid();
  const msg = $("addStudentMsg");
  hideAlert(msg);
  $("studentWaActionBox")?.classList.add("hidden");

  const sName = ($("sName").value || "").trim();
  const classId = $("sClassId").value || "";
  const parentMode = $("sParentMode").value;
  const totalFee = Number($("sTotalFee").value || 0);
  const paidFee = Number($("sPaidFee").value || 0);
  const busInfo = ($("sBusInfo").value || "").trim();

  if (!sName) return showAlert(msg, "يرجى كتابة اسم الطالب على الأقل");

  const btn = $("addStudentBtn");
  btn.disabled = true;

  try {
    let parentId = "";
    let parentName = "";
    let parentPhone = "";
    let parentAuthCreated = false;
    let createdLogin = "";
    let createdPass = "";

    if (parentMode === "existing") {
      parentId = $("existingParentSelect").value || "";
      const pObj = state.parents.find((p) => p.id === parentId);
      if (pObj) {
        parentName = pObj.name || "";
        parentPhone = pObj.phone || cleanLoginDisplay(pObj.email) || "";
        parentAuthCreated = pObj.authCreated !== false && !pObj.id.startsWith("draft_");
      }
    } else {
      parentName = ($("pName").value || "").trim();
      parentPhone = ($("pLogin").value || "").trim();
      const pPass = ($("pPass").value || "").trim();

      if (parentPhone && pPass) {
        const cred = await createAuthAccount(parentPhone, pPass);
        parentId = cred.uid;
        parentAuthCreated = true;
        createdLogin = parentPhone;
        createdPass = pPass;
        await setDoc(doc(db, "users", parentId), {
          role: "parent",
          schoolId: sid,
          isDisabled: false,
          name: parentName || `ولي أمر ${sName}`,
          phone: parentPhone,
          email: cred.email,
          authCreated: true,
          createdAt: serverTimestamp()
        });
      } else if (pPass && !parentPhone) {
        throw new Error("لتفعيل رمز الدخول يرجى إدخال رقم هاتف ولي الأمر");
      } else if (parentName || parentPhone) {
        parentId = `draft_p_${Date.now()}`;
        await setDoc(doc(db, "users", parentId), {
          role: "parent",
          schoolId: sid,
          isDisabled: false,
          name: parentName || `ولي أمر ${sName}`,
          phone: parentPhone,
          email: parentPhone ? toEmail(parentPhone) : "",
          authCreated: false,
          createdAt: serverTimestamp()
        });
      }
    }

    const initialPayments =
      paidFee > 0
        ? [
            {
              id: `pay_${Date.now()}`,
              amount: paidFee,
              date: todayISO(),
              receiver: state.profile?.name || "الإدارة",
              note: "الدفعة الافتتاحية عند التسجيل",
              receiptNo: `RCP-${Date.now().toString().slice(-6)}`
            }
          ]
        : [];

    await addDoc(collection(db, "students"), {
      schoolId: sid,
      name: sName,
      classId,
      parentId,
      parentName,
      parentPhone,
      parentAuthCreated,
      totalFee,
      paidFee,
      payments: initialPayments,
      busInfo,
      createdAt: serverTimestamp()
    });

    $("addStudentForm").reset();
    $("newParentFields").classList.remove("hidden");
    $("existingParentFields").classList.add("hidden");

    if (createdLogin && createdPass) {
      renderWaCredentialsBox("studentWaActionBox", {
        roleLabel: `ولي أمر الطالب ${sName}`,
        name: parentName || `ولي أمر ${sName}`,
        login: createdLogin,
        password: createdPass,
        phone: parentPhone
      });
    } else {
      showAlert(msg, "تم حفظ الطالب بنجاح (ويمكنك إكمال أو تفعيل حساب ولي الأمر لاحقاً من زر تعديل).", "ok");
    }

    toast("تم حفظ بيانات الطالب بنجاح");
    await loadAdminDashboard();
  } catch (err) {
    showAlert(msg, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderAdminStudents() {
  const box = $("adminStudentsList");
  if (!box) return;

  const classFilter = $("filterStudentsClass")?.value || "ALL";
  const debtFilter = $("filterStudentsDebt")?.value || "ALL";
  const q = normSearch($("searchAdminStudentsInput")?.value || "");

  const classMap = new Map(state.classes.map((c) => [c.id, c.name || c.code || c.id]));
  const parentMap = new Map(state.parents.map((p) => [p.id, p]));
  const schoolName = state.school?.name || "المدرسة";

  const filtered = state.students.filter((s) => {
    if (classFilter === "NONE" && s.classId) return false;
    if (classFilter !== "ALL" && classFilter !== "NONE" && s.classId !== classFilter) return false;

    const total = Number(s.totalFee || 0);
    const paid = Number(s.paidFee || 0);
    const rem = Math.max(0, total - paid);
    if (debtFilter === "DEBT" && rem <= 0) return false;
    if (debtFilter === "PAID" && (rem > 0 || total <= 0)) return false;

    if (!q) return true;
    const p = parentMap.get(s.parentId);
    const hay = normSearch(
      `${s.name || ""} ${classMap.get(s.classId) || ""} ${s.parentName || p?.name || ""} ${s.parentPhone || p?.phone || ""} ${s.busInfo || ""}`
    );
    return hay.includes(q);
  });

  if ($("adminClassStudentsCount")) $("adminClassStudentsCount").textContent = `${filtered.length} طالب`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد طلاب مطابقون للبحث أو الفلتر</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((s, idx) => {
      const p = parentMap.get(s.parentId);
      const clsName = s.classId ? classMap.get(s.classId) || s.classId : "بدون صف";
      const pName = s.parentName || p?.name || "غير محدد";
      const pPhone = s.parentPhone || p?.phone || cleanLoginDisplay(p?.email) || "";
      const isActive = Boolean(
        s.parentId && !s.parentId.startsWith("draft_") && (p ? p.authCreated !== false : s.parentAuthCreated !== false)
      );

      const total = Number(s.totalFee || 0);
      const paid = Number(s.paidFee || 0);
      const rem = Math.max(0, total - paid);
      const payCount = Array.isArray(s.payments) ? s.payments.length : 0;

      const debtMsg = [
        `السلام عليكم ورحمة الله وبركاته`,
        `تحية طيبة من إدارة ${schoolName} 🎓`,
        `تذكير ودي بخصوص الأقساط الدراسية للطالب: ${s.name}`,
        `القسط الكلي: ${formatMoney(total)} دينار`,
        `المبلغ الواصل: ${formatMoney(paid)} دينار`,
        `المبلغ المتبقي: ${formatMoney(rem)} دينار`,
        `شاكرين تعاونكم الدائم.`
      ].join("\n");

      const waDebtUrl = rem > 0 ? toWhatsAppUrl(pPhone, debtMsg) : "";
      const waNormalUrl = rem <= 0 ? toWhatsAppUrl(pPhone, `السلام عليكم، بخصوص الطالب ${s.name}`) : "";

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index ${rem > 0 ? "amber" : ""}">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(s.name)}</div>
              <div class="pcard-sub">🏫 ${esc(clsName)} • ${isActive ? "✅ حساب مفعّل" : "⏳ غير مفعّل"}</div>
            </div>
          </div>
          <span class="pcard-badge ${rem > 0 ? "warn" : ""}">${rem > 0 ? `متبقي ${formatMoney(rem)}` : "✅ خالص"}</span>
        </div>
        <div class="pcard-body">
          <div class="info-cell">
            <div class="info-lbl">ولي الأمر</div>
            <div class="info-val">${esc(pName)}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">رقم الهاتف</div>
            <div class="info-val">${esc(pPhone || "غير مضاف")}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">القسط / الواصل</div>
            <div class="info-val">${formatMoney(total)} / <span style="color:var(--success);">${formatMoney(paid)}</span></div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">الخط / النقل</div>
            <div class="info-val">${esc(s.busInfo || "—")}</div>
          </div>
        </div>
        <div class="pcard-foot">
          <button class="btn btn-primary btn-sm" data-open-pay="${esc(s.id)}">💵 الدفعات والوصل (${payCount})</button>
          ${waDebtUrl ? `<a href="${waDebtUrl}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 تذكير بالقسط</a>` : ""}
          ${waNormalUrl ? `<a href="${waNormalUrl}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          <button class="btn btn-outline btn-sm" data-edit-stu="${esc(s.id)}">✏️ تعديل${!isActive ? " / تفعيل" : ""}</button>
          <button class="btn btn-danger btn-sm" data-del-stu="${esc(s.id)}">🗑️</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-open-pay]").forEach((btn) => {
    btn.addEventListener("click", () => openPaymentModal(btn.dataset.openPay));
  });

  box.querySelectorAll("[data-edit-stu]").forEach((btn) => {
    btn.addEventListener("click", () => openEditStudentModal(btn.dataset.editStu));
  });

  box.querySelectorAll("[data-del-stu]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = state.students.find((x) => x.id === btn.dataset.delStu);
      const ok = await confirmAction({
        title: "حذف الطالب",
        message: `هل أنت متأكد من حذف بطاقة الطالب «${s?.name || "المحدد"}» نهائياً؟`,
        confirmText: "نعم، احذف الطالب",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "students", btn.dataset.delStu));
      toast("تم حذف الطالب");
      await loadAdminDashboard();
    });
  });
}

function updateEditRemainingPreview() {
  const total = Number($("esTotalFee").value || 0);
  const paid = Number($("esPaidFee").value || 0);
  const rem = Math.max(0, total - paid);
  $("esRemainingPreview").textContent = `المبلغ المتبقي: ${formatMoney(rem)} دينار`;
}

function openEditStudentModal(sid) {
  const s = state.students.find((x) => x.id === sid);
  if (!s) return;
  const p = state.parents.find((x) => x.id === s.parentId);
  const isActive = Boolean(
    s.parentId && !s.parentId.startsWith("draft_") && (p ? p.authCreated !== false : s.parentAuthCreated !== false)
  );

  $("esId").value = s.id;
  $("esOldClassId").value = s.classId || "";
  $("esParentId").value = s.parentId || "";
  $("esName").value = s.name || "";
  $("esNewClassId").innerHTML = classOptionsHtml(true);
  $("esNewClassId").value = s.classId || "";
  $("esParentName").value = s.parentName || p?.name || "";
  $("esParentPhone").value = s.parentPhone || p?.phone || cleanLoginDisplay(p?.email) || "";
  $("esParentNewPass").value = "";
  $("esParentPassWrap").classList.toggle("hidden", isActive);
  $("esTotalFee").value = Number(s.totalFee || 0);
  $("esPaidFee").value = Number(s.paidFee || 0);
  $("esBusInfo").value = s.busInfo || "";
  updateEditRemainingPreview();
  $("editStudentModal").classList.remove("hidden");
}

async function handleEditStudent(e) {
  e.preventDefault();
  const schoolId = getSid();
  const sid = $("esId").value;
  const oldParentId = $("esParentId").value;
  const name = ($("esName").value || "").trim() || "طالب";
  const classId = $("esNewClassId").value || "";
  const parentName = ($("esParentName").value || "").trim();
  const parentPhone = ($("esParentPhone").value || "").trim();
  const newPass = ($("esParentNewPass").value || "").trim();
  const totalFee = Number($("esTotalFee").value || 0);
  const paidFee = Number($("esPaidFee").value || 0);
  const busInfo = ($("esBusInfo").value || "").trim();

  let parentAuthCreated = Boolean(oldParentId && !oldParentId.startsWith("draft_"));
  if (!parentAuthCreated && newPass && !parentPhone) {
    return toast("أدخل رقم هاتف ولي الأمر لتفعيل الحساب", "err");
  }

  const ok = await confirmAction({
    title: "تأكيد تعديل بيانات الطالب",
    message: `هل أنت متأكد من حفظ التعديلات على بيانات الطالب «${name}» وولي أمره؟`,
    confirmText: "نعم، احفظ التعديلات"
  });
  if (!ok) return;

  const btn = $("saveEditStudentBtn");
  btn.disabled = true;

  try {
    let finalParentId = oldParentId;

    if (!parentAuthCreated && newPass) {
      const cred = await createAuthAccount(parentPhone, newPass);
      finalParentId = cred.uid;
      parentAuthCreated = true;

      await setDoc(doc(db, "users", finalParentId), {
        role: "parent",
        schoolId,
        isDisabled: false,
        name: parentName || `ولي أمر ${name}`,
        phone: parentPhone,
        email: cred.email,
        authCreated: true,
        updatedAt: serverTimestamp()
      });

      if (oldParentId && oldParentId.startsWith("draft_")) {
        const siblings = state.students.filter((st) => st.parentId === oldParentId && st.id !== sid);
        for (const sib of siblings) {
          await updateDoc(doc(db, "students", sib.id), {
            parentId: finalParentId,
            parentName,
            parentPhone,
            parentAuthCreated: true
          });
        }
        try {
          await deleteDoc(doc(db, "users", oldParentId));
        } catch (_) {}
      }

      renderWaCredentialsBox("studentWaActionBox", {
        roleLabel: `ولي أمر الطالب ${name}`,
        name: parentName || `ولي أمر ${name}`,
        login: parentPhone,
        password: newPass,
        phone: parentPhone
      });
    } else if (finalParentId) {
      try {
        await updateDoc(doc(db, "users", finalParentId), {
          name: parentName || `ولي أمر ${name}`,
          phone: parentPhone,
          updatedAt: serverTimestamp()
        });
      } catch (_) {}
    }

    await updateDoc(doc(db, "students", sid), {
      name,
      classId,
      parentId: finalParentId,
      parentName,
      parentPhone,
      parentAuthCreated,
      totalFee,
      paidFee,
      busInfo,
      updatedAt: serverTimestamp()
    });

    $("editStudentModal").classList.add("hidden");
    toast("تم تحديث بيانات الطالب بنجاح");
    await loadAdminDashboard();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

async function handleSyncPhones() {
  const parentMap = new Map(state.parents.map((p) => [p.id, p]));
  let updated = 0;
  for (const s of state.students) {
    const p = parentMap.get(s.parentId);
    if (!p) continue;
    const bestPhone = s.parentPhone || p.phone || cleanLoginDisplay(p.email) || "";
    const bestName = s.parentName || p.name || "";
    if (bestPhone && !s.parentPhone) {
      await updateDoc(doc(db, "students", s.id), { parentPhone: bestPhone, parentName: bestName });
      updated++;
    } else if (bestPhone && !p.phone) {
      await updateDoc(doc(db, "users", p.id), { phone: bestPhone });
      updated++;
    }
  }
  toast(updated ? `تمت مزامنة ${updated} رقم هاتف بنجاح` : "جميع الأرقام متزامنة بالفعل");
  if (updated) await loadAdminDashboard();
}

// ================== 10. نافذة سجل الدفعات وحفظ الوصل كصورة PNG ==================
function openPaymentModal(studentId) {
  const stu = state.students.find((s) => s.id === studentId);
  if (!stu) return;
  activePaymentStudentId = studentId;
  $("payStudentId").value = studentId;
  $("payAmountInput").value = "";
  $("payDateInput").value = todayISO();
  $("payReceiverInput").value = state.profile?.name || "الإدارة";
  $("payNoteInput").value = "";
  renderPaymentModalContent();
  $("paymentModal").classList.remove("hidden");
}

function renderPaymentModalContent() {
  const stu = state.students.find((s) => s.id === activePaymentStudentId);
  if (!stu) return;

  const clsName = state.classes.find((c) => c.id === stu.classId)?.name || stu.classId || "بدون صف";
  const total = Number(stu.totalFee || 0);
  const paid = Number(stu.paidFee || 0);
  const rem = Math.max(0, total - paid);
  const payments = Array.isArray(stu.payments) ? [...stu.payments].reverse() : [];

  $("payModalStudentTitle").textContent = `الطالب: ${stu.name} — الصف: ${clsName}`;
  $("paySummaryGrid").innerHTML = `
    <div class="stat-card"><div class="stat-num">${formatMoney(total)}</div><div class="stat-label">القسط الكلي</div></div>
    <div class="stat-card stat-green"><div class="stat-num">${formatMoney(paid)}</div><div class="stat-label">الواصل الكلي</div></div>
    <div class="stat-card ${rem > 0 ? "stat-red" : "stat-green"}"><div class="stat-num">${formatMoney(rem)}</div><div class="stat-label">المتبقي</div></div>
  `;

  const listBox = $("paymentsHistoryList");
  if (!payments.length) {
    listBox.innerHTML = `<div class="empty">لا توجد دفعات مسجلة بالتاريخ بعد</div>`;
    return;
  }

  listBox.innerHTML = payments
    .map(
      (p) => `
    <div class="pay-item-row">
      <div class="row-main">
        <h4>💵 ${formatMoney(p.amount)} دينار — <span style="color:var(--primary);">${esc(p.date || "")}</span></h4>
        <p>المستلم: ${esc(p.receiver || "الإدارة")} • رقم الوصل: ${esc(p.receiptNo || "—")}${p.note ? ` • ${esc(p.note)}` : ""}</p>
      </div>
      <div class="row-actions">
        <button type="button" class="btn btn-outline btn-sm" data-save-pay-img="${esc(p.id)}">🖼️ حفظ الوصل كصورة</button>
        <button type="button" class="btn btn-danger btn-sm" data-del-pay="${esc(p.id)}">🗑️</button>
      </div>
    </div>`
    )
    .join("");

  listBox.querySelectorAll("[data-save-pay-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pay = (stu.payments || []).find((x) => x.id === btn.dataset.savePayImg);
      if (!pay) return;
      downloadReceiptImage({
        studentName: stu.name,
        className: clsName,
        parentName: stu.parentName || "",
        totalFee: total,
        paidFee: paid,
        remainingFee: rem,
        paymentAmount: pay.amount,
        paymentDate: pay.date || todayISO(),
        receiptNo: pay.receiptNo || "",
        receiver: pay.receiver || "الإدارة",
        note: pay.note || ""
      });
    });
  });

  listBox.querySelectorAll("[data-del-pay]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.dataset.delPay;
      const oldList = Array.isArray(stu.payments) ? stu.payments : [];
      const removed = oldList.find((x) => x.id === targetId);

      const ok = await confirmAction({
        title: "حذف الدفعة المالية",
        message: `هل أنت متأكد من حذف دفعة بقيمة (${formatMoney(removed?.amount || 0)} دينار) وخصمها من المبلغ الواصل للطالب «${stu.name}»؟`,
        confirmText: "نعم، احذف الدفعة",
        danger: true
      });
      if (!ok) return;

      const nextList = oldList.filter((x) => x.id !== targetId);
      const nextPaid = Math.max(0, Number(stu.paidFee || 0) - Number(removed?.amount || 0));

      await updateDoc(doc(db, "students", stu.id), {
        paidFee: nextPaid,
        payments: nextList,
        updatedAt: serverTimestamp()
      });

      stu.paidFee = nextPaid;
      stu.payments = nextList;
      toast("تم حذف الدفعة وتحديث الرصيد");
      renderPaymentModalContent();
      renderAdminStudents();
    });
  });
}

async function handleAddPayment(e) {
  e.preventDefault();
  const stu = state.students.find((s) => s.id === activePaymentStudentId);
  if (!stu) return;

  const amount = Number($("payAmountInput").value || 0);
  if (amount <= 0) return toast("أدخل مبلغ الدفعة بشكل صحيح", "err");

  const date = $("payDateInput").value || todayISO();
  const receiver = ($("payReceiverInput").value || "").trim() || state.profile?.name || "الإدارة";
  const note = ($("payNoteInput").value || "").trim();

  const newPayment = {
    id: `pay_${Date.now()}`,
    amount,
    date,
    receiver,
    note,
    receiptNo: `RCP-${Date.now().toString().slice(-6)}`
  };

  const nextPayments = [...(Array.isArray(stu.payments) ? stu.payments : []), newPayment];
  const nextPaid = Number(stu.paidFee || 0) + amount;

  const btn = $("savePaymentBtn");
  btn.disabled = true;

  try {
    await updateDoc(doc(db, "students", stu.id), {
      paidFee: nextPaid,
      payments: nextPayments,
      updatedAt: serverTimestamp()
    });

    stu.paidFee = nextPaid;
    stu.payments = nextPayments;
    $("payAmountInput").value = "";
    $("payNoteInput").value = "";
    toast("تم تسجيل الدفعة بنجاح؛ يمكنك حفظ الوصل كصورة من القائمة بالأسفل");
    renderPaymentModalContent();
    renderAdminStudents();
  } catch (err) {
    toast("فشل تسجيل الدفعة: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

function handleSaveOverallReceipt() {
  const stu = state.students.find((s) => s.id === activePaymentStudentId);
  if (!stu) return;
  const clsName = state.classes.find((c) => c.id === stu.classId)?.name || stu.classId || "بدون صف";
  const total = Number(stu.totalFee || 0);
  const paid = Number(stu.paidFee || 0);
  const rem = Math.max(0, total - paid);

  downloadReceiptImage({
    studentName: stu.name,
    className: clsName,
    parentName: stu.parentName || "",
    totalFee: total,
    paidFee: paid,
    remainingFee: rem,
    paymentAmount: null,
    paymentDate: todayISO(),
    receiptNo: `SUM-${Date.now().toString().slice(-6)}`,
    receiver: state.profile?.name || "الإدارة",
    note: "كشف خلاصة الأقساط المستلمة حتى تاريخه"
  });
}

// ================== 11. استيراد الطلاب من Excel / CSV ==================
function downloadCsvTemplate() {
  const headers = ["اسم_الطالب", "رمز_الصف", "اسم_ولي_الأمر", "رقم_الهاتف", "رمز_الدخول", "القسط_الكلي", "الواصل", "الخط"];
  const sample = ["علي محمد حسين", "1A", "أبو علي", "07701234567", "123456", "500000", "250000", "أبو سجاد"];
  const csv = "\uFEFF" + headers.join(",") + "\n" + sample.join(",") + "\n";
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "قالب_استيراد_الطلاب.csv";
  a.click();
}

async function handleCsvImport() {
  const sid = getSid();
  const file = $("csvFileInput")?.files[0];
  const log = $("csvImportLog");
  if (!file) return toast("اختر ملف CSV أولاً", "err");

  const btn = $("startCsvImportBtn");
  btn.disabled = true;
  log.innerHTML = `<div class="alert alert-info">جاري قراءة الملف واستيراد الطلاب...</div>`;

  try {
    const text = await file.text();
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error("الملف لا يحتوي على بيانات كافية");

    const parentPhoneCache = new Map();
    state.parents.forEach((p) => {
      const ph = (p.phone || cleanLoginDisplay(p.email) || "").trim();
      if (ph) parentPhoneCache.set(ph, { id: p.id, name: p.name, authCreated: p.authCreated !== false && !p.id.startsWith("draft_") });
    });

    const resolveClassId = (rawCode) => {
      if (!rawCode) return "";
      const found = state.classes.find(
        (c) => c.id === rawCode || c.code === rawCode || c.id === `${sid}_${rawCode}` || c.name === rawCode
      );
      return found ? found.id : "";
    };

    let okCount = 0;
    const logs = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
      const [sName, rawClassCode, pName, pPhone, pPass, totalStr, paidStr, busInfo] = cols;
      if (!sName) continue;

      const resolvedClassId = resolveClassId(rawClassCode);
      let parentId = "";
      let parentAuthCreated = false;

      if (pPhone && parentPhoneCache.has(pPhone)) {
        const cached = parentPhoneCache.get(pPhone);
        parentId = cached.id;
        parentAuthCreated = cached.authCreated;
      } else if (pPhone && pPass && pPass.length >= 6) {
        try {
          const cred = await createAuthAccount(pPhone, pPass);
          parentId = cred.uid;
          parentAuthCreated = true;
          await setDoc(doc(db, "users", parentId), {
            role: "parent",
            schoolId: sid,
            isDisabled: false,
            name: pName || `ولي أمر ${sName}`,
            phone: pPhone,
            email: cred.email,
            authCreated: true,
            createdAt: serverTimestamp()
          });
          parentPhoneCache.set(pPhone, { id: parentId, name: pName, authCreated: true });
        } catch (err) {
          logs.push(`⚠️ سطر ${i + 1} (${sName}): ${translateAuthError(err)} — تم حفظه بدون تفعيل حساب.`);
        }
      }

      if (!parentId && (pName || pPhone)) {
        parentId = `draft_p_${Date.now()}_${i}`;
        await setDoc(doc(db, "users", parentId), {
          role: "parent",
          schoolId: sid,
          isDisabled: false,
          name: pName || `ولي أمر ${sName}`,
          phone: pPhone || "",
          email: pPhone ? toEmail(pPhone) : "",
          authCreated: false,
          createdAt: serverTimestamp()
        });
        if (pPhone) parentPhoneCache.set(pPhone, { id: parentId, name: pName, authCreated: false });
      }

      const totalFee = Number(totalStr || 0);
      const paidFee = Number(paidStr || 0);
      await addDoc(collection(db, "students"), {
        schoolId: sid,
        name: sName,
        classId: resolvedClassId,
        parentId,
        parentName: pName || "",
        parentPhone: pPhone || "",
        parentAuthCreated,
        totalFee,
        paidFee,
        payments:
          paidFee > 0
            ? [{ id: `pay_${Date.now()}_${i}`, amount: paidFee, date: todayISO(), receiver: "استيراد Excel", note: "", receiptNo: `IMP-${i}` }]
            : [],
        busInfo: busInfo || "",
        createdAt: serverTimestamp()
      });

      okCount++;
    }

    log.innerHTML =
      `<div class="alert alert-ok">✅ تم استيراد ${okCount} طالب بنجاح.</div>` +
      logs.map((l) => `<div style="margin-bottom:4px; color:var(--warn);">${esc(l)}</div>`).join("");
    toast(`تم استيراد ${okCount} طالب`);
    await loadAdminDashboard();
  } catch (err) {
    log.innerHTML = `<div class="alert alert-err">فشل الاستيراد: ${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}
