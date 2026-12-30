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
    for fname in ("index.html", "web-shell.js", "manifest.webmanifest", "sw.js", "altstore-source.json", "fonts.css"):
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
        and "6,012 سؤال" in index_html,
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
        if is_bank:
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
