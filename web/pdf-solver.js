/* خانة حل أسئلة PDF — قطعة كسولة لا تُحمَّل إلا عند فتح الخانة.
   الملف يبقى على الجهاز، والمطابقة على بنك المولّد المحمّل أصلًا،
   وثلاث حالات فقط بلا اختراع حل بلا مصدر. */
(function () {
  "use strict";
  var BANK = (window.__BIOLOGY_STANDALONE__ || {}).questions || [];
  var DIAC = /[ً-ٰٟـ]/g;
  function norm(s) {
    return (s || "").replace(DIAC, "").replace(/عر ف/g, "عرف").replace(/عد د/g, "عدد")
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/ؤ/g, "و").replace(/ئ/g, "ي")
      .replace(/[^\w\s؀-ۿ]/g, " ").replace(/\s+/g, " ").trim();
  }
  var STOP = new Set("ما هو هي في من الى على عن ان أو و ثم التي الذي يأتي الآتية مما فقط خمسة أربعة ثلاثة اثنين اجب أجب سؤال الأسئلة".split(" ").map(norm));
  function toks(s) { return norm(s).split(" ").filter(function (w) { return w.length > 1 && !STOP.has(w); }); }
  function lev(a, b) {
    var m = a.length, n = b.length; if (!m || !n) return 0;
    var p = []; for (var j = 0; j <= n; j++) p[j] = j;
    for (var i = 1; i <= m; i++) {
      var c = [i];
      for (var k = 1; k <= n; k++) c[k] = Math.min(p[k] + 1, c[k - 1] + 1, p[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
      p = c;
    }
    return 1 - p[n] / Math.max(m, n);
  }
  var TYPEKW = [["عرف", "تعريف"], ["علل", "علل"], ["عدد", "عدد"], ["قارن", "مقارنة"], ["ما وظيفة", "وظيفة"], ["وظيفة", "وظيفة"], ["ما موقع", "موقع"], ["ارسم", "رسم"], ["املا", "فراغات"], ["املأ", "فراغات"], ["ما المفهوم", "مفهوم"]];
  function detectType(ctx) { var n = norm(ctx); for (var i = 0; i < TYPEKW.length; i++) if (n.indexOf(norm(TYPEKW[i][0])) !== -1) return TYPEKW[i][1]; return ""; }

  /* فهرس كلمات يُبنى مرة واحدة عند أول حل، حتى لا تُفحص الأسئلة الستة آلاف كلها لكل سؤال */
  var INDEX = null;
  function buildIndex() {
    if (INDEX) return INDEX;
    var byTok = new Map(), candToks = new Array(BANK.length);
    BANK.forEach(function (c, i) {
      var ts = new Set(toks(c.q)); candToks[i] = ts;
      ts.forEach(function (w) { var a = byTok.get(w); if (!a) byTok.set(w, a = []); a.push(i); });
    });
    INDEX = { byTok: byTok, candToks: candToks };
    return INDEX;
  }
  function score(qt, cand, ct, qNorm, qtype) {
    if (!qt.size || !ct.size) return 0;
    var inter = 0;
    qt.forEach(function (w) {
      if (ct.has(w)) inter += 1;
      else { var best = 0; ct.forEach(function (c) { var v = lev(w, c); if (v > best) best = v; }); if (best >= .78) inter += best; }
    });
    var s = .55 * (2 * inter / (qt.size + ct.size)) + .45 * (inter / qt.size);
    if (qNorm && norm(cand.q).indexOf(qNorm) !== -1 && !(qtype && (cand.type || "").indexOf(qtype) === -1)) s = Math.max(s, .92);
    if (qtype && (cand.type || "").indexOf(qtype) !== -1) s += .08;
    return Math.min(s, 1);
  }
  function match(q, grade, qtype) {
    var idx = buildIndex(), qt = new Set(toks(q)), hits = new Map();
    qt.forEach(function (w) {
      var a = idx.byTok.get(w); if (a) a.forEach(function (i) { hits.set(i, (hits.get(i) || 0) + 1); });
    });
    /* مرشحون بتداخل كلمة واحدة على الأقل؛ إن لم يوجد أي تداخل نفحص الكل احتياطًا */
    var pool = hits.size ? Array.from(hits.keys()) : BANK.map(function (_, i) { return i; });
    var qNorm = norm(q), out = [];
    pool.forEach(function (i) {
      var c = BANK[i];
      if (!c.a || (grade && c.grade !== grade)) return;
      out.push([score(qt, c, idx.candToks[i], qNorm, qtype), c]);
    });
    out.sort(function (a, b) { return b[0] - a[0]; });
    if (hits.size && (!out.length || out[0][0] < .75)) {
      /* الفهرس قد يفوت مرشّحًا ضبابي الحروف؛ فحص كامل احتياطي لهذا السؤال فقط */
      var seen = new Set(pool), full = out.slice();
      BANK.forEach(function (c, i) {
        if (seen.has(i) || !c.a || (grade && c.grade !== grade)) return;
        full.push([score(qt, c, idx.candToks[i], qNorm, qtype), c]);
      });
      full.sort(function (a, b) { return b[0] - a[0]; });
      return full.slice(0, 3);
    }
    return out.slice(0, 3);
  }
  var GRADES = { "الأول متوسط": 1, "الثاني متوسط": 2, "الثالث متوسط": 3, "الرابع": 4, "الخامس": 5, "السادس": 6 };
  function parse(text) {
    var items = [], ctx = "";
    text.split(/\n/).forEach(function (raw) {
      var line = raw.replace(/[‪-‮⁦-⁩]/g, "").trim();
      if (!line || /^[_. ]+$/.test(line)) return;
      if (line.length < 60 && /(الحلول|الأجوبة|الاجوبة|الإجابات)/.test(line) && !/^س\s*\(?\s*\/?\s*\d/.test(line)) { ctx = "__STOP__"; return; }
      if (ctx === "__STOP__") return;
      if (/^س\s*\(?\s*\/?\s*\d/.test(line) || /^[أابج]\s*[-–]/.test(line)) { ctx = line; return; }
      var m = line.match(/^[.،]?\s*(\d+)\s*[.،-]\s*(.+)$/) || line.match(/^[.،]\s*(\d+)\s*(.+)$/) || line.match(/^(\d+)\s+(.+)$/);
      if (m && m[2].length > 1) items.push({ ctx: ctx, q: m[2].trim(), type: detectType(ctx) });
    });
    return items;
  }
  function esc(s) { return (s || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  var panel, statusEl, resultsEl, gradeEl, lastText = "";
  function solve(text, gradeSel) {
    var grade = +gradeSel || 0;
    if (!grade) for (var k in GRADES) if (text.indexOf(k) !== -1) { grade = GRADES[k]; break; }
    var items = parse(text);
    if (!items.length) { statusEl.textContent = "لم أجد أسئلة مرقّمة بالنص المستخرج. جرّب ملفًا نصيًا أو راجع صيغة الترقيم."; resultsEl.innerHTML = ""; return { items: 0, ok: 0, rev: 0, none: 0 }; }
    var ok = 0, rev = 0, none = 0, out = [];
    items.forEach(function (it, i) {
      var r = match(it.q, grade, it.type), s = r[0] ? r[0][0] : 0, c = r[0] ? r[0][1] : null, chip, body;
      if (s >= .75) { ok++; chip = '<span class="rps-chip rps-ok">حل مؤكد من البنك</span>';
        body = '<div class="rps-a">' + esc(c.a) + '</div><div class="rps-src">المصدر: ' + esc(c.answerSource || c.source || "بنك الأسئلة") + " · مطابقة " + Math.round(s * 100) + "٪ · سؤال البنك: " + esc(c.q) + "</div>"; }
      else if (s >= .45) { rev++; chip = '<span class="rps-chip rps-rev">يحتاج تأكيدك</span>';
        body = '<div class="rps-a">أقرب سؤال بالبنك: ' + esc(c.q) + '</div><div class="rps-a">' + esc(c.a) + '</div><div class="rps-src">المصدر: ' + esc(c.answerSource || c.source || "") + " · مطابقة " + Math.round(s * 100) + "٪ — لا تعتمده قبل مراجعتك.</div>"; }
      else { none++; chip = '<span class="rps-chip rps-none">بلا مصدر مؤكد</span>';
        body = '<div class="rps-a">لا يوجد حل موثّق لهذا السؤال في البنك، فلم أخترع له حلًا. أرسله لي أو أضفه للبنك بعد اعتماده.</div>'; }
      out.push('<article class="rps-item">' + chip + '<div class="rps-q">' + (i + 1) + ". " + esc(it.q) + "</div>" + body + "</article>");
    });
    resultsEl.innerHTML = '<div class="rps-card"><b>النتيجة:</b> ' + items.length + " سؤالًا · مؤكد " + ok + " · يحتاج تأكيدك " + rev + " · بلا مصدر " + none + "</div>" + out.join("");
    statusEl.textContent = "اكتمل الحل من البنك ومصادره.";
    lastText = resultsEl.innerText;
    return { items: items.length, ok: ok, rev: rev, none: none };
  }

  var pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) pdfjsPromise = import("./__PDFJS_FILE__");
    return pdfjsPromise;
  }

  /* ===== OCR عربي كسول لملفات PDF المصوّرة =====
     ملفات OCR منفصلة لا تُجلب إلا عند كشف PDF مصوّر وضغط زر OCR صراحة،
     فصفر بايت منها عند فتح المولّد أو خانة PDF. أول مرة يحتاج إنترنت
     لتنزيل نحو 3.2MB (مكتبة + نواة + بيانات ara وحدها)، ثم تُحفظ بكاش
     عامل الخدمة فلا تتكرر. المعالجة الرمادية + التباين التلقائي إلزامية
     قبل OCR (بدونها تضيع التعاريف البيضاء على الذهبي والأسئلة الملونة)،
     والسقف 200dpi و12 صفحة بالجولة مع تقدّم وإلغاء. نص OCR يظهر قابلًا
     للتصحيح، والحل بالحالات الثلاث نفسها، ولا إضافة للبنك تلقائيًا. */
  var OCR_MAX_PAGES = 12, OCR_DPI = 200;
  var ocrPdf = null, ocrWorker = null, ocrCancelled = false, ocrBusy = false;
  function ocrEls() {
    return {
      box: panel.querySelector("#rps-ocr"), note: panel.querySelector("#rps-ocr-note"),
      from: panel.querySelector("#rps-ocr-from"), to: panel.querySelector("#rps-ocr-to"),
      run: panel.querySelector("#rps-ocr-run"), cancel: panel.querySelector("#rps-ocr-cancel"),
      prog: panel.querySelector("#rps-ocr-prog"), textWrap: panel.querySelector("#rps-ocr-textwrap"),
      text: panel.querySelector("#rps-ocr-text"), resolve: panel.querySelector("#rps-ocr-resolve")
    };
  }
  function showOcrOffer(numPages) {
    var e = ocrEls();
    e.box.style.display = "block";
    e.from.value = 1; e.to.value = Math.min(OCR_MAX_PAGES, numPages);
    e.from.max = numPages; e.to.max = numPages;
    var ready = false;
    try { ready = localStorage.getItem("raad-ocr-ready-v1") === "1"; } catch (err) {}
    e.note.textContent = "هذا PDF مصوّر (صور بلا نص) من " + numPages + " صفحة. OCR العربي يقرأه على جهازك نفسه بلا رفع لأي خادم. " +
      (ready
        ? "ملفات OCR محفوظة على جهازك من مرة سابقة، فلا تنزيل جديد غالبًا."
        : "أول مرة يحتاج إنترنت لتنزيل نحو 3.2MB (محرّك OCR وبيانات العربية)، ثم تُحفظ على الجهاز فلا تتكرر.") +
      " الحد " + OCR_MAX_PAGES + " صفحة بالجولة الواحدة، وكل صفحة تأخذ ثوانيَ على الهاتف. الدقة نحو 85٪ فالنص يظهر قابلًا للتصحيح قبل اعتماد الحل.";
    statusEl.textContent = "كُشف PDF مصوّر. اختر نطاق الصفحات واضغط زر OCR إن أردت قراءته.";
  }
  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var sc = document.createElement("script");
      sc.src = src; sc.onload = resolve;
      sc.onerror = function () { reject(new Error("تعذّر تحميل " + src)); };
      document.body.appendChild(sc);
    });
  }

  function idbAra(mode, value) {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("keyval-store");
      req.onupgradeneeded = function () { req.result.createObjectStore("keyval"); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        var store = req.result.transaction("keyval", mode).objectStore("keyval");
        var op = mode === "readwrite" ? store.put(value, "./ara.traineddata") : store.get("./ara.traineddata");
        op.onsuccess = function () { resolve(op.result); };
        op.onerror = function () { reject(op.error); };
      };
    });
  }
  async function seedAraCache(base) {
    try { if (await idbAra("readonly")) return; } catch (err) {}
    var b64 = await (await fetch(base + "ara-4.0.0.traineddata.gz.b64")).text();
    var bin = atob(b64.replace(/\s/g, "")), data = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    await idbAra("readwrite", data);
  }
  async function ensureOcrWorker(onStatus) {
    if (ocrWorker) return ocrWorker;
    var base = new URL("./ocr/", window.location.href).href;
    if (!window.Tesseract) { onStatus("جارٍ تنزيل محرّك OCR (أول مرة فقط)…"); await loadScriptOnce(base + "tesseract-6.0.1.min.js"); }
    onStatus("جارٍ تجهيز بيانات العربية ara…");
    /* بيانات ara تُسلَّم عبر كاش IndexedDB الذي يقرأه عامل Tesseract
       (keyval-store/keyval بمفتاح ./ara.traineddata): ملفها في المستودع
       نص base64 لأن الدفع نصي، فنفكّه مرة ونخزّنه، والمرات التالية من
       الكاش بلا تنزيل. تمريرها كائنَ لغة يكسر initialize في هذه النسخة. */
    await seedAraCache(base);
    ocrWorker = await window.Tesseract.createWorker("ara", 1, {
      workerPath: base + "worker-6.0.1.min.js",
      corePath: base + "core-6.1.2",
      workerBlobURL: false,
      cacheMethod: "readOnly",
      logger: function (m) {
        if (m && m.status === "recognizing text") onStatus(null, m.progress);
      }
    });
    try { localStorage.setItem("raad-ocr-ready-v1", "1"); } catch (err) {}
    return ocrWorker;
  }
  /* رمادي + تباين تلقائي (مدّ 1٪–99٪): شرط دقة لا تحسين اختياري */
  function grayContrast(canvas) {
    var ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
    var img = ctx.getImageData(0, 0, w, h), d = img.data, hist = new Array(256).fill(0), i, g;
    for (i = 0; i < d.length; i += 4) {
      g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      d[i] = d[i + 1] = d[i + 2] = g; hist[g | 0]++;
    }
    var total = w * h, lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.01) { lo = i; break; } }
    acc = 0;
    for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.01) { hi = i; break; } }
    if (hi > lo) {
      var scale = 255 / (hi - lo);
      for (i = 0; i < d.length; i += 4) {
        g = (d[i] - lo) * scale; g = g < 0 ? 0 : g > 255 ? 255 : g;
        d[i] = d[i + 1] = d[i + 2] = g;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
  async function runOcr() {
    if (!ocrPdf || ocrBusy) return;
    var e = ocrEls();
    var from = Math.max(1, Math.min(ocrPdf.numPages, +e.from.value || 1));
    var to = Math.max(from, Math.min(ocrPdf.numPages, +e.to.value || from));
    if (to - from + 1 > OCR_MAX_PAGES) {
      to = from + OCR_MAX_PAGES - 1;
      e.to.value = to;
      statusEl.textContent = "الحد " + OCR_MAX_PAGES + " صفحة بالجولة، فسيُقرأ حتى صفحة " + to + " فقط. كرّر الجولة للنطاق التالي إن أردت.";
    }
    ocrBusy = true; ocrCancelled = false;
    e.run.disabled = true; e.cancel.style.display = "inline-block";
    var pageLabel = "";
    function onStatus(text, frac) {
      if (text) statusEl.textContent = text;
      if (typeof frac === "number" && pageLabel)
        statusEl.textContent = pageLabel + " (" + Math.round(frac * 100) + "٪)";
    }
    try {
      var worker = await ensureOcrWorker(onStatus);
      var texts = [];
      for (var p = from; p <= to; p++) {
        if (ocrCancelled) break;
        pageLabel = "OCR: صفحة " + p + " من " + to + "…";
        statusEl.textContent = pageLabel;
        e.prog.value = (p - from) / (to - from + 1);
        var page = await ocrPdf.getPage(p);
        var viewport = page.getViewport({ scale: OCR_DPI / 72 });
        var canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext("2d"), viewport: viewport }).promise;
        grayContrast(canvas);
        var blob = await new Promise(function (res) { canvas.toBlob(res, "image/png"); });
        canvas.width = canvas.height = 0;
        if (ocrCancelled) break;
        var r = await worker.recognize(blob);
        texts.push(r.data.text || "");
        e.prog.value = (p - from + 1) / (to - from + 1);
      }
      if (ocrCancelled) {
        statusEl.textContent = "أُلغي OCR. لم يُحلّ شيء من الصفحات غير المكتملة.";
        return;
      }
      var text = texts.join("\n");
      e.textWrap.style.display = "block";
      e.text.value = text;
      statusEl.textContent = "اكتمل OCR لصفحات " + from + "–" + to + ". راجع النص وصحّح أخطاءه إن لزم ثم اضغط «حل النص المصحّح».";
      solve(text, gradeEl.value);
    } catch (err) {
      statusEl.textContent = "تعذّر OCR: " + err.message + " (أول مرة يحتاج إنترنت لتنزيل ملفاته).";
    } finally {
      ocrBusy = false; e.run.disabled = false; e.cancel.style.display = "none"; e.prog.value = 0;
    }
  }
  async function cancelOcr() {
    ocrCancelled = true;
    if (ocrWorker) { try { await ocrWorker.terminate(); } catch (err) {} ocrWorker = null; }
  }

  async function handleFile(f) {
    if (!f) return;
    statusEl.textContent = "جارٍ قراءة الملف على جهازك…";
    try {
      var pdfjs = await loadPdfjs();
      var pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      var text = "";
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p), tc = await page.getTextContent(), lastY = null;
        tc.items.forEach(function (it) {
          if (lastY !== null && Math.abs(it.transform[5] - lastY) > 2) text += "\n";
          text += it.str + " "; lastY = it.transform[5];
        });
        text += "\n";
      }
      if (text.replace(/\s/g, "").length < 50 * pdf.numPages) {
        ocrPdf = pdf; resultsEl.innerHTML = "";
        showOcrOffer(pdf.numPages);
        return;
      }
      ocrPdf = null;
      panel.querySelector("#rps-ocr").style.display = "none";
      solve(text, gradeEl.value);
    } catch (e) { statusEl.textContent = "تعذّرت قراءة الملف: " + e.message; }
  }

  function open() {
    if (panel) { panel.style.display = "block"; return; }
    var st = document.createElement("style");
    st.textContent = ".rps-panel{position:fixed;inset:0;z-index:99998;background:#eef3f1;color:#12332e;overflow:auto;font-family:system-ui,'Segoe UI',Tahoma,sans-serif}" +
      ".rps-head{background:#2f6f63;color:#fff;padding:14px 18px;font-weight:700;font-size:20px;display:flex;justify-content:space-between;align-items:center}" +
      ".rps-head small{display:block;font-weight:400;font-size:13px;opacity:.9}.rps-main{max-width:860px;margin:18px auto;padding:0 14px 40px}" +
      ".rps-card{background:#fff;border:1px solid #d5e2dd;border-radius:16px;padding:18px;margin-bottom:16px}" +
      ".rps-drop{border:2px dashed #2f6f63;border-radius:14px;padding:26px;text-align:center;background:#f4faf7}.rps-drop.over{background:#e2f2e9}" +
      ".rps-btn{background:#2f6f63;color:#fff;border:0;border-radius:999px;padding:11px 22px;font-size:16px;cursor:pointer;min-height:44px}" +
      ".rps-btn.alt{background:#d7e98a;color:#12332e}.rps-panel select{padding:10px;border-radius:10px;border:1px solid #b9cec6;font-size:15px;min-height:44px}" +
      ".rps-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:12px}.rps-note{color:#47635c;font-size:14px;line-height:1.8}" +
      ".rps-item{border:1px solid #d5e2dd;border-radius:14px;padding:14px;margin:12px 0;background:#fff}" +
      ".rps-chip{display:inline-block;border-radius:999px;padding:3px 12px;font-size:13px;font-weight:700}" +
      ".rps-ok{background:#dff2e3;color:#14532d}.rps-rev{background:#fff3cd;color:#7a5b00}.rps-none{background:#fde2e2;color:#7f1d1d}" +
      ".rps-q{font-weight:700;margin:8px 0}.rps-a{line-height:1.9;white-space:pre-wrap}.rps-src{color:#47635c;font-size:13px;margin-top:8px;word-break:break-word}" +
      "@media print{.rps-head,.rps-controls{display:none}}";
    document.head.appendChild(st);
    panel = document.createElement("section");
    panel.className = "rps-panel"; panel.dir = "rtl"; panel.lang = "ar";
    panel.innerHTML = '<div class="rps-head"><div>حل أسئلة PDF<small>ارفع ملف أسئلة PDF فيحلّها كاملة من بنك الأسئلة ومصادره فقط، بلا اختراع حل بلا مصدر.</small></div>' +
      '<button class="rps-btn alt" id="rps-close">إغلاق</button></div><div class="rps-main">' +
      '<section class="rps-card rps-controls"><div class="rps-drop" id="rps-drop">' +
      '<p style="font-size:18px;font-weight:700">اسحب ملف PDF الأسئلة هنا</p>' +
      '<p class="rps-note">أو اختره من جهازك. الملف يبقى على جهازك ولا يُرفع لأي خادم.</p>' +
      '<input type="file" id="rps-file" accept="application/pdf" hidden>' +
      '<button class="rps-btn" id="rps-pick">اختيار ملف PDF</button></div>' +
      '<div class="rps-row"><label>المرحلة: <select id="rps-grade">' +
      '<option value="0">تعرّف تلقائي من الملف</option><option value="1">الأول متوسط</option>' +
      '<option value="2">الثاني متوسط</option><option value="3">الثالث متوسط</option>' +
      '<option value="4">الرابع إعدادي</option><option value="5">الخامس إعدادي</option>' +
      '<option value="6">السادس إعدادي</option></select></label>' +
      '<button class="rps-btn alt" id="rps-print">طباعة الحلول</button>' +
      '<button class="rps-btn alt" id="rps-copy">نسخ الحلول</button></div>' +
      '<p class="rps-note" id="rps-status">جاهز. الحل المؤكد يظهر بمصدره، والمشكوك فيه يُعلَّم «يحتاج تأكيدك»، وما لا مصدر له لا يُخترع له حل.</p></section>' +
      '<section class="rps-card" id="rps-ocr" style="display:none">' +
      '<p class="rps-note" id="rps-ocr-note"></p>' +
      '<div class="rps-row"><label>من صفحة <input type="number" id="rps-ocr-from" min="1" value="1" style="width:76px;padding:10px;border-radius:10px;border:1px solid #b9cec6;min-height:44px"></label>' +
      '<label>إلى صفحة <input type="number" id="rps-ocr-to" min="1" value="1" style="width:76px;padding:10px;border-radius:10px;border:1px solid #b9cec6;min-height:44px"></label>' +
      '<button class="rps-btn" id="rps-ocr-run">تشغيل OCR العربي</button>' +
      '<button class="rps-btn alt" id="rps-ocr-cancel" style="display:none">إلغاء</button></div>' +
      '<progress id="rps-ocr-prog" max="1" value="0" style="width:100%;height:14px;margin-top:12px"></progress>' +
      '<div id="rps-ocr-textwrap" style="display:none;margin-top:12px">' +
      '<label class="rps-note">نص OCR (قابل للتصحيح قبل الحل):</label>' +
      '<textarea id="rps-ocr-text" rows="10" style="width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid #b9cec6;font-size:15px;line-height:1.9"></textarea>' +
      '<div class="rps-row"><button class="rps-btn" id="rps-ocr-resolve">حل النص المصحّح</button></div></div></section>' +
      '<section id="rps-results"></section></div>';
    document.body.appendChild(panel);
    statusEl = panel.querySelector("#rps-status");
    resultsEl = panel.querySelector("#rps-results");
    gradeEl = panel.querySelector("#rps-grade");
    var fileEl = panel.querySelector("#rps-file"), drop = panel.querySelector("#rps-drop");
    panel.querySelector("#rps-close").onclick = function () { panel.style.display = "none"; };
    panel.querySelector("#rps-pick").onclick = function () { fileEl.click(); };
    fileEl.onchange = function (e) { handleFile(e.target.files[0]); };
    drop.ondragover = function (e) { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = function () { drop.classList.remove("over"); };
    drop.ondrop = function (e) { e.preventDefault(); drop.classList.remove("over"); handleFile(e.dataTransfer.files[0]); };
    panel.querySelector("#rps-print").onclick = function () { window.print(); };
    panel.querySelector("#rps-copy").onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(lastText); };
    panel.querySelector("#rps-ocr-run").onclick = runOcr;
    panel.querySelector("#rps-ocr-cancel").onclick = cancelOcr;
    panel.querySelector("#rps-ocr-resolve").onclick = function () { solve(panel.querySelector("#rps-ocr-text").value, gradeEl.value); };
    if (!BANK.length) statusEl.textContent = "تنبيه: بنك الأسئلة غير محمّل.";
  }
  window.__raadPdfSolver = { open: open, solve: solve, parse: parse, match: match, bank: BANK.length, ocrMaxPages: OCR_MAX_PAGES };
  open();
})();
