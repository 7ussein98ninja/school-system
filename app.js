import {
  SUPER_ADMIN_EMAIL,
  DEFAULT_SCHOOL,
  auth,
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
  openLightbox,
  downloadReceiptImage,
  translateAuthError,
  uploadMediaSmart,
  initTheme,
  applyBranding,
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
  arrayUnion,
  increment
} from "./core.js";

import {
  loadAdminDashboard,
  setPreviewClassHandler
} from "./admin.js";

import {
  loadSuperAdminDashboard,
  setEnterSchoolHandler
} from "./superadmin.js";

let currentAttDraft = {};
let activeAttendanceDocId = "";
let activeChatUnsub = null;
let unreadChatsUnsub = null;
let activeChatMeta = null;
let pendingChatAttachment = null;
let pendingSchImgFile = null;
let existingSchImgUrl = "";
let deferredPwaPrompt = null;

function getSid() {
  return state.activeSchoolId || "";
}

// ================== 1. تشغيل التطبيق وتهيئة PWA ==================
initTheme();
bindBrandingControls();
applyBranding(DEFAULT_SCHOOL);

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

async function handleSignOut() {
  closeChatOverlay();
  stopUnreadChatsListener();
  await fbSignOut(auth);
}

$("logoutBtn")?.addEventListener("click", handleSignOut);
$("frozenLogoutBtn")?.addEventListener("click", handleSignOut);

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

  const ok = await confirmAction({
    title: "تأكيد تغيير كلمة المرور",
    message: "هل أنت متأكد من تحديث كلمة المرور الخاصة بحسابك الآن؟",
    confirmText: "نعم، حدّث كلمة المرور"
  });
  if (!ok) return;

  try {
    await updatePassword(auth.currentUser, newPwd);
    showAlert(msg, "تم تحديث كلمة المرور بنجاح", "ok");
    setTimeout(() => $("pwdModal").classList.add("hidden"), 1100);
  } catch (err) {
    showAlert(msg, "يتطلب تغيير كلمة المرور تسجيل دخول حديث؛ سجّل خروجاً ثم ادخل مجدداً وحاول.");
  }
});

// ================== 3. شاشة التجميد ومراقبة حالة الدخول ==================
function hideAllWorkspaces() {
  $("superAdminPanel")?.classList.add("hidden");
  $("adminPanel")?.classList.add("hidden");
  $("classView")?.classList.add("hidden");
  $("frozenView")?.classList.add("hidden");
  $("globalAnnouncementsBox")?.classList.add("hidden");
}

function showFrozenScreen(title, message) {
  hideAllWorkspaces();
  $("switchSuperAdminBtn")?.classList.add("hidden");
  $("switchAdminBtn")?.classList.add("hidden");
  if ($("frozenTitle")) $("frozenTitle").textContent = title;
  if ($("frozenMsg")) $("frozenMsg").textContent = message;
  $("frozenView")?.classList.remove("hidden");
}

onAuthStateChanged(auth, async (user) => {
  stopUnreadChatsListener();
  closeChatOverlay();

  if (!user) {
    state.user = null;
    state.profile = null;
    state.isSuperAdmin = false;
    state.activeSchoolId = "";
    state.activeClassId = null;
    state.unreadByChat = {};
    state.school = { ...DEFAULT_SCHOOL };
    applyBranding(DEFAULT_SCHOOL);
    hideAllWorkspaces();
    $("appView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    return;
  }

  state.user = user;
  const isSuper = (user.email || "").toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
  state.isSuperAdmin = isSuper;

  $("loginView").classList.add("hidden");
  $("appView").classList.remove("hidden");

  try {
    if (isSuper) {
      state.profile = {
        id: user.uid,
        role: "superadmin",
        name: "المالك العام",
        email: user.email
      };
      $("userDisplayName").textContent = "المالك العام";
      $("userRolePill").textContent = "Super Admin";
      openSuperAdminMode();
      return;
    }

    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (!userSnap.exists()) {
      applyBranding(DEFAULT_SCHOOL);
      $("userDisplayName").textContent = cleanLoginDisplay(user.email);
      $("userRolePill").textContent = "غير مفعّل";
      showFrozenScreen(
        "تم إلغاء صلاحية الحساب",
        "هذا الحساب غير مرتبط بأي مدرسة فعّالة أو تم حذف صلاحياته من قبل الإدارة."
      );
      return;
    }

    state.profile = { id: user.uid, ...userSnap.data() };
    const roleMap = { admin: "مدير المدرسة", teacher: "معلم", parent: "ولي أمر" };
    $("userDisplayName").textContent = state.profile.name || cleanLoginDisplay(user.email);
    $("userRolePill").textContent = roleMap[state.profile.role] || state.profile.role;

    if (state.profile.isDisabled === true) {
      applyBranding(DEFAULT_SCHOOL);
      showFrozenScreen(
        "تم إيقاف الحساب مؤقتاً",
        "تم إيقاف صلاحية دخول هذا الحساب مؤقتاً. يرجى التواصل مع المالك العام أو إدارة المدرسة."
      );
      return;
    }

    const sid = state.profile.schoolId || "";
    if (!sid) {
      applyBranding(DEFAULT_SCHOOL);
      showFrozenScreen(
        "الحساب غير مرتبط بمدرسة",
        "لم يتم ربط هذا الحساب بمدرسة حتى الآن. يرجى التواصل مع المالك العام."
      );
      return;
    }

    state.activeSchoolId = sid;
    const schoolSnap = await getDoc(doc(db, "schools", sid));
    if (!schoolSnap.exists()) {
      applyBranding(DEFAULT_SCHOOL);
      showFrozenScreen(
        "المدرسة غير متاحة",
        "تعذر العثور على بيانات هذه المدرسة أو تم حذفها من النظام."
      );
      return;
    }

    const schoolData = { ...DEFAULT_SCHOOL, id: schoolSnap.id, ...schoolSnap.data() };
    state.school = schoolData;
    applyBranding(schoolData);
    if ($("headerSchoolSub")) $("headerSchoolSub").textContent = "المنصة التعليمية المتكاملة";

    if (schoolData.isFrozen === true) {
      showFrozenScreen(
        "تم تجميد الاشتراك مؤقتاً",
        `تم إيقاف الدخول لمدرسة «${schoolData.name || "المدرسة"}» لحين تجديد الاشتراك. جميع بيانات الطلاب والأقساط محفوظة بأمان تام.`
      );
      return;
    }

    const isAdmin = state.profile.role === "admin";
    $("switchSuperAdminBtn").classList.add("hidden");
    $("switchAdminBtn").classList.toggle("hidden", !isAdmin);

    startUnreadChatsListener(user.uid, sid);
    await loadPublicAnnouncements(sid);

    if (isAdmin) {
      state.isAdminPreviewMode = false;
      openAdminMode();
    } else {
      hideAllWorkspaces();
      $("classView").classList.remove("hidden");
      await loadClassesForCurrentUser();
    }
  } catch (err) {
    toast("حدث خطأ أثناء تحميل الحساب: " + translateAuthError(err), "err");
  }
});

async function loadPublicAnnouncements(schoolId = null) {
  const sid = schoolId || getSid();
  if (!sid) return;
  try {
    const snap = await getDocs(query(collection(db, "announcements"), where("schoolId", "==", sid)));
    state.announcements = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    renderGlobalAnnouncements(state.announcements);
  } catch (_) {}
}

// ================== 4. التنقل بين المالك العام ومدير المدرسة والصفوف ==================
function openSuperAdminMode() {
  state.activeSchoolId = "";
  state.activeClassId = null;
  state.isAdminPreviewMode = false;
  stopUnreadChatsListener();
  state.school = { ...DEFAULT_SCHOOL };
  applyBranding(DEFAULT_SCHOOL);
  if ($("headerSchoolSub")) $("headerSchoolSub").textContent = "لوحة المالك العام — إدارة المدارس والاشتراكات";

  hideAllWorkspaces();
  $("switchSuperAdminBtn")?.classList.add("hidden");
  $("switchAdminBtn")?.classList.add("hidden");
  $("superAdminPanel")?.classList.remove("hidden");
  loadSuperAdminDashboard();
}

async function enterSchoolAsSuperAdmin(schoolId) {
  if (!schoolId) return;
  state.activeSchoolId = schoolId;
  state.activeClassId = null;
  state.isAdminPreviewMode = false;

  await loadSchoolSettings(schoolId);
  if ($("headerSchoolSub")) $("headerSchoolSub").textContent = "إدارة المدرسة (وضع المالك العام)";

  $("switchSuperAdminBtn")?.classList.remove("hidden");
  $("switchSuperAdminBtn").textContent = "👑 لوحة المالك";
  $("switchAdminBtn")?.classList.remove("hidden");

  startUnreadChatsListener(state.user.uid, schoolId);
  await loadPublicAnnouncements(schoolId);
  openAdminMode();
}

setEnterSchoolHandler((sid) => enterSchoolAsSuperAdmin(sid));

$("switchSuperAdminBtn")?.addEventListener("click", () => {
  if (state.isSuperAdmin) openSuperAdminMode();
});

function openAdminMode() {
  state.isAdminPreviewMode = false;
  hideAllWorkspaces();
  $("adminPanel").classList.remove("hidden");
  $("switchAdminBtn").textContent = "🏫 معاينة الصفوف";
  if (state.announcements?.length) renderGlobalAnnouncements(state.announcements);
  loadAdminDashboard();
}

async function openClassPreviewFromAdmin(targetClassId = null) {
  state.isAdminPreviewMode = true;
  hideAllWorkspaces();
  $("classView").classList.remove("hidden");
  $("switchAdminBtn").textContent = "🛡️ العودة للوحة المدير";
  if (state.announcements?.length) renderGlobalAnnouncements(state.announcements);
  await loadClassesForCurrentUser(targetClassId);
}

setPreviewClassHandler((cid) => openClassPreviewFromAdmin(cid));

$("switchAdminBtn")?.addEventListener("click", () => {
  if (state.isAdminPreviewMode) openAdminMode();
  else openClassPreviewFromAdmin();
});

// ================== 5. نظام إشعارات الرسائل الجديدة الحية ==================
function stopUnreadChatsListener() {
  if (unreadChatsUnsub) {
    unreadChatsUnsub();
    unreadChatsUnsub = null;
  }
}

function startUnreadChatsListener(uid, schoolId) {
  stopUnreadChatsListener();
  if (!uid || !schoolId) return;

  const qChats = query(collection(db, "chats"), where("participants", "array-contains", uid));
  unreadChatsUnsub = onSnapshot(
    qChats,
    (snap) => {
      const nextMap = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.schoolId && data.schoolId !== schoolId) return;
        const cnt = Number(data.unread?.[uid] || 0);
        const peerId = (data.participants || []).find((p) => p !== uid) || "";
        nextMap[d.id] = {
          count: cnt,
          classId: data.classId || "",
          peerId,
          lastMessage: data.lastMessage || "",
          updatedAt: data.updatedAt || null
        };
      });
      state.unreadByChat = nextMap;
      updateUnreadBadgesUI();
      if (state.activeClassId) {
        renderClassChips();
        renderChatsList();
      }
    },
    () => {}
  );
}

function getUnreadCountForClass(classId) {
  let sum = 0;
  Object.values(state.unreadByChat || {}).forEach((item) => {
    if (!classId || item.classId === classId) sum += Number(item.count || 0);
  });
  return sum;
}

function updateUnreadBadgesUI() {
  const badge = $("chatsUnreadBadge");
  if (!badge) return;
  const count = state.activeClassId ? getUnreadCountForClass(state.activeClassId) : getUnreadCountForClass(null);
  badge.textContent = count > 99 ? "99+" : String(count);
  badge.classList.toggle("hidden", count <= 0);
}

// ================== 6. تحميل الصفوف (معزولة بالكامل بـ schoolId) ==================
function canManageClass() {
  return state.isSuperAdmin || state.profile?.role === "admin" || state.profile?.role === "teacher";
}

async function loadClassesForCurrentUser(preferredClassId = null) {
  const sid = getSid();
  if (!sid) return;

  const uid = state.user.uid;
  const role = state.profile.role;
  const isStaff = canManageClass();

  const [clsSnap, usersSnap, stuSnap] = await Promise.all([
    getDocs(query(collection(db, "classes"), where("schoolId", "==", sid))),
    isStaff
      ? getDocs(query(collection(db, "users"), where("schoolId", "==", sid)))
      : getDocs(query(collection(db, "users"), where("schoolId", "==", sid), where("role", "==", "teacher"))),
    isStaff
      ? getDocs(query(collection(db, "students"), where("schoolId", "==", sid)))
      : getDocs(query(collection(db, "students"), where("schoolId", "==", sid), where("parentId", "==", uid)))
  ]);

  const allClasses = clsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.name || a.code || a.id).localeCompare(b.name || b.code || b.id, "ar"));

  const fetchedUsers = usersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  state.teachers = fetchedUsers.filter((u) => u.role === "teacher");
  state.parents = isStaff ? fetchedUsers.filter((u) => u.role === "parent") : [state.profile];
  state.students = stuSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  let visibleClasses = [];
  if (state.isSuperAdmin || role === "admin") {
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
    const myKidsClassIds = new Set(state.students.map((s) => s.classId).filter(Boolean));
    visibleClasses = allClasses.filter((c) => myKidsClassIds.has(c.id));
  }

  state.classes = visibleClasses;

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
  if (!bar) return;
  bar.innerHTML = state.classes
    .map((c) => {
      const unread = getUnreadCountForClass(c.id);
      return `
      <button class="chip ${c.id === state.activeClassId ? "active" : ""}" data-select-class="${esc(c.id)}">
        🏫 ${esc(c.name || c.code || c.id)}
        ${unread > 0 ? `<span class="unread-pill" style="margin-right:4px;">${unread}</span>` : ""}
      </button>`;
    })
    .join("");

  bar.querySelectorAll("[data-select-class]").forEach((btn) => {
    btn.addEventListener("click", () => selectActiveClass(btn.dataset.selectClass));
  });
}

async function selectActiveClass(classId) {
  state.activeClassId = classId;
  renderClassChips();
  updateUnreadBadgesUI();

  const cls = state.classes.find((c) => c.id === classId);
  if (!cls) return;

  state.activeClassStudents = state.students
    .filter((s) => s.classId === classId)
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

  $("classHeroBanner").classList.remove("hidden");
  $("heroClassName").textContent = cls.name || cls.code || cls.id;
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

  const stuOpts =
    `<option value="">— اختر الطالب —</option>` +
    state.activeClassStudents.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("");
  if ($("gStudentSelect")) $("gStudentSelect").innerHTML = stuOpts;
  if ($("bStudentSelect")) $("bStudentSelect").innerHTML = stuOpts;

  if ($("attDateInput") && !$("attDateInput").value) {
    $("attDateInput").value = todayISO();
  }

  if ($("gFieldsContainer") && !$("gFieldsContainer").children.length) {
    appendGradeFieldRow("الشهر الأول", "");
    appendGradeFieldRow("الشهر الثاني", "");
  }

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

// ================== 7. التنقل بين تبويبات الصف ==================
document.querySelectorAll("[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    ["community", "students", "attendance", "grades", "schedule", "chats"].forEach((t) => {
      $(`tab-${t}`)?.classList.toggle("hidden", t !== tab);
    });
  });
});

// ================== 8. تبويب المجتمع ==================
$("postForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const sid = getSid();
  if (!state.activeClassId || !sid) return toast("اختر صفاً أولاً", "err");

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
      schoolId: sid,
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
    toast("فشل النشر: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "نشر في مجتمع الصف";
  }
});

$("searchPostsInput")?.addEventListener("input", renderPostsList);

async function loadPostsForClass(classId) {
  const sid = getSid();
  const snap = await getDocs(
    query(collection(db, "posts"), where("schoolId", "==", sid), where("classId", "==", classId))
  );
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
      const p = state.activePosts.find((x) => x.id === btn.dataset.delPost);
      const ok = await confirmAction({
        title: "حذف المنشور",
        message: `هل أنت متأكد من حذف المنشور «${p?.title || "المحدد"}» نهائياً من مجتمع الصف؟`,
        confirmText: "نعم، احذف المنشور",
        danger: true
      });
      if (!ok) return;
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

// ================== 9. دليل طلاب الصف للمعلم ==================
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
      const hasRealParent = s.parentId && !s.parentId.startsWith("draft_");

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
            hasRealParent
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

// ================== 10. الغيابات + تبليغ الغياب الفوري عبر واتساب ==================
$("attDateInput")?.addEventListener("change", () => {
  if (state.activeClassId) loadAttendanceForClass(state.activeClassId);
});
$("searchAttStudentsInput")?.addEventListener("input", renderAttendanceTakeList);
$("searchAttLogInput")?.addEventListener("input", renderSavedAttendanceLog);

$("saveAttBtn")?.addEventListener("click", async () => {
  const sid = getSid();
  if (!state.activeClassId || !sid) return;
  const date = $("attDateInput").value || todayISO();
  const docId = activeAttendanceDocId || `${state.activeClassId}_${date}`;

  const alreadySaved = Object.keys(state.activeAttendanceMap || {}).length > 0;
  if (alreadySaved) {
    const ok = await confirmAction({
      title: "تأكيد تعديل سجل الغيابات",
      message: `سجل الغيابات ليوم (${date}) محفوظ مسبقاً.\nهل أنت متأكد من تحديثه بالتغييرات الجديدة؟`,
      confirmText: "نعم، حدّث السجل"
    });
    if (!ok) return;
  }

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
        schoolId: sid,
        classId: state.activeClassId,
        date,
        records,
        updatedBy: state.profile.name || "المعلم",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    activeAttendanceDocId = docId;
    state.activeAttendanceMap = records;
    toast(`تم حفظ غيابات يوم ${date} بنجاح`);
    renderSavedAttendanceLog();
  } catch (err) {
    toast("فشل حفظ الغيابات: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
});

async function loadAttendanceForClass(classId) {
  const sid = getSid();
  if (canManageClass()) {
    const date = $("attDateInput")?.value || todayISO();
    const snap = await getDocs(
      query(collection(db, "attendance"), where("schoolId", "==", sid), where("classId", "==", classId))
    );
    const matchedDoc = snap.docs.find((d) => d.data().date === date);
    const saved = matchedDoc ? matchedDoc.data().records || {} : {};
    activeAttendanceDocId = matchedDoc ? matchedDoc.id : `${classId}_${date}`;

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

  const clsName = state.classes.find((c) => c.id === state.activeClassId)?.name || state.activeClassId || "";
  const schoolName = state.school?.name || "المدرسة";

  listBox.innerHTML = filtered
    .map((item, idx) => {
      const sm = statusMeta[item.status] || statusMeta.present;
      let absentWaBtn = "";

      if (item.status === "absent") {
        const stu = state.activeClassStudents.find((s) => s.id === item.studentId);
        const p = stu ? state.parents.find((x) => x.id === stu.parentId) : null;
        const phone = stu?.parentPhone || p?.phone || cleanLoginDisplay(p?.email) || "";
        const waMsg = [
          `السلام عليكم ورحمة الله وبركاته`,
          `إشعار غياب من ${schoolName} 🎓`,
          `نود إعلامكم بتغيب الطالب: ${item.studentName}`,
          `الصف: ${clsName}`,
          `التاريخ: ${date}`,
          `يرجى المتابعة وإبلاغ الإدارة في حال وجود عذر، وشكراً لتعاونكم.`
        ].join("\n");
        const waUrl = toWhatsAppUrl(phone, waMsg);
        if (waUrl) {
          absentWaBtn = `<a href="${waUrl}" target="_blank" class="btn btn-wa btn-sm" style="text-decoration:none;">💬 تبليغ غياب</a>`;
        }
      }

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
          ${absentWaBtn}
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
  const schoolId = getSid();
  const sid = $("eaStudentId").value;
  const date = $("eaDate").value;
  const status = $("eaStatusSelect").value;
  const note = ($("eaNoteInput").value || "").trim();
  const docId = activeAttendanceDocId || `${state.activeClassId}_${date}`;

  const oldRec = state.activeAttendanceMap[sid] || {};
  const stuName = oldRec.studentName || state.activeClassStudents.find((s) => s.id === sid)?.name || "الطالب";
  const statusNames = { present: "حاضر ✅", absent: "غائب ❌", excused: "مجاز 📝" };

  const ok = await confirmAction({
    title: "تأكيد تعديل حالة الغياب",
    message: `هل أنت متأكد من تعديل حالة الطالب «${stuName}» ليوم (${date}) إلى «${statusNames[status] || status}»؟`,
    confirmText: "نعم، احفظ التعديل"
  });
  if (!ok) return;

  const btn = $("saveEditAttBtn");
  btn.disabled = true;
  try {
    const updatedRec = {
      studentId: sid,
      studentName: stuName,
      status,
      note
    };

    const nextMap = { ...state.activeAttendanceMap, [sid]: updatedRec };
    await setDoc(
      doc(db, "attendance", docId),
      {
        schoolId,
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
    toast("فشل التعديل: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
});

async function renderParentAttendanceView(classId) {
  const sid = getSid();
  const box = $("parentAttendanceBox");
  if (!box) return;

  const myKids = state.activeClassStudents.filter((s) => s.parentId === state.user.uid);
  if (!myKids.length) {
    box.innerHTML = `<div class="empty">لا يوجد أبناء مسجلون في هذا الصف</div>`;
    return;
  }

  const snap = await getDocs(
    query(collection(db, "attendance"), where("schoolId", "==", sid), where("classId", "==", classId))
  );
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

// ================== 11. الدرجات الحرة والأوسمة ==================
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

$("gQuickChips")?.querySelectorAll(".quick-chip").forEach((chip) => {
  chip.addEventListener("click", () => appendGradeFieldRow(chip.dataset.qtitle || "", ""));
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
  const sid = getSid();
  if (!state.activeClassId || !sid) return;

  const studentId = $("gStudentSelect").value || "";
  const stuObj = state.activeClassStudents.find((s) => s.id === studentId);
  const subject = ($("gSubject").value || "").trim();
  const note = ($("gNote").value || "").trim();
  const editId = ($("gEditDocId").value || "").trim();

  const fields = [];
  $("gFieldsContainer").querySelectorAll(".grade-row").forEach((row) => {
    const label = (row.querySelector(".gf-title")?.value || "").trim();
    const score = (row.querySelector(".gf-score")?.value || "").trim();
    if (label || score) fields.push({ label: label || "درجة", score: score || "—" });
  });

  if (!studentId && !subject && !fields.length) {
    return toast("اختر طالباً أو أضف مادة وحقلاً واحداً على الأقل", "err");
  }

  if (editId) {
    const ok = await confirmAction({
      title: "تأكيد تعديل كارت الدرجات",
      message: `هل أنت متأكد من حفظ التعديلات على درجات الطالب «${stuObj?.name || "المحدد"}» في مادة «${subject || "المحددة"}»؟`,
      confirmText: "نعم، احفظ التعديلات"
    });
    if (!ok) return;
  }

  const btn = $("saveGradeBtn");
  btn.disabled = true;

  try {
    const payload = {
      schoolId: sid,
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
    toast("فشل حفظ الدرجات: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
});

$("addBadgeForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const sid = getSid();
  const studentId = $("bStudentSelect").value || "";
  const stuObj = state.activeClassStudents.find((s) => s.id === studentId);
  const type = $("bType").value;
  const note = ($("bNote").value || "").trim();
  if (!studentId) return toast("اختر الطالب أولاً", "err");

  try {
    await addDoc(collection(db, "badges"), {
      schoolId: sid,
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
    toast("فشل الإرسال: " + translateAuthError(err), "err");
  }
});

$("searchGradesInput")?.addEventListener("input", renderGradesList);
$("searchBadgesInput")?.addEventListener("input", renderBadgesList);

async function loadGradesAndBadgesForClass(classId) {
  const sid = getSid();
  const isStaff = canManageClass();
  const uid = state.user.uid;

  const [gSnap, bSnap] = await Promise.all([
    isStaff
      ? getDocs(query(collection(db, "grades"), where("schoolId", "==", sid), where("classId", "==", classId)))
      : getDocs(query(collection(db, "grades"), where("schoolId", "==", sid), where("parentId", "==", uid))),
    isStaff
      ? getDocs(query(collection(db, "badges"), where("schoolId", "==", sid), where("classId", "==", classId)))
      : getDocs(query(collection(db, "badges"), where("schoolId", "==", sid), where("parentId", "==", uid)))
  ]);

  state.activeGrades = gSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((g) => g.classId === classId)
    .sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));

  state.activeBadges = bSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((b) => b.classId === classId)
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

  renderGradesList();
  renderBadgesList();
}

function renderGradesList() {
  const box = $("gradesListView");
  if (!box) return;

  const isStaff = canManageClass();
  const q = normSearch($("searchGradesInput")?.value || "");

  const filtered = state.activeGrades.filter((g) => {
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
          ${g.note ? `<div class="info-cell full"><div class="info-lbl">ملاحظة المعلم</div><div class="info-val">${esc(g.note)}</div></div>` : ""}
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
      if (fields.length) fields.forEach((f) => appendGradeFieldRow(f.label || "", f.score || ""));
      else appendGradeFieldRow("", "");
      $("teacherGradesBox").scrollIntoView({ behavior: "smooth" });
    });
  });

  box.querySelectorAll("[data-del-grade]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const g = state.activeGrades.find((x) => x.id === btn.dataset.delGrade);
      const ok = await confirmAction({
        title: "حذف كارت الدرجات",
        message: `هل أنت متأكد من حذف درجات الطالب «${g?.studentName || "المحدد"}» لمادة «${g?.subject || ""}» نهائياً؟`,
        confirmText: "نعم، احذف الدرجات",
        danger: true
      });
      if (!ok) return;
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
  const q = normSearch($("searchBadgesInput")?.value || "");

  const filtered = state.activeBadges.filter((b) => {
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
      const b = state.activeBadges.find((x) => x.id === btn.dataset.delBadge);
      const ok = await confirmAction({
        title: "حذف الوسام التقييمي",
        message: `هل أنت متأكد من حذف وسام «${b?.badge || ""}» للطالب «${b?.studentName || "المحدد"}»؟`,
        confirmText: "نعم، احذف الوسام",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "badges", btn.dataset.delBadge));
      toast("تم حذف الوسام");
      await loadGradesAndBadgesForClass(state.activeClassId);
    });
  });
}

// ================== 12. الجداول وبطاقة الأقساط + حفظ الوصل كصورة لولي الأمر ==================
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
  $("schImgPreview").src = URL.createObjectURL(file);
  $("schImgPreviewWrap").classList.remove("hidden");
});

$("schRemoveImgBtn")?.addEventListener("click", async () => {
  const ok = await confirmAction({
    title: "إزالة صورة الجدول",
    message: "هل أنت متأكد من إزالة صورة هذا الجدول؟",
    confirmText: "نعم، أزل الصورة",
    danger: true
  });
  if (!ok) return;
  pendingSchImgFile = null;
  existingSchImgUrl = "";
  $("schImgInput").value = "";
  $("schImgPreviewWrap").classList.add("hidden");
});

$("scheduleForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const sid = getSid();
  if (!state.activeClassId || !sid) return;

  const editId = ($("schEditId").value || "").trim();
  const title = ($("schTitleInput").value || "").trim();
  const description = ($("schDescInput").value || "").trim();

  if (!title && !description && !pendingSchImgFile && !existingSchImgUrl) {
    return toast("أدخل عنوان الجدول أو وصفه أو أضف صورة على الأقل", "err");
  }

  if (editId) {
    const ok = await confirmAction({
      title: "تأكيد تعديل الجدول",
      message: `هل أنت متأكد من حفظ التعديلات على الجدول «${title || "المحدد"}»؟`,
      confirmText: "نعم، احفظ التعديلات"
    });
    if (!ok) return;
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
      schoolId: sid,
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
    toast("فشل حفظ الجدول: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
});

$("searchSchedulesInput")?.addEventListener("input", renderSchedulesList);

async function loadSchedulesForClass(classId) {
  const sid = getSid();
  const snap = await getDocs(
    query(collection(db, "schedules"), where("schoolId", "==", sid), where("classId", "==", classId))
  );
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
      const item = state.activeSchedules.find((x) => x.id === btn.dataset.delSch);
      const ok = await confirmAction({
        title: "حذف الجدول",
        message: `هل أنت متأكد من حذف الجدول «${item?.title || "المحدد"}» نهائياً؟`,
        confirmText: "نعم، احذف الجدول",
        danger: true
      });
      if (!ok) return;
      await deleteDoc(doc(db, "schedules", btn.dataset.delSch));
      toast("تم حذف الجدول");
      await loadSchedulesForClass(state.activeClassId);
    });
  });
}

// بطاقة الأقساط والدفعات لولي الأمر مع إمكانية حفظ الوصل كصورة PNG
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

  const clsName = state.classes.find((c) => c.id === state.activeClassId)?.name || state.activeClassId || "";

  box.innerHTML = myKids
    .map((k) => {
      const total = Number(k.totalFee || 0);
      const paid = Number(k.paidFee || 0);
      const rem = Math.max(0, total - paid);
      const pays = Array.isArray(k.payments) ? [...k.payments].reverse() : [];

      return `
      <div class="card">
        <div class="card-title">
          <span>💳 الأقساط والوصولات — ${esc(k.name)}</span>
          <button type="button" class="btn btn-outline btn-sm" data-parent-sum-rcp="${esc(k.id)}">🖼️ حفظ وصل ملخص كصورة</button>
        </div>
        <div class="grid-3">
          <div class="stat-card"><div class="stat-num">${formatMoney(total)}</div><div class="stat-label">القسط الكلي</div></div>
          <div class="stat-card stat-green"><div class="stat-num">${formatMoney(paid)}</div><div class="stat-label">المبلغ الواصل</div></div>
          <div class="stat-card ${rem > 0 ? "stat-red" : "stat-green"}"><div class="stat-num">${formatMoney(rem)}</div><div class="stat-label">المتبقي</div></div>
        </div>
        ${k.busInfo ? `<div class="alert alert-info" style="margin-top:12px;">🚌 معلومات الخط: ${esc(k.busInfo)}</div>` : ""}
        ${
          pays.length
            ? `
          <div style="margin-top:14px;">
            <div style="font-size:13.5px; font-weight:800; margin-bottom:8px;">📜 سجل الدفعات المستلمة</div>
            ${pays
              .map(
                (p) => `
              <div class="pay-item-row">
                <div class="row-main">
                  <h4>💵 ${formatMoney(p.amount)} دينار — ${esc(p.date || "")}</h4>
                  <p>المستلم: ${esc(p.receiver || "الإدارة")} • رقم الوصل: ${esc(p.receiptNo || "—")}</p>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-parent-pay-rcp="${esc(k.id)}|${esc(p.id)}">🖼️ حفظ الوصل</button>
              </div>`
              )
              .join("")}
          </div>`
            : ""
        }
      </div>`;
    })
    .join("");

  box.querySelectorAll("[data-parent-sum-rcp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const k = myKids.find((x) => x.id === btn.dataset.parentSumRcp);
      if (!k) return;
      const total = Number(k.totalFee || 0);
      const paid = Number(k.paidFee || 0);
      downloadReceiptImage({
        studentName: k.name,
        className: clsName,
        parentName: k.parentName || state.profile?.name || "",
        totalFee: total,
        paidFee: paid,
        remainingFee: Math.max(0, total - paid),
        paymentAmount: null,
        paymentDate: todayISO(),
        receiver: "الإدارة",
        note: "كشف خلاصة الأقساط الدراسية"
      });
    });
  });

  box.querySelectorAll("[data-parent-pay-rcp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [sid, pid] = btn.dataset.parentPayRcp.split("|");
      const k = myKids.find((x) => x.id === sid);
      const pay = (k?.payments || []).find((x) => x.id === pid);
      if (!k || !pay) return;
      const total = Number(k.totalFee || 0);
      const paid = Number(k.paidFee || 0);
      downloadReceiptImage({
        studentName: k.name,
        className: clsName,
        parentName: k.parentName || state.profile?.name || "",
        totalFee: total,
        paidFee: paid,
        remainingFee: Math.max(0, total - paid),
        paymentAmount: pay.amount,
        paymentDate: pay.date || todayISO(),
        receiptNo: pay.receiptNo || "",
        receiver: pay.receiver || "الإدارة",
        note: pay.note || ""
      });
    });
  });
}

// ================== 13. المحادثات الفورية + عدّاد الرسائل غير المقروءة ==================
$("searchChatsInput")?.addEventListener("input", renderChatsList);

function makeChatId(classId, uidA, uidB) {
  return `${classId}_${[uidA, uidB].sort().join("_")}`;
}

function renderChatsList() {
  const box = $("chatsList");
  if (!box || !state.activeClassId) return;

  const q = normSearch($("searchChatsInput")?.value || "");
  const isStaff = canManageClass();
  const myId = state.user.uid;
  let peers = [];

  if (isStaff) {
    const map = new Map();
    state.activeClassStudents.forEach((s) => {
      if (!s.parentId || s.parentId.startsWith("draft_")) return;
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
    const cls = state.classes.find((c) => c.id === state.activeClassId);
    const teacherIds = new Set([cls?.teacherId, ...(cls?.teacherIds || [])].filter(Boolean));
    state.teachers.forEach((t) => {
      if ((t.assignments || []).some((a) => a.classId === state.activeClassId)) {
        teacherIds.add(t.id);
      }
    });
    peers = state.teachers
      .filter((t) => teacherIds.has(t.id) && !t.id.startsWith("draft_"))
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

  const enriched = peers
    .map((p) => {
      const cid = makeChatId(state.activeClassId, myId, p.id);
      const meta = state.unreadByChat[cid] || { count: 0, lastMessage: "" };
      return { ...p, unread: Number(meta.count || 0), lastMessage: meta.lastMessage || "" };
    })
    .filter((p) => !q || normSearch(`${p.name} ${p.sub} ${p.phone}`).includes(q))
    .sort((a, b) => b.unread - a.unread || a.name.localeCompare(b.name, "ar"));

  if (!enriched.length) {
    box.innerHTML = `<div class="empty">لا توجد جهات اتصال مفعّلة مطابقة في هذا الصف</div>`;
    return;
  }

  box.innerHTML = enriched
    .map((p) => {
      const wa = toWhatsAppUrl(p.phone);
      return `
      <div class="list-row clickable" data-open-chat="${esc(p.id)}" data-chat-name="${esc(p.name)}" data-chat-sub="${esc(p.sub)}">
        <div class="row-left">
          <div class="avatar">${esc((p.name || "م").charAt(0))}</div>
          <div class="row-main">
            <h4>${esc(p.name)}</h4>
            <p>${p.lastMessage ? `💬 ${esc(p.lastMessage)} • ` : ""}${esc(p.sub)}</p>
          </div>
        </div>
        <div class="row-actions">
          ${p.unread > 0 ? `<span class="unread-pill">${p.unread} جديد</span>` : ""}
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

async function markChatRead(chatId) {
  const myId = state.user?.uid;
  if (!myId || !chatId) return;
  if (Number(state.unreadByChat[chatId]?.count || 0) <= 0) return;
  try {
    await setDoc(doc(db, "chats", chatId), { unread: { [myId]: 0 } }, { merge: true });
  } catch (_) {}
}

function openChatOverlay(peerId, peerName, peerSub) {
  if (!peerId || !state.activeClassId) return;
  closeChatOverlay();

  const myId = state.user.uid;
  const chatId = makeChatId(state.activeClassId, myId, peerId);
  activeChatMeta = { chatId, peerId, peerName, peerSub };

  $("chatPeerAvatar").textContent = (peerName || "م").charAt(0);
  $("chatPeerName").textContent = peerName;
  $("chatPeerSub").textContent = peerSub;
  $("chatMessages").innerHTML = `<div class="empty">جاري تحميل المحادثة...</div>`;
  $("chatOverlay").classList.remove("hidden");

  markChatRead(chatId);

  const msgsRef = query(collection(db, "chats", chatId, "messages"), orderBy("createdAt", "asc"));
  activeChatUnsub = onSnapshot(msgsRef, (snap) => {
    const msgs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const box = $("chatMessages");

    if (activeChatMeta?.chatId === chatId) markChatRead(chatId);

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
  const sid = getSid();
  if (!activeChatMeta || !sid) return;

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

    const myId = state.user.uid;
    const peerId = activeChatMeta.peerId;
    const previewTxt = text ? text.slice(0, 50) : imageUrl ? "🖼️ صورة" : `📎 ${fileName || "ملف"}`;

    await setDoc(
      doc(db, "chats", activeChatMeta.chatId),
      {
        schoolId: sid,
        classId: state.activeClassId,
        participants: [myId, peerId],
        lastMessage: previewTxt,
        lastSenderId: myId,
        unread: {
          [myId]: 0,
          [peerId]: increment(1)
        },
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    await addDoc(collection(db, "chats", activeChatMeta.chatId, "messages"), {
      schoolId: sid,
      senderId: myId,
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
    toast("فشل إرسال الرسالة: " + translateAuthError(err), "err");
  } finally {
    btn.disabled = false;
  }
});
