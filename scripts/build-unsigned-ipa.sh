#!/usr/bin/env bash
# RaadTeacher - unsigned IPA builder.
#
# One implementation, three homes:
#   1. a Mac with Xcode          -> bash scripts/build-unsigned-ipa.sh
#   2. Codemagic (codemagic.yaml) -> same command, artifacts from dist/
#   3. this sandbox               -> bash scripts/build-unsigned-ipa.sh --verify-only
#
# It performs exactly what .github/workflows/build-ipa.yml performs, with the
# same resource gates, the same icon rule (alpha channel, not colour type) and
# the same version consistency checks, so a build that passes here is the same
# artifact the workflow would have produced.
#
# Exit code 0 = every check passed and (in build mode) an IPA exists in dist/.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

MODE="build"
case "${1:-}" in
  --verify-only) MODE="verify" ;;
  --help|-h)
    sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  "") ;;
  *) echo "unknown option: $1" >&2; exit 2 ;;
esac

RES="RaadTeacher/Resources"
DIST="dist"
WORK="build/local"
mkdir -p "$RES" "$DIST" "$WORK"

PASS=0
fail() { printf 'FAIL %s\n' "$*" >&2; exit 1; }
ok()   { PASS=$((PASS + 1)); printf 'PASS %s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }

# ---------------------------------------------------------------- 1. decode
step "1/6 decode embedded programs"
python3 - "$RES" <<'PY'
import base64, gzip, os, sys

res = sys.argv[1]
for name in ("generator", "sijilli", "lesson-plan"):
    src = os.path.join(res, name + ".html.gz.b64")
    if not os.path.exists(src):
        sys.exit("FAIL missing " + src)
    blob = base64.b64decode("".join(open(src, encoding="ascii").read().split()))
    try:
        data = gzip.decompress(blob)
    except OSError as exc:
        sys.exit("FAIL " + src + " is not gzip after base64: " + str(exc))
    out = os.path.join(res, name + ".html")
    with open(out, "wb") as handle:
        handle.write(data)
    print("PASS %s.html %d bytes" % (name, len(data)))
PY

# ---------------------------------------------------------------- 2. guards
step "2/6 resource gates (identical to the workflow)"
G()  { grep -qF -- "$1" "$2" || fail "$(basename "$2"): missing $1"; }
N()  { if grep -qF -- "$1" "$2"; then fail "$(basename "$2"): forbidden $1"; fi }

S="$RES/sijilli.html"; G2="$RES/generator.html"; L="$RES/lesson-plan.html"

for f in "$G2" "$S" "$L"; do
  test -s "$f" || fail "$f is empty"
  grep -qi '</html>' "$f" || fail "$(basename "$f") has no closing </html>"
done
ok "three bundles decode to non-empty complete HTML"

# Sijilli 1.2.17
G 'الإصدار 1.2.17' "$S"
G 'content="1.2.17"' "$S"
N '1.2.16' "$S"
G 'btn-telegram-publish' "$S"
G 'مشاركة (واتساب وغيره)' "$S"
N 'vertical="middle"' "$S"
G 'excelSheetName' "$S"
G 'MAX_IMPORT_BYTES' "$S"
G 'function gradeCells' "$S"
G 'function splitCells' "$S"
G 'dedupeStudents' "$S"
G 'sijilli-grades.pdf' "$S"
G '-webkit-text-fill-color:#c62828' "$S"
python3 - "$S" <<'PYEOF'
import re, sys
sij = open(sys.argv[1], encoding="utf-8").read()
assert sij.index("<sheetPr>") < sij.index("<sheetViews>"), "FAIL sijilli sheetPr must precede sheetViews"
assert sij.index("<pageMargins ") < sij.index("<pageSetup "), "FAIL sijilli pageMargins must precede pageSetup"
assert not re.search(r"<pageSetup\b[^>]*fitToPage=", sij), "FAIL sijilli pageSetup must not contain fitToPage"
assert sij.index("<sheets>") < sij.index("<definedNames>"), "FAIL sijilli sheets must precede definedNames"
print("PASS sijilli OOXML element order")
PYEOF
ok "sijilli 1.2.17 gates (publish buttons, Excel XML & OOXML order, 5MB import guard, grade parsers, dedupeStudents, latin PDF)"

# Generator 1.3.23 (bank 6034, 0 unsolved, >=44 JPEGs)
G '1.3.23' "$G2"
N '1.3.21' "$G2"
G '__raadAnswerOnPaper' "$G2"
G 'نوع خط الورقة وحجمه' "$G2"
N './assets/' "$G2"
G 'localStorage.getItem' "$G2"
N '__raadStorage' "$G2"
python3 - "$G2" <<'PYEOF'
import json, re, sys
gen = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r"window\.__BIOLOGY_STANDALONE__=(\{.*?\});?\s*</script>", gen, re.S)
assert m is not None, "FAIL generator standalone bank missing"
bank = json.loads(m.group(1))
qs = bank["questions"]
assert len(qs) == 6034, f"FAIL generator bank count {len(qs)} != 6034"
unsolved = sum(1 for x in qs if x.get("needsAnswer")) + sum(1 for x in qs if not str(x.get("a") or "").strip())
assert unsolved == 0, f"FAIL generator unsolved={unsolved}"
jpegs = gen.count("data:image/jpeg;base64,")
assert jpegs >= 44, f"FAIL generator jpegs={jpegs} < 44"
print(f"PASS generator bank count={len(qs)} unsolved={unsolved} jpegs={jpegs}")
PYEOF
ok "generator 1.3.23 gates (6034 bank, 0 unsolved, >=44 JPEGs, AOP, native storage, no ./assets/, no legacy storage key)"

# Lesson plan 1.13.0
G 'الخطة اليومية والسنوية' "$L"
G 'v1.13.0' "$L"
G 'تُستبعد كليًا' "$L"
G 'نقّيت تقويم' "$L"
G 'ما في سؤال وزاري مطابق' "$L"
G 'بلا وسوم سنة ودور' "$L"
N 'v1.12.0' "$L"
G 'annualFiles' "$L"
G 'footerNote' "$L"
G 'fonts.css' "$L"
G 'x-goog-api-key' "$L"
G 'gemini-3.5-flash-lite' "$L"
N 'thinkingBudget' "$L"
N 'gemini-2.5-flash' "$L"
N '@hatch/space-sdk' "$L"
N '?key=' "$L"
ok "lesson-plan 1.13.0 gates (saved-plan eval purification, strict chapter+topic gate, composite exclusion, hidden tags, fonts, footerNote, annual backup, Gemini header key, no Hatch SDK)"

# Shared fonts.css: 34 faces, 7 open families, in app resources and web/
test -s "$RES/fonts.css" || fail "$RES/fonts.css missing"
test -s "web/fonts.css" || fail "web/fonts.css missing"
cmp -s "$RES/fonts.css" "web/fonts.css" || fail "fonts.css differs between app resources and web/"
python3 - <<'PYEOF'
import re, sys
css = open("RaadTeacher/Resources/fonts.css", encoding="utf-8").read()
faces = css.count("@font-face")
families = sorted(set(re.findall(r"font-family: '([^']+)'", css)))
if faces != 34 or len(families) != 7:
    sys.exit("FAIL fonts.css faces=%d families=%s" % (faces, families))
print("PASS fonts.css 34 faces, 7 families: " + ", ".join(families))
PYEOF
ok "shared fonts.css gates (34 faces, 7 families, app == web)"
grep -qF 'fonts.css' RaadTeacher/AppStore.swift || fail "LocalSchemeHandler does not serve fonts.css"
grep -qF '"text/css"' RaadTeacher/AppStore.swift || fail "fonts.css is not served as text/css"
ok "LocalSchemeHandler serves fonts.css as text/css"

# no credential anywhere
if grep -qE '[0-9]{8,10}:AA[A-Za-z0-9_-]{30,}|AIza[0-9A-Za-z_-]{30,}' "$G2" "$S" "$L"; then
  fail "a credential pattern was found in a shipped bundle"
fi
ok "no credential baked into any bundle"

# ---------------------------------------------------------------- 3. version
step "3/6 version consistency (project.yml <-> app <-> web <-> AltStore)"
VERSION="$(sed -n 's/.*MARKETING_VERSION: *"\([^"]*\)".*/\1/p' project.yml | head -1)"
BUILD="$(sed -n 's/.*CURRENT_PROJECT_VERSION: *"\([^"]*\)".*/\1/p' project.yml | head -1)"
test -n "$VERSION" || fail "project.yml: MARKETING_VERSION missing"
test -n "$BUILD" || fail "project.yml: CURRENT_PROJECT_VERSION missing"

APP_VER="$(sed -n 's/.*static let app = "\([^"]*\)".*/\1/p' RaadTeacher/RaadTeacherApp.swift | head -1)"
test "$APP_VER" = "$VERSION" || fail "AppVersion.app is $APP_VER but project.yml is $VERSION"
ok "AppVersion.app = $VERSION"

grep -qF "الإصدار $VERSION · نسخة الويب" web/index.html \
  || fail "web/index.html: version pill does not show $VERSION"
ok "web/index.html pill = $VERSION"

python3 - "$VERSION" "$BUILD" <<'PY'
import json, sys
want_version, want_build = sys.argv[1], sys.argv[2]
src = json.load(open("web/altstore-source.json", encoding="utf-8"))
entry = (src["apps"][0].get("versions") or [{}])[0]
if entry.get("version") != want_version:
    sys.exit("FAIL altstore-source.json version %r != %r" % (entry.get("version"), want_version))
if str(entry.get("buildVersion")) != str(want_build):
    sys.exit("FAIL altstore-source.json buildVersion %r != %r" % (entry.get("buildVersion"), want_build))
if not isinstance(entry.get("size"), int) or entry["size"] < 100000:
    sys.exit("FAIL altstore-source.json size is unset")
print("PASS altstore-source.json %s (%s) size=%d" % (entry["version"], entry["buildVersion"], entry["size"]))
PY
ok "version $VERSION ($BUILD) agrees in all four places"

# ---------------------------------------------------------------- 4. icon
step "4/6 icon rule (alpha channel, not colour type)"
python3 - <<'PY'
import json, os, struct, sys

icon_dir = "RaadTeacher/Assets.xcassets/AppIcon.appiconset"
manifest = json.load(open(os.path.join(icon_dir, "Contents.json"), encoding="utf-8"))
names = [e.get("filename") for e in manifest.get("images") or [] if e.get("filename")]
if not names:
    sys.exit("FAIL AppIcon Contents.json references no icon file")
path = os.path.join(icon_dir, names[0])
if not os.path.exists(path):
    sys.exit("FAIL " + path + " is missing")
blob = open(path, "rb").read()
if blob[:8] != b"\x89PNG\r\n\x1a\n":
    sys.exit("FAIL " + path + " is not a PNG")
width, height, depth, colour = struct.unpack(">IIBB", blob[16:26])

def alpha_problem(data):
    colour = struct.unpack(">IIBB", data[16:26])[3]
    if colour in (4, 6):
        return "colourType=" + str(colour) + " carries an alpha channel"
    if colour == 3:
        pos = 8
        while pos + 8 <= len(data):
            length = struct.unpack(">I", data[pos:pos + 4])[0]
            kind = data[pos + 4:pos + 8]
            if kind == b"tRNS":
                return "colourType=3 carries a tRNS chunk"
            if kind in (b"IDAT", b"IEND"):
                break
            pos += 12 + length
    return ""

if (width, height) != (1024, 1024) or depth != 8:
    sys.exit("FAIL %s: %dx%d depth=%d; App Store needs 1024x1024 8-bit"
             % (path, width, height, depth))
problem = alpha_problem(blob)
if problem:
    sys.exit("FAIL " + path + ": " + problem + " (ITMS-90717)")
print("PASS %dx%d depth=%d colourType=%d has no alpha channel" % (width, height, depth, colour))
PY
ok "AppIcon is 1024x1024 8-bit with no alpha"

if [ "$MODE" = "verify" ]; then
  printf '\n%d checks passed (verify-only: no Xcode required)\n' "$PASS"
  exit 0
fi

# ---------------------------------------------------------------- 5. build
step "5/6 build (Xcode, unsigned)"
[ "$(uname -s)" = "Darwin" ] || fail "a full build needs macOS + Xcode; run --verify-only elsewhere"
command -v xcodebuild >/dev/null 2>&1 || fail "xcodebuild not found; install Xcode and select it with xcode-select"
command -v xcodegen  >/dev/null 2>&1 || fail "xcodegen not found; run: brew install xcodegen"
xcodebuild -version
sw_vers

xcodegen generate

rm -rf "$WORK"
mkdir -p "$WORK"
set -o pipefail
xcodebuild \
  -project RaadTeacher.xcodeproj \
  -scheme RaadTeacher \
  -configuration Release \
  -sdk iphoneos \
  -derivedDataPath "$WORK" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  build 2>&1 | tee "$WORK/build.log" | tail -30
ok "xcodebuild finished"

APP="$WORK/Build/Products/Release-iphoneos/RaadTeacher.app"
test -d "$APP" || fail "$APP was not produced"
for f in generator.html sijilli.html lesson-plan.html fonts.css; do
  test -f "$APP/$f" || fail "$f is not inside the built app"
done
test "$(plutil -extract CFBundleShortVersionString raw "$APP/Info.plist")" = "$VERSION" \
  || fail "built app version != $VERSION"
test "$(plutil -extract CFBundleVersion raw "$APP/Info.plist")" = "$BUILD" \
  || fail "built app build != $BUILD"
test "$(plutil -extract CFBundleIdentifier raw "$APP/Info.plist")" = "com.raad.teacher" \
  || fail "built app bundle id != com.raad.teacher"
plutil -extract NSCameraUsageDescription raw "$APP/Info.plist" >/dev/null || fail "NSCameraUsageDescription missing"
plutil -extract NSPhotoLibraryUsageDescription raw "$APP/Info.plist" >/dev/null || fail "NSPhotoLibraryUsageDescription missing"
ok "built Info.plist is $VERSION ($BUILD) com.raad.teacher"

# ---------------------------------------------------------------- 6. package
step "6/6 package + report"
IPA_NAME="RaadTeacher-$VERSION-unsigned.ipa"
rm -rf "$WORK/Payload"
mkdir -p "$WORK/Payload"
cp -R "$APP" "$WORK/Payload/"
( cd "$WORK" && zip -qry "$ROOT/$DIST/$IPA_NAME" Payload )
test -s "$DIST/$IPA_NAME" || fail "$DIST/$IPA_NAME was not produced"

python3 - "$DIST/$IPA_NAME" "$VERSION" "$BUILD" <<'PY'
import hashlib, os, sys, zipfile

path, version, build = sys.argv[1], sys.argv[2], sys.argv[3]
z = zipfile.ZipFile(path)
names = z.namelist()
required = [
    "Payload/RaadTeacher.app/Info.plist",
    "Payload/RaadTeacher.app/RaadTeacher",
    "Payload/RaadTeacher.app/generator.html",
    "Payload/RaadTeacher.app/sijilli.html",
    "Payload/RaadTeacher.app/lesson-plan.html",
    "Payload/RaadTeacher.app/fonts.css",
]
missing = [n for n in required if n not in names]
if missing:
    sys.exit("FAIL IPA is missing: " + ", ".join(missing))
icons = [n for n in names if n.startswith("Payload/RaadTeacher.app/AppIcon") ]
if not icons:
    sys.exit("FAIL IPA carries no AppIcon asset (ITMS-90717 territory)")
digest = hashlib.sha256(open(path, "rb").read()).hexdigest()
size = os.path.getsize(path)
lines = [
    "PASS IPA contains Info.plist, binary, three bundles, fonts.css, %d icon file(s)" % len(icons),
    "version=%s build=%s" % (version, build),
    "bytes=%d" % size,
    "sha256=%s" % digest,
]
print("\n".join(lines))
open(os.path.join("dist", "ipa-report.txt"), "w").write("\n".join(lines) + "\n")
open(os.path.join("dist", "ipa-report.sha256"), "w").write(digest + "  " + os.path.basename(path) + "\n")
PY

# AltStore size/URL sanity: the source must point at this exact artifact
python3 - "$DIST/$IPA_NAME" <<'PY'
import json, os, sys
path = sys.argv[1]
size = os.path.getsize(path)
src_path = "web/altstore-source.json"
src = json.load(open(src_path, encoding="utf-8"))
entry = src["apps"][0]["versions"][0]
problems = []
if entry.get("size") != size:
    problems.append("size is %r in altstore-source.json but the IPA is %d bytes" % (entry.get("size"), size))
name = os.path.basename(path)
if not str(entry.get("downloadURL", "")).endswith(name):
    problems.append("downloadURL does not end with " + name)
for problem in problems:
    print("WARN " + problem)
print("PASS altstore-source.json matches the built artifact" if not problems
      else "WARN update size/downloadURL before publishing this release")
PY

printf '\n%d checks passed\nartifact: %s\n' "$PASS" "dist/$IPA_NAME"
sha256sum "$DIST/$IPA_NAME" 2>/dev/null || shasum -a 256 "$DIST/$IPA_NAME"
