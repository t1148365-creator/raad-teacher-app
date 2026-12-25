/**
 * ورقة الخطة اليومية — بدوال برنامجي raad المجرّبة، لا بتنسيق جديد.
 *
 * شنو أُخذ من «مولّد أسئلة الأحياء» (Sheet.tsx):
 * - نموذج المستند نفسه: لا تصوير شاشة بـ html2canvas، بل تُقاس الفقرات
 *   بالمليمتر بـ wrapText نفسها، وتُبنى وحدات تخطيط، ثم تُرسم كل صفحة
 *   A4 على Canvas. تصوير الشاشة هو اللي قصّ أسفل الورقة باللقطة.
 * - مراحل الكثافة DOC_STAGES: تقريب الهوامش وارتفاع السطر والمسافات
 *   أولًا بحجم الخط كاملًا، ثم نزول بالخط بخطوات صغيرة حتى حد مقروء،
 *   والقياس الفعلي وحده يقرر، لا عدد الحروف.
 * - تقسيم الصفحات بمنع انقسام السطر، والعنوان يلتصق بما بعده.
 * - tidyPunctuation لعلامات الترقيم، موسّعة للاقتباس «…» اللي باللقطة.
 *
 * شنو أُخذ من «سجلّي» (lib/exporters.ts):
 * - تجميع PDF المباشر من صور JPEG بلا مكتبة (pdfLite.ts، نفسه عنده)،
 *   ودقة رسم 8 بكسل/مم، والحفظ المباشر بنافذة حفظ النظام.
 * - فكرة المعاينة: الورقة بمقاس A4 الحقيقي وقرص ونقرة مزدوجة وأزرار
 *   تكبير وملاءمة (تنفيذها بـ PrintPreview.tsx على منطق سجلّي نفسه).
 *
 * اللي بقي جديدًا ولماذا: رسم حقول فورما الخطة الستة عشر وخانتي المشرف
 * (ما موجودة بالبرنامجين)، وقائمة مشاكل قبل الطباعة (طلب raad
 * الجديد). المعاينة تعرض صور JPEG نفسها اللي تدخل ملف PDF، فالمطابقة
 * بين ما يشوفه وما يُطبع مضمونة بالبناء، لا بالتقريب.
 */
import { ByteCache } from "./byteCache";
import { CURRICULUM, METHODS, type PlanData } from "./data";
import { DEFAULT_FONT_ID, DEFAULT_FONT_SIZE, FONT_CHOICES, clampFontSize, fontChoice, waitForFont, type FontChoice, type FontId } from "./fonts";
import { purifyEvaluation, stripEvalTags } from "./ministerialEval";
import { pdfFromJpegs, type PdfPageImage } from "./pdfLite";

export type SheetPlan = { grade: number; chapter: string; date: string; data: PlanData };

/**
 * نصوص ترويسة الورقة، قابلة للتعديل كلها من «تعديل» ومن إعدادات
 * الرئيسية (طلب raad 2026-12-21: لا ثابت). اليمين ثلاثة سطور والوسط
 * عنوان وسطر تحته، وكلها اختيارية عدا ما يكتبه. اليسار ياخذ اسم
 * المدرسة من هنا (موحّدة) والمادة من الخطة، وفوگاهما سطر إضافي إن كتبه.
 */
export type SheetHeader = {
  right1: string; right2: string; right3: string;
  title: string; subtitle: string; leftExtra: string;
  /** اسم المدرسة الموحّد: يُعدَّل من الترويسة وينعكس على كل خطة */
  school: string;
  /** تسميتا التذييل (v1.10.0): فارغ = «اسم المشرف:» و«التوقيع:» */
  footerRight: string; footerLeft: string;
  /** سطر تذييل/توقيع موحّد اختياري (تكييف التطبيق) يظهر أسفل خانتي
   * المشرف داخل الإطار الأخضر؛ يبقى حتى ما يضيع ما حفظه raad قبل v1.10.0 */
  footerNote?: string;
};
export const DEFAULT_HEADER: SheetHeader = {
  right1: "جمهورية العراق", right2: "وزارة التربية", right3: "",
  title: "الخطة اليومية", subtitle: "", leftExtra: "", school: "",
  footerRight: "", footerLeft: "", footerNote: "",
};

/** خط من اختيارات الخطة المستقلة، باحتياطي آمن إن القيمة قديمة
 * أو غير معروفة: الترويسة أميري، والعناوين والتذييل خط الورقة. */
export function resolveSheetFont(id: string | undefined, fallback: FontId): FontChoice {
  return FONT_CHOICES.find((f) => f.id === id) ?? fontChoice(fallback);
}
const clampPt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const weekday = (iso: string) =>
  iso ? new Intl.DateTimeFormat("ar-IQ-u-nu-latn", { weekday: "long" }).format(new Date(`${iso}T12:00:00`)) : "";
export const fmtDate = (iso: string) => {
  if (!iso) return "";
  const [y = "", m = "", d = ""] = iso.split("-");
  return `${d} / ${m} / ${y}`;
};
/** أرقام عربية مشرقية كما بورقة مولّد الأسئلة الوزارية */
export const toArNum = (v: number | string): string =>
  String(v).replace(/\d/g, (c) => "٠١٢٣٤٥٦٧٨٩"[Number(c)] ?? c);

/**
 * ترقيم ملتصق بكلمته كما في الوزاري — tidyPunctuation من مولّد الأسئلة،
 * موسّعة هنا للاقتباس: مسافة قبل « وبعد »، ولا مسافة داخل الاقتباس،
 * ومسافة بعد الفاصلة والنقطتين وعلامة الاستفهام إذا التصقت بما بعدها.
 * لا يتغير أي معنى: مسافات فقط.
 */
export function tidyPunctuation(text: string): string {
  return text.split("\n").map((line) => line
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([؟?،؛:!٪%\)\]»])/g, "$1")
    .replace(/\s+\.(?!\.)/g, ".")
    .replace(/([\(\[«])\s+/g, "$1")
    .replace(/([،؛؟!])(?=[\p{L}\p{N}«\(])/gu, "$1 ")
    .replace(/(?<!\d):(?=[\p{L}\p{N}«\(])/gu, ": ")
    .replace(/\.(?=[\p{L}«])/gu, ". ")
    .replace(/([\p{L}\p{N}»\)])(«)/gu, "$1 $2")
    .replace(/(»)([\p{L}\p{N}])/gu, "$1 $2")
    .replace(/([\p{L}\p{N}])(\()/gu, "$1 $2")
    .trim()).join("\n").trim();
}

/* ---------- قياس النص: wrapText من مولّد الأسئلة كما هي ---------- */

const PT_MM = 25.4 / 72;
const PAGE = { w: 210, h: 297 };
/** 8 بكسل/مم ≈ 203dpi، دقة سجلّي نفسها: نص واضح بالطباعة وملف معقول */
const PX = 8;

/** عرض كل نص بخطه محفوظ: محاولات الملاءمة تعيد قياس الأسطر نفسها
 * بمراحل كثافة مختلفة وبنفس حجم الخط غالبًا، وقياس Canvas للنص العربي
 * الطويل هو أغلى جزء بالتخطيط على الهاتف. */
const measureCache = new Map<string, number>();
function measureW(ctx: CanvasRenderingContext2D, text: string): number {
  const key = `${ctx.font}|${text}`;
  let w = measureCache.get(key);
  if (w === undefined) {
    if (measureCache.size > 24000) measureCache.clear();
    w = ctx.measureText(text).width;
    measureCache.set(key, w);
  }
  return w;
}

function wrapText(
  ctx: CanvasRenderingContext2D, text: string, widthMm: number, s: number,
  firstWidthMm?: number,
): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) { lines.push(""); continue; }
    let line = "";
    let limit = (firstWidthMm ?? widthMm) * s;
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (line && measureW(ctx, trial) > limit) {
        lines.push(line);
        line = word;
        limit = widthMm * s;
        while (measureW(ctx, line) > limit && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && measureW(ctx, line.slice(0, cut)) > limit) cut -= 1;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        line = trial;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

/* ---------- مراحل الكثافة: DOC_STAGES من مولّد الأسئلة، مضبوطة للفورما ---------- */

type Density = {
  marginX: number; marginTop: number; marginBottom: number;
  line: number; gap: number; pad: number; sectionGap: number;
};
// مراحل مولّد الأسئلة بأرقامها: الهامش لا ينزل عن 7مم ولا ارتفاع
// السطر عن 1.24، وهو الحد الذي قاسه المولّد على خمسين نموذجًا مطبوعًا.
const STAGES: Density[] = [
  { marginX: 10, marginTop: 9, marginBottom: 8, line: 1.42, gap: 1, pad: 1.7, sectionGap: 1.2 },
  { marginX: 9, marginTop: 8, marginBottom: 7, line: 1.38, gap: 0.85, pad: 1.4, sectionGap: 0.9 },
  { marginX: 8.5, marginTop: 7.5, marginBottom: 6.5, line: 1.34, gap: 0.7, pad: 1.15, sectionGap: 0.75 },
  { marginX: 7.5, marginTop: 7, marginBottom: 6.5, line: 1.29, gap: 0.55, pad: 0.95, sectionGap: 0.6 },
  { marginX: 7, marginTop: 6.5, marginBottom: 6, line: 1.24, gap: 0.45, pad: 0.75, sectionGap: 0.45 },
];
// حجم البداية الافتراضي 11.5pt (DEFAULT_FONT_SIZE بـfonts.ts)، ويختاره raad فوق المعاينة
/** حد القراءة الأدنى: دون 10pt ما نضغط الورقة أكثر، بل نقسّمها صفحتين */
const MIN_PT = 10;

const GREEN = "#14532d";
const GOLD = "#9a7414";
const LINE = "#aebba9";
const INK = "#17201a";
/** جسم الورقة بخط raad المختار (v1.9.0، fonts.ts)، والترويسة
 * الرسمية وحدها تبقى Amiri. الخط يدخل مفتاح الرسم فتبديله يعيد
 * رسم الورقة والمعاينة وPDF وحده دون مساس بمحتوى أي خطة. */
const AMIRI = `Amiri, "Traditional Arabic", serif`;

export type Rect = { x: number; y: number; w: number; h: number };
export type PlanIssue = {
  id: string; severity: "error" | "warning";
  title: string; detail: string;
  page?: number; rect?: Rect;
  /** الحقل اللي ينعدّل من المعاينة نفسها من يضغط raad المشكلة */
  field?: string;
  /** حقل فارغ: يطلع يمّه زر «خلّيها فارغة» يسكت تنبيهه بهاي الخطة */
  empty?: boolean;
};

type Line = { text: string; subhead?: boolean; indent: number; gapBefore: number; gapAfter: number };
type Segment =
  | { kind: "header"; height: number; gapAfter: number; header: HeaderLayout }
  | { kind: "continuation"; height: number; gapAfter: number; titleLines: string[] }
  | { kind: "section"; key: string; title: string; lines: Line[]; continued: boolean; height: number; gapAfter: number }
  | { kind: "methods"; height: number; gapAfter: number; rows: Chip[][] }
  | { kind: "supervisor"; height: number; gapAfter: number };
type Chip = { label: string; n: number; on: boolean; w: number };
type CellLayout = { key: string; label: string; labelW: number; lines: string[]; x: number; w: number };
type HeaderLine = {
  lines: string[]; size: number; weight: number; family: string; color: string; lh: number;
};
type HeaderLayout = {
  /** ارتفاع منطقة الترويسة كلها، مقيس من أطول منطقة من الثلاث */
  headH: number; gapBeforeTable: number;
  right: HeaderLine[]; center: HeaderLine[]; left: HeaderLine[];
  rightW: number; centerW: number; leftW: number;
  centerOffset: number; ruleW: number; ruleY: number;
  rows: { cells: CellLayout[]; h: number }[];
  titleLabelW: number; titleLines: string[]; chapterLabelW: number; chapter: string; titleH: number;
  rects: Record<string, Rect>;
};

type Layout = {
  pt: number; density: Density;
  pages: Segment[][];
  onePageMm: number; contentMm: number;
  rects: Record<string, { page: number; rect: Rect }>;
  titleLineCount: number;
};

function layoutPlan(plan: SheetPlan, headerText: SheetHeader, pt: number, density: Density, measure: CanvasRenderingContext2D, fontId: FontId): Layout {
  const d = plan.data;
  const s = PX;
  const choice = fontChoice(fontId);
  const FONT = choice.stack;
  // خطوط النسخ (أميري/تقليدي/نوتو) سطرها أطول بطبيعتها؛ الارتفاع
  // يزيد بمعاملها والقياس وحده يقرر الملاءمة أو الصفحتين، فما
  // تتداخل الحروف ولا ينقصّ سطر بأي خط يختاره raad
  const lineFactor = choice.lineFactor ?? 1;
  const contentX = density.marginX + 3;
  const contentW = PAGE.w - density.marginX * 2 - 6;
  const contentMm = PAGE.h - density.marginTop - density.marginBottom - 6;
  const lineMm = pt * PT_MM * density.line * lineFactor;
  // خطوط مستقلة لهاي الخطة (v1.10.0): الترويسة الرسمية وعناوين
  // الأقسام والتذييل، كل وحدة بنوعها وحجمها، والقياس يقرر
  // الملاءمة أو الصفحتين مثل خط الجسم تمامًا فما ينقصّ شي
  const prefs = d.fontPrefs ?? {};
  const headerChoice = resolveSheetFont(prefs.headerFont, "amiri");
  const HEADER_FONT = headerChoice.stack;
  const headerScale = clampPt(prefs.headerSize ?? 18.5, 12, 26) / 18.5;
  const titleChoice = resolveSheetFont(prefs.titleFont, fontId);
  const headPt = clampPt(prefs.titleSize ?? pt + 0.7, 9, 18);
  const headMm = headPt * PT_MM * Math.min(1.26, density.line) * (titleChoice.lineFactor ?? 1);
  const footerPt = clampPt(prefs.footerSize ?? pt - 0.5, 8, 18);
  const setFont = (ctx: CanvasRenderingContext2D, size: number, weight: number, family = FONT) => {
    ctx.font = `${weight} ${(size * PT_MM * s).toFixed(1)}px ${family}`;
    ctx.direction = "rtl";
  };
  const textW = (text: string, size: number, weight: number, family = FONT) => {
    setFont(measure, size, weight, family);
    return measureW(measure, text) / s;
  };
  const wrap = (text: string, widthMm: number, size: number, weight: number, firstWidthMm?: number, family = FONT) => {
    setFont(measure, size, weight, family);
    return wrapText(measure, text, widthMm, s, firstWidthMm);
  };

  /* ----- الترويسة: ثلاث مناطق على عرض الورقة كله، لا مكدّسة بالوسط -----
   * العلّة اللي شافها raad بلقطة تيليغرام (2026-12-21): السطور الثلاثة
   * كانت بمواضع ثابتة بالوسط، وارتفاع الترويسة يصغر من تضيق الورقة،
   * فسطر «الخطة اليومية» نزل فوق جدول الصف. هسه اليمين نصوص الجهة
   * الرسمية، والوسط العنوان، واليسار اسم المدرسة والمادة من الخطة
   * نفسها — وارتفاع الترويسة يُقاس من أطول منطقة بعد لفّ كل سطر بعرض
   * منطقته، وبعدها مسافة صريحة قبل الجدول، فالتداخل مستحيل بالبناء
   * مهما طالت النصوص أو ضاقت الورقة. */
  const zoneGap = 4;
  const rightW = 56;
  const leftW = 56;
  const centerW = contentW - rightW - leftW - zoneGap * 2;
  const headerLine = (
    value: string, w: number, size: number, weight: number, family: string, color: string,
  ): HeaderLine | null => {
    const clean = tidyPunctuation(value);
    if (!clean) return null;
    return {
      lines: wrap(clean, w, size, weight, undefined, family),
      size, weight, family, color,
      // أميري صواعدها ونوازلها طويلة، فسطرها يحتاج ارتفاعًا حقيقيًا،
      // وخط الترويسة المختار يتبع معامل سطره هو
      lh: size * PT_MM * (family === AMIRI ? 1.38 : 1.3 * (headerChoice.lineFactor ?? 1)),
    };
  };
  const blockH = (b: HeaderLine[]) => b.reduce((a, l) => a + l.lines.length * l.lh, 0);
  const rightBlock = [
    headerLine(headerText.right1, rightW, 15 * headerScale, 700, HEADER_FONT, GREEN),
    headerLine(headerText.right2, rightW, 13.5 * headerScale, 700, HEADER_FONT, GREEN),
    headerLine(headerText.right3, rightW, 12 * headerScale, 700, HEADER_FONT, "#33443a"),
  ].filter((x): x is HeaderLine => !!x);
  const centerTitle = headerLine(headerText.title, centerW, 18.5 * headerScale, 700, HEADER_FONT, GREEN);
  const centerSub = headerLine(headerText.subtitle, centerW, 10.5 * headerScale, 600, HEADER_FONT, GOLD);
  const centerBlock = [centerTitle, centerSub].filter((x): x is HeaderLine => !!x);
  const leftBlock = [
    // المدرسة الفارغة تبقى تسميتها ظاهرة حتى يعرف raad وين يكتبها،
    // وقائمة المشاكل تنبّه عليها بنفس موضعها يسار الترويسة
    headerLine(headerText.school.trim() || "اسم المدرسة:", leftW, 12 * headerScale, 700, HEADER_FONT, headerText.school.trim() ? GREEN : "#8a968c"),
    headerLine(`المادة: ${d.subject}`.trim(), leftW, 11 * headerScale, 600, HEADER_FONT, INK),
    headerLine(headerText.leftExtra, leftW, 10.5 * headerScale, 600, HEADER_FONT, "#46534a"),
  ].filter((x): x is HeaderLine => !!x);
  // خط ذهبي تحت العنوان بعرضه هو، لا بعرض الورقة
  const ruleW = centerTitle
    ? Math.min(centerW * 0.86, Math.max(...centerTitle.lines.map((l) => textW(l, centerTitle.size, centerTitle.weight, HEADER_FONT))) + 12)
    : 0;
  const ruleSpace = centerTitle ? 2.6 : 0;
  const centerH = blockH(centerBlock) + ruleSpace;
  const headH = Math.max(11, blockH(rightBlock), centerH, blockH(leftBlock));
  const centerOffset = Math.max(0, (headH - centerH) / 2);
  const ruleY = centerOffset + (centerTitle ? centerTitle.lines.length * centerTitle.lh + 1.1 : 0);
  const gapBeforeTable = 3.2;

  // الجدول سطر واحد بأربع خلايا بعد ما طلعت المدرسة والمادة للترويسة:
  // الصف والدرس واليوم والتاريخ، كل خلية بعرض يناسب قيمتها
  const cellDefs: { key: string; label: string; value: string; share: number }[] = [
    { key: "grade", label: "الصف:", share: 0.3, value: `${CURRICULUM[plan.grade]?.label ?? ""}${d.section ? ` / ${d.section}` : ""}` },
    { key: "lessonNo", label: "الدرس:", share: 0.2, value: `${d.lessonNo}${d.lessonType !== "نظري" ? `${d.lessonNo ? " " : ""}(${d.lessonType})` : ""}` },
    { key: "day", label: "اليوم:", share: 0.2, value: weekday(plan.date) },
    { key: "date", label: "التاريخ:", share: 0.3, value: plan.date ? toArNum(fmtDate(plan.date)) : "" },
  ];
  const rows = (() => {
    let xRight = contentX + contentW;
    const cells = cellDefs.map((c) => {
      const w = contentW * c.share;
      const labelW = textW(c.label, pt, 700) + 1.6;
      const lines = c.value.trim() ? wrap(tidyPunctuation(c.value), w - labelW - 4, pt, 400) : [""];
      const cell = { key: c.key, label: c.label, labelW, lines, x: xRight - w, w };
      xRight -= w;
      return cell;
    });
    return [{ cells, h: Math.max(6.8, Math.max(...cells.map((c) => c.lines.length)) * lineMm + 2.4) }];
  })();
  // سطر العنوان وحده، والفصل بسطر واضح تحته — لا مزدحمين بسطر واحد
  const titleLabelW = textW("عنوان الدرس:", pt, 700) + 1.6;
  const titleLines = d.title.trim()
    ? wrap(tidyPunctuation(d.title), contentW - titleLabelW - 4, pt + 1, 700) : [""];
  const chapterLabelW = textW("الفصل:", pt, 700) + 1.6;
  const titleLineMm = (pt + 1) * PT_MM * Math.min(1.32, density.line) * lineFactor;
  const titleH = titleLines.length * titleLineMm + lineMm + 2.4;
  const headerRects: Record<string, Rect> = {
    school: { x: contentX, y: 0, w: leftW, h: headH },
    subject: { x: contentX, y: 0, w: leftW, h: headH },
  };
  {
    let y = headH + gapBeforeTable;
    for (const row of rows) {
      for (const c of row.cells) headerRects[c.key] = { x: c.x, y, w: c.w, h: row.h };
      y += row.h;
    }
    headerRects.title = { x: contentX, y, w: contentW, h: titleH };
  }
  const header: HeaderLayout = {
    headH, gapBeforeTable,
    right: rightBlock, center: centerBlock, left: leftBlock,
    rightW, centerW, leftW, centerOffset, ruleW, ruleY,
    rows, titleLabelW, titleLines, chapterLabelW,
    chapter: tidyPunctuation(plan.chapter), titleH, rects: headerRects,
  };
  const headerSeg: Segment = {
    kind: "header", header, gapAfter: 1.6 * density.gap + 0.6,
    height: headH + gapBeforeTable + rows.reduce((a, r) => a + r.h, 0) + titleH + 1.6 * density.gap + 0.6,
  };

  /* ----- أقسام النص ----- */
  const textW2 = contentW - 5; // حشوة جانبية 2.5مم لكل جهة
  const paraLines = (text: string, opts: { subheads?: boolean; minLines?: number } = {}): Line[] => {
    const out: Line[] = [];
    const paras = tidyPunctuation(text).split("\n").map((x) => x.trim()).filter(Boolean);
    paras.forEach((para, pi) => {
      const bare = para.replace(/:$/, "");
      const isSub = !!opts.subheads && para.length <= 85
        && (d.topics.some((t) => t === bare || t === para)
          || (para.endsWith(":") && para.split(/\s+/).length <= 10 && !/[،؛؟]/.test(para)));
      if (isSub) {
        out.push({
          text: para, subhead: true, indent: 0,
          gapBefore: pi === 0 ? 0 : 1.5 * density.gap + 0.4, gapAfter: 0.3,
        });
        return;
      }
      const listMatch = para.match(/^(\d+|[٠-٩]+)\s*[-–.)]\s*(.*)$/);
      const shown = listMatch
        ? `${toArNum(listMatch[1]!.replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))))}- ${listMatch[2]}`
        : para;
      const indent = listMatch ? 6 : 0;
      const wrapped = wrap(shown, textW2 - indent, pt, 400, textW2);
      wrapped.forEach((t, i) => out.push({
        text: t, indent: i === 0 ? 0 : indent, gapBefore: 0,
        gapAfter: i === wrapped.length - 1 && pi < paras.length - 1 ? 1.1 * density.gap + 0.3 : 0,
      }));
    });
    while (out.length < (opts.minLines ?? 1)) out.push({ text: "", indent: 0, gapBefore: 0, gapAfter: 0 });
    return out;
  };
  const lineH = (l: Line) => (l.subhead ? headMm : lineMm) + l.gapBefore + l.gapAfter;
  const sectionOverhead = density.pad * 2 + headMm + 0.5;
  const makeSection = (key: string, title: string, lines: Line[], continued = false): Segment => ({
    kind: "section", key, title, lines, continued,
    height: sectionOverhead + lines.reduce((a, l) => a + lineH(l), 0) + density.sectionGap,
    gapAfter: density.sectionGap,
  });

  const objectiveLines: Line[] = d.objectives.filter((o) => o.trim()).flatMap((o, i) => {
    const shown = `${toArNum(i + 1)}- ${tidyPunctuation(o).replace(/^\s*أن\s+/, "")}`;
    const wrapped = wrap(shown, textW2 - 6, pt, 400, textW2);
    return wrapped.map((t, j) => ({
      text: t, indent: j === 0 ? 0 : 6, gapBefore: 0,
      gapAfter: j === wrapped.length - 1 ? 0.5 * density.gap : 0,
    }));
  });

  // طرائق التدريس: حبوب بمسافات واضحة، الرقم بدائرة منفصلة عن النص،
  // وغير المختارة بتباين مقروء لا باهتة. تلفّ لسطر ثانٍ إن ضاق العرض.
  const chips: Chip[] = METHODS.map((m, i) => ({
    label: m, n: i + 1, on: d.methods.includes(m),
    w: textW(m, pt, d.methods.includes(m) ? 700 : 400) + 11,
  }));
  const chipRows: Chip[][] = [];
  {
    let row: Chip[] = []; let used = 0;
    for (const c of chips) {
      if (row.length && used + c.w + 2.5 > textW2) { chipRows.push(row); row = []; used = 0; }
      row.push(c); used += c.w + 2.5;
    }
    if (row.length) chipRows.push(row);
  }
  const chipH = 6.6;
  const methodsSeg: Segment = {
    kind: "methods", rows: chipRows, gapAfter: density.sectionGap,
    height: density.pad * 2 + headMm + 0.8 + chipRows.length * chipH + (chipRows.length - 1) * 1.6 + density.sectionGap,
  };
  // أسفل الورقة خانتان قصيرتان بس (طلب raad 2026-12-21): انلغى التاريخ
  // وانقصر الشريط من 15 إلى 9.5 مم حتى تكفي الورقة A4 وحدة براحة
  const hasFooter = !!(headerText.footerNote && headerText.footerNote.trim());
  const supervisorSeg: Segment = {
    kind: "supervisor",
    height: Math.max(9.5, footerPt * PT_MM * 1.35 + 4.2) + (hasFooter ? 4.8 : 0),
    gapAfter: 0,
  };

  type Item = { seg: Segment } | { key: string; title: string; lines: Line[] };
  const items: Item[] = [
    { key: "specialGoal", title: "الهدف الخاص:", lines: paraLines(d.specialGoal) },
    ...(d.showObjectives
      ? [{ key: "objectives", title: "الأهداف السلوكية: جعل الطالب قادرًا على أن:", lines: objectiveLines.length ? objectiveLines : paraLines("") }]
      : []),
    { key: "aids", title: "الوسائل التعليمية والتوضيحية:", lines: paraLines(d.aids) },
    { seg: methodsSeg },
    { key: "intro", title: "المقدمة:", lines: paraLines(d.intro) },
    { key: "presentation", title: "تنفيذ الدرس (العرض):", lines: paraLines(d.presentation, { subheads: true }) },
    { key: "evaluation", title: "التقويم:", lines: paraLines(stripEvalTags(d.evaluation)) },
    { key: "homework", title: "الواجب البيتي:", lines: paraLines(d.homework) },
    // أقسام أضافها raad بنفسه لصفحة الخطة (v1.10.0): تنرسم مثل
    // بقية الأقسام بعنوانها ونصها، والفارغ منها ما يطلع بالورقة
    ...(d.extraSections ?? [])
      .filter((x) => x.title.trim() || x.text.trim())
      .map((x, i) => ({
        key: `extra${i}`,
        title: x.title.trim() ? (x.title.trim().endsWith(":") ? x.title.trim() : `${x.title.trim()}:`) : "قسم إضافي:",
        lines: paraLines(x.text),
      })),
    { key: "notes", title: "الملاحظات:", lines: paraLines(d.notes, { minLines: 1 }) },
  ];
  const itemHeight = (it: Item) => "seg" in it ? it.seg.height : makeSection(it.key, it.title, it.lines).height;
  const onePageMm = headerSeg.height + items.reduce((a, it) => a + itemHeight(it), 0) + supervisorSeg.height;

  /* ----- التقسيم: لا سطر يُقصّ، والعنوان يلتصق بما بعده ----- */
  const contTitle = wrap(tidyPunctuation(d.title || plan.chapter), contentW - 42, pt, 700).slice(0, 2);
  const contSeg = (): Segment => ({
    kind: "continuation", titleLines: contTitle, gapAfter: 2,
    height: Math.max(8, contTitle.length * headMm + 3) + 2,
  });
  const pages: Segment[][] = [[headerSeg]];
  let used = headerSeg.height;
  const breakPage = () => { const c = contSeg(); pages.push([c]); used = c.height; };

  items.forEach((it, idx) => {
    if ("seg" in it) {
      if (used + it.seg.height > contentMm && pages[pages.length - 1]!.length > 1) breakPage();
      pages[pages.length - 1]!.push(it.seg);
      used += it.seg.height;
      return;
    }
    // الملاحظات وخانات المشرف معًا: لا تبقى الخانات وحدها بصفحة
    if (idx === items.length - 1
      && used + itemHeight(it) + supervisorSeg.height > contentMm
      && itemHeight(it) + supervisorSeg.height <= contentMm - contSeg().height
      && pages[pages.length - 1]!.length > 1) breakPage();
    let rest = it.lines;
    let continued = false;
    while (rest.length) {
      const avail = contentMm - used - sectionOverhead - density.sectionGap;
      let fit = 0; let h = 0;
      while (fit < rest.length && h + lineH(rest[fit]!) <= avail) { h += lineH(rest[fit]!); fit += 1; }
      if (fit < rest.length) {
        // عنوان وحده أو سطر وحيد بأعلى الصفحة التالية: انقل سطرًا ويّاه
        if (fit <= 1 && pages[pages.length - 1]!.length > 1) { breakPage(); continue; }
        if (rest.length - fit === 1 && fit > 2) fit -= 1;
        if (rest[fit - 1]?.subhead && fit > 1) fit -= 1;
      }
      if (fit === 0) { breakPage(); continue; }
      const seg = makeSection(it.key, it.title, rest.slice(0, fit), continued);
      pages[pages.length - 1]!.push(seg);
      used += seg.height;
      rest = rest.slice(fit);
      continued = true;
      if (rest.length) breakPage();
    }
  });
  if (used + supervisorSeg.height > contentMm && pages[pages.length - 1]!.length > 1) breakPage();
  pages[pages.length - 1]!.push(supervisorSeg);

  // الفراغ المتبقي يروح لصناديق الفورما نفسها حتى تقعد خانات المشرف
  // بأسفل الورقة كما بالفورما. الملاحظات ما تاخذ منه إلا سطرًا واحدًا
  // فوق محتواها (طلب raad 2026-12-21: ما يحتاجها كثيرًا، فكانت تبين
  // مربعًا كبيرًا فارغًا)؛ إن كتب ملاحظات أطول يتمدد مربعها بمحتواها
  // الحقيقي من paraLines قبل هذا التوزيع، فما ينقصّ شي. الباقي يروح
  // لتنفيذ الدرس، وعند التعدد لآخر صندوق غير الملاحظات بالصفحة.
  pages.forEach((segs) => {
    let slack = contentMm - segs.reduce((a, x) => a + x.height, 0);
    if (slack <= 0.5) return;
    const notes = segs.find((x) => x.kind === "section" && x.key === "notes");
    if (notes) {
      const extra = Math.min(lineMm, slack);
      notes.height += extra;
      slack -= extra;
    }
    if (slack <= 0) return;
    const target = segs.find((x) => x.kind === "section" && x.key === "presentation")
      ?? [...segs].reverse().find((x) => (x.kind === "section" && x.key !== "notes") || x.kind === "methods");
    if (target) { target.height += slack; return; }
    // الملاحظات وحدها بالصفحة: الفراغ يصير مسافة تحتها لا داخل مربعها،
    // حتى يبقى المربع قصيرًا وخانات المشرف بأسفل الورقة
    if (notes) { notes.height += slack; notes.gapAfter += slack; }
  });

  const rects: Layout["rects"] = {};
  pages.forEach((segs, pi) => {
    let y = density.marginTop + 3;
    for (const seg of segs) {
      if (seg.kind === "header") {
        for (const [k, r] of Object.entries(seg.header.rects)) rects[k] = { page: pi, rect: { ...r, y: y + r.y } };
      } else if (seg.kind === "section" && !rects[seg.key]) {
        rects[seg.key] = { page: pi, rect: { x: contentX, y, w: contentW, h: seg.height - seg.gapAfter } };
      } else if (seg.kind === "methods") {
        rects.methods = { page: pi, rect: { x: contentX, y, w: contentW, h: seg.height - seg.gapAfter } };
      } else if (seg.kind === "continuation" && !rects.continuation) {
        rects.continuation = { page: pi, rect: { x: contentX, y, w: contentW, h: seg.height - seg.gapAfter } };
      }
      y += seg.height;
    }
  });

  return { pt, density, pages, onePageMm, contentMm, rects, titleLineCount: titleLines.length };
}

/* ---------- الرسم على Canvas بمقاس A4 الحقيقي ---------- */

function drawPage(plan: SheetPlan, headerText: SheetHeader, layout: Layout, pageIndex: number, fontId: FontId): HTMLCanvasElement {
  const { pt, density } = layout;
  const d = plan.data;
  const s = PX;
  const choice = fontChoice(fontId);
  const FONT = choice.stack;
  const lineFactor = choice.lineFactor ?? 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE.w * s);
  canvas.height = Math.round(PAGE.h * s);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.direction = "rtl";
  const contentX = density.marginX + 3;
  const contentW = PAGE.w - density.marginX * 2 - 6;
  const xRight = contentX + contentW;
  const lineMm = pt * PT_MM * density.line * lineFactor;
  const prefs = d.fontPrefs ?? {};
  const titleChoice = resolveSheetFont(prefs.titleFont, fontId);
  const TITLE_FONT = titleChoice.stack;
  const headPt = clampPt(prefs.titleSize ?? pt + 0.7, 9, 18);
  const headMm = headPt * PT_MM * Math.min(1.26, density.line) * (titleChoice.lineFactor ?? 1);
  const footerChoice = resolveSheetFont(prefs.footerFont, fontId);
  const FOOTER_FONT = footerChoice.stack;
  const footerPt = clampPt(prefs.footerSize ?? pt - 0.5, 8, 18);
  const setFont = (size: number, weight: number, family = FONT) => {
    ctx.font = `${weight} ${(size * PT_MM * s).toFixed(1)}px ${family}`;
    ctx.direction = "rtl";
  };
  const text = (v: string, x: number, yTop: number, lh: number, size: number, weight: number,
    color = INK, align: CanvasTextAlign = "right", family = FONT) => {
    if (!v) return;
    setFont(size, weight, family);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(v, x * s, (yTop + lh * 0.79) * s);
  };
  const box = (x: number, y: number, w: number, h: number, color = LINE, width = 0.28) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, width * s);
    ctx.strokeRect(x * s, y * s, w * s, h * s);
  };

  // إطار الفورما: أخضر سميك وخط ذهبي رفيع برّه، كما بالورقة الأصلية
  box(density.marginX - 1.3, density.marginTop - 1.3,
    PAGE.w - (density.marginX - 1.3) * 2, PAGE.h - density.marginTop - density.marginBottom + 2.6, GOLD, 0.3);
  box(density.marginX, density.marginTop,
    PAGE.w - density.marginX * 2, PAGE.h - density.marginTop - density.marginBottom, GREEN, 0.65);

  let y = density.marginTop + 3;
  for (const seg of layout.pages[pageIndex]!) {
    if (seg.kind === "header") {
      const h = seg.header;
      // ثلاث مناطق: اليمين محاذى لحافة المحتوى اليمنى، واليسار
      // لليسرى، والعنوان بوسط الورقة تمامًا وبخط ذهبي تحته
      const drawBlock = (block: HeaderLine[], x: number, align: CanvasTextAlign, top: number, ruleAfterFirst = false) => {
        let by = top;
        block.forEach((l, i) => {
          for (const line of l.lines) {
            text(line, x, by, l.lh, l.size, l.weight, l.color, align, l.family);
            by += l.lh;
          }
          if (ruleAfterFirst && i === 0 && h.ruleW) by += 2.6;
        });
      };
      drawBlock(h.right, xRight, "right", y);
      drawBlock(h.left, contentX, "left", y + 0.4);
      drawBlock(h.center, PAGE.w / 2, "center", y + h.centerOffset, true);
      if (h.ruleW) {
        const ry = (y + h.ruleY) * s;
        const cx = (PAGE.w / 2) * s;
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = Math.max(1, 0.32 * s);
        ctx.beginPath();
        ctx.moveTo(cx - (h.ruleW / 2) * s, ry);
        ctx.lineTo(cx - 2.2 * s, ry);
        ctx.moveTo(cx + 2.2 * s, ry);
        ctx.lineTo(cx + (h.ruleW / 2) * s, ry);
        ctx.stroke();
        ctx.fillStyle = GOLD;
        ctx.beginPath();
        ctx.moveTo(cx, ry - 1.15 * s);
        ctx.lineTo(cx + 1.15 * s, ry);
        ctx.lineTo(cx, ry + 1.15 * s);
        ctx.lineTo(cx - 1.15 * s, ry);
        ctx.closePath();
        ctx.fill();
      }
      let ty = y + h.headH + h.gapBeforeTable;
      for (const row of h.rows) {
        for (const c of row.cells) {
          box(c.x, ty, c.w, row.h);
          const top = ty + (row.h - c.lines.length * lineMm) / 2;
          text(c.label, c.x + c.w - 2, top, lineMm, pt, 700, GREEN);
          c.lines.forEach((l, i) => text(l, c.x + c.w - 2 - c.labelW, top + i * lineMm, lineMm, pt, 400));
        }
        ty += row.h;
      }
      box(contentX, ty, contentW, h.titleH);
      const titleLineMm = (pt + 1) * PT_MM * Math.min(1.32, density.line) * lineFactor;
      text("عنوان الدرس:", xRight - 2, ty + 1.5, titleLineMm, pt, 700, GREEN);
      h.titleLines.forEach((l, i) =>
        text(l, xRight - 2 - h.titleLabelW, ty + 1.5 + i * titleLineMm, titleLineMm, pt + 1, 700));
      const cy = ty + 1.5 + h.titleLines.length * titleLineMm;
      text("الفصل:", xRight - 2, cy, lineMm, pt, 700, GREEN);
      text(h.chapter, xRight - 2 - h.chapterLabelW, cy, lineMm, pt, 600, "#33443a");
    } else if (seg.kind === "continuation") {
      text(`تكملة ${headerText.title.trim() || "الخطة اليومية"}`, xRight, y + 1, headMm, headPt, 700, GREEN, "right", TITLE_FONT);
      seg.titleLines.forEach((l, i) => text(l, xRight - 40, y + 1 + i * headMm, headMm, pt, 700));
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = Math.max(1, 0.4 * s);
      ctx.beginPath();
      ctx.moveTo(contentX * s, (y + seg.height - seg.gapAfter) * s);
      ctx.lineTo(xRight * s, (y + seg.height - seg.gapAfter) * s);
      ctx.stroke();
    } else if (seg.kind === "section") {
      box(contentX, y, contentW, seg.height - seg.gapAfter);
      text(seg.continued ? `${seg.title.replace(/:$/, "")} (تكملة):` : seg.title,
        xRight - 2.5, y + density.pad, headMm, headPt, 700, GREEN, "right", TITLE_FONT);
      let ly = y + density.pad + headMm + 0.5;
      for (const l of seg.lines) {
        ly += l.gapBefore;
        const lh = l.subhead ? headMm : lineMm;
        text(l.text, xRight - 2.5 - l.indent, ly, lh,
          l.subhead ? pt + 0.3 : pt, l.subhead ? 700 : 400, l.subhead ? "#1d3a28" : INK);
        ly += lh + l.gapAfter;
      }
    } else if (seg.kind === "methods") {
      box(contentX, y, contentW, seg.height - seg.gapAfter);
      text("طرائق التدريس:", xRight - 2.5, y + density.pad, headMm, headPt, 700, GREEN, "right", TITLE_FONT);
      let ry = y + density.pad + headMm + 0.8;
      for (const row of seg.rows) {
        let cx = xRight - 2.5;
        for (const c of row) {
          const x = cx - c.w;
          ctx.beginPath();
          ctx.roundRect(x * s, ry * s, c.w * s, 6.6 * s, 3.3 * s);
          ctx.fillStyle = c.on ? "#e7f0e2" : "#ffffff";
          ctx.fill();
          ctx.strokeStyle = c.on ? GREEN : "#b6c0b2";
          ctx.lineWidth = Math.max(1, (c.on ? 0.42 : 0.28) * s);
          ctx.stroke();
          // الرقم بدائرة وحدها، منفصل عن النص بمسافة ثابتة
          ctx.beginPath();
          ctx.arc((cx - 4.2) * s, (ry + 3.5) * s, 2.4 * s, 0, Math.PI * 2);
          ctx.fillStyle = c.on ? GREEN : "#eef1ec";
          ctx.fill();
          text(toArNum(c.n), cx - 4.2, ry + 1.2, 4.6, pt - 1, 700, c.on ? "#ffffff" : "#4c5a50", "center");
          text(c.label, cx - 8.4, ry + 1, 5, pt, c.on ? 700 : 400, c.on ? GREEN : "#46534a");
          cx = x - 2.5;
        }
        ry += 6.6 + 1.6;
      }
    } else {
      // خانتان فقط موزعتان على عرض الورقة: اسم المشرف يمين والتوقيع
      // يسار، بسطر منقّط طويل للكتابة اليدوية. التاريخ انلغى نهائيًا،
      // والخطط القديمة تنرسم بنفس الشريط الجديد لأن الرسم من المحتوى.
      const w = contentW / 2;
      const boxH = seg.height - (headerText.footerNote?.trim() ? 4.8 : 0);
      [headerText.footerRight.trim() || "اسم المشرف:", headerText.footerLeft.trim() || "التوقيع:"].forEach((label, i) => {
        const x = contentX + (1 - i) * w;
        box(x, y, w, boxH);
        text(label, x + w - 2.5, y + 2.2, Math.max(5, footerPt * PT_MM * 1.3), footerPt, 600, "#3c463f", "right", FOOTER_FONT);
        setFont(footerPt, 600, FOOTER_FONT);
        const labelW = ctx.measureText(label).width / s;
        ctx.strokeStyle = "#c3ccc0";
        ctx.lineWidth = Math.max(1, 0.22 * s);
        ctx.setLineDash([2.2, 2.2]);
        ctx.beginPath();
        ctx.moveTo((x + 2.5) * s, (y + boxH - 2.2) * s);
        ctx.lineTo((x + w - 4 - labelW) * s, (y + boxH - 2.2) * s);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      const footerNote = headerText.footerNote?.trim();
      if (footerNote) {
        // عرض النص بعرض المحتوى، ويصغر الخط تلقائيًا لحد 6.2 نقطة؛
        // وإذا بقى أطول (حروف عريضة) ينقص من آخره بثلاث نقاط حتى
        // لا يخرج عن الإطار الأخضر ولا ينكسر سطر التذييل.
        const full = tidyPunctuation(footerNote);
        const maxW = contentW - 3;
        const widthOf = (v: string, size: number) => {
          setFont(size, 600);
          return measureW(ctx, v) / s;
        };
        let fSize = 9.2;
        while (fSize > 6.2 && widthOf(full, fSize) > maxW) {
          fSize = Math.max(6.2, +(fSize - 0.3).toFixed(2));
        }
        let shown = full;
        if (widthOf(full, fSize) > maxW) {
          let cut = full.length - 1;
          while (cut > 4 && widthOf(`${full.slice(0, cut).trimEnd()}…`, fSize) > maxW) cut -= 1;
          shown = `${full.slice(0, cut).trimEnd()}…`;
        }
        text(shown, contentX + contentW / 2, y + boxH + 0.8, 4, fSize, 600, "#3c463f", "center", FOOTER_FONT);
      }
    }
    y += seg.height;
  }

  if (layout.pages.length > 1) {
    text(`صفحة ${toArNum(pageIndex + 1)} من ${toArNum(layout.pages.length)}`,
      density.marginX, PAGE.h - density.marginBottom + 0.6, 4, 8.5, 400, "#6a766c", "left");
  }
  void d;
  return canvas;
}

/* ---------- قائمة المشاكل قبل الطباعة ---------- */

const SECTION_NAMES: Record<string, string> = {
  specialGoal: "الهدف الخاص", objectives: "الأهداف السلوكية", aids: "الوسائل التعليمية",
  intro: "المقدمة", presentation: "تنفيذ الدرس", evaluation: "التقويم", homework: "الواجب البيتي",
};

function textIssues(key: string, raw: string, at: { page: number; rect: Rect } | undefined): PlanIssue[] {
  const out: PlanIssue[] = [];
  const name = SECTION_NAMES[key] ?? key;
  const push = (id: string, title: string, detail: string) =>
    out.push({ id: `${key}-${id}`, severity: "warning", title, detail, page: at?.page, rect: at?.rect, field: key });
  if (/\.\.\.|…|TODO|دا ينكتب|يحتاج حلًا|___|\[\s*\]/.test(raw))
    push("placeholder", `${name}: نص غير مكتمل`, "بيه علامة مكان فارغ أو نقاط حذف. أكمله قبل الطباعة.");
  if (/[؟!،]{2,}/.test(raw))
    push("punct", `${name}: علامات ترقيم مكررة`, "مثل «؟؟» أو «،،». خلّي وحدة بس.");
  const opens = (raw.match(/«/g) ?? []).length, closes = (raw.match(/»/g) ?? []).length;
  if (opens !== closes)
    push("quote", `${name}: اقتباس غير مقفول`, `فتحات « عددها ${opens} وقفلات » عددها ${closes}.`);
  const po = (raw.match(/\(/g) ?? []).length, pc = (raw.match(/\)/g) ?? []).length;
  if (po !== pc)
    push("paren", `${name}: قوس غير مقفول`, `أقواس الفتح ${po} وأقواس القفل ${pc}.`);
  for (const para of raw.split("\n")) {
    if (para.split(/\s+/).filter(Boolean).length > 190) {
      push("long-para", `${name}: فقرة طويلة جدًا`, "فقرة وحدة فوق 190 كلمة تصعّب القراءة على الورقة. قسّمها فقرتين.");
      break;
    }
  }
  return out;
}

function inspect(plan: SheetPlan, layout: Layout, overflowMm: number, headerText: SheetHeader): { issues: PlanIssue[]; silenced: PlanIssue[] } {
  const d = plan.data;
  const issues: PlanIssue[] = [];
  // حقول قرر raad يخليها فارغة بهاي الخطة (v1.8.2): ما تنحسب مشكلة
  // والورقة تطلع «جاهزة» رغم فراغها، وبس تنعرض بقسم صغير بالمعاينة
  // حتى يرجّع تنبيهها إن غيّر رأيه. القرار لهاي الخطة وحدها.
  const silenced: PlanIssue[] = [];
  const at = (k: string) => layout.rects[k];
  const add = (id: string, severity: PlanIssue["severity"], title: string, detail: string, k?: string, field?: string, empty?: boolean) => {
    const issue: PlanIssue = { id, severity, title, detail, page: k ? at(k)?.page : undefined, rect: k ? at(k)?.rect : undefined, field, empty };
    if (empty && field && (d.blankOk ?? []).includes(field)) silenced.push(issue);
    else issues.push(issue);
  };

  if (!headerText.school.trim()) add("school", "error", "اسم المدرسة فارغ", "اسم المدرسة يسار الترويسة فارغ. اضغط المشكلة واكتبه هنا فينحفظ لكل خططك، أو خلّيه فارغ بهاي الخطة.", "school", "school", true);
  if (!d.lessonNo.trim()) add("lessonNo", "error", "الدرس (الحصة) فارغ", "خانة الدرس فارغة. اضغط المشكلة واختر الحصة هنا، أو خلّيها فارغة للكتابة اليدوية.", "lessonNo", "lessonNo", true);
  if (!d.title.trim()) add("title", "error", "عنوان الدرس فارغ", "الورقة بلا عنوان درس.", "title", "title", true);
  if (!plan.date) add("date", "error", "التاريخ فارغ", "اليوم والتاريخ ما يطلعان بالترويسة.", "date", "date", true);
  if (!d.subject.trim()) add("subject", "error", "اسم المادة فارغ", "المادة يسار الترويسة فارغة.", "subject", "subject", true);
  if (layout.titleLineCount > 2)
    add("title-long", "warning", "عنوان الدرس طويل", `العنوان يأخذ ${layout.titleLineCount} أسطر بالترويسة ويزاحم بقية الورقة. اختصره إن أمكن.`, "title", "title");

  const bodies: Record<string, string> = {
    specialGoal: d.specialGoal, aids: d.aids, intro: d.intro,
    presentation: d.presentation, evaluation: stripEvalTags(d.evaluation), homework: d.homework,
  };
  for (const [k, v] of Object.entries(bodies)) {
    if (!v.trim()) add(`missing-${k}`, "error", `${SECTION_NAMES[k]} مفقود`, "هذا القسم فارغ بالورقة. اضغط المشكلة واكتبه هنا، أو خلّيه فارغ بقصدك.", k, k, true);
    else issues.push(...textIssues(k, v, at(k)));
  }
  const objectives = d.objectives.filter((o) => o.trim());
  if (!d.showObjectives)
    add("objectives-hidden", "warning", "الأهداف السلوكية مخفية", "أنت مطفّي إظهارها بالورقة، فالفورما ناقصة حقلًا. اضغط المشكلة وشغّلها هنا إن تريدها كاملة.", undefined, "objectives");
  else if (!objectives.length)
    add("objectives", "error", "الأهداف السلوكية مفقودة", "ما في أي هدف سلوكي مكتوب.", "objectives", "objectives", true);
  else if (objectives.length < 3)
    add("objectives-few", "warning", "الأهداف السلوكية قليلة", `${objectives.length} بس؛ المعتاد خمسة تغطي مواضيع الدرس.`, "objectives", "objectives");
  if (!d.methods.length)
    add("methods", "error", "طرائق التدريس غير مختارة", "ما اخترت أي طريقة، فالحبوب كلها تطلع غير معلّمة.", "methods", "methods", true);

  (d.extraSections ?? []).forEach((x, i) => {
    if (x.title.trim() && !x.text.trim())
      add(`extra-empty-${i}`, "warning", `قسم «${x.title.trim()}» فارغ`, "أضفت هذا القسم وعنوانه مكتوب بس نصه فارغ، فيطلع بالورقة صندوقًا فارغًا. اكتب نصه من «تعديل» أو احذف القسم.");
  });
  if (layout.pages.length > 1)
    add("overflow", "warning",
      `النص أطول من ورقة واحدة — ${layout.pages.length} صفحات`,
      `حتى بأصغر خط مقروء (${MIN_PT} نقطة) زاد المحتوى عن الورقة بنحو ${Math.max(1, Math.round(overflowMm))} مم، فتوزّع على ${layout.pages.length} صفحات بخط ${layout.pt} نقطة دون قص أي سطر. قصّر تنفيذ الدرس أو قلّل المواضيع إن تريدها ورقة وحدة.`,
      "continuation", "presentation");
  return { issues, silenced };
}

/* ---------- الواجهة العامة ---------- */

export type RenderedPage = {
  /** null من تجي الصفحة من الذاكرة المؤقتة: اللوحة وحدها 16 ميغابايت
   * بالذاكرة، وعشر لوحات على الآيفون عبء حقيقي، والصورة تكفي لكل شي */
  canvas: HTMLCanvasElement | null;
  jpeg: Blob; url: string; width: number; height: number;
  /** صورة الصفحة داخل PDF: مفهرسة خفيفة، أو JPEG إن ما دعم الجهاز الضغط */
  pdf: PdfPageImage;
};
export type RenderedPlan = {
  key: string; pages: RenderedPage[]; issues: PlanIssue[];
  /** تنبيهات حقول فارغة أسكتها raad بهاي الخطة: برا العدّ، وتترجع من المعاينة */
  silenced: PlanIssue[];
  pt: number; overflowMm: number;
};

/** آخر باب قبل الرسم (v1.13.0): خطة وصلت للرسم بلا تنقية
 * مدخل — معاينة أو طباعة أو PDF بأي طريق — يتنقّى تقويمها
 * هنا لبوابة فصلها وموضوعها، فالسؤال المخالف ما يظهر ولو
 * لحظة. علامة مطابقة (فحص سابق أو تعديل يدوي) تبقي النص
 * حرفيًا، والفارغ بقصد يبقى فارغًا. */
export function purifiedSheetPlan(plan: SheetPlan): SheetPlan {
  const d = plan.data;
  const r = purifyEvaluation(plan.grade, plan.chapter, d.topics, d.evaluation, {
    gate: d.evalGate, blankOk: (d.blankOk ?? []).includes("evaluation"), variant: d.evalVariant ?? 0,
  });
  return r.changed ? { ...plan, data: { ...d, evaluation: r.text, evalGate: r.gate } } : plan;
}

export const planKey = (plan: SheetPlan, header: SheetHeader = DEFAULT_HEADER, fontId: FontId = DEFAULT_FONT_ID, fontSize: number = DEFAULT_FONT_SIZE) => {
  const p = purifiedSheetPlan(plan);
  return JSON.stringify({ g: p.grade, c: p.chapter, d: p.date, data: p.data, h: header, f: fontId, s: clampFontSize(fontSize) });
};

/**
 * ضغط صورة الصفحة. الدقة ما انمسّت (8 بكسل/مم = 203 نقطة بالبوصة،
 * 1680×2376 للصفحة)، والجودة وحدها نزلت من 0.90 إلى 0.76 بعد قياس
 * 2026-12-21: الورقة الطويلة نفسها كانت 634 كيلوبايت وعشر أوراق
 * 6.1 ميغابايت، فالتأخير اللي حسّ بيه raad بتيليغرام حجم ملف على
 * الشبكة لا رسم أوراق. الحروف تبقى حادة بالتكبير لأن عدد البكسلات
 * نفسه؛ اللي راح هو فائض ضغط ما تبينه العين على نص أسود فوق أبيض.
 */
const JPEG_QUALITY = 0.76;

/** صفحات مرسومة بذاكرة الجلسة بمفتاح محتواها الكامل (الخطة والترويسة).
 * خطة ما تغيرت ما تنرسم مرة ثانية أبدًا: التجهيز المسبق بالمكتبة
 * والمحرر وخطة الفصل كلها تصبّ هنا، وضغطة السحب تجمّع صورًا جاهزة.
 * الحد بايتات وعدد معًا (v1.8.1): الورقة الكثيفة بصفحتين تزن نحو
 * ميغابايت ونصف بين JPEG المعاينة وصورة PDF، فـ28 ورقة بالعدد وحده
 * كانت تقدر تمسك أكثر من 30 ميغابايت وتخلي iOS يقفل التبويب. الرسم
 * الجاري برا الذاكرة حتى يكتمل وينعرف وزنه، وطلبه المكرر ينضم له. */
type RenderCore = Omit<RenderedPlan, "pages"> & { pages: Omit<RenderedPage, "url" | "canvas">[] };
const renderCache = new ByteCache<RenderCore>(16 * 1024 * 1024, 28);
const renderPending = new Map<string, Promise<RenderCore>>();
const renderBytes = (key: string, core: RenderCore) =>
  key.length * 2 + core.pages.reduce((n, p) => n + p.jpeg.size + p.pdf.bytes.length, 0);

/** انتظار الخط لكل اختيار وحده: تبديل الخط يعيد الانتظار لخطه
 * الجديد قبل القياس، والرسم المتكرر بنفس الخط ما ينتظر من جديد. */
const fontsWarmed = new Map<FontId, Promise<void>>();
function loadFonts(fontId: FontId): Promise<void> {
  let p = fontsWarmed.get(fontId);
  if (!p) {
    p = waitForFont(fontChoice(fontId));
    fontsWarmed.set(fontId, p);
  }
  return p;
}
/** كل خطوط الورقة: الجسم والترويسة والعناوين والتذييل، حتى
 * القياس والرسم يصيران على الخطوط نفسها اللي تطلع بالطباعة */
async function loadSheetFonts(plan: SheetPlan, fontId: FontId): Promise<void> {
  const prefs = plan.data.fontPrefs ?? {};
  const ids = new Set<FontId>([
    fontId,
    resolveSheetFont(prefs.headerFont, "amiri").id,
    resolveSheetFont(prefs.titleFont, fontId).id,
    resolveSheetFont(prefs.footerFont, fontId).id,
  ]);
  await Promise.all([...ids].map((id) => loadFonts(id)));
}

/**
 * يرسم الخطة صفحات A4 نهائية: محاولات ملاءمة صفحة واحدة بمراحل مولّد
 * الأسئلة (مسافات أولًا ثم خط بخطوات صغيرة حتى 10pt)، وإن تعذّر
 * الاحتواء فتقسيم نظيف بخط مريح دون قص أي سطر. صور JPEG الناتجة هي
 * نفسها اللي تنعرض بالمعاينة وتدخل ملف PDF.
 */
export async function renderPlanPages(
  plan: SheetPlan, urls = true, header: SheetHeader = DEFAULT_HEADER, fontId: FontId = DEFAULT_FONT_ID,
  fontSize: number = DEFAULT_FONT_SIZE,
): Promise<RenderedPlan> {
  plan = purifiedSheetPlan(plan);
  const key = planKey(plan, header, fontId, fontSize);
  let core = renderCache.get(key);
  if (!core) {
    let pending = renderPending.get(key);
    if (!pending) {
      pending = renderPlanCold(plan, header, key, fontId, clampFontSize(fontSize))
        .then((fresh) => {
          renderPending.delete(key);
          renderCache.set(key, fresh, renderBytes(key, fresh));
          return fresh;
        })
        .catch((e: unknown) => {
          renderPending.delete(key);
          throw e;
        });
      renderPending.set(key, pending);
    }
    core = await pending;
  }
  return {
    ...core,
    pages: core.pages.map((p) => ({ ...p, canvas: null, url: urls ? URL.createObjectURL(p.jpeg) : "" })),
  };
}

/* ---------- ترميز PDF المفهرس (v1.7.0) ---------- */

/**
 * ملف raad أبو 3 ميغابايت علّته JPEG: ضغط صور فوتوغرافية على نص
 * أسود فوق أبيض يصرف أكثره على هالات حول الحروف. الورقة كلها
 * 16 لونًا فعليًا (ألوان الفورما ودرجات تنعيم الحروف بينها وبين
 * الأبيض)، فتُفهرس بفهارس 4-بت وتُضغط Flate بضغط المتصفح نفسه.
 * القياس على ورقة عربية كثيفة بنفس الدقة: JPEG ‏695 كيلوبايت،
 * المفهرسة بثمانية ألوان 190، واللوحة المحسوبة لكل صفحة 234، والأحادية 80 بس
 * بلا ألوان. عند تكبير 230٪ الحروف المفهرسة بنفس حدة الأصل وأنظف
 * من JPEG. PDF نصي متجهي اندرس وترُك: يحتاج محرك تشكيل حروف
 * عربية وخطًا مضمّنًا بحجم ميغابايتات بالحزمة، وهو عكس «خفيف سلس».
 */
// ثمانية ألوان لا ستة عشر: المقارنة المقاسة 190 مقابل 223 كيلوبايت
// للورقة الكثيفة نفسها، والحروف عند 230٪ بنفس الحدة، فعشر أوراق
// كثيفة تبقى دون 2 ميغابايت وأربع دون 1
const PALETTE: [number, number, number][] = [
  [255,255,255],[23,32,26],[20,83,45],[154,116,20],
  [174,187,169],[231,240,226],[139,144,140],[70,83,74],
];
const PALETTE_HEX = (PALETTE.flat().map((c) => c.toString(16).padStart(2, "0")).join("") + "0".repeat(48)).slice(0, 96);
const indexCache = new Map<number, number>();
function paletteIndex(r: number, g: number, b: number): number {
  const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
  let v = indexCache.get(key);
  if (v !== undefined) return v;
  let best = 0; let bd = Infinity;
  PALETTE.forEach(([pr, pg, pb], i) => {
    const d = (r-pr)*(r-pr)*3 + (g-pg)*(g-pg)*4 + (b-pb)*(b-pb)*2;
    if (d < bd) { bd = d; best = i; }
  });
  indexCache.set(key, best);
  return best;
}

async function encodeIndexed(canvas: HTMLCanvasElement): Promise<PdfPageImage | null> {
  const CS = (window as unknown as { CompressionStream?: typeof CompressionStream }).CompressionStream;
  if (!CS) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  const rowBytes = Math.ceil(w / 2);
  const packed = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4; const out = y * rowBytes;
    for (let x = 0; x < w; x += 2) {
      let hi = 0; let lo = 0;
      const i = row + x * 4;
      // الأبيض هو أكثر الورقة، فيُعرف بفحص واحد بلا بحث لوحة
      if (data[i]! < 250 || data[i+1]! < 250 || data[i+2]! < 250)
        hi = paletteIndex(data[i]!, data[i+1]!, data[i+2]!);
      if (x + 1 < w && (data[i+4]! < 250 || data[i+5]! < 250 || data[i+6]! < 250))
        lo = paletteIndex(data[i+4]!, data[i+5]!, data[i+6]!);
      packed[out + (x >> 1)] = (hi << 4) | lo;
    }
    // تسليم الخيط دوريًا حتى لا تجمد الواجهة أثناء ترميز أوراق كثيرة
    if (y % 600 === 599) await new Promise<void>((r) => setTimeout(r, 0));
  }
  const stream = new Blob([packed as BlobPart]).stream().pipeThrough(new CS("deflate"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return { kind: "indexed", bytes, width: w, height: h, paletteHex: PALETTE_HEX };
}

async function renderPlanCold(plan: SheetPlan, header: SheetHeader, key: string, fontId: FontId, fontSize: number = DEFAULT_FONT_SIZE) {
  await loadSheetFonts(plan, fontId);
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("تعذر تجهيز الورقة على هذا الجهاز");
  // الحجم المختار سقف البداية، والنزول بعده يبقي الورقة صفحة واحدة
  const basePt = clampFontSize(fontSize);
  const attempts: { pt: number; density: Density }[] = STAGES.map((density) => ({ pt: basePt, density }));
  const tight = STAGES[STAGES.length - 1]!;
  // خطوات نزول دقيقة (0.2pt): الخطوة الخشنة كانت تخلي طلب حجم أكبر
  // يطلّع خطًا فعليًا أصغر من طلب أصغر منه
  for (let pt = basePt - 0.2; ; pt -= 0.2) {
    const size = Math.max(MIN_PT, Math.round(pt * 100) / 100);
    if (size >= (attempts[attempts.length - 1]?.pt ?? 0) - 0.01) break;
    attempts.push({ pt: size, density: tight });
    if (size <= MIN_PT) break;
  }
  let layout: Layout | null = null;
  let overflowMm = 0;
  for (const a of attempts) {
    const candidate = layoutPlan(plan, header, a.pt, a.density, measure, fontId);
    overflowMm = candidate.onePageMm - candidate.contentMm;
    if (overflowMm <= 0) { layout = candidate; break; }
  }
  if (!layout) {
    // أطول من ورقة بأصغر خط مقروء: صفحات نظيفة بخط مريح بدل ضغط غير مقروء
    layout = layoutPlan(plan, header, Math.min(11, basePt), STAGES[2]!, measure, fontId);
  } else {
    overflowMm = 0;
  }
  const pages: Omit<RenderedPage, "url" | "canvas">[] = [];
  for (let i = 0; i < layout.pages.length; i++) {
    const canvas = drawPage(plan, header, layout, i, fontId);
    const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", JPEG_QUALITY));
    if (!jpeg) throw new Error(`الصفحة ${i + 1} ما طلّعت صورة`);
    const pdf = await encodeIndexed(canvas).catch(() => null)
      ?? { kind: "jpeg" as const, bytes: new Uint8Array(await jpeg.arrayBuffer()), width: canvas.width, height: canvas.height };
    pages.push({ jpeg, pdf, width: canvas.width, height: canvas.height });
    // تحرير اللوحة فورًا: عشر لوحات A4 بالذاكرة تخنق الآيفون
    canvas.width = 0; canvas.height = 0;
  }
  const check = inspect(plan, layout, overflowMm, header);
  return { key, pages, issues: check.issues, silenced: check.silenced, pt: layout.pt, overflowMm };
}

export function releaseRendered(r: RenderedPlan | null) {
  if (!r) return;
  for (const p of r.pages) if (p.url) URL.revokeObjectURL(p.url);
}

/** ملف PDF من صور الصفحات النهائية نفسها، بترتيب الخطط وصفحاتها */
export async function pdfFromRendered(list: RenderedPlan[]): Promise<{ blob: Blob; pages: number }> {
  const pages: PdfPageImage[] = list.flatMap((r) => r.pages.map((p) => p.pdf));
  return { blob: pdfFromJpegs(pages), pages: pages.length };
}

/** صورة الخطة كاملة من صور الصفحات النهائية نفسها: صفحة وحدة كما
 * هي، وصفحتان بصورة وحدة دون قص */
export async function pngFromRendered(r: RenderedPlan): Promise<Blob> {
  const bitmaps = await Promise.all(r.pages.map(async (p) => {
    if (typeof createImageBitmap === "function") return createImageBitmap(p.jpeg);
    const url = URL.createObjectURL(p.jpeg);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }));
  const gap = r.pages.length > 1 ? 32 : 0;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(...r.pages.map((p) => p.width));
  canvas.height = r.pages.reduce((a, p) => a + p.height, 0) + gap * (r.pages.length - 1);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = r.pages.length > 1 ? "#d8ddd8" : "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  r.pages.forEach((p, i) => {
    ctx.drawImage(bitmaps[i]!, 0, y, p.width, p.height);
    y += p.height + gap;
  });
  for (const b of bitmaps) if ("close" in b) b.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  canvas.width = 0; canvas.height = 0;
  if (!blob) throw new Error("اللوحة ما طلّعت صورة");
  return blob;
}

/* ---------- الحفظ المباشر: من سجلّي كما هو ---------- */
// نافذة حفظ النظام على الحاسبة (Chrome/Edge): إطار Muse يحجب رابط
// التنزيل بصمت، أما نافذة الحفظ فتكتب الملف على القرص مباشرة بضغطة
// المعلم ولا تمر بآلية التنزيل المحجوبة أصلًا.
type SavePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }>;
};

export const canSaveWithPicker = (): boolean =>
  typeof window !== "undefined" && typeof (window as SavePickerWindow).showSaveFilePicker === "function";

export async function saveWithPicker(
  blob: Blob, filename: string,
): Promise<"saved" | "cancelled" | "unsupported" | "failed"> {
  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (!picker) return "unsupported";
  const ext = filename.includes(".") ? `.${filename.split(".").pop()!.toLowerCase()}` : "";
  try {
    const handle = await picker.call(window, {
      suggestedName: filename,
      ...(ext && blob.type
        ? { types: [{ description: "ملف الخطة اليومية", accept: { [blob.type.split(";")[0]!]: [ext] } }] }
        : {}),
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return "saved";
  } catch (err) {
    return err instanceof DOMException && err.name === "AbortError" ? "cancelled" : "failed";
  }
}
