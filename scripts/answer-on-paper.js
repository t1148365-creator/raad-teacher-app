/* RaadTeacher generator: أسئلة بالورقة + مميزات الورقة (1.3.23).
   طلب raad: الزر يحوّل الورقة إلى أسئلة متوسعة يجاوب الطالب
   بنفس الورقة: نفس نمطها وترتيبها وترويستها، ومساحة جواب فارغة
   موزعة حسب نوع كل نقطة: تعريف ووظيفة وموقع واختيار من متعدد
   مساحتها مقابلة بنفس السطر، وعلل وعدد وشرح جوابها أسفلها،
   ورسم فراغ أبيض بحجم الرسم وتأشيراته، وقارن جدول مقارنة فارغ،
   وفراغات جوابها بنفس الفراغ بلا مساحة إضافية. المساحة مضغوطة
   تلقائيًا بقدر طول الحل داخليًا فقط، وتتحد الأسئلة بورقة A4
   وتكمل بالورقة البعدها بانسياب طبيعي بلا كسر النقطة ومساحتها.
   بلا أي حل ظاهر بالورقة أبدًا، وزر يرجعها طبيعية. زر
   الأجوبة/الحلول القديم يبقى نفسه تمامًا وهو وحده يعرض الحلول،
   والتوليد بلا أي تغيير (اختيار من متعدد متاح أصلًا بنوع
   الأسئلة وقالب ثالث وزاري نمط ٢٠٢٦ من أسئلة البنك نفسها).
   مميزات الورقة العشر بما يناسب ورقة الأسئلة، كلها بعد التوليد
   ولا تمسّ التوليد: مسافة يدوية لكل سؤال، طباعة ورقة الأسئلة
   المتوسعة وحدها، نسخ مرقمة والاسم من سجلّي إن توفر على الجهاز،
   تنبيه حد الأوراق واقتراح مسافة، خطوط مسطرة/بيضاء وكثافتها،
   حفظ الورقة باسم واسترجاعها، ترك أي فرع، تكبير خط الورقة،
   خلط ترتيب نفس الأسئلة، ومعاينة قبل الطباعة أو المشاركة.
   الأسئلة من مسودة المولّد الحالية (window.__raadExamDraft)
   نفسها، وحجم المساحة الفارغة يُقدَّر داخليًا فقط ولا يُكتب
   أي حل في الورقة. */
(function () {
  "use strict";
  if (window.__raadAnswerOnPaper) return;
  window.__raadAnswerOnPaper = true;

  var LS_SET = "raad-aop-features-v1";
  var LS_SAVED = "raad-aop-saved-sheets-v1";
  var on = false;
  var applying = false;
  var savedWrapHeight = null;
  var savedTitle = null;
  var originalOrder = null; // ترتيب المجموعات قبل الخلط (مفاتيح ثابتة)
  var state = {
    delta: {},        // مفتاح السؤال -> أسطر إضافية (+/-)
    left: {},         // مفتاح الفرع -> true متروك
    ruled: true,
    density: 26,      // px لكل سطر: 20 كثيفة، 26 متوسطة، 32 واسعة
    fontScale: 1,     // 1 / 1.12 / 1.25
    spaceScale: 1,    // مقياس مسافة عام (اقتراح حد الأوراق)
    pageLimit: 0,     // 0 بلا حد
    copies: 1
  };
  try {
    var rawSet = localStorage.getItem(LS_SET);
    if (rawSet) {
      var parsed = JSON.parse(rawSet);
      for (var k in state) if (parsed[k] !== undefined) state[k] = parsed[k];
    }
  } catch (e) {}
  function persist() {
    try { localStorage.setItem(LS_SET, JSON.stringify(state)); } catch (e) {}
  }

  var style = document.createElement("style");
  style.textContent = [
    ".raad-aop-bar{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:center;margin:0 0 8px;font-family:Tahoma,'Segoe UI',system-ui,sans-serif}",
    ".raad-aop-bar button{border:0;border-radius:999px;padding:9px 18px;font-size:14px;font-weight:800;cursor:pointer;background:#0d6e63;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.22);min-height:40px}",
    ".raad-aop-bar button.raad-aop-off{background:#faf6e7;color:#0d6e63;border:1.5px solid #0d6e63}",
    ".raad-aop-bar button.raad-aop-ghost{background:#fff;color:#0d6e63;border:1.5px solid #0d6e63;box-shadow:none;padding:8px 14px}",
    ".raad-aop-panel{display:none;width:100%;max-height:46vh;overflow:auto;background:#fff;border:1.5px solid #0d6e63;border-radius:12px;padding:10px 12px;font-size:14px;color:#123}",
    ".raad-aop-panel.open{display:block}",
    ".raad-aop-panel .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}",
    ".raad-aop-panel button{padding:7px 13px;font-size:13px;box-shadow:none}",
    ".raad-aop-panel button[aria-pressed=true]{background:#0d6e63;color:#fff}",
    ".raad-aop-panel button[aria-pressed=false]{background:#fff;color:#0d6e63;border:1.5px solid #0d6e63}",
    ".raad-aop-panel input,.raad-aop-panel select{padding:7px 9px;border:1.5px solid #9db8b2;border-radius:8px;font-size:14px;max-width:170px}",
    ".raad-aop-msg{font-weight:700;color:#0d6e63;min-height:20px}",
    ".raad-aop-warn{font-weight:800;color:#b3261e}",
    ".raad-aop{margin:4px 0 8px;padding:2px 6px 6px;border:1px dashed #9db8b2;border-radius:6px;text-indent:0;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}",
    ".raad-aop.ruled{background-image:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--aop-line) - 1px),rgba(13,110,99,.28) calc(var(--aop-line) - 1px),rgba(13,110,99,.28) var(--aop-line))}",
    ".sheet-page.raad-aop-on .sheet-item{break-inside:avoid;page-break-inside:avoid}",
    ".raad-aop-inline{display:inline-block;vertical-align:bottom;margin:0 6px 2px;padding:0 4px;min-width:80px;max-width:100%;box-sizing:border-box;border:0;border-bottom:1.5px dotted #555;border-radius:0;text-indent:0;white-space:normal}",
    ".raad-aop-inline.ruled{border:1px dashed #9db8b2;border-radius:6px}",
    ".raad-aop-mcq{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin:0 6px;padding:0;box-sizing:border-box;border:1.5px solid #333;border-radius:6px;background:#fff;text-indent:0}",
    ".raad-aop-draw{background:#fff!important;background-image:none!important}",
    ".raad-aop-compare{padding:0;overflow:hidden}",
    ".raad-aop-cmp{display:grid;grid-template-columns:1fr 1fr}",
    ".raad-aop-cmp>div{box-sizing:border-box;border-bottom:1px dotted #999;padding:0 4px;min-height:var(--aop-line)}",
    ".raad-aop-cmp>div:nth-child(odd){border-left:1px solid #999}",
    ".raad-aop-cmp>div.raad-aop-cmp-head{background:#faf6e7;border-bottom:1.5px solid #666}",
    ".raad-aop-cmp>div.ruled{background-image:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--aop-line) - 1px),rgba(13,110,99,.28) calc(var(--aop-line) - 1px),rgba(13,110,99,.28) var(--aop-line))}",
    ".raad-aop-blank{display:none;margin:0;padding:0;border:0}",
    ".raad-aop-ctl{display:flex;gap:4px;align-items:center;margin:0 0 2px;font-family:Tahoma,system-ui,sans-serif}",
    ".raad-aop-ctl button{border:1.5px solid #0d6e63;background:#fff;color:#0d6e63;border-radius:999px;min-width:34px;min-height:30px;font-size:14px;font-weight:800;cursor:pointer;padding:2px 9px}",
    ".raad-aop-left-note{font-weight:800;color:#666;margin:2px 0 6px}",
    ".raad-aop-copy-head{display:flex;justify-content:space-between;gap:10px;font-weight:800;margin:0 0 6px;padding-bottom:4px;border-bottom:1.5px solid #000}",
    ".raad-aop-preview{position:fixed;inset:0;z-index:99999;background:#e8e4d8;overflow:auto;padding:10px;font-family:Tahoma,system-ui,sans-serif}",
    ".raad-aop-preview .pv-bar{position:sticky;top:0;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;background:#fff;border:1.5px solid #0d6e63;border-radius:12px;padding:8px;margin:0 auto 10px;max-width:820px}",
    ".raad-aop-preview .pv-bar button{border:0;border-radius:999px;padding:9px 18px;font-size:14px;font-weight:800;cursor:pointer;background:#0d6e63;color:#fff;min-height:40px}",
    ".raad-aop-preview .pv-sheet{margin:0 auto 14px;box-shadow:0 2px 14px rgba(0,0,0,.25);width:210mm;max-width:100%;min-height:297mm;box-sizing:border-box}",
    "@page raad-aop{size:A4 portrait;margin:10mm}",
    "@media print{.raad-aop-bar,.raad-aop-ctl{display:none!important}.sheet-page.raad-aop-on{page:raad-aop;height:auto!important;min-height:auto!important;overflow:visible!important;width:auto!important;max-width:100%!important;padding:0!important;zoom:1!important;break-inside:auto!important;page-break-inside:auto!important}.sheet-page.raad-aop-on .sheet-item{break-inside:avoid;page-break-inside:avoid}.raad-aop-preview{position:static;overflow:visible;padding:0;background:#fff}.raad-aop-preview .pv-bar{display:none!important}.raad-aop-preview .pv-sheet{box-shadow:none;margin:0}}"
  ].join("\n");
  document.head.appendChild(style);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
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
      if (!sheets[i].closest(".print-root") && !sheets[i].closest(".raad-aop-preview")) return sheets[i];
    }
    return null;
  }
  function hash(s) {
    var h = 0;
    s = String(s || "");
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  function itemKey(item) { return "q" + hash(item.q); }
  function branchKey(group, branch) {
    var first = (branch.items || []).filter(function (it) { return String(it.q || "").trim(); })[0];
    return "b" + hash((group.kind || "") + "|" + (branch.instruction || "") + "|" + (first ? first.q : ""));
  }
  function groupKey(group) {
    var first = null;
    (group.branches || []).forEach(function (b) {
      (b.items || []).forEach(function (it) { if (!first && String(it.q || "").trim()) first = it; });
    });
    return "g" + hash((group.kind || "") + "|" + (first ? first.q : ""));
  }

  /* توزيع المساحة حسب نوع النقطة: item.type أولًا، ثم branch.kind،
     ثم منطوق الفرع. الأنواع العامة (أخرى/مفتوح/أجب عما يأتي) لا
     تحسم وحدها فتُترك للفرع أو لطول الحل (قصير مقابله، طويل أسفله). */
  function kindFromName(name) {
    switch (String(name || "").trim()) {
      case "تعريف": case "تعاريف": case "ماذا نسمي": return "def";
      case "وظيفة": case "ما وظيفة": case "موقع": case "موقع ووظيفة":
        return "inline";
      case "مسؤول": case "منشأ": case "مجموعة كروموسومية":
      case "نوع النسيج": case "مثال": return "short";
      case "اختيار من متعدد": case "صح وخطأ": return "mcq";
      case "رسم": return "draw";
      case "قارن": case "مقارنة": case "تشابه": return "compare";
      case "فراغ": case "فراغات": return "blank";
      case "علل": case "تعليل": case "تعاليل": return "below";
      case "عدد": case "تعداد": case "عدّد": case "ميزة": return "list";
      case "شرح/توضيح": case "شرح": case "ماذا يحدث": case "ماذا ينتج":
      case "مسألة وراثة": case "طراز وراثي": case "نوع الوراثة":
        return "explain";
      default: return null;
    }
  }
  function kindOf(item, branch, group) {
    var kind = kindFromName(item.type) ||
      kindFromName(branch && branch.kind) ||
      kindFromName(group && group.kind);
    if (kind) return kind;
    var ins = String((branch && branch.instruction) || "");
    if (/اختر|من بين الأقواس|الإجابة الصحيحة/.test(ins)) return "mcq";
    if (/ارسم|رسم/.test(ins)) return "draw";
    if (/قارن|مقارنة/.test(ins)) return "compare";
    if (/فراغ/.test(ins)) return "blank";
    if (/عرّف|عرف|تعريف|ماذا نسمي/.test(ins)) return "def";
    if (/علل|علّل/.test(ins)) return "below";
    if (/عدّد|عدد|اذكر/.test(ins)) return "list";
    if (/موقع|وظيفة|أهمية/.test(ins)) return "inline";
    if (/اشرح|وضح|ماذا يحدث/.test(ins)) return "explain";
    return "auto";
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  /* حجم المساحة مضغوطًا: من طول الحل داخليًا فقط بلا كتابة أي حل،
     بلا أسطر إضافية زائدة، وبسقف معقول لكل نوع. المسافة اليدوية
     (+/−) ومقياس حد الأوراق يعملان على كل نوع بما يناسبه. */
  function spaceSpec(item, branch, group, fullWidth) {
    var kind = kindOf(item, branch, group);
    var len = String(item.a || "").length;
    var delta = state.delta[itemKey(item)] || 0;
    var scale = state.spaceScale;
    if (kind === "auto") kind = len <= 60 ? "short" : "explain";
    if (kind === "short" && len > 200) kind = "explain";
    var spec = { kind: kind, lines: 0, width: 0, size: 0 };
    if (kind === "def" || kind === "inline" || kind === "short") {
      var base = clamp(Math.ceil(len / 42), len > 45 ? 2 : 1, 3);
      spec.lines = clamp(Math.round(base * scale) + delta, 1, 6);
      spec.width = clamp(Math.round((90 + len * 0.9) * scale) + delta * 30,
        80, fullWidth ? 520 : 340);
    } else if (kind === "mcq") {
      spec.size = clamp(Math.round(36 * scale) + delta * 6, 24, 72);
      spec.lines = 1;
    } else if (kind === "blank") {
      spec.lines = Math.max(0, delta); // الجواب بنفس الفراغ
    } else if (kind === "draw") {
      var noteLen = String(item.drawingNote || item.a || "").length;
      var drawBase = clamp(6 + Math.ceil(noteLen / 80), 6, 9);
      spec.lines = clamp(Math.round(drawBase * scale) + delta, 3, 16);
    } else if (kind === "compare") {
      var rows = clamp(Math.ceil(len / 120), 3, 6);
      spec.lines = clamp(Math.round(rows * scale) + delta, 2, 10);
    } else if (kind === "list") {
      var listBase = clamp(Math.ceil(len / 58), 2, 6);
      spec.lines = clamp(Math.round(listBase * scale) + delta, 1, 12);
    } else if (kind === "below") {
      var belowBase = clamp(Math.ceil(len / 50), 2, 4);
      spec.lines = clamp(Math.round(belowBase * scale) + delta, 1, 10);
    } else { // explain
      var exBase = clamp(Math.ceil(len / 56), 2, 7);
      spec.lines = clamp(Math.round(exBase * scale) + delta, 1, 14);
    }
    return spec;
  }
  function adjustWrapHeight(sheet) {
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
    var blocks = (sheet || document).querySelectorAll(".raad-aop,.raad-aop-left-note,.raad-aop-ctl");
    for (var i = 0; i < blocks.length; i++) blocks[i].remove();
    if (sheet) {
      sheet.classList.remove("raad-aop-on");
      sheet.style.removeProperty("--aop-line");
      sheet.style.fontSize = "";
    }
  }
  function norm(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function modelIndex(model) {
    var draft = readDraft();
    return draft && Array.isArray(draft.models) ? draft.models.indexOf(model) : 0;
  }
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
  function ctlRow(item, group, branch) {
    var row = document.createElement("div");
    row.className = "raad-aop-ctl no-print";
    var minus = document.createElement("button");
    minus.type = "button"; minus.textContent = "− مسافة"; minus.title = "تقليل مسافة هذا السؤال";
    var plus = document.createElement("button");
    plus.type = "button"; plus.textContent = "+ مسافة"; plus.title = "زيادة مسافة هذا السؤال";
    var leave = document.createElement("button");
    leave.type = "button"; leave.textContent = "ترك هذا الفرع";
    minus.addEventListener("click", function () { bumpDelta(item, -1); });
    plus.addEventListener("click", function () { bumpDelta(item, 1); });
    leave.addEventListener("click", function () {
      state.left[branchKey(group, branch)] = true; persist(); refresh();
    });
    row.appendChild(minus); row.appendChild(plus); row.appendChild(leave);
    return row;
  }
  function bumpDelta(item, d) {
    var key = itemKey(item);
    state.delta[key] = Math.max(-10, Math.min(20, (state.delta[key] || 0) + d));
    persist(); refresh();
  }
  function apply(sheet, model, withControls) {
    if (!sheet || !model) return 0;
    if (sheet.getAttribute("data-mode") !== "questions") { clearBlocks(sheet); return 0; }
    applying = true;
    clearBlocks(sheet);
    sheet.style.setProperty("--aop-line", state.density + "px");
    if (state.fontScale !== 1) sheet.style.fontSize = Math.round(16 * state.fontScale) + "px";
    var placed = 0;
    var leftDone = {};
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
      var bk = branchKey(group, branch);
      if (state.left[bk]) {
        if (!leftDone[bk]) {
          leftDone[bk] = true;
          var note = document.createElement("div");
          note.className = "raad-aop-left-note";
          var undo = document.createElement("button");
          undo.type = "button"; undo.className = "no-print";
          undo.textContent = "إلغاء الترك";
          undo.style.cssText = "border:1.5px solid #0d6e63;background:#fff;color:#0d6e63;border-radius:999px;padding:2px 12px;font-weight:800;cursor:pointer;margin-right:8px";
          (function (key) { undo.addEventListener("click", function () { delete state.left[key]; persist(); refresh(); }); })(bk);
          note.textContent = "متروك";
          note.appendChild(undo);
          cell.appendChild(note);
        }
        continue;
      }
      var fullWidth = cell.style.width === "100%";
      var spec = spaceSpec(item, branch, group, fullWidth);
      // مساحة فارغة فقط: لا حل ولا رسم حل ولا تأشيرات بالورقة أبدًا.
      var block;
      if (spec.kind === "def" || spec.kind === "inline" || spec.kind === "short") {
        // مقابله بنفس السطر بجانب النقطة.
        block = document.createElement("span");
        block.className = "raad-aop raad-aop-inline" + (state.ruled ? " ruled" : "");
        block.style.width = spec.width + "px";
        block.style.minHeight = (spec.lines * state.density) + "px";
        cell.appendChild(block);
        if (withControls) cell.appendChild(ctlRow(item, group, branch));
      } else if (spec.kind === "mcq") {
        // مربع اختيار صغير مقابله يكتب فيه الحرف، بلا حل ظاهر.
        block = document.createElement("span");
        block.className = "raad-aop raad-aop-mcq";
        block.style.width = spec.size + "px";
        block.style.height = Math.round(spec.size * 0.8) + "px";
        block.setAttribute("aria-label", "مربع اختيار الإجابة: اكتب الحرف");
        cell.appendChild(block);
        if (withControls) cell.appendChild(ctlRow(item, group, branch));
      } else if (spec.kind === "blank" && spec.lines === 0) {
        // الجواب بنفس الفراغ: لا مساحة إضافية (علامة صفرية للعدّ فقط).
        block = document.createElement("span");
        block.className = "raad-aop raad-aop-blank";
        cell.appendChild(block);
        if (withControls) cell.appendChild(ctlRow(item, group, branch));
      } else if (spec.kind === "compare") {
        // جدول مقارنة فارغ بعمودين: صف عناوين ثم صفوف بقدر الحل.
        block = document.createElement("div");
        block.className = "raad-aop raad-aop-compare";
        if (withControls) block.appendChild(ctlRow(item, group, branch));
        var grid = document.createElement("div");
        grid.className = "raad-aop-cmp";
        for (var r = 0; r <= spec.lines; r++) {
          for (var c = 0; c < 2; c++) {
            var td = document.createElement("div");
            td.className = (r === 0 ? "raad-aop-cmp-head" : "") +
              (state.ruled && r > 0 ? " ruled" : "");
            td.style.minHeight = state.density + "px";
            grid.appendChild(td);
          }
        }
        block.appendChild(grid);
        cell.appendChild(block);
      } else {
        // أسفله: علل/عدد/شرح، ورسم فراغ أبيض بلا خطوط داخله.
        block = document.createElement("div");
        block.className = "raad-aop" +
          (spec.kind === "draw" ? " raad-aop-draw" : (state.ruled ? " ruled" : ""));
        block.style.minHeight = (spec.lines * state.density) + "px";
        if (withControls) block.appendChild(ctlRow(item, group, branch));
        cell.appendChild(block);
      }
      block.setAttribute("dir", "rtl");
      if (!block.getAttribute("aria-label")) {
        block.setAttribute("aria-label", "مساحة جواب الطالب");
      }
      block.setAttribute("data-aop-kind", spec.kind);
      block.setAttribute("data-aop-lines", String(spec.lines));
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
    var h = 0, s = String(modelIndex(model)) + "|" + JSON.stringify(state);
    (model.groups || []).forEach(function (g) {
      (g.branches || []).forEach(function (b) {
        (b.items || []).forEach(function (it) { s += (it.q || "") + "" + (it.a || "") + ""; });
      });
    });
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return "s" + (h >>> 0).toString(36) + ":" + s.length;
  }
  function applyAll() {
    var sheets = document.querySelectorAll(".sheet-page");
    var printOrder = 0, total = 0;
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].closest(".raad-aop-preview")) continue;
      if (sheets[i].getAttribute("data-mode") !== "questions") { clearBlocks(sheets[i]); continue; }
      var model = modelForSheet(sheets[i], printOrder);
      var inPrint = !!sheets[i].closest(".print-root");
      if (inPrint) printOrder++;
      total += apply(sheets[i], model, !inPrint);
    }
    if (savedTitle === null) savedTitle = document.title;
    document.title = "أسئلة بالورقة";
    updatePageInfo();
    return total;
  }
  function clearAll() {
    var sheets = document.querySelectorAll(".sheet-page");
    for (var i = 0; i < sheets.length; i++) {
      if (!sheets[i].closest(".raad-aop-preview")) clearBlocks(sheets[i]);
    }
    restoreWrapHeight(previewSheet());
    if (savedTitle !== null) { document.title = savedTitle; savedTitle = null; }
  }
  function refresh() { if (on) applyAll(); syncPanel(); }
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
  // عدد الأوراق التقديري من ارتفاع الورقة المتوسعة (A4 بهامش 10مم
  // = نحو 1047px قابلة للطباعة عند 96dpi، والباقي يكمل بالورقة البعدها)
  function estPages() {
    var sheet = previewSheet();
    if (!sheet) return 0;
    var h = sheet.offsetHeight;
    if (!h) { // بلا تخطيط مقاس: تقدير من مجموع مساحات الجواب الفارغة
      h = 220;
      var blocks = sheet.querySelectorAll(".raad-aop");
      for (var i = 0; i < blocks.length; i++) h += parseInt(blocks[i].style.minHeight, 10) || 0;
    }
    return Math.max(1, Math.ceil(h / 1047));
  }

  // أسماء سجلّي قراءة فقط إن توفرت على نفس الجهاز/الأصل (RaadTeacher).
  function sijilliNames() {
    try {
      var raw = localStorage.getItem("sijilli-portable-v1");
      if (!raw) return null;
      var data = JSON.parse(raw);
      var draft = readDraft();
      var grade = Number(draft && draft.grade);
      var classes = (data && data.state && data.state.classes) || (data && data.classes) || data;
      if (!classes || typeof classes !== "object") return null;
      var GRADE_LEVELS = {
        1: "الأول متوسط",
        2: "الثاني متوسط",
        3: "الثالث متوسط",
        4: "الرابع العلمي",
        5: "الخامس العلمي",
        6: "السادس العلمي"
      };
      var GRADE_PATTERNS = {
        1: /الأول|اول/,
        2: /الثاني|ثاني/,
        3: /الثالث|ثالث/,
        4: /الرابع|رابع/,
        5: /الخامس|خامس/,
        6: /السادس|سادس/
      };
      var rows = (GRADE_LEVELS[grade] && classes[GRADE_LEVELS[grade]]) ||
        classes[grade] || classes[String(grade)] || null;
      if (!Array.isArray(rows) && GRADE_PATTERNS[grade]) {
        var re = GRADE_PATTERNS[grade];
        var keys = Object.keys(classes);
        for (var k = 0; k < keys.length; k++) {
          if (re.test(keys[k]) && Array.isArray(classes[keys[k]])) {
            rows = classes[keys[k]];
            break;
          }
        }
      }
      if (!Array.isArray(rows)) return null;
      var names = rows.map(function (r) {
        return String((r && (r.name || r.student || r[0])) || "").trim();
      }).filter(Boolean);
      return names.length ? names : null;
    } catch (e) { return null; }
  }
  function expandedClone(copyNo, studentName) {
    var sheet = previewSheet();
    if (!sheet) return null;
    var clone = sheet.cloneNode(true);
    clone.classList.add("pv-sheet");
    clone.style.height = "auto";
    clone.style.overflow = "visible";
    clone.style.width = "210mm";
    clone.style.maxWidth = "100%";
    clone.style.margin = "0 auto 14px";
    var ctls = clone.querySelectorAll(".raad-aop-ctl,.no-print");
    for (var i = 0; i < ctls.length; i++) ctls[i].remove();
    if (copyNo) {
      var head = document.createElement("div");
      head.className = "raad-aop-copy-head";
      head.innerHTML = "<span>الاسم: " + esc(studentName || "........................") +
        "</span><span>نسخة " + copyNo + "</span>";
      clone.insertBefore(head, clone.firstChild);
    }
    return clone;
  }
  function printClones(clones, title) {
    var old = document.querySelector(".raad-aop-print-overlay");
    if (old) old.remove();
    var overlay = document.createElement("div");
    overlay.className = "print-overlay raad-aop-print-overlay";
    overlay.setAttribute("dir", "rtl");
    clones.forEach(function (c, i) {
      if (i > 0) c.style.breakBefore = "page";
      overlay.appendChild(c);
    });
    document.body.appendChild(overlay);
    var prevTitle = document.title;
    if (title) document.title = title;
    var cleanup = function () {
      overlay.remove();
      document.title = prevTitle;
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    setTimeout(function () { window.print(); setTimeout(cleanup, 60000); }, 60);
  }
  function sheetText() {
    var model = activeModel();
    if (!model) return "";
    var lines = [];
    (model.groups || []).forEach(function (g, gi) {
      (g.branches || []).forEach(function (b) {
        if (state.left[branchKey(g, b)]) return;
        lines.push("س" + (gi + 1) + " " + (b.instruction || ""));
        (b.items || []).forEach(function (it, ii) {
          if (String(it.q || "").trim()) lines.push((ii + 1) + ") " + it.q);
        });
      });
    });
    return lines.join("\n");
  }
  function shareSheet() {
    var text = sheetText();
    var title = "أسئلة الأحياء — أسئلة بالورقة";
    if (navigator.share) {
      return navigator.share({ title: title, text: text }).then(function () {
        msg("تمت المشاركة ✓ (نص الأسئلة؛ للملف: تحميل PDF ثم إرفاقه)");
      }).catch(function () { msg("أُلغيت المشاركة"); });
    }
    var url = "https://wa.me/?text=" + encodeURIComponent(text);
    window.open(url, "_blank");
    msg("فتحت واتساب بنص الأسئلة؛ للملف: تحميل PDF ثم إرفاقه");
    return Promise.resolve();
  }
  function shuffleQuestions(restore) {
    var host = window.__raadExamDraft;
    var draft = readDraft();
    if (!host || !host.setDraft || !draft || !Array.isArray(draft.models)) {
      msg("الخلط غير متاح هنا", true); return;
    }
    var idx = draft.activeModel || 0;
    var model = draft.models[idx];
    if (!model || !Array.isArray(model.groups) || model.groups.length < 2) {
      msg("ولّد الأسئلة أولًا", true); return;
    }
    if (!originalOrder) originalOrder = model.groups.map(groupKey);
    var groups = model.groups.slice();
    if (restore) {
      groups.sort(function (a, b) {
        return originalOrder.indexOf(groupKey(a)) - originalOrder.indexOf(groupKey(b));
      });
    } else {
      for (var i = groups.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = groups[i]; groups[i] = groups[j]; groups[j] = t;
      }
    }
    var models = draft.models.slice();
    models[idx] = Object.assign({}, model, { groups: groups });
    host.setDraft(Object.assign({}, draft, { models: models }));
    msg(restore ? "رجع الترتيب الأصلي" : "خُلط ترتيب نفس الأسئلة");
    setTimeout(refresh, 250);
  }
  function savedSheets() {
    try { return JSON.parse(localStorage.getItem(LS_SAVED) || "{}"); } catch (e) { return {}; }
  }
  function saveNamed(name) {
    name = String(name || "").trim();
    if (!name) { msg("اكتب اسم الورقة أولًا", true); return false; }
    var draft = readDraft();
    if (!draft) { msg("لا ورقة لحفظها", true); return false; }
    var all = savedSheets();
    all[name] = { at: Date.now(), draft: draft, state: JSON.parse(JSON.stringify(state)), originalOrder: originalOrder };
    try {
      localStorage.setItem(LS_SAVED, JSON.stringify(all));
      var back = savedSheets()[name];
      if (!back || !back.draft) throw new Error("readback");
    } catch (e) { msg("فشل الحفظ: تخزين المتصفح محظور أو ممتلئ", true); return false; }
    msg("حُفظت «" + name + "» وتبقى بعد إغلاق الصفحة ✓");
    syncPanel();
    return true;
  }
  function restoreNamed(name) {
    var rec = savedSheets()[name];
    if (!rec) { msg("لا محفوظة بهذا الاسم", true); return false; }
    var host = window.__raadExamDraft;
    if (!host || !host.setDraft) { msg("الاسترجاع غير متاح هنا", true); return false; }
    state = Object.assign(state, rec.state || {});
    originalOrder = rec.originalOrder || null;
    persist();
    host.setDraft(rec.draft);
    if (!on) { on = true; setLabel(); }
    setTimeout(function () { refresh(); msg("استرجعت «" + name + "» بنفس المسافات ✓"); }, 250);
    return true;
  }
  function openPreview() {
    if (!on) { on = true; setLabel(); applyAll(); }
    var old = document.querySelector(".raad-aop-preview");
    if (old) old.remove();
    var pv = document.createElement("div");
    pv.className = "raad-aop-preview";
    pv.setAttribute("dir", "rtl");
    var bar = document.createElement("div");
    bar.className = "pv-bar";
    function pvBtn(label, fn) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.addEventListener("click", fn);
      bar.appendChild(b);
      return b;
    }
    pvBtn("طباعة ورقة الأسئلة", function () {
      var c = expandedClone(); if (c) printClones([c], "ورقة الأسئلة");
    });
    pvBtn("تحميل PDF", function () {
      var c = expandedClone(); if (c) printClones([c], "ورقة الأسئلة");
    });
    pvBtn("مشاركة", shareSheet);
    pvBtn("إغلاق ورجوع للتعديل", function () { pv.remove(); });
    pv.appendChild(bar);
    var clone = expandedClone();
    if (clone) pv.appendChild(clone);
    document.body.appendChild(pv);
    pv.scrollTop = 0;
  }

  var bar = null, btn = null, panel = null, msgEl = null, pageEl = null;
  var flashTimer = null, flashUntil = 0;
  function msg(text, bad) {
    if (!msgEl) return;
    msgEl.textContent = text || "";
    msgEl.className = "raad-aop-msg" + (bad ? " raad-aop-warn" : "");
  }
  function updatePageInfo() {
    if (!pageEl) return;
    var pages = estPages();
    var text = pages ? "الأوراق التقديرية: " + pages : "";
    if (state.pageLimit > 0 && pages > state.pageLimit) {
      var suggest = Math.max(0.4, Math.floor((state.pageLimit / pages) * state.spaceScale * 20) / 20);
      text += " — تجاوزت حد " + state.pageLimit + " أوراق. مسافة مقترحة: ×" + suggest.toFixed(2);
      pageEl.dataset.suggest = suggest;
    } else {
      delete pageEl.dataset.suggest;
    }
    pageEl.textContent = text;
    pageEl.className = "raad-aop-msg" + (state.pageLimit > 0 && pages > state.pageLimit ? " raad-aop-warn" : "");
    var applyBtn = panel && panel.querySelector("[data-aop-apply-suggest]");
    if (applyBtn) applyBtn.style.display = pageEl.dataset.suggest ? "" : "none";
  }
  function setLabel() {
    if (!btn || Date.now() < flashUntil) return;
    btn.textContent = on ? "إرجاع الورقة طبيعية" : "تحويل إلى أسئلة بالورقة";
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
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function pBtn(label, fn, pressed) {
    var b = el("button", "", label);
    b.type = "button";
    if (pressed !== undefined) b.setAttribute("aria-pressed", pressed ? "true" : "false");
    b.addEventListener("click", fn);
    return b;
  }
  function buildPanel() {
    panel = el("div", "raad-aop-panel no-print");
    panel.setAttribute("dir", "rtl");
    var r1 = el("div", "row");
    r1.appendChild(pBtn("معاينة قبل الطباعة أو المشاركة", openPreview));
    r1.appendChild(pBtn("طباعة ورقة الأسئلة", function () {
      var c = expandedClone(); if (c) printClones([c], "ورقة الأسئلة");
    }));
    r1.appendChild(pBtn("تحميل PDF", function () {
      var c = expandedClone(); if (c) printClones([c], "ورقة الأسئلة");
    }));
    r1.appendChild(pBtn("مشاركة", shareSheet));
    panel.appendChild(r1);

    var r2 = el("div", "row");
    r2.appendChild(el("span", "", "المساحات:"));
    r2.appendChild(pBtn("خطوط مسطرة", function () { state.ruled = true; persist(); refresh(); }, state.ruled));
    r2.appendChild(pBtn("فراغ أبيض", function () { state.ruled = false; persist(); refresh(); }, !state.ruled));
    [[32, "واسعة"], [26, "متوسطة"], [20, "كثيفة"]].forEach(function (d) {
      r2.appendChild(pBtn(d[1], function () { state.density = d[0]; persist(); refresh(); }, state.density === d[0]));
    });
    panel.appendChild(r2);

    var r3 = el("div", "row");
    r3.appendChild(el("span", "", "خط الورقة:"));
    [[1, "اعتيادي"], [1.12, "أكبر"], [1.25, "كبير"]].forEach(function (f) {
      r3.appendChild(pBtn(f[1], function () { state.fontScale = f[0]; persist(); refresh(); }, state.fontScale === f[0]));
    });
    r3.appendChild(pBtn("خلط ترتيب الأسئلة", function () { shuffleQuestions(false); }));
    r3.appendChild(pBtn("الترتيب الأصلي", function () { shuffleQuestions(true); }));
    panel.appendChild(r3);

    var r4 = el("div", "row");
    r4.appendChild(el("span", "", "حد الأوراق:"));
    var limitIn = el("input"); limitIn.type = "number"; limitIn.min = "0"; limitIn.max = "30";
    limitIn.value = state.pageLimit || ""; limitIn.placeholder = "بلا حد";
    limitIn.addEventListener("change", function () {
      state.pageLimit = Math.max(0, parseInt(limitIn.value, 10) || 0); persist(); updatePageInfo();
    });
    r4.appendChild(limitIn);
    var applySuggest = pBtn("تطبيق المسافة المقترحة", function () {
      var s = parseFloat(pageEl.dataset.suggest || "0");
      if (s > 0) { state.spaceScale = s; persist(); refresh(); msg("طُبقت مسافة ×" + s.toFixed(2)); }
    });
    applySuggest.setAttribute("data-aop-apply-suggest", "1");
    applySuggest.style.display = "none";
    r4.appendChild(applySuggest);
    r4.appendChild(pBtn("مسافة اعتيادية ×1", function () {
      state.spaceScale = 1; persist(); refresh();
    }));
    panel.appendChild(r4);
    pageEl = el("div", "raad-aop-msg");
    panel.appendChild(pageEl);

    var r5 = el("div", "row");
    r5.appendChild(el("span", "", "نسخ مرقمة:"));
    var copiesIn = el("input"); copiesIn.type = "number"; copiesIn.min = "1"; copiesIn.max = "200";
    copiesIn.value = state.copies;
    copiesIn.addEventListener("change", function () {
      state.copies = Math.max(1, Math.min(200, parseInt(copiesIn.value, 10) || 1)); persist();
    });
    r5.appendChild(copiesIn);
    r5.appendChild(pBtn("طباعة النسخ", function () {
      var names = sijilliNames();
      var clones = [];
      for (var i = 1; i <= state.copies; i++) {
        var c = expandedClone(i, names && names[i - 1]);
        if (c) clones.push(c);
      }
      if (clones.length) {
        printClones(clones, "نسخ مرقمة");
        msg(names ? "النسخ بأسماء سجلّي ✓" : "النسخ بخط اسم فارغ (أسماء سجلّي غير متوفرة هنا)");
      }
    }));
    panel.appendChild(r5);

    var r6 = el("div", "row");
    var nameIn = el("input"); nameIn.type = "text"; nameIn.placeholder = "اسم الورقة للحفظ";
    r6.appendChild(nameIn);
    r6.appendChild(pBtn("حفظ الورقة باسم", function () { saveNamed(nameIn.value); }));
    var sel = el("select");
    sel.setAttribute("data-aop-saved", "1");
    r6.appendChild(sel);
    r6.appendChild(pBtn("استرجاع", function () { if (sel.value) restoreNamed(sel.value); }));
    r6.appendChild(pBtn("حذف المحفوظة", function () {
      if (!sel.value) return;
      var all = savedSheets(); delete all[sel.value];
      try { localStorage.setItem(LS_SAVED, JSON.stringify(all)); } catch (e) {}
      msg("حُذفت «" + sel.value + "»"); syncPanel();
    }));
    panel.appendChild(r6);

    msgEl = el("div", "raad-aop-msg");
    panel.appendChild(msgEl);
    var hint = el("div", "", "مسافة كل سؤال وحده: زرا −/+ بجانبه على الورقة، وزر «ترك هذا الفرع» بجانبه أيضًا.");
    hint.style.cssText = "color:#555;font-size:13px";
    panel.appendChild(hint);
    return panel;
  }
  function syncPanel() {
    if (!panel) return;
    var sel = panel.querySelector("[data-aop-saved]");
    if (sel) {
      var names = Object.keys(savedSheets());
      var cur = sel.value;
      sel.innerHTML = "";
      var empty = el("option", "", names.length ? "أوراق محفوظة…" : "لا أوراق محفوظة");
      empty.value = "";
      sel.appendChild(empty);
      names.forEach(function (n) {
        var o = el("option", "", n); o.value = n; sel.appendChild(o);
      });
      sel.value = cur;
    }
    updatePageInfo();
  }
  function ensureBar() {
    var sheet = previewSheet();
    if (!sheet) return;
    if (bar && bar.isConnected && btn) { setLabel(); return; }
    bar = el("div", "raad-aop-bar no-print");
    bar.setAttribute("dir", "rtl");
    btn = el("button", "");
    btn.type = "button";
    btn.addEventListener("click", onClick);
    bar.appendChild(btn);
    var more = el("button", "raad-aop-ghost", "المزيد: طباعة ونسخ وحفظ");
    more.type = "button";
    more.addEventListener("click", function () {
      if (!on) { onClick(); if (!on) return; }
      panel.classList.toggle("open");
      syncPanel();
    });
    bar.appendChild(more);
    bar.appendChild(buildPanel());
    setLabel();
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
    if (sheet.getAttribute("data-mode") !== "questions") {
      if (sheet.querySelector(".raad-aop")) clearBlocks(sheet);
      return;
    }
    var expected = filledCount();
    var present = sheet.querySelectorAll(".raad-aop").length;
    var leftCount = Object.keys(state.left).length;
    if (expected > 0 && (present === 0 && leftCount === 0 || sheet.getAttribute("data-raad-aop-sig") !== signature())) applyAll();
    else if (present > 0) adjustWrapHeight(sheet);
  }
  var timer = null;
  var observer = new MutationObserver(function () {
    clearTimeout(timer);
    timer = setTimeout(ensure, 150);
  });
  window.addEventListener("beforeprint", function () { if (on) applyAll(); });
  // خطاف فحص داخلي (لا واجهة): يتيح التحقق الآلي من كل ميزة.
  window.__raadAopTest = {
    state: function () { return state; },
    isOn: function () { return on; },
    toggle: onClick,
    refresh: refresh,
    estPages: estPages,
    shuffle: shuffleQuestions,
    saveNamed: saveNamed,
    restoreNamed: restoreNamed,
    openPreview: openPreview,
    shareSheet: shareSheet,
    sijilliNames: sijilliNames,
    sheetText: sheetText,
    kindOf: kindOf,
    spaceSpec: spaceSpec
  };
  function start() {
    if (!document.body) { setTimeout(start, 100); return; }
    observer.observe(document.body, { childList: true, subtree: true });
    ensure();
  }
  start();
})();
