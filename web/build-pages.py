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
        '<span class="card-version">1.2.12</span>' in index_html
        and '<span class="card-version">1.3.15</span>' in index_html
        and "6,012 سؤال" in index_html,
    )

    sij = decoded["sijilli"]
    gen = decoded["generator"]
    lp = decoded["lesson-plan"]

    check(
        "sijilli 1.2.12 restored, excel & 5MB guards",
        "الإصدار 1.2.12" in sij
        and 'content="1.2.12"' in sij
        and "btn-telegram-publish" in sij
        and "مشاركة (واتساب وغيره)" in sij
        and "remedial-alert" in sij
        and 'vertical="middle"' not in sij
        and "excelSheetName" in sij
        and "MAX_IMPORT_BYTES" in sij
        and "-webkit-text-fill-color:#c62828" in sij
        and "تحميل قوائم (CSV/TXT)" in sij
        and "تحميل قوائم خارجية (ملغي)" not in sij
        and "dedupeStudents" in sij,
    )

    m = re.search(r"window\.__BIOLOGY_STANDALONE__=(\{.*?\});?\s*</script>", gen, re.S)
    check("generator standalone bank present", m is not None)
    bank = json.loads(m.group(1))
    qs = bank["questions"]
    check("generator question bank count", len(qs) == 6012, str(len(qs)))
    unsolved = sum(1 for x in qs if x.get("needsAnswer")) + sum(
        1 for x in qs if not str(x.get("a") or "").strip()
    )
    check("generator zero unsolved", unsolved == 0, str(unsolved))
    check(
        "generator drawings present for lazy split",
        gen.count("data:image/jpeg;base64,") >= 44,
        f"jpegs={gen.count('data:image/jpeg;base64,')}",
    )
    check(
        "generator runtime & bridge markers",
        "1.3.15" in gen
        and "1.3.14" not in gen
        and "1.3.13" not in gen
        and "ورقة أسئلة وجواب بنفس الورقة" in gen
        and "إجابة بنفس الورقة" in gen
        and "رجوع للأسئلة كاملة" in gen
        and "__raadAnswerSheet" in gen
        and "__raadSimpleGen" not in gen
        and "توليد بسيط" not in gen
        and "raad-simple-gen" not in gen
        and "qrcode" not in gen
        and "معاينة الحلول" in gen
        and "تنزيل الحلول" in gen
        and "نفس النمط فقط ومن نفس الفصل" in gen
        and "BLOOD_FALLBACK" in gen
        and "موضوع واحد فقط (عزل)" in gen
        and "singleTopics" in gen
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
        if "__BIOLOGY_STANDALONE__" in body[:200]:
            name = f"{program}-bank-{build_id}.js"
        else:
            name = f"{program}-app{counter}-{build_id}.js"
        (out_dir / name).write_text(body, encoding="utf-8")
        retry = " onerror=\"this.onerror=null;this.src=this.src+'?r=1'\""
        if 'type="module"' in attrs:
            return f'<script type="module" crossorigin src="./{name}"{retry}></script>'
        return f'<script defer src="./{name}"{retry}></script>'

    html = re.sub(r"<script([^>]*)>(.*?)</script>", extract_script, html, flags=re.S)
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

    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    print(f"PASS built {out_dir} with build_id={build_id}")
    for entry in sorted(out_dir.iterdir()):
        print(f"  - {entry.name}: {entry.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
