#!/usr/bin/env python3
"""Build the static GitHub Pages bundle from RaadTeacher/Resources/*.html.gz.b64."""

import argparse
import base64
import gzip
import hashlib
import json
import pathlib
import re
import shutil
import struct
import zlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
RESOURCES = ROOT / "RaadTeacher" / "Resources"
WEB_DIR = ROOT / "web"
PROGRAMS = ("sijilli", "generator", "lesson-plan")
SECRET_RE = re.compile(r"[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}|AIza[0-9A-Za-z_-]{30,}")
EXPECTED_BANK_QUESTIONS = 6034

# Web-only generator speed + PDF solver + lazy Arabic OCR (2027-01-01,
# raad approved all): the bank chunk is compact-encoded (dictionaries for
# repeated strings, default values dropped) with an exact-reconstruction
# assertion below, generator chunks are named by content hash and
# preloaded in parallel while the boot gate still executes them
# sequentially, shell icons/manifest are external files instead of
# base64 data URIs, and the "تحويل إلى أسئلة بالورقة" chunk is dropped
# from the WEB bundle only (the iOS resource keeps it untouched). The
# PDF-solver chunk, pdf.js and every OCR file are separate lazy payloads
# fetched only on demand, so opening the generator downloads zero bytes
# of them. Version stays 1.3.23.
BANK_DEFAULTS = {
    "years": [], "freq": 1, "recent": False, "newIdea": False,
    "newIdeaReason": "", "needsAnswer": False, "image": "", "imageUrl": "",
    "drawingNote": "", "midyearTag": "", "excluded": False,
}
BANK_DICT_COLS = ["chapter", "type", "answerSource", "source", "origin", "difficulty", "topic"]


def compact_bank(body: str) -> str:
    """Compact-encode the bank chunk; reconstruction must be exact."""
    bank = json.loads(body[body.index("=") + 1:].rstrip().rstrip(";"))
    qs = bank["questions"]
    if len(qs) != EXPECTED_BANK_QUESTIONS:
        raise SystemExit(f"compact bank: expected {EXPECTED_BANK_QUESTIONS} questions, got {len(qs)}")
    cols = list(qs[0].keys())
    dicts = {c: sorted(set(q[c] for q in qs)) for c in BANK_DICT_COLS}
    idx = {c: {v: i for i, v in enumerate(dicts[c])} for c in BANK_DICT_COLS}
    rows = []
    for q in qs:
        row = []
        for c in cols:
            v = q.get(c, BANK_DEFAULTS.get(c))
            if c in BANK_DEFAULTS and v == BANK_DEFAULTS[c]:
                row.append(None)
            elif c == "answerSource" and v == q.get("source"):
                row.append(-1)
            elif c in idx:
                row.append(idx[c][v])
            else:
                row.append(v)
        if "reviewStatus" in q:
            row.append(q["reviewStatus"])
        rows.append(row)
    # Exact reconstruction check (mirror of the JS decoder below).
    rec = []
    for row in rows:
        q = {}
        for i, c in enumerate(cols):
            v = row[i]
            if v is None:
                v = BANK_DEFAULTS[c]
            elif c == "answerSource" and v == -1:
                v = dicts["source"][row[cols.index("source")]]
            elif c in dicts:
                v = dicts[c][v]
            q[c] = v
        if len(row) > len(cols):
            q["reviewStatus"] = row[-1]
        rec.append(q)
    if rec != qs:
        raise SystemExit("compact bank: reconstruction mismatch, refusing to publish")
    payload = {"v": bank.get("version"), "g": bank.get("generatedAt"), "c": cols, "d": dicts, "r": rows}
    js = (
        "window.__BIOLOGY_STANDALONE__=(function(p){var D={years:[],freq:1,recent:false,"
        "newIdea:false,newIdeaReason:'',needsAnswer:false,image:'',imageUrl:'',drawingNote:'',"
        "midyearTag:'',excluded:false},si=p.c.indexOf('source'),qs=new Array(p.r.length);"
        "for(var i=0;i<p.r.length;i++){var row=p.r[i],q={};for(var k=0;k<p.c.length;k++){"
        "var c=p.c[k],v=row[k];if(v===null)v=D[c];"
        "else if(c==='answerSource'&&v===-1)v=p.d.source[row[si]];"
        "else if(p.d[c])v=p.d[c][v];q[c]=v;}"
        "if(row.length>p.c.length)q.reviewStatus=row[row.length-1];qs[i]=q;}"
        "return{version:p.v,generatedAt:p.g,questions:qs};})("
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ");"
    )
    print(f"PASS compact bank exact reconstruction ({len(qs)} questions, {len(js.encode()):,} bytes)")
    return js


# Lazy PDF-solver button (~1.1KB): the solver chunk, pdf.js and OCR
# files load only when raad presses it / asks for OCR, never on open.
# __PDF_SOLVER_FILE__ is stamped with the content-hash file name.
PDF_SOLVER_BUTTON = """
<script>
/* زر خانة حل PDF: القطعة ومكتبة قراءة PDF وOCR تُحمَّل كسولًا عند الضغط فقط، فلا تبطئ فتح المولّد */
(function(){var b=document.createElement("button");b.type="button";b.id="raad-pdf-solver-btn";b.textContent="حل أسئلة PDF";
b.style.cssText="position:fixed;left:12px;bottom:76px;z-index:99997;background:#2f6f63;color:#fff;border:0;border-radius:999px;padding:12px 20px;font-size:16px;font-weight:700;cursor:pointer;min-height:44px;box-shadow:0 4px 16px rgba(0,0,0,.25)";
b.onclick=function(){if(window.__raadPdfSolver){window.__raadPdfSolver.open();return;}
b.disabled=true;b.textContent="جارٍ فتح الخانة…";
var s=document.createElement("script");s.src="./__PDF_SOLVER_FILE__";
s.onload=function(){b.disabled=false;b.textContent="حل أسئلة PDF";};
s.onerror=function(){b.disabled=false;b.textContent="حل أسئلة PDF";alert("تعذّر تحميل خانة حل PDF، تحقق من الإنترنت ثم أعد المحاولة.");};
document.body.appendChild(s);};
function add(){if(document.documentElement.getAttribute("data-raad-boot")==="booted"){document.body.appendChild(b);}else setTimeout(add,300);}
add();})();
</script>
"""

# Lazy payloads copied verbatim (pdf-solver/pdfjs get content-hash names
# at build time; OCR files get versioned names so the persistent
# payload cache can never serve a stale library). Source paths are
# web/-relative, destination paths are output-relative.
PDF_SOLVER_FILE = ""  # stamped in main() with the content-hash name
OCR_PAYLOADS = {
    "ocr/tesseract.min.js": "ocr/tesseract-6.0.1.min.js",
    "ocr/worker.min.js": "ocr/worker-6.0.1.min.js",
    "ocr/tesseract-core-simd-lstm.wasm.js": "ocr/core-6.1.2/tesseract-core-simd-lstm.wasm.js",
    "ocr/tesseract-core-lstm.wasm.js": "ocr/core-6.1.2/tesseract-core-lstm.wasm.js",
    "ocr/ara.traineddata.gz.b64": "ocr/ara-4.0.0.traineddata.gz.b64",
}

# Generator boot gate (web only, since 1.3.16; kept in 1.3.22). The old shell loaded every chunk
# as a deferred script with an onerror "?r=1" retry: a retried bank chunk
# could arrive AFTER the app chunk had already run and thrown
# "bank not loaded", leaving the placeholder on screen forever, and the
# old watchdog never fired for the generator (it looked for #splash,
# which only sijilli has, or body text < 30 chars, while the generator
# placeholder alone is ~150 chars). This loader instead loads chunks
# strictly one by one, verifies the bank actually arrived (exact question
# count) before any app chunk runs, retries a failed chunk up to 3 times
# bypassing the cache (chunk-cache entry deleted first, then "?r=N",
# which sw.js treats as network-first), and if booting still fails it
# shows a rescue message whose reload button clears the generator chunk
# cache before reloading. Tokens __CHUNKS_JSON__ / __EXPECTED__ are
# replaced at build time.
GENERATOR_BOOT_LOADER = r"""
<script>
(function () {
  "use strict";
  var CHUNKS = __CHUNKS_JSON__;
  var EXPECTED = __EXPECTED__;
  var MAX_ATTEMPTS = 3;
  var ATTEMPT_TIMEOUT_MS = 30000;
  var BOOT_WAIT_MS = 10000;
  var STUCK_MS = 45000;
  var PLACEHOLDER_MARK = "جارٍ فتح البرنامج";
  var lastProgress = Date.now();
  var rescueShown = false;

  function setState(state) {
    try { document.documentElement.setAttribute("data-raad-boot", state); } catch (e) {}
  }
  function root() { return document.querySelector(".hatch-space-root"); }
  function booted() {
    var r = root();
    if (!r) return false;
    var t = r.textContent || "";
    return t.indexOf(PLACEHOLDER_MARK) === -1 && t.trim().length > 0 && r.children.length > 0;
  }
  function bankOk() {
    var b = window.__BIOLOGY_STANDALONE__;
    return !!b && Array.isArray(b.questions) && b.questions.length === EXPECTED;
  }
  function setStatus(text) {
    var r = root();
    if (!r) return;
    var el = document.getElementById("raad-boot-status");
    if (!el) {
      var host = r.querySelector("p") || r;
      el = document.createElement("span");
      el.id = "raad-boot-status";
      el.style.cssText = "display:block;margin-top:8px;font-size:14px;color:#0d6e63";
      host.appendChild(el);
    }
    el.textContent = text;
  }
  // Delete cached copies of one chunk (name given) or of every generator
  // chunk plus the generator shell (name null). Other programs' caches
  // are left untouched.
  function clearChunkCache(name) {
    if (!window.caches || !caches.keys) return Promise.resolve();
    return caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return caches.open(key).then(function (cache) {
          return cache.keys().then(function (reqs) {
            return Promise.all(reqs.map(function (req) {
              var path;
              try { path = new URL(req.url).pathname; } catch (e) { return null; }
              var hit = name
                ? path.slice(-(name.length + 1)) === "/" + name
                : /\/generator-(bank|app\d+)-[^\/]+\.js$/.test(path) ||
                  path.slice(-15) === "/generator.html";
              return hit ? cache.delete(req) : null;
            }));
          });
        }).catch(function () {});
      }));
    }).catch(function () {});
  }
  function loadChunk(chunk) {
    function attempt(n) {
      lastProgress = Date.now();
      setStatus(
        (chunk.bank ? "جارٍ تحميل بنك الأسئلة…" : "جارٍ تحميل البرنامج…") +
        (n > 1 ? " (محاولة " + n + " من " + MAX_ATTEMPTS + ")" : "")
      );
      var before = n > 1 ? clearChunkCache(chunk.name) : Promise.resolve();
      return before.then(function () {
        return new Promise(function (resolve, reject) {
          var s = document.createElement("script");
          s.async = false;
          var done = false;
          var timer = setTimeout(function () {
            if (done) return;
            done = true;
            s.onload = s.onerror = null;
            if (s.parentNode) s.parentNode.removeChild(s);
            reject(new Error("timeout " + chunk.name));
          }, ATTEMPT_TIMEOUT_MS);
          s.onload = function () {
            if (done) return;
            done = true;
            clearTimeout(timer);
            // The gate: never run the app on a missing/short bank.
            if (chunk.bank && !bankOk()) {
              reject(new Error("bank verify failed"));
              return;
            }
            lastProgress = Date.now();
            resolve();
          };
          s.onerror = function () {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject(new Error("load failed " + chunk.name));
          };
          s.src = "./" + chunk.name + (n > 1 ? "?r=" + n + "&t=" + Date.now() : "");
          document.body.appendChild(s);
        });
      }).catch(function (err) {
        if (n < MAX_ATTEMPTS) return attempt(n + 1);
        throw err;
      });
    }
    return attempt(1);
  }
  function showRescue() {
    if (rescueShown || booted()) return;
    rescueShown = true;
    setState("rescue");
    var d = document.createElement("div");
    d.id = "raad-boot-rescue";
    d.setAttribute("dir", "rtl");
    d.style.cssText = "position:fixed;inset:0;z-index:99999;background:#fff;color:#123;" +
      "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;" +
      "font-family:Tahoma,'Segoe UI',system-ui,sans-serif;padding:24px;text-align:center";
    var p = document.createElement("p");
    p.style.cssText = "font-size:18px;margin:0;line-height:1.9";
    p.textContent = "تعذّر تحميل مولّد الأسئلة وبنكه. تحقق من الإنترنت ثم اضغط إعادة التحميل؛ سيُمسح كاش قطع المولّد ويُحمَّل من جديد.";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "إعادة التحميل ومسح كاش القطع";
    btn.style.cssText = "font-size:17px;padding:12px 28px;border-radius:12px;border:0;background:#0d6e63;color:#fff;cursor:pointer";
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = "جارٍ مسح الكاش…";
      var go = function () {
        try {
          var u = new URL(window.location.href);
          u.searchParams.set("raad-reload", String(Date.now()));
          window.location.replace(u.toString());
        } catch (e) {
          window.location.replace(window.location.pathname + "?raad-reload=" + Date.now());
        }
      };
      clearChunkCache(null).then(go, go);
    };
    d.appendChild(p);
    d.appendChild(btn);
    document.body.appendChild(d);
  }
  function hideRescue() {
    var d = document.getElementById("raad-boot-rescue");
    if (d && d.parentNode) d.parentNode.removeChild(d);
    rescueShown = false;
  }
  // Guard: fires on a stuck placeholder / empty React root, not on body
  // text length (the placeholder alone is longer than the old threshold).
  var guard = setInterval(function () {
    if (booted()) {
      setState("booted");
      hideRescue();
      clearInterval(guard);
      return;
    }
    if (!rescueShown && Date.now() - lastProgress > STUCK_MS) showRescue();
  }, 1000);

  setState("loading");
  var chain = Promise.resolve();
  CHUNKS.forEach(function (chunk) {
    chain = chain.then(function () { return loadChunk(chunk); });
  });
  chain.then(function () {
    // All chunks ran; give React a bounded window to replace the
    // placeholder, then rescue instead of hanging silently.
    var deadline = Date.now() + BOOT_WAIT_MS;
    (function poll() {
      if (booted()) {
        setState("booted");
        hideRescue();
        clearInterval(guard);
        return;
      }
      if (Date.now() > deadline) { showRescue(); return; }
      setTimeout(poll, 250);
    })();
  }).catch(function () { showRescue(); });
})();
</script>
"""


def make_icon_png(size: int) -> bytes:
    """Render the teal/cream-book/gold-spine RaadTeacher icon at any square size."""
    rows = []
    # Scale the 1024x1024 coordinates from build-ipa.yml proportionally.
    scale = size / 1024.0
    for y in range(size):
        row = bytearray(b"\x00")
        sy = y / scale
        for x in range(size):
            sx = x / scale
            r, g, b = 13, 110, 99
            if 190 <= sx <= 834 and 300 <= sy <= 760:
                r, g, b = 250, 246, 231
            if 492 <= sx <= 532 and 280 <= sy <= 780:
                r, g, b = 201, 151, 43
            if 250 <= sx <= 450 and 400 <= sy <= 421:
                r, g, b = 13, 110, 99
            if 574 <= sx <= 774 and 400 <= sy <= 421:
                r, g, b = 13, 110, 99
            if 250 <= sx <= 450 and 500 <= sy <= 521:
                r, g, b = 13, 110, 99
            if 574 <= sx <= 774 and 500 <= sy <= 521:
                r, g, b = 13, 110, 99
            row.extend((r, g, b, 255))
        rows.append(bytes(row))

    raw = b"".join(rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, level=9))
        + chunk(b"IEND", b"")
    )


def compute_build_id() -> str:
    h = hashlib.sha256()
    for name in PROGRAMS:
        h.update((RESOURCES / f"{name}.html.gz.b64").read_bytes())
    for fname in ("index.html", "web-shell.js", "manifest.webmanifest", "sw.js", "altstore-source.json", "fonts.css", "pdf-solver.js", "pdfjs.mjs"):
        h.update((WEB_DIR / fname).read_bytes())
    for fname in OCR_PAYLOADS:
        h.update((WEB_DIR / fname).read_bytes())
    return h.hexdigest()[:10]


def verify_programs(decoded: dict[str, str]) -> None:
    def check(label: str, ok: bool, detail: str = "") -> None:
        status = "PASS" if ok else "FAIL"
        print(f"{status} {label}" + (f" ({detail})" if detail else ""))
        if not ok:
            raise SystemExit(f"Verification failed: {label}")

    for name in PROGRAMS:
        html = decoded[name]
        check(f"{name}.html non-empty & closed", len(html) > 1000 and "</html>" in html.lower(), f"{len(html)} chars")

    index_html = (WEB_DIR / "index.html").read_text(encoding="utf-8")
    check(
        "index cards match program versions",
        '<span class="card-version">1.2.17</span>' in index_html
        and '<span class="card-version">1.3.23</span>' in index_html
        and "6,034 سؤال" in index_html,
    )

    sij = decoded["sijilli"]
    gen = decoded["generator"]
    lp = decoded["lesson-plan"]

    check(
        "sijilli 1.2.17 same working save/share route as generator & lesson-plan (in-program file bar, prebuilt shareFile, direct navigator.share {files} only, no title (title drops the attachment in WhatsApp/Telegram), WhatsApp/Telegram/save buttons, download+target anchor; no parent handoff), latin pdf name, excel & 5MB guards",
        "الإصدار 1.2.17" in sij
        and 'content="1.2.17"' in sij
        and "1.2.16" not in sij
        and "__raadShareFile" not in sij
        and "handToParentShare" not in sij
        and "__raadDownload" not in sij
        and "__raadShareFile" not in index_html
        and "raad-share-bar" not in index_html
        and "sijilli-grades-" in sij
        and "sijilli-grades.pdf" in sij
        and "كشف-درجات-" not in sij
        and "مشاركة لواتساب" in sij
        and "مشاركة لتيليغرام" in sij
        and "حفظ في الملفات / مشاركة" in sij
        and "تنزيل الملف" in sij
        and "فتح الملف كاملًا" in sij
        and "pickShareFile" in sij
        and "shareReadyFile" in sij
        and "navigator.share({ files: [file] })" in sij and "title: filename" not in sij
        and 'download="' in sij and 'target="_blank" rel="noopener">⬇ تنزيل الملف</a>' in sij
        and '? "application/pdf"' in sij
        and "btn-telegram-publish" in sij
        and "مشاركة (واتساب وغيره)" in sij
        and "remedial-alert" in sij
        and 'vertical="middle"' not in sij
        and "excelSheetName" in sij
        and "MAX_IMPORT_BYTES" in sij
        and "-webkit-text-fill-color:#c62828" in sij
        and "تحميل قوائم (CSV/TXT)" in sij
        and "تحميل قوائم خارجية (ملغي)" not in sij
        and "dedupeStudents" in sij
        and sij.index("<sheetPr>") < sij.index("<sheetViews>")
        and sij.index("<pageMargins ") < sij.index("<pageSetup ")
        and not re.search(r"<pageSetup\b[^>]*fitToPage=", sij)
        and sij.index("<sheets>") < sij.index("<definedNames>"),
    )

    m = re.search(r"window\.__BIOLOGY_STANDALONE__=(\{.*?\});?\s*</script>", gen, re.S)
    check("generator standalone bank present", m is not None)
    bank = json.loads(m.group(1))
    qs = bank["questions"]
    check("generator question bank count", len(qs) == EXPECTED_BANK_QUESTIONS, str(len(qs)))
    unsolved = sum(1 for x in qs if x.get("needsAnswer")) + sum(
        1 for x in qs if not str(x.get("a") or "").strip()
    )
    check("generator zero unsolved", unsolved == 0, str(unsolved))
    check(
        "generator drawings present for lazy split",
        gen.count("data:image/jpeg;base64,") >= 44,
        f"jpegs={gen.count('data:image/jpeg;base64,')}",
    )
    # 1.3.22: answer space on the questions sheet is distributed by
    # item type (item.type, then branch kind/instruction): definition,
    # function/location and multiple-choice get inline space beside
    # the item (MCQ a small letter box), explain/enumerate/describe
    # get space below, drawing a blank white area sized to the
    # drawing and its labels, compare a blank two-column table, and
    # fill-in-the-blank no extra space. Space is compact, estimated
    # internally from solution length with per-type caps and no extra
    # lines, never showing any solution; the sheet flows over A4
    # pages (@page raad-aop, 10mm margins) without breaking an item
    # and its space. Multiple-choice was already available in type
    # selection and the grade-3 2026 وزاري template from the existing
    # bank (verified by actual generation), so generation is
    # unchanged. 1.3.21: raad corrected the one button: it converts
    # the sheet to expanded QUESTIONS the student answers on the same
    # sheet (never any solution on the sheet); the old solutions button
    # stays exactly as it was and alone shows solutions. The ten
    # paper features stay as they fit a questions sheet, without
    # touching generation or question pattern/order: per-question
    # manual space, print the expanded questions sheet alone (no
    # correction print in the paper panel/preview), numbered copies
    # with sijilli names when available on the device, page-limit
    # warning with suggested spacing, ruled/blank + line density,
    # save sheet by name and restore, leave any branch, enlarge
    # sheet font, shuffle the same questions, and a preview page
    # before printing or sharing. Removed answer-sheet/Blood/
    # simple-gen modes stay removed.
    check(
        "generator 1.3.22 questions-on-paper type-distributed compact blank space (inline definition/function/MCQ, below explain/enumerate, white drawing area, compare table, no extra blank space; no solutions on sheet) + A4 flow + ten paper features, generation & old solutions unchanged, removed modes absent",
        "1.3.23" in gen
        and "1.3.21" not in gen
        and "1.3.20" not in gen
        and "1.3.19" not in gen
        and gen.count("تحويل إلى أسئلة بالورقة") == 1
        and "تحويل إلى أجوبة بالورقة" not in gen
        and "raad-aop-sol" not in gen
        and "solutionHtml" not in gen
        and gen.count("إرجاع الورقة طبيعية") == 1
        and "__raadAnswerOnPaper" in gen
        and "raad-aop" in gen
        and "raad-aop-inline" in gen
        and "raad-aop-mcq" in gen
        and "raad-aop-draw" in gen
        and "raad-aop-compare" in gen
        and "raad-aop-blank" in gen
        and "data-aop-kind" in gen
        and "@page raad-aop{size:A4 portrait;margin:10mm}" in gen
        and "اختيار من متعدد" in gen
        and "المزيد: طباعة ونسخ وحفظ" in gen
        and "معاينة قبل الطباعة أو المشاركة" in gen
        and "طباعة ورقة الأسئلة" in gen
        and "طباعة الحلول (تصحيح)" not in gen
        and "ورقة التصحيح" not in gen
        and "نسخ مرقمة" in gen
        and "sijilli-portable-v1" in gen
        and "حد الأوراق" in gen
        and "خطوط مسطرة" in gen
        and "فراغ أبيض" in gen
        and "حفظ الورقة باسم" in gen
        and "raad-aop-saved-sheets-v1" in gen
        and "ترك هذا الفرع" in gen
        and "خط الورقة" in gen
        and "خلط ترتيب الأسئلة" in gen
        and "ورقة أسئلة وجواب" not in gen
        and "إجابة بنفس الورقة" not in gen
        and "__raadAnswerSheet" not in gen
        and "BLOOD_FALLBACK" not in gen
        and "WebAssembly" not in gen
        and "__raadSimpleGen" not in gen
        and "توليد بسيط" not in gen
        and "raad-simple-gen" not in gen
        and "qrcode" not in gen
        and "الدوران + الحلول" in gen
        and "ولّد الدورين مع الحلول" in gen
        and "موضوع واحد فقط (عزل)" in gen
        and "singleTopics" in gen
        and "حتى موضوع" in gen
        and "نوع خط الورقة وحجمه" in gen
        and "__raadFontBar" in gen
        and "__raadReceiveIntent" in gen
        and "localStorage.getItem" in gen
        and "__raadStorage" not in gen,
    )

    check(
        "lesson-plan 1.13.0 offline, saved-plan eval purification, strict chapter+topic gate, composite exclusion, hidden tags, fonts, annual backup & bridge markers",
        "الخطة اليومية والسنوية" in lp
        and "v1.13.0" in lp
        and "v1.12.0" not in lp
        and "تُستبعد كليًا" in lp
        and "نقّيت تقويم" in lp
        and "ما في سؤال وزاري مطابق" in lp
        and "بلا وسوم سنة ودور" in lp
        and "openExamScope" in lp
        and "annualFiles" in lp
        and "footerNote" in lp
        and "fonts.css" in lp
        and "x-goog-api-key" in lp
        and "gemini-3.5-flash-lite" in lp
        and "thinkingBudget" not in lp
        and "gemini-2.5-flash" not in lp
        and "?key=" not in lp
        and "@hatch/space-sdk" not in lp,
    )

    fonts_css = (WEB_DIR / "fonts.css").read_text(encoding="utf-8")
    app_fonts_css = (RESOURCES / "fonts.css").read_text(encoding="utf-8")
    families = sorted(set(re.findall(r"font-family: '([^']+)'", fonts_css)))
    check(
        "shared fonts.css 34 faces, 7 families, app == web",
        fonts_css.count("@font-face") == 34
        and len(families) == 7
        and fonts_css == app_fonts_css,
        ", ".join(families),
    )

    combined = sij + gen + lp
    check("zero embedded secrets", not SECRET_RE.search(combined))


def split_heavy_program(html: str, program: str, build_id: str, out_dir: pathlib.Path) -> str:
    """Split heavy inline payloads out of a program page (web only).

    The generator page was 10.4MB of HTML: a 4.4MB question-bank script,
    2.6MB of base64 drawing images inside the app bundle, and the bundle
    itself. The phone had to download, parse, and keep all of it in memory
    on every open, and the kept-alive iframe made every other program feel
    heavy too. Now the page is a small shell: the bank and app scripts are
    separate deferred files (parsed after first paint, cached on their
    own), and each drawing is a lazy image file fetched only when a
    solution actually shows it. File names carry the build id so a new
    publish never serves a stale bank from cache. The iOS resources are
    untouched; this transform runs only for the web bundle.
    """
    if program == "generator":
        assets_dir = out_dir / "assets"
        assets_dir.mkdir(parents=True, exist_ok=True)
        image_count = 0

        def extract_image(match: re.Match) -> str:
            nonlocal image_count
            key, payload = match.group(1), match.group(2)
            (assets_dir / f"gen-{key}.jpg").write_bytes(base64.b64decode(payload))
            image_count += 1
            return f'{key}:"./assets/gen-{key}.jpg"'

        html = re.sub(
            r'([A-Za-z0-9_]+):"data:image/jpeg;base64,([A-Za-z0-9+/=]+)"',
            extract_image,
            html,
        )
        if image_count < 44:
            raise SystemExit(f"generator image split failed: only {image_count} images extracted")
        print(f"PASS generator images split to lazy files ({image_count})")

    counter = 0
    generator_chunks: list[dict] = []
    dropped: list[str] = []

    def extract_script(match: re.Match) -> str:
        nonlocal counter
        attrs, body = match.group(1), match.group(2)
        if "src=" in attrs or not body.strip():
            return match.group(0)
        # Extract EVERY inline script, not only heavy ones: a small inline
        # script left behind runs during parsing, before the deferred
        # heavy scripts it may depend on, which can blank the program.
        # Deferred classic scripts and modules execute in document order.
        counter += 1
        is_bank = "__BIOLOGY_STANDALONE__" in body[:200]
        if program == "generator" and "__raadAnswerOnPaper" in body:
            # Web only: drop the whole "تحويل إلى أسئلة بالورقة" chunk
            # (button + ten paper features). The iOS resource is
            # untouched and keeps the feature.
            dropped.append(body)
            return ""
        if program == "generator":
            if is_bank:
                body = compact_bank(body)
            digest = hashlib.sha256(body.encode("utf-8")).hexdigest()[:10]
            name = f"{program}-{'bank' if is_bank else f'app{counter}'}-{digest}.js"
        elif is_bank:
            name = f"{program}-bank-{build_id}.js"
        else:
            name = f"{program}-app{counter}-{build_id}.js"
        (out_dir / name).write_text(body, encoding="utf-8")
        if program == "generator":
            # No static defer tags for the generator: the boot gate below
            # loads chunks sequentially and verifies the bank first (the
            # old onerror "?r=1" retry could deliver the bank after the
            # app chunk had already thrown). All generator chunks are
            # classic scripts; a module here would need loader support.
            if 'type="module"' in attrs:
                raise SystemExit("generator module script needs boot-loader support")
            generator_chunks.append({"name": name, "bank": is_bank})
            return ""
        retry = " onerror=\"this.onerror=null;this.src=this.src+'?r=1'\""
        if 'type="module"' in attrs:
            return f'<script type="module" crossorigin src="./{name}"{retry}></script>'
        return f'<script defer src="./{name}"{retry}></script>'

    html = re.sub(r"<script([^>]*)>(.*?)</script>", extract_script, html, flags=re.S)
    if program == "generator":
        if not generator_chunks or not generator_chunks[0]["bank"]:
            raise SystemExit("generator boot gate: bank chunk is not first")
        if sum(1 for c in generator_chunks if c["bank"]) != 1:
            raise SystemExit("generator boot gate: expected exactly one bank chunk")
        loader = GENERATOR_BOOT_LOADER.replace(
            "__CHUNKS_JSON__", json.dumps(generator_chunks)
        ).replace("__EXPECTED__", str(EXPECTED_BANK_QUESTIONS))
        if "__CHUNKS_JSON__" in loader or "__EXPECTED__" in loader:
            raise SystemExit("generator boot gate: unreplaced loader token")
        if "</body>" not in html:
            raise SystemExit("generator boot gate: no </body> to attach loader")
        html = html.replace("</body>", loader + "</body>", 1)
        # Build-time proof the racy/dead paths are gone from the shell.
        for marker in ("data-raad-boot", "raad-boot-rescue", "bank verify failed"):
            if marker not in html:
                raise SystemExit(f"generator boot gate missing marker: {marker}")
        if "?r=1" in html or f'<script defer src="./generator-' in html:
            raise SystemExit("generator shell still has racy defer/onerror chunk tags")
        print(
            f"PASS generator boot gate ({len(generator_chunks)} chunks sequential, "
            f"bank verified == {EXPECTED_BANK_QUESTIONS} before app, 3 cache-bypass retries)"
        )
        if len(dropped) != 1 or "تحويل إلى أسئلة بالورقة" not in dropped[0]:
            raise SystemExit(
                f"web answer-on-paper removal: expected exactly 1 dropped chunk "
                f"carrying the feature, got {len(dropped)}"
            )
        # External icons/manifest instead of base64 data URIs in the shell.
        html = re.sub(r'<link rel="manifest" href="data:[^"]+" />',
                      '<link rel="manifest" href="./manifest.webmanifest" />', html)
        html = re.sub(r'<link rel="icon" type="image/png" sizes="192x192" href="data:[^"]+" />',
                      '<link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png" />', html)
        html = re.sub(r'<link rel="apple-touch-icon" sizes="180x180" href="data:[^"]+" />',
                      '<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png" />', html)
        # Parallel preload (download) of every chunk; the boot gate still
        # executes them sequentially and verifies the bank first.
        preload = "\n".join(
            f'<link rel="preload" as="script" href="./{c["name"]}" '
            f'fetchpriority="{"high" if c["bank"] or "app6" in c["name"] else "low"}" />'
            for c in generator_chunks
        )
        html = html.replace("</head>", preload + "\n</head>", 1)
        # Lazy PDF-solver button after the boot gate.
        button = PDF_SOLVER_BUTTON.replace("__PDF_SOLVER_FILE__", PDF_SOLVER_FILE)
        if "__PDF_SOLVER_FILE__" in button:
            raise SystemExit("pdf solver button: unreplaced file token")
        html = html.replace("</body>", button + "</body>", 1)
        # Output gates: the removed feature and lazy payloads must not
        # leak into the shell (zero OCR/PDF bytes on generator open).
        for marker in ("تحويل إلى أسئلة بالورقة", "__raadAnswerOnPaper", "ocr/", "tesseract"):
            if marker in html:
                raise SystemExit(f"generator shell must not contain {marker!r}")
        if 'rel="preload"' not in html or "raad-pdf-solver-btn" not in html:
            raise SystemExit("generator shell missing preload links or PDF button")
        print("PASS web answer-on-paper chunk dropped, preload + external icons + lazy PDF button in shell")
        print(f"PASS {program} scripts split in order ({counter} files), shell {len(html):,} chars")
        return html
    # Blank-page watchdog: if the app scripts failed to load/boot (mixed
    # old/new cache on the phone), never leave a silent white page.
    watchdog = (
        "<script>(function(){setTimeout(function(){"
        "var s=document.getElementById('splash');"
        "var stuck=s&&!s.classList.contains('hide')&&getComputedStyle(s).display!=='none';"
        "var empty=!document.body||document.body.innerText.trim().length<30;"
        "if(!stuck&&!empty)return;"
        "var d=document.createElement('div');"
        "d.setAttribute('dir','rtl');"
        "d.style.cssText='position:fixed;inset:0;z-index:99999;background:#fff;color:#123;"
        "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;"
        "font-family:sans-serif;padding:24px;text-align:center';"
        "d.innerHTML='<p style=\"font-size:18px;margin:0\">تعذّر تحميل البرنامج. تحقق من الإنترنت ثم أعد المحاولة.</p>'"
        "+'<button style=\"font-size:17px;padding:12px 28px;border-radius:12px;border:0;"
        "background:#0d6e63;color:#fff\" onclick=\"location.reload()\">إعادة التحميل</button>';"
        "document.body.appendChild(d);"
        "},9000);})();</script>"
    )
    if "</body>" in html:
        html = html.replace("</body>", watchdog + "</body>", 1)
    print(f"PASS {program} scripts split in order ({counter} files), shell {len(html):,} chars")
    return html


def inject_web_shell(html: str, program: str, build_id: str) -> str:
    low = html.lower()
    head_idx = low.find("</head>")
    body_idx = low.find("<body")
    if not (0 < head_idx < body_idx):
        raise SystemExit(f"Invalid HTML head/body layout for {program}: head={head_idx}, body={body_idx}")

    parts = []
    if 'href="./apple-touch-icon.png"' not in html:
        parts.append('<link rel="apple-touch-icon" href="./apple-touch-icon.png" />')
    parts.append(f'<script src="./web-shell.js?v={build_id}" data-raad-program="{program}"></script>')
    snippet = "\n" + "\n".join(parts) + "\n"
    return html[:head_idx] + snippet + html[head_idx:]


def app_version() -> tuple[str, str]:
    """Read the single source of truth for the shipped app version."""
    text = (ROOT / "project.yml").read_text(encoding="utf-8")
    version = re.search(r'MARKETING_VERSION:\s*"([^"]+)"', text)
    build = re.search(r'CURRENT_PROJECT_VERSION:\s*"([^"]+)"', text)
    if not version or not build:
        raise SystemExit("project.yml is missing MARKETING_VERSION or CURRENT_PROJECT_VERSION")
    return version.group(1), build.group(1)


def sync_altstore_source(content: str, version: str, build: str) -> str:
    """Keep the AltStore source on the same version as the app.

    Only the version fields are rewritten here; the IPA size is written by
    the build workflow once the archive exists.
    """
    data = json.loads(content)
    entry = data["apps"][0]["versions"][0]
    entry["version"] = version
    entry["buildVersion"] = build
    entry["downloadURL"] = (
        "https://github.com/t1148365-creator/raad-teacher-app/releases/download/"
        f"v{version}/RaadTeacher-{version}-unsigned.ipa"
    )
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out_dir", nargs="?", default="_site", help="Output directory (default: _site)")
    parser.add_argument("--build-id", default="", help="Cache-busting build identifier")
    args = parser.parse_args()

    out_dir = pathlib.Path(args.out_dir)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir

    build_id = (args.build_id or compute_build_id()).strip()
    if not re.match(r"^[A-Za-z0-9._-]+$", build_id):
        raise SystemExit(f"Invalid build id: {build_id}")

    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    decoded: dict[str, str] = {}
    for name in PROGRAMS:
        src = RESOURCES / f"{name}.html.gz.b64"
        raw_bytes = gzip.decompress(base64.b64decode(src.read_bytes()))
        decoded[name] = raw_bytes.decode("utf-8")

    verify_programs(decoded)

    # Lazy PDF/OCR payloads: content-hash names for the solver + pdf.js
    # (the solver source carries a __PDFJS_FILE__ token stamped here),
    # versioned names for OCR. None of them is referenced by the
    # generator shell except the solver file name inside the button's
    # click handler, so opening the generator fetches none of them.
    global PDF_SOLVER_FILE
    pdfjs_body = (WEB_DIR / "pdfjs.mjs").read_bytes()
    pdfjs_name = f"pdfjs-{hashlib.sha256(pdfjs_body).hexdigest()[:10]}.mjs"
    (out_dir / pdfjs_name).write_bytes(pdfjs_body)
    solver_src = (WEB_DIR / "pdf-solver.js").read_text(encoding="utf-8")
    if "__PDFJS_FILE__" not in solver_src:
        raise SystemExit("pdf-solver.js missing __PDFJS_FILE__ token")
    solver_body = solver_src.replace("__PDFJS_FILE__", pdfjs_name)
    PDF_SOLVER_FILE = f"pdf-solver-{hashlib.sha256(solver_body.encode('utf-8')).hexdigest()[:10]}.js"
    (out_dir / PDF_SOLVER_FILE).write_text(solver_body, encoding="utf-8")
    for src_rel, dst_rel in OCR_PAYLOADS.items():
        src_path = WEB_DIR / src_rel
        if not src_path.is_file():
            raise SystemExit(f"missing lazy OCR payload: web/{src_rel}")
        dst_path = out_dir / dst_rel
        dst_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_path, dst_path)
    print(f"PASS lazy PDF/OCR payloads emitted ({PDF_SOLVER_FILE}, {pdfjs_name}, {len(OCR_PAYLOADS)} OCR files)")

    for name in PROGRAMS:
        split = split_heavy_program(decoded[name], name, build_id, out_dir)
        injected = inject_web_shell(split, name, build_id)
        (out_dir / f"{name}.html").write_text(injected, encoding="utf-8")

    version, build = app_version()
    for fname in ("index.html", "web-shell.js", "manifest.webmanifest", "sw.js", "altstore-source.json", "fonts.css"):
        content = (WEB_DIR / fname).read_text(encoding="utf-8")
        if fname in ("sw.js", "index.html", "web-shell.js"):
            content = content.replace("__BUILD_ID__", build_id)
        if fname in ("index.html", "web-shell.js"):
            content = content.replace("__APP_VERSION__", version)
        if fname == "altstore-source.json":
            content = sync_altstore_source(content, version, build)
        for placeholder in ("__BUILD_ID__", "__APP_VERSION__"):
            if placeholder in content:
                raise SystemExit(f"Unreplaced {placeholder} left in {fname}")
        (out_dir / fname).write_text(content, encoding="utf-8")

    for filename, size in (
        ("apple-touch-icon.png", 180),
        ("icon-192.png", 192),
        ("icon-512.png", 512),
    ):
        (out_dir / filename).write_bytes(make_icon_png(size))

    (out_dir / "assets").mkdir(parents=True, exist_ok=True)
    (out_dir / "assets" / "version.json").write_text('{"version": "1.3.23"}\n', encoding="utf-8")

    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    # Final output gates (web bundle): removed feature absent from every
    # emitted program file, lazy payloads present, bank chunk emitted.
    for emitted in sorted(out_dir.glob("*.html")) + sorted(out_dir.glob("generator-*.js")):
        text = emitted.read_text(encoding="utf-8")
        if "تحويل إلى أسئلة بالورقة" in text or "__raadAnswerOnPaper" in text:
            raise SystemExit(f"removed answer-on-paper feature leaked into {emitted.name}")
    bank_files = sorted(out_dir.glob("generator-bank-*.js"))
    if len(bank_files) != 1:
        raise SystemExit(f"expected exactly one generator bank chunk, got {len(bank_files)}")
    for rel in [PDF_SOLVER_FILE] + list(OCR_PAYLOADS.values()):
        if not (out_dir / rel).is_file():
            raise SystemExit(f"lazy payload missing from output: {rel}")
    print("PASS output gates: answer-on-paper absent, one bank chunk, lazy PDF/OCR payloads present")

    sw_built = (out_dir / "sw.js").read_text(encoding="utf-8")
    for block in ("CORE_ASSETS", "PROGRAM_ASSETS"):
        m_sw = re.search(rf"const\s+{block}\s*=\s*\[(.*?)\];", sw_built, re.S)
        if not m_sw:
            raise SystemExit(f"sw.js missing {block}")
        for rel in re.findall(r'"([^"]+)"', m_sw.group(1)):
            if rel == "./":
                continue
            target = out_dir / rel.removeprefix("./")
            if not target.is_file():
                raise SystemExit(f"sw.js {block} references missing file: {rel}")

    print(f"PASS sw.js precache assets verified")
    print(f"PASS emitted assets/version.json (1.3.23)")
    print(f"PASS built {out_dir} with build_id={build_id}")
    for entry in sorted(out_dir.iterdir()):
        print(f"  - {entry.name}: {entry.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
