/* RaadTeacher generator feature layer (favorites / WhatsApp / last-delete bin).
   Injected verbatim before </body> in generator.html, which is then re-gzipped
   into RaadTeacher/Resources/generator.html.gz.b64. DOM + localStorage only:
   it never writes to the question bank or the app's own storage keys. */
(function () {
  "use strict";
  if (window.__raadGenFeatures) return;
  window.__raadGenFeatures = true;

  var FAV_KEY = "raad-gen-favorites-v1";
  var TRASH_KEY = "raad-gen-last-deleted-v1";
  var pendingDelete = null; // {item, ts} captured when a bank delete is armed
  var lastSelection = { text: "", ts: 0 }; // clicking our buttons collapses the live selection
  document.addEventListener("selectionchange", function () {
    var sel = String(window.getSelection ? window.getSelection() : "").replace(/\s+/g, " ").trim();
    if (sel.length > 2) lastSelection = { text: sel, ts: Date.now() };
  });
  function currentSelection() {
    var sel = String(window.getSelection ? window.getSelection() : "").replace(/\s+/g, " ").trim();
    if (sel) return sel;
    return Date.now() - lastSelection.ts < 300000 ? lastSelection.text : "";
  }

  function load(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function favorites() {
    var list = load(FAV_KEY, []);
    return Array.isArray(list) ? list : [];
  }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "t" + (h >>> 0).toString(36);
  }
  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ---- extract the full question behind a bank delete button ---- */
  function rowText(btn, prefix) {
    var node = btn, best = "";
    for (var depth = 0; depth < 8 && node; depth++) {
      node = node.parentElement;
      if (!node) break;
      var text = norm(node.innerText || node.textContent);
      if (text.length > 4000) break;
      if (prefix && text.indexOf(prefix.slice(0, 20)) !== -1 && text.length > prefix.length + 10) {
        best = text;
        break; // smallest ancestor holding the whole row
      }
      if (text.length > best.length) best = text;
    }
    return best.replace(/\s*(تأكيد|تراجع|حذف)\s*$/g, "").trim();
  }
  function itemFromDeleteButton(btn) {
    var label = btn.getAttribute("aria-label") || "";
    var prefix = label.replace(/^حذف السؤال:\s*/, "").trim();
    var row = rowText(btn, prefix);
    // Match the visible row against the standalone bank for the full q + answer.
    try {
      var bank = window.__BIOLOGY_STANDALONE__;
      var qs = bank && Array.isArray(bank.questions) ? bank.questions : [];
      var match = null;
      for (var i = 0; i < qs.length; i++) {
        var q = norm(qs[i].q);
        if (q && row.indexOf(q) !== -1 && (!match || q.length > norm(match.q).length)) match = qs[i];
      }
      if (match) {
        return {
          id: "q" + match.id,
          text: norm(match.q) + (norm(match.a) ? "\nالحل: " + norm(match.a) : ""),
          ts: Date.now()
        };
      }
    } catch (e) {}
    var text = row || prefix;
    return text ? { id: hash(text), text: text, ts: Date.now() } : null;
  }

  function copyText(text, doneMsg) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      ta.remove();
      toast(doneMsg);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
    } else fallback();
  }

  /* ---- UI ---- */
  var style = document.createElement("style");
  style.textContent = [
    ".raad-gf-bar{position:fixed;left:10px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:60;display:flex;flex-direction:column;gap:8px;font-family:Tahoma,'Segoe UI',system-ui,sans-serif}",
    ".raad-gf-bar button{border:1px solid rgba(0,0,0,.15);border-radius:999px;padding:8px 14px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);background:#faf6e7;color:#0d6e63}",
    ".raad-gf-bar button.raad-gf-wa{background:#25d366;color:#08351c}",
    ".raad-gf-star{border:none;background:transparent;cursor:pointer;font-size:17px;line-height:1;padding:4px 6px;color:#b9b3a4}",
    ".raad-gf-star.on{color:#c9972b}",
    ".raad-gf-panel{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;font-family:Tahoma,'Segoe UI',system-ui,sans-serif}",
    ".raad-gf-card{background:#fffdf6;color:#17302b;width:min(640px,100%);max-height:82vh;overflow:auto;border-radius:16px 16px 0 0;padding:16px;direction:rtl}",
    ".raad-gf-card h3{margin:4px 0 10px;font-size:16px;color:#0d6e63}",
    ".raad-gf-item{border:1px solid #e4ddc8;border-radius:10px;padding:10px;margin-bottom:8px;font-size:14px;line-height:1.7;white-space:pre-wrap;word-break:break-word}",
    ".raad-gf-item .raad-gf-actions{display:flex;gap:6px;margin-top:8px}",
    ".raad-gf-item button,.raad-gf-card>button{border:1px solid #0d6e63;background:#fff;color:#0d6e63;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:700;cursor:pointer}",
    ".raad-gf-item button.raad-gf-danger{border-color:#c62828;color:#c62828}",
    ".raad-gf-empty{color:#6b7a75;font-size:14px;padding:8px 0}",
    ".raad-gf-toast{position:fixed;bottom:calc(140px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);z-index:80;background:#17302b;color:#faf6e7;border-radius:999px;padding:8px 16px;font-size:13px;font-weight:700;font-family:Tahoma,'Segoe UI',system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}",
    "@media print{.raad-gf-bar,.raad-gf-panel,.raad-gf-star,.raad-gf-toast{display:none!important}}"
  ].join("\n");
  (document.head || document.documentElement).appendChild(style);

  var bar = document.createElement("div");
  bar.className = "raad-gf-bar no-print";
  bar.innerHTML =
    '<button type="button" data-raad-gf="fav" aria-label="المفضلة واسترجاع آخر حذف">★ المفضلة</button>' +
    '<button type="button" class="raad-gf-wa" data-raad-gf="wa" aria-label="مشاركة واتساب">واتساب</button>';
  document.body.appendChild(bar);

  var toastTimer = null;
  function toast(msg) {
    var old = document.querySelector(".raad-gf-toast");
    if (old) old.remove();
    var el = document.createElement("div");
    el.className = "raad-gf-toast";
    el.textContent = msg;
    document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.remove(); }, 2600);
  }
  function refreshBar() {
    var n = favorites().length;
    var btn = bar.querySelector('[data-raad-gf="fav"]');
    if (btn) btn.textContent = "★ المفضلة" + (n ? " (" + n + ")" : "");
  }

  function toggleFavorite(item) {
    if (!item) return;
    var list = favorites();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i].id === item.id) idx = i;
    if (idx >= 0) { list.splice(idx, 1); toast("أُزيل من المفضلة"); }
    else { list.unshift(item); toast("أُضيف إلى المفضلة ★"); }
    save(FAV_KEY, list.slice(0, 300));
    refreshBar();
    scanStars();
  }
  function isFavorite(id) {
    return favorites().some(function (f) { return f.id === id; });
  }

  function openPanel() {
    closePanel();
    var list = favorites();
    var trash = load(TRASH_KEY, null);
    var panel = document.createElement("div");
    panel.className = "raad-gf-panel no-print";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "المفضلة واسترجاع آخر حذف");
    var html = '<div class="raad-gf-card"><h3>★ المفضلة (' + list.length + ")</h3>";
    html += '<button type="button" data-raad-gf="save-selection">حفظ النص المحدد في المفضلة</button>';
    if (!list.length) {
      html += '<p class="raad-gf-empty">لا أسئلة مفضلة بعد. اضغط النجمة بجانب أي سؤال في البنك، أو حدّد نص سؤال ثم احفظه من هنا.</p>';
    }
    list.forEach(function (f, i) {
      html += '<div class="raad-gf-item">' + esc(f.text) +
        '<div class="raad-gf-actions"><button type="button" data-raad-gf="copy-fav" data-i="' + i + '">نسخ</button>' +
        '<button type="button" class="raad-gf-danger" data-raad-gf="del-fav" data-i="' + i + '">حذف من المفضلة</button></div></div>';
    });
    html += "<h3>استرجاع آخر حذف</h3>";
    if (trash && trash.text) {
      html += '<div class="raad-gf-item">' + esc(trash.text) +
        '<div class="raad-gf-actions"><button type="button" data-raad-gf="copy-trash">استرجاع (نسخ)</button>' +
        '<button type="button" class="raad-gf-danger" data-raad-gf="purge-trash">حذف كامل من السلة</button></div></div>';
    } else {
      html += '<p class="raad-gf-empty">السلة فارغة. آخر سؤال تحذفه من البنك يُحفظ هنا لاسترجاعه بالنسخ.</p>';
    }
    html += '<button type="button" data-raad-gf="close">إغلاق</button></div>';
    panel.innerHTML = html;
    panel.addEventListener("click", function (ev) {
      if (ev.target === panel) { closePanel(); return; }
      var btn = ev.target.closest ? ev.target.closest("[data-raad-gf]") : null;
      if (!btn) return;
      var act = btn.getAttribute("data-raad-gf");
      var cur = favorites();
      if (act === "close") closePanel();
      else if (act === "copy-fav") copyText(cur[Number(btn.getAttribute("data-i"))].text, "نُسخ السؤال ✓");
      else if (act === "del-fav") {
        cur.splice(Number(btn.getAttribute("data-i")), 1);
        save(FAV_KEY, cur); refreshBar(); scanStars(); openPanel();
      } else if (act === "copy-trash") {
        var t = load(TRASH_KEY, null);
        if (t) copyText(t.text, "نُسخ آخر محذوف ✓ الصقه حيث تريد");
      } else if (act === "purge-trash") {
        try { window.localStorage.removeItem(TRASH_KEY); } catch (e) {}
        toast("حُذف نهائيًا من السلة"); openPanel();
      } else if (act === "save-selection") {
        var sel = currentSelection();
        if (!sel) { toast("حدّد نص سؤال أولًا ثم افتح المفضلة"); return; }
        toggleFavorite({ id: hash(sel), text: sel, ts: Date.now() });
        openPanel();
      }
    });
    document.body.appendChild(panel);
  }
  function closePanel() {
    var p = document.querySelector(".raad-gf-panel");
    if (p) p.remove();
  }

  function shareWhatsApp() {
    var sel = currentSelection();
    var text = sel;
    if (!text) {
      var main = document.querySelector("main") || document.body;
      text = norm(main.innerText || main.textContent);
    }
    if (!text) { toast("لا نص ظاهر لمشاركته"); return; }
    var truncated = text.length > 3000;
    if (truncated) text = text.slice(0, 3000) + "…";
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
    if (truncated) toast("النص طويل؛ شاركت أول جزء منه فقط");
  }

  bar.addEventListener("click", function (ev) {
    var btn = ev.target.closest ? ev.target.closest("[data-raad-gf]") : null;
    if (!btn) return;
    if (btn.getAttribute("data-raad-gf") === "fav") openPanel();
    else shareWhatsApp();
  });

  /* ---- star buttons beside bank delete buttons + delete capture ---- */
  var scanning = false;
  function scanStars() {
    if (scanning) return;
    scanning = true;
    try {
      var buttons = document.querySelectorAll('button[aria-label^="حذف السؤال"]');
      buttons.forEach(function (btn) {
        var next = btn.nextElementSibling;
        if (next && next.classList.contains("raad-gf-star")) return;
        var star = document.createElement("button");
        star.type = "button";
        star.className = "raad-gf-star no-print";
        star.textContent = "★";
        star.setAttribute("aria-label", "إضافة السؤال إلى المفضلة");
        star.title = "المفضلة";
        star.addEventListener("click", function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          var item = itemFromDeleteButton(btn);
          toggleFavorite(item);
          if (item) star.classList.toggle("on", isFavorite(item.id));
        });
        btn.parentNode.insertBefore(star, btn.nextSibling);
      });
    } catch (e) {}
    scanning = false;
  }

  document.addEventListener("click", function (ev) {
    var btn = ev.target.closest ? ev.target.closest("button") : null;
    if (!btn || btn.classList.contains("raad-gf-star")) return;
    var label = btn.getAttribute("aria-label") || "";
    if (label.indexOf("حذف السؤال") === 0) {
      var item = itemFromDeleteButton(btn);
      if (item) pendingDelete = { item: item, ts: Date.now() };
      return;
    }
    var text = norm(btn.textContent);
    if (text === "تراجع") { pendingDelete = null; return; }
    // The bank's delete confirmation is the only bare "تأكيد" button; only
    // trust it while a bank deletion we captured is still armed.
    if (text === "تأكيد" && pendingDelete && Date.now() - pendingDelete.ts < 120000) {
      save(TRASH_KEY, pendingDelete.item);
      pendingDelete = null;
      setTimeout(function () { toast("حُفظ المحذوف في سلة الاسترجاع (★ المفضلة)"); }, 350);
    }
  }, true);

  var scanTimer = null;
  var observer = new MutationObserver(function () {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanStars, 120);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  refreshBar();
  scanStars();
})();
