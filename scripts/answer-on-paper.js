/* RaadTeacher generator: زر الأجوبة بنفس الورقة (1.3.19).
   إضافة واحدة فقط فوق الورقة، وكل شيء آخر يبقى بلا تغيير: نفس نمط
   الأسئلة وترتيبها، وزر/وظيفة الحلول القديمة كما هي لا تُمسّ.
   ضغطة الزر توسّع الورقة نفسها: تحت كل سؤال/فرع مكان جواب الطالب
   مسطّر بمسافة مقدّرة من طول الحل، والحل ينزل فيه كاملًا مع رسمه
   وتأشيراته كطالب حلّها، ويبقى ظاهرًا حتى يضغط زر إرجاعها طبيعية
   فترجع الورقة طبيعية كاملة. لا قوائم ولا نماذج مخلوطة ولا توليد
   جديد: الأسئلة والحلول من مسودة المولّد الحالية نفسها
   (window.__raadExamDraft) وبنفس ترتيبها على الورقة. */
(function () {
  "use strict";
  if (window.__raadAnswerOnPaper) return;
  window.__raadAnswerOnPaper = true;

  var on = false;
  var applying = false;
  var savedWrapHeight = null;

  var style = document.createElement("style");
  style.textContent = [
    ".raad-aop-bar{display:flex;justify-content:center;margin:0 0 8px;font-family:Tahoma,'Segoe UI',system-ui,sans-serif}",
    ".raad-aop-bar button{border:0;border-radius:999px;padding:10px 22px;font-size:15px;font-weight:800;cursor:pointer;background:#0d6e63;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.22)}",
    ".raad-aop-bar button.raad-aop-off{background:#faf6e7;color:#0d6e63;border:1.5px solid #0d6e63}",
    ".raad-aop{margin:4px 0 8px;padding:2px 6px 6px;border:1px dashed #9db8b2;border-radius:6px;text-indent:0;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid;background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 25px,rgba(13,110,99,.28) 25px,rgba(13,110,99,.28) 26px)}",
    ".raad-aop .raad-aop-sol{line-height:26px}",
    ".raad-aop img{display:block;margin:4px auto;max-width:84mm;max-height:74mm;object-fit:contain;filter:grayscale(1) contrast(1.05);border:1px solid #000;padding:2px;box-sizing:border-box;background:#fff}",
    ".raad-aop .raad-aop-lbl{display:inline-block;border:1px solid #000;border-radius:999px;padding:0 7px;margin:1px 0 1px 4px;line-height:1.5;background:#fff}",
    "@media print{.raad-aop-bar{display:none!important}.sheet-page.raad-aop-on{height:auto!important;overflow:visible!important}}"
  ].join("\n");
  document.head.appendChild(style);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function textHtml(s) {
    // جداول الحل بصيغة |...| تُرسم بدالة الورقة نفسها إن توفرت.
    if (window.__raadItemHtml) {
      try { return window.__raadItemHtml(String(s || ""), esc); } catch (e) {}
    }
    return esc(s);
  }
  function readDraft() {
    if (window.__raadExamDraft && window.__raadExamDraft.draft) return window.__raadExamDraft.draft;
    try {
      var raw = localStorage.getItem("biology-exam-draft-v1");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }
  function activeModel() {
    var draft = readDraft();
    if (!draft || !Array.isArray(draft.models) || !draft.models.length) return null;
    return draft.models[draft.activeModel || 0] || draft.models[0];
  }
  function previewSheet() {
    var sheets = document.querySelectorAll(".sheet-page");
    for (var i = 0; i < sheets.length; i++) {
      if (!sheets[i].closest(".print-root")) return sheets[i];
    }
    return null;
  }
  function isDrawing(item, group) {
    return (group && group.kind === "رسم") || String(item.type || "").indexOf("رسم") !== -1;
  }
  function imageSrc(item) {
    if (item.imageUrl) return item.imageUrl;
    // على الويب تُفصل الرسومات ملفاتٍ كسولة بهذا الاسم وقت البناء؛
    // إن لم توجد (نسخة مستقلة) يختفي الرسم وتبقى التأشيرات نصًا كاملة.
    if (item.image) return "./assets/gen-" + item.image + ".jpg";
    return "";
  }
  function solutionHtml(item, group) {
    var a = String(item.a || "").trim();
    var note = String(item.drawingNote || "").trim();
    var parts = (item.answerParts || []).filter(function (p) { return p && String(p.text || "").trim(); });
    if (isDrawing(item, group)) {
      var src = imageSrc(item);
      var labels = a || note;
      var html = "";
      if (src) html += '<img src="' + esc(src) + '" alt="رسم مع التأشير" onerror="this.remove()">';
      if (labels) {
        html += "<div><b>التأشيرات:</b> " + labels.split(/[،؛\n]/).map(function (s) { return s.trim(); })
          .filter(Boolean).map(function (s, i) {
            return '<span class="raad-aop-lbl"><b>' + (i + 1) + "-</b> " + esc(s.replace(/^\d+\s*[-.)]\s*/, "")) + "</span>";
          }).join(" ") + "</div>";
      }
      if (a && note && note !== a && note.indexOf(a) === -1 && a.indexOf(note) === -1) {
        html += "<div>" + textHtml(note) + "</div>";
      }
      return html || "<div><b>يحتاج حلًا</b></div>";
    }
    if (parts.length > 1) {
      return "<div><b>الجواب:</b> " + parts.map(function (p) {
        return textHtml(String(p.text).trim()) + " <b>(" + esc(p.marks != null ? p.marks : 0) + ")</b>";
      }).join("؛ ") + "</div>";
    }
    var sol = a || note;
    if (!sol) return "<div><b>يحتاج حلًا</b></div>";
    return "<div><b>الجواب:</b> " + textHtml(sol) + "</div>";
  }
  // مسافة مكان الجواب مقدّرة من طول الحل: أسطر مسطّرة تكفيه وزيادة،
  // والرسم يأخذ مساحته. الحد الأدنى فقط؛ الكتلة تتمدد إن طال الحل فلا يُقصّ.
  function estimateLines(item, group, fullWidth) {
    var len = String(item.a || item.drawingNote || "").length;
    var charsPerLine = fullWidth ? 72 : 36;
    var lines = Math.ceil(len / charsPerLine) + 1 + 2; // سطران فارغان إضافيان
    if (isDrawing(item, group)) lines += 9;
    return Math.max(2, Math.min(lines, 40));
  }
  function adjustWrapHeight(sheet) {
    // الورقة المعروضة داخل غلاف مقاس بمقياس ثابت؛ بعد التوسيع نطيل
    // الغلاف بنفس المقياس حتى لا تُقصّ الورقة، ونعيده عند الإخفاء.
    var scaleDiv = sheet.parentElement;
    var wrap = scaleDiv && scaleDiv.parentElement;
    if (!wrap || !sheet.offsetHeight) return;
    var scale = wrap.offsetWidth / 794;
    if (!(scale > 0)) scale = 1;
    if (savedWrapHeight === null) savedWrapHeight = wrap.style.height || "";
    wrap.style.height = Math.ceil(sheet.offsetHeight * scale) + "px";
  }
  function restoreWrapHeight(sheet) {
    var scaleDiv = sheet && sheet.parentElement;
    var wrap = scaleDiv && scaleDiv.parentElement;
    if (wrap && savedWrapHeight !== null) wrap.style.height = savedWrapHeight;
    savedWrapHeight = null;
  }
  function clearBlocks(sheet) {
    var blocks = (sheet || document).querySelectorAll(".raad-aop");
    for (var i = 0; i < blocks.length; i++) blocks[i].remove();
    if (sheet) sheet.classList.remove("raad-aop-on");
  }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function modelIndex(model) {
    var draft = readDraft();
    return draft && Array.isArray(draft.models) ? draft.models.indexOf(model) : 0;
  }
  // ورقة الطباعة قد تعرض النموذج النشط وحده أو الدورين معًا؛ نطابق
  // نموذجها بنص أول نقطة فيها حتى لا تنزل أجوبة دور على ورقة دور آخر.
  function modelForSheet(sheet, orderIndex) {
    var draft = readDraft();
    if (!draft || !Array.isArray(draft.models) || !draft.models.length) return null;
    if (!sheet.closest(".print-root")) return activeModel();
    var text = norm(sheet.textContent);
    for (var i = 0; i < draft.models.length; i++) {
      var model = draft.models[i], first = null;
      (model.groups || []).forEach(function (g) {
        (g.branches || []).forEach(function (b) {
          (b.items || []).forEach(function (it) { if (!first && String(it.q || "").trim()) first = it; });
        });
      });
      if (first) {
        var core = norm(first.q).replace(/^(عرّف|علل|عدد|ارسم مع التأشير)[:：]?\s*/, "").slice(0, 16);
        if (core && text.indexOf(core) !== -1) return model;
      }
    }
    return draft.models[orderIndex] || activeModel();
  }
  function apply(sheet, model) {
    if (!sheet || !model) return 0;
    if (sheet.getAttribute("data-mode") !== "questions") { clearBlocks(sheet); return 0; }
    applying = true;
    clearBlocks(sheet);
    var placed = 0;
    var sels = sheet.querySelectorAll('[data-sheet-sel^="item-"]');
    for (var i = 0; i < sels.length; i++) {
      var m = /^item-(\d+)-(\d+)-(\d+)$/.exec(sels[i].getAttribute("data-sheet-sel") || "");
      if (!m) continue;
      var group = (model.groups || [])[+m[1]];
      var branch = group && (group.branches || [])[+m[2]];
      var item = branch && (branch.items || [])[+m[3]];
      if (!item || !String(item.q || "").trim()) continue;
      var cell = sels[i].closest(".sheet-item") || sels[i].parentElement;
      if (!cell) continue;
      var fullWidth = cell.style.width === "100%";
      var block = document.createElement("div");
      block.className = "raad-aop";
      block.setAttribute("dir", "rtl");
      block.style.minHeight = (estimateLines(item, group, fullWidth) * 26) + "px";
      block.innerHTML = '<div class="raad-aop-sol">' + solutionHtml(item, group) + "</div>";
      var img = block.querySelector("img");
      if (img) img.addEventListener("load", function () { if (on) adjustWrapHeight(sheet); });
      cell.appendChild(block);
      placed++;
    }
    sheet.classList.add("raad-aop-on");
    sheet.setAttribute("data-raad-aop-sig", signature(model));
    adjustWrapHeight(sheet);
    applying = false;
    return placed;
  }
  function signature(model) {
    model = model || activeModel();
    if (!model) return "";
    var h = 0, s = String(modelIndex(model)) + "|";
    (model.groups || []).forEach(function (g) {
      (g.branches || []).forEach(function (b) {
        (b.items || []).forEach(function (it) { s += (it.q || "") + "" + (it.a || "") + ""; });
      });
    });
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "s" + (h >>> 0).toString(36) + ":" + s.length;
  }
  var savedTitle = null;
  function applyAll() {
    var sheets = document.querySelectorAll(".sheet-page");
    var printOrder = 0, total = 0;
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].getAttribute("data-mode") !== "questions") { clearBlocks(sheets[i]); continue; }
      var model = modelForSheet(sheets[i], printOrder);
      if (sheets[i].closest(".print-root")) printOrder++;
      total += apply(sheets[i], model);
    }
    // طباعة المتصفح/حفظ PDF منها يخرج الورقة المتوسعة نفسها، واسم
    // الملف المقترح من عنوان الصفحة: «أجوبة بالورقة» ما دامت مفعّلة.
    if (savedTitle === null) savedTitle = document.title;
    document.title = "أجوبة بالورقة";
    return total;
  }
  function clearAll() {
    var sheets = document.querySelectorAll(".sheet-page");
    for (var i = 0; i < sheets.length; i++) clearBlocks(sheets[i]);
    restoreWrapHeight(previewSheet());
    if (savedTitle !== null) { document.title = savedTitle; savedTitle = null; }
  }
  function filledCount() {
    var model = activeModel();
    if (!model) return 0;
    var n = 0;
    (model.groups || []).forEach(function (g) {
      (g.branches || []).forEach(function (b) {
        (b.items || []).forEach(function (it) { if (String(it.q || "").trim()) n++; });
      });
    });
    return n;
  }
  var bar = null, btn = null, flashTimer = null, flashUntil = 0;
  function setLabel() {
    if (!btn || Date.now() < flashUntil) return;
    btn.textContent = on ? "إرجاع الورقة طبيعية" : "تحويل إلى أجوبة بالورقة";
    btn.classList.toggle("raad-aop-off", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  function onClick() {
    if (!on && filledCount() === 0) {
      btn.textContent = "ولّد الأسئلة أولًا";
      flashUntil = Date.now() + 1600;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(setLabel, 1650);
      return;
    }
    on = !on;
    setLabel();
    if (on) applyAll();
    else clearAll();
  }
  function ensureBar() {
    var sheet = previewSheet();
    if (!sheet) return;
    if (bar && bar.isConnected && btn) { setLabel(); return; }
    bar = document.createElement("div");
    bar.className = "raad-aop-bar no-print";
    btn = document.createElement("button");
    btn.type = "button";
    btn.addEventListener("click", onClick);
    bar.appendChild(btn);
    setLabel();
    // فوق الورقة مباشرة: قبل حاوية المعاينة الحاملة للورقة.
    var host = sheet;
    while (host.parentElement && host.parentElement !== document.body &&
           String(host.className || "").indexOf("bg-stone-200") === -1) {
      host = host.parentElement;
    }
    if (host.parentElement) host.parentElement.insertBefore(bar, host);
    else sheet.parentElement.insertBefore(bar, sheet);
  }
  function ensure() {
    if (applying) return;
    ensureBar();
    if (!on) return;
    var sheet = previewSheet();
    if (!sheet) return;
    // يبقى ظاهرًا ولا يختفي من نفسه: إن أعاد البرنامج رسم الورقة
    // (توليد جديد/تبديل دور/تعديل) نعيد التحويل على الورقة الجديدة،
    // وفي وضع الحلول القديم لا نضيف شيئًا فوق حلوله.
    if (sheet.getAttribute("data-mode") !== "questions") {
      if (sheet.querySelector(".raad-aop")) clearBlocks(sheet);
      return;
    }
    var expected = filledCount();
    var present = sheet.querySelectorAll(".raad-aop").length;
    if (expected > 0 && (present === 0 || sheet.getAttribute("data-raad-aop-sig") !== signature())) applyAll();
    else if (present > 0) adjustWrapHeight(sheet);
  }
  var timer = null;
  var observer = new MutationObserver(function () {
    clearTimeout(timer);
    timer = setTimeout(ensure, 150);
  });
  window.addEventListener("beforeprint", function () { if (on) applyAll(); });
  function start() {
    if (!document.body) { setTimeout(start, 100); return; }
    observer.observe(document.body, { childList: true, subtree: true });
    ensure();
  }
  start();
})();
