/* ============================================================
   TURBA app.js — المنطق المشترك لكل الصفحات
   ============================================================ */
(function () {
  "use strict";

  const COURSE = window.COURSE || { modules: [], parts: [], totalModules: 34 };
  const QUIZZES = window.QUIZZES || {};
  const VIDEOS = window.VIDEOS || { basics: [], lessons: {} };
  const EXPERIMENTS = (window.EXPERIMENTS || {}).experiments || [];
  const GUEST_KEY = "turba_progress_v1";
  const USERS_KEY = "turba_users_v1";
  const SESSION_KEY = "turba_session_v1";
  const LETTERS = ["أ", "ب", "ج", "د", "هـ"];

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const esc = (value) =>
    String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");

  const getParam = (name) => new URLSearchParams(window.location.search).get(name);

  function currentUserEmail() {
    try {
      return localStorage.getItem(SESSION_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function progressKey() {
    const email = currentUserEmail();
    return email ? `turba_progress_${email}` : GUEST_KEY;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(progressKey());
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object"
        ? { completed: parsed.completed || {}, quiz: parsed.quiz || {} }
        : { completed: {}, quiz: {} };
    } catch (error) {
      return { completed: {}, quiz: {} };
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(progressKey(), JSON.stringify(state));
    } catch (error) {
      /* التخزين قد يكون معطلًا في بعض المتصفحات */
    }
  }

  function getUsers() {
    try {
      const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || "{}");
      // تخزين تالف (مصفوفة/قيمة غير متوقعة) لا يجب أن يعطّل التسجيل
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function saveUsers(users) {
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
    } catch (error) {
      /* التخزين قد يكون معطلًا */
    }
  }

  async function hashPassword(email, password) {
    const raw = `${String(email).toLowerCase()}::${password}`;
    try {
      const buf = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(raw)
      );
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (error) {
      let h = 5381;
      for (let i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) >>> 0;
      return "h" + h.toString(16);
    }
  }

  function migrateGuestProgress(email) {
    try {
      const key = `turba_progress_${email}`;
      const guestRaw = localStorage.getItem(GUEST_KEY);
      if (!guestRaw) return;
      const guest = JSON.parse(guestRaw);
      const existingRaw = localStorage.getItem(key);
      if (!existingRaw) {
        localStorage.setItem(key, guestRaw);
        return;
      }
      // دمج فعلي بدل التجاهل الصامت: اتحاد المكتملات، وأفضل نتيجة اختبار لكل وحدة
      const existing = JSON.parse(existingRaw);
      const merged = {
        completed: { ...(guest.completed || {}) },
        quiz: { ...(guest.quiz || {}) },
      };
      Object.entries(existing.completed || {}).forEach(([id, at]) => {
        if (!merged.completed[id] || at < merged.completed[id]) merged.completed[id] = at;
      });
      Object.entries(existing.quiz || {}).forEach(([id, rec]) => {
        if (!merged.quiz[id] || (rec && rec.percent > (merged.quiz[id].percent || 0))) merged.quiz[id] = rec;
      });
      localStorage.setItem(key, JSON.stringify(merged));
    } catch (error) {
      /* تجاهل */
    }
  }

  function markComplete(id) {
    state.completed[id] = Date.now();
    saveState();
  }

  function isComplete(id) {
    return Boolean(state.completed[id]);
  }

  function quizRecord(id) {
    return state.quiz[id] || null;
  }

  function saveQuiz(id, score, total) {
    const percent = Math.round((score / total) * 100);
    const previous = state.quiz[id];
    if (!previous || percent >= previous.percent) {
      state.quiz[id] = { score, total, percent, at: Date.now() };
      saveState();
    }
    return percent;
  }

  function completedCount() {
    return Object.keys(state.completed).length;
  }

  function toast(message) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function moduleById(id) {
    const want = String(id || "").toLowerCase();
    return (COURSE.modules || []).find((item) => String(item.id || "").toLowerCase() === want);
  }

  // ------------------------------------------------------------ branches (الفروع المهنية)
  // كل فرع له صفحاته الخاصة: أساسيات/فيديوهات/نوتة/مصادر/تجارب/خريطة/وحدات — التربة فرع مكتمل، والباقي تُبنى تباعًا
  const BRANCHES = {
    soil: { title: "الأراضي والمياه", en: "Soils & Water", partIds: ["p0", "p1", "p2", "p3", "p4", "p5", "p6"], exp: true },
    plantprod: { title: "الإنتاج النباتي", en: "Plant Production", partIds: ["p8", "p9"], exp: false },
    protection: { title: "وقاية النبات وأمراضه", en: "Plant Protection & Pathology", partIds: [], exp: false },
    animal: { title: "الإنتاج الحيواني والألبان", en: "Animal Production & Dairy", partIds: [], exp: false },
    food: { title: "سلامة الأغذية والألبان وجودتها", en: "Food Safety & Quality", partIds: [], exp: false },
    biotech: { title: "التكنولوجيا الحيوية الزراعية", en: "Agricultural Biotechnology", partIds: [], exp: false },
    econ: { title: "الاقتصاد والإرشاد والهندسة الزراعية", en: "Agri Economics, Extension & Engineering", partIds: [], exp: false },
  };
  const LESSON_PREFIX = { a00: "A0", c01: "C1", c02: "C2", c03: "C3", c04: "C4", p00: "P00", p01: "P01", p02: "P02", p03: "P03", p04: "P04", p05: "P05", p06: "P06", p07: "P07", p08: "P08", p09: "P09", p10: "P10", p11: "P11" };
  const prefixFor = (mid) => mid && LESSON_PREFIX[mid] ? LESSON_PREFIX[mid] : String(mid || "").slice(1);
  const moduleForCode = (code) => {
    const p = String(code || "").split(".")[0];
    const hit = Object.entries(LESSON_PREFIX).find(([, v]) => v === p);
    return hit ? hit[1] : "m" + p;
  };
  function currentBranch() {
    const b = (getParam("branch") || "soil").toLowerCase();
    return BRANCHES[b] ? b : "soil";
  }
  function branchModules(branchId) {
    const b = BRANCHES[branchId];
    if (!b) return [];
    const ids = new Set((b.partIds || []).flatMap((pid) => ((COURSE.parts || []).find((p) => p.id === pid) || {}).modules || []));
    return (COURSE.modules || []).filter((m) => ids.has(m.id));
  }
  function branchHref(page, branchId) {
    const b = branchId || currentBranch();
    return b === "soil" ? page : `${page}?branch=${b}`;
  }
  function initBranchBar() {
    const nav = $("#siteNav");
    if (!nav) return;
    const cur = currentBranch();
    const bar = document.createElement("div");
    bar.className = "branch-bar";
    bar.innerHTML = `<span class="branch-bar-label">الفرع الحالي:</span><select id="branchSelect" aria-label="اختر الفرع المهني">${Object.entries(BRANCHES).map(([id, b]) => `<option value="${id}" ${id === cur ? "selected" : ""}>${esc(b.title)}${branchModules(id).length ? " (" + branchModules(id).length + " وحدة)" : " — قيد البناء"}</option>`).join("")}</select><a class="btn btn-outline btn-sm" href="index.html#career-tree">كل الفروع ↑ الشجرة</a>`;
    const header = $(".site-header");
    if (header) header.after(bar);
    const sel = bar.querySelector("#branchSelect");
    if (sel) sel.addEventListener("change", () => {
      const u = new URL(location.href);
      if (sel.value === "soil") u.searchParams.delete("branch");
      else u.searchParams.set("branch", sel.value);
      // أي تبديل فرع من صفحة محتوى يذهب لمركز الفرع الجديد حفاظًا على id والمراسي
      const page = location.pathname.split("/").pop() || "index.html";
      if (["module.html", "quiz.html", "video.html"].includes(page)) {
        window.location.href = sel.value === "soil" ? "branch.html?branch=soil" : `branch.html?branch=${sel.value}`;
      } else {
        window.location.href = u.toString();
      }
    });
  }

  function partById(id) {
    return (COURSE.parts || []).find((item) => item.id === id);
  }

  function formatDate(timestamp) {
    if (!timestamp) return "";
    try {
      return new Intl.DateTimeFormat("ar-EG", {
        day: "numeric",
        month: "long",
      }).format(new Date(timestamp));
    } catch (error) {
      return "";
    }
  }

  // ------------------------------------------------------------ header
  function initHeader() {
    const toggle = $("#navToggle");
    const nav = $("#siteNav");
    if (toggle && nav) {
      toggle.setAttribute("aria-expanded", nav.classList.contains("open") ? "true" : "false");
      toggle.setAttribute("aria-controls", "siteNav");
      toggle.addEventListener("click", () => {
        const open = nav.classList.toggle("open");
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      nav.addEventListener("click", (e) => {
        if (e.target.closest("a")) { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }
      });
    }
    const version = $("#versionText");
    if (version) version.textContent = COURSE.version || "2.0";
  }

  // ------------------------------------------------------------ home search
  function initSiteSearch() {
    const input = $("#siteSearchInput");
    const box = $("#siteSearchResults");
    if (!input || !box) return;
    const norm = (s) => (s || "").toString().toLowerCase().replace(/[\u064B-\u0652]/g, "");
    input.addEventListener("input", () => {
      const q = norm(input.value.trim());
      if (q.length < 2) { box.innerHTML = ""; return; }
      const out = [];
      const push = (label, title, href) => { if (out.length < 14) out.push({ label, title, href }); };
      (COURSE.modules || []).forEach((m) => {
        if (norm(m.title).includes(q)) push("وحدة", m.title, `module.html?id=${m.id}`);
        (m.toc || []).forEach((t) => {
          if (norm(t.text).includes(q)) push("درس", `${m.id.replace("m", "M")} — ${t.text}`, `module.html?id=${m.id}#${t.id}`);
        });
      });
      (COURSE.notesToc || []).forEach((t) => {
        if (norm(t.text).includes(q)) push("النوتة", t.text, `notes.html#${t.id}`);
      });
      (COURSE.referencesToc || []).forEach((t) => {
        if (norm(t.text).includes(q)) push("المصادر", t.text, `references.html#${t.id}`);
      });
      ((window.EXPERIMENTS || {}).experiments || []).forEach((e) => {
        if (norm(e.title).includes(q)) push("تجربة", e.title, "experiments.html");
      });
      Object.entries((window.VIDEOS || {}).lessons || {}).forEach(([code, arr]) => {
        (arr || []).forEach((v) => {
          if (norm(v.title).includes(q)) push(`فيديو درس ${code}`, v.title, `video.html?id=${v.id}`);
        });
      });
      box.innerHTML = out.length
        ? out.map((r) => `<a class="btn btn-outline btn-sm" style="justify-content:flex-start;text-align:right" href="${esc(r.href)}"><strong>${esc(r.label)}:</strong>&nbsp;${esc(r.title)}</a>`).join("")
        : '<span class="muted">لا نتائج مطابقة — جرّب مصطلحًا إنجليزيًّا (SAR, EC, pH) أو كلمة أقصر.</span>';
    });
  }

  // ------------------------------------------------------------ home
  function renderHome() {
    const stats = $("#statsGrid");
    if (stats) {
      const ready = (COURSE.modules || []).filter((m) => m.status === "ready").length;
      stats.innerHTML = `
        <div class="stat"><b>${COURSE.totalModules}</b><span>وحدة متكاملة</span></div>
        <div class="stat"><b>${COURSE.totalLessons}</b><span>درسًا / جلسة معمل</span></div>
        <div class="stat"><b>${COURSE.totalHours}</b><span>ساعة دراسة موجّهة</span></div>
        <div class="stat"><b>${ready}</b><span>وحدات متاحة الآن</span></div>`;
    }

    const CAREER_BRANCHES = [
      { id: "soil", icon: "🌍", title: "الأراضي والمياه", en: "Soils & Water", depts: "قسم الأراضي والمياه — تحليل تربة ومياه، استصلاح، خصوبة، ري وصرف", desc: "الكورس الكامل المنجز: من العينة والتجهيز للتحليلات الفيزيائية والكيميائية والتفسير والتوصية والجودة.", href: "branch.html?branch=soil", cta: "افتح فرع الأراضي والمياه (34 وحدة)", parts: ["p0", "p1", "p2", "p3", "p4", "p5", "p6"] },
      { id: "plantprod", icon: "🌾", title: "الإنتاج النباتي", en: "Plant Production", depts: "المحاصيل · البساتين (فاكهة) · الخضر · النبات الزراعي · بساتين الزينة", desc: "فرع كامل P00–P11: تشخيص قطعة وتجهيز وتسوية بالليزر وري وتغذية وحبوب وبقوليات وخضر وفاكهة وحشائش وحصاد وتخزين وميكنة وإدارة وتصدير — مرجع ميداني بنفس كفاءة التربة.", href: "branch.html?branch=plantprod", cta: "افتح فرع الإنتاج النباتي الكامل", parts: ["p8", "p9"] },
      { id: "protection", icon: "🛡️", title: "وقاية النبات وأمراضه", en: "Plant Protection & Pathology", depts: "أمراض النبات · الحشرات الاقتصادية والمبيدات · النيماتولوجيا", desc: "تشخيص ومكافحة متكاملة للآفات والأمراض والمبيدات — في خارطة الطريق التالية.", href: "branch.html?branch=protection", cta: "افتح فرع الوقاية", parts: [] },
      { id: "animal", icon: "🐄", title: "الإنتاج الحيواني والألبان", en: "Animal Production & Dairy", depts: "الإنتاج الحيواني · الدواجن · الألبان ومنتجاتها · الثروة السمكية", desc: "تغذية وإنتاج ماشية ودواجن وأسماك وألبان وسيلاج وأعلاف — في خارطة الطريق التالية.", href: "branch.html?branch=animal", cta: "افتح فرع الإنتاج الحيواني", parts: [] },
      { id: "food", icon: "🧴", title: "سلامة الأغذية والألبان وجودتها", en: "Food Safety, Dairy & Quality", depts: "علوم وتكنولوجيا الأغذية · الصناعات الغذائية · الألبان · سلامة الغذاء والجودة", desc: "تصنيع وحفظ وسلامة ورقابة جودة واعتماد غذائي — في خارطة الطريق التالية.", href: "branch.html?branch=food", cta: "افتح فرع سلامة الأغذية", parts: [] },
      { id: "biotech", icon: "🧬", title: "التكنولوجيا الحيوية الزراعية", en: "Agricultural Biotechnology", depts: "الكيمياء الحيوية الزراعية · الوراثة · الميكروبيولوجيا الزراعية", desc: "كيمياء حيوية ووراثة وميكروبيولوجي تطبيقية وأنسجة نباتية — في خارطة الطريق التالية.", href: "branch.html?branch=biotech", cta: "افتح فرع التكنولوجيا الحيوية", parts: [] },
      { id: "econ", icon: "📈", title: "الاقتصاد والإرشاد والهندسة الزراعية", en: "Agri Economics, Extension & Engineering", depts: "الاقتصاد الزراعي · المجتمع الريفي والإرشاد الزراعي · الهندسة الزراعية والميكنة", desc: "إدارة مزرعة وتسويق وتمويل وسلاسل إمداد وميكنة — أساسها في وحدة A00 وتُعمَّق لاحقًا.", href: "branch.html?branch=econ", cta: "افتح فرع الاقتصاد والإرشاد والهندسة", parts: [] },
    ];
    const branchesBox = $("#careerBranches");
    if (branchesBox) {
      branchesBox.innerHTML = CAREER_BRANCHES.map((b) => {
        const mods = (b.parts || []).flatMap((pid) => ((COURSE.parts || []).find((p) => p.id === pid) || {}).modules || []);
        const modObjs = mods.map((mid) => moduleById(mid)).filter(Boolean);
        const hours = modObjs.reduce((s, m) => s + (m.hours || 0), 0);
        const lessons = modObjs.reduce((s, m) => s + (m.lessons || 0), 0);
        const state = modObjs.length ? `${modObjs.length} وحدة · ${lessons} درسًا · ${hours} ساعة` : "قيد البناء على نفس مستوى التربة";
        return `<article class="part-card branch-card" data-branch="${b.id}">
          <div class="part-top"><span class="part-num">${b.icon}</span><div><h3>${esc(b.title)}</h3><p class="part-sub" dir="ltr" style="text-align:left">${esc(b.en)}</p></div><span class="part-meta">${esc(state)}</span></div>
          <p class="dept-line">📚 الأقسام الجامعية: ${esc(b.depts)}</p>
          <p>${esc(b.desc)}</p>
          <div class="branch-actions"><a class="btn btn-primary btn-sm" href="${b.href}">${esc(b.cta)}</a><a class="btn btn-outline btn-sm" href="module.html?id=a00">الأساس الجامع A00</a></div>
        </article>`;
      }).join("");
    }

    const parts = $("#soilPartsGrid") || $("#partsGrid");
    if (parts) {
      parts.innerHTML = (COURSE.parts || []).filter((p) => p.id !== "p8")
        .map((part, index) => {
          const modules = (part.modules || []).map((id) => moduleById(id)).filter(Boolean);
          const readyCount = modules.filter((m) => m.status === "ready").length;
          const chips = modules
            .map((m) => {
              const label = `${m.id.toUpperCase()} — ${esc(m.title)}`;
              return m.status === "ready"
                ? `<a class="module-chip ready" href="module.html?id=${m.id}" title="${esc(m.title)}">${label}</a>`
                : `<span class="module-chip soon" title="قريبًا">${label}</span>`;
            })
            .join("");
          return `
            <article class="part-card">
              <div class="part-top">
                <span class="part-num">${index}</span>
                <div>
                  <h3>${esc(part.title)}</h3>
                  <p class="part-sub">${esc(part.subtitle || "")}</p>
                </div>
                <span class="part-meta">${part.hours} ساعات · ${modules.length} وحدة</span>
              </div>
              <div class="module-chips">${chips}</div>
              <p class="small muted" style="margin:10px 0 0">${readyCount ? `${readyCount} وحدة متاحة الآن` : "قيد البناء"}</p>
            </article>`;
        })
        .join("");
    }

    const readyGrid = $("#readyGrid");
    if (readyGrid) {
      const readyModules = (COURSE.modules || []).filter((m) => m.status === "ready");
      readyGrid.innerHTML = readyModules
        .map((m) => {
          const done = isComplete(m.id);
          const part = partById(m.partId);
          return `
            <article class="module-card">
              <div class="mc-top">
                <span class="mc-badge">${m.id.toUpperCase()}</span>
                <span class="small muted">${esc(part ? part.title : "")}</span>
                <span class="mc-state">${done ? "مكتملة" : "متاحة"}</span>
              </div>
              <h3>${esc(m.title)}</h3>
              <p>${esc(m.excerpt)}</p>
              <div class="mc-foot">
                <span class="mc-meta"><span>⏱ ${m.hours} ساعة</span><span>📚 ${m.lessons} دروس</span></span>
                <a class="btn btn-primary btn-sm" href="module.html?id=${m.id}">${done ? "مراجعة" : "ابدأ الوحدة"}</a>
              </div>
            </article>`;
        })
        .join("");
    }

    const method = $("#methodGrid");
    if (method) {
      const items = [
        ["01", "مهمة اليوم", "سيناريو عينة حقيقية: ماذا وصل؟ ومن أرسله؟ وما المطلوب؟"],
        ["02", "الأساس النظري", "المبدأ العلمي وراء الاختبار، بلغة مهندس لا كتاب مدرسي."],
        ["03", "أدوات وكواشف", "ما تحتاجه على طاولة المعمل، وتركيزات المحاليل واحتياطاتها."],
        ["04", "SOP وقراءات خام", "خطوات التنفيذ كما لو كنت واقفًا، ثم ورقة بيانات تملؤها."],
        ["05", "حسابات وتفسير", "المعادلات، الوحدات، العتبات، ثم ماذا يعني الرقم للأرض."],
        ["06", "توصية وتقرير", "خطة علاج أو تسميد، وكتابة النتيجة كما يفعل المحترف."],
      ];
      method.innerHTML = items
        .map(
          ([num, title, text]) => `
            <div class="method-card"><b>${num}</b><strong style="display:block;margin-bottom:4px">${title}</strong><span>${text}</span></div>`
        )
        .join("");
    }

    const hint = $("#progressHint");
    if (hint) {
      const ready = (COURSE.modules || []).filter((m) => m.status === "ready").length;
      hint.textContent = `أكملت ${completedCount()} من ${COURSE.totalModules} وحدة · ${ready} وحدات متاحة الآن للقراءة.`;
    }
    updateProgressBand();
  }

  function updateProgressBand() {
    const total = COURSE.totalModules || 34;
    const done = completedCount();
    const percent = Math.min(100, Math.round((done / total) * 100));
    const bar = $("#progressBar");
    const text = $("#progressText");
    if (bar) {
      bar.style.width = percent + "%";
      const wrap = bar.closest("[role='progressbar']") || bar.parentElement;
      if (wrap) wrap.setAttribute("aria-valuenow", String(percent));
    }
    if (text) text.textContent = `${done} / ${total}`;
  }

  // ------------------------------------------------------------ module
  function renderModulePage() {
    const id = (getParam("id") || "m00").toLowerCase();
    const module = moduleById(id);
    const hero = $("#moduleHero");
    const content = $("#moduleContent");
    const tocCard = $("#tocCard");
    if (!hero || !content) return;

    if (!module) {
      hero.innerHTML = `<div class="module-hero"><div class="container"><h1>الوحدة غير موجودة</h1><p>تأكد من الرابط أو ارجع إلى <a href="index.html#modules" style="color:#e8d8a8">قائمة الوحدات</a>.</p></div></div>`;
      content.innerHTML = "";
      if (tocCard) tocCard.style.display = "none";
      return;
    }

    document.title = `${module.title} | تربة`;
    const part = partById(module.partId);
    hero.innerHTML = `
      <div class="module-hero">
        <div class="container">
          <div class="breadcrumb">
            <a href="index.html">الرئيسية</a> /
            <a href="index.html#roadmap">${esc(part ? part.title : "الخريطة")}</a> /
            ${module.id.toUpperCase()}
          </div>
          <h1>${esc(module.title)}</h1>
          <div class="meta-row">
            <span class="meta-pill">${module.id.toUpperCase()}</span>
            <span class="meta-pill">⏱ ${module.hours} ساعات</span>
            <span class="meta-pill">📚 ${module.lessons} دروس</span>
            <span class="meta-pill">${module.status === "ready" ? "متاحة بالكامل" : "قيد البناء"}</span>
          </div>
        </div>
      </div>`;

    if (module.status !== "ready") {
      content.innerHTML = `<div class="center" style="padding:30px 0">
        <h2 style="border:0;padding:0">هذه الوحدة قيد البناء</h2>
        <p class="muted">سيتم إضافة محتواها الكامل قريبًا. يمكنك الآن البدء بالوحدات المتاحة.</p>
        <p><a class="btn btn-primary" href="index.html#modules">الوحدات المتاحة</a></p>
      </div>`;
      if (tocCard) tocCard.style.display = "none";
      return;
    }

    content.innerHTML = module.html;

    // فيديوهات الدرس: بلوك رابط مباشر ليوتيوب بعد عنوان كل درس له فيديو
    $$("h2[id]", content).forEach((heading) => {
      const match = (heading.textContent || "").match(/([A-Za-z]\d\.\d|\d{2}\.\d)/);
      if (!match) return;
      const vids = (VIDEOS.lessons || {})[match[1]] || [];
      if (!vids.length) return;
      const box = document.createElement("div");
      box.className = "lesson-videos";
      const cats = [
        ["theory-ar", "📘 نظري — بالعربية"],
        ["practical-ar", "🧪 عملي (التجربة) — بالعربية"],
        ["theory-en", "📘 Theory — English"],
        ["practical-en", "🧪 Practical (experiment) — English"],
      ];
      const grouped = cats
        .map(([key, label]) => {
          const arr = vids.filter((v) => (v.cat || "theory-ar") === key);
          if (!arr.length) return "";
          return `<div class="lesson-videos-cat">${label}</div>` + arr
            .map(
              (v) =>
                `<a class="lesson-video-link" href="video.html?id=${esc(v.id)}">▶ ${esc(v.title)}</a>` +
                (v.about ? `<span class="lesson-video-about">${esc(v.about)}</span>` : "")
            )
            .join("");
        })
        .join("");
      const rest = vids.filter((v) => !cats.some(([k]) => k === (v.cat || "theory-ar")));
      box.innerHTML =
        `<div class="lesson-videos-title">🎬 فيديوهات هذا الدرس — نظري وعملي بالعربي والإنجليزي</div>` +
        grouped +
        rest
          .map(
            (v) =>
              `<a class="lesson-video-link" href="video.html?id=${esc(v.id)}">▶ ${esc(v.title)}</a>` +
              (v.about ? `<span class="lesson-video-about">${esc(v.about)}</span>` : "")
          )
          .join("");
      heading.after(box);
    });

    // تنقّل احترافي بين الدروس: شريط درس سابق/التالي في نهاية كل درس
    const lessonHeadings = $$("h2[id]", content).filter((h) =>
      /الدرس\s*\d{2}\.\d/.test(h.textContent || "")
    );
    lessonHeadings.forEach((heading, idx) => {
      const prev = lessonHeadings[idx - 1];
      const next = lessonHeadings[idx + 1];
      const nav = document.createElement("div");
      nav.className = "lesson-nav";
      nav.innerHTML = `${
        prev
          ? `<a class="lesson-nav-link" href="#${prev.id}"><span>→ الدرس السابق</span><strong>${esc(prev.textContent.trim())}</strong></a>`
          : `<span class="lesson-nav-link disabled"><span>بداية الوحدة</span><strong>أنت في أول درس</strong></span>`
      }<div class="lesson-nav-mid">الدرس ${idx + 1} من ${lessonHeadings.length}</div>${
        next
          ? `<a class="lesson-nav-link" href="#${next.id}"><span>الدرس التالي ←</span><strong>${esc(next.textContent.trim())}</strong></a>`
          : `<span class="lesson-nav-link disabled"><span>نهاية الوحدة</span><strong>راجع الاختبار من الفهرس الجانبي</strong></span>`
      }`;
      let node = heading.nextElementSibling;
      while (node && node.tagName !== "H2") node = node.nextElementSibling;
      if (node) content.insertBefore(nav, node);
      else content.appendChild(nav);
    });

    const readySeq = (COURSE.modules || []).filter((item) => item.status === "ready");
    const seqIndex = readySeq.findIndex((item) => item.id === module.id);
    const previous = seqIndex > 0 ? readySeq[seqIndex - 1] : null;
    const next = seqIndex >= 0 && seqIndex < readySeq.length - 1 ? readySeq[seqIndex + 1] : null;
    if (previous || next) {
      const nav = document.createElement("nav");
      nav.className = "module-nav";
      nav.setAttribute("aria-label", "التنقل بين الوحدات");
      nav.innerHTML = `
        ${previous ? `<a class="module-nav-link" href="module.html?id=${previous.id}"><span>← الوحدة السابقة</span><strong>${esc(previous.title)}</strong></a>` : "<span></span>"}
        ${next ? `<a class="module-nav-link" href="module.html?id=${next.id}"><span>الوحدة التالية →</span><strong>${esc(next.title)}</strong></a>` : "<span></span>"}`;
      content.appendChild(nav);
    }

    const tocList = $("#tocList");
    if (tocList) {
      tocList.innerHTML = (module.toc || [])
        .filter((item) => item.level === 2)
        .map((item) => `<li><a href="#${item.id}">${esc(item.text)}</a></li>`)
        .join("");
    }

    const quizLink = $("#quizLink");
    if (quizLink) {
      if (QUIZZES[id] && QUIZZES[id].length) {
        quizLink.href = `quiz.html?id=${id}`;
        quizLink.textContent = `اختبار الوحدة (${QUIZZES[id].length} أسئلة)`;
      } else {
        quizLink.style.display = "none";
      }
    }

    const markBtn = $("#markComplete");
    const progressNote = $("#tocProgress");
    const syncCompleteUi = () => {
      const done = isComplete(module.id);
      if (markBtn) {
        markBtn.textContent = done ? "مكتملة ✓" : "أكملت الوحدة ✓";
        markBtn.classList.toggle("btn-primary", !done);
        markBtn.classList.toggle("btn-outline", done);
      }
      if (progressNote) {
        progressNote.textContent = done
          ? `أُكملت في ${formatDate(state.completed[module.id])}`
          : "لم تُكمل هذه الوحدة بعد.";
      }
    };
    syncCompleteUi();
    if (markBtn) {
      markBtn.addEventListener("click", () => {
        if (isComplete(module.id)) {
          toast("هذه الوحدة مسجلة كمكتملة بالفعل.");
          return;
        }
        markComplete(module.id);
        syncCompleteUi();
        updateProgressBand();
        toast("تم تسجيل الوحدة كمكتملة. تقدمك محفوظ في المتصفح.");
      });
    }

    // إبراز القسم الحالي في الفهرس
    const headings = $$("h2[id]", content);
    if (headings.length && "IntersectionObserver" in window) {
      const links = new Map($$("#tocList a").map((a) => [a.getAttribute("href").slice(1), a]));
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            links.forEach((link) => link.classList.remove("active"));
            const link = links.get(entry.target.id);
            if (link) link.classList.add("active");
          });
        },
        { rootMargin: "-90px 0px -70% 0px" }
      );
      headings.forEach((heading) => observer.observe(heading));
    }
  }

  // ------------------------------------------------------------ quiz
  function renderQuizPage() {
    const id = (getParam("id") || "").toLowerCase();
    const module = moduleById(id);
    const root = $("#quizRoot");
    const titleEl = $("#quizTitle");
    const subtitleEl = $("#quizSubtitle");
    const breadcrumb = $("#quizBreadcrumb");
    if (!root) return;

    const questions = QUIZZES[id];
    if (!module || !questions || !questions.length) {
      titleEl.textContent = "اختبار غير متاح";
      subtitleEl.textContent = "لا يوجد اختبار لهذه الوحدة بعد. عد إلى الوحدات المتاحة.";
      root.innerHTML = `<div class="result-card"><p>يمكنك مراجعة الوحدة أولًا ثم العودة.</p><a class="btn btn-primary" href="module.html?id=${esc(id)}">عودة للوحدة</a></div>`;
      return;
    }

    document.title = `اختبار ${module.title} | تربة`;
    titleEl.textContent = `اختبار: ${module.title}`;
    subtitleEl.textContent = `${questions.length} أسئلة · درجة النجاح 80% · يمكنك إعادة المحاولة`;
    if (breadcrumb) {
      breadcrumb.innerHTML = `<a href="index.html">الرئيسية</a> / <a href="module.html?id=${id}">${esc(module.title)}</a> / اختبار`;
    }

    let current = 0;
    let selected = null;
    let revealed = false;
    const answers = new Array(questions.length).fill(null);

    function renderQuestion() {
      const question = questions[current];
      const progress = Math.round((current / questions.length) * 100);
      root.innerHTML = `
        <div class="quiz-progress">
          <div class="bar"><i style="width:${progress}%"></i></div>
          <span>السؤال ${current + 1} / ${questions.length}</span>
        </div>
        <div class="question-card">
          <span class="question-tag">${module.id.toUpperCase()} · اختبار الوحدة</span>
          <h2>${esc(question.q)}</h2>
          <div class="options" id="options">
            ${question.options
              .map((option, index) => {
                let cls = "option";
                if (revealed) {
                  if (index === question.answer) cls += " correct";
                  else if (index === selected) cls += " wrong";
                } else if (index === selected) {
                  cls += " selected";
                }
                return `<button type="button" class="${cls}" data-index="${index}">
                  <span class="letter">${LETTERS[index] || index + 1}</span>
                  <span>${esc(option)}</span>
                </button>`;
              })
              .join("")}
          </div>
          <div id="feedback"></div>
          <div class="quiz-actions">
            <a class="btn btn-outline btn-sm" href="module.html?id=${id}">عودة للوحدة</a>
            <button class="btn btn-primary" id="confirmBtn" ${selected === null ? "disabled" : ""}>
              ${revealed ? (current === questions.length - 1 ? "عرض النتيجة" : "السؤال التالي") : "تأكيد الإجابة"}
            </button>
          </div>
        </div>`;

      $$("#options .option").forEach((button) => {
        button.addEventListener("click", () => {
          if (revealed) return;
          selected = Number(button.dataset.index);
          renderQuestion();
        });
      });

      const feedback = $("#feedback");
      if (revealed && feedback) {
        const correct = selected === question.answer;
        feedback.innerHTML = `<div class="feedback ${correct ? "ok" : "bad"}">
          <strong>${correct ? "إجابة صحيحة." : "إجابة غير صحيحة."}</strong>
          ${correct ? "" : ` الإجابة الصحيحة: <strong>${esc(question.options[question.answer])}</strong>.`}
          <br>${esc(question.explain || "")}
        </div>`;
      }

      const confirmBtn = $("#confirmBtn");
      if (confirmBtn) {
        confirmBtn.addEventListener("click", () => {
          if (selected === null) return;
          if (!revealed) {
            answers[current] = selected;
            revealed = true;
            renderQuestion();
            return;
          }
          if (current === questions.length - 1) {
            renderResult();
            return;
          }
          current += 1;
          selected = null;
          revealed = false;
          renderQuestion();
        });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function renderResult() {
      const score = questions.reduce(
        (total, question, index) => total + (answers[index] === question.answer ? 1 : 0),
        0
      );
      const percent = saveQuiz(id, score, questions.length);
      const passed = percent >= 80;
      root.innerHTML = `
        <div class="result-card">
          <div class="score-ring" style="--score:${percent}%"><b>${percent}%</b></div>
          <h2>${passed ? "أحسنت — اجتزت الاختبار" : "تحتاج مراجعة"}</h2>
          <p>${score} من ${questions.length} إجابة صحيحة. ${passed ? "يمكنك الانتقال للوحدة التالية." : "راجع الوحدة ثم أعد المحاولة؛ النجاح 80%."}</p>
          <div class="quiz-actions" style="justify-content:center">
            <a class="btn btn-outline" href="module.html?id=${id}">مراجعة الوحدة</a>
            <button class="btn btn-primary" id="retryBtn">إعادة الاختبار</button>
          </div>
          <div class="review-list">
            ${questions
              .map((question, index) => {
                const correct = answers[index] === question.answer;
                return `<div class="review-item">
                  <b>${index + 1}. ${esc(question.q)}</b>
                  <span class="${correct ? "ok" : "bad"}">${correct ? "✓ صحيحة" : "✗ إجابتك: " + esc(question.options[answers[index]] || "لم تجب")}</span>
                  ${correct ? "" : `<br><span class="ok">الصحيح: ${esc(question.options[question.answer])}</span>`}
                  <br><span class="muted small">${esc(question.explain || "")}</span>
                </div>`;
              })
              .join("")}
          </div>
        </div>`;
      const retry = $("#retryBtn");
      if (retry) {
        retry.addEventListener("click", () => {
          current = 0;
          selected = null;
          revealed = false;
          answers.fill(null);
          renderQuestion();
        });
      }
    }

    renderQuestion();
  }

  // ------------------------------------------------------------ progress
  function renderProgressPage() {
    const summary = $("#progressSummary");
    if (!summary) return;
    const total = COURSE.totalModules || 34;
    const done = completedCount();
    const quizIds = Object.keys(state.quiz);
    const percents = quizIds.map((key) => state.quiz[key].percent || 0);
    const average = percents.length
      ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length)
      : 0;
    const percent = Math.min(100, Math.round((done / total) * 100));

    summary.innerHTML = `
      <div class="summary-card"><b>${done} / ${total}</b><span>وحدات مكتملة</span></div>
      <div class="summary-card"><b>${percent}%</b><span>تقدم الكورس</span></div>
      <div class="summary-card"><b>${quizIds.length}</b><span>اختبارات مؤداة</span></div>
      <div class="summary-card"><b>${average}%</b><span>متوسط نتائج الاختبارات</span></div>`;

    const overallBar = $("#overallBar");
    const overallText = $("#overallText");
    if (overallBar) overallBar.style.width = percent + "%";
    if (overallText) overallText.textContent = percent + "%";

    const list = $("#allModules");
    list.innerHTML = (COURSE.modules || [])
      .map((m) => {
        const doneModule = isComplete(m.id);
        const quiz = quizRecord(m.id);
        const dotClass = doneModule ? "done" : m.status === "ready" ? "ready" : "";
        const link =
          m.status === "ready"
            ? `<a class="btn btn-outline btn-sm" href="module.html?id=${m.id}">${doneModule ? "مراجعة" : "ابدأ"}</a>`
            : `<span class="badge soon">قريبًا</span>`;
        return `<div class="progress-row">
          <span class="state-dot ${dotClass}"></span>
          <span class="pr-title">${m.id.toUpperCase()} — ${esc(m.title)}</span>
          <span class="pr-meta">${m.hours} ساعات · ${m.lessons} دروس</span>
          ${doneModule ? '<span class="badge done">مكتملة</span>' : ""}
          ${quiz ? `<span class="badge quiz">اختبار ${quiz.percent}%</span>` : ""}
          ${link}
        </div>`;
      })
      .join("");

    const reset = $("#resetProgress");
    if (reset && !reset.dataset.bound) {
      reset.dataset.bound = "1";
      reset.addEventListener("click", () => {
        if (!window.confirm("هل تريد مسح كل سجل التقدم والاختبارات من هذا المتصفح؟")) return;
        state = { completed: {}, quiz: {} };
        saveState();
        renderProgressPage();
        toast("تم مسح سجل التقدم.");
      });
    }
  }

  // ------------------------------------------------------------ basics
  function branchPending(el, label) {
    const b = BRANCHES[currentBranch()];
    el.innerHTML = `<p class="muted">${label} فرع «${esc(b.title)}» قيد البناء على نفس مستوى فرع الأراضي والمياه (التربة). <a href="branch.html?branch=${currentBranch()}">ارجع لمركز الفرع</a> أو <a href="index.html#career-tree">تصفّح الشجرة</a>.</p>`;
    const tic = $("#tocList"); if (tic) tic.innerHTML = "";
    return true;
  }
  function renderBasicsPage() {
    const content = $("#basicsContent");
    if (!content) return;
    if (currentBranch() !== "soil") { branchPending(content, "أساسيات"); return; }
    content.innerHTML =
      COURSE.basicsHtml ||
      '<p class="muted">صندوق الأساسيات غير متاح. أعد بناء بيانات الموقع.</p>';
    const tocList = $("#tocList");
    if (tocList) {
      tocList.innerHTML = (COURSE.basicsToc || [])
        .filter((item) => item.level === 2)
        .map((item) => {
          const label = String(item.text || "").replace(/^\d+\)\s*/, "");
          return `<li><a href="#${item.id}">${esc(label)}</a></li>`;
        })
        .join("");
    }
  }

  // ------------------------------------------------------------ notes
  function renderNotesPage() {
    const content = $("#notesContent");
    if (!content) return;
    if (currentBranch() !== "soil") { branchPending(content, "نوتة"); return; }
    content.innerHTML =
      COURSE.notesHtml ||
      '<p class="muted">النوتة غير متاحة حاليًا. أعد بناء بيانات الموقع.</p>';

    // تجميع كل درس في كارت نوتة نظيف واحد
    let currentPaper = null;
    Array.from(content.children).forEach((node) => {
      const isGolden = node.tagName === "H2" && /الذهبية/.test(node.textContent || "");
      if (node.tagName === "H3" || isGolden) {
        currentPaper = document.createElement("article");
        currentPaper.className = "note-paper";
        content.insertBefore(currentPaper, node);
        currentPaper.appendChild(node);
      } else if (currentPaper && node.tagName !== "H2") {
        currentPaper.appendChild(node);
      } else {
        currentPaper = null;
      }
    });

    // كل معلومة: سطر مختصر ظاهر، وشرحها الكامل يفتح عند الضغط عليه
    $$(".note-paper", content).forEach((paper) => {
      $$("li", paper).forEach((li) => {
        const strong = li.querySelector("strong");
        let head = "";
        let bodyNodes = [];
        if (strong) {
          head = strong.textContent.trim();
          let seenStrong = false;
          Array.from(li.childNodes).forEach((n) => {
            if (n === strong) {
              seenStrong = true;
              return;
            }
            if (seenStrong || n !== strong) bodyNodes.push(n.cloneNode(true));
          });
          const firstText = bodyNodes.find((n) => n.nodeType === 3);
          if (firstText)
            firstText.textContent = firstText.textContent.replace(/^\s*[:—–-]\s*/, "");
        } else {
          const text = li.textContent.trim().replace(/\s+/g, " ");
          const m = text.match(/^(.{10,70}?)(?::\s| — |\. )/);
          head = m ? m[1].trim() : text.slice(0, 70);
          bodyNodes = [document.createTextNode(m ? text.slice(m[0].length) : text)];
        }
        if (!head) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "note-head";
        btn.setAttribute("aria-expanded", "false");
        btn.textContent = head;
        const body = document.createElement("div");
        body.className = "note-body";
        const inner = document.createElement("div");
        inner.className = "note-body-inner";
        bodyNodes
          .filter((n) => !(n.nodeType === 3 && !n.textContent.trim()))
          .forEach((n) => inner.appendChild(n));
        body.appendChild(inner);
        li.classList.add("note-item");
        li.innerHTML = "";
        li.appendChild(btn);
        li.appendChild(body);
        btn.addEventListener("click", () => {
          const open = li.classList.toggle("open");
          btn.setAttribute("aria-expanded", open ? "true" : "false");
          if (open)
            $$(".note-item.open", paper).forEach((o) => {
              if (o !== li) {
                o.classList.remove("open");
                const b = o.querySelector(".note-head");
                if (b) b.setAttribute("aria-expanded", "false");
              }
            });
        });
      });
      const allBtn = document.createElement("button");
      allBtn.type = "button";
      allBtn.className = "note-expand-all";
      allBtn.textContent = "عرض شرح الكل";
      allBtn.addEventListener("click", () => {
        const items = $$(".note-item", paper);
        const anyClosed = items.some((i) => !i.classList.contains("open"));
        items.forEach((i) => {
          i.classList.toggle("open", anyClosed);
          const b = i.querySelector(".note-head");
          if (b) b.setAttribute("aria-expanded", anyClosed ? "true" : "false");
        });
        allBtn.textContent = anyClosed ? "إخفاء الشرح" : "عرض شرح الكل";
      });
      paper.appendChild(allBtn);
    });

    const tocList = $("#tocList");
    if (tocList) {
      tocList.innerHTML = (COURSE.notesToc || [])
        .filter((item) => item.level === 2)
        .map((item) => `<li><a href="#${item.id}">${esc(item.text)}</a></li>`)
        .join("");
    }
  }

  // ------------------------------------------------------------ references
  function renderReferencesPage() {
    const content = $("#refsContent");
    if (!content) return;
    if (currentBranch() !== "soil") { branchPending(content, "مراجع"); return; }
    content.innerHTML =
      COURSE.referencesHtml ||
      '<p class="muted">المراجع غير متاحة حاليًا. أعد بناء بيانات الموقع.</p>';
    const tocList = $("#tocList");
    if (tocList) {
      tocList.innerHTML = (COURSE.referencesToc || [])
        .filter((item) => item.level === 2)
        .map((item) => `<li><a href="#${item.id}">${esc(item.text)}</a></li>`)
        .join("");
    }
  }

  // ------------------------------------------------------------ videos
  function videoCard(v, lessonLabel) {
    return `<a class="video-card" href="video.html?id=${esc(v.id)}">
      <span class="video-play">▶</span>
      <span class="video-title">${esc(v.title)}</span>
      ${v.about ? `<span class="video-about">${esc(v.about)}</span>` : ""}
      ${lessonLabel ? `<span class="video-lesson">${esc(lessonLabel)}</span>` : ""}
    </a>`;
  }

  function renderVideosPage() {
    const root = $("#videosRoot");
    if (!root) return;
    const branchId = currentBranch();
    const lessons = VIDEOS.lessons || {};
    const basics = branchId === "soil" ? VIDEOS.basics || [] : [];
    let html = "";
    if (basics.length) {
      html += `<section class="videos-group"><h2>فيديوهات صندوق الأساسيات</h2><div class="video-grid">${basics
        .map((v) => videoCard(v, ""))
        .join("")}</div></section>`;
    }
    branchModules(branchId)
      .filter((m) => m.status === "ready")
      .forEach((mod) => {
        const codes = Object.keys(lessons)
          .filter((code) => code === prefixFor(mod.id) || code.startsWith(prefixFor(mod.id) + "."))
          .sort();
        if (!codes.length) return;
        const tocByCode = {};
        (mod.toc || []).forEach((item) => {
          const mm = (item.text || "").match(/([A-Za-z]\d\.\d|\d{2}\.\d)/);
          if (mm && item.level === 2) tocByCode[mm[1]] = item;
        });
        html += `<section class="videos-group"><h2><a href="module.html?id=${esc(mod.id)}">${esc(mod.id.toUpperCase())} — ${esc(mod.title)}</a></h2>`;
        codes.forEach((code) => {
          const item = tocByCode[code];
          const lessonLabel = item ? item.text : `الدرس ${code}`;
          const lessonLink = item
            ? `<a class="video-lesson-link" href="module.html?id=${esc(mod.id)}#${esc(item.id)}">${esc(lessonLabel)} ← اقرأ الدرس</a>`
            : "";
          html += `<h3>${lessonLink || esc(lessonLabel)}</h3><div class="video-grid">${lessons[code]
            .map((v) => videoCard(v, ""))
            .join("")}</div>`;
        });
        html += `</section>`;
      });
    root.innerHTML =
      html ||
      '<p class="muted">لا توجد فيديوهات مُضافة بعد. ستُضاف روابط الفيديوهات مع كل وحدة جديدة.</p>';
  }

  // ------------------------------------------------------------ experiments
  function expList(items, ordered) {
    if (!items || !items.length) return "";
    const tag = ordered ? "ol" : "ul";
    return `<${tag} class="exp-list">${items.map((x) => `<li>${esc(x)}</li>`).join("")}</${tag}>`;
  }

  function renderExperimentsPage() {
    const root = $("#experimentsRoot");
    if (!root) return;
    if (!BRANCHES[currentBranch()].exp) {
      root.innerHTML = `<p class="muted">لا توجد تجارب بعد لفرع «${esc(BRANCHES[currentBranch()].title)}» — تُبنى تباعًا بنفس منهج فرع التربة. <a href="${branchHref("experiments.html", "soil")}">جرّب تجارب فرع التربة</a></p>`;
      const toc0 = $("#tocList"); if (toc0) toc0.innerHTML = "";
      return;
    }
    const tocList = $("#tocList");
    if (tocList) {
      tocList.innerHTML = EXPERIMENTS.map(
        (e) => `<li><a href="#exp-${esc(e.id)}">${esc(e.title)}</a></li>`
      ).join("");
    }
    if (!EXPERIMENTS.length) {
      root.innerHTML = '<p class="muted">لا توجد تجارب مُضافة بعد.</p>';
      return;
    }
    root.innerHTML = EXPERIMENTS.map((e) => {
      const sample = e.sample || {};
      const result = e.result || {};
      const ranges = (result.ranges || [])
        .map(
          (r) =>
            `<tr><td>${esc(r.range)}</td><td>${esc(r.interpretation)}</td></tr>`
        )
        .join("");
      const videos = (e.videos || [])
        .map(
          (v) =>
            `<a class="lesson-video-link" href="video.html?id=${esc(v.id)}">▶ ${esc(v.title)}</a>` +
            (v.about ? `<span class="lesson-video-about">${esc(v.about)}</span>` : "")
        )
        .join("");
      return `<section class="experiment" id="exp-${esc(e.id)}">
        <h2>${esc(e.title)} <span class="exp-english">${esc(e.english || "")}</span></h2>
        <h3>العينة والتجهيز</h3>
        <p><strong>منين تيجي العينة:</strong> ${esc(sample.source || "")}</p>
        <p><strong>الكمية:</strong> ${esc(sample.amount || "")}</p>
        <p><strong>التجهيز:</strong> ${esc(sample.prep || "")}</p>
        <h3>الأدوات والكواشف</h3>
        ${expList(e.apparatus, false)}
        ${expList(e.reagents, false)}
        <h3>الخطوات</h3>
        ${expList(e.steps, true)}
        <h3>الحساب</h3>
        ${expList(e.calculation, false)}
        <h3>قراءة النتيجة ودلالتها</h3>
        <p>${esc(result.meaning || "")}</p>
        ${ranges ? `<div class="table-wrap"><table><thead><tr><th>النطاق</th><th>التفسير والقرار</th></tr></thead><tbody>${ranges}</tbody></table></div>` : ""}
        <h3>أخطاء شائعة</h3>
        ${expList(e.errors, false)}
        ${e.safety && e.safety.length ? `<h3>السلامة</h3>${expList(e.safety, false)}` : ""}
        <div class="lesson-videos"><div class="lesson-videos-title">🎬 فيديوهات التجربة العملية</div>${videos}</div>
      </section>`;
    }).join("");
  }

  // ------------------------------------------------------------ video detail
  function renderVideoPage() {
    const root = $("#videoRoot");
    if (!root) return;
    const vid = (getParam("id") || "").trim();
    let found = null;
    let lessonCode = "";
    (VIDEOS.basics || []).forEach((v) => {
      if (v.id === vid && !found) found = v;
    });
    Object.entries(VIDEOS.lessons || {}).forEach(([code, arr]) => {
      (arr || []).forEach((v) => {
        if (v.id === vid && !found) {
          found = v;
          lessonCode = code;
        }
      });
    });
    let exp = null;
    EXPERIMENTS.forEach((e) => {
      (e.videos || []).forEach((v) => {
        if (v.id === vid && !exp) exp = e;
      });
    });
    if (!exp && found) {
      EXPERIMENTS.forEach((e) => {
        (e.videos || []).forEach((v) => {
          if (v.id === vid) exp = e;
        });
      });
    }
    if (!found && exp) found = (exp.videos || []).find((v) => v.id === vid);
    if (!found || !/^[A-Za-z0-9_-]{11}$/.test(vid)) {
      root.innerHTML = `<h1 class="video-detail-title">الفيديو مش موجود</h1><p class="muted">الرابط ده مش مربوط بفيديو معروف في الكورس.</p><p><a class="btn btn-primary" href="videos.html">ارجع لقائمة الفيديوهات</a></p>`;
      return;
    }
    document.title = `${found.title} | تربة`;

    let lessonHtml = "";
    if (lessonCode) {
      const modId = moduleForCode(lessonCode);
      const mod = moduleById(modId);
      if (mod) {
        const item = (mod.toc || []).find(
          (t) => t.level === 2 && (t.text || "").includes(lessonCode)
        );
        const anchor = item ? `#${item.id}` : "";
        lessonHtml = `<p><a href="module.html?id=${esc(modId)}${anchor}">← ارجع لدرس ${esc(lessonCode)} في ${esc(mod.title)}</a></p>`;
      }
    }

    let explainHtml = found.about
      ? `<h2>شرح مصاحب للفيديو</h2><p>${esc(found.about)}</p>`
      : "";
    if (exp) {
      const s = exp.sample || {};
      const r = exp.result || {};
      const ranges = (r.ranges || [])
        .map((row) => `<tr><td>${esc(row.range)}</td><td>${esc(row.interpretation)}</td></tr>`)
        .join("");
      explainHtml += `
        <h2>الشرح الكامل للتجربة: ${esc(exp.title)} <span class="exp-english">${esc(exp.english || "")}</span></h2>
        <h3>العينة والتجهيز</h3>
        <p><strong>منين تيجي العينة:</strong> ${esc(s.source || "")}</p>
        <p><strong>الكمية:</strong> ${esc(s.amount || "")}</p>
        <p><strong>التجهيز:</strong> ${esc(s.prep || "")}</p>
        <h3>الأدوات والكواشف</h3>
        ${expList(exp.apparatus, false)}
        ${expList(exp.reagents, false)}
        <h3>الخطوات من العينة لحد النتيجة</h3>
        ${expList(exp.steps, true)}
        <h3>الحساب</h3>
        ${expList(exp.calculation, false)}
        <h3>قراءة النتيجة ودلالتها</h3>
        <p>${esc(r.meaning || "")}</p>
        ${ranges ? `<div class="table-wrap"><table><thead><tr><th>النطاق</th><th>التفسير والقرار</th></tr></thead><tbody>${ranges}</tbody></table></div>` : ""}
        <h3>أخطاء شائعة</h3>
        ${expList(exp.errors, false)}
        ${exp.safety && exp.safety.length ? `<h3>السلامة</h3>${expList(exp.safety, false)}` : ""}`;
    }

    root.innerHTML = `
      <div class="breadcrumb"><a href="index.html">الرئيسية</a> / <a href="videos.html">الفيديوهات</a> / شرح فيديو</div>
      <h1 class="video-detail-title">${esc(found.title)}</h1>
      <div class="video-embed-wrap"><iframe src="https://www.youtube.com/embed/${esc(vid)}" title="${esc(found.title)}" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      <div class="video-detail-actions">
        <a class="btn btn-primary" href="https://www.youtube.com/watch?v=${esc(vid)}" target="_blank" rel="noopener">شاهد على يوتيوب مباشرة ↗</a>
        <a class="btn btn-outline" href="videos.html">كل الفيديوهات</a>
        ${exp ? `<a class="btn btn-outline" href="experiments.html#exp-${esc(exp.id)}">صفحة التجربة الكاملة</a>` : ""}
      </div>
      ${lessonHtml}
      <article class="video-explain">${explainHtml || "<p>لا يوجد شرح مكتوب لهذا الفيديو بعد.</p>"}</article>`;
  }

  // ------------------------------------------------------------ scroll polish
  function initScrollPolish() {
    if (document.querySelector(".scroll-progress")) return;
    const bar = document.createElement("div");
    bar.className = "scroll-progress";
    document.body.appendChild(bar);
    const back = document.createElement("button");
    back.className = "back-top";
    back.innerHTML = "↑";
    back.setAttribute("aria-label", "العودة إلى الأعلى");
    document.body.appendChild(back);
    back.addEventListener("click", () =>
      window.scrollTo({ top: 0, behavior: "smooth" })
    );
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const heroVisual = $(".hero-visual");
    let ticking = false;
    const onScroll = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      bar.style.transform = `scaleX(${max > 0 ? h.scrollTop / max : 0})`;
      back.classList.toggle("show", h.scrollTop > 600);
      if (!reduced && heroVisual && h.scrollTop < window.innerHeight) {
        heroVisual.style.transform = `translateY(${h.scrollTop * 0.07}px)`;
      }
      ticking = false;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          requestAnimationFrame(onScroll);
          ticking = true;
        }
      },
      { passive: true }
    );
    onScroll();

    // ظهور متدرج بحركات متنوعة + تأخير متدرج داخل الشبكات
    const els = $$(
      ".article-card h2, .article-card h3, .article-card .table-wrap, .article-card blockquote, .module-card, .video-card, .stat, .lesson-videos, .experiment-card .experiment"
    );
    if (!reduced && "IntersectionObserver" in window && els.length) {
      const variants = ["reveal-up"];
      const io = new IntersectionObserver(
        (entries) =>
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("revealed");
              io.unobserve(entry.target);
              setTimeout(() => {
                entry.target.style.transitionDelay = "";
              }, 1000);
            }
          }),
        { threshold: 0.08, rootMargin: "0px 0px -40px 0px" }
      );
      els.forEach((el, i) => {
        el.classList.add("reveal", variants[i % variants.length]);
        el.style.transitionDelay = `${(i % 4) * 70}ms`;
        io.observe(el);
      });
    }

    // عدّادات إحصائية متحركة عند ظهورها
    const counters = $$(".stat b");
    if (counters.length && "IntersectionObserver" in window) {
      const cio = new IntersectionObserver(
        (entries) =>
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const el = entry.target;
            cio.unobserve(el);
            const target = parseInt(el.textContent.replace(/[^\d]/g, ""), 10);
            if (!target || reduced) return;
            const t0 = performance.now();
            const dur = 1300;
            const step = (t) => {
              const p = Math.min(1, (t - t0) / dur);
              const eased = 1 - Math.pow(1 - p, 3);
              el.textContent = Math.round(target * eased).toLocaleString("en");
              if (p < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
        { threshold: 0.4 }
      );
      counters.forEach((el) => cio.observe(el));
    }

    // ميلان ثلاثي الأبعاد خفيف مع حركة المؤشر فوق البطاقات
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!reduced && canHover) {
      $$(".module-card, .video-card, .soil-card").forEach((card) => {
        card.classList.add("tilt");
        card.addEventListener("pointermove", (e) => {
          const r = card.getBoundingClientRect();
          const px = (e.clientX - r.left) / r.width - 0.5;
          const py = (e.clientY - r.top) / r.height - 0.5;
          card.style.transform = `perspective(900px) rotateY(${px * -2}deg) rotateX(${py * 2}deg) translateY(-2px)`;
        });
        card.addEventListener("pointerleave", () => {
          card.style.transform = "";
        });
      });
    }
  }

  // ------------------------------------------------------------ social rail
  function initSocialRail() {
    if (document.querySelector(".social-rail")) return;
    const items = [
      ["mailto:ahmednagahbadr@gmail.com", "البريد الإلكتروني", "sl-mail", "✉", false],
      ["https://www.linkedin.com/in/ahmed-nagah-160342373/", "LinkedIn", "sl-li", "in", true],
      ["https://www.facebook.com/ahmed.badr.712714", "Facebook", "sl-fb", "f", true],
      ["https://wa.me/201280888527", "واتساب", "sl-wa", "✆", true],
    ];
    const rail = document.createElement("nav");
    rail.className = "social-rail";
    rail.setAttribute("aria-label", "تواصل معي");
    rail.innerHTML = items
      .map(
        ([href, label, cls, glyph, external]) =>
          `<a class="social-logo ${cls}" href="${href}"${external ? ' target="_blank" rel="noopener"' : ""} aria-label="${label}" title="${label}">${glyph}</a>`
      )
      .join("");
    document.body.appendChild(rail);
  }

  // ------------------------------------------------------------ accounts (حسابات المستخدمين)
  function initAuth() {
    const headerInner = $(".header-inner");
    if (!headerInner || $("#authArea")) return;
    const area = document.createElement("div");
    area.id = "authArea";
    area.className = "auth-area";
    const toggle = $("#navToggle");
    if (toggle) toggle.before(area);
    else headerInner.appendChild(area);

    const email = currentUserEmail();
    const users = getUsers();
    const user = email ? users[email] : null;

    const overlay = document.createElement("div");
    overlay.className = "auth-overlay";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="auth-card" role="dialog" aria-modal="true" aria-label="حساب المستخدم">
        <button type="button" class="auth-close" aria-label="إغلاق">×</button>
        <h2 class="auth-title">حسابك على تربة</h2>
        <p class="auth-sub">اعمل حساب بإيميلك وتقدمك ونتائج اختباراتك هتتحفظ على حسابك.</p>
        <div class="auth-tabs">
          <button type="button" class="auth-tab" data-tab="login">تسجيل الدخول</button>
          <button type="button" class="auth-tab active" data-tab="register">حساب جديد</button>
        </div>
        <form class="auth-form" id="authRegisterForm" novalidate>
          <label>الاسم بالكامل<input class="auth-input" id="regName" type="text" autocomplete="name" required></label>
          <label>البريد الإلكتروني<input class="auth-input" id="regEmail" type="email" autocomplete="email" required dir="ltr"></label>
          <label>كلمة المرور<input class="auth-input" id="regPass" type="password" autocomplete="new-password" required minlength="6"></label>
          <label>تأكيد كلمة المرور<input class="auth-input" id="regPass2" type="password" autocomplete="new-password" required></label>
          <p class="auth-error" id="regError"></p>
          <button class="btn btn-primary btn-wide" type="submit">إنشاء الحساب والدخول</button>
        </form>
        <form class="auth-form" id="authLoginForm" hidden novalidate>
          <label>البريد الإلكتروني<input class="auth-input" id="loginEmail" type="email" autocomplete="email" required dir="ltr"></label>
          <label>كلمة المرور<input class="auth-input" id="loginPass" type="password" autocomplete="current-password" required></label>
          <p class="auth-error" id="loginError"></p>
          <button class="btn btn-primary btn-wide" type="submit">دخول</button>
        </form>
        <p class="auth-note">تنبيه صريح: الحسابات والتقدم يُحفظان على هذا الجهاز فقط (متصفحك) ببصمة بسيطة لا تحمي كلمة المرور من شخص يصل للجهاز — لا تستخدم كلمة مرور مهمة، ولا تتوقع مزامنة أو استردادًا بين الأجهزة.</p>
      </div>`;
    document.body.appendChild(overlay);

    const err = (id, msg) => {
      const el = $(id);
      if (el) el.textContent = msg || "";
    };
    const closeModal = () => {
      overlay.hidden = true;
    };
    const openModal = (tab) => {
      overlay.hidden = false;
      switchTab(tab || "register");
      setTimeout(() => {
        const first = $(tab === "login" ? "#loginEmail" : "#regName");
        if (first) first.focus();
      }, 30);
    };
    const switchTab = (tab) => {
      $$(".auth-tab", overlay).forEach((b) =>
        b.classList.toggle("active", b.dataset.tab === tab)
      );
      $("#authRegisterForm").hidden = tab !== "register";
      $("#authLoginForm").hidden = tab !== "login";
    };
    $$(".auth-tab", overlay).forEach((b) =>
      b.addEventListener("click", () => switchTab(b.dataset.tab))
    );
    $(".auth-close", overlay).addEventListener("click", closeModal);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });

    const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

    $("#authRegisterForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      err("#regError", "");
      const name = $("#regName").value.trim();
      const em = $("#regEmail").value.trim().toLowerCase();
      const pass = $("#regPass").value;
      const pass2 = $("#regPass2").value;
      if (name.length < 2) return err("#regError", "اكتب الاسم بالكامل من فضلك.");
      if (!validEmail(em)) return err("#regError", "اكتب بريدًا إلكترونيًا صحيحًا.");
      if (pass.length < 6) return err("#regError", "كلمة المرور لازم تكون 6 حروف على الأقل.");
      if (pass !== pass2) return err("#regError", "كلمتا المرور مش متطابقتين.");
      const all = getUsers();
      if (all[em]) return err("#regError", "الحساب موجود بالفعل — سجّل الدخول بدلًا من إنشاء حساب جديد.");
      all[em] = { name, email: em, passHash: await hashPassword(em, pass), created: Date.now() };
      saveUsers(all);
      try {
        localStorage.setItem(SESSION_KEY, em);
      } catch (error) { /* ignore */ }
      migrateGuestProgress(em);
      toast(`أهلًا بيك يا ${name} — تم إنشاء حسابك بنجاح.`);
      setTimeout(() => window.location.reload(), 650);
    });

    $("#authLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      err("#loginError", "");
      const em = $("#loginEmail").value.trim().toLowerCase();
      const pass = $("#loginPass").value;
      const all = getUsers();
      const u = all[em];
      if (!u) return err("#loginError", "لا يوجد حساب بهذا البريد — اعمل حسابًا جديدًا الأول.");
      if (u.passHash !== (await hashPassword(em, pass)))
        return err("#loginError", "بيانات الدخول غير صحيحة. تأكد من الإيميل وكلمة المرور.");
      try {
        localStorage.setItem(SESSION_KEY, em);
      } catch (error) { /* ignore */ }
      migrateGuestProgress(em);
      toast(`أهلًا بعودتك يا ${u.name}.`);
      setTimeout(() => window.location.reload(), 650);
    });

    if (user && email) {
      const initials = (user.name || "م").trim().charAt(0) || "م";
      area.innerHTML = `
        <button type="button" class="auth-user" id="authUserBtn" aria-haspopup="true">
          <span class="auth-avatar">${esc(initials)}</span><span class="auth-user-name">${esc(user.name.split(" ")[0])}</span>
        </button>
        <div class="auth-menu" id="authMenu" hidden>
          <div class="auth-menu-email" dir="ltr">${esc(email)}</div>
          <div class="auth-menu-meta">وحدات مكتملة: ${completedCount()} · اختبارات: ${Object.keys(state.quiz).length}</div>
          <button type="button" class="btn btn-outline btn-sm btn-wide" id="authLogout">تسجيل الخروج</button>
        </div>`;
      const menu = $("#authMenu");
      $("#authUserBtn").addEventListener("click", (e) => {
        e.stopPropagation();
        menu.hidden = !menu.hidden;
      });
      document.addEventListener("click", (e) => {
        if (!area.contains(e.target)) menu.hidden = true;
      });
      $("#authLogout").addEventListener("click", () => {
        try {
          localStorage.removeItem(SESSION_KEY);
        } catch (error) { /* ignore */ }
        window.location.reload();
      });
    } else {
      area.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="authOpenBtn">دخول / حساب جديد</button>`;
      $("#authOpenBtn").addEventListener("click", () => openModal("register"));
    }
  }

  // ------------------------------------------------------------ language: Arabic only (RTL fixed by owner request)
  try { localStorage.removeItem("turba_lang_v1"); } catch (e) { /* ignore */ }
  document.documentElement.lang = "ar";
  document.documentElement.dir = "rtl";

  // ------------------------------------------------------------ branch hub page (صفحة الفرع)
  function renderBranchPage() {
    const root = $("#branchRoot");
    if (!root) return;
    const branchId = currentBranch();
    const b = BRANCHES[branchId];
    document.title = `${b.title} | المهندس الزراعي`;
    const mods = branchModules(branchId);
    const hours = mods.reduce((s, m) => s + (m.hours || 0), 0);
    const lessons = mods.reduce((s, m) => s + (m.lessons || 0), 0);
    const cards = mods.map((m) => `<article class="module-card"><div class="mc-top"><span class="mc-badge">${m.id.toUpperCase()}</span><span class="small muted">${esc((partById(m.partId) || {}).title || "")}</span><span class="mc-state">${isComplete(m.id) ? "مكتملة" : "متاحة"}</span></div><h3>${esc(m.title)}</h3><p>${esc(m.excerpt || "")}</p><div class="mc-foot"><span class="mc-meta"><span>⏱ ${m.hours} ساعة</span><span>📚 ${m.lessons} دروس</span></span><a class="btn btn-primary btn-sm" href="module.html?id=${esc(m.id)}">افتح الوحدة</a></div></article>`).join("");
    root.innerHTML = `
      <div class="module-hero"><div class="container">
        <div class="breadcrumb"><a href="index.html">الرئيسية</a> / <a href="index.html#career-tree">شجرة التخصصات</a> / ${esc(b.title)}</div>
        <h1>${esc(b.title)}</h1><p dir="ltr" style="text-align:left;margin-top:4px">${esc(b.en)}</p>
        <div class="meta-row"><span class="meta-pill">${mods.length} وحدة</span><span class="meta-pill">${lessons} درسًا</span><span class="meta-pill">${hours} ساعة</span></div>
      </div></div>
      <section class="container branch-hub-links">
        <a class="btn btn-outline" href="${branchHref("basics.html", branchId)}">الأساسيات</a>
        <a class="btn btn-outline" href="${branchHref("videos.html", branchId)}">الفيديوهات</a>
        <a class="btn btn-outline" href="${branchHref("notes.html", branchId)}">النوتة</a>
        <a class="btn btn-outline" href="${branchHref("references.html", branchId)}">المصادر</a>
        <a class="btn btn-outline" href="${branchHref("experiments.html", branchId)}">التجارب</a>
        <a class="btn btn-outline" href="index.html#career-tree">الخريطة (الشجرة)</a>
        <a class="btn btn-primary" href="index.html#modules">الوحدات</a>
      </section>
      <section class="container"><h2>وحدات هذا الفرع</h2><div class="modules-grid">${cards || '<p class="muted">قيد البناء على نفس مستوى فرع التربة — راجع وحدة الأساس الجامع A00 بينما تُبنى.</p>'}</div></section>`;
  }

  // ------------------------------------------------------------ init
  document.addEventListener("DOMContentLoaded", () => {
    initHeader();
    initBranchBar();
    const page = document.body.dataset.page;
    if (page === "home") { renderHome(); initSiteSearch(); }
    if (page === "module") renderModulePage();
    if (page === "quiz") renderQuizPage();
    if (page === "progress") renderProgressPage();
    if (page === "basics") renderBasicsPage();
    if (page === "videos") renderVideosPage();
    if (page === "branch") renderBranchPage();
    if (page === "notes") renderNotesPage();
    if (page === "references") renderReferencesPage();
    if (page === "experiments") renderExperimentsPage();
    if (page === "video") renderVideoPage();
    initScrollPolish();
    initSocialRail();
    initAuth();
    // الواجهة عربية فقط (RTL) — أُلغي مبدّل اللغة بطلب المالك
  });
})();
