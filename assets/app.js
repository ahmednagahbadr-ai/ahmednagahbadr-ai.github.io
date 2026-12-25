/* TURBA light app — optional progressive enhancement only.
   Pages are fully readable with JavaScript disabled.
   Adds: nav toggle, progress (localStorage), quiz interaction, search page helper. */
(function () {
  "use strict";
  var KEY = "turba_progress_v3";
  var LEGACY = "turba_progress_v1";
  var esc = function (s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  function migrate() {
    try {
      if (localStorage.getItem(KEY)) return;
      var old = localStorage.getItem(LEGACY);
      if (!old) return;
      var o = JSON.parse(old) || {};
      var s = { done: {}, quiz: {} };
      Object.keys(o.completed || {}).forEach(function (id) { s.done["units/" + id + ".html"] = 1; });
      Object.keys(o.quiz || {}).forEach(function (id) {
        var r = o.quiz[id] || {};
        s.quiz[id] = { s: r.score || 0, t: r.total || 0 };
      });
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch (e) { /* ignore */ }
  }
  function loadState() {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function saveState(st) { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* ignore */ } }
  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }
  document.addEventListener("DOMContentLoaded", function () {
    migrate();
    // nav toggle
    var toggle = document.getElementById("navToggle");
    var nav = document.getElementById("siteNav");
    if (toggle && nav) {
      toggle.addEventListener("click", function () {
        var open = nav.classList.toggle("open");
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
      nav.addEventListener("click", function (e) {
        if (e.target.closest("a")) { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); }
      });
    }
    // done buttons (lesson pages)
    var st = loadState();
    st.done = st.done || {};
    document.querySelectorAll("[data-done]").forEach(function (btn) {
      var key = btn.getAttribute("data-done");
      if (st.done[key]) { btn.setAttribute("aria-pressed", "true"); btn.textContent = "تم ✓ — الدرس مقروء"; }
      btn.addEventListener("click", function () {
        var on = btn.getAttribute("aria-pressed") === "true";
        if (on) { delete st.done[key]; btn.setAttribute("aria-pressed", "false"); btn.textContent = "تم — علّم الدرس كمقروء"; }
        else { st.done[key] = 1; btn.setAttribute("aria-pressed", "true"); btn.textContent = "تم ✓ — الدرس مقروء"; toast("تم تعليم الدرس كمقروء على هذا الجهاز."); }
        saveState(st);
      });
    });
    // quiz interaction
    document.querySelectorAll(".quiz").forEach(function (quiz) {
      var qs = Array.prototype.slice.call(quiz.querySelectorAll(".q"));
      var scoreEl = quiz.querySelector(".quiz-score");
      function update() {
        var done = 0, correct = 0;
        qs.forEach(function (q) {
          var sel = q.querySelector(".opt.selected");
          if (sel) {
            done++;
            var idx = Array.prototype.indexOf.call(q.querySelectorAll(".opt"), sel);
            if (idx === parseInt(q.getAttribute("data-a"), 10)) correct++;
          }
        });
        if (scoreEl) {
          if (!done) scoreEl.textContent = "لم تُجب بعد.";
          else {
            var pct = Math.round((correct / qs.length) * 100);
            scoreEl.textContent = "النتيجة: " + correct + " / " + qs.length + " (" + pct + "%)" + (done < qs.length ? " — أكمل الباقي." : (pct >= 80 ? " — ناجح ✓" : " — راجع التفسير وحاول مجددًا."));
          }
        }
        if (done === qs.length && qs.length) {
          var uid = quiz.getAttribute("data-unit");
          st.quiz = st.quiz || {};
          var prev = st.quiz[uid] || { s: 0, t: 0 };
          if (correct > (prev.s || 0)) st.quiz[uid] = { s: correct, t: qs.length };
          saveState(st);
        }
      }
      qs.forEach(function (q) {
        q.querySelectorAll(".opt").forEach(function (opt) {
          opt.addEventListener("click", function () {
            var locked = q.getAttribute("data-locked") === "1";
            if (locked) return;
            q.querySelectorAll(".opt").forEach(function (o) { o.classList.remove("selected"); o.setAttribute("aria-pressed", "false"); });
            opt.classList.add("selected");
            opt.setAttribute("aria-pressed", "true");
            q.setAttribute("data-locked", "1");
            q.querySelectorAll(".opt").forEach(function (o) { o.disabled = true; });
            var idx = Array.prototype.indexOf.call(q.querySelectorAll(".opt"), opt);
            var correctIdx = parseInt(q.getAttribute("data-a"), 10);
            q.querySelectorAll(".opt").forEach(function (o, k) {
              if (k === correctIdx) o.classList.add("correct");
              else if (o === opt) o.classList.add("wrong");
            });
            var det = q.querySelector("details");
            if (det) det.open = true;
            update();
          });
        });
      });
    });
    // progress page summary
    var doneKeys = Object.keys(st.done || {});
    var elDone = document.getElementById("progressDoneCount");
    if (elDone) elDone.textContent = String(doneKeys.length);
    var reset = document.getElementById("resetProgress");
    if (reset && !reset.dataset.bound) {
      reset.dataset.bound = "1";
      reset.addEventListener("click", function () {
        if (!window.confirm("مسح كل سجل التقدم والاختبارات من هذا المتصفح؟")) return;
        try { localStorage.removeItem(KEY); localStorage.removeItem(LEGACY); } catch (e) { /* ignore */ }
        toast("تم مسح سجل التقدم.");
        setTimeout(function () { location.reload(); }, 400);
      });
    }
  });
})();
