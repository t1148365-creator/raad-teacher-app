/* RaadTeacher generator: «ورقة أسئلة وجواب بنفس الورقة» (1.3.13).
   وضع داخل المولّد نفسه لا برنامج منفصل: الأسئلة من امتحان المولّد الحالي
   (window.__raadExamDraft) بمراحل توليده نفسها، والبدائل من بنكه الكامل،
   والترويسة من إعداداته. الجديد فقط: مجال جواب الطالب حسب طول الحل،
   نموذجان مخلوطان ونموذج تصحيح، معاينة وطباعة الكل سوه.
   حساب المسافة والخلط وتوزيع الأوراق بلغة Blood (wasm صغير يُحمَّل عند
   أول فتح فقط حتى يبقى فتح المولّد خفيفًا)، وبديل JS مطابق تلقائيًا إن
   فشل تحميل wasm فلا يتعطل المولّد أبدًا. لا بيانات طلاب أو مفاتيح. */
(function () {
  "use strict";
  if (window.__raadAnswerSheet) return;
  window.__raadAnswerSheet = true;

  var WASM_B64 = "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AkACQCAAQgFZDQBCACEBDAELAkAgAEL//////////z9YDQBBy83zE0EHEImAgIAAAAsgAUIAUyAAQgGGIgAgAXwiAyAAU0cNAiABQoCAgICAgICAwABaDQMgAyABQgGGfyEBCyABIAIgASACVRshAgsgAg8LQcvN8xNBBhCJgICAAAALQcvN8xNBCxCJgICAAAALYgACQCABQgFZDQBCAA8LIAFClfip+pe33puef34gAIVClfip+pe33puef3wiAEIeiCAAhUK5y5Pn0e2RrL9/fiIAQhuIIACFQuujxJmxt5LolH9+IgBCH4ggAIUgAUIBfIILmAICAX8BfiOAgICAAEEwayIDJICAgIAAQgAhBAJAAkACQAJAAkAgAEIBUw0AIAFCAVMNACACQgFTDQAgA0EgaiAAIABCP4dCPUIAEIeAgIAAIAMpAyggAykDICIAQj+HIgRSDQQgA0EQaiAAIAQgASABQj+HEIeAgIAAIAMpAxggAykDECIAQj+HUg0BIAMgACAAQj+HIAIgAkI/hxCHgICAACADKQMIIAMpAwAiAEI/h1INAiAAQsCWsQJ8IgEgAFMNAyABQoCt4gR/IQQLIANBMGokgICAgAAgBA8LQfaLjgtBDxCJgICAAAALQfaLjgtBDhCJgICAAAALQfaLjgtBFhCJgICAAAALQfaLjgtBEBCJgICAAAALCx0BAEGAgMAACxQ8c3RkLnJ0PgAAAAD0////AAAAAA==";
  // JS fallback matching the exported Blood functions in main.blood.
// Accepts plain JS numbers (not BigInt) and returns plain JS numbers.
// shuffle_pick uses 64-bit BigInt internally to match Blood's @overflow(wrap) mix64 exactly.

const BLOOD_FALLBACK = (() => {
  const MASK64 = 0xFFFFFFFFFFFFFFFFn;
  const MIX_C1 = 0x9E3779B97F4A7C15n;
  const MIX_C2 = 0xBF58476D1CE4E5B9n;
  const MIX_C3 = 0x94D049BB133111EBn;

  function toInt(x) {
    return Math.trunc(x) || 0;
  }

  function clamp(x, lo, hi) {
    return x < lo ? lo : (x > hi ? hi : x);
  }

  function ceil_div(a, b) {
    if (a <= 0) return 0;
    return Math.trunc((a + b - 1) / b) || 0;
  }

  function round_div_pos(num, den) {
    if (num <= 0) return 0;
    return Math.trunc((2 * num + den) / (2 * den)) || 0;
  }

  function mix64(seed, idx) {
    let x = (seed ^ ((idx * MIX_C1) & MASK64)) & MASK64;
    x = (x + MIX_C1) & MASK64;
    x = ((x ^ (x >> 30n)) * MIX_C2) & MASK64;
    x = ((x ^ (x >> 27n)) * MIX_C3) & MASK64;
    return (x ^ (x >> 31n)) & MASK64;
  }

  function base_lines(ans_len, ty, enum_n, cmp_rows, draw_n) {
    ans_len = toInt(ans_len);
    ty = toInt(ty);
    enum_n = toInt(enum_n);
    cmp_rows = toInt(cmp_rows);
    draw_n = toInt(draw_n);

    if (ty === 1) {
      return draw_n;
    } else if (ty === 2) {
      return 1;
    } else {
      let lines = ceil_div(ans_len, 98);
      if (ty === 3) {
        lines = Math.max(lines, enum_n);
      }
      if (cmp_rows > 0) {
        lines = Math.max(lines, cmp_rows * 2);
      }
      return clamp(lines, 2, 20);
    }
  }

  function enum_clamp(parts) {
    return clamp(toInt(parts), 3, 10);
  }

  function draw_auto(labels) {
    labels = toInt(labels);
    if (labels >= 5) return 11;
    if (labels >= 3) return 8;
    return 6;
  }

  function draw_size(code) {
    code = toInt(code);
    if (code === 1) return 6;
    if (code === 2) return 8;
    if (code === 3) return 11;
    return 8;
  }

  function space_mm(lines, mult_milli, manual_milli) {
    lines = toInt(lines);
    mult_milli = toInt(mult_milli);
    manual_milli = toInt(manual_milli);
    if (lines <= 0 || mult_milli <= 0 || manual_milli <= 0) {
      return 0;
    }
    const num = lines * 61 * mult_milli * manual_milli;
    if (num <= Number.MAX_SAFE_INTEGER - 5_000_000) {
      return Math.trunc((num + 5_000_000) / 10_000_000) || 0;
    }
    const bnum = BigInt(lines) * 61n * BigInt(mult_milli) * BigInt(manual_milli);
    return Number((bnum + 5_000_000n) / 10_000_000n);
  }

  function row_mm(space, n, min_mm) {
    space = toInt(space);
    n = toInt(n);
    min_mm = toInt(min_mm);
    if (n <= 0) return min_mm;
    return Math.max(min_mm, round_div_pos(space, n));
  }

  function content_mm(mode_sol, cmp_rows, ans_len, space, enum_n) {
    mode_sol = toInt(mode_sol);
    cmp_rows = toInt(cmp_rows);
    ans_len = toInt(ans_len);
    space = toInt(space);
    enum_n = toInt(enum_n);

    if (mode_sol === 1) {
      if (cmp_rows > 0) {
        return 8 + cmp_rows * 12;
      }
      return ceil_div(ans_len, 98) * 7 + 12;
    } else if (cmp_rows > 0) {
      return 8 + cmp_rows * row_mm(space, cmp_rows, 9);
    } else if (enum_n > 0) {
      return enum_n * row_mm(space, enum_n, 7);
    } else {
      return space;
    }
  }

  function old_height_x10(q_len, lines) {
    q_len = toInt(q_len);
    lines = toInt(lines);
    return (ceil_div(q_len, 95) * 8 + 16) * 10 + lines * 72;
  }

  function q_height_mm(q_len, content) {
    q_len = toInt(q_len);
    content = toInt(content);
    return ceil_div(q_len, 105) * 7 + 5 + content + 4;
  }

  function is_short(mode_sol, cmp_rows, ty, space, q_len) {
    mode_sol = toInt(mode_sol);
    cmp_rows = toInt(cmp_rows);
    ty = toInt(ty);
    space = toInt(space);
    q_len = toInt(q_len);
    if (
      mode_sol !== 1 &&
      cmp_rows <= 0 &&
      ty !== 3 &&
      ty !== 1 &&
      space <= 26 &&
      q_len <= 110
    ) {
      return 1;
    }
    return 0;
  }

  function grade_at(i, n, total) {
    i = toInt(i);
    n = toInt(n);
    total = toInt(total);
    if (n <= 0) return 0;
    const base = Math.trunc(total / n) || 0;
    const rem = total - base * n;
    return i < rem ? base + 1 : base;
  }

  function paginate_step(used, h, page_has_content) {
    used = toInt(used);
    h = toInt(h);
    page_has_content = toInt(page_has_content);
    if (used + h > 270 && page_has_content === 1) {
      return -(8 + h) || 0;
    }
    return (used + h) || 0;
  }

  function shuffle_pick(seed, i) {
    seed = toInt(seed);
    i = toInt(i);
    if (i <= 0) return 0;
    const s = BigInt(seed) & MASK64;
    const idx = BigInt(i) & MASK64;
    const h = mix64(s, idx);
    const span = idx + 1n;
    return Number(h % span);
  }

  function old_lines(ty, ans_len) {
    ty = toInt(ty);
    ans_len = toInt(ans_len);
    if (ty === 1) return 12;
    if (ty === 2) return 2;
    return clamp(ceil_div(ans_len, 85) + 1, 3, 26);
  }

  return {
    base_lines,
    enum_clamp,
    draw_auto,
    draw_size,
    space_mm,
    content_mm,
    row_mm,
    old_height_x10,
    q_height_mm,
    is_short,
    grade_at,
    paginate_step,
    shuffle_pick,
    old_lines,
  };
})();


  var B = null, engine = "";
  function wrapWasm(exports) {
    var out = {};
    Object.keys(exports).forEach(function (k) {
      if (typeof exports[k] === "function") {
        out[k] = function () {
          var args = Array.prototype.map.call(arguments, function (x) { return BigInt(Math.round(x)); });
          return Number(exports[k].apply(null, args));
        };
      }
    });
    return out;
  }
  function bloodReady() {
    if (B) return Promise.resolve(B);
    try {
      var bytes = Uint8Array.from(atob(WASM_B64), function (c) { return c.charCodeAt(0); });
      return WebAssembly.instantiate(bytes, {}).then(function (r) {
        B = wrapWasm(r.instance.exports); engine = "Blood/WebAssembly"; return B;
      }).catch(function () {
        B = BLOOD_FALLBACK; engine = "بديل JS (تعذّر تحميل Blood)"; return B;
      });
    } catch (e) {
      B = BLOOD_FALLBACK; engine = "بديل JS (تعذّر تحميل Blood)";
      return Promise.resolve(B);
    }
  }

  var GRADE_LABEL = {1:"الأول متوسط",2:"الثاني متوسط",3:"الثالث متوسط",4:"الرابع العلمي",5:"الخامس العلمي",6:"السادس العلمي"};
  var QS = [], draft = null, examGrade = 6, genNote = "";
  var mode = "student", copiesOrders = [], selectedCopy = 0, previewAll = false;
  var manual = {}, selectedForReplace = new Set();
  var printQueue = [], printFrame = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function bankQuestions() {
    var b = window.__BIOLOGY_STANDALONE__;
    return (b && Array.isArray(b.questions)) ? b.questions : [];
  }
  function readDraft() {
    if (window.__raadExamDraft && window.__raadExamDraft.draft) return window.__raadExamDraft.draft;
    try {
      var raw = localStorage.getItem("biology-exam-draft-v1");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return null;
  }
  /* أسئلة الامتحان الحالي بالمولّد نفسه: نموذجه النشط، نقاطه بدرجاتها.
     لا توليد مكرر هنا؛ مراحل المولّد (مرحلة/فصل/عزل موضوع/حتى موضوع/
     كوز/شهري/عدد/درجات) هي التي صنعت هذه الأسئلة. */
  function loadExam() {
    draft = readDraft();
    QS = [];
    if (!draft || !Array.isArray(draft.models) || !draft.models.length) return;
    examGrade = draft.grade || 6;
    var model = draft.models[draft.activeModel || 0] || draft.models[0];
    var bank = bankQuestions(), byId = {};
    bank.forEach(function (q) { byId[q.id] = q; });
    (model.groups || []).forEach(function (g, gi) {
      var flat = [];
      if (Array.isArray(g.branches) && g.branches.length) {
        g.branches.forEach(function (b, bi) {
          (b.items || []).forEach(function (it, ii) { flat.push({ it: it, bi: bi, ii: ii }); });
        });
      } else {
        (g.items || []).forEach(function (it, ii) { flat.push({ it: it, bi: -1, ii: ii }); });
      }
      flat.forEach(function (entry, fi) {
        var it = entry.it, ii = entry.ii;
        var bq = byId[it.bankId] || {};
        QS.push({
          q: it.q || "", a: it.a || "", ty: it.type || bq.type || "",
          c: it.chapter || bq.chapter || "", t: bq.topic || "",
          g: examGrade, grade: (it.marks != null ? it.marks : 0),
          bankId: it.bankId, gi: gi, bi: entry.bi, ii: ii, fi: fi, cmp: parseCmp(it)
        });
      });
    });
  }
  /* جدول المقارنة تلقائيًا من صيغة الحل «طرف: نقاط، نقاط. طرف: نقاط» */
  function parseCmp(it) {
    if (!it || (it.type !== "قارن" && !/^قارن/.test(it.q || ""))) return null;
    var a = String(it.a || "");
    var m = a.match(/^([^:：]{2,40})[:：]\s*([\s\S]+?)\.\s*([^:：]{2,40})[:：]\s*([\s\S]+)$/);
    if (!m) return null;
    var left = m[2].split("،").map(function (s) { return s.trim(); }).filter(Boolean);
    var right = m[4].replace(/\.\s*$/, "").split("،").map(function (s) { return s.trim(); }).filter(Boolean);
    if (left.length < 2 || right.length < 2) return null;
    var rows = [];
    for (var k = 0; k < Math.max(left.length, right.length); k++) {
      rows.push([String(k + 1), left[k] || "", right[k] || ""]);
    }
    return { cols: ["وجه المقارنة", m[1].trim(), m[3].trim()], rows: rows };
  }

  function tyCode(q) { return q.ty === "رسم" ? 1 : (q.ty === "فراغ" || q.ty === "مجموعة كروموسومية") ? 2 : q.ty === "عدد" ? 3 : 0; }
  function cmpRows(q) { return q.cmp ? q.cmp.rows.length : 0; }
  function shuffledIdx(n) {
    var a = Array.from({length: n}, function (_, i) { return i; });
    var seed = Math.floor(Math.random() * 1e9) + 1;
    for (var i = a.length - 1; i > 0; i--) {
      var j = B.shuffle_pick(seed, i);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function sameOrder(a, b) { return a.length === b.length && a.every(function (v, i) { return v === b[i]; }); }
  function regenerateCopies() {
    copiesOrders = [];
    var guard = 0;
    while (copiesOrders.length < 2 && guard++ < 500) {
      var cand = shuffledIdx(QS.length);
      if (copiesOrders.some(function (c) { return sameOrder(c, cand); })) continue;
      copiesOrders.push(cand);
    }
    selectedCopy = 0;
  }
  function currentOrder() {
    if (mode === "sol") return QS.map(function (_, i) { return i; });
    return copiesOrders[selectedCopy] || QS.map(function (_, i) { return i; });
  }
  function copyLabel() { return mode === "sol" ? "نموذج التصحيح — حل كامل" : "نموذج " + (selectedCopy + 1); }
  function positionBadge(i) {
    if (mode !== "sol" || copiesOrders.length < 2) return "";
    return '<span class="ras-grade">نموذج 1: س' + (copiesOrders[0].indexOf(i) + 1) +
           " · نموذج 2: س" + (copiesOrders[1].indexOf(i) + 1) + "</span>";
  }
  function drawLines(q) {
    var sel = $("rasDrawSize").value;
    if (sel !== "auto") return B.draw_size({small:1, medium:2, large:3}[sel] || 0);
    var labels = q.a.split("،").filter(function (s) { return s.trim().length > 1; }).length;
    return B.draw_auto(labels);
  }
  function enumItems(q) {
    var parts = q.a.split(/[،؛\n]/).filter(function (s) { return s.trim().length > 2; });
    return B.enum_clamp(parts.length);
  }
  function baseLines(q) { return B.base_lines(q.a.length, tyCode(q), enumItems(q), cmpRows(q), drawLines(q)); }
  function spaceMM(q, i, mult) { return B.space_mm(baseLines(q), mult * 1000, (manual[i] || 1) * 1000); }
  function contentMM(q, i, mult) {
    return B.content_mm(mode === "sol" ? 1 : 0, cmpRows(q), q.a.length, spaceMM(q, i, mult), q.ty === "عدد" ? enumItems(q) : 0);
  }
  function qHeightMM(q, i, mult) { return B.q_height_mm(q.q.length, contentMM(q, i, mult)); }
  function isShortQ(q, i, mult) {
    return B.is_short(mode === "sol" ? 1 : 0, cmpRows(q), tyCode(q), spaceMM(q, i, mult), q.q.length) === 1;
  }
  function headerHTML(total) {
    var grade = GRADE_LABEL[examGrade] || "";
    var sec = $("rasSection").value.trim() || "......";
    var d = $("rasDate").value || "";
    var dateStr = d ? d.split("-").reverse().join("/") : "..../..../........";
    var school = draft && draft.school ? draft.school.trim() : "";
    var title = draft && draft.title ? draft.title : ("أحياء " + grade);
    return '<div class="ras-phead"><div class="ras-t">' + esc(title) + " — " + copyLabel() +
      (mode === "student" ? " — ورقة أسئلة بمجال جواب" : "") + "</div>" +
      '<div class="ras-s">' +
      (school ? "<span>" + esc(school) + "</span>" : "") +
      "<span>الاسم: ............................</span><span>الصف: " + grade + "</span>" +
      "<span>الشعبة: " + esc(sec) + "</span><span>التاريخ: " + esc(dateStr) + "</span>" +
      (draft && draft.yearLabel ? "<span>" + esc(draft.yearLabel) + "</span>" : "") +
      "<span>الدرجة الكلية: " + total + "</span></div></div>";
  }
  function adjustHTML(i) {
    var sel = '<label class="ras-selbox"><input type="checkbox" data-ras-sel="' + i + '"' +
      (selectedForReplace.has(i) ? " checked" : "") + "> تحديد للاستبدال</label>";
    if (mode !== "student") return '<div class="ras-adjust">' + sel + "</div>";
    var f = manual[i] || 1;
    return '<div class="ras-adjust">' + sel + " مسافة هذا السؤال:" +
      '<button class="ras-alt" data-ras-adj="-0.25" data-i="' + i + '">−</button>' +
      "<span>×" + f.toFixed(2) + "</span>" +
      '<button class="ras-alt" data-ras-adj="0.25" data-i="' + i + '">+</button>' +
      (f !== 1 ? '<button class="ras-alt" data-ras-adj="reset" data-i="' + i + '">إرجاع</button>' : "") + "</div>";
  }
  function cmpTable(q, i, mult) {
    var rowMM = mode === "sol" ? 12 : B.row_mm(spaceMM(q, i, mult), q.cmp.rows.length, 9);
    var head = "<tr>" + q.cmp.cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr>";
    var body = q.cmp.rows.map(function (r) {
      return "<tr>" + r.map(function (cell, k) {
        return k === 0
          ? '<td class="ras-rowlab" style="height:' + rowMM + 'mm">' + esc(cell) + "</td>"
          : '<td style="height:' + rowMM + 'mm">' + (mode === "sol" ? esc(cell) : "") + "</td>";
      }).join("") + "</tr>";
    }).join("");
    return '<table class="ras-cmp">' + head + body + "</table>";
  }
  function qHTML(q, i, num, mult, ruled) {
    var head = '<div class="ras-qhead" data-ras-replace="' + i + '" title="اضغط لاختيار سؤال بديل جاهز">' +
      '<span class="ras-qnum">س' + num + '</span><span class="ras-qtext">' + esc(q.q) + "</span>" +
      '<span class="ras-qmeta">' + esc(q.ty) + (q.c ? " · " + esc(q.c) : "") + "</span>" +
      '<span class="ras-grade">' + esc(q.grade) + " درجات</span>" + positionBadge(i) + "</div>";
    if (mode === "sol") {
      var body = q.cmp ? cmpTable(q, i, mult) : '<div class="ras-ans">' + esc(q.a) + "</div>";
      return '<div class="ras-q">' + head + body +
        '<div class="ras-calc">حساب مجال الطالب: جواب نموذجي ' + q.a.length + " حرفًا ← " +
        baseLines(q) + " سطرًا ← " + spaceMM(q, i, mult) + "مم عند ×" + mult.toFixed(1) +
        (manual[i] ? " وتعديل يدوي ×" + manual[i].toFixed(2) : "") + "</div></div>";
    }
    if (q.cmp) return '<div class="ras-q">' + head + cmpTable(q, i, mult) + adjustHTML(i) + "</div>";
    if (q.ty === "عدد") {
      var n = enumItems(q), rowMM = B.row_mm(spaceMM(q, i, mult), n, 7);
      var rows = "";
      for (var k = 0; k < n; k++) {
        rows += '<div class="ras-enumrow" style="height:' + rowMM + 'mm"><span class="ras-enumn">' +
          (k + 1) + '-</span><span class="ras-enumline"></span></div>';
      }
      return '<div class="ras-q">' + head + '<div class="ras-enum">' + rows + "</div>" + adjustHTML(i) + "</div>";
    }
    var cls = q.ty === "رسم" ? "ras-space ras-draw" : "ras-space" + (ruled ? " ras-ruled" : "");
    var hint = q.ty === "رسم" ? "مجال الرسم والتأشير" : "اكتب جوابك هنا";
    return '<div class="ras-q">' + head + '<div class="' + cls + '" style="height:' + spaceMM(q, i, mult) +
      'mm;--ras-rule:' + $("rasDensity").value + 'px"><span class="ras-hint">' + hint + "</span></div>" +
      adjustHTML(i) + "</div>";
  }
  function pagesHTMLFor(m, copy, mult, ruled, total) {
    var saveMode = mode, saveCopy = selectedCopy;
    mode = m; selectedCopy = copy;
    var ord = currentOrder(), blocks = [];
    for (var k = 0; k < ord.length; k++) {
      var i = ord[k], j = ord[k + 1];
      if (j !== undefined && isShortQ(QS[i], i, mult) && isShortQ(QS[j], j, mult)) { blocks.push([i, j]); k++; }
      else blocks.push([i]);
    }
    var pages = [[]], used = 20;
    blocks.forEach(function (block) {
      var h = Math.max.apply(null, block.map(function (x) { return qHeightMM(QS[x], x, mult); }));
      var step = B.paginate_step(used, h, pages[pages.length - 1].length ? 1 : 0);
      if (step < 0) { pages.push([]); used = -step; } else used = step;
      pages[pages.length - 1].push(block);
    });
    var extra = $("rasExtraPage").checked && mode === "student";
    var pageCount = pages.length + (extra ? 1 : 0);
    var html = pages.map(function (idxs, p) {
      return '<div class="ras-page-scale"><div class="ras-page' + (mode === "sol" ? " ras-sol" : "") + '">' +
        headerHTML(total) +
        idxs.map(function (block) {
          return block.length === 2
            ? '<div class="ras-qpair">' + block.map(function (x) { return qHTML(QS[x], x, ord.indexOf(x) + 1, mult, ruled); }).join("") + "</div>"
            : qHTML(QS[block[0]], block[0], ord.indexOf(block[0]) + 1, mult, ruled);
        }).join("") +
        '<div class="ras-pfoot">صفحة ' + (p + 1) + " من " + pageCount + " — " + copyLabel() + "</div></div></div>";
    }).join("");
    if (extra) {
      html += '<div class="ras-page-scale"><div class="ras-page">' + headerHTML(total) +
        '<div class="ras-blanktitle">ورقة إضافية — أكمل جوابك هنا مع كتابة رقم السؤال</div>' +
        '<div class="ras-space' + (ruled ? " ras-ruled" : "") + '" style="height:205mm;--ras-rule:' +
        $("rasDensity").value + 'px"></div>' +
        '<div class="ras-pfoot">صفحة ' + pageCount + " من " + pageCount + " — " + copyLabel() + "</div></div></div>";
    }
    var label = copyLabel();
    mode = saveMode; selectedCopy = saveCopy;
    return { html: html, pageCount: pageCount, label: label };
  }
  function oldLayoutPages() {
    var pages = 1, used = 26;
    QS.forEach(function (q) {
      var lines = B.old_lines(tyCode(q), q.a.length);
      var h = B.old_height_x10(q.q.length, lines) / 10;
      if (used + h > 252) { pages++; used = 12; }
      used += h;
    });
    return pages;
  }
  function totalGrade() { return (draft && +draft.totalMarks) || QS.reduce(function (s, q) { return s + (+q.grade || 0); }, 0); }
  function render() {
    if (!B) return;
    var mult = parseFloat($("rasMult").value);
    $("rasMultVal").textContent = "×" + mult.toFixed(1);
    var ruled = $("rasRuled").checked, total = totalGrade();
    $("rasOverlay").classList.toggle("ras-preview", previewAll);
    $("rasPreviewBtn").textContent = previewAll ? "رجوع" : "معاينة";
    $("rasPreviewBtn").className = previewAll ? "ras-on" : "ras-alt";
    if (!QS.length) {
      $("rasSummary").textContent = "لا أسئلة بالامتحان الحالي بعد. ولّد امتحانًا بمراحل المولّد أولًا (مرحلة/فصل/عزل موضوع/حتى موضوع/كوز/شهري)، ثم افتح هذه الورقة فتقرأ أسئلته نفسها بمجال جواب للطالب.";
      $("rasPages").innerHTML = '<div class="ras-empty"><b>لا أسئلة بعد</b><span>ولّد امتحانًا بمراحل المولّد أولًا، ثم افتح هذه الورقة.</span><button id="rasEmptyClose" class="ras-alt">رجوع للمولّد</button></div>';
      $("rasEmptyClose").onclick = function () { $("rasOverlay").classList.remove("ras-open"); };
      return;
    }
    if (previewAll) {
      var parts = [pagesHTMLFor("student", 0, mult, ruled, total),
                   pagesHTMLFor("student", 1, mult, ruled, total),
                   pagesHTMLFor("sol", 0, mult, ruled, total)];
      var allPages = parts.reduce(function (s, x) { return s + x.pageCount; }, 0);
      $("rasSummary").textContent = "معاينة قبل الطبع: النموذجان المخلوطان ونموذج التصحيح بالحل الكامل كما ستطبع بالضبط، " +
        allPages + " ورقة A4 متتالية. «طباعة الكل سوه» تطبعها بتسلسل واحد، و«رجوع للتعديل» يعيدك للتحكم.";
      $("rasPages").innerHTML = parts.map(function (x) {
        return '<div class="ras-preview-title">' + x.label + " — " + x.pageCount + " ورقة</div>" + x.html;
      }).join("");
      fitPages(); return;
    }
    var part = pagesHTMLFor(mode, selectedCopy, mult, ruled, total);
    $("rasSummary").textContent = copyLabel() + " · " + QS.length + " سؤالًا · الدرجة " + total +
      " · " + part.pageCount + " ورقة A4 · مسافة ×" + mult.toFixed(1) + (genNote ? " · " + genNote : "");
    $("rasPages").innerHTML = part.html;
    fitPages();
  }
  function fitPages() {
    var box = $("rasPages"); if (!box) return;
    var avail = box.clientWidth - 16;
    box.querySelectorAll(".ras-page-scale").forEach(function (wrap) {
      var page = wrap.firstElementChild; if (!page) return;
      page.style.transform = "none";
      var pw = page.offsetWidth, ph = page.offsetHeight;
      var s = Math.min(1, avail / pw);
      wrap.style.width = (pw * s) + "px";
      wrap.style.height = (ph * s) + "px";
      page.style.transform = s < 1 ? ("scale(" + s + ")") : "none";
    });
  }
  var fitTimer = null;
  window.addEventListener("resize", function () { clearTimeout(fitTimer); fitTimer = setTimeout(fitPages, 80); });
  window.addEventListener("orientationchange", function () { setTimeout(fitPages, 120); });

  /* استبدال سؤال بالضغط عليه: بدائل من بنك المولّد الكامل، والبديل يُكتب
     بمسودة الامتحان نفسها فيبقى المولّد مصدر الحقيقة الواحد. */
  function alternativesFor(i) {
    /* بدائل من نفس النمط فقط ومن الفصول الداخلة المختارة بالتوليد البسيط */
    var cur = QS[i], inExam = new Set(QS.map(function (q) { return q.q; }));
    var included = null;
    try {
      var sel = JSON.parse(localStorage.getItem("raad-simple-gen-v1") || "null");
      if (sel && sel.grade === cur.g && Array.isArray(sel.chapters) && sel.chapters.length)
        included = sel.chapters;
    } catch (e) {}
    var same = bankQuestions().filter(function (q) {
      return !q.excluded && !q.needsAnswer && String(q.a || '').trim() &&
        q.grade === cur.g && q.type === cur.ty && !inExam.has(q.q) &&
        (included ? included.indexOf(q.chapter) >= 0 : q.chapter === cur.c);
    });
    for (var k = same.length - 1; k > 0; k--) {
      var j = Math.floor(Math.random() * (k + 1)), t = same[k]; same[k] = same[j]; same[j] = t;
    }
    return { same: same, sameChapter: [], sameGrade: [] };
  }
  function writeReplacement(copy, cur, alt) {
    var model = copy.models[copy.activeModel || 0] || copy.models[0];
    var g = model.groups[cur.gi]; if (!g) return;
    function put(it) {
      if (!it) return;
      it.bankId = alt.id; it.q = alt.q; it.a = alt.a; it.type = alt.type;
      it.chapter = alt.chapter; it.image = alt.image || ""; it.imageUrl = alt.imageUrl || "";
      it.drawingNote = alt.drawingNote || ""; it.sourceNote = "";
    }
    if (cur.bi >= 0 && Array.isArray(g.branches) && g.branches[cur.bi]) put(g.branches[cur.bi].items[cur.ii]);
    if (Array.isArray(g.items)) put(g.items[cur.fi]);
  }
  function applyReplacement(i, alt, batchCopy) {
    var cur = QS[i];
    if (window.__raadExamDraft && window.__raadExamDraft.setDraft) {
      var copy = batchCopy || JSON.parse(JSON.stringify(window.__raadExamDraft.draft || draft));
      writeReplacement(copy, cur, alt);
      if (!batchCopy) { window.__raadExamDraft.setDraft(copy); draft = copy; }
    }
    QS[i] = { q: alt.q, a: alt.a, ty: alt.type, c: alt.chapter, t: alt.topic || "", g: cur.g,
              grade: cur.grade, bankId: alt.id, gi: cur.gi, bi: cur.bi, ii: cur.ii, fi: cur.fi,
              cmp: parseCmp({ type: alt.type, q: alt.q, a: alt.a }) };
    delete manual[i]; selectedForReplace.delete(i); updateReplaceBtn();
  }
  function openAlternatives(i) {
    var cur = QS[i], alts = alternativesFor(i);
    var list = (alts.same.length ? alts.same : (alts.sameChapter.length ? alts.sameChapter : alts.sameGrade)).slice(0, 15);
    var scope = "نفس النمط فقط ومن الفصول الداخلة المختارة";
    $("rasAltBox").innerHTML = "<h2>استبدال السؤال: " + esc(cur.q) + "</h2>" +
      '<div class="ras-note">بدائل جاهزة — ' + scope + ". البديل يحل محله بنفس الموضع والدرجة بالمولّد والنموذجين المخلوطين ونموذج التصحيح، ومسافة جوابه تُحسب من حله.</div>" +
      (list.length ? list.map(function (q, k) {
        return '<button class="ras-altitem" data-ras-alt="' + k + '">' + esc(q.q) +
          "<small>" + esc(q.type) + " · " + esc(q.chapter) + (q.topic ? " · " + esc(q.topic) : "") + "</small></button>";
      }).join("") : "<p>لا بديل بنفس النمط بالفصول الداخلة — وسّع الفصول من «توليد بسيط».</p>") +
      '<button class="ras-alt" id="rasAltClose" style="margin-top:12px">إلغاء</button>';
    $("rasAltModal").classList.add("ras-open");
    $("rasAltClose").onclick = function () { $("rasAltModal").classList.remove("ras-open"); };
    $("rasAltBox").querySelectorAll("[data-ras-alt]").forEach(function (b) {
      b.onclick = function () {
        applyReplacement(i, list[+b.dataset.rasAlt]);
        $("rasAltModal").classList.remove("ras-open"); render();
      };
    });
  }
  function updateReplaceBtn() {
    $("rasReplaceSelected").textContent = "استبدال الأسئلة المحددة" + (selectedForReplace.size ? " (" + selectedForReplace.size + ")" : "");
  }

  /* طباعة الورقة وحدها بإطار مخفي، لا صفحة المولّد كلها */
  function sheetDocument(parts) {
    var mult = parseFloat($("rasMult").value), ruled = $("rasRuled").checked, total = totalGrade();
    var html = parts.map(function (p) { return pagesHTMLFor(p.mode, p.copy, mult, ruled, total).html; }).join("");
    return "<!DOCTYPE html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\">" +
      "<title>ورقة أسئلة أحياء — " + (GRADE_LABEL[examGrade] || "") + "</title><style>" + SHEET_CSS +
      "body{margin:0;background:#fff}.ras-pages{padding:0;gap:0;overflow:visible}" +
      ".ras-adjust,.ras-preview-title{display:none!important}" +
      ".ras-page-scale{width:auto!important;height:auto!important}" +
      "*{print-color-adjust:exact;-webkit-print-color-adjust:exact}" +
      ".ras-page{box-shadow:none;width:auto;min-height:auto;height:296mm;page-break-after:always;transform:none!important}" +
      ".ras-page-scale:last-child .ras-page{page-break-after:auto}@page{size:A4;margin:0}</style></head>" +
      '<body><div class="ras-pages">' + html + "</div></body></html>";
  }
  function runPrintQueue(queue) {
    printQueue = queue.slice();
    var step = printQueue.shift(); if (!step) return;
    previewAll = false; mode = step.mode; selectedCopy = step.copy; tabUI(); render();
    document.body.classList.add("ras-printing");
    setTimeout(function () { window.print(); }, 80);
  }
  window.addEventListener("afterprint", function () {
    if (!document.body.classList.contains("ras-printing")) return;
    if (printQueue.length) runPrintQueue(printQueue);
    else document.body.classList.remove("ras-printing");
  });
  function shareText() {
    var ord = copiesOrders[0] || QS.map(function (_, i) { return i; });
    return "أحياء " + (GRADE_LABEL[examGrade] || "") + " — نموذج 1 (" + QS.length + " سؤالًا، الدرجة " + totalGrade() + ")\n" +
      ord.map(function (qi, k) { return "س" + (k + 1) + " (" + QS[qi].grade + "): " + QS[qi].q; }).join("\n");
  }
  function examFile() {
    var doc = sheetDocument([{copy:0, mode:"student"}, {copy:1, mode:"student"}, {copy:0, mode:"sol"}]);
    return new File([doc], "ورقة-أسئلة-أحياء-" + (GRADE_LABEL[examGrade] || "") + ".html", {type: "text/html"});
  }
  function saveMult() { try { localStorage.setItem("answerSpaceMult:" + examGrade, $("rasMult").value); } catch (e) {} }
  function loadMult() {
    try {
      var v = localStorage.getItem("answerSpaceMult:" + examGrade);
      if (v) $("rasMult").value = v;
    } catch (e) {}
  }
  function tabUI() {
    $("rasModel1Btn").className = (mode === "student" && selectedCopy === 0) ? "ras-on" : "ras-alt";
    $("rasModel2Btn").className = (mode === "student" && selectedCopy === 1) ? "ras-on" : "ras-alt";
    $("rasCorrectionBtn").className = mode === "sol" ? "ras-on" : "ras-alt";
  }

  var SHEET_CSS = ".ras-pages{padding:18px 8px 40px;display:flex;flex-direction:column;align-items:center;gap:22px;overflow:hidden;font-family:\"Segoe UI\",Tahoma,Arial,sans-serif;color:#1c2430}\n.ras-page-scale{position:relative;flex:none;margin-inline:auto}\n.ras-page{print-color-adjust:exact;-webkit-print-color-adjust:exact;background:#fff;width:210mm;min-height:297mm;padding:9mm 11mm 11mm;box-shadow:0 3px 14px rgba(0,0,0,.18);position:relative;transform-origin:top right;box-sizing:border-box}\n.ras-phead{border-bottom:2.5px solid #1c2430;padding-bottom:4px;margin-bottom:6px;text-align:center}\n.ras-phead .ras-t{font-size:17px;font-weight:800}\n.ras-phead .ras-s{font-size:13px;color:#334155;margin-top:5px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}\n.ras-pfoot{position:absolute;bottom:5mm;right:0;left:0;text-align:center;font-size:12px;color:#64748b}\n.ras-q{margin-bottom:6px;break-inside:avoid}\n.ras-qpair{display:flex;gap:12px}.ras-qpair .ras-q{flex:1;min-width:0}\n.ras-qhead{display:flex;gap:8px;align-items:baseline;cursor:pointer;flex-wrap:wrap}\n.ras-qhead:hover .ras-qtext{color:#1d4ed8;text-decoration:underline dotted}\n.ras-qnum{background:#2563eb;color:#fff;border-radius:6px;padding:1px 9px;font-weight:700;font-size:14px;white-space:nowrap}\n.ras-qtext{font-size:15.5px;font-weight:600;line-height:1.55}\n.ras-qmeta{font-size:12px;color:#64748b;white-space:nowrap}\n.ras-grade{margin-inline-start:auto;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:1px 8px;font-size:13px;font-weight:700;white-space:nowrap}\n.ras-adjust{display:flex;gap:5px;align-items:center;font-size:12px;color:#475569;margin-top:4px}\n.ras-adjust button{padding:1px 8px;font-size:13px;border-radius:6px;background:#fff;color:#2563eb;border:1.5px solid #2563eb;cursor:pointer;font-family:inherit}\n.ras-space{margin-top:3px;border:1px dashed #cbd5e1;border-radius:6px;position:relative}\n.ras-space.ras-ruled{background-image:repeating-linear-gradient(to bottom,transparent 0,transparent var(--ras-rule,26px),#dbe4f0 var(--ras-rule,26px),#dbe4f0 calc(var(--ras-rule,26px) + 1px))}\n.ras-space.ras-draw{border:1.5px solid #94a3b8;background:#fbfdff}\n.ras-space .ras-hint{position:absolute;top:4px;inset-inline-start:8px;font-size:11.5px;color:#94a3b8}\n.ras-enum{margin-top:6px}\n.ras-enumrow{display:flex;gap:8px;align-items:flex-end}\n.ras-enumn{font-weight:700;color:#2563eb;width:22px;text-align:center;padding-bottom:4px}\n.ras-enumline{flex:1;border-bottom:1.5px solid #cbd5e1}\ntable.ras-cmp{width:100%;border-collapse:collapse;margin-top:4px;font-size:13.5px}\ntable.ras-cmp th,table.ras-cmp td{border:1.5px solid #94a3b8;padding:3px 6px;vertical-align:top;line-height:1.7}\ntable.ras-cmp th{background:#eff6ff;font-weight:800;text-align:center}\ntable.ras-cmp td.ras-rowlab{background:#f8fafc;font-weight:700;width:18%}\n.ras-sol .ras-ans{margin-top:3px;background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:8px 12px;font-size:14.5px;line-height:1.7;white-space:pre-wrap}\n.ras-sol table.ras-cmp td{background:#f0fdf4}\n.ras-calc{font-size:12px;color:#64748b;margin-top:4px}\n.ras-blanktitle{font-size:17px;font-weight:800;text-align:center;margin-bottom:8px}\n.ras-preview-title{width:100%;text-align:center;font-size:18px;font-weight:800;color:#1d4ed8;background:#dbeafe;border:1.5px solid #93c5fd;border-radius:10px;padding:9px;box-sizing:border-box}\n.ras-selbox{font-size:12px;color:#475569;display:flex;gap:4px;align-items:center}";
  var UI_CSS = "#rasOpenBtn{position:fixed;left:10px;bottom:calc(215px + env(safe-area-inset-bottom,0px));z-index:60;background:#0d6e63;color:#fff;border:0;border-radius:999px;padding:10px 16px;font-size:14px;font-weight:700;cursor:pointer;font-family:Tahoma,'Segoe UI',system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}\n#rasOverlay{position:fixed;inset:0;z-index:210;background:#e8ebee;overflow:auto;display:none;font-family:\"Segoe UI\",Tahoma,Arial,sans-serif;color:#1c2430}\n#rasOverlay.ras-open{display:block}\n#rasOverlay.ras-preview .ras-adjust,#rasOverlay.ras-preview .ras-selbox{display:none!important}\n.ras-controls{position:sticky;top:0;z-index:10;background:#fff;border-bottom:2px solid #2563eb;padding:10px 14px;display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,.12)}\n.ras-controls h1{font-size:16px;margin:0;color:#1d4ed8;width:100%}\n.ras-ctl{display:flex;align-items:center;gap:7px;font-size:14px;flex-wrap:wrap;max-width:100%}\n.ras-ctl input,.ras-ctl select{max-width:100%}\n.ras-ctl label{white-space:nowrap}\n.ras-controls input[type=range]{width:160px;accent-color:#2563eb}\n.ras-controls select,.ras-controls input[type=text],.ras-controls input[type=date]{padding:6px;border:1px solid #cbd5e1;border-radius:7px;font-size:14px;font-family:inherit}\n.ras-controls button{background:#2563eb;color:#fff;border:0;border-radius:8px;padding:8px 13px;font-size:14px;cursor:pointer;font-family:inherit}\n.ras-controls button.ras-alt{background:#fff;color:#2563eb;border:1.5px solid #2563eb}\n.ras-controls button.ras-on{background:#1d4ed8;outline:2px solid #93c5fd}\n.ras-controls button.ras-small{padding:3px 9px;font-size:13px}\n.ras-controls button.ras-tg{background:#229ed9}\n.ras-controls button.ras-wa{background:#25d366;color:#063}\n#rasMultVal{font-weight:700;min-width:44px}\n.ras-note{font-size:12.5px;color:#475569;width:100%;line-height:1.7}\n.ras-sharebar{width:100%;display:flex;flex-wrap:wrap;gap:8px;align-items:center}\n#rasAltModal{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:220;display:none;align-items:flex-start;justify-content:center;padding:18px 10px;overflow:auto}\n#rasAltModal.ras-open{display:flex}\n.ras-altbox{background:#fff;border-radius:14px;max-width:680px;width:100%;padding:16px;box-shadow:0 10px 40px rgba(0,0,0,.3);box-sizing:border-box}\n.ras-altbox h2{margin:0 0 6px;font-size:17px;color:#1d4ed8}\n.ras-altitem{display:block;width:100%;text-align:right;background:#f8fafc;color:#1c2430;border:1.5px solid #cbd5e1;border-radius:8px;padding:8px 13px;margin-top:8px;line-height:1.7;cursor:pointer;font-family:inherit;font-size:14px}\n.ras-altitem:hover{border-color:#2563eb;background:#eff6ff}\n.ras-altitem small{color:#64748b;display:block}\n\n@media print{\nbody.ras-printing>*:not(#rasOverlay){display:none!important}\nbody.ras-printing #rasOverlay{position:static;overflow:visible;background:#fff}\nbody.ras-printing .ras-controls,body.ras-printing .ras-adjust,body.ras-printing .ras-selbox,body.ras-printing .ras-preview-title,body.ras-printing #rasAltModal{display:none!important}\nbody.ras-printing .ras-pages{padding:0;gap:0;overflow:visible}\nbody.ras-printing .ras-page-scale{width:auto!important;height:auto!important}\nbody.ras-printing .ras-page{box-shadow:none;width:auto;min-height:auto;height:296mm;page-break-after:always;transform:none!important}\nbody.ras-printing .ras-page-scale:last-child .ras-page{page-break-after:auto}\n@page{size:A4;margin:0}\n}\n\n/* 1.3.12: compact phone toolbar, sheet first */\n.ras-controls{padding:6px 8px;gap:4px}\n.ras-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;width:100%}\n.ras-title{font-size:15px;color:#1d4ed8;white-space:nowrap}\n.ras-bar button{padding:7px 10px;font-size:13.5px;flex:1 1 auto;white-space:nowrap}\n#rasSummary{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.4}\n.ras-more{max-height:55vh;overflow-y:auto;display:none;width:100%;flex-wrap:wrap;gap:8px 12px;align-items:center;border-top:1px solid #e2e8f0;padding-top:8px}\n.ras-more.ras-show{display:flex}\n.ras-pages{padding:10px 4px 32px}\n@media (max-width:600px){.ras-title{width:100%}.ras-controls button{padding:7px 8px;font-size:13px}.ras-controls input[type=range]{width:120px}}\n\n.ras-bar button,.ras-more button{min-height:44px}\n.ras-empty{background:#fff;border:2px dashed #94a3b8;border-radius:14px;padding:28px 18px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;max-width:420px;margin:24px auto;color:#1c2430}\n.ras-empty b{font-size:19px;color:#1d4ed8}\n.ras-empty button{min-height:44px;padding:8px 18px;border-radius:8px;font-family:inherit;cursor:pointer}\n.ras-grade{color:#92400e}\n";

  function buildUI() {
    var style = document.createElement("style");
    style.textContent = SHEET_CSS + UI_CSS;
    (document.head || document.documentElement).appendChild(style);

    var openBtn = document.createElement("button");
    openBtn.id = "rasOpenBtn";
    openBtn.textContent = "ورقة أسئلة وجواب";
    openBtn.title = "ورقة أسئلة وجواب بنفس الورقة: مجال جواب للطالب ونموذجان مخلوطان ونموذج تصحيح";
    document.body.appendChild(openBtn);

    var overlay = document.createElement("div");
    overlay.id = "rasOverlay";
    overlay.setAttribute("dir", "rtl");
    overlay.innerHTML =
      '<div class="ras-controls"><div class="ras-bar">' +
      "<b class=\"ras-title\">ورقة أسئلة وجواب</b>" +
      '<button id="rasModel1Btn" class="ras-on">نموذج 1</button>' +
      '<button id="rasModel2Btn" class="ras-alt">نموذج 2</button>' +
      '<button id="rasCorrectionBtn" class="ras-alt">معاينة الحلول</button>' +
      '<button id="rasSolutionsDownload" class="ras-alt">تنزيل الحلول</button>' +
      '<button id="rasShuffleBtn" class="ras-alt">خلط</button>' +
      '<button id="rasPreviewBtn" class="ras-alt">معاينة</button>' +
      '<button id="rasPrintBtn">طباعة</button>' +
      '<button id="rasPrintAllBtn">طباعة الكل</button>' +
      '<button id="rasMoreBtn" class="ras-alt">المزيد ▾</button>' +
      '<button id="rasCloseBtn" class="ras-alt">إغلاق ✕</button></div>' +
      '<div class="ras-note" id="rasSummary"></div>' +
      '<div class="ras-more" id="rasMore">' +
      '<div class="ras-sharebar"><b>مشاركة وحفظ:</b>' +
      '<button id="rasShareTg" class="ras-tg">مشاركة تيليغرام</button>' +
      '<button id="rasShareWa" class="ras-wa">مشاركة واتساب</button>' +
      '<button id="rasShareGeneral" class="ras-alt">مشاركة عامة</button>' +
      '<button id="rasSaveHtml" class="ras-alt">حفظ بالحاسبة/الهاتف (ملف)</button>' +
      '<button id="rasSavePdf" class="ras-alt">حفظ PDF</button>' +
      '<button id="rasReplaceSelected" class="ras-alt">استبدال الأسئلة المحددة</button>' +
      '<details class="ras-note"><summary>شرح الاستعمال</summary>الأسئلة من امتحان المولّد الحالي بمراحل توليده نفسها، بلا توليد مكرر. اضغط على أي سؤال لاختيار بديل جاهز من بنك المولّد الكامل، أو حدّد عدة أسئلة بمربع «استبدال» ثم اضغط زر الاستبدال. تيليغرام/واتساب يستقبلان نص الأسئلة لا ملفًا مرفقًا؛ لحفظ الورقة كاملة استعمل «حفظ بالحاسبة» أو «حفظ PDF» ثم أرفق الملف بنفسك.</details></div>' +
      '<span class="ras-ctl"><label for="rasMult">مسافة الجواب</label>' +
      '<input type="range" id="rasMult" min="0.3" max="2" step="0.1" value="0.7"><span id="rasMultVal">×0.7</span></span>' +
      '<span class="ras-ctl"><button class="ras-alt ras-small" data-ras-preset="0.5">كوز مضغوط</button>' +
      '<button class="ras-alt ras-small" data-ras-preset="0.7">شهري</button>' +
      '<button class="ras-alt ras-small" data-ras-preset="1.1">وزاري واسع</button></span>' +
      '<span class="ras-ctl"><label><input type="checkbox" id="rasRuled" checked> خطوط مسطرة</label>' +
      '<select id="rasDensity" title="كثافة الخطوط"><option value="18">ضيقة</option>' +
      '<option value="27" selected>عادية</option><option value="37">واسعة</option></select></span>' +
      '<span class="ras-ctl"><label for="rasDrawSize">صندوق الرسم</label>' +
      '<select id="rasDrawSize"><option value="auto" selected>تلقائي حسب التأشيرات</option>' +
      '<option value="small">صغير</option><option value="medium">وسط</option><option value="large">كبير</option></select></span>' +
      '<span class="ras-ctl"><label>الشعبة</label><input type="text" id="rasSection" style="width:64px">' +
      '<label>التاريخ</label><input type="date" id="rasDate"></span>' +
      '<span class="ras-ctl"><label><input type="checkbox" id="rasExtraPage"> ورقة إضافية فارغة</label></span>' +
      "</div>" +
      "</div>" +
      '<div class="ras-pages" id="rasPages"></div>' +
      '<div id="rasAltModal"><div class="ras-altbox" id="rasAltBox"></div></div>';
    document.body.appendChild(overlay);

    var t = new Date();
    $("rasDate").value = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0");

    openBtn.onclick = function () {
      overlay.classList.add("ras-open");
      $("rasSummary").textContent = "جارٍ تجهيز الورقة…";
      bloodReady().then(function () {
        loadExam(); loadMult();
        Object.keys(manual).forEach(function (k) { delete manual[k]; });
        selectedForReplace.clear(); updateReplaceBtn();
        previewAll = false; mode = "student"; genNote = "";
        regenerateCopies(); tabUI(); render();
      }).catch(function () {
        loadExam(); regenerateCopies(); tabUI(); render();
      });
    };
    $("rasCloseBtn").onclick = function () { overlay.classList.remove("ras-open"); };
    $("rasMoreBtn").onclick = function () { var m = $("rasMore"); m.classList.toggle("ras-show"); this.textContent = m.classList.contains("ras-show") ? "المزيد ▴" : "المزيد ▾"; };
    $("rasMult").addEventListener("input", function () { saveMult(); render(); });
    overlay.querySelectorAll("[data-ras-preset]").forEach(function (b) {
      b.onclick = function () { $("rasMult").value = b.dataset.rasPreset; saveMult(); render(); };
    });
    ["rasRuled", "rasDensity", "rasDrawSize", "rasExtraPage"].forEach(function (id) {
      $(id).addEventListener("change", render);
    });
    $("rasSection").addEventListener("input", render);
    $("rasDate").addEventListener("change", render);
    $("rasPages").addEventListener("click", function (e) {
      var sel = e.target.closest("[data-ras-sel]");
      if (sel) {
        var i = +sel.dataset.rasSel;
        if (sel.checked) selectedForReplace.add(i); else selectedForReplace.delete(i);
        updateReplaceBtn(); return;
      }
      var head = e.target.closest("[data-ras-replace]");
      if (head && !previewAll) { openAlternatives(+head.dataset.rasReplace); return; }
      var b = e.target.closest("[data-ras-adj]"); if (!b) return;
      var idx = +b.dataset.i;
      if (b.dataset.rasAdj === "reset") delete manual[idx];
      else manual[idx] = Math.min(3, Math.max(0.25, (manual[idx] || 1) + parseFloat(b.dataset.rasAdj)));
      render();
    });
    $("rasModel1Btn").onclick = function () { previewAll = false; mode = "student"; selectedCopy = 0; tabUI(); render(); };
    $("rasModel2Btn").onclick = function () { previewAll = false; mode = "student"; selectedCopy = 1; tabUI(); render(); };
    $("rasCorrectionBtn").onclick = function () { previewAll = false; mode = "sol"; tabUI(); render(); };
    $("rasSolutionsDownload").onclick = function () {
      if (!QS.length) { alert("لا أسئلة بعد — ولّد من «توليد بسيط» أولًا، والحلول تجهز معها."); return; }
      var doc = sheetDocument([{copy: 0, mode: "sol"}]);
      var blob = new Blob([doc], {type: "text/html;charset=utf-8"});
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "حلول-أحياء-" + (GRADE_LABEL[examGrade] || "") + ".html";
      a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    };
    $("rasShuffleBtn").onclick = function () { regenerateCopies(); if (!previewAll) mode = "student"; tabUI(); render(); };
    $("rasPreviewBtn").onclick = function () { previewAll = !previewAll; render(); };
    $("rasPrintBtn").onclick = function () {
      if (previewAll) runPrintQueue([{copy:0, mode:"student"}, {copy:1, mode:"student"}, {copy:0, mode:"sol"}]);
      else runPrintQueue([{copy: selectedCopy, mode: mode}]);
    };
    $("rasPrintAllBtn").onclick = function () {
      previewAll = false;
      runPrintQueue([{copy:0, mode:"student"}, {copy:1, mode:"student"}, {copy:0, mode:"sol"}]);
    };
    $("rasReplaceSelected").onclick = function () {
      if (!selectedForReplace.size) { alert("حدّد سؤالًا أو أكثر بمربع «تحديد للاستبدال» تحت السؤال أولًا."); return; }
      var done = 0, failed = 0;
      var batchCopy = (window.__raadExamDraft && window.__raadExamDraft.draft)
        ? JSON.parse(JSON.stringify(window.__raadExamDraft.draft)) : null;
      Array.from(selectedForReplace).forEach(function (i) {
        var alts = alternativesFor(i);
        var list = alts.same;
        if (list.length) { applyReplacement(i, list[Math.floor(Math.random() * list.length)], batchCopy); done++; }
        else failed++;
      });
      if (batchCopy && done && window.__raadExamDraft.setDraft) {
        window.__raadExamDraft.setDraft(batchCopy); draft = batchCopy;
      }
      selectedForReplace.clear(); updateReplaceBtn();
      genNote = "استُبدل " + done + " سؤالًا محددًا ببدائل من نفس النمط والفصول الداخلة" +
        (failed ? "، وتعذّر " + failed + " لعدم توفر بديل" : "") + ".";
      render();
    };
    $("rasAltModal").addEventListener("click", function (e) {
      if (e.target.id === "rasAltModal") e.target.classList.remove("ras-open");
    });
    $("rasShareTg").onclick = function () { window.open("https://t.me/share/url?url=&text=" + encodeURIComponent(shareText()), "_blank", "noopener,noreferrer"); };
    $("rasShareWa").onclick = function () { window.open("https://wa.me/?text=" + encodeURIComponent(shareText()), "_blank", "noopener,noreferrer"); };
    $("rasShareGeneral").onclick = async function () {
      var file = examFile();
      try {
        if (navigator.canShare && navigator.canShare({files: [file]}))
          await navigator.share({title: "ورقة أسئلة أحياء", text: shareText(), files: [file]});
        else if (navigator.share)
          await navigator.share({title: "ورقة أسئلة أحياء", text: shareText()});
        else { await navigator.clipboard.writeText(shareText()); alert("لا مشاركة عامة بهذا المتصفح؛ نُسخ نص الأسئلة، الصقه أين تشاء."); }
      } catch (e) {}
    };
    $("rasSaveHtml").onclick = function () {
      var f = examFile(), a = document.createElement("a");
      a.href = URL.createObjectURL(f); a.download = f.name; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    };
    $("rasSavePdf").onclick = function () {
      alert("ستفتح نافذة الطباعة؛ اختر «حفظ كـ PDF» وجهةً لحفظ الورقة المعروضة ملفًا.");
      runPrintQueue([{copy: selectedCopy, mode: mode}]);
    };
  }
  if (document.body) buildUI();
  else document.addEventListener("DOMContentLoaded", buildUI);
})();

