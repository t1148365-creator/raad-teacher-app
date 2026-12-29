/* RaadTeacher generator: «ورقة أسئلة وجواب بنفس الورقة» (1.3.12).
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

  var WASM_B64 = "__WASM_B64__";
  __FALLBACK__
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

  var SHEET_CSS = "__SHEET_CSS__";
  var UI_CSS = "__UI_CSS__";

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
