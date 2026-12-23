(function () {
  "use strict";

  var INTENT_KEY = "raad-cross-app-intent-v1";
  var SCRIPT = document.currentScript;

  function detectProgram() {
    var attr = SCRIPT && SCRIPT.getAttribute("data-raad-program");
    if (attr === "sijilli" || attr === "generator" || attr === "lesson-plan" || attr === "home") {
      return attr;
    }
    var p = (window.location.pathname || "").toLowerCase();
    if (p.indexOf("sijilli") !== -1) return "sijilli";
    if (p.indexOf("generator") !== -1) return "generator";
    if (p.indexOf("lesson-plan") !== -1) return "lesson-plan";
    return "home";
  }

  function sanitizeIntent(payload) {
    if (!payload || typeof payload !== "object") return null;
    var action = payload.action;
    if (action !== "openExamScope" && action !== "openRemedialQuiz") return null;

    var grade = Number(payload.grade);
    if (!Number.isInteger(grade) || grade < 1 || grade > 6) return null;

    if (action === "openExamScope") {
      var chapter = String(payload.chapter || "").trim().slice(0, 120);
      var topics = [];
      if (Array.isArray(payload.topics)) {
        for (var i = 0; i < payload.topics.length && topics.length < 40; i++) {
          var t = String(payload.topics[i] || "").trim().slice(0, 160);
          if (t) topics.push(t);
        }
      }
      var suggestedType = payload.suggestedType === "شهري" ? "شهري" : "كوز";
      return {
        action: "openExamScope",
        grade: grade,
        chapter: chapter,
        topics: topics,
        suggestedType: suggestedType,
        ts: Date.now()
      };
    }

    // Strictly aggregate payload: zero student names, grades, or counts.
    var periodLabel = String(payload.periodLabel || "").trim().slice(0, 80);
    return {
      action: "openRemedialQuiz",
      grade: grade,
      periodLabel: periodLabel,
      suggestedType: "كوز",
      ts: Date.now()
    };
  }

  if (typeof window.__raadBridgeSendIntent !== "function") {
    window.__raadBridgeSendIntent = function (payload) {
      var clean = sanitizeIntent(payload);
      if (!clean) return false;
      try {
        window.localStorage.setItem(INTENT_KEY, JSON.stringify(clean));
      } catch (e) {
        return false;
      }
      window.location.href = "./generator.html";
      return true;
    };
  }

  function injectStyles() {
    if (document.getElementById("raad-web-shell-style")) return;
    var style = document.createElement("style");
    style.id = "raad-web-shell-style";
    style.textContent = [
      "#raad-web-shell-bar{",
      "  position:relative;z-index:35;direction:rtl;width:100%;box-sizing:border-box;",
      "  font-family:Tahoma,\"Segoe UI\",system-ui,-apple-system,sans-serif;",
      "  background:#0d6e63;color:#ffffff;",
      "  padding:calc(8px + env(safe-area-inset-top,0px)) 12px 8px 12px;",
      "  border-bottom:1px solid rgba(255,255,255,0.16);",
      "  display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;",
      "  line-height:1.3;font-size:13px;",
      "}",
      "#raad-web-shell-bar *,#raad-web-shell-bar *::before,#raad-web-shell-bar *::after{",
      "  box-sizing:border-box;",
      "}",
      "#raad-web-shell-bar .raad-ws-links{",
      "  display:flex;align-items:center;gap:6px;flex-wrap:wrap;",
      "}",
      "#raad-web-shell-bar a.raad-ws-pill{",
      "  text-decoration:none !important;font-size:13px !important;font-weight:700 !important;",
      "  line-height:1.3 !important;padding:6px 11px !important;border-radius:999px !important;",
      "  display:inline-flex !important;align-items:center !important;gap:5px !important;",
      "  white-space:nowrap !important;min-height:32px !important;",
      "  background:rgba(255,255,255,0.14);color:#ffffff !important;",
      "  border:1px solid rgba(255,255,255,0.18);",
      "  transition:background-color .15s ease,transform .1s ease;",
      "}",
      "#raad-web-shell-bar a.raad-ws-pill:hover{background:rgba(255,255,255,0.24);}",
      "#raad-web-shell-bar a.raad-ws-pill:focus-visible{",
      "  outline:2px solid #faf6e7;outline-offset:2px;",
      "}",
      "#raad-web-shell-bar a.raad-ws-home{",
      "  background:#c9972b;color:#102a26 !important;border-color:rgba(0,0,0,0.12);",
      "}",
      "#raad-web-shell-bar a.raad-ws-home:hover{background:#d7a638;}",
      "#raad-web-shell-bar a.raad-ws-active{",
      "  background:#faf6e7;color:#0d6e63 !important;border-color:#faf6e7;",
      "}",
      "#raad-web-shell-bar a.raad-ws-active:hover{background:#ffffff;}",
      "#raad-web-shell-bar .raad-ws-brand{",
      "  font-size:12px;font-weight:700;color:rgba(250,246,231,0.92);white-space:nowrap;",
      "  display:inline-flex;align-items:center;gap:6px;",
      "}",
      "@media (max-width:560px){",
      "  #raad-web-shell-bar{padding:calc(6px + env(safe-area-inset-top,0px)) 8px 6px 8px;gap:6px;}",
      "  #raad-web-shell-bar .raad-ws-brand{display:none;}",
      "  #raad-web-shell-bar a.raad-ws-pill{font-size:12px !important;padding:5px 9px !important;min-height:30px !important;}",
      "}",
      "@media print{",
      "  #raad-web-shell-bar{display:none !important;}",
      "}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  function makeLink(href, label, extraClass, isCurrent) {
    var a = document.createElement("a");
    a.href = href;
    a.textContent = label;
    a.className = "raad-ws-pill" + (extraClass ? " " + extraClass : "");
    if (isCurrent) {
      a.setAttribute("aria-current", "page");
    }
    return a;
  }

  function mountBar() {
    if (detectProgram() === "home") return;
    if (window.location.search.indexOf("embedded=1") !== -1) return;
    if (!document.body || document.getElementById("raad-web-shell-bar")) return;
    var active = detectProgram();
    injectStyles();

    var nav = document.createElement("nav");
    nav.id = "raad-web-shell-bar";
    nav.className = "no-print";
    nav.setAttribute("dir", "rtl");
    nav.setAttribute("aria-label", "التنقل بين برامج الأستاذ raad");

    var links = document.createElement("div");
    links.className = "raad-ws-links";
    links.appendChild(makeLink("./index.html", "الرئيسية", "raad-ws-home", active === "home"));
    links.appendChild(makeLink("./sijilli.html", "سجلّي", active === "sijilli" ? "raad-ws-active" : "", active === "sijilli"));
    links.appendChild(makeLink("./generator.html", "مولّد الأسئلة", active === "generator" ? "raad-ws-active" : "", active === "generator"));
    links.appendChild(makeLink("./lesson-plan.html", "الخطة اليومية", active === "lesson-plan" ? "raad-ws-active" : "", active === "lesson-plan"));

    var brand = document.createElement("span");
    brand.className = "raad-ws-brand";
    brand.textContent = "برامج الأستاذ raad · التطبيق __APP_VERSION__";

    nav.appendChild(links);
    nav.appendChild(brand);

    document.body.insertBefore(nav, document.body.firstChild);
  }


  var ERROR_KEY = "raad-error-log-v1";
  var REPORT_ENDPOINT = "https://raad-error-reports.raad-biology.workers.dev/report";

  function cleanText(value, limit) {
    return String(value == null ? "" : value)
      .replace(/[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}/g, "[secret]")
      .replace(/AIza[A-Za-z0-9_-]{30,}/g, "[secret]")
      .slice(0, limit || 500);
  }

  function errorCode(entry) {
    var text = [entry.program, entry.type, entry.message, entry.source, entry.line].join("|");
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return "RT-" + (hash >>> 0).toString(36).toUpperCase().padStart(7, "0");
  }

  function readErrors() {
    try {
      var list = JSON.parse(window.localStorage.getItem(ERROR_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function recordError(type, message, source, line, column, stack) {
    var entry = {
      time: new Date().toISOString(),
      program: detectProgram(),
      type: cleanText(type, 80),
      message: cleanText(message, 700),
      source: cleanText(source, 300),
      line: line || 0,
      column: column || 0,
      stack: cleanText(stack, 1200),
      page: cleanText(window.location.pathname, 200),
      version: "__APP_VERSION__",
      userAgent: cleanText(navigator.userAgent, 220)
    };
    entry.code = errorCode(entry);
    var list = readErrors();
    if (!list.length || list[0].code !== entry.code || Date.now() - Date.parse(list[0].time) > 10000) {
      list.unshift(entry);
      list = list.slice(0, 20);
      try { window.localStorage.setItem(ERROR_KEY, JSON.stringify(list)); } catch (e) {}
    }
    updateErrorButton();
    sendReport(entry, "");
    return entry;
  }

  function reportText(entry) {
    if (!entry) return "لا يوجد خطأ مسجل بعد في RaadTeacher.";
    return [
      "بلاغ خطأ RaadTeacher",
      "الرمز: " + entry.code,
      "البرنامج: " + entry.program,
      "الإصدار: " + entry.version,
      "الوقت: " + entry.time,
      "النوع: " + entry.type,
      "الخطأ: " + entry.message,
      "المصدر: " + entry.source + ":" + entry.line + ":" + entry.column,
      "الصفحة: " + entry.page,
      entry.stack ? "التتبع:\n" + entry.stack : "",
      "الجهاز: " + entry.userAgent
    ].filter(Boolean).join("\n");
  }

  var sentReports = {};
  function sendReport(entry, note) {
    if (!entry || !window.fetch) return Promise.resolve(false);
    var sentKey = entry.code + "|" + entry.time;
    if (sentReports[sentKey]) return Promise.resolve(true);
    sentReports[sentKey] = true;
    var payload = Object.assign({}, entry, { note: cleanText(note || "", 500) });
    return fetch(REPORT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true
    }).then(function (response) { return response.ok; }).catch(function () { return false; });
  }

  function updateErrorButton() {
    var button = document.getElementById("raad-error-button");
    if (!button) return;
    var list = readErrors();
    button.textContent = list.length ? "⚠ بلاغ خطأ " + list[0].code : "⚠ بلاغ خطأ";
    button.classList.toggle("has-error", !!list.length);
  }

  function mountErrorReporter() {
    if (!document.body || document.getElementById("raad-error-button")) return;
    var style = document.createElement("style");
    style.textContent = [
      "#raad-error-button{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;border:1px solid rgba(13,110,99,.35);background:#ffffff;color:#0d6e63;border-radius:999px;padding:9px 13px;font:700 13px Tahoma,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);touch-action:manipulation;-webkit-tap-highlight-color:transparent}",
      "#raad-error-button.has-error{background:#b42318;color:#fff;border-color:#b42318}",
      "#raad-error-button:active{transform:scale(.97)}",
      "#raad-error-panel{position:fixed;inset:0;z-index:10000;display:none;place-items:center;background:rgba(0,0,0,.45);padding:16px;direction:rtl}",
      "#raad-error-panel.is-open{display:grid}",
      ".raad-error-card{width:min(560px,100%);max-height:88dvh;overflow:auto;background:#fff;color:#132724;border-radius:20px;padding:18px;font-family:Tahoma,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.3)}",
      ".raad-error-card h2{margin:0 0 8px;font-size:20px}",
      ".raad-error-code{font-size:28px;font-weight:900;letter-spacing:1px;color:#b42318;text-align:center;padding:12px;background:#fff1f0;border-radius:14px;margin:12px 0}",
      ".raad-error-card textarea{width:100%;min-height:180px;box-sizing:border-box;border:1px solid #ccd8d4;border-radius:12px;padding:10px;font:13px monospace;direction:ltr;text-align:left}",
      ".raad-error-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}",
      ".raad-error-actions button{flex:1;border:0;border-radius:999px;padding:11px 14px;font:800 14px Tahoma,sans-serif;background:#0d6e63;color:#fff;touch-action:manipulation}",
      ".raad-error-actions button.secondary{background:#e7efec;color:#0d6e63}",
      "@media print{#raad-error-button,#raad-error-panel{display:none!important}}"
    ].join("\n");
    document.head.appendChild(style);

    var button = document.createElement("button");
    button.id = "raad-error-button";
    button.type = "button";
    button.textContent = "⚠ بلاغ خطأ";

    var panel = document.createElement("div");
    panel.id = "raad-error-panel";
    panel.innerHTML = '<div class="raad-error-card"><h2>بلاغ خطأ</h2><div>اعرض هذا الرمز على Muse أو انسخ البلاغ كاملًا وأرسله لهنا.</div><div class="raad-error-code" id="raad-error-code">لا يوجد خطأ</div><textarea id="raad-error-text" readonly></textarea><input id="raad-error-note" type="text" maxlength="500" placeholder="شنو كنت تسوي من صار الخطأ؟ (اختياري)" style="width:100%;box-sizing:border-box;margin-top:10px;border:1px solid #ccd8d4;border-radius:12px;padding:11px;font:14px Tahoma,sans-serif"><div id="raad-error-status" style="margin-top:8px;font-size:13px;color:#0d6e63"></div><div class="raad-error-actions"><button id="raad-error-check" type="button">افحص الآن وأرسل</button><button id="raad-error-test" type="button">سوِّ خطأ تجريبي</button><button id="raad-error-send" type="button">إرسال البلاغ لهنا</button><button id="raad-error-copy" type="button">نسخ البلاغ</button><button id="raad-error-share" type="button">مشاركة البلاغ</button><button class="secondary" id="raad-error-clear" type="button">تصفير البلاغات</button><button class="secondary" id="raad-error-close" type="button">إغلاق</button></div></div>';

    document.body.appendChild(button);
    document.body.appendChild(panel);
    updateErrorButton();

    function openPanel() {
      var entry = readErrors()[0];
      document.getElementById("raad-error-code").textContent = entry ? entry.code : "لا يوجد خطأ";
      document.getElementById("raad-error-text").value = reportText(entry);
      panel.classList.add("is-open");
    }
    button.addEventListener("click", openPanel);
    document.getElementById("raad-error-clear").addEventListener("click", function () {
      try { window.localStorage.removeItem(ERROR_KEY); } catch (e) {}
      document.getElementById("raad-error-code").textContent = "لا يوجد خطأ";
      document.getElementById("raad-error-text").value = reportText(null);
      document.getElementById("raad-error-note").value = "";
      document.getElementById("raad-error-status").textContent = "انصفّرت بلاغات هذا الجهاز ✓";
      updateErrorButton();
    });
    document.getElementById("raad-error-close").addEventListener("click", function () {
      panel.classList.remove("is-open");
    });
    panel.addEventListener("click", function (event) {
      if (event.target === panel) panel.classList.remove("is-open");
    });
    document.getElementById("raad-error-check").addEventListener("click", function () {
      var entry = readErrors()[0];
      var status = document.getElementById("raad-error-status");
      if (!entry) { status.textContent = "فحصت الآن: ماكو خطأ مسجل."; return; }
      status.textContent = "فحصت الآن، دا أرسل آخر خطأ " + entry.code + "...";
      sendReport(entry, document.getElementById("raad-error-note").value).then(function (ok) {
        status.textContent = ok ? "وصل آخر خطأ " + entry.code + " ✓" : "ما وصل هسه، جرّب النسخ اليدوي.";
      });
    });
    document.getElementById("raad-error-test").addEventListener("click", function () {
      var status = document.getElementById("raad-error-status");
      var entry = recordError("test", "خطأ تجريبي من raad لاختبار وصول البلاغ", window.location.pathname, 0, 0, "RaadTeacher manual test");
      document.getElementById("raad-error-code").textContent = entry.code;
      document.getElementById("raad-error-text").value = reportText(entry);
      status.textContent = "انصنع خطأ تجريبي " + entry.code + " ودا يرسل...";
      sendReport(entry, "تجربة يدوية من raad").then(function (ok) {
        status.textContent = ok ? "وصل الخطأ التجريبي " + entry.code + " ✓" : "انصنع الخطأ بس ما وصل، جرّب افحص الآن.";
      });
    });
    document.getElementById("raad-error-send").addEventListener("click", function () {
      var entry = readErrors()[0];
      var status = document.getElementById("raad-error-status");
      if (!entry) { status.textContent = "ماكو خطأ مسجل بعد."; return; }
      status.textContent = "دا يرسل البلاغ...";
      sendReport(entry, document.getElementById("raad-error-note").value).then(function (ok) {
        status.textContent = ok ? "وصل البلاغ ✓ وينفحص أسبوعيًا هنا." : "ما وصل هسه، انسخ البلاغ وأرسله يدويًا.";
      });
    });
    document.getElementById("raad-error-copy").addEventListener("click", function () {
      var text = document.getElementById("raad-error-text");
      text.select();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text.value).catch(function () { document.execCommand("copy"); });
      } else {
        document.execCommand("copy");
      }
      this.textContent = "تم النسخ ✓";
    });
    document.getElementById("raad-error-share").addEventListener("click", function () {
      var text = document.getElementById("raad-error-text").value;
      if (navigator.share) navigator.share({ title: "بلاغ خطأ RaadTeacher", text: text }).catch(function () {});
      else window.open("https://t.me/share/url?url=&text=" + encodeURIComponent(text), "_blank");
    });
  }

  window.addEventListener("error", function (event) {
    var target = event.target;
    if (target && target !== window && (target.src || target.href)) {
      recordError("resource", "Failed to load resource", target.src || target.href, 0, 0, "");
      return;
    }
    recordError("error", event.message, event.filename, event.lineno, event.colno, event.error && event.error.stack);
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    recordError("unhandledrejection", reason && reason.message ? reason.message : reason, "", 0, 0, reason && reason.stack);
  });

  function registerServiceWorker() {
    if (
      "serviceWorker" in navigator &&
      (window.location.protocol === "https:" ||
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1")
    ) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("./sw.js?v=__BUILD_ID__").catch(function () {});
      });
    }
  }

  function mountAll() {
    mountBar();
    mountErrorReporter();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountAll);
  } else {
    mountAll();
  }
  registerServiceWorker();
})();
