import {
  db,
  state,
  $,
  esc,
  normSearch,
  toast,
  showAlert,
  hideAlert,
  toEmail,
  cleanLoginDisplay,
  formatDateTime,
  formatMoney,
  toWhatsAppUrl,
  createAuthAccount,
  translateAuthError,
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
  orderBy,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  arrayRemove
} from "./core.js";

let adminInitialized = false;
let onPreviewClassCallback = null;

export function setPreviewClassHandler(fn) {
  onPreviewClassCallback = fn;
}

// ================== 1. تهيئة أحداث لوحة المدير ==================
export function initAdminModule() {
  if (adminInitialized) return;
  adminInitialized = true;

  // التنقل بين تبويبات المدير
  document.querySelectorAll("[data-admtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.admtab;
      document.querySelectorAll("[data-admtab]").forEach((b) => b.classList.toggle("active", b === btn));
      ["overview", "teachers", "classes", "students", "import"].forEach((t) => {
        $(`admtab-${t}`)?.classList.toggle("hidden", t !== tab);
      });
    });
  });

  // --- التبليغات العامة ---
  $("adminAnnForm")?.addEventListener("submit", handleAddAnnouncement);
  $("searchAnnInput")?.addEventListener("input", renderAnnouncementsAdmin);

  // --- التنظيف ---
  $("runCleanupBtn")?.addEventListener("click", handleRunCleanup);

  // --- المعلمون (إضافة + مواد متعددة + بحث + تعديل) ---
  $("addTeacherAssignBtn")?.addEventListener("click", () => {
    appendAssignmentRow($("tAssignmentsList"));
  });
  $("addTeacherForm")?.addEventListener("submit", handleAddTeacher);
  $("searchTeachersInput")?.addEventListener("input", renderTeachersAdmin);

  $("etAddAssignBtn")?.addEventListener("click", () => {
    appendAssignmentRow($("etAssignmentsList"));
  });
  $("editTeacherForm")?.addEventListener("submit", handleSaveEditTeacher);
  $("closeEditTeacherBtn")?.addEventListener("click", () => $("editTeacherModal").classList.add("hidden"));

  // --- الصفوف (إضافة + بحث + تعديل) ---
  $("addClassForm")?.addEventListener("submit", handleAddClass);
  $("searchClassesInput")?.addEventListener("input", renderClassesAdmin);
  $("editClassForm")?.addEventListener("submit", handleSaveEditClass);
  $("closeEditClassBtn")?.addEventListener("click", () => $("editClassModal").classList.add("hidden"));

  // --- الطلاب وولي الأمر (خانة واحدة شاملة + بحث + تعديل + مزامنة واتساب) ---
  $("sParentMode")?.addEventListener("change", () => {
    const isExisting = $("sParentMode").value === "existing";
    $("newParentFields").classList.toggle("hidden", isExisting);
    $("existingParentFields").classList.toggle("hidden", !isExisting);
  });
  $("addStudentForm")?.addEventListener("submit", handleAddStudent);
  $("filterStudentsClass")?.addEventListener("change", renderStudentsAdmin);
  $("searchAdminStudentsInput")?.addEventListener("input", renderStudentsAdmin);
  $("syncPhonesBtn")?.addEventListener("click", handleSyncWhatsAppPhones);

  // نافذة تعديل الطالب + معاينة المتبقي من القسط
  const updateRemPreview = () => {
    const total = Number($("esTotalFee").value || 0);
    const paid = Number($("esPaidFee").value || 0);
    const rem = Math.max(0, total - paid);
    $("esRemainingPreview").textContent = `المتبقي من القسط: ${formatMoney(rem)}`;
  };
  $("esTotalFee")?.addEventListener("input", updateRemPreview);
  $("esPaidFee")?.addEventListener("input", updateRemPreview);
  $("editStudentForm")?.addEventListener("submit", handleSaveEditStudent);
  $("closeEditStudentBtn")?.addEventListener("click", () => $("editStudentModal").classList.add("hidden"));

  // --- استيراد Excel / CSV ---
  $("downloadCsvTemplateBtn")?.addEventListener("click", downloadCsvTemplate);
  $("startCsvImportBtn")?.addEventListener("click", handleCsvImport);
}

// ================== 2. تحميل وتحديث كامل بيانات لوحة المدير ==================
export async function loadAdminDashboard() {
  initAdminModule();
  await refreshAllAdminCaches();
  // إضافة صف افتراضي واحد فارغ لمادة المعلم إذا كانت القائمة فارغة
  if ($("tAssignmentsList") && !$("tAssignmentsList").children.length) {
    appendAssignmentRow($("tAssignmentsList"));
  }
}

export async function refreshAllAdminCaches() {
  const [clsSnap, usersSnap, stuSnap, annSnap] = await Promise.all([
    getDocs(collection(db, "classes")),
    getDocs(collection(db, "users")),
    getDocs(collection(db, "students")),
    getDocs(query(collection(db, "announcements"), orderBy("createdAt", "desc")))
  ]);

  state.classes = clsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, "ar"));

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

  state.announcements = annSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // تحديث الإحصائيات
  if ($("statClasses")) $("statClasses").textContent = state.classes.length;
  if ($("statTeachers")) $("statTeachers").textContent = state.teachers.length;
  if ($("statStudents")) $("statStudents").textContent = state.students.length;
  if ($("statAnnouncements")) $("statAnnouncements").textContent = state.announcements.length;

  populateAdminDropdowns();
  renderGlobalAnnouncements(state.announcements);
  renderAnnouncementsAdmin();
  renderTeachersAdmin();
  renderClassesAdmin();
  renderStudentsAdmin();
}

function populateAdminDropdowns() {
  // قائمة الصفوف لإضافة طالب
  const clsOptions =
    `<option value="">— بدون صف حالياً (يُكمل لاحقاً) —</option>` +
    state.classes.map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.id)} (${esc(c.id)})</option>`).join("");
  if ($("sClassId")) $("sClassId").innerHTML = clsOptions;
  if ($("esNewClassId")) $("esNewClassId").innerHTML = clsOptions;

  // فلتر الصفوف للطلاب
  if ($("filterStudentsClass")) {
    const prev = $("filterStudentsClass").value;
    $("filterStudentsClass").innerHTML =
      `<option value="ALL">كل الصفوف (${state.students.length})</option>` +
      `<option value="UNASSIGNED">بدون صف</option>` +
      state.classes.map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.id)}</option>`).join("");
    if (prev) $("filterStudentsClass").value = prev;
  }

  // قائمة أولياء الأمور للإخوة
  if ($("existingParentSelect")) {
    $("existingParentSelect").innerHTML =
      `<option value="">— اختر ولي أمر —</option>` +
      state.parents
        .map(
          (p) =>
            `<option value="${esc(p.id)}">${esc(p.name || "ولي أمر بدون اسم")} — ${esc(
              p.phone || cleanLoginDisplay(p.email) || "بدون رقم"
            )}</option>`
        )
        .join("");
  }

  // معلم الصف الرئيسي + معلمو المواد لإنشاء صف
  const tOptions =
    `<option value="">— بدون معلم رئيسي حالياً —</option>` +
    state.teachers.map((t) => `<option value="${esc(t.id)}">${esc(t.name || "معلم بدون اسم")}</option>`).join("");
  if ($("cPrimaryTeacher")) $("cPrimaryTeacher").innerHTML = tOptions;

  if ($("cExtraTeachersCheckboxes")) {
    $("cExtraTeachersCheckboxes").innerHTML = state.teachers.length
      ? state.teachers
          .map(
            (t) => `
          <label class="checkbox-pill">
            <input type="checkbox" value="${esc(t.id)}" />
            <span>${esc(t.name || "معلم بدون اسم")}</span>
          </label>`
          )
          .join("")
      : `<span class="hint-text">لا يوجد معلمون بعد</span>`;
  }

  // تحديث قوائم الصفوف داخل صفوف مواد المعلم المفتوحة حالياً
  refreshAssignmentSelects($("tAssignmentsList"));
}

// ================== 3. التبليغات العامة ==================
async function handleAddAnnouncement(e) {
  e.preventDefault();
  const text = ($("annText").value || "").trim();
  if (!text) return toast("اكتب نص التبليغ أولاً", "err");
  try {
    await addDoc(collection(db, "announcements"), {
      text,
      authorName: state.profile?.name || "الإدارة",
      createdAt: serverTimestamp()
    });
    $("annText").value = "";
    toast("تم نشر التبليغ العام");
    await refreshAllAdminCaches();
  } catch (err) {
    toast("فشل النشر: " + err.message, "err");
  }
}

function renderAnnouncementsAdmin() {
  const box = $("adminAnnList");
  if (!box) return;
  const q = normSearch($("searchAnnInput")?.value || "");
  const list = state.announcements.filter((a) => !q || normSearch(a.text).includes(q));
  if (!list.length) {
    box.innerHTML = `<div class="empty">لا توجد تبليغات مطابقة</div>`;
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
      if (!confirm("هل تريد حذف هذا التبليغ؟")) return;
      await deleteDoc(doc(db, "announcements", btn.dataset.delAnn));
      toast("تم حذف التبليغ");
      await refreshAllAdminCaches();
    });
  });
}

// ================== 4. أداة تنظيف المساحة ==================
async function handleRunCleanup() {
  const days = Math.max(1, Number($("cleanupDays").value || 15));
  const cleanMsgs = $("cleanMessagesChk").checked;
  const cleanPosts = $("cleanPostsChk").checked;
  if (!cleanMsgs && !cleanPosts) return toast("اختر نوعاً واحداً على الأقل للتنظيف", "err");
  if (!confirm(`سيتم حذف العناصر الأقدم من ${days} يوماً فقط. هل تريد المتابعة؟`)) return;

  const btn = $("runCleanupBtn");
  const log = $("cleanupLog");
  btn.disabled = true;
  log.innerHTML = `<div class="alert alert-info">جاري الفحص والتنظيف...</div>`;

  try {
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    let deletedPosts = 0;
    let deletedMsgs = 0;

    if (cleanPosts) {
      const snap = await getDocs(collection(db, "posts"));
      for (const d of snap.docs) {
        const ts = d.data().createdAt?.toMillis?.() || 0;
        if (ts && ts < cutoffMs) {
          await deleteDoc(doc(db, "posts", d.id));
          deletedPosts++;
        }
      }
    }

    if (cleanMsgs) {
      const chatSnap = await getDocs(collection(db, "chats"));
      for (const chatDoc of chatSnap.docs) {
        const msgSnap = await getDocs(collection(db, "chats", chatDoc.id, "messages"));
        for (const m of msgSnap.docs) {
          const ts = m.data().createdAt?.toMillis?.() || 0;
          if (ts && ts < cutoffMs) {
            await deleteDoc(doc(db, "chats", chatDoc.id, "messages", m.id));
            deletedMsgs++;
          }
        }
      }
    }

    await setDoc(doc(db, "settings", "school"), { lastCleanup: serverTimestamp() }, { merge: true });
    log.innerHTML = `<div class="alert alert-ok">✅ اكتمل التنظيف: حُذف ${deletedPosts} منشور/واجب و ${deletedMsgs} رسالة قديمة.</div>`;
    toast("تم تنظيف المساحة بنجاح");
  } catch (err) {
    log.innerHTML = `<div class="alert alert-err">فشل التنظيف: ${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

// ================== 5. المعلمون (أكثر من مادة + صف لكل مادة + بدون حقول إجبارية) ==================
function buildClassSelectHtml(selectedClassId = "") {
  return (
    `<option value="">— اختر الصف (اختياري) —</option>` +
    state.classes
      .map(
        (c) =>
          `<option value="${esc(c.id)}" ${c.id === selectedClassId ? "selected" : ""}>${esc(c.name || c.id)}</option>`
      )
      .join("")
  );
}

function appendAssignmentRow(container, subjectVal = "", classIdVal = "") {
  if (!container) return;
  const row = document.createElement("div");
  row.className = "dyn-row";
  row.innerHTML = `
    <input type="text" class="assign-subject" placeholder="اسم المادة (مثال: الرياضيات)" value="${esc(subjectVal)}" />
    <select class="assign-class">${buildClassSelectHtml(classIdVal)}</select>
    <button type="button" class="btn btn-danger btn-sm assign-remove" title="حذف">✕</button>
  `;
  row.querySelector(".assign-remove").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

function refreshAssignmentSelects(container) {
  if (!container) return;
  container.querySelectorAll(".assign-class").forEach((sel) => {
    const val = sel.value;
    sel.innerHTML = buildClassSelectHtml(val);
  });
}

function readAssignmentsFrom(container) {
  const rows = [];
  if (!container) return rows;
  container.querySelectorAll(".dyn-row").forEach((row) => {
    const subject = (row.querySelector(".assign-subject")?.value || "").trim();
    const classId = (row.querySelector(".assign-class")?.value || "").trim();
    if (subject || classId) {
      const clsObj = state.classes.find((c) => c.id === classId);
      rows.push({
        subject: subject || "مادة غير محددة",
        classId,
        className: clsObj ? clsObj.name || clsObj.id : ""
      });
    }
  });
  return rows;
}

// ربط المعلم تلقائياً بالصفوف المختارة في جدوله
async function syncTeacherToClasses(teacherId, newAssignments = [], oldAssignments = []) {
  const newClassIds = [...new Set(newAssignments.map((a) => a.classId).filter(Boolean))];
  const oldClassIds = [...new Set(oldAssignments.map((a) => a.classId).filter(Boolean))];

  for (const cid of newClassIds) {
    try {
      await updateDoc(doc(db, "classes", cid), { teacherIds: arrayUnion(teacherId) });
    } catch (_) {}
  }
  for (const cid of oldClassIds) {
    if (!newClassIds.includes(cid)) {
      const cls = state.classes.find((c) => c.id === cid);
      if (cls && cls.teacherId !== teacherId) {
        try {
          await updateDoc(doc(db, "classes", cid), { teacherIds: arrayRemove(teacherId) });
        } catch (_) {}
      }
    }
  }
}

async function handleAddTeacher(e) {
  e.preventDefault();
  const msgEl = $("addTeacherMsg");
  hideAlert(msgEl);

  const name = ($("tName").value || "").trim();
  const loginRaw = ($("tLogin").value || "").trim();
  const pass = ($("tPass").value || "").trim();
  const assignments = readAssignmentsFrom($("tAssignmentsList"));

  if (!name && !loginRaw && !assignments.length) {
    return showAlert(msgEl, "أدخل معلومة واحدة على الأقل (مثل الاسم أو الهاتف) لحفظ السجل");
  }

  const btn = $("addTeacherBtn");
  btn.disabled = true;

  try {
    let uid = "";
    let email = loginRaw ? toEmail(loginRaw) : "";
    let hasAccount = false;

    if (loginRaw && pass.length >= 6) {
      const acc = await createAuthAccount(loginRaw, pass);
      uid = acc.uid;
      email = acc.email;
      hasAccount = true;
    } else if (pass && pass.length < 6) {
      showAlert(msgEl, "ملاحظة: كلمة المرور أقل من 6 أحرف؛ تم حفظ بيانات المعلم بدون تفعيل الدخول ويمكنك تفعيله لاحقاً من زر تعديل.", "info");
    }

    const subjectsList = [...new Set(assignments.map((a) => a.subject).filter(Boolean))];
    const teacherDoc = {
      role: "teacher",
      name: name || "معلم (بيانات ناقصة)",
      phone: loginRaw,
      email,
      hasAccount,
      assignments,
      subject: subjectsList.join("، "),
      createdAt: serverTimestamp()
    };

    if (uid) {
      await setDoc(doc(db, "users", uid), teacherDoc);
    } else {
      const ref = await addDoc(collection(db, "users"), teacherDoc);
      uid = ref.id;
    }

    await syncTeacherToClasses(uid, assignments, []);

    $("addTeacherForm").reset();
    $("tAssignmentsList").innerHTML = "";
    appendAssignmentRow($("tAssignmentsList"));
    toast(hasAccount ? "تم إنشاء حساب المعلم وحفظ مواده بنجاح" : "تم حفظ المعلم (يمكن إكمال حسابه لاحقاً)");
    await refreshAllAdminCaches();
  } catch (err) {
    showAlert(msgEl, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderTeachersAdmin() {
  const box = $("adminTeachersList");
  if (!box) return;
  const q = normSearch($("searchTeachersInput")?.value || "");

  const filtered = state.teachers.filter((t) => {
    if (!q) return true;
    const assignsText = (t.assignments || [])
      .map((a) => {
        const c = state.classes.find((x) => x.id === a.classId);
        return `${a.subject || ""} ${c?.name || a.className || ""} ${a.classId || ""}`;
      })
      .join(" ");
    const hay = normSearch(`${t.name || ""} ${t.phone || ""} ${cleanLoginDisplay(t.email)} ${t.subject || ""} ${assignsText}`);
    return hay.includes(q);
  });

  if ($("teachersCountBadge")) $("teachersCountBadge").textContent = `${filtered.length} معلم`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد معلمون مطابقون للبحث</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((t, idx) => {
      const assigns = Array.isArray(t.assignments) ? t.assignments : [];
      const loginTxt = t.phone || cleanLoginDisplay(t.email) || "غير مضاف";
      const wa = toWhatsAppUrl(t.phone || cleanLoginDisplay(t.email));
      const accBadge = t.hasAccount !== false && t.email
        ? `<span class="pcard-badge">حساب مفعّل</span>`
        : `<span class="pcard-badge warn">بحاجة لإكمال</span>`;

      const pillsHtml = assigns.length
        ? assigns
            .map((a) => {
              const cls = state.classes.find((c) => c.id === a.classId);
              const clsLabel = cls ? cls.name || cls.id : a.className || "صف غير محدد";
              return `<span class="mini-pill">📘 ${esc(a.subject)} • 🏫 ${esc(clsLabel)}</span>`;
            })
            .join("")
        : t.subject
        ? `<span class="mini-pill">📘 ${esc(t.subject)}</span>`
        : `<span class="hint-text">لم تُحدد مواد بعد</span>`;

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(t.name || "بدون اسم")}</div>
              <div class="pcard-sub">الدخول: ${esc(loginTxt)}</div>
            </div>
          </div>
          ${accBadge}
        </div>
        <div class="pcard-body">
          <div class="info-cell full">
            <div class="info-lbl">المواد والصفوف (${assigns.length})</div>
            <div class="mini-pills">${pillsHtml}</div>
          </div>
        </div>
        <div class="pcard-foot">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          <button class="btn btn-outline btn-sm" data-edit-teacher="${esc(t.id)}">✏️ تعديل / إكمال</button>
          <button class="btn btn-danger btn-sm" data-del-teacher="${esc(t.id)}">🗑️ حذف</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-edit-teacher]").forEach((btn) => {
    btn.addEventListener("click", () => openEditTeacherModal(btn.dataset.editTeacher));
  });
  box.querySelectorAll("[data-del-teacher]").forEach((btn) => {
    btn.addEventListener("click", () => handleDeleteTeacher(btn.dataset.delTeacher));
  });
}

function openEditTeacherModal(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!t) return;
  $("etId").value = t.id;
  $("etName").value = t.name || "";
  $("etPhone").value = t.phone || cleanLoginDisplay(t.email) || "";
  $("etNewPass").value = "";

  // إظهار خانة كلمة المرور إذا لم يكن للمعلم حساب دخول مفعّل بعد
  const needsActivation = t.hasAccount === false || !t.email;
  $("etPassWrap").classList.toggle("hidden", !needsActivation);

  const list = $("etAssignmentsList");
  list.innerHTML = "";
  const assigns = Array.isArray(t.assignments) && t.assignments.length
    ? t.assignments
    : t.subject
    ? [{ subject: t.subject, classId: "" }]
    : [];
  if (assigns.length) {
    assigns.forEach((a) => appendAssignmentRow(list, a.subject || "", a.classId || ""));
  } else {
    appendAssignmentRow(list);
  }
  $("editTeacherModal").classList.remove("hidden");
}

async function handleSaveEditTeacher(e) {
  e.preventDefault();
  const oldId = $("etId").value;
  const oldTeacher = state.teachers.find((x) => x.id === oldId);
  if (!oldTeacher) return;

  const btn = $("saveEditTeacherBtn");
  btn.disabled = true;

  try {
    const name = ($("etName").value || "").trim() || "معلم (بيانات ناقصة)";
    const phone = ($("etPhone").value || "").trim();
    const newPass = ($("etNewPass").value || "").trim();
    const assignments = readAssignmentsFrom($("etAssignmentsList"));
    const subjectsList = [...new Set(assignments.map((a) => a.subject).filter(Boolean))];

    let targetId = oldId;
    let email = oldTeacher.email || (phone ? toEmail(phone) : "");
    let hasAccount = oldTeacher.hasAccount !== false && !!oldTeacher.email;

    // تفعيل حساب الدخول لاحقاً إذا أدخل كلمة مرور
    if (!hasAccount && phone && newPass.length >= 6) {
      const acc = await createAuthAccount(phone, newPass);
      targetId = acc.uid;
      email = acc.email;
      hasAccount = true;
    }

    const updatedData = {
      role: "teacher",
      name,
      phone,
      email,
      hasAccount,
      assignments,
      subject: subjectsList.join("، "),
      updatedAt: serverTimestamp()
    };

    if (targetId !== oldId) {
      await setDoc(doc(db, "users", targetId), { ...oldTeacher, ...updatedData, createdAt: oldTeacher.createdAt || serverTimestamp() });
      await deleteDoc(doc(db, "users", oldId));
      // تحديث مراجع الصفوف إلى المعرف الجديد
      for (const c of state.classes) {
        const patch = {};
        if (c.teacherId === oldId) patch.teacherId = targetId;
        if (Array.isArray(c.teacherIds) && c.teacherIds.includes(oldId)) {
          patch.teacherIds = c.teacherIds.map((id) => (id === oldId ? targetId : id));
        }
        if (Object.keys(patch).length) await updateDoc(doc(db, "classes", c.id), patch);
      }
    } else {
      await updateDoc(doc(db, "users", oldId), updatedData);
    }

    await syncTeacherToClasses(targetId, assignments, oldTeacher.assignments || []);
    $("editTeacherModal").classList.add("hidden");
    toast("تم حفظ تعديلات المعلم بنجاح");
    await refreshAllAdminCaches();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

async function handleDeleteTeacher(teacherId) {
  const t = state.teachers.find((x) => x.id === teacherId);
  if (!confirm(`هل تريد حذف المعلم "${t?.name || ""}" من النظام؟`)) return;
  try {
    await deleteDoc(doc(db, "users", teacherId));
    for (const c of state.classes) {
      const patch = {};
      if (c.teacherId === teacherId) patch.teacherId = "";
      if (Array.isArray(c.teacherIds) && c.teacherIds.includes(teacherId)) {
        patch.teacherIds = c.teacherIds.filter((id) => id !== teacherId);
      }
      if (Object.keys(patch).length) await updateDoc(doc(db, "classes", c.id), patch);
    }
    toast("تم حذف المعلم");
    await refreshAllAdminCaches();
  } catch (err) {
    toast("فشل الحذف: " + err.message, "err");
  }
}

// ================== 6. الصفوف والشعب ==================
async function handleAddClass(e) {
  e.preventDefault();
  const msgEl = $("addClassMsg");
  hideAlert(msgEl);

  const rawId = ($("cId").value || "").trim().replace(/[^\w\-]/g, "");
  const name = ($("cName").value || "").trim();
  const primaryTeacher = $("cPrimaryTeacher").value || "";
  const extraIds = [...$("cExtraTeachersCheckboxes").querySelectorAll("input:checked")].map((i) => i.value);

  if (!rawId && !name) {
    return showAlert(msgEl, "اكتب اسم الصف أو رمزه على الأقل");
  }

  const classId = rawId || `CLS_${Date.now().toString(36).toUpperCase()}`;
  const teacherIds = [...new Set([primaryTeacher, ...extraIds].filter(Boolean))];
  const btn = $("addClassBtn");
  btn.disabled = true;

  try {
    await setDoc(
      doc(db, "classes", classId),
      {
        name: name || classId,
        teacherId: primaryTeacher,
        teacherIds,
        createdAt: serverTimestamp()
      },
      { merge: true }
    );
    $("addClassForm").reset();
    toast("تم حفظ الصف بنجاح");
    await refreshAllAdminCaches();
  } catch (err) {
    showAlert(msgEl, "فشل حفظ الصف: " + err.message);
  } finally {
    btn.disabled = false;
  }
}

function renderClassesAdmin() {
  const box = $("adminClassesList");
  if (!box) return;
  const q = normSearch($("searchClassesInput")?.value || "");

  const filtered = state.classes.filter((c) => {
    if (!q) return true;
    const tNames = (c.teacherIds || [])
      .map((id) => state.teachers.find((t) => t.id === id)?.name || "")
      .join(" ");
    const mainT = state.teachers.find((t) => t.id === c.teacherId)?.name || "";
    return normSearch(`${c.name || ""} ${c.id} ${mainT} ${tNames}`).includes(q);
  });

  if ($("classesCountBadge")) $("classesCountBadge").textContent = `${filtered.length} صف`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا توجد صفوف مطابقة للبحث</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((c, idx) => {
      const stuCount = state.students.filter((s) => s.classId === c.id).length;
      const mainT = state.teachers.find((t) => t.id === c.teacherId);
      const linkedTeachers = [...new Set([c.teacherId, ...(c.teacherIds || [])].filter(Boolean))]
        .map((id) => state.teachers.find((t) => t.id === id))
        .filter(Boolean);

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index sky">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(c.name || c.id)}</div>
              <div class="pcard-sub">الرمز: ${esc(c.id)}</div>
            </div>
          </div>
          <span class="pcard-badge">${stuCount} طالب</span>
        </div>
        <div class="pcard-body">
          <div class="info-cell full">
            <div class="info-lbl">معلم الصف الرئيسي</div>
            <div class="info-val">${esc(mainT?.name || "غير محدد")}</div>
          </div>
          <div class="info-cell full">
            <div class="info-lbl">معلمو المواد المرتبطون (${linkedTeachers.length})</div>
            <div class="mini-pills">
              ${
                linkedTeachers.length
                  ? linkedTeachers.map((t) => `<span class="mini-pill">👨‍🏫 ${esc(t.name)}</span>`).join("")
                  : `<span class="hint-text">لا يوجد</span>`
              }
            </div>
          </div>
        </div>
        <div class="pcard-foot">
          <button class="btn btn-primary btn-sm" data-open-class="${esc(c.id)}">👁️ دخول الصف</button>
          <button class="btn btn-outline btn-sm" data-edit-class="${esc(c.id)}">✏️ تعديل</button>
          <button class="btn btn-danger btn-sm" data-del-class="${esc(c.id)}">🗑️ حذف</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-open-class]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (onPreviewClassCallback) onPreviewClassCallback(btn.dataset.openClass);
    });
  });
  box.querySelectorAll("[data-edit-class]").forEach((btn) => {
    btn.addEventListener("click", () => openEditClassModal(btn.dataset.editClass));
  });
  box.querySelectorAll("[data-del-class]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cid = btn.dataset.delClass;
      if (!confirm(`هل تريد حذف الصف "${cid}"؟ لن يتم حذف الطلاب بل سيبقون بدون صف.`)) return;
      await deleteDoc(doc(db, "classes", cid));
      toast("تم حذف الصف");
      await refreshAllAdminCaches();
    });
  });
}

function openEditClassModal(classId) {
  const c = state.classes.find((x) => x.id === classId);
  if (!c) return;
  $("ecId").value = c.id;
  $("ecIdBadge").textContent = c.id;
  $("ecName").value = c.name || "";

  $("ecPrimaryTeacher").innerHTML =
    `<option value="">— بدون معلم رئيسي —</option>` +
    state.teachers
      .map((t) => `<option value="${esc(t.id)}" ${t.id === c.teacherId ? "selected" : ""}>${esc(t.name)}</option>`)
      .join("");

  const linked = new Set(c.teacherIds || []);
  $("ecExtraTeachersCheckboxes").innerHTML = state.teachers.length
    ? state.teachers
        .map(
          (t) => `
        <label class="checkbox-pill">
          <input type="checkbox" value="${esc(t.id)}" ${linked.has(t.id) ? "checked" : ""} />
          <span>${esc(t.name)}</span>
        </label>`
        )
        .join("")
    : `<span class="hint-text">لا يوجد معلمون</span>`;

  $("editClassModal").classList.remove("hidden");
}

async function handleSaveEditClass(e) {
  e.preventDefault();
  const cid = $("ecId").value;
  const name = ($("ecName").value || "").trim() || cid;
  const primary = $("ecPrimaryTeacher").value || "";
  const extras = [...$("ecExtraTeachersCheckboxes").querySelectorAll("input:checked")].map((i) => i.value);
  const teacherIds = [...new Set([primary, ...extras].filter(Boolean))];

  const btn = $("saveEditClassBtn");
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "classes", cid), {
      name,
      teacherId: primary,
      teacherIds,
      updatedAt: serverTimestamp()
    });
    $("editClassModal").classList.add("hidden");
    toast("تم تحديث بيانات الصف");
    await refreshAllAdminCaches();
  } catch (err) {
    toast("فشل الحفظ: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
}

// ================== 7. الطلاب مع كامل بيانات وحساب ولي الأمر (خانة واحدة شاملة) ==================
async function handleAddStudent(e) {
  e.preventDefault();
  const msgEl = $("addStudentMsg");
  hideAlert(msgEl);

  const sName = ($("sName").value || "").trim();
  const classId = $("sClassId").value || "";
  const mode = $("sParentMode").value;
  const totalFee = Number($("sTotalFee").value || 0);
  const paidFee = Number($("sPaidFee").value || 0);
  const busInfo = ($("sBusInfo").value || "").trim();

  const pNameInput = ($("pName").value || "").trim();
  const pLoginInput = ($("pLogin").value || "").trim();
  const pPassInput = ($("pPass").value || "").trim();

  if (!sName && !pNameInput && !pLoginInput) {
    return showAlert(msgEl, "أدخل اسم الطالب أو أي معلومة واحدة على الأقل للحفظ");
  }

  const btn = $("addStudentBtn");
  btn.disabled = true;

  try {
    let parentId = "";
    let parentName = "";
    let parentPhone = "";
    let parentHasAccount = false;

    if (mode === "existing") {
      parentId = $("existingParentSelect").value || "";
      const pObj = state.parents.find((p) => p.id === parentId);
      if (pObj) {
        parentName = pObj.name || "";
        parentPhone = pObj.phone || cleanLoginDisplay(pObj.email) || "";
        parentHasAccount = pObj.hasAccount !== false && !!pObj.email;
      }
    } else if (pNameInput || pLoginInput || pPassInput) {
      parentName = pNameInput || (sName ? `ولي أمر ${sName}` : "ولي أمر");
      parentPhone = pLoginInput;
      let email = pLoginInput ? toEmail(pLoginInput) : "";

      if (pLoginInput && pPassInput.length >= 6) {
        const acc = await createAuthAccount(pLoginInput, pPassInput);
        parentId = acc.uid;
        email = acc.email;
        parentHasAccount = true;
        await setDoc(doc(db, "users", parentId), {
          role: "parent",
          name: parentName,
          phone: parentPhone,
          email,
          hasAccount: true,
          createdAt: serverTimestamp()
        });
      } else {
        // حفظ بيانات ولي الأمر حتى لو كانت ناقصة لإكمالها لاحقاً
        const ref = await addDoc(collection(db, "users"), {
          role: "parent",
          name: parentName,
          phone: parentPhone,
          email,
          hasAccount: false,
          createdAt: serverTimestamp()
        });
        parentId = ref.id;
        parentHasAccount = false;
        if (pPassInput && pPassInput.length < 6) {
          showAlert(msgEl, "تم حفظ الطالب وولي الأمر؛ كلمة المرور أقل من 6 أحرف لذا لم يُفعّل الدخول بعد، يمكنك تفعيله من زر تعديل.", "info");
        }
      }
    }

    await addDoc(collection(db, "students"), {
      name: sName || "طالب (بيانات ناقصة)",
      classId,
      parentId,
      parentName,
      parentPhone,
      parentHasAccount,
      totalFee,
      paidFee,
      busInfo,
      createdAt: serverTimestamp()
    });

    $("addStudentForm").reset();
    $("newParentFields").classList.remove("hidden");
    $("existingParentFields").classList.add("hidden");
    toast("تم حفظ الطالب وبيانات ولي الأمر بنجاح");
    await refreshAllAdminCaches();
  } catch (err) {
    showAlert(msgEl, translateAuthError(err));
  } finally {
    btn.disabled = false;
  }
}

function renderStudentsAdmin() {
  const box = $("adminStudentsList");
  if (!box) return;

  const clsFilter = $("filterStudentsClass")?.value || "ALL";
  const q = normSearch($("searchAdminStudentsInput")?.value || "");

  const filtered = state.students.filter((s) => {
    if (clsFilter === "UNASSIGNED" && s.classId) return false;
    if (clsFilter !== "ALL" && clsFilter !== "UNASSIGNED" && s.classId !== clsFilter) return false;
    if (!q) return true;
    const pObj = state.parents.find((p) => p.id === s.parentId);
    const clsObj = state.classes.find((c) => c.id === s.classId);
    const hay = normSearch(
      `${s.name || ""} ${s.parentName || pObj?.name || ""} ${s.parentPhone || pObj?.phone || ""} ${s.busInfo || ""} ${clsObj?.name || s.classId || ""}`
    );
    return hay.includes(q);
  });

  if ($("adminClassStudentsCount")) $("adminClassStudentsCount").textContent = `${filtered.length} طالب`;

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد طلاب مطابقون للبحث</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((s, idx) => {
      const pObj = state.parents.find((p) => p.id === s.parentId);
      const clsObj = state.classes.find((c) => c.id === s.classId);
      const pName = s.parentName || pObj?.name || "غير مضاف";
      const pPhone = s.parentPhone || pObj?.phone || cleanLoginDisplay(pObj?.email) || "";
      const hasAcc = pObj ? pObj.hasAccount !== false && !!pObj.email : !!s.parentHasAccount;
      const total = Number(s.totalFee || 0);
      const paid = Number(s.paidFee || 0);
      const rem = Math.max(0, total - paid);
      const wa = toWhatsAppUrl(pPhone, `السلام عليكم، بخصوص الطالب ${s.name || ""}`);

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index amber">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(s.name || "بدون اسم")}</div>
              <div class="pcard-sub">الصف: ${esc(clsObj?.name || s.classId || "غير محدد")}</div>
            </div>
          </div>
          ${
            hasAcc
              ? `<span class="pcard-badge">حساب ولي الأمر مفعّل</span>`
              : `<span class="pcard-badge warn">الحساب غير مفعّل</span>`
          }
        </div>
        <div class="pcard-body">
          <div class="info-cell">
            <div class="info-lbl">ولي الأمر</div>
            <div class="info-val">${esc(pName)}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">رقم الهاتف / الدخول</div>
            <div class="info-val">${esc(pPhone || "غير مضاف")}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">القسط (الكلي / الواصل / المتبقي)</div>
            <div class="info-val">${formatMoney(total)} / ${formatMoney(paid)} / <span style="color:${rem > 0 ? "var(--danger)" : "var(--success)"}">${formatMoney(rem)}</span></div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">الخط / النقل</div>
            <div class="info-val">${esc(s.busInfo || "—")}</div>
          </div>
        </div>
        <div class="pcard-foot">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          <button class="btn btn-outline btn-sm" data-edit-student="${esc(s.id)}">✏️ تعديل / إكمال</button>
          <button class="btn btn-danger btn-sm" data-del-student="${esc(s.id)}">🗑️ حذف</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-edit-student]").forEach((btn) => {
    btn.addEventListener("click", () => openEditStudentModal(btn.dataset.editStudent));
  });
  box.querySelectorAll("[data-del-student]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = state.students.find((x) => x.id === btn.dataset.delStudent);
      if (!confirm(`هل تريد حذف الطالب "${s?.name || ""}"؟`)) return;
      await deleteDoc(doc(db, "students", btn.dataset.delStudent));
      toast("تم حذف الطالب");
      await refreshAllAdminCaches();
    });
  });
}

function openEditStudentModal(studentId) {
  const s = state.students.find((x) => x.id === studentId);
  if (!s) return;
  const pObj = state.parents.find((p) => p.id === s.parentId);

  $("esId").value = s.id;
  $("esOldClassId").value = s.classId || "";
  $("esParentId").value = s.parentId || "";
  $("esName").value = s.name || "";
  $("esNewClassId").value = s.classId || "";
  $("esParentName").value = s.parentName || pObj?.name || "";
  $("esParentPhone").value = s.parentPhone || pObj?.phone || cleanLoginDisplay(pObj?.email) || "";
  $("esTotalFee").value = s.totalFee ?? 0;
  $("esPaidFee").value = s.paidFee ?? 0;
  $("esBusInfo").value = s.busInfo || "";
  $("esParentNewPass").value = "";

  const rem = Math.max(0, Number(s.totalFee || 0) - Number(s.paidFee || 0));
  $("esRemainingPreview").textContent = `المتبقي من القسط: ${formatMoney(rem)}`;

  // إظهار حقل كلمة المرور إذا لم يكن حساب ولي الأمر مفعّلاً بعد
  const hasAcc = pObj ? pObj.hasAccount !== false && !!pObj.email : false;
  $("esParentPassWrap").classList.toggle("hidden", hasAcc);

  $("editStudentModal").classList.remove("hidden");
}

async function handleSaveEditStudent(e) {
  e.preventDefault();
  const sId = $("esId").value;
  const oldParentId = $("esParentId").value;
  const pObj = state.parents.find((p) => p.id === oldParentId);

  const btn = $("saveEditStudentBtn");
  btn.disabled = true;

  try {
    const name = ($("esName").value || "").trim() || "طالب (بيانات ناقصة)";
    const classId = $("esNewClassId").value || "";
    const parentName = ($("esParentName").value || "").trim();
    const parentPhone = ($("esParentPhone").value || "").trim();
    const newPass = ($("esParentNewPass").value || "").trim();
    const totalFee = Number($("esTotalFee").value || 0);
    const paidFee = Number($("esPaidFee").value || 0);
    const busInfo = ($("esBusInfo").value || "").trim();

    let finalParentId = oldParentId;
    let hasAcc = pObj ? pObj.hasAccount !== false && !!pObj.email : false;

    // إذا كان ولي الأمر غير مفعّل وأدخل المدير رقماً + رمز دخول، نفعّل حسابه الآن
    if (!hasAcc && parentPhone && newPass.length >= 6) {
      const acc = await createAuthAccount(parentPhone, newPass);
      finalParentId = acc.uid;
      hasAcc = true;
      await setDoc(doc(db, "users", finalParentId), {
        role: "parent",
        name: parentName || `ولي أمر ${name}`,
        phone: parentPhone,
        email: acc.email,
        hasAccount: true,
        createdAt: pObj?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      if (oldParentId && oldParentId !== finalParentId) {
        await deleteDoc(doc(db, "users", oldParentId)).catch(() => {});
        // ربط الإخوة الآخرين بنفس المعرف الجديد
        const siblings = state.students.filter((st) => st.parentId === oldParentId && st.id !== sId);
        for (const sib of siblings) {
          await updateDoc(doc(db, "students", sib.id), {
            parentId: finalParentId,
            parentName,
            parentPhone,
            parentHasAccount: true
          });
        }
      }
    } else if (finalParentId) {
      await setDoc(
        doc(db, "users", finalParentId),
        {
          role: "parent",
          name: parentName || pObj?.name || "",
          phone: parentPhone,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      // تحديث رقم واسم ولي الأمر لدى الإخوة أيضاً
      const siblings = state.students.filter((st) => st.parentId === finalParentId && st.id !== sId);
      for (const sib of siblings) {
        await updateDoc(doc(db, "students", sib.id), { parentName, parentPhone });
      }
    } else if (parentName || parentPhone) {
      const ref = await addDoc(collection(db, "users"), {
        role: "parent",
        name: parentName || `ولي أمر ${name}`,
        phone: parentPhone,
        email: parentPhone ? toEmail(parentPhone) : "",
        hasAccount: false,
        createdAt: serverTimestamp()
      });
      finalParentId = ref.id;
    }

    await updateDoc(doc(db, "students", sId), {
      name,
      classId,
      parentId: finalParentId,
      parentName,
      parentPhone,
      parentHasAccount: hasAcc,
      totalFee,
      paidFee,
      busInfo,
      updatedAt: serverTimestamp()
    });

    $("editStudentModal").classList.add("hidden");
    toast("تم حفظ تعديلات الطالب وولي الأمر بنجاح");
    await refreshAllAdminCaches();
  } catch (err) {
    toast(translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
}

async function handleSyncWhatsAppPhones() {
  const btn = $("syncPhonesBtn");
  btn.disabled = true;
  try {
    let count = 0;
    for (const s of state.students) {
      const p = state.parents.find((x) => x.id === s.parentId);
      if (!p) continue;
      const phone = p.phone || cleanLoginDisplay(p.email) || "";
      if (phone && phone !== s.parentPhone) {
        await updateDoc(doc(db, "students", s.id), {
          parentPhone: phone,
          parentName: p.name || s.parentName || ""
        });
        count++;
      }
    }
    toast(`تمت مزامنة ${count} رقم هاتف بنجاح`);
    await refreshAllAdminCaches();
  } catch (err) {
    toast("فشلت المزامنة: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
}

// ================== 8. استيراد وتصدير قالب CSV (Excel) ==================
function downloadCsvTemplate() {
  const bom = "\uFEFF";
  const rows = [
    ["اسم الطالب", "رمز الصف", "اسم ولي الأمر", "رقم هاتف ولي الأمر", "رمز الدخول", "القسط الكلي", "الواصل", "معلومات الخط"],
    ["علي محمد حسين", "1A", "أبو علي", "07701234567", "123456", "500000", "250000", "أبو سجاد - 07710000000"]
  ];
  const csv = bom + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "students_template.csv";
  a.click();
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === "," && !inQ) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

async function handleCsvImport() {
  const file = $("csvFileInput").files[0];
  const log = $("csvImportLog");
  if (!file) return toast("اختر ملف CSV أولاً", "err");

  const btn = $("startCsvImportBtn");
  btn.disabled = true;
  log.innerHTML = `<div class="alert alert-info">جاري قراءة الملف واستيراد الطلاب...</div>`;

  try {
    const text = await file.text();
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error("الملف لا يحتوي على بيانات طلاب");

    const parentCacheByPhone = new Map();
    state.parents.forEach((p) => {
      const key = (p.phone || cleanLoginDisplay(p.email) || "").trim();
      if (key) parentCacheByPhone.set(key, p);
    });

    let added = 0;
    const logs = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const [sName, classId, pName, pPhone, pPass, totalFee, paidFee, busInfo] = cols;
      if (!sName && !pName && !pPhone) continue;

      let parentId = "";
      let parentHasAccount = false;

      if (pPhone && parentCacheByPhone.has(pPhone)) {
        const existing = parentCacheByPhone.get(pPhone);
        parentId = existing.id;
        parentHasAccount = existing.hasAccount !== false && !!existing.email;
      } else if (pName || pPhone) {
        try {
          if (pPhone && pPass && pPass.length >= 6) {
            const acc = await createAuthAccount(pPhone, pPass);
            parentId = acc.uid;
            parentHasAccount = true;
            await setDoc(doc(db, "users", parentId), {
              role: "parent",
              name: pName || `ولي أمر ${sName}`,
              phone: pPhone,
              email: acc.email,
              hasAccount: true,
              createdAt: serverTimestamp()
            });
          } else {
            const ref = await addDoc(collection(db, "users"), {
              role: "parent",
              name: pName || `ولي أمر ${sName}`,
              phone: pPhone || "",
              email: pPhone ? toEmail(pPhone) : "",
              hasAccount: false,
              createdAt: serverTimestamp()
            });
            parentId = ref.id;
          }
          if (pPhone) parentCacheByPhone.set(pPhone, { id: parentId, name: pName, phone: pPhone, hasAccount: parentHasAccount, email: pPhone ? toEmail(pPhone) : "" });
        } catch (accErr) {
          logs.push(`⚠️ السطر ${i + 1} (${sName}): ${translateAuthError(accErr)}`);
        }
      }

      await addDoc(collection(db, "students"), {
        name: sName || "طالب (بيانات ناقصة)",
        classId: classId || "",
        parentId,
        parentName: pName || "",
        parentPhone: pPhone || "",
        parentHasAccount,
        totalFee: Number(totalFee || 0),
        paidFee: Number(paidFee || 0),
        busInfo: busInfo || "",
        createdAt: serverTimestamp()
      });
      added++;
      logs.push(`✅ تم استيراد: ${sName || "طالب"}`);
    }

    log.innerHTML = `<div class="alert alert-ok">تم استيراد ${added} طالب بنجاح.</div>` + logs.map((l) => `<div>${esc(l)}</div>`).join("");
    toast(`تم استيراد ${added} طالب`);
    await refreshAllAdminCaches();
  } catch (err) {
    log.innerHTML = `<div class="alert alert-err">${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}
