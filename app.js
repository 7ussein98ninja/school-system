import {
  auth,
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
  todayISO,
  formatDateTime,
  formatMoney,
  toWhatsAppUrl,
  openLightbox,
  translateAuthError,
  uploadMediaSmart,
  initTheme,
  loadSchoolSettings,
  renderGlobalAnnouncements,
  bindBrandingControls,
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
  arrayUnion
} from "./core.js";

import {
  loadAdminDashboard,
  setPreviewClassHandler
} from "./admin.js";

// متغيرات حالة واجهة الصف والدردشة
let currentAttDraft = {}; // { studentId: { status, note } }
let activeChatUnsub = null;
let activeChatMeta = null;
let pendingChatAttachment = null; // { file, isImage }
let pendingSchImgFile = null;
let existingSchImgUrl = "";
let deferredPwaPrompt = null;

// ================== 1. تشغيل التطبيق وتهيئة PWA ==================
initTheme();
bindBrandingControls();
loadSchoolSettings();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;
  $("installPwaBtn")?.classList.remove("hidden");
});

$("installPwaBtn")?.addEventListener("click", async () => {
  if (!deferredPwaPrompt) return;
  deferredPwaPrompt.prompt();
  await deferredPwaPrompt.userChoice;
  deferredPwaPrompt = null;
  $("installPwaBtn").classList.add("hidden");
});

// ================== 2. تسجيل الدخول والخروج وتغيير كلمة المرور ==================
$("togglePwdVis")?.addEventListener("click", () => {
  const inp = $("passwordInput");
  inp.type = inp.type === "password" ? "text" : "password";
});

$("loginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = $("loginError");
  hideAlert(errEl);

  const rawLogin = ($("emailInput").value || "").trim();
  const pwd = $("passwordInput").value || "";
  if (!rawLogin || !pwd) {
    return showAlert(errEl, "أدخل اسم الحساب أو رقم الهاتف وكلمة المرور");
  }

  const btn = $("loginBtn");
  btn.disabled = true;
  btn.textContent = "جاري الدخول...";

  try {
    await signInWithEmailAndPassword(auth, toEmail(rawLogin), pwd);
  } catch (err) {
    showAlert(errEl, translateAuthError(err));
  } finally {
    btn.disabled = false;
    btn.textContent = "تسجيل الدخول";
  }
});

$("logoutBtn")?.addEventListener("click", async () => {
  closeChatOverlay();
  await fbSignOut(auth);
});

$("openPwdModalBtn")?.addEventListener("click", () => {
  hideAlert($("pwdMsg"));
  $("newPwdInput").value = "";
  $("pwdModal").classList.remove("hidden");
});

$("closePwdModalBtn")?.addEventListener("click", () => {
  $("pwdModal").classList.add("hidden");
});

$("pwdForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("pwdMsg");
  hideAlert(msg);
  const newPwd = ($("newPwdInput").value || "").trim();
  if (newPwd.length < 6) {
    return showAlert(msg, "كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل");
  }
  try {
    await updatePassword(auth.currentUser, newPwd);
    showAlert(msg, "تم تحديث كلمة المرور بنجاح", "ok");
    setTimeout(() => $("pwdModal").classList.add("hidden"), 1100);
  } catch (err) {
    showAlert(msg, "يتطلب تغيير كلمة المرور تسجيل دخول حديث؛ سجّل خروجاً ثم ادخل مجدداً وحاول.");
  }
});

// ================== 3. مراقبة حالة الدخول وتوجيه المستخدم ==================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    state.user = null;
    state.profile = null;
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    return;
  }

  state.user = user;
  await loadSchoolSettings();

  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (userSnap.exists()) {
      state.profile = { id: user.uid, ...userSnap.data() };
    } else {
      // في حال كان حساب المدير الأول غير مضاف بملف users بعد
      state.profile = {
        id: user.uid,
        role: "admin",
        name: cleanLoginDisplay(user.email) || "المدير",
        email: user.email
      };
    }

    $("loginView").classList.add("hidden");
    $("appView").classList.remove("hidden");

    const roleMap = { admin: "المدير", teacher: "معلم", parent: "ولي أمر" };
    $("userDisplayName").textContent = state.profile.name || cleanLoginDisplay(user.email);
    $("userRolePill").textContent = roleMap[state.profile.role] || state.profile.role;

    const isAdmin = state.profile.role === "admin";
    $("quickBrandEditBtn").classList.toggle("hidden", !isAdmin);
    $("switchAdminBtn").classList.toggle("hidden", !isAdmin);

    // تحميل التبليغات العامة للجميع
    await loadPublicAnnouncements();

    if (isAdmin) {
      state.isAdminPreviewMode = false;
      openAdminMode();
    } else {
      $("adminPanel").classList.add("hidden");
      $("classView").classList.remove("hidden");
      await loadClassesForCurrentUser();
    }
  } catch (err) {
    toast("حدث خطأ أثناء تحميل الحساب: " + err.message, "err");
  }
});

async function loadPublicAnnouncements() {
  try {
    const snap = await getDocs(query(collection(db, "announcements"), orderBy("createdAt", "desc")));
    state.announcements = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderGlobalAnnouncements(state.announcements);
  } catch (_) {}
}

// التبديل بين لوحة المدير ومعاينة الصفوف
function openAdminMode() {
  state.isAdminPreviewMode = false;
  $("adminPanel").classList.remove("hidden");
  $("classView").classList.add("hidden");
  $("switchAdminBtn").textContent = "🏫 معاينة الصفوف";
  loadAdminDashboard();
}

async function openClassPreviewFromAdmin(targetClassId = null) {
  state.isAdminPreviewMode = true;
  $("adminPanel").classList.add("hidden");
  $("classView").classList.remove("hidden");
  $("switchAdminBtn").textContent = "🛡️ العودة للوحة المدير";
  await loadClassesForCurrentUser(targetClassId);
}

setPreviewClassHandler((cid) => openClassPreviewFromAdmin(cid));

$("switchAdminBtn")?.addEventListener("click", () => {
  if (state.isAdminPreviewMode) openAdminMode();
  else openClassPreviewFromAdmin();
});

// ================== 4. تحميل الصفوف المتاحة للمستخدم ==================
function canManageClass() {
  return state.profile?.role === "admin" || state.profile?.role === "teacher";
}

async function loadClassesForCurrentUser(preferredClassId = null) {
  const [clsSnap, usersSnap, stuSnap] = await Promise.all([
    getDocs(collection(db, "classes")),
    getDocs(collection(db, "users")),
    getDocs(collection(db, "students"))
  ]);

  const allClasses = clsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id, "ar"));
  const allUsers = usersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  state.teachers = allUsers.filter((u) => u.role === "teacher");
  state.parents = allUsers.filter((u) => u.role === "parent");
  state.students = stuSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const uid = state.user.uid;
  const role = state.profile.role;
  let visibleClasses = [];

  if (role === "admin") {
    visibleClasses = allClasses;
  } else if (role === "teacher") {
    const assignClassIds = new Set((state.profile.assignments || []).map((a) => a.classId).filter(Boolean));
    visibleClasses = allClasses.filter(
      (c) =>
        c.teacherId === uid ||
        (Array.isArray(c.teacherIds) && c.teacherIds.includes(uid)) ||
        assignClassIds.has(c.id)
    );
  } else {
    // ولي الأمر: يرى الصفوف التي فيها أبناؤه فقط
    const myKidsClassIds = new Set(
      state.students.filter((s) => s.parentId === uid).map((s) => s.classId).filter(Boolean)
    );
    visibleClasses = allClasses.filter((c) => myKidsClassIds.has(c.id));
  }

  state.classes = visibleClasses;

  // إظهار / إخفاء عناصر الإدارة والمعلم
  const isStaff = canManageClass();
  $("studentsTabBtn").classList.toggle("hidden", !isStaff);
  $("teacherPostBox").classList.toggle("hidden", !isStaff);
  $("teacherAttendanceBox").classList.toggle("hidden", !isStaff);
  $("parentAttendanceBox").classList.toggle("hidden", isStaff);
  $("teacherGradesBox").classList.toggle("hidden", !isStaff);
  $("openAddScheduleBtn").classList.toggle("hidden", !isStaff);

  renderClassChips();

  if (!visibleClasses.length) {
    state.activeClassId = null;
    $("classHeroBanner").classList.add("hidden");
    $("postsList").innerHTML = `<div class="empty">لا توجد صفوف مرتبطة بحسابك حالياً.</div>`;
    return;
  }

  const pickId =
    preferredClassId && visibleClasses.some((c) => c.id === preferredClassId)
      ? preferredClassId
      : state.activeClassId && visibleClasses.some((c) => c.id === state.activeClassId)
      ? state.activeClassId
      : visibleClasses[0].id;

  await selectActiveClass(pickId);
}

function renderClassChips() {
  const bar = $("classBar");
  bar.innerHTML = state.classes
    .map(
      (c) => `
    <button class="chip ${c.id === state.activeClassId ? "active" : ""}" data-select-class="${esc(c.id)}">
      🏫 ${esc(c.name || c.id)}
    </button>`
    )
    .join("");

  bar.querySelectorAll("[data-select-class]").forEach((btn) => {
    btn.addEventListener("click", () => selectActiveClass(btn.dataset.selectClass));
  });
}

async function selectActiveClass(classId) {
  state.activeClassId = classId;
  renderClassChips();

  const cls = state.classes.find((c) => c.id === classId);
  if (!cls) return;

  state.activeClassStudents = state.students
    .filter((s) => s.classId === classId)
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

  // تحديث البنر العلوي للصف
  $("classHeroBanner").classList.remove("hidden");
  $("heroClassName").textContent = cls.name || cls.id;
  const mainT = state.teachers.find((t) => t.id === cls.teacherId);
  $("heroClassTeacher").textContent = `معلم الصف الرئيسي: ${mainT?.name || "غير محدد"}`;

  if (canManageClass()) {
    $("heroStudentCount").textContent = state.activeClassStudents.length;
    $("heroStudentCountLbl").textContent = "عدد طلاب الصف";
    $("studentsTabBadge").textContent = state.activeClassStudents.length;
  } else {
    const myKids = state.activeClassStudents.filter((s) => s.parentId === state.user.uid);
    $("heroStudentCount").textContent = myKids.length;
    $("heroStudentCountLbl").textContent = myKids.length > 1 ? "أبناؤك في الصف" : "ابنك في الصف";
  }

  // تعبئة قوائم الطلاب للدرجات والأوسمة
  const stuOpts =
    `<option value="">— اختر الطالب —</option>` +
    state.activeClassStudents.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
  if ($("gStudentSelect")) $("gStudentSelect").innerHTML = stuOpts;
  if ($("bStudentSelect")) $("bStudentSelect").innerHTML = stuOpts;

  // تعيين تاريخ اليوم للغيابات
  if ($("attDateInput") && !$("attDateInput").value) {
    $("attDateInput").value = todayISO();
  }

  // تهيئة حقول الدرجات إن كانت فارغة
  if ($("gFieldsContainer") && !$("gFieldsContainer").children.length) {
    appendGradeFieldRow("الشهر الأول", "");
    appendGradeFieldRow("الشهر الثاني", "");
  }

  // تحميل بيانات كل التبويبات لهذا الصف بالتوازي
  await Promise.all([
    loadPostsForClass(classId),
    loadAttendanceForClass(classId),
    loadGradesAndBadgesForClass(classId),
    loadSchedulesForClass(classId)
  ]);

  renderTeacherStudentsDirectory();
  renderParentStudentCards();
  renderChatsList();
}

// ================== 5. التنقل بين تبويبات الصف ==================
document.querySelectorAll("[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    ["community", "students", "attendance", "grades", "schedule", "chats"].forEach((t) => {
      $(`tab-${t}`)?.classList.toggle("hidden", t !== tab);
    });
  });
});

// ================== 6. تبويب المجتمع (الواجبات والتبليغات + بحث + المشاهدات) ==================
$("postForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeClassId) return toast("اختر صفاً أولاً", "err");

  const type = $("postType").value;
  const subject = ($("postSubject").value || "").trim();
  const title = ($("postTitle").value || "").trim();
  const body = ($("postBody").value || "").trim();
  const imgFile = $("postImageInput").files[0];
  const docFile = $("postFileInput").files[0];

  if (!title && !body && !imgFile && !docFile) {
    return toast("اكتب عنواناً أو تفاصيل أو أرفق ملفاً للنشر", "err");
  }

  const btn = $("publishBtn");
  btn.disabled = true;
  btn.textContent = "جاري النشر...";

  try {
    const imgRes = imgFile ? await uploadMediaSmart(imgFile, true) : { url: "", name: "" };
    const fileRes = docFile ? await uploadMediaSmart(docFile, false) : { url: "", name: "" };

    await addDoc(collection(db, "posts"), {
      classId: state.activeClassId,
      type,
      subject,
      title: title || (type === "homework" ? "واجب بيتي" : type === "notice" ? "تبليغ" : "تعليمات"),
      body,
      imageUrl: imgRes.url,
      fileUrl: fileRes.url,
      fileName: fileRes.name,
      authorId: state.user.uid,
      authorName: state.profile.name || "المعلم",
      seenBy: [],
      createdAt: serverTimestamp()
    });

    $("postForm").reset();
    toast("تم النشر في مجتمع الصف");
    await loadPostsForClass(state.activeClassId);
  } catch (err) {
    toast("فشل النشر: " + err.message, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "نشر في مجتمع الصف";
  }
});

$("searchPostsInput")?.addEventListener("input", renderPostsList);

async function loadPostsForClass(classId) {
  const snap = await getDocs(query(collection(db, "posts"), where("classId", "==", classId)));
  state.activePosts = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  renderPostsList();
}

function renderPostsList() {
  const box = $("postsList");
  if (!box) return;

  const q = normSearch($("searchPostsInput")?.value || "");
  const filtered = state.activePosts.filter((p) => {
    if (!q) return true;
    return normSearch(`${p.title || ""} ${p.body || ""} ${p.subject || ""} ${p.authorName || ""}`).includes(q);
  });

  if (!filtered.length) {
    box.innerHTML = `<div class="empty">لا توجد منشورات أو واجبات مطابقة</div>`;
    return;
  }

  const typeInfo = {
    homework: { cls: "tag-homework", lbl: "📚 واجب بيتي" },
    notice: { cls: "tag-notice", lbl: "📢 تبليغ" },
    instruction: { cls: "tag-instruction", lbl: "📋 تعليمات" }
  };

  const isStaff = canManageClass();
  const uid = state.user.uid;

  box.innerHTML = filtered
    .map((p) => {
      const ti = typeInfo[p.type] || typeInfo.homework;
      const seenArr = Array.isArray(p.seenBy) ? p.seenBy : [];
      const iSaw = seenArr.some((x) => x.uid === uid);

      return `
      <div class="card post-card type-${esc(p.type || "homework")}">
        <div class="post-head">
          <div class="row-actions">
            <span class="tag ${ti.cls}">${ti.lbl}</span>
            ${p.subject ? `<span class="tag tag-subject">📘 ${esc(p.subject)}</span>` : ""}
          </div>
          <span class="post-time">${formatDateTime(p.createdAt)}</span>
        </div>
        ${p.title ? `<div class="post-title">${esc(p.title)}</div>` : ""}
        ${p.body ? `<div class="post-body">${esc(p.body)}</div>` : ""}
        ${p.imageUrl ? `<img class="post-img" src="${esc(p.imageUrl)}" data-zoom="${esc(p.imageUrl)}" alt="مرفق" />` : ""}
        ${p.fileUrl ? `<a class="file-chip" href="${esc(p.fileUrl)}" target="_blank" download="${esc(p.fileName || "ملف")}">📄 تحميل المرفق: ${esc(p.fileName || "ملف")}</a>` : ""}
        <div class="post-foot">
          <span>✍️ ${esc(p.authorName || "المعلم")}</span>
          <div class="row-actions">
            ${
              isStaff
                ? `
                <button class="btn btn-outline btn-sm" data-view-seen="${esc(p.id)}">👁️ الاطلاع (${seenArr.length})</button>
                <button class="btn btn-danger btn-sm" data-del-post="${esc(p.id)}">🗑️ حذف</button>
              `
                : iSaw
                ? `<span class="status-pill status-present">✅ تم الاطلاع</span>`
                : `<button class="btn btn-success btn-sm" data-mark-seen="${esc(p.id)}">👁️ تأكيد الاطلاع</button>`
            }
          </div>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-zoom]").forEach((img) => {
    img.addEventListener("click", () => openLightbox(img.dataset.zoom));
  });

  box.querySelectorAll("[data-del-post]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("هل تريد حذف هذا المنشور؟")) return;
      await deleteDoc(doc(db, "posts", btn.dataset.delPost));
      toast("تم حذف المنشور");
      await loadPostsForClass(state.activeClassId);
    });
  });

  box.querySelectorAll("[data-mark-seen]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pid = btn.dataset.markSeen;
      await updateDoc(doc(db, "posts", pid), {
        seenBy: arrayUnion({
          uid: state.user.uid,
          name: state.profile.name || "ولي أمر",
          at: new Date().toISOString()
        })
      });
      toast("تم تأكيد الاطلاع");
      await loadPostsForClass(state.activeClassId);
    });
  });

  box.querySelectorAll("[data-view-seen]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const post = state.activePosts.find((x) => x.id === btn.dataset.viewSeen);
      const list = Array.isArray(post?.seenBy) ? post.seenBy : [];
      $("seenModalList").innerHTML = list.length
        ? list
            .map(
              (s) => `
            <div class="list-row">
              <div class="row-main">
                <h4>${esc(s.name)}</h4>
                <p>${formatDateTime(s.at)}</p>
              </div>
              <span class="status-pill status-present">✅ اطّلع</span>
            </div>`
            )
            .join("")
        : `<div class="empty">لم يؤكد أي ولي أمر الاطلاع بعد</div>`;
      $("seenModal").classList.remove("hidden");
    });
  });
}

$("closeSeenModalBtn")?.addEventListener("click", () => $("seenModal").classList.add("hidden"));

// ================== 7. تبويب دليل طلاب الصف (للمعلم والمدير + بحث + واتساب + دردشة) ==================
$("searchTeacherStudentsInput")?.addEventListener("input", renderTeacherStudentsDirectory);

function renderTeacherStudentsDirectory() {
  const box = $("teacherStudentsDirectory");
  if (!box || !canManageClass()) return;

  const q = normSearch($("searchTeacherStudentsInput")?.value || "");
  const filtered = state.activeClassStudents.filter((s) => {
    if (!q) return true;
    const p = state.parents.find((x) => x.id === s.parentId);
    const hay = normSearch(`${s.name || ""} ${s.parentName || p?.name || ""} ${s.parentPhone || p?.phone || ""} ${s.busInfo || ""}`);
    return hay.includes(q);
  });

  if ($("teacherStudentsCountPill")) {
    $("teacherStudentsCountPill").textContent = `العدد: ${filtered.length} طالب`;
  }

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا يوجد طلاب مطابقون للبحث</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((s, idx) => {
      const p = state.parents.find((x) => x.id === s.parentId);
      const pName = s.parentName || p?.name || "غير مسجل";
      const pPhone = s.parentPhone || p?.phone || cleanLoginDisplay(p?.email) || "";
      const wa = toWhatsAppUrl(pPhone, `السلام عليكم، بخصوص الطالب ${s.name || ""}`);

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(s.name)}</div>
              <div class="pcard-sub">ولي الأمر: ${esc(pName)}</div>
            </div>
          </div>
        </div>
        <div class="pcard-body">
          <div class="info-cell">
            <div class="info-lbl">رقم الهاتف</div>
            <div class="info-val">${esc(pPhone || "غير مضاف")}</div>
          </div>
          <div class="info-cell">
            <div class="info-lbl">الخط / النقل</div>
            <div class="info-val">${esc(s.busInfo || "—")}</div>
          </div>
        </div>
        <div class="pcard-foot">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 واتساب</a>` : ""}
          ${
            s.parentId
              ? `<button class="btn btn-primary btn-sm" data-chat-peer="${esc(s.parentId)}" data-chat-name="${esc(pName)}" data-chat-sub="ولي أمر: ${esc(s.name)}">📩 محادثة داخل المنصة</button>`
              : ""
          }
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-chat-peer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openChatOverlay(btn.dataset.chatPeer, btn.dataset.chatName, btn.dataset.chatSub);
    });
  });
}

// ================== 8. تبويب الغيابات (تسجيل + خانة السجل السفلي + تعديل في حالة الخطأ + بحث) ==================
$("attDateInput")?.addEventListener("change", () => {
  if (state.activeClassId) loadAttendanceForClass(state.activeClassId);
});
$("searchAttStudentsInput")?.addEventListener("input", renderAttendanceTakeList);
$("searchAttLogInput")?.addEventListener("input", renderSavedAttendanceLog);

$("saveAttBtn")?.addEventListener("click", async () => {
  if (!state.activeClassId) return;
  const date = $("attDateInput").value || todayISO();
  const docId = `${state.activeClassId}_${date}`;

  const records = {};
  state.activeClassStudents.forEach((s) => {
    const entry = currentAttDraft[s.id] || { status: "present", note: "" };
    records[s.id] = {
      studentId: s.id,
      studentName: s.name || "",
      status: entry.status || "present",
      note: entry.note || ""
    };
  });

  const btn = $("saveAttBtn");
  btn.disabled = true;
  try {
    await setDoc(
      doc(db, "attendance", docId),
      {
        classId: state.activeClassId,
        date,
        records,
        updatedBy: state.profile.name || "المعلم",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    state.activeAttendanceMap = records;
    toast(`تم حفظ غيابات يوم ${date} بنجاح`);
    renderSavedAttendanceLog();
  } catch (err) {
    toast("فشل حفظ الغيابات: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

async function loadAttendanceForClass(classId) {
  if (canManageClass()) {
    const date = $("attDateInput")?.value || todayISO();
    const docId = `${classId}_${date}`;
    const snap = await getDoc(doc(db, "attendance", docId));
    const saved = snap.exists() ? snap.data().records || {} : {};

    state.activeAttendanceMap = saved;
    currentAttDraft = {};
    state.activeClassStudents.forEach((s) => {
      if (saved[s.id]) {
        currentAttDraft[s.id] = { status: saved[s.id].status || "present", note: saved[s.id].note || "" };
      } else {
        currentAttDraft[s.id] = { status: "present", note: "" };
      }
    });

    if ($("attStudentsCountPill")) $("attStudentsCountPill").textContent = `${state.activeClassStudents.length} طالب`;
    renderAttendanceTakeList();
    renderSavedAttendanceLog();
  } else {
    // واجهة ولي الأمر للغيابات
    await renderParentAttendanceView(classId);
  }
}

function renderAttendanceTakeList() {
  const box = $("attStudentsList");
  if (!box) return;

  const q = normSearch($("searchAttStudentsInput")?.value || "");
  const list = state.activeClassStudents.filter((s) => !q || normSearch(s.name).includes(q));

  if (!list.length) {
    box.innerHTML = `<div class="empty">لا يوجد طلاب في هذا الصف</div>`;
    return;
  }

  box.innerHTML = list
    .map((s, idx) => {
      const st = currentAttDraft[s.id]?.status || "present";
      return `
      <div class="list-row">
        <div class="row-left">
          <div class="avatar">${idx + 1}</div>
          <div class="row-main"><h4>${esc(s.name)}</h4></div>
        </div>
        <div class="att-group" data-att-stu="${esc(s.id)}">
          <button type="button" class="att-btn ${st === "present" ? "active-present" : ""}" data-status="present">✅ حاضر</button>
          <button type="button" class="att-btn ${st === "absent" ? "active-absent" : ""}" data-status="absent">❌ غائب</button>
          <button type="button" class="att-btn ${st === "excused" ? "active-excused" : ""}" data-status="excused">📝 مجاز</button>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll(".att-group").forEach((grp) => {
    const sid = grp.dataset.attStu;
    grp.querySelectorAll(".att-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const status = btn.dataset.status;
        currentAttDraft[sid] = { ...(currentAttDraft[sid] || {}), status };
        grp.querySelectorAll(".att-btn").forEach((b) => {
          b.className = "att-btn";
          if (b === btn) b.classList.add(`active-${status}`);
        });
      });
    });
  });
}

// الخانة السفلية للغيابات المسجّلة: اسم الطالب + حالته (حاضر/غائب/مجاز) + زر تعديل مباشر
function renderSavedAttendanceLog() {
  const date = $("attDateInput")?.value || todayISO();
  if ($("attLogDateLabel")) $("attLogDateLabel").textContent = date;

  const statsBox = $("attLogStats");
  const listBox = $("savedAttendanceLogList");
  if (!listBox) return;

  const recordsObj = state.activeAttendanceMap || {};
  const entries = Object.values(recordsObj).sort((a, b) => (a.studentName || "").localeCompare(b.studentName || "", "ar"));

  if (!entries.length) {
    if (statsBox) statsBox.innerHTML = "";
    listBox.innerHTML = `<div class="empty">لم يتم حفظ سجل الغيابات لهذا اليوم (${esc(date)}) بعد. اضغط على "حفظ سجل الغيابات" بالأعلى ليظهر هنا.</div>`;
    return;
  }

  const cPresent = entries.filter((x) => x.status === "present").length;
  const cAbsent = entries.filter((x) => x.status === "absent").length;
  const cExcused = entries.filter((x) => x.status === "excused").length;

  if (statsBox) {
    statsBox.innerHTML = `
      <div class="stat-card stat-green"><div class="stat-num">${cPresent}</div><div class="stat-label">✅ حاضر</div></div>
      <div class="stat-card stat-red"><div class="stat-num">${cAbsent}</div><div class="stat-label">❌ غائب</div></div>
      <div class="stat-card stat-amber"><div class="stat-num">${cExcused}</div><div class="stat-label">📝 مجاز</div></div>
    `;
  }

  const statusMeta = {
    present: { label: "✅ حاضر", cls: "status-present", searchWords: "حاضر حضور" },
    absent: { label: "❌ غائب", cls: "status-absent", searchWords: "غائب غياب" },
    excused: { label: "📝 مجاز", cls: "status-excused", searchWords: "مجاز اجازة إجازة" }
  };

  const q = normSearch($("searchAttLogInput")?.value || "");
  const filtered = entries.filter((item) => {
    if (!q) return true;
    const sm = statusMeta[item.status] || statusMeta.present;
    return normSearch(`${item.studentName || ""} ${sm.searchWords} ${item.note || ""}`).includes(q);
  });

  if (!filtered.length) {
    listBox.innerHTML = `<div class="empty">لا توجد نتائج مطابقة للبحث في السجل</div>`;
    return;
  }

  listBox.innerHTML = filtered
    .map((item, idx) => {
      const sm = statusMeta[item.status] || statusMeta.present;
      return `
      <div class="list-row">
        <div class="row-left">
          <div class="avatar ${item.status === "present" ? "emerald" : "sky"}">${idx + 1}</div>
          <div class="row-main">
            <h4>${esc(item.studentName)}</h4>
            ${item.note ? `<p>ملاحظة: ${esc(item.note)}</p>` : ""}
          </div>
        </div>
        <div class="row-actions">
          <span class="status-pill ${sm.cls}">${sm.label}</span>
          <button type="button" class="btn btn-outline btn-sm" data-edit-att="${esc(item.studentId)}">✏️ تعديل</button>
        </div>
      </div>`;
    })
    .join("");

  listBox.querySelectorAll("[data-edit-att]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sid = btn.dataset.editAtt;
      const rec = state.activeAttendanceMap[sid];
      if (!rec) return;
      $("eaStudentId").value = sid;
      $("eaDate").value = date;
      $("eaStudentNameLabel").textContent = `الطالب: ${rec.studentName} — تاريخ: ${date}`;
      $("eaStatusSelect").value = rec.status || "present";
      $("eaNoteInput").value = rec.note || "";
      $("editAttModal").classList.remove("hidden");
    });
  });
}

$("closeEditAttBtn")?.addEventListener("click", () => $("editAttModal").classList.add("hidden"));

$("editAttForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const sid = $("eaStudentId").value;
  const date = $("eaDate").value;
  const status = $("eaStatusSelect").value;
  const note = ($("eaNoteInput").value || "").trim();
  const docId = `${state.activeClassId}_${date}`;

  const btn = $("saveEditAttBtn");
  btn.disabled = true;
  try {
    const oldRec = state.activeAttendanceMap[sid] || {};
    const updatedRec = {
      studentId: sid,
      studentName: oldRec.studentName || state.activeClassStudents.find((s) => s.id === sid)?.name || "",
      status,
      note
    };

    const nextMap = { ...state.activeAttendanceMap, [sid]: updatedRec };
    await setDoc(
      doc(db, "attendance", docId),
      {
        classId: state.activeClassId,
        date,
        records: nextMap,
        updatedBy: state.profile.name || "المعلم",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    state.activeAttendanceMap = nextMap;
    currentAttDraft[sid] = { status, note };
    $("editAttModal").classList.add("hidden");
    toast("تم تعديل حالة الغياب بنجاح");
    renderAttendanceTakeList();
    renderSavedAttendanceLog();
  } catch (err) {
    toast("فشل التعديل: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

async function renderParentAttendanceView(classId) {
  const box = $("parentAttendanceBox");
  if (!box) return;

  const myKids = state.activeClassStudents.filter((s) => s.parentId === state.user.uid);
  if (!myKids.length) {
    box.innerHTML = `<div class="empty">لا يوجد أبناء مسجلون في هذا الصف</div>`;
    return;
  }

  const snap = await getDocs(query(collection(db, "attendance"), where("classId", "==", classId)));
  const docs = snap.docs
    .map((d) => d.data())
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const statusMeta = {
    present: { label: "✅ حاضر", cls: "status-present" },
    absent: { label: "❌ غائب", cls: "status-absent" },
    excused: { label: "📝 مجاز", cls: "status-excused" }
  };

  box.innerHTML = myKids
    .map((kid) => {
      const rows = [];
      let pCount = 0, aCount = 0, eCount = 0;
      docs.forEach((d) => {
        const rec = d.records?.[kid.id];
        if (rec) {
          rows.push({ date: d.date, ...rec });
          if (rec.status === "present") pCount++;
          else if (rec.status === "absent") aCount++;
          else if (rec.status === "excused") eCount++;
        }
      });

      return `
      <div class="card">
        <div class="card-title">📋 سجل حضور وغياب: ${esc(kid.name)}</div>
        <div class="grid-3" style="margin-bottom:14px;">
          <div class="stat-card stat-green"><div class="stat-num">${pCount}</div><div class="stat-label">✅ أيام الحضور</div></div>
          <div class="stat-card stat-red"><div class="stat-num">${aCount}</div><div class="stat-label">❌ أيام الغياب</div></div>
          <div class="stat-card stat-amber"><div class="stat-num">${eCount}</div><div class="stat-label">📝 أيام الإجازة</div></div>
        </div>
        ${
          rows.length
            ? rows
                .map((r) => {
                  const sm = statusMeta[r.status] || statusMeta.present;
                  return `
                  <div class="list-row">
                    <div class="row-main">
                      <h4>📅 ${esc(r.date)}</h4>
                      ${r.note ? `<p>${esc(r.note)}</p>` : ""}
                    </div>
                    <span class="status-pill ${sm.cls}">${sm.label}</span>
                  </div>`;
                })
                .join("")
            : `<div class="empty">لا توجد سجلات حضور مسجلة حتى الآن</div>`
        }
      </div>`;
    })
    .join("");
}

// ================== 9. تبويب الدرجات الحرة الديناميكية والأوسمة + بحث ==================
function appendGradeFieldRow(titleVal = "", scoreVal = "") {
  const container = $("gFieldsContainer");
  if (!container) return;
  const row = document.createElement("div");
  row.className = "dyn-row grade-row";
  row.innerHTML = `
    <input type="text" class="gf-title" placeholder="عنوان الحقل (مثال: الشهر الأول، السعي، نصف السنة...)" value="${esc(titleVal)}" />
    <input type="text" class="gf-score" placeholder="الدرجة (مثال: 95 أو 9/10)" value="${esc(scoreVal)}" />
    <button type="button" class="btn btn-danger btn-sm gf-remove" title="حذف الحقل">✕</button>
  `;
  row.querySelector(".gf-remove").addEventListener("click", () => row.remove());
  container.appendChild(row);
}

$("addGradeFieldBtn")?.addEventListener("click", () => appendGradeFieldRow("", ""));

// أزرار الإضافة السريعة لعناوين الدرجات
$("gQuickChips")?.querySelectorAll(".quick-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    appendGradeFieldRow(chip.dataset.qtitle || "", "");
  });
});

function resetGradeForm() {
  $("addGradeForm").reset();
  $("gEditDocId").value = "";
  $("gFormTitle").textContent = "📝 إضافة درجات طالب (حقول حرة بالكامل)";
  $("gCancelEditBtn").classList.add("hidden");
  $("gFieldsContainer").innerHTML = "";
  appendGradeFieldRow("الشهر الأول", "");
  appendGradeFieldRow("الشهر الثاني", "");
}

$("gCancelEditBtn")?.addEventListener("click", resetGradeForm);

$("addGradeForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeClassId) return;

  const studentId = $("gStudentSelect").value || "";
  const stuObj = state.activeClassStudents.find((s) => s.id === studentId);
  const subject = ($("gSubject").value || "").trim();
  const note = ($("gNote").value || "").trim();
  const editId = ($("gEditDocId").value || "").trim();

  const fields = [];
  $("gFieldsContainer").querySelectorAll(".grade-row").forEach((row) => {
    const label = (row.querySelector(".gf-title")?.value || "").trim();
    const score = (row.querySelector(".gf-score")?.value || "").trim();
    if (label || score) {
      fields.push({ label: label || "درجة", score: score || "—" });
    }
  });

  if (!studentId && !subject && !fields.length) {
    return toast("اختر طالباً أو أضف مادة وحقلاً واحداً على الأقل", "err");
  }

  const btn = $("saveGradeBtn");
  btn.disabled = true;

  try {
    const payload = {
      classId: state.activeClassId,
      studentId,
      studentName: stuObj?.name || "طالب غير محدد",
      parentId: stuObj?.parentId || "",
      subject: subject || "مادة غير محددة",
      fields,
      note,
      teacherName: state.profile.name || "المعلم",
      updatedAt: serverTimestamp()
    };

    if (editId) {
      await updateDoc(doc(db, "grades", editId), payload);
      toast("تم تحديث كارت الدرجات بنجاح");
    } else {
      await addDoc(collection(db, "grades"), { ...payload, createdAt: serverTimestamp() });
      toast("تم حفظ كارت الدرجات بنجاح");
    }

    resetGradeForm();
    await loadGradesAndBadgesForClass(state.activeClassId);
  } catch (err) {
    toast("فشل حفظ الدرجات: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

// منح وسام تقييم سلوكي
$("addBadgeForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const studentId = $("bStudentSelect").value || "";
  const stuObj = state.activeClassStudents.find((s) => s.id === studentId);
  const type = $("bType").value;
  const note = ($("bNote").value || "").trim();
  if (!studentId) return toast("اختر الطالب أولاً", "err");

  try {
    await addDoc(collection(db, "badges"), {
      classId: state.activeClassId,
      studentId,
      studentName: stuObj?.name || "",
      parentId: stuObj?.parentId || "",
      badge: type,
      note,
      teacherName: state.profile.name || "المعلم",
      createdAt: serverTimestamp()
    });
    $("bNote").value = "";
    toast("تم إرسال الوسام لولي الأمر");
    await loadGradesAndBadgesForClass(state.activeClassId);
  } catch (err) {
    toast("فشل الإرسال: " + err.message, "err");
  }
});

$("searchGradesInput")?.addEventListener("input", renderGradesList);
$("searchBadgesInput")?.addEventListener("input", renderBadgesList);

async function loadGradesAndBadgesForClass(classId) {
  const [gSnap, bSnap] = await Promise.all([
    getDocs(query(collection(db, "grades"), where("classId", "==", classId))),
    getDocs(query(collection(db, "badges"), where("classId", "==", classId)))
  ]);

  state.activeGrades = gSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));

  state.activeBadges = bSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

  renderGradesList();
  renderBadgesList();
}

function renderGradesList() {
  const box = $("gradesListView");
  if (!box) return;

  const isStaff = canManageClass();
  const myKidIds = new Set(state.activeClassStudents.filter((s) => s.parentId === state.user.uid).map((s) => s.id));
  const q = normSearch($("searchGradesInput")?.value || "");

  const filtered = state.activeGrades.filter((g) => {
    if (!isStaff && !myKidIds.has(g.studentId) && g.parentId !== state.user.uid) return false;
    if (!q) return true;
    const fieldsTxt = (g.fields || []).map((f) => `${f.label} ${f.score}`).join(" ");
    return normSearch(`${g.studentName || ""} ${g.subject || ""} ${fieldsTxt} ${g.note || ""}`).includes(q);
  });

  if (!filtered.length) {
    box.innerHTML = `<div class="empty" style="grid-column:1/-1;">لا توجد درجات مسجلة مطابقة</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((g, idx) => {
      // توافق مع أي درجات قديمة إن وجدت
      const fields = Array.isArray(g.fields) && g.fields.length
        ? g.fields
        : g.score
        ? [{ label: g.examName || "الدرجة", score: g.score }]
        : [];

      return `
      <div class="profile-card">
        <div class="pcard-head">
          <div class="pcard-title-wrap">
            <div class="pcard-index sky">${idx + 1}</div>
            <div style="min-width:0;">
              <div class="pcard-name">${esc(g.studentName || "طالب")}</div>
              <div class="pcard-sub">📘 ${esc(g.subject || "مادة")} • ${esc(g.teacherName || "")}</div>
            </div>
          </div>
          <span class="pcard-badge">${fields.length} حقل</span>
        </div>
        <div class="pcard-body">
          ${
            fields.length
              ? fields
                  .map(
                    (f) => `
                  <div class="info-cell">
                    <div class="info-lbl">${esc(f.label)}</div>
                    <div class="info-val" style="color:var(--primary); font-size:15px;">${esc(f.score)}</div>
                  </div>`
                  )
                  .join("")
              : `<div class="info-cell full"><div class="info-val">لا توجد حقول مضافة</div></div>`
          }
          ${
            g.note
              ? `<div class="info-cell full"><div class="info-lbl">ملاحظة المعلم</div><div class="info-val">${esc(g.note)}</div></div>`
              : ""
          }
        </div>
        ${
          isStaff
            ? `
          <div class="pcard-foot">
            <button class="btn btn-outline btn-sm" data-edit-grade="${esc(g.id)}">✏️ تعديل / إضافة حقول</button>
            <button class="btn btn-danger btn-sm" data-del-grade="${esc(g.id)}">🗑️ حذف</button>
          </div>`
            : ""
        }
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-edit-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = state.activeGrades.find((x) => x.id === btn.dataset.editGrade);
      if (!g) return;
      $("gEditDocId").value = g.id;
      $("gStudentSelect").value = g.studentId || "";
      $("gSubject").value = g.subject || "";
      $("gNote").value = g.note || "";
      $("gFormTitle").textContent = `✏️ تعديل درجات: ${g.studentName} (${g.subject})`;
      $("gCancelEditBtn").classList.remove("hidden");

      $("gFieldsContainer").innerHTML = "";
      const fields = Array.isArray(g.fields) && g.fields.length ? g.fields : [];
      if (fields.length) {
        fields.forEach((f) => appendGradeFieldRow(f.label || "", f.score || ""));
      } else {
        appendGradeFieldRow("", "");
      }
      $("teacherGradesBox").scrollIntoView({ behavior: "smooth" });
    });
  });

  box.querySelectorAll("[data-del-grade]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("هل تريد حذف كارت الدرجات هذا؟")) return;
      await deleteDoc(doc(db, "grades", btn.dataset.delGrade));
      toast("تم حذف الدرجات");
      await loadGradesAndBadgesForClass(state.activeClassId);
    });
  });
}

function renderBadgesList() {
  const box = $("badgesListView");
  if (!box) return;

  const isStaff = canManageClass();
  const myKidIds = new Set(state.activeClassStudents.filter((s) => s.parentId === state.user.uid).map((s) => s.id));
  const q = normSearch($("searchBadgesInput")?.value || "");

  const filtered = state.activeBadges.filter((b) => {
    if (!isStaff && !myKidIds.has(b.studentId) && b.parentId !== state.user.uid) return false;
    if (!q) return true;
    return normSearch(`${b.studentName || ""} ${b.badge || ""} ${b.note || ""}`).includes(q);
  });

  if (!filtered.length) {
    box.innerHTML = `<div class="empty">لا توجد أوسمة أو تقييمات مسجلة</div>`;
    return;
  }

  box.innerHTML = filtered
    .map(
      (b) => `
    <div class="list-row">
      <div class="row-main">
        <h4>${esc(b.badge)} — ${esc(b.studentName)}</h4>
        <p>${b.note ? esc(b.note) + " • " : ""}${esc(b.teacherName || "")} • ${formatDateTime(b.createdAt)}</p>
      </div>
      ${isStaff ? `<button class="btn btn-danger btn-sm" data-del-badge="${esc(b.id)}">🗑️</button>` : ""}
    </div>`
    )
    .join("");

  box.querySelectorAll("[data-del-badge]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("هل تريد حذف هذا الوسام؟")) return;
      await deleteDoc(doc(db, "badges", btn.dataset.delBadge));
      toast("تم حذف الوسام");
      await loadGradesAndBadgesForClass(state.activeClassId);
    });
  });
}

// ================== 10. تبويب الجداول (زر + لإضافة جدول بعنوان ووصف وصورة + تعديل وحذف + بحث) ==================
function openScheduleModal(editItem = null) {
  pendingSchImgFile = null;
  $("schImgInput").value = "";

  if (editItem) {
    $("scheduleModalTitle").textContent = "✏️ تعديل الجدول";
    $("schEditId").value = editItem.id;
    $("schTitleInput").value = editItem.title || "";
    $("schDescInput").value = editItem.description || "";
    existingSchImgUrl = editItem.imageUrl || "";
  } else {
    $("scheduleModalTitle").textContent = "➕ إضافة جدول جديد";
    $("schEditId").value = "";
    $("schTitleInput").value = "";
    $("schDescInput").value = "";
    existingSchImgUrl = "";
  }

  if (existingSchImgUrl) {
    $("schImgPreview").src = existingSchImgUrl;
    $("schImgPreviewWrap").classList.remove("hidden");
  } else {
    $("schImgPreviewWrap").classList.add("hidden");
  }

  $("scheduleModal").classList.remove("hidden");
}

$("openAddScheduleBtn")?.addEventListener("click", () => openScheduleModal(null));
$("closeScheduleModalBtn")?.addEventListener("click", () => $("scheduleModal").classList.add("hidden"));

$("schImgInput")?.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  pendingSchImgFile = file;
  const url = URL.createObjectURL(file);
  $("schImgPreview").src = url;
  $("schImgPreviewWrap").classList.remove("hidden");
});

$("schRemoveImgBtn")?.addEventListener("click", () => {
  pendingSchImgFile = null;
  existingSchImgUrl = "";
  $("schImgInput").value = "";
  $("schImgPreviewWrap").classList.add("hidden");
});

$("scheduleForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeClassId) return;

  const editId = ($("schEditId").value || "").trim();
  const title = ($("schTitleInput").value || "").trim();
  const description = ($("schDescInput").value || "").trim();

  if (!title && !description && !pendingSchImgFile && !existingSchImgUrl) {
    return toast("أدخل عنوان الجدول أو وصفه أو أضف صورة على الأقل", "err");
  }

  const btn = $("saveScheduleModalBtn");
  btn.disabled = true;

  try {
    let imageUrl = existingSchImgUrl;
    if (pendingSchImgFile) {
      const up = await uploadMediaSmart(pendingSchImgFile, true);
      imageUrl = up.url;
    }

    const payload = {
      classId: state.activeClassId,
      title: title || "جدول بدون عنوان",
      description,
      imageUrl,
      authorName: state.profile.name || "المعلم",
      updatedAt: serverTimestamp()
    };

    if (editId) {
      await updateDoc(doc(db, "schedules", editId), payload);
      toast("تم تعديل الجدول بنجاح");
    } else {
      await addDoc(collection(db, "schedules"), { ...payload, createdAt: serverTimestamp() });
      toast("تمت إضافة الجدول بنجاح");
    }

    $("scheduleModal").classList.add("hidden");
    await loadSchedulesForClass(state.activeClassId);
  } catch (err) {
    toast("فشل حفظ الجدول: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

$("searchSchedulesInput")?.addEventListener("input", renderSchedulesList);

async function loadSchedulesForClass(classId) {
  const snap = await getDocs(query(collection(db, "schedules"), where("classId", "==", classId)));
  state.activeSchedules = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));
  renderSchedulesList();
}

function renderSchedulesList() {
  const box = $("schedulesList");
  if (!box) return;

  const q = normSearch($("searchSchedulesInput")?.value || "");
  const filtered = state.activeSchedules.filter((s) => {
    if (!q) return true;
    return normSearch(`${s.title || ""} ${s.description || ""} ${s.authorName || ""}`).includes(q);
  });

  if (!filtered.length) {
    box.innerHTML = `<div class="empty">لا توجد جداول مضافة لهذا الصف بعد. ${canManageClass() ? "اضغط على زر (+) بالأعلى لإضافة جدول." : ""}</div>`;
    return;
  }

  const isStaff = canManageClass();

  box.innerHTML = filtered
    .map(
      (s) => `
    <div class="card post-card" style="margin-bottom:12px;">
      <div class="post-head">
        <div class="post-title" style="margin-bottom:0;">📅 ${esc(s.title || "جدول")}</div>
        <span class="post-time">${formatDateTime(s.updatedAt || s.createdAt)}</span>
      </div>
      ${s.description ? `<div class="post-body" style="margin-top:8px;">${esc(s.description)}</div>` : ""}
      ${s.imageUrl ? `<img class="post-img" src="${esc(s.imageUrl)}" data-zoom="${esc(s.imageUrl)}" alt="${esc(s.title)}" />` : ""}
      <div class="post-foot">
        <span>✍️ ${esc(s.authorName || "الإدارة")}</span>
        ${
          isStaff
            ? `
          <div class="row-actions">
            <button class="btn btn-outline btn-sm" data-edit-sch="${esc(s.id)}">✏️ تعديل</button>
            <button class="btn btn-danger btn-sm" data-del-sch="${esc(s.id)}">🗑️ حذف</button>
          </div>`
            : ""
        }
      </div>
    </div>`
    )
    .join("");

  box.querySelectorAll("[data-zoom]").forEach((img) => {
    img.addEventListener("click", () => openLightbox(img.dataset.zoom));
  });

  box.querySelectorAll("[data-edit-sch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = state.activeSchedules.find((x) => x.id === btn.dataset.editSch);
      if (item) openScheduleModal(item);
    });
  });

  box.querySelectorAll("[data-del-sch]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("هل تريد حذف هذا الجدول؟")) return;
      await deleteDoc(doc(db, "schedules", btn.dataset.delSch));
      toast("تم حذف الجدول");
      await loadSchedulesForClass(state.activeClassId);
    });
  });
}

// بطاقة الأقساط والخط لولي الأمر داخل تبويب الجدول
function renderParentStudentCards() {
  const box = $("parentStudentCardsSection");
  if (!box) return;
  if (canManageClass()) {
    box.innerHTML = "";
    return;
  }

  const myKids = state.activeClassStudents.filter((s) => s.parentId === state.user.uid);
  if (!myKids.length) {
    box.innerHTML = "";
    return;
  }

  box.innerHTML = myKids
    .map((k) => {
      const total = Number(k.totalFee || 0);
      const paid = Number(k.paidFee || 0);
      const rem = Math.max(0, total - paid);
      return `
      <div class="card">
        <div class="card-title">💳 بطاقة الطالب والأقساط — ${esc(k.name)}</div>
        <div class="grid-3">
          <div class="stat-card"><div class="stat-num">${formatMoney(total)}</div><div class="stat-label">القسط الكلي</div></div>
          <div class="stat-card stat-green"><div class="stat-num">${formatMoney(paid)}</div><div class="stat-label">المبلغ الواصل</div></div>
          <div class="stat-card ${rem > 0 ? "stat-red" : "stat-green"}"><div class="stat-num">${formatMoney(rem)}</div><div class="stat-label">المتبقي</div></div>
        </div>
        ${k.busInfo ? `<div class="alert alert-info" style="margin-top:12px; margin-bottom:0;">🚌 معلومات الخط: ${esc(k.busInfo)}</div>` : ""}
      </div>`;
    })
    .join("");
}

// ================== 11. تبويب المحادثات الفورية + بحث ==================
$("searchChatsInput")?.addEventListener("input", renderChatsList);

function renderChatsList() {
  const box = $("chatsList");
  if (!box || !state.activeClassId) return;

  const q = normSearch($("searchChatsInput")?.value || "");
  const isStaff = canManageClass();
  let peers = [];

  if (isStaff) {
    // المعلم/المدير يراسل أولياء أمور طلاب هذا الصف
    const map = new Map();
    state.activeClassStudents.forEach((s) => {
      if (!s.parentId) return;
      const p = state.parents.find((x) => x.id === s.parentId);
      const name = s.parentName || p?.name || "ولي أمر";
      const phone = s.parentPhone || p?.phone || cleanLoginDisplay(p?.email) || "";
      if (!map.has(s.parentId)) {
        map.set(s.parentId, { id: s.parentId, name, phone, kids: [s.name] });
      } else {
        map.get(s.parentId).kids.push(s.name);
      }
    });
    peers = [...map.values()].map((p) => ({
      id: p.id,
      name: p.name,
      sub: `ولي أمر: ${p.kids.join("، ")}`,
      phone: p.phone
    }));
  } else {
    // ولي الأمر يراسل معلمي هذا الصف
    const cls = state.classes.find((c) => c.id === state.activeClassId);
    const teacherIds = new Set([cls?.teacherId, ...(cls?.teacherIds || [])].filter(Boolean));
    state.teachers.forEach((t) => {
      if ((t.assignments || []).some((a) => a.classId === state.activeClassId)) {
        teacherIds.add(t.id);
      }
    });
    peers = state.teachers
      .filter((t) => teacherIds.has(t.id))
      .map((t) => {
        const subsForThisClass = (t.assignments || [])
          .filter((a) => a.classId === state.activeClassId)
          .map((a) => a.subject)
          .filter(Boolean);
        return {
          id: t.id,
          name: t.name || "معلم",
          sub: subsForThisClass.length ? `المادة: ${subsForThisClass.join("، ")}` : t.subject || "معلم الصف",
          phone: t.phone || cleanLoginDisplay(t.email) || ""
        };
      });
  }

  const filtered = peers.filter((p) => !q || normSearch(`${p.name} ${p.sub} ${p.phone}`).includes(q));

  if (!filtered.length) {
    box.innerHTML = `<div class="empty">لا توجد جهات اتصال مطابقة في هذا الصف</div>`;
    return;
  }

  box.innerHTML = filtered
    .map((p) => {
      const wa = toWhatsAppUrl(p.phone);
      return `
      <div class="list-row clickable" data-open-chat="${esc(p.id)}" data-chat-name="${esc(p.name)}" data-chat-sub="${esc(p.sub)}">
        <div class="row-left">
          <div class="avatar">${esc((p.name || "م").charAt(0))}</div>
          <div class="row-main">
            <h4>${esc(p.name)}</h4>
            <p>${esc(p.sub)}</p>
          </div>
        </div>
        <div class="row-actions">
          ${wa ? `<a href="${wa}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;" onclick="event.stopPropagation()">واتساب</a>` : ""}
          <span class="btn btn-primary btn-sm">💬 فتح</span>
        </div>
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-open-chat]").forEach((row) => {
    row.addEventListener("click", () => {
      openChatOverlay(row.dataset.openChat, row.dataset.chatName, row.dataset.chatSub);
    });
  });
}

function openChatOverlay(peerId, peerName, peerSub) {
  if (!peerId || !state.activeClassId) return;
  closeChatOverlay();

  const myId = state.user.uid;
  const chatId = `${state.activeClassId}_${[myId, peerId].sort().join("_")}`;
  activeChatMeta = { chatId, peerId, peerName, peerSub };

  $("chatPeerAvatar").textContent = (peerName || "م").charAt(0);
  $("chatPeerName").textContent = peerName;
  $("chatPeerSub").textContent = peerSub;
  $("chatMessages").innerHTML = `<div class="empty">جاري تحميل المحادثة...</div>`;
  $("chatOverlay").classList.remove("hidden");

  const msgsRef = query(collection(db, "chats", chatId, "messages"), orderBy("createdAt", "asc"));
  activeChatUnsub = onSnapshot(msgsRef, (snap) => {
    const msgs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const box = $("chatMessages");
    if (!msgs.length) {
      box.innerHTML = `<div class="empty">ابدأ المحادثة بكتابة رسالة بالأسفل</div>`;
      return;
    }

    box.innerHTML = msgs
      .map((m) => {
        const isMe = m.senderId === myId;
        return `
        <div class="msg ${isMe ? "msg-me" : "msg-other"}">
          ${m.text ? `<div>${esc(m.text)}</div>` : ""}
          ${m.imageUrl ? `<img src="${esc(m.imageUrl)}" data-zoom="${esc(m.imageUrl)}" alt="صورة" />` : ""}
          ${m.fileUrl ? `<a class="chat-file" href="${esc(m.fileUrl)}" target="_blank" download="${esc(m.fileName || "ملف")}">📎 ${esc(m.fileName || "ملف")}</a>` : ""}
          <span class="msg-time">${formatDateTime(m.createdAt)}</span>
        </div>`;
      })
      .join("");

    box.querySelectorAll("[data-zoom]").forEach((img) => {
      img.addEventListener("click", () => openLightbox(img.dataset.zoom));
    });
    box.scrollTop = box.scrollHeight;
  });
}

function closeChatOverlay() {
  if (activeChatUnsub) {
    activeChatUnsub();
    activeChatUnsub = null;
  }
  activeChatMeta = null;
  clearChatAttachment();
  $("chatOverlay")?.classList.add("hidden");
}

function clearChatAttachment() {
  pendingChatAttachment = null;
  if ($("chatImageInput")) $("chatImageInput").value = "";
  if ($("chatFileInput")) $("chatFileInput").value = "";
  $("chatAttachPreview")?.classList.add("hidden");
}

$("closeChatBtn")?.addEventListener("click", closeChatOverlay);
$("clearChatAttachBtn")?.addEventListener("click", clearChatAttachment);

$("chatImageInput")?.addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  pendingChatAttachment = { file: f, isImage: true };
  $("chatAttachName").textContent = `🖼️ صورة: ${f.name}`;
  $("chatAttachPreview").classList.remove("hidden");
});

$("chatFileInput")?.addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  pendingChatAttachment = { file: f, isImage: false };
  $("chatAttachName").textContent = `📎 ملف: ${f.name}`;
  $("chatAttachPreview").classList.remove("hidden");
});

$("chatForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeChatMeta) return;

  const text = ($("chatInput").value || "").trim();
  if (!text && !pendingChatAttachment) return;

  const btn = $("chatSendBtn");
  btn.disabled = true;

  try {
    let imageUrl = "";
    let fileUrl = "";
    let fileName = "";

    if (pendingChatAttachment) {
      const up = await uploadMediaSmart(pendingChatAttachment.file, pendingChatAttachment.isImage);
      if (pendingChatAttachment.isImage) imageUrl = up.url;
      else {
        fileUrl = up.url;
        fileName = up.name;
      }
    }

    await setDoc(
      doc(db, "chats", activeChatMeta.chatId),
      {
        classId: state.activeClassId,
        participants: [state.user.uid, activeChatMeta.peerId],
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    await addDoc(collection(db, "chats", activeChatMeta.chatId, "messages"), {
      senderId: state.user.uid,
      senderName: state.profile.name || "",
      text,
      imageUrl,
      fileUrl,
      fileName,
      createdAt: serverTimestamp()
    });

    $("chatInput").value = "";
    clearChatAttachment();
  } catch (err) {
    toast("فشل إرسال الرسالة: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});
