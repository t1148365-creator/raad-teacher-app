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
      "  line-height:1.3;font-size:13px;font-variant-numeric:tabular-nums;",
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
      "  white-space:nowrap !important;min-height:44px !important;touch-action:manipulation;-webkit-tap-highlight-color:transparent;",
      "  background:rgba(255,255,255,0.14);color:#ffffff !important;",
      "  border:1px solid rgba(255,255,255,0.18);",
      "  transition:background-color .15s ease,transform .1s ease;",
      "}",
      "#raad-web-shell-bar a.raad-ws-pill:hover{background:rgba(255,255,255,0.24);}",
      "#raad-web-shell-bar a.raad-ws-pill:focus-visible{",
      "  outline:3px solid #c6e265;outline-offset:2px;",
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
      "#raad-web-shell-bar .raad-ws-offline{",
      "  display:none;font-size:12px;font-weight:700;white-space:nowrap;",
      "  background:#c62828;color:#ffffff;border-radius:999px;padding:4px 10px;",
      "}",
      "#raad-web-shell-bar .raad-ws-offline.on{display:inline-flex;align-items:center;gap:5px;}",
      "@media (max-width:560px){",
      "  #raad-web-shell-bar{padding:calc(6px + env(safe-area-inset-top,0px)) 8px 6px 8px;gap:6px;}",
      "  #raad-web-shell-bar .raad-ws-brand{display:none;}",
      "  #raad-web-shell-bar a.raad-ws-pill{font-size:12px !important;padding:5px 9px !important;min-height:44px !important;}",
      "}",
      "@media (prefers-reduced-motion: reduce){#raad-web-shell-bar a.raad-ws-pill{transition:none;}}",
      // Phone perf across all programs: backdrop blur repaints on every
      // scroll frame; flatten it on small screens only (design unchanged).
      "@media (max-width:820px){*,*::before,*::after{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;}}",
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

    var offline = document.createElement("span");
    offline.className = "raad-ws-offline";
    offline.id = "raad-ws-offline";
    offline.setAttribute("role", "status");
    offline.textContent = "بلا نت — تعمل من النسخة المحفوظة";

    nav.appendChild(links);
    nav.appendChild(offline);
    nav.appendChild(brand);

    document.body.insertBefore(nav, document.body.firstChild);
    updateOfflineBadge();
  }

  function updateOfflineBadge() {
    var badge = document.getElementById("raad-ws-offline");
    if (!badge) return;
    if (navigator.onLine === false) {
      badge.classList.add("on");
    } else {
      badge.classList.remove("on");
    }
  }

  window.addEventListener("offline", updateOfflineBadge);
  window.addEventListener("online", updateOfflineBadge);


  function registerServiceWorker() {
    if (
      "serviceWorker" in navigator &&
      (window.location.protocol === "https:" ||
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1")
    ) {
      // No reload on controllerchange: a new build shows on the next open
      // instead of freezing the phone mid-use. Update checks are throttled
      // to once per 15 minutes (shared with the home page).
      window.addEventListener("load", function () {
        navigator.serviceWorker
          .register("./sw.js?v=__BUILD_ID__", { updateViaCache: "none" })
          .then(function (reg) {
            if (!reg) return;
            var last = 0;
            try { last = Number(localStorage.getItem("raad-sw-check") || 0); } catch (e) {}
            if (Date.now() - last < 15 * 60 * 1000) return;
            try { localStorage.setItem("raad-sw-check", String(Date.now())); } catch (e) {}
            reg.update().catch(function () {});
          })
          .catch(function () {});
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountBar);
  } else {
    mountBar();
  }
  registerServiceWorker();
})();
