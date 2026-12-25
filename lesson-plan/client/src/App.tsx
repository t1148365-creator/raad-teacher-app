import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACTION_FIELDS as FIELDS, SafeAreaTopScrim, fileToBase64 } from "./sdkShim";
import {
ArrowDown, ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, Copy, Download, ExternalLink, Eye, FileText, GripVertical, Image as ImageIcon, Layers,
ChevronLeft, ChevronRight, Loader2, Maximize, MessageCircle, Minus, Pencil, Plus, Printer, RefreshCw, RotateCcw, Save, Send, Share2, Sparkles, Star, Trash2, Type, Upload, X, ZoomIn, ZoomOut,
} from "lucide-react";
import {
  api, buildChapterDates, buildWeekDates, exportStandaloneBackup, getGeminiApiKey, importStandaloneBackup,
  loadSchedule, saveSchedule, setGeminiApiKey,
  type ScheduleConfig, type TrashRow,
} from "./api";
import { loadPdfJs, warmPdfJs, type PdfDoc } from "./pdfLite";
import {
  DEFAULT_HEADER, canSaveWithPicker, fmtDate, pdfFromRendered, planKey, pngFromRendered,
  purifiedSheetPlan, releaseRendered, renderPlanPages, saveWithPicker, weekday,
  type PlanIssue, type RenderedPlan, type SheetHeader,
} from "./planSheet";
import { PrintPreview } from "./PrintPreview";
import {
  FONT_CHOICES, FONT_SIZE_MAX, FONT_SIZE_MIN, applyFontChoice, clampFontSize, fontChoice,
  loadAllFontStylesheets, loadStoredFontId, loadStoredFontSize, storeFontId, storeFontSize,
  waitForFont, type FontId,
} from "./fonts";
import { ByteCache } from "./byteCache";
import { CURRICULUM, LESSON_TYPES, METHODS, SAMPLES, detectedAnnualGrade, emptyPlan, homeworkVariants, introVariants, localAids, localHead, localIntro, localPart, localTail, type FontPrefs, type PlanData } from "./data";
import { alternativeEvalQuestion, buildEvaluation, evalGateKey, evalLines, evalShortNote, isMinisterialEvaluation, purifyEvaluation, stripEvalTags } from "./ministerialEval";
import { pointerForIndex, resolvePointer, topicIdAt } from "./pointer";
import { StoppedError, aiSection, failureReason } from "./genPool";

type Plan = { id: number | null; grade: number; chapter: string; date: string; data: PlanData; sample?: boolean; queueStart?: number; queueMax?: number; genSecs?: number };
type SectionKey = "specialGoal" | "objectives" | "aids" | "intro" | "presentation" | "evaluation" | "homework";
/** حالة كتابة أجزاء الخطة: كل جزء يصل وحده ويمتلئ مكانه بالورقة. */
type GenArgs = { grade: number; chapter: string; topics: string[]; lessonType: string; previous?: string; otherTopics: string[]; force?: boolean };
type GenState = {
  pending: string[]; done: string[]; failed: string[]; labels: Record<string, string>; started: number;
  args: GenArgs; groups: string[][]; parts: (string | null)[]; timings?: Record<string, number>;
  cachedKeys?: string[]; reasons?: Record<string, string>; retrying?: string[];
  /** مواضيع الخطة التالية بالطابور: تنكتب بالخلفية بعد اكتمال الحالية */
  nextTopics?: string[];
};

/**
 * حالة الشاشة محفوظة على جهاز raad نفسه. هاي هي علّة «يخرج للرئيسية
 * أثناء التوليد والحفظ» (2026-12-21): الخطة والتوليد كانا بالذاكرة فقط،
 * فأي إعادة تحميل — نشر نسخة جديدة أثناء استعماله، أو إعادة تحميل
 * إطار الآيفون — تصفّر كل شي وترجّعه للرئيسية. هسه الورقة وتعديلاتها
 * وأقسامها اللي وصلت ووضع العرض وموضع التمرير تنحفظ مع كل تغيير،
 * وبعد أي إعادة تحميل ترجع الشاشة نفسها وتُستأنف الأقسام الناقصة.
 */
type Session = {
  view: "new" | "saved" | "samples"; plan: Plan | null; gen: GenState | null;
  mode: "edit" | "preview"; grade: number; chapter: string; topics: string[];
  lessonType: string; date: string; lessonNo: string; section: string;
  count: number; manual: boolean; customTopics: string[];
  chapterMode?: boolean; weekMode?: boolean; perPlan?: number; chapterScope?: "all" | "rest";
  /** تقويم الورقة المستعادة اننقّى عند التحميل ويلزم حفظ تنقيته إن محفوظة */
  evalPurified?: boolean;
};
/** الممرّر الفعلي قد يكون النافذة أو حاوية الإطار، فنقرأ ونضبط الاثنين. */
function scrollEls(): Element[] {
  return [document.scrollingElement, document.querySelector(".hatch-space-root")]
    .filter((x): x is Element => !!x);
}
const currentScroll = () => Math.max(window.scrollY, ...scrollEls().map((e) => e.scrollTop), 0);
const applyScroll = (y: number) => { window.scrollTo({ top: y }); scrollEls().forEach((e) => { e.scrollTop = y; }); };
const SESSION_KEY = "lkht-session-v1";
const SCROLL_KEY = "lkht-scroll-v1";
const LOG_KEY = "lkht-log-v1";
/** سجل أحداث تشخيصي بلا أي محتوى خطط: يميّز إعادة التحميل من تصفير الحالة. */
function logEvent(e: string) {
  try {
    const v = JSON.parse(storeGet(LOG_KEY) ?? "[]") as { t: string; e: string }[];
    storeSet(LOG_KEY, JSON.stringify([...v.slice(-49), { t: new Date().toISOString(), e }]));
  } catch { /* السجل اختياري */ }
}
function storeGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { try { return sessionStorage.getItem(k); } catch { return null; } }
}
function storeSet(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { try { sessionStorage.setItem(k, v); } catch { /* التخزين محجوب: البرنامج يكمل دون استعادة */ } }
}
function loadSession(): Partial<Session> | null {
  try {
    const raw = storeGet(SESSION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Session>;
    if (v.plan && (typeof v.plan.chapter !== "string" || !v.plan.data || !Array.isArray(v.plan.data.topics))) return null;
    if (v.gen && (!Array.isArray(v.gen.pending) || !v.gen.args || !Array.isArray(v.gen.groups))) v.gen = null;
    if (!v.plan) v.gen = null;
    // جلسة مستعادة من الجهاز (v1.13.0): تقويمها القديم يتنقّى
    // قبل أول رسم، فالمخالف ما يظهر ولو لحظة بعد إعادة التحميل
    if (v.plan) {
      const d = v.plan.data;
      const r = purifyEvaluation(v.plan.grade, v.plan.chapter, d.topics, d.evaluation ?? "", {
        gate: d.evalGate, blankOk: (d.blankOk ?? []).includes("evaluation"), variant: d.evalVariant ?? 0,
      });
      if (r.changed) {
        v.plan = { ...v.plan, data: { ...d, evaluation: r.text, evalGate: r.gate } };
        v.evalPurified = true;
      }
    }
    return v;
  } catch { return null; }
}

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--text)] active:opacity-70 disabled:opacity-40";
const btnPrimary = "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)] active:opacity-80 disabled:opacity-40";
const input = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]";

/** وجهة الملف الجاهز. روابط واتساب وتيليغرام العميقة ما ترفق ملفًا،
 * فالمشاركة تروح بقائمة مشاركة الجهاز والملف نفسه ويّاها، وraad
 * يختار البرنامج والمحادثة منها. */
type Intent = "save" | "whatsapp" | "telegram";
/** ملف مفحوص وجاهز: shareFile يُبنى ويُفحص بـ canShare أثناء التجهيز،
 * حتى ضغطة المشاركة تستدعي navigator.share فورًا دون أي انتظار قبلها
 * (أي await قبلها يلغي إيماءة المستخدم بالآيفون). null يعني مشاركة
 * النظام محجوبة بهذا الإطار، فتنعرض الرسالة والبدائل صراحة. */
type ReadyFile = {
  blob: Blob; name: string; intent: Intent; pages?: number;
  shareFile: File | null; text: string; order?: string[];
  /** زمن التجهيز من الضغطة حتى الملف المفحوص، يطلع على البطاقة */
  prepMs?: number;
};

const isFramed = () => { try { return window.self !== window.top; } catch { return true; } };
const fmtSize = (n: number) =>
  n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} ميغابايت` : `${Math.max(1, Math.round(n / 1024))} كيلوبايت`;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** حفظ أو قراءة مهمة تُعاد بهدوء إن رفضها ازدحام لحظي أو انقطاع
 * قصير: خطة انكتبت ما تضيع لأن حفظها صادف لحظة مزدحمة. */
async function retryQuiet<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let n = 1; n <= attempts; n++) {
    try { return await fn(); } catch (e) {
      last = e;
      if (n < attempts) await sleep(n * 3_000 + Math.random() * 1_500);
    }
  }
  throw last;
}

/** ملف PDF واحد من خطط مرتبة: كل خطة تُرسم صفحات A4 نهائية بدوال
 * مولّد الأسئلة (planSheet.ts) — لا تصوير شاشة بعد اليوم، فلا قصّ
 * ولا إزاحة، والخطة الأطول من ورقة تطلع صفحتين نظيفتين. */
async function buildPdf(
  plans: Plan[], header: SheetHeader, fontId: FontId, fontSize: number,
  onPage?: (done: number, total: number, bytes: number) => void,
) {
  // كل خطة تدخل الملف منقّاة التقويم (v1.13.0)، أيًا كان طريق وصولها
  plans = plans.map((pl) => ({ ...pl, ...purifiedSheetPlan(pl) }));
  const list: RenderedPlan[] = new Array(plans.length) as RenderedPlan[];
  let next = 0; let done = 0; let bytes = 0;
  // التوازي بحسب الجهاز (v1.8.3، مراجعة Antigravity الثانية): كل
  // ورقة قيد الرسم تحمل لوحة 1680×2376 (~16 ميغابايت) ونسخة
  // بكسلاتها مثلها أثناء الفهرسة، فثلاث أوراق معًا على الآيفون
  // ذروة ~100 ميغابايت عابرة فوق الذواكر المحدودة أصلًا، وهي
  // الضغط اللي يخلي iOS يقفل التبويب. على الجوال ورقة وحدة
  // كل مرة (الرسم والفهرسة شغل خيط رئيسي ما يتوازى أصلًا،
  // فالفرق انتظار ضغط الصورة والملف بس)، وعلى الحاسبة ثلاث
  // كما كانت. الترتيب محفوظ بمكان كل خطة، والتقدم يبلّغ بعدد
  // المكتمل وحجمه الحقيقي لحد هسه، والمجهّز مسبقًا يجي فورًا.
  const concurrency = (() => {
    try {
      return window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 820 ? 1 : 3;
    } catch { return 1; }
  })();
  const worker = async () => {
    while (next < plans.length) {
      const i = next++;
      // نسلّم الخيط للواجهة بين خطة وخطة حتى لا تجمد عند دمج أوراق كثيرة
      await new Promise<void>((r) => setTimeout(r, 0));
      const r = await renderPlanPages(plans[i]!, false, header, fontId, fontSize);
      list[i] = r;
      done += 1;
      bytes += r.pages.reduce((a, p) => a + p.pdf.bytes.length, 0);
      onPage?.(done, plans.length, bytes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, plans.length) }, worker));
  const { blob, pages } = await pdfFromRendered(list);
  return { blob, pages, pageCounts: list.map((r) => r.pages.length) };
}

/** مفتاح ملف مجهّز مسبقًا: الخطط بترتيبها وترويستها وخطها، فأي
 * تعديل بأي خطة أو بالترويسة أو تبديل الخط يبطل التجهيز وحده
 * دون ما ننتبه له يدويًا. */
const pdfKey = (plans: Plan[], header: SheetHeader, fontId: FontId, fontSize: number) =>
  plans.map((p) => planKey(p, header, fontId, fontSize)).join("\u0001");

/** فحص الملف المجهّز قبل إتاحة المشاركة: الحجم والنوع والتوقيع،
 * وللـ PDF عدد الصفحات من بنيته نفسها مقابل عدد الأوراق المختارة.
 * الخطأ يرجع برسالة عربية محددة، لا بصمت ولا بزر ميت.
 * الفحص بشرائح من الرأس والذيل بس (v1.8.3، مراجعة Antigravity
 * الثانية): قبلها كان الملف كله يُقرأ ويتحول نصًا لاتينيًا
 * للبحث عن /Type /Page، فملف 2 ميغابايت يصنع نسختين بحجمه
 * لحظة الفحص، والبحث نفسه قد يطابق داخل تيار صورة مضغوط
 * فيعدّ صفحات وهمية. ملفاتنا من pdfLite بنيتها ثابتة: كائن
 * /Type /Pages وبيه /Count هو ثاني كائن بالملف، قبل أي تيار
 * صورة (عند 16 صفحة يقع /Count عند البايت ~205، وشريحة
 * 8 كيلوبايت تسع مئات الصفحات)، و%%EOF آخر الملف حرفيًا.
 * فالفحص يقرأ 8 كيلوبايت من الرأس وكيلوبايت من الذيل مهما
 * كبر الملف، وعدد الصفحات من /Count وحده لا من عدّ المطابقات. */
async function validateFile(blob: Blob, kind: "pdf" | "png", expectedPages?: number): Promise<number> {
  const wantType = kind === "pdf" ? "application/pdf" : "image/png";
  if (!blob || blob.size === 0) throw new Error("الملف طلع فارغًا (حجمه صفر)");
  if (blob.type && blob.type !== wantType) throw new Error(`نوع الملف مو صحيح (${blob.type} بدل ${wantType})`);
  const latin1 = async (part: Blob) =>
    new TextDecoder("latin1").decode(new Uint8Array(await part.arrayBuffer()));
  if (kind === "png") {
    const sig = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    if (!(sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47))
      throw new Error("الصورة ما بيها توقيع PNG صحيح");
    return 0;
  }
  const head = await latin1(blob.slice(0, Math.min(blob.size, 8192)));
  if (!head.startsWith("%PDF-")) throw new Error("الملف ما بيه توقيع PDF صحيح (%PDF-)");
  const pages = Number(head.match(/\/Type\s*\/Pages\b[\s\S]*?\/Count\s+(\d+)/)?.[1] ?? 0);
  if (!pages) throw new Error("الملف ما بيه عدد صفحات ببنيته (/Count)، فما أتيح مشاركته");
  const tail = await latin1(blob.slice(Math.max(0, blob.size - 1024)));
  if (!tail.includes("%%EOF")) throw new Error("الملف ناقص من آخره (ما بيه %%EOF)، فما أتيح مشاركته");
  if (expectedPages && pages !== expectedPages)
    throw new Error(`عدد صفحات الملف (${pages}) ما يساوي الأوراق المختارة (${expectedPages})`);
  return pages;
}

/** تجهيز ملف المشاركة وفحص canShare({files}) هنا، أثناء التجهيز،
 * لا عند الضغطة. */
function prepareShareFile(blob: Blob, filename: string): File | null {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean; share?: unknown };
  if (typeof nav.share !== "function") return null;
  const candidates = [
    new File([blob], filename, { type: blob.type || "application/octet-stream" }),
    new File([blob], filename, { type: "application/octet-stream" }),
  ];
  return candidates.find((f) => { try { return !nav.canShare || nav.canShare({ files: [f] }); } catch { return false; } }) ?? null;
}

async function readyFile(blob: Blob, name: string, intent: Intent, kind: "pdf" | "png", text: string, expectedPages?: number, order?: string[], startedAt?: number): Promise<ReadyFile> {
  const pages = await validateFile(blob, kind, expectedPages);
  return { blob, name, intent, pages: kind === "pdf" ? pages : undefined, shareFile: prepareShareFile(blob, name), text, order, prepMs: startedAt ? performance.now() - startedAt : undefined };
}

/** نص الخطة الكامل، بديل نسخ يشتغل حتى لو انحجبت المشاركة والتنزيل. */
function planToText(pl: Plan, school: string): string {
  // نص النسخ منقّى وبلا وسوم مثل الورقة والملف حرفيًا (v1.13.0)
  const d = purifiedSheetPlan(pl).data;
  const lines = [
    `الخطة اليومية — ${d.title || pl.chapter}`,
    `${CURRICULUM[pl.grade]?.label ?? ""} · فصل ${pl.chapter}${pl.date ? ` · ${weekday(pl.date)} ${fmtDate(pl.date)}` : ""}${d.lessonNo ? ` · الدرس ${d.lessonNo}` : ""}${d.section ? ` · شعبة ${d.section}` : ""}`,
    school.trim() ? `المدرسة: ${school.trim()}` : "",
    d.topics.length ? `المواضيع: ${d.topics.join("، ")}` : "",
    "",
    d.specialGoal ? `الهدف الخاص:\n${d.specialGoal}\n` : "",
    d.objectives.filter((o) => o.trim()).length
      ? `الأهداف السلوكية:\n${d.objectives.filter((o) => o.trim()).map((o, i) => `${i + 1}- ${o}`).join("\n")}\n` : "",
    d.aids ? `الوسائل التعليمية: ${d.aids}\n` : "",
    d.methods.length ? `طرائق التدريس: ${d.methods.join("، ")}\n` : "",
    d.intro ? `المقدمة:\n${d.intro}\n` : "",
    d.presentation ? `تنفيذ الدرس (العرض):\n${d.presentation}\n` : "",
    d.evaluation ? `التقويم:\n${stripEvalTags(d.evaluation)}\n` : "",
    d.homework ? `الواجب البيتي:\n${d.homework}\n` : "",
    ...(d.extraSections ?? []).filter((x) => x.title.trim() || x.text.trim())
      .map((x) => `${x.title.trim() || "قسم إضافي"}:\n${x.text}\n`),
    d.notes ? `الملاحظات:\n${d.notes}` : "",
  ];
  return lines.filter(Boolean).join("\n").trim();
}

/** تعديل تقويم من معاينة الطباعة أو قرار «خلّيها فارغة» له:
 * علامة البوابة تنضبط ويّاه حتى ما ينمسح بإعادة الفتح (v1.13.0) */
function gateEvalPatch(
  grade: number, chapter: string, topics: string[], patch?: Partial<PlanData>,
): Partial<PlanData> | undefined {
  if (!patch) return patch;
  if (patch.evaluation === undefined && !(patch.blankOk ?? []).includes("evaluation")) return patch;
  return { ...patch, evalGate: evalGateKey(grade, chapter, topics) };
}

/* ---------- خطة فصل كاملة ---------- */

/** تقسيم المواضيع بالتسلسل خططًا متتالية؛ آخر خطة قد تكون أقل. */
const chunkTopics = (topics: string[], per: number): string[][] => {
  const out: string[][] = [];
  for (let i = 0; i < topics.length; i += per) out.push(topics.slice(i, i + per));
  return out;
};
const sheetsLabel = (n: number) => (n === 1 ? "ورقة واحدة" : n === 2 ? "ورقتان" : `${n} أوراق`);
const plansLabel = (n: number) => (n === 1 ? "خطة واحدة" : n === 2 ? "خطتان" : `${n} خطط`);

/**
 * مهمة توليد فصل كامل، محفوظة على جهاز raad مع كل خطوة. كل خطة تنحفظ
 * بالمكتبة فور اكتمال كتابتها وقبل بدء التالية، فالإيقاف أو إعادة
 * التحميل لا يفقدان ما اكتمل أبدًا؛ الاستئناف يطلب الخطط الناقصة فقط.
 */
type BatchJob = {
  id: string; grade: number; chapter: string; perPlan: number;
  startIndex: number; initialPtr: number; topics: string[];
  lessonType: string; lessonNo: string; section: string; school: string;
  groups: string[][]; dates: string[]; planIds: (number | null)[];
  titles: string[]; failed: number[]; running: boolean; stopping: boolean;
  current: number | null; createdAt: number;
  active?: number[]; retrying?: number[]; reasons?: Record<string, string>; startedAt?: number;
  /** أقسام وصلت من كل خطة، فالتقدم يبين قسمًا قسمًا لا خطة خطة بس */
  sections?: Record<string, number>;
  /** آخر فشل بتقديم المؤشر، يبين برسالة النهاية وما يندفن */
  pointerError?: string;
  /** خطة أسبوع بدل فصل كامل: نفس محرك التوليد والحفظ والمؤشر */
  kind?: "chapter" | "week";
  label?: string;
};
const BATCH_KEY = "lkht-batch-v1";
/** أين انحفظت مهمة الفصل فعلًا: local يبقى بعد إغلاق التبويب،
 * session يموت ويّاه، none ما انحفظت أصلًا. */
type BatchStore = "local" | "session" | "none";
function parseBatch(raw: string | null): BatchJob | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as BatchJob;
    if (!Array.isArray(v.groups) || !v.groups.length || !Array.isArray(v.planIds)) return null;
    // طلب كان جاريًا لحظة إعادة التحميل مات مع الصفحة: المهمة واقفة
    // على آخر خطة محفوظة، والاستئناف يكمل من الناقصة الأولى.
    return { ...v, running: false, stopping: false, current: null };
  } catch { return null; }
}
function loadBatch(): BatchJob | null {
  // النسختان قد توجدان معًا (محلية قديمة وجلستية أحدث بعد امتلاء
  // المحلي): الأحدث بإنشائها هي الحقيقة، لا أول ما يُقرأ. قبل
  // v1.8.3 كانت المحلية القديمة تحجب الجلستية الأحدث صامتًا.
  let local: BatchJob | null = null;
  let session: BatchJob | null = null;
  try { local = parseBatch(localStorage.getItem(BATCH_KEY)); } catch { /* محجوب */ }
  try { session = parseBatch(sessionStorage.getItem(BATCH_KEY)); } catch { /* محجوب */ }
  if (local && session) return (session.createdAt ?? 0) > (local.createdAt ?? 0) ? session : local;
  return local ?? session;
}
function storeBatch(v: BatchJob | null): BatchStore {
  if (!v) {
    try { localStorage.removeItem(BATCH_KEY); } catch { /* يكفي تصفير الحالة */ }
    try { sessionStorage.removeItem(BATCH_KEY); } catch { /* نفس الشي */ }
    return "local";
  }
  const raw = JSON.stringify(v);
  try {
    localStorage.setItem(BATCH_KEY, raw);
    // نجاح المحلي يلغي أي نسخة جلستية أقدم حتى لا ترجع تحجبها
    try { sessionStorage.removeItem(BATCH_KEY); } catch { /* لا نسخة */ }
    return "local";
  } catch { /* المحلي ممتلئ أو محجوب: محاولة تحرير ثم الجلسة بتنبيه */ }
  // السجل التشخيصي وموضع التمرير أول ما يُضحّى به: تشخيص لا
  // بيانات، وحجمهما قد يكفي لمهمة فصل صغيرة الحجم أصلًا.
  try { localStorage.removeItem(LOG_KEY); } catch { /* محجوب */ }
  try { localStorage.removeItem(SCROLL_KEY); } catch { /* محجوب */ }
  try {
    localStorage.setItem(BATCH_KEY, raw);
    try { sessionStorage.removeItem(BATCH_KEY); } catch { /* لا نسخة */ }
    return "local";
  } catch { /* بعده ممتلئ */ }
  try {
    sessionStorage.setItem(BATCH_KEY, raw);
    // النسخة المحلية القديمة تُمسح حتى لا تحجب الأحدث عند الرجوع
    try { localStorage.removeItem(BATCH_KEY); } catch { /* محجوب */ }
    return "session";
  } catch { return "none"; }
}

/**
 * تعديل ترويسة الورقة: كل سطر من مناطقها الثلاثة حقل يكتبه raad،
 * وينحفظ وحده بعد ما يوقف الكتابة، ويظهر كما هو بالخطط الجديدة
 * والمحفوظة عند تصديرها من جديد. اسم المدرسة موحّد هنا (v1.5.2)
 * وحقل المحرر مربوط بنفس القيمة، فما في نسختين تتعارضان.
 */
function HeaderSettings({ header, onChange, state, subject }: {
  header: SheetHeader; onChange: (h: SheetHeader) => void;
  state: string; subject: string;
}) {
  const school = header.school;
  const [geminiDraft, setGeminiDraft] = useState(() => getGeminiApiKey());
  const [geminiSaved, setGeminiSaved] = useState(() => !!getGeminiApiKey());
  const [geminiMsg, setGeminiMsg] = useState("");
  const set = (patch: Partial<SheetHeader>) => onChange({ ...header, ...patch });
  const field = (
    label: string, key: keyof SheetHeader, placeholder?: string,
  ) => (
    <label className="block text-xs font-bold text-[var(--dim)]">{label}
      <input {...FIELDS.saveHeader[key]} value={header[key] ?? ""} placeholder={placeholder}
        aria-label={label} onChange={(e) => set({ [key]: e.target.value })}
        className={`${input} mt-1`} />
    </label>
  );
  const changed = JSON.stringify({ ...header, school: "", footerNote: header.footerNote ?? "" }) !== JSON.stringify(DEFAULT_HEADER);
  return (
    <div className="pb-4">
      {/* شكلها على الورقة: المناطق الثلاثة بنفس ترتيبها ومحاذاتها */}
      <div aria-hidden className="mt-1 rounded-md border-2 border-[#14532d] bg-white px-3 py-2.5 text-[#17201a] shadow-[0_0_0_1px_#9a7414]">
        <div className="flex items-start gap-2">
          <div className="w-[31%] shrink-0 text-right">
            {header.right1 && <p className="font-amiri text-[15px] font-bold leading-tight text-[#14532d]">{header.right1}</p>}
            {header.right2 && <p className="font-amiri text-[13px] font-bold leading-tight text-[#14532d]">{header.right2}</p>}
            {header.right3 && <p className="font-amiri text-[12px] font-bold leading-tight text-[#33443a]">{header.right3}</p>}
          </div>
          <div className="min-w-0 flex-1 pt-0.5 text-center">
            {header.title && <p className="font-amiri text-[19px] font-bold leading-tight text-[#14532d]">{header.title}</p>}
            {header.title && (
              <span className="mx-auto mt-1 flex w-3/4 items-center gap-1.5">
                <span className="h-px flex-1 bg-[#9a7414]" />
                <span className="h-1.5 w-1.5 rotate-45 bg-[#9a7414]" />
                <span className="h-px flex-1 bg-[#9a7414]" />
              </span>
            )}
            {header.subtitle && <p className="mt-1 text-[11px] font-semibold text-[#9a7414]">{header.subtitle}</p>}
          </div>
          <div className="w-[31%] shrink-0 text-left">
            <p className={`text-[12px] font-bold leading-snug ${school ? "text-[#14532d]" : "text-[#8a968c]"}`}>{school || "اسم المدرسة:"}</p>
            <p className="text-[11px] font-semibold leading-snug">المادة: {subject}</p>
            {header.leftExtra && <p className="text-[11px] font-semibold leading-snug text-[#46534a]">{header.leftExtra}</p>}
          </div>
        </div>
        {header.footerNote?.trim() && (
          <p className="mt-2 border-t border-dashed border-[#c3ccc0] pt-1.5 text-center text-[11px] font-semibold text-[#3c463f]">
            {header.footerNote.trim()}
          </p>
        )}
      </div>

      <p className="mt-3 text-[13px] font-bold">يمين الورقة</p>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
        {field("السطر الأول", "right1")}
        {field("السطر الثاني", "right2")}
        {field("السطر الثالث (اختياري)", "right3", "المديرية العامة لتربية…")}
      </div>
      <p className="mt-3.5 text-[13px] font-bold">وسط الورقة</p>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {field("العنوان", "title")}
        {field("سطر تحت العنوان (اختياري)", "subtitle", "العام الدراسي ٢٠٢٦ – ٢٠٢٧")}
      </div>
      <p className="mt-3.5 text-[13px] font-bold">يسار الورقة</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--dim)]">
        اسم المدرسة هنا واحد لكل خططك: عدّله مرة وحدة فينحفظ وحده ويطلع بالخطط الجديدة والمحفوظة من تصدّرها من جديد. المادة وحدها تجي من كل خطة.
      </p>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {field("اسم المدرسة", "school", "ثانوية… المختلطة")}
        {field("سطر إضافي (اختياري)", "leftExtra", "اسم المدرّس مثلًا")}
      </div>
      <p className="mt-3.5 text-[13px] font-bold">أسفل الورقة (اختياري)</p>
      <div className="mt-1.5">
        {field("تذييل / توقيع أسفل الورقة (اختياري)", "footerNote", "مدرّس المادة: الأستاذ رعد · …")}
        <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
          يظهر سطرًا موحّدًا أسفل خانتي «اسم المشرف» و«التوقيع» داخل الإطار الأخضر. اتركه فارغًا إن ما تحتاجه.
        </p>
      </div>

      <p className="mt-3.5 text-[13px] font-bold">تذييل الورقة</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--dim)]">
        تسميتا خانتي أسفل الورقة. خلّيهما فارغتين فيطلعان «اسم المشرف:» و«التوقيع:» مثل المعتاد، أو اكتب غيرهما.
      </p>
      <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
        {field("خانة اليمين", "footerRight", "اسم المشرف:")}
        {field("خانة اليسار", "footerLeft", "التوقيع:")}
      </div>
      <div aria-hidden className="mt-2 flex overflow-hidden rounded-md border border-[#aebba9] bg-white text-[#3c463f]">
        <p className="flex-1 border-l border-[#aebba9] px-3 py-2 text-[12px] font-semibold">{header.footerRight.trim() || "اسم المشرف:"}</p>
        <p className="flex-1 px-3 py-2 text-[12px] font-semibold">{header.footerLeft.trim() || "التوقيع:"}</p>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!changed} onClick={() => onChange({ ...DEFAULT_HEADER, school: header.school })}
          className={`${btn} disabled:opacity-35`}>
          <RefreshCw size={15} /> إعادة الترويسة للافتراضي
        </button>
        <span role="status" className="text-[12px] font-medium text-[var(--dim)]">
          {state || "أي تعديل ينحفظ وحده وينعكس على خططك الجديدة والمحفوظة من تصدّرها من جديد."}
        </span>
      </div>

      <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] font-bold">مفتاح Gemini للذكاء الاصطناعي (اختياري)</p>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${geminiSaved ? "bg-[#0b3b39] text-[#c6e265]" : "bg-[var(--surface)] text-[var(--dim)] border border-[var(--border)]"}`}>
            {geminiSaved ? "مفعّل (متصل + احتياطي محلي)" : "وضع محلي 100% بلا إنترنت"}
          </span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
          بدونه يعمل البرنامج فورًا بالقوالب المحلية دون إنترنت. إن أضفت مفتاحك الشخصي، يبقى محفوظًا على هذا الجهاز فقط ولا يدخل أي نسخة احتياطية أبدًا.
        </p>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            dir="ltr"
            autoComplete="off"
            value={geminiDraft}
            onChange={(e) => setGeminiDraft(e.target.value)}
            placeholder="AIza…"
            aria-label="مفتاح Gemini الاختياري"
            className={`${input} flex-1 font-mono text-[13px]`}
          />
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              try {
                setGeminiApiKey(geminiDraft);
                const saved = !!getGeminiApiKey();
                setGeminiSaved(saved);
                setGeminiMsg(saved ? "انحفظ المفتاح محليًا على هذا الجهاز ✓" : "أُزيل المفتاح — البرنامج يعمل محليًا 100%");
              } catch {
                setGeminiMsg("تعذر حفظ المفتاح (تخزين الجهاز ممتلئ أو محجوب).");
              }
            }}
          >
            <Save size={15} /> حفظ المفتاح
          </button>
          {geminiSaved && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                setGeminiApiKey("");
                setGeminiDraft("");
                setGeminiSaved(false);
                setGeminiMsg("مُسح المفتاح من هذا الجهاز.");
              }}
            >
              <Trash2 size={15} /> مسح
            </button>
          )}
        </div>
        {geminiMsg && <p role="status" className="mt-2 text-[12px] font-semibold text-[var(--accent)]">{geminiMsg}</p>}
      </div>
    </div>
  );
}

/** شريط تقدم تجهيز ملف: المرحلة وعدد الأوراق والحجم لحد هسه، حتى
 * ملف عشر أوراق ما يبين واقفًا وهو دا يشتغل. */
/**
 * اختيار خط البرنامج والورقة (v1.9.0): أحد عشر خطًا عربيًا،
 * عادية بجهاز raad ومشهورة مفتوحة، كل خيار معروض بخطه نفسه.
 * الاختيار ينحفظ على الجهاز ويمشي على الواجهة ومعاينة الخطة
 * ورسم الورقة وPDF والطباعة؛ ترويسة الورقة الرسمية تبقى أميري.
 * القسم مطوي حتى ما يزحم الواجهة، وخطوط القائمة كلها تُحمَّل
 * من تنفتح أول مرة.
 */
/** شريط نوع الخط وحجمه فوق المعاينة مباشرة (طلب raad بعد ما ما
 * ظهر المنتقي عنده): ظاهر دائمًا لا مدفون بقسم مطوي. الحجم سقف
 * يبدأ بيه الرسم وينزل تلقائيًا حتى تبقى الورقة صفحة واحدة. */
function FontBar({ fontId, onFont, fontSize, onFontSize, dark = false }: {
  fontId: FontId; onFont: (id: FontId) => void;
  fontSize: number; onFontSize: (v: number) => void; dark?: boolean;
}) {
  const ctl = dark
    ? "inline-flex min-h-[44px] items-center justify-center rounded-xl bg-white/10 px-2.5 text-sm font-bold text-white active:opacity-75 disabled:opacity-30"
    : "inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm font-bold text-[var(--text)] active:opacity-75 disabled:opacity-30";
  return (
    <div className={`no-print mt-2 rounded-2xl px-3 py-2.5 ${dark ? "bg-white/8 text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}
      role="group" aria-label="نوع خط الورقة وحجمه">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="flex w-full min-w-0 items-center gap-2 text-[13px] font-bold sm:w-auto sm:flex-1">
          <Type size={16} className="shrink-0" /> نوع الخط
          <select value={fontId} onChange={(e) => onFont(e.target.value as FontId)}
            aria-label="نوع خط الورقة"
            className={`min-h-[44px] min-w-0 flex-1 rounded-xl px-2.5 text-[15px] font-bold outline-none ${dark ? "bg-white text-[#122b29]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}
            style={{ fontFamily: fontChoice(fontId).stack }}>
            {FONT_CHOICES.map((f) => (
              <option key={f.id} value={f.id}>{f.label} — {f.latin}</option>
            ))}
          </select>
        </label>
        <span className="flex items-center gap-1.5">
          <span className="text-[13px] font-bold">حجم الخط</span>
          <button type="button" className={ctl} disabled={fontSize <= FONT_SIZE_MIN}
            aria-label="تصغير حجم خط الورقة" onClick={() => onFontSize(clampFontSize(fontSize - 0.5))}>
            <Minus size={16} />
          </button>
          <output aria-live="polite" aria-label="حجم خط الورقة بالنقطة"
            className="min-w-16 text-center text-sm font-bold">{fontSize} نقطة</output>
          <button type="button" className={ctl} disabled={fontSize >= FONT_SIZE_MAX}
            aria-label="تكبير حجم خط الورقة" onClick={() => onFontSize(clampFontSize(fontSize + 0.5))}>
            <Plus size={16} />
          </button>
        </span>
      </div>
      <p className={`mt-1.5 text-[12px] leading-relaxed ${dark ? "text-white/65" : "text-[var(--dim)]"}`}>
        ينطبق على المعاينة وPDF والطباعة وينحفظ على جهازك. الورقة تبقى صفحة واحدة: إذا الحجم المختار ما وسعها، ينزل تلقائيًا لأكبر حجم يدخلها.
      </p>
    </div>
  );
}

/** آخر خطوط مستقلة اختارها raad، تصير افتراضي خططه الجديدة.
 * الاختيار نفسه ينحفظ ويّا كل خطة بـfontPrefs فيمشي ويّاها
 * للمعاينة والطباعة وPDF على أي جهاز، والخطط القديمة بلا
 * fontPrefs تبقى على افتراضيها السابق حرفيًا. */
const FONT_PREFS_KEY = "lkht-fontprefs-v1";
function loadFontPrefs(): FontPrefs | undefined {
  try {
    const v = JSON.parse(storeGet(FONT_PREFS_KEY) ?? "null") as FontPrefs | null;
    return v && typeof v === "object" ? v : undefined;
  } catch { return undefined; }
}

/**
 * خط مستقل لكل ترويسة وحتى التذييل (v1.10.0، طلب raad): ترويسة
 * الورقة الرسمية وعناوين أقسام الخطة والتذييل، نوعًا وحجمًا لكل
 * وحدة، فوق خط جسم الورقة وحجمه بشريط الخط. الحجم سقف يبدأ بيه
 * الرسم وينزل تلقائيًا حتى تبقى الورقة صفحة A4 واحدة.
 */
function SheetFontSettings({ prefs, bodyFontId, bodyFontSize, onChange }: {
  prefs: FontPrefs; bodyFontId: FontId; bodyFontSize: number;
  onChange: (p: FontPrefs) => void;
}) {
  const rows: {
    label: string; hint: string;
    fontKey: "headerFont" | "titleFont" | "footerFont";
    sizeKey: "headerSize" | "titleSize" | "footerSize";
    defaultFont: FontId | ""; defaultSize: number; min: number; max: number;
  }[] = [
    { label: "ترويسة الورقة الرسمية", hint: "جمهورية العراق والعنوان واسم المدرسة والمادة؛ الحجم لعنوان الترويسة وبقية سطورها تتناسب ويّاه",
      fontKey: "headerFont", sizeKey: "headerSize", defaultFont: "amiri", defaultSize: 18.5, min: 12, max: 26 },
    { label: "عناوين الأقسام", hint: "الهدف الخاص والمقدمة وتنفيذ الدرس والتقويم وبقية عناوين الفورما",
      fontKey: "titleFont", sizeKey: "titleSize", defaultFont: "", defaultSize: Math.round((bodyFontSize + 0.7) * 2) / 2, min: 10, max: 16 },
    { label: "التذييل", hint: "خانتا اسم المشرف والتوقيع بأسفل الورقة",
      fontKey: "footerFont", sizeKey: "footerSize", defaultFont: "", defaultSize: Math.round((bodyFontSize - 0.5) * 2) / 2, min: 9, max: 15 },
  ];
  const anySet = Object.keys(prefs).length > 0;
  return (
    <div className="pb-4">
      <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
        كل وحدة بنوع خطها وحجمها، وتنحفظ ويّا هاي الخطة فتتطبق على المعاينة والطباعة وPDF،
        وآخر اختيار يصير افتراضي خططك الجديدة. الورقة تبقى صفحة واحدة: الحجم الكبير ينزل تلقائيًا لأكبر ما يدخلها.
      </p>
      {rows.map((r) => {
        const fontValue = prefs[r.fontKey] ?? r.defaultFont;
        const size = prefs[r.sizeKey] ?? r.defaultSize;
        const setSize = (v: number) =>
          onChange({ ...prefs, [r.sizeKey]: Math.min(r.max, Math.max(r.min, Math.round(v * 2) / 2)) });
        return (
          <div key={r.fontKey} className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
            <p className="text-[13px] font-bold">{r.label}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--dim)]">{r.hint}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <label className="flex w-full min-w-0 items-center gap-2 text-[13px] font-bold sm:w-auto sm:flex-1">
                <Type size={15} className="shrink-0" /> نوع الخط
                <select value={fontValue} aria-label={`نوع خط ${r.label}`}
                  onChange={(e) => {
                    const v = e.target.value;
                    const next = { ...prefs };
                    if (v) next[r.fontKey] = v; else delete next[r.fontKey];
                    onChange(next);
                  }}
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[15px] font-bold text-[var(--text)] outline-none"
                  style={{ fontFamily: fontChoice((fontValue || bodyFontId) as FontId).stack }}>
                  {r.defaultFont === "" && <option value="">مثل خط الورقة ({fontChoice(bodyFontId).label})</option>}
                  {FONT_CHOICES.map((f) => (
                    <option key={f.id} value={f.id}>{f.label} — {f.latin}</option>
                  ))}
                </select>
              </label>
              <span className="flex items-center gap-1.5">
                <span className="text-[13px] font-bold">الحجم</span>
                <button type="button" disabled={size <= r.min} aria-label={`تصغير خط ${r.label}`}
                  onClick={() => setSize(size - 0.5)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm font-bold disabled:opacity-30">
                  <Minus size={16} />
                </button>
                <output aria-live="polite" aria-label={`حجم خط ${r.label} بالنقطة`}
                  className="min-w-16 text-center text-sm font-bold">{size} نقطة</output>
                <button type="button" disabled={size >= r.max} aria-label={`تكبير خط ${r.label}`}
                  onClick={() => setSize(size + 0.5)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-sm font-bold disabled:opacity-30">
                  <Plus size={16} />
                </button>
              </span>
            </div>
          </div>
        );
      })}
      {anySet && (
        <button type="button" onClick={() => onChange({})} className={`${btn} mt-3`}>
          <RefreshCw size={15} /> إعادة خطوط الترويسة والعناوين والتذييل للافتراضي
        </button>
      )}
    </div>
  );
}

function FontSettings({ fontId, onChange, fontSize, onFontSize }: {
  fontId: FontId; onChange: (id: FontId) => void;
  fontSize: number; onFontSize: (v: number) => void;
}) {
  useEffect(() => { loadAllFontStylesheets(); }, []);
  return (
    <div className="pb-4">
      <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
        الخط يمشي على البرنامج كله وعلى ورقة الخطة ومعاينتها وملف PDF والطباعة، وينحفظ على جهازك فيبقى مثل ما اخترته.
        ترويسة الورقة الرسمية وعناوين الأقسام والتذييل إلها خطوطها المستقلة من داخل الخطة نفسها. الخطوط المشهورة تُحمَّل من النت مرة وحدة؛
        بلا نت يطلع خط احتياطي من جهازك لحد ما يرجع.
      </p>
      <FontBar fontId={fontId} onFont={onChange} fontSize={fontSize} onFontSize={onFontSize} />
      {(["عادية", "مشهورة وممتازة"] as const).map((group) => (
        <div key={group}>
          <p className="mt-3.5 text-[13px] font-bold">خطوط {group}</p>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={`خطوط ${group}`}>
            {FONT_CHOICES.filter((f) => f.group === group).map((f) => {
              const on = f.id === fontId;
              return (
                <button key={f.id} type="button" role="radio" aria-checked={on}
                  aria-label={`خط ${f.label} ${f.latin}`}
                  onClick={() => onChange(f.id)}
                  className={`rounded-2xl border px-3.5 py-3 text-right transition-colors ${on
                    ? "border-[var(--accent)] bg-[#c6e265]/25 ring-2 ring-[var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface)]"}`}>
                  <span className="flex items-center gap-2">
                    <span className="text-[17px] font-bold leading-snug" style={{ fontFamily: f.stack }}>
                      {f.label}
                    </span>
                    <span dir="ltr" className="text-[11px] font-medium text-[var(--dim)]">{f.latin}</span>
                    {on && (
                      <span className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[var(--on-accent)]">
                        <Check size={12} /> مختار
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-[15px] leading-relaxed text-[var(--dim)]" style={{ fontFamily: f.stack }}>
                    الخلية العصبية والتشجرات ١٢٣
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function PrepBar({ label, done, total, bytes, dark = true }: {
  label: string; done: number; total: number; bytes: number; dark?: boolean;
}) {
  return (
    <div role="status" aria-label={label}>
      <p className={`flex items-center gap-2 text-[13px] font-semibold ${dark ? "text-white" : ""}`}>
        <Loader2 size={15} className={`shrink-0 animate-spin ${dark ? "text-[#c6e265]" : "text-[var(--accent)]"}`} />
        {label}
        {total > 1 && <span className={dark ? "text-white/70" : "text-[var(--dim)]"}>{done} من {total}</span>}
        {bytes > 0 && <span className={dark ? "text-white/70" : "text-[var(--dim)]"}>· {fmtSize(bytes)} لحد هسه</span>}
      </p>
      <span className={`mt-1.5 block h-2 overflow-hidden rounded-full ${dark ? "bg-white/15" : "bg-[var(--border)]"}`}
        role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <span className="block h-full rounded-full bg-[#8fb84a] transition-all duration-300"
          style={{ width: `${total ? Math.max(4, (done / total) * 100) : 4}%` }} />
      </span>
    </div>
  );
}

function Step({ n, title }: { n: string; title: string }) {
  return (
    <h2 className="mb-2.5 mt-6 flex items-center gap-2.5 text-[15px] font-bold">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0b3b39] text-[13px] font-bold text-[#c6e265]">{n}</span>
      {title}
    </h2>
  );
}

export function App() {
  const qc = useQueryClient();
  const [notice, setNotice] = useState("");
  /**
   * تنقية تقويم الخطط المحفوظة القديمة (v1.13.0): القائمة
   * تتنقّى بالذاكرة فور وصولها قبل أي عرض أو تجهيز PDF، ثم
   * كل خطة تغيّرت تنحفظ بنفس معرفها وبقية بياناتها حرفيًا —
   * لا يتغير إلا evaluation وعلامة البوابة، وبلا مس بتاريخ
   * التحديث أو الترتيب أو السنوية أو المؤشرات أو الترويسة —
   * بإعادة محاولة هادئة، وإن فشل الحفظ يبين إشعار ويبقى
   * النص المنقّى معروضًا لا القديم، والمحاولة تنعاد بالتحميل
   * التالي. بصمة كل تنقية تمنع حفظها مرتين من طريقين معًا.
   */
  const purifyPersistRef = useRef(new Set<string>());
  const persistPurified = (rows: { id: number; grade: number; chapter: string; data: PlanData }[]) => {
    const sig = (r: (typeof rows)[number]) => `${r.id}|${r.data.evalGate ?? ""}|${r.data.evaluation}`;
    const fresh = rows.filter((r) => !purifyPersistRef.current.has(sig(r)));
    if (!fresh.length) return;
    fresh.forEach((r) => purifyPersistRef.current.add(sig(r)));
    void (async () => {
      let failed = 0;
      for (const r of fresh) {
        try {
          const out = await retryQuiet(() => api.purifyPlanEvaluation({
            id: r.id, grade: r.grade, chapter: r.chapter,
            evaluation: r.data.evaluation, evalGate: r.data.evalGate ?? "",
          }), 3);
          if (!out.ok) throw new Error("ما تأكد حفظ التنقية على الجهاز");
        } catch (e) {
          failed += 1;
          purifyPersistRef.current.delete(sig(r));
          logEvent(`حفظ تنقية تقويم خطة ${r.id} فشل (${failureReason(e)})`);
        }
      }
      if (failed) {
        setNotice(`نقّيت تقويم خططك القديمة لأسئلة فصل كل خطة وموضوعها، والنص المنقّى ظاهر عندك هسه، بس حفظ التنقية على الجهاز ما اكتمل لـ${failed === 1 ? "خطة وحدة" : `${failed} خطط`} بعد إعادة المحاولة. خططك وبقية بياناتها ما انمسّت، والتنقية تنحفظ وحدها بالفتحة التالية.`);
      } else {
        logEvent(`انحفظت تنقية تقويم ${fresh.length} ${fresh.length === 1 ? "خطة" : "خطط"} قديمة`);
      }
    })();
  };
  const loadAllPurified = async () => {
    const raw = await api.listAll({});
    const changed: typeof raw.plans = [];
    const notes: string[] = [];
    const plans = raw.plans.map((pl) => {
      const r = purifyEvaluation(pl.grade, pl.chapter, pl.data.topics, pl.data.evaluation, {
        gate: pl.data.evalGate,
        blankOk: (pl.data.blankOk ?? []).includes("evaluation"),
        variant: pl.data.evalVariant ?? 0,
      });
      if (!r.changed) return pl;
      const next = { ...pl, data: { ...pl.data, evaluation: r.text, evalGate: r.gate } };
      changed.push(next);
      const note = evalShortNote(pl.chapter, r.pickedCount, r.matchedCount,
        (pl.data.blankOk ?? []).includes("evaluation"));
      if (note) notes.push(note);
      return next;
    });
    if (changed.length) {
      persistPurified(changed);
      if (notes.length) {
        setNotice(`نقّيت تقويم ${changed.length === 1 ? "خطة محفوظة قديمة" : `${changed.length} خطط محفوظة قديمة`} لأسئلة فصل كل خطة وموضوعها فقط. ${notes[0]}`);
      }
    }
    return { ...raw, plans };
  };
  const all = useQuery({ queryKey: ["all"], queryFn: loadAllPurified });
  const [restored] = useState(loadSession);
  const [restoredNotice, setRestoredNotice] = useState(
    restored?.plan
      ? restored.gen?.pending.length
        ? "رجّعتك لورقتك مثل ما تركتها، ودأستأنف الأقسام اللي ما كانت وصلت قبل إعادة التحميل."
        : "رجّعتك لورقتك مثل ما تركتها، بتعديلاتها وموضعك بيها."
      : "",
  );
  const restoreScrollRef = useRef(restored ? Number(storeGet(SCROLL_KEY) ?? 0) || 0 : 0);
  const [view, setView] = useState<"new" | "saved" | "samples">(restored?.view ?? "new");
  const [plan, setPlan] = useState<Plan | null>(restored?.plan ?? null);
  const [mode, setMode] = useState<"edit" | "preview">(restored?.mode ?? "preview");
  const [grade, setGrade] = useState(restored?.grade === 6 ? 6 : 3);
  const [chapter, setChapter] = useState(
    CURRICULUM[restored?.grade === 6 ? 6 : 3]!.chapters.some((c) => c.name === restored?.chapter)
      ? restored!.chapter! : CURRICULUM[restored?.grade === 6 ? 6 : 3]!.chapters[0]!.name);
  const [topics, setTopics] = useState<string[]>(restored?.topics ?? []);
  const [lessonType, setLessonType] = useState(restored?.lessonType ?? "نظري");
  const [date, setDate] = useState(restored?.plan ? (restored.date ?? todayISO()) : todayISO());
  const [lessonNo, setLessonNo] = useState(restored?.lessonNo ?? "");
  const [section, setSection] = useState(restored?.section ?? "");
  const [customTopic, setCustomTopic] = useState("");
  const [customTopics, setCustomTopics] = useState<string[]>(restored?.customTopics ?? []);
  const [annualOpen, setAnnualOpen] = useState(false);
  // ترويسة الورقة: تعديل raad المحلي يسبق الخادم حتى تنرسم الورقة
  // وهو يكتب، والحفظ يروح للخادم وحده بعد ما يوقف بثانية
  const [headerEdit, setHeaderEdit] = useState<SheetHeader | null>(null);
  const [headerState, setHeaderState] = useState("");
  const headerTimer = useRef(0);
  const header: SheetHeader = headerEdit ?? all.data?.header ?? { ...DEFAULT_HEADER, school: all.data?.school ?? "" };
  const updateHeader = (h: SheetHeader) => {
    setHeaderEdit(h);
    setHeaderState("تعديلات الترويسة دا تنحفظ…");
    window.clearTimeout(headerTimer.current);
    headerTimer.current = window.setTimeout(() => {
      api.saveHeader(h)
        .then(() => setHeaderState("انحفظت الترويسة ✓ تنعكس على خططك الجديدة والمحفوظة من تصدّرها من جديد."))
        .catch(() => setHeaderState("الترويسة ما انحفظت بالخادم هسه؛ تعديلك ظاهر هنا، عدّل أي حرف حتى تنحفظ من جديد."));
    }, 900);
  };
  const [count, setCount] = useState(restored?.count ?? 2);
  const [manual, setManual] = useState(restored?.manual ?? false);
  const genId = useRef(0);
  const [gen, setGen] = useState<GenState | null>(restored?.gen ?? null);
  const [chapterMode, setChapterMode] = useState(restored?.chapterMode ?? false);
  const [weekMode, setWeekMode] = useState(restored?.weekMode ?? false);
  const [perPlan, setPerPlan] = useState(restored?.perPlan ?? 2);
  const [chapterScope, setChapterScope] = useState<"all" | "rest">(restored?.chapterScope ?? "all");
  // خط البرنامج والورقة (v1.9.0): محفوظ على الجهاز، وتبديله
  // يطبّقه على الواجهة فورًا ويعيد رسم الورقة والمعاينة وPDF
  // بمفتاح الرسم نفسه، دون مساس ببيانات أي خطة محفوظة
  const [fontId, setFontIdState] = useState<FontId>(loadStoredFontId);
  const setFontId = (id: FontId) => {
    setFontIdState(id);
    storeFontId(id);
    applyFontChoice(fontChoice(id));
    void waitForFont(fontChoice(id));
    logEvent(`تبدّل خط البرنامج والورقة إلى ${fontChoice(id).latin}`);
  };
  const [fontSize, setFontSizeState] = useState<number>(loadStoredFontSize);
  const setFontSize = (v: number) => {
    const next = clampFontSize(v);
    setFontSizeState(next);
    storeFontSize(next);
    logEvent(`تبدّل حجم خط الورقة إلى ${next} نقطة`);
  };
  const [schedule, setScheduleState] = useState<ScheduleConfig>(() => loadSchedule());
  const [holidayDraft, setHolidayDraft] = useState("");
  const setSchedule = (next: ScheduleConfig) => setScheduleState(saveSchedule(next));
  const [backupMode, setBackupMode] = useState<"merge" | "replace">("merge");
  const [backupMsg, setBackupMsg] = useState("");
  const [backupKind, setBackupKind] = useState<"ok" | "err">("ok");
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [batch, setBatchState] = useState<BatchJob | null>(loadBatch);
  const [batchFile, setBatchFile] = useState<ReadyFile | null>(null);
  const [batchMsg, setBatchMsg] = useState("");
  /** معاينة خطط فصل كاملة: الأوراق المحفوظة نفسها بترتيبها، والرجوع
   * من تعديل ورقة يرجع لنفس موضعها بالمعاينة */
  type GroupPreview = { name: string; plans: Plan[]; index: number };
  const [groupPreview, setGroupPreview] = useState<GroupPreview | null>(null);
  const [previewReturn, setPreviewReturn] = useState<GroupPreview | null>(null);
  const [batchPdfBusy, setBatchPdfBusy] = useState("");
  const batchRunning = useRef(false);
  const batchStop = useRef(false);
  /** تنبيه حفظ المهمة إن ما انحفظت بالتخزين الدائم (v1.8.3):
   * قبلها كانت تسقط لتخزين الجلسة صامتًا، فإغلاق التبويب يضيّع
   * الاستئناف دون ما يدري raad. هسه يبين بلوحة الفصل نفسها
   * ويبقى لحد ما يرجع الحفظ دائمًا أو تنتهي المهمة. */
  const [batchStoreWarn, setBatchStoreWarn] = useState("");
  /** كل تغيير بالمهمة ينكتب على الجهاز بنفس اللحظة، لا بمهلة. */
  const setBatch = (v: BatchJob | null) => {
    const where = storeBatch(v);
    setBatchStoreWarn(!v || where === "local" ? ""
      : where === "session"
        ? "تنبيه: تخزين الجهاز الدائم ممتلئ، فحالة استئناف هذا الفصل محفوظة لهذا التبويب بس. لا تسدّ التبويب قبل ما يخلص الفصل أو توقفه؛ الخطط المكتملة محفوظة بـ«خططي» وما تضيع."
        : "تنبيه: حالة استئناف هذا الفصل ما انحفظت على الجهاز أصلًا (التخزين محجوب أو ممتلئ). لا تسدّ التبويب قبل ما يخلص الفصل؛ الخطط المكتملة محفوظة بـ«خططي» وما تضيع.");
    setBatchState(v);
  };
  const [batchElapsed, setBatchElapsed] = useState(0);
  useEffect(() => {
    if (!batch?.running || !batch.startedAt) { setBatchElapsed(0); return; }
    const tick = () => setBatchElapsed(Math.round((Date.now() - batch.startedAt!) / 1000));
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, [batch?.running, batch?.startedAt]);

  // طلب تخزين دائم عند بدء التشغيل وعند أول تفاعل معًا (v1.8.1):
  // Safari يقدر يرفض طلب البدء لأنه بلا تفاعل ويقبله بعده، فالطلبان
  // معًا أضمن من واحد. النتيجة تنفحص بـ persisted() وتنكتب بالسجل
  // التشخيصي بس، بلا أي رسالة تزعج raad؛ الحفظ الخادمي يبقى الأساس،
  // وهذا حماية للجلسة والاختيار والمهمة المحلية فقط.
  useEffect(() => {
    const ask = async (source: string) => {
      try {
        if (!navigator.storage?.persist) { logEvent(`تخزين دائم (${source}): غير متاح بهذا المتصفح`); return; }
        const before = await navigator.storage.persisted?.().catch(() => undefined);
        const granted = before ? true : await navigator.storage.persist();
        const after = await navigator.storage.persisted?.().catch(() => granted);
        logEvent(`تخزين دائم (${source}): قبل ${before ?? "؟"}، الطلب ${granted}، بعد ${after ?? "؟"}`);
      } catch (e) {
        logEvent(`تخزين دائم (${source}): تعثّر (${e instanceof Error ? e.name : "خطأ"})`);
      }
    };
    void ask("بدء التشغيل");
    const onFirst = () => { void ask("أول تفاعل"); };
    window.addEventListener("pointerdown", onFirst, { once: true, passive: true });
    return () => window.removeEventListener("pointerdown", onFirst);
  }, []);

  // الجلسة تنحفظ مع كل تغيير بمهلة قصيرة وتُفرَّغ فورًا عند إخفاء
  // الصفحة أو تفريغها: الكتابة المتزامنة مع كل ضغطة حرف كانت تثقل
  // الخيط، والتفريغ عند الخروج يبقي الاستعادة كاملة مثل قبل.
  const sessionRef = useRef("");
  useEffect(() => {
    sessionRef.current = JSON.stringify({
      view, plan, gen, mode, grade, chapter, topics, lessonType, date,
      lessonNo, section, count, manual, customTopics, chapterMode, weekMode, perPlan, chapterScope,
    } satisfies Session);
    const t = setTimeout(() => storeSet(SESSION_KEY, sessionRef.current), 250);
    return () => clearTimeout(t);
  }, [view, plan, gen, mode, grade, chapter, topics, lessonType, date, lessonNo, section, count, manual, customTopics, chapterMode, weekMode, perPlan, chapterScope]);
  useEffect(() => {
    const flush = () => { if (sessionRef.current) storeSet(SESSION_KEY, sessionRef.current); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", flush); };
  }, []);
  useEffect(() => {
    let t = 0; let last = 0;
    const saveScroll = () => { last = Date.now(); storeSet(SCROLL_KEY, String(Math.round(currentScroll()))); };
    const onScroll = (e: Event) => {
      // عنصر التمرير الفعلي من الحدث نفسه: داخل إطار Muse قد لا يكون
      // النافذة ولا الجذر المعروف، وقياس غيره يرجع صفرًا دائمًا.
      // الكتابة مخنوقة: حفظ متزامن مع كل حدث تمرير كان يقطّع التمرير
      // على الهاتف، فهسه مرة كل 200ms كحد أقصى ومرة أخيرة عند الوقوف،
      // والتفريغ عند إخفاء الصفحة يلتقط الموضع النهائي دائمًا.
      const el = e.target instanceof Element ? e.target : null;
      const y = Math.max(el?.scrollTop ?? 0, currentScroll());
      const now = Date.now();
      if (now - last >= 200) { last = now; storeSet(SCROLL_KEY, String(Math.round(y))); }
      window.clearTimeout(t);
      t = window.setTimeout(() => { last = Date.now(); storeSet(SCROLL_KEY, String(Math.round(Math.max(el?.scrollTop ?? 0, currentScroll())))); }, 150);
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    // آخر موضع قبل إعادة تحميل أو تبديل نسخة. لا نكتب صفرًا هنا:
    // المتصفح قد يصفّر التمرير أثناء التفريغ، وكتابة الصفر تمسح
    // الموضع الحقيقي الذي حفظه حدث التمرير (فحص 2026-12-21).
    const saveFinal = () => { if (currentScroll() > 0) saveScroll(); };
    window.addEventListener("pagehide", saveFinal);
    document.addEventListener("visibilitychange", saveFinal);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("pagehide", saveFinal);
      document.removeEventListener("visibilitychange", saveFinal);
      window.clearTimeout(t);
    };
  }, []);
  // موضع التمرير بالرئيسية بعد استعادة؛ الورقة تستعيد موضعها بنفسها
  useEffect(() => {
    if (!restored?.plan && restoreScrollRef.current > 0) {
      const y = restoreScrollRef.current; restoreScrollRef.current = 0;
      requestAnimationFrame(() => applyScroll(y));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** فتح ورقة جديدة بيد raad: معاينة من الأعلى، لا استعادة تمرير قديم. */
  const openPlan = (pl: Plan) => {
    restoreScrollRef.current = 0; storeSet(SCROLL_KEY, "0");
    setMode("preview"); setRestoredNotice("");
    // فتح أي خطة — محفوظة أو نموذج أو مجموعة فصل — منقّى
    // التقويم قبل أول رسم (v1.13.0)
    const clean = { ...pl, ...purifiedSheetPlan(pl) };
    if (clean.id && (clean.data.evaluation !== pl.data.evaluation || clean.data.evalGate !== pl.data.evalGate)) {
      persistPurified([{ id: clean.id, grade: clean.grade, chapter: clean.chapter, data: clean.data }]);
    }
    setPlan(clean);
  };

  const chapters = CURRICULUM[grade]!.chapters;
  const chapterTopics = [...(chapters.find((c) => c.name === chapter)?.topics ?? []), ...customTopics];
  // المؤشر ينفحص بمعرّفه عند كل قراءة: الرقم يتبع المعرّف إن اختلفا،
  // والعرض محروس بحد القائمة حتى لو المخزّن أبعد منها (pointer.ts)
  const ptr = Math.min(
    resolvePointer(all.data?.pointers[`${grade}:${chapter}`], grade, chapter, chapterTopics).pointer.nextIndex,
    chapterTopics.length,
  );
  const queueTopics = chapterTopics.slice(ptr, ptr + count);
  const effTopics = manual ? topics : queueTopics;
  const afterTopic = chapterTopics[ptr + queueTopics.length];
  // ترحيل صامت للمؤشرات القديمة برقم وحده، وإصلاح ما اختلف رقمه عن
  // معرّفه: الرقم الحالي يبقى حرفيًا بلا تصفير ولا إعادة ترقيم،
  // وينضاف له معرّف الموضوع اللي قبله. الفشل هنا ساكت وبالسجل بس،
  // لأن العرض مصلّح أصلًا والترحيل ينعاد بالفتحة التالية.
  const pointerRepairRef = useRef(new Set<string>());
  useEffect(() => {
    const stored = all.data?.pointers;
    if (!stored) return;
    const repairs: { grade: number; chapter: string; nextIndex: number; lastTopicId: string | null; maxIndex: number }[] = [];
    for (const [key, value] of Object.entries(stored)) {
      const cut = key.indexOf(":");
      const g = Number(key.slice(0, cut));
      const ch = key.slice(cut + 1);
      const known = CURRICULUM[g]?.chapters.find((c) => c.name === ch);
      if (!known) continue;
      const list = g === grade && ch === chapter ? chapterTopics : known.topics;
      const signature = `${key}|${JSON.stringify(value)}|${list.join("\u0001")}`;
      if (pointerRepairRef.current.has(signature)) continue;
      pointerRepairRef.current.add(signature);
      const { pointer, changed } = resolvePointer(value, g, ch, list);
      if (changed) repairs.push({
        grade: g, chapter: ch, nextIndex: pointer.nextIndex, lastTopicId: pointer.lastTopicId,
        maxIndex: Math.max(list.length, pointer.nextIndex),
      });
    }
    if (!repairs.length) return;
    void (async () => {
      let done = 0;
      for (const r of repairs) {
        try {
          const out = await api.setPointer({ ...r, mode: "set" });
          if (out.ok && out.nextIndex === r.nextIndex && out.lastTopicId === r.lastTopicId) done += 1;
          else logEvent(`ترحيل مؤشر ${r.grade}:${r.chapter}: الرد ما طابق الطلب`);
        } catch (e) {
          logEvent(`ترحيل مؤشر ${r.grade}:${r.chapter} تعثّر (${failureReason(e)})`);
        }
      }
      if (done) { logEvent(`انرحّل أو انصلح ${done} من ${repairs.length} مؤشرات مواضيع`); void qc.invalidateQueries({ queryKey: ["all"] }); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.data?.pointers, grade, chapter, customTopics]);
  const movePtr = useMutation({
    mutationFn: async (index: number) => {
      const want = pointerForIndex(grade, chapter, chapterTopics, index);
      const out = await api.setPointer({
        grade, chapter, nextIndex: want.nextIndex, lastTopicId: want.lastTopicId,
        maxIndex: chapterTopics.length, mode: "set",
      });
      if (!out.ok || out.nextIndex !== want.nextIndex || out.lastTopicId !== want.lastTopicId)
        throw new Error("المؤشر المخزّن ما طابق اللي طلبته");
      return out;
    },
    onSuccess: () => { setNotice(""); void qc.invalidateQueries({ queryKey: ["all"] }); },
    onError: (e) => setNotice(`ما تحرك المؤشر: ${e instanceof Error ? e.message : "خطأ غير معروف"}. جرّب مرة ثانية.`),
  });

  const pickGrade = (g: number) => {
    setGrade(g);
    setChapter(CURRICULUM[g]!.chapters[0]!.name);
    setTopics([]); setCustomTopics([]);
  };
  const toggleTopic = (t: string) =>
    setTopics((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...chapterTopics.filter((x) => s.includes(x) || x === t)]));

  const baseData = (): PlanData => ({
    ...emptyPlan(), topics: effTopics, lessonType, lessonNo, section,
    school: header.school, title: effTopics.join(" + "),
    fontPrefs: loadFontPrefs(),
    // فورما فارغة بقصد raad: تقويمها الفارغ يبقى فارغًا
    // وعلامته مضبوطة، فما يُملأ وحده عند إعادة الفتح
    evalGate: evalGateKey(grade, chapter, effTopics),
  });

  // الورقة تفتح فورًا والأقسام تنطلب معًا وتمتلئ كلما وصل قسم. خدمة
  // الكتابة متذبذبة (جزء واحد 10-24 ثانية)، فانتظار أبطأ جزء قبل رؤية
  // أي شي هو اللي كان يبين التأخير أطول مما هو.
  /** تشغيل أقسام مولّدة محددة. يستعمله التوليد الجديد واستئناف ما
   * انقطع بإعادة تحميل على حد سواء، فالأقسام الناقصة وحدها تنطلب
   * مرة ثانية واللي وصلت أو عدّلها raad ما تنمس. */
  /**
   * كتابة مسبقة لخطة المواضيع التالية بالخلفية (v1.7.0): بعد ما
   * تكتمل الحالية وraad يراجعها أو يحفظها، أقسام التالية تنكتب
   * بهدوء وتدخل تخزين الخادم المؤقت، فضغطة توليدها ترجع فورًا.
   * بنفس تقسيم startGeneration بالضبط حتى تصيب مفاتيح التخزين،
   * والفشل هنا ساكت لأن التوليد الحقيقي يعيد الطلب وحده.
   */
  const prefetchedRef = useRef(new Set<string>());
  const prefetchNext = (g: GenState) => {
    const topics = g.nextTopics;
    if (!topics?.length || g.args.force) return;
    const key = `${g.args.grade}:${g.args.chapter}:${g.args.lessonType}:${topics.join("|")}`;
    if (prefetchedRef.current.has(key)) return;
    prefetchedRef.current.add(key);
    // نفس سياق التوليد الحقيقي: الموضوع السابق وبقية الفصل
    const all = CURRICULUM[g.args.grade]?.chapters.find((c) => c.name === g.args.chapter)?.topics ?? [];
    const first = all.indexOf(topics[0] ?? "");
    const args = {
      grade: g.args.grade, chapter: g.args.chapter, topics, lessonType: g.args.lessonType,
      previous: first > 0 ? all[first - 1] : g.args.topics[g.args.topics.length - 1],
      otherTopics: all.filter((t) => !topics.includes(t)),
    };
    const groups: string[][] = [];
    if (args.lessonType === "امتحان") groups.push(topics);
    else {
      const size = Math.ceil(topics.length / 5);
      for (let i = 0; i < topics.length; i += size) groups.push(topics.slice(i, i + size));
    }
    const tasks: (() => Promise<unknown>)[] = [
      () => api.generateHead(args), () => api.generateTail(args),
      ...groups.map((grp, i) => () => api.generatePart({ ...args, group: grp, index: i, count: groups.length })),
    ];
    // بمسبح الكتابة نفسه وبأدنى أولوية ومقعدين بس: الخلفية ما تزاحم
    // شغل raad المباشر أبدًا، ومحاولة وحدة لأن التوليد الحقيقي يعيدها
    void Promise.all(tasks.map((t) =>
      aiSection(t, { priority: 1, cap: 2, attempts: 1, hedge: false }).catch(() => undefined)))
      .then(() => logEvent("انكتبت خطة المواضيع التالية بالخلفية"));
  };

  const runSections = (id: number, g: GenState, keys: string[]) => {
    const { args, groups } = g;
    const parts: (string | null)[] = [...g.parts];
    let remaining = keys.length;
    const settle = (key: string, ok: boolean, patch?: Partial<PlanData>, cached = false, reason = "") => {
      if (genId.current !== id) return;
      remaining -= 1;
      if (patch) setPlan((prev) => (prev ? { ...prev, data: { ...prev.data, ...patch } } : prev));
      setGen((prev) => (prev ? {
        ...prev, parts: [...parts],
        timings: { ...prev.timings, [key]: Math.max(0, Math.round((Date.now() - g.started) / 1000)) },
        cachedKeys: cached ? [...(prev.cachedKeys ?? []), key] : prev.cachedKeys,
        reasons: reason ? { ...prev.reasons, [key]: reason } : prev.reasons,
        retrying: (prev.retrying ?? []).filter((k) => k !== key),
        pending: prev.pending.filter((k) => k !== key),
        done: ok ? [...prev.done.filter((k) => k !== key), key] : prev.done,
        failed: ok ? prev.failed.filter((k) => k !== key) : [...prev.failed.filter((k) => k !== key), key],
      } : prev));
      if (!ok) logEvent(`قسم ${key} فشل نهائيًا: ${reason}`);
      if (remaining === 0) {
        setPlan((prev) => (prev ? { ...prev, genSecs: Math.max(1, Math.round((Date.now() - g.started) / 1000)) } : prev));
        prefetchNext(g);
      }
    };
    // كل قسم بمقعد من مسبح الكتابة العام وبمحاولات هادئة بانتظار
    // متزايد، وإن تعذّرت الخدمة بعدها كلها يكتمل القسم محليًا
    // بصياغة كاملة: raad يطبع لحظة الاكتمال، فالخطة ما تطلع ناقصة
    // ولا تطلب منه تدقيقًا أو إعادة كتابة لاحقة.
    const attempt = <T,>(key: string, fn: () => Promise<T>, local: () => T) =>
      // محاولتا Gemini ومهلتهما داخل localApi نفسه (25 ثانية × 2)،
      // فالمسبح هنا مقعد واحد بلا إعادة ولا سباق مكرر فوقهما
      aiSection(fn, {
        attempts: 1, hedge: false, timeoutMs: 15_000,
        onRetry: (n, e) => {
          logEvent(`قسم ${key}: إعادة محاولة ${n} (${failureReason(e)})`);
          if (genId.current === id) setGen((prev) => (prev ? { ...prev, retrying: [...new Set([...(prev.retrying ?? []), key])] } : prev));
        },
      }).catch((e) => {
        logEvent(`قسم ${key}: اكتمل محليًا بعد محاولاته كلها (${failureReason(e)})`);
        return local();
      });
    if (keys.includes("head")) {
      void attempt("head", () => api.generateHead(args),
        () => ({ ...localHead(args.topics, args.chapter, args.lessonType), cached: false }))
        .then((h) => settle("head", true, { title: h.title, specialGoal: h.specialGoal, objectives: h.objectives.slice(0, 6) }, h.cached));
    }
    if (keys.includes("tail")) {
      void attempt("tail", () => api.generateTail(args),
        () => ({ ...localTail(args.topics, args.chapter, args.lessonType), cached: false }))
        .then((t) => settle("tail", true, { homework: t.homework }, t.cached));
    }
    groups.forEach((grp, i) => {
      if (!keys.includes(`p${i}`)) return;
      void attempt(`p${i}`, () => api.generatePart({ ...args, group: grp, index: i, count: groups.length }),
        () => ({ text: localPart(grp, args.chapter, args.lessonType, i, groups.length), cached: false }))
        .then((r) => {
          parts[i] = r.text;
          settle(`p${i}`, true, { presentation: parts.filter(Boolean).join("\n") }, r.cached);
        });
    });
  };

  const startGeneration = () => {
    if (effTopics.length > 8) {
      setNotice("خطة اليوم الواحد ما تتجاوز 8 مواضيع. قلّل الاختيار وجرّب مرة ثانية.");
      return;
    }
    const id = ++genId.current;
    const groups: string[][] = [];
    if (lessonType === "امتحان") groups.push(effTopics);
    else {
      const size = Math.ceil(effTopics.length / 5);
      for (let i = 0; i < effTopics.length; i += size) groups.push(effTopics.slice(i, i + size));
    }
    const labels: Record<string, string> = { head: "العنوان والهدف الخاص والأهداف السلوكية" };
    groups.forEach((g, i) => { labels[`p${i}`] = `تنفيذ: ${g.join("، ")}`; });
    labels.tail = "الواجب البيتي";
    const keys = ["head", ...groups.map((_, i) => `p${i}`), "tail"];
    const first = chapterTopics.indexOf(effTopics[0] ?? "");
    const g: GenState = {
      pending: keys, done: [], failed: [], labels, started: Date.now(),
      groups, parts: groups.map(() => null),
      nextTopics: (() => {
        const last = Math.max(...effTopics.map((t) => chapterTopics.indexOf(t)));
        return last >= 0 ? chapterTopics.slice(last + 1, last + 1 + effTopics.length) : [];
      })(),
      args: {
        grade, chapter, topics: effTopics, lessonType,
        previous: first > 0 ? chapterTopics[first - 1] : undefined,
        otherTopics: chapterTopics.filter((t) => !effTopics.includes(t)),
      },
    };
    setNotice("");
    openPlan({
      id: null, grade, chapter, date, queueStart: manual ? undefined : ptr, queueMax: chapterTopics.length,
      // الوسائل والمقدمة وطرائق التدريس حاضرة من أول لحظة (v1.6.0)،
      // والتقويم ويّاها من v1.10.0: أسئلة وزارية حقيقية من بنك raad
      // مطابقة لمواضيع الدرس وفصله، لا مولّدة ولا منتظرة خدمة كتابة
      data: { ...baseData(), objectives: ["", "", "", "", ""],
        aids: localAids(effTopics, chapter, lessonType),
        evaluation: buildEvaluation(grade, chapter, effTopics, 0).text, evalVariant: 0,
        evalGate: evalGateKey(grade, chapter, effTopics),
        intro: localIntro(effTopics, chapter, lessonType, first > 0 ? chapterTopics[first - 1] : undefined) },
    });
    setGen(g);
    logEvent(`بدء توليد: ${keys.length} أقسام`);
    runSections(id, g, keys);
  };

  // استئناف توليد انقطع بإعادة تحميل: الطلبات الجارية تموت مع
  // الصفحة، فالأقسام اللي بعدها «معلّقة» بالجلسة تنطلب من جديد.
  // تنقية الجلسة المستعادة تنحفظ بنفس طريق تنقية القائمة،
  // والبصمة تمنع تكرارها إن وصلت القائمة بالتنقية نفسها
  const restoredPurifyRef = useRef(false);
  useEffect(() => {
    if (restoredPurifyRef.current) return;
    restoredPurifyRef.current = true;
    if (restored?.evalPurified && restored.plan?.id) {
      persistPurified([{
        id: restored.plan.id, grade: restored.plan.grade,
        chapter: restored.plan.chapter, data: restored.plan.data,
      }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    const g = restored?.gen;
    if (restored?.plan && !g?.pending.length) logEvent("استعادة بعد إعادة تحميل: ورقة مفتوحة مكتملة");
    if (!restored?.plan || !g?.pending.length) return;
    logEvent(`استعادة بعد إعادة تحميل: ورقة مفتوحة و${g.pending.length} أقسام معلّقة تُستأنف`);
    const fresh = { ...g, started: Date.now() };
    setGen(fresh);
    runSections(++genId.current, fresh, g.pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** كتابة جديدة مختلفة لنفس المواضيع: تتجاوز التخزين المؤقت وتحدّثه. */
  const rewriteFresh = () => {
    if (!gen || gen.pending.length) return;
    // التقويم ما ينكتب من جديد بالذكاء: مجموعة وزارية أخرى من البنك
    setPlan((prev) => {
      if (!prev) return prev;
      const variant = (prev.data.evalVariant ?? 0) + 1;
      return { ...prev, data: { ...prev.data, evalVariant: variant,
        evalGate: evalGateKey(prev.grade, prev.chapter, prev.data.topics),
        evaluation: buildEvaluation(prev.grade, prev.chapter, prev.data.topics, variant).text } };
    });
    const keys = Object.keys(gen.labels);
    const fresh: GenState = { ...gen, pending: keys, done: [], failed: [], timings: {},
      cachedKeys: [], reasons: {}, retrying: [], parts: gen.groups.map(() => null),
      started: Date.now(), args: { ...gen.args, force: true } };
    setGen(fresh);
    runSections(++genId.current, fresh, keys);
  };

  /** PDF الفصل من الخطط المحفوظة نفسها بالمكتبة، بترتيب خطط الفصل. */
  const buildBatchPdf = async (job: BatchJob, intent: Intent = "save") => {
    const ids = job.planIds.filter((x): x is number => x !== null);
    if (!ids.length || batchPdfBusy) return;
    const t0 = performance.now();
    setBatchPdfBusy(intent); setBatchMsg("");
    try {
      const fresh = await api.listAll({});
      const byId = new Map(fresh.plans.map((p) => [p.id, p]));
      const ordered = job.planIds
        .map((id, i) => (id ? { i, p: byId.get(id) } : null))
        .filter((x): x is { i: number; p: NonNullable<ReturnType<typeof byId.get>> } => !!x?.p);
      if (!ordered.length) throw new Error("خطط الفصل ما انلقت بالمكتبة");
      const plans: Plan[] = ordered.map(({ p }) => ({ id: p.id, grade: p.grade, chapter: p.chapter, date: p.lessonDate, data: p.data }));
      const { blob, pages, pageCounts } = await buildPdf(plans, header, fontId, fontSize,
        (done, total, bytes) => setBatchMsg(`دا أجهّز أوراق الفصل… خطة ${done} من ${total} · ${fmtSize(bytes)} لحد هسه`));
      const text = plans.map((pl, i) => `===== الخطة ${i + 1} من ${plans.length} =====\n${planToText(pl, header.school)}`).join("\n\n");
      const full = ordered.length === job.groups.length;
      setBatchFile(await readyFile(blob,
        job.kind === "week"
          ? `${job.label ?? `خطة أسبوع ${job.chapter}`} - ${CURRICULUM[job.grade]!.label} - ${pages} صفحات.pdf`
          : `خطة فصل ${job.chapter} ${full ? "كاملة" : "المكتملة منها"} - ${CURRICULUM[job.grade]!.label} - ${pages} صفحات.pdf`,
        intent, "pdf", text, pages,
        ordered.map(({ p }, i) => (pageCounts[i] ?? 1) > 1 ? `${p.title} (${pageCounts[i]} صفحات دون قص)` : p.title), t0));
      setBatchMsg("");
    } catch (e) {
      setBatchMsg(`ملف الفصل ما اكتمل: ${e instanceof Error ? e.message : "خطأ غير معروف"}. خططك محفوظة بـ«خططي» مجموعة واحدة، وجرّب «جهّز PDF الفصل» مرة ثانية.`);
    }
    setBatchPdfBusy("");
  };

  /**
   * خطط الفصل تتنكتب معًا بمسبح الكتابة العام (v1.8.0). القياس على
   * الإجراءات الحقيقية: عامل الإجراءات يرفض فوق 8 متزامنة، والبرنامج
   * كان يرسل 14 قسمًا ويضاعف أغلبها بسباق مكرر — لقطة raad بفصل 5
   * خطط سقطت رابعتها. هسه ستة طلبات كحد أقصى للبرنامج كله، وكل قسم
   * بمحاولات هادئة بانتظار متزايد، وإن تعذّرت الخدمة بعدها كلها
   * يكتمل محليًا بصياغة كاملة فما تفشل خطة بسبب الخدمة أبدًا، وكل
   * خطة تنحفظ لحظة اكتمال أقسامها وتنعاين وتنسحب دون انتظار البقية.
   */
  const runBatch = async (start: BatchJob) => {
    if (batchRunning.current) return;
    batchRunning.current = true;
    batchStop.current = false;
    let job: BatchJob = { ...start, running: true, stopping: false, active: [], retrying: [], startedAt: Date.now(),
      sections: Object.fromEntries(Object.entries(start.sections ?? {}).filter(([i]) => start.planIds[Number(i)])) };
    const commit = (patch: Partial<BatchJob>) => { job = { ...job, ...patch }; setBatch(job); };
    setBatch(job); setBatchMsg(""); setBatchFile(null);
      logEvent(`بدء ${job.kind === "week" ? "خطة أسبوع" : "فصل كامل"}: ${job.groups.length} خطط بمسبح أقسام`);
    type Draft = { head?: { title: string; specialGoal: string; objectives: string[] };
      tail?: { homework: string }; parts: (string | null)[]; left: number; stopped: boolean };
    const drafts = new Map<number, Draft>();
    const tasks: (() => Promise<void>)[] = [];
    let saveChain: Promise<void> = Promise.resolve();
    const saveIfReady = (i: number) => {
      const d = drafts.get(i)!;
      if (d.left > 0) return;
      commit({ active: (job.active ?? []).filter((x) => x !== i), retrying: (job.retrying ?? []).filter((x) => x !== i) });
      // الناقصة الوحيدة هسه هي الموقوفة بيد raad قبل بدء أقسامها؛
      // الاستئناف يكملها، وأقسامها اللي وصلت ترجع من التخزين فورًا
      if (d.stopped || !d.head || !d.tail) return;
      const group = job.groups[i]!;
      const offset = job.startIndex + job.groups.slice(0, i).reduce((n, g) => n + g.length, 0);
      const type = group.every((t) => /مراجعة/.test(t)) ? "مراجعة" : job.lessonType;
      const data: PlanData = {
        ...emptyPlan(), topics: group, lessonType: type,
        lessonNo: job.lessonNo, section: job.section, school: job.school,
        title: d.head.title || group.join(" + "), specialGoal: d.head.specialGoal,
        objectives: d.head.objectives.slice(0, 6),
        aids: localAids(group, job.chapter, type),
        intro: localIntro(group, job.chapter, type, offset > 0 ? job.topics[offset - 1] : undefined),
        presentation: d.parts.filter(Boolean).join("\n"),
        // تقويم كل خطة فصل وزاري من البنك لمجموعتها (v1.10.0)
        evaluation: buildEvaluation(job.grade, job.chapter, group, 0).text, evalVariant: 0,
        evalGate: evalGateKey(job.grade, job.chapter, group),
        fontPrefs: loadFontPrefs(),
        homework: d.tail.homework,
        batchId: job.id,
        batchName: job.label ?? `فصل ${job.chapter} ${job.startIndex ? `من الموضوع ${job.startIndex + 1}` : "كامل"} — ${job.perPlan === 1 ? "موضوع" : job.perPlan === 2 ? "موضوعان" : `${job.perPlan} مواضيع`} بكل خطة`,
        batchIndex: i, batchTotal: job.groups.length,
      };
      // الحفظ والمؤشر بسلسلة وحدة حتى لا تتسابق خطتان اكتملتا معًا
      saveChain = saveChain.then(async () => {
        if (job.planIds[i]) return;
        try {
          const saved = await retryQuiet(() => api.savePlan({ id: null, grade: job.grade, chapter: job.chapter, lessonDate: job.dates[i]!, data }));
          const planIds = [...job.planIds]; planIds[i] = saved.id;
          const titles = [...job.titles]; titles[i] = data.title;
          commit({ planIds, titles, failed: job.failed.filter((x) => x !== i) });
          let covered = job.startIndex;
          for (let j = 0; j < job.groups.length && job.planIds[j]; j++) covered += job.groups[j]!.length;
          const ptrNow = Math.max(job.initialPtr, Math.min(covered, job.topics.length));
          // المؤشر يتقدم بالمتصل من البداية بس، فما في فجوة: خطة
          // ثالثة اكتملت قبل الثانية ما تنطّي الثانية. وفشله ما
          // يندفن بعد (v1.8.1) — كان catch ساكت يخلي رسالة النجاح
          // تطلع والمؤشر واقف بمكانه.
          const want = pointerForIndex(job.grade, job.chapter, job.topics, ptrNow);
          try {
            const out = await retryQuiet(() => api.setPointer({
              grade: job.grade, chapter: job.chapter, nextIndex: want.nextIndex,
              lastTopicId: want.lastTopicId, maxIndex: job.topics.length, mode: "advance",
            }), 3);
            if (!out.ok || out.nextIndex < want.nextIndex)
              throw new Error(`المؤشر المخزّن (${out.nextIndex}) دون المطلوب (${want.nextIndex})`);
            if (job.pointerError) commit({ pointerError: undefined });
          } catch (e) {
            const why = failureReason(e);
            commit({ pointerError: why });
            logEvent(`فصل كامل: تقديم المؤشر فشل بعد خطة ${i + 1} (${why})`);
          }
          void qc.invalidateQueries({ queryKey: ["all"] });
          void renderPlanPages({ grade: job.grade, chapter: job.chapter, date: job.dates[i]!, data }, false, header, fontId, fontSize).catch(() => undefined);
          logEvent(`فصل كامل: انحفظت خطة ${i + 1} من ${job.groups.length}`);
        } catch (e) {
          commit({ failed: [...new Set([...job.failed, i])],
            reasons: { ...job.reasons, [i]: `انكتبت بس حفظها ما اكتمل: ${failureReason(e)}` } });
        }
      });
    };
    job.groups.forEach((group, i) => {
      if (job.planIds[i]) return;
      const type = group.every((t) => /مراجعة/.test(t)) ? "مراجعة" : job.lessonType;
      const args = { grade: job.grade, chapter: job.chapter, topics: group, lessonType: type };
      const groups: string[][] = type === "امتحان" ? [group] : group.map((t) => [t]);
      const d: Draft = { parts: groups.map(() => null), left: 2 + groups.length, stopped: false };
      drafts.set(i, d);
      const section = <T,>(name: string, fn: () => Promise<T>, local: () => T, apply: (v: T) => void) => async () => {
        try {
          const v = await aiSection(async () => {
            commit({ active: [...new Set([...(job.active ?? []), i])], failed: job.failed.filter((x) => x !== i) });
            return fn();
          }, {
            attempts: 1, hedge: false, timeoutMs: 15_000,
            stopped: () => batchStop.current,
            onRetry: (n, e) => {
              logEvent(`فصل كامل: خطة ${i + 1} قسم ${name} إعادة ${n} (${failureReason(e)})`);
              commit({ retrying: [...new Set([...(job.retrying ?? []), i])] });
            },
          }).catch((e) => {
            if (e instanceof StoppedError) throw e;
            logEvent(`فصل كامل: خطة ${i + 1} قسم ${name} اكتمل محليًا بعد محاولاته كلها (${failureReason(e)})`);
            return local();
          });
          apply(v);
          // التقدم قسمًا قسمًا: كل قسم يوصل يبين لحظته يم خطته
          commit({ sections: { ...job.sections, [i]: (job.sections?.[i] ?? 0) + 1 },
            retrying: (job.retrying ?? []).filter((x) => x !== i) });
        } catch (e) {
          if (e instanceof StoppedError) d.stopped = true;
          else { d.stopped = true; logEvent(`فصل كامل: خطة ${i + 1} قسم ${name} تعثّر بغير الكتابة (${failureReason(e)})`); }
        }
        d.left -= 1;
        saveIfReady(i);
      };
      tasks.push(section("head", () => api.generateHead(args),
        () => ({ ...localHead(group, job.chapter, type), cached: false }), (h) => { d.head = h; }));
      groups.forEach((g, k) => tasks.push(section(`p${k}`,
        () => api.generatePart({ ...args, group: g, index: k, count: groups.length }),
        () => ({ text: localPart(g, job.chapter, type, k, groups.length), cached: false }),
        (r) => { d.parts[k] = r.text; })));
      tasks.push(section("tail", () => api.generateTail(args),
        () => ({ ...localTail(group, job.chapter, type), cached: false }), (t) => { d.tail = t; }));
    });
    // الأقسام كلها تنطلق لمسبح الكتابة العام، وهو وحده يقرر من يبدأ:
    // ستة طلبات كحد أقصى مهما كبر الفصل، بترتيب الخطط حتى تكتمل
    // الأولى وتنحفظ مبكرًا
    await Promise.all(tasks.map((t) => t()));
    await saveChain;
    commit({ running: false, stopping: false, current: null, active: [], retrying: [] });
    batchRunning.current = false;
    void qc.invalidateQueries({ queryKey: ["all"] });
    const done = job.planIds.filter(Boolean).length;
    const secs = Math.max(1, Math.round((Date.now() - (job.startedAt ?? Date.now())) / 1000));
    const pointerWarning = job.pointerError
      ? ` تنبيه: الخطط محفوظة، بس مؤشر مواضيع الفصل ما تقدّم (${job.pointerError})، فخطة اليوم التالية قد تعيد مواضيع انغطت. الاستئناف أو أزرار المؤشر يصلّحانه.`
      : "";
    if (done === job.groups.length) {
      setBatchMsg(`${job.kind === "week" ? "اكتملت خطة الأسبوع" : "اكتمل الفصل"} بـ${secs} ثانية: ${plansLabel(done)} انحفظت بـ«خططي» مجموعة واحدة. دا أجهّز ملف PDF واحدًا جاهزًا للسحب…${pointerWarning}`);
      await buildBatchPdf(job);
      // تجهيز الملف يصفّر الرسالة، فتنبيه المؤشر يرجع بعدها
      if (pointerWarning) setBatchMsg((v) => `${v}${pointerWarning}`.trim());
    } else if (batchStop.current) {
      setBatchMsg(`وقفت بعد ${plansLabel(done)} محفوظة من ${job.groups.length}. اللي اكتمل باقٍ بـ«خططي»، والاستئناف يكمل الناقص فقط.${pointerWarning}`);
    } else if (job.failed.length || pointerWarning) {
      setBatchMsg(job.failed.length
        ? `انحفظت ${plansLabel(done)} من ${job.groups.length}. اللي باقي انكتب بس حفظه ما اكتمل — السبب يم كل خطة، والاستئناف يعيد الناقص فقط وأقسامه ترجع من التخزين فورًا.${pointerWarning}`
        : pointerWarning.trim());
    }
  };

  const startChapter = () => {
    const startIndex = chapterScope === "rest" ? ptr : 0;
    const scopeTopics = chapterTopics.slice(startIndex);
    if (!scopeTopics.length || batchRunning.current) return;
    const groups = chunkTopics(scopeTopics, perPlan);
    const job: BatchJob = {
      // الوقت وحده ما يكفي معرفًا: فصلان ينبدآن بنفس الميلي ثانية
      // (أو بساعة جهاز مجمّدة) كانا يندمجان مجموعة وحدة بـ«خططي».
      id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, grade, chapter, perPlan, startIndex,
      initialPtr: ptr, topics: chapterTopics, lessonType, lessonNo, section,
      school: header.school, groups,
      dates: buildChapterDates(date, groups.length, schedule),
      planIds: groups.map(() => null), titles: groups.map(() => ""),
      failed: [], running: true, stopping: false, current: null, createdAt: Date.now(),
    };
    setNotice("");
    void runBatch(job);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** خطة أسبوع: حصص الأسبوع القادم (يبدأ الأحد) بأيام الحصص
   * الأسبوعية والعطل المستثناة، من مؤشر الفصل المختار الحالي
   * وبنفس عدد مواضيع الخطة، وبنفس محرك توليد الفصل وحفظه
   * وتقديم مؤشره — فلا تتكرر مواضيع انغطت. */
  const startWeek = () => {
    if (batchRunning.current) return;
    const dates = buildWeekDates(schedule);
    const groups = chunkTopics(chapterTopics.slice(ptr), perPlan).slice(0, dates.length);
    if (!dates.length) {
      setNotice("ما في أيام حصص بالأسبوع القادم بعد استثناء العطل. عدّل أيام الحصص أو العطل وجرّب مرة ثانية.");
      return;
    }
    if (!groups.length) {
      setNotice(`انتهى فصل «${chapter}» — ما بقى مواضيع لخطة الأسبوع. اختر الفصل التالي من فوق.`);
      return;
    }
    const usedDates = dates.slice(0, groups.length);
    const job: BatchJob = {
      id: `wk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, grade, chapter, perPlan,
      startIndex: ptr, initialPtr: ptr, topics: chapterTopics, lessonType, lessonNo, section,
      school: header.school, groups, dates: usedDates,
      planIds: groups.map(() => null), titles: groups.map(() => ""),
      failed: [], running: true, stopping: false, current: null, createdAt: Date.now(),
      kind: "week",
      label: `خطة أسبوع ${chapter} — ${fmtDate(usedDates[0]!)} إلى ${fmtDate(usedDates[usedDates.length - 1]!)}`,
    };
    setNotice("");
    void runBatch(job);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const copyPlan = useMutation({
    // النسخة تنولد منقّاة التقويم وبعلامتها، فما ترث مخالفًا
    // من خطة قديمة ولو وصلت النسخ قبل تنقية القائمة (v1.13.0)
    mutationFn: (p: SavedPlan) => {
      const clean = purifiedSheetPlan({ grade: p.grade, chapter: p.chapter, date: p.lessonDate, data: p.data });
      return api.savePlan({ id: null, grade: p.grade, chapter: p.chapter, lessonDate: p.lessonDate,
        data: { ...clean.data, title: `${p.data.title} (نسخة)` } });
    },
    onSuccess: () => { setNotice("اننسخت الخطة، تلقى النسخة بأعلى القائمة."); void qc.invalidateQueries({ queryKey: ["all"] }); },
    onError: () => setNotice("ما اننسخت الخطة، جرّب مرة ثانية."),
  });
  const deletePlan = useMutation({
    mutationFn: (id: number) => api.deletePlan({ id }),
    onSuccess: () => {
      setNotice("راحت الخطة لسلة المحذوفات — تكدر تسترجعها من آخر «خططي» أو بزر «استرجاع آخر حذف».");
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: () => setNotice("ما انحذفت الخطة، جرّب مرة ثانية."),
  });
  const toggleFavorite = useMutation({
    mutationFn: (id: number) => api.toggleFavorite({ id }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["all"] }); },
    onError: () => setNotice("ما تبدّلت المفضلة، جرّب مرة ثانية."),
  });
  const restorePlan = useMutation({
    mutationFn: (id?: number) => api.restorePlan(id ? { id } : {}),
    onSuccess: (r) => {
      setNotice(r.ok ? "استرجعت الخطة من السلة ورجعت لـ«خططي» ✓" : "السلة فارغة، ما في حذف يسترجع.");
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: () => setNotice("ما استرجعت الخطة، جرّب مرة ثانية."),
  });
  const deleteTrashedPlan = useMutation({
    mutationFn: (id: number) => api.deleteTrashedPlan({ id }),
    onSuccess: () => {
      setNotice("انحذفت الخطة من السلة حذفًا كاملًا نهائيًا.");
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: () => setNotice("ما انحذفت الخطة من السلة، جرّب مرة ثانية."),
  });
  const emptyTrash = useMutation({
    mutationFn: () => api.emptyTrash({}),
    onSuccess: (r) => {
      setNotice(`انفرغت سلة المحذوفات (${r.removed} ${r.removed === 1 ? "خطة" : "خطط"}) حذفًا كاملًا نهائيًا.`);
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: () => setNotice("ما انفرغت السلة، جرّب مرة ثانية."),
  });

  const nextPlan = (p: Plan) => {
    setGrade(p.grade); setChapter(p.chapter); setCustomTopics([]); setManual(false);
    setLessonType(p.data.lessonType); setLessonNo(p.data.lessonNo); setSection(p.data.section);
    setNotice(p.id
      ? "هاي مواضيع الخطة التالية بالتسلسل، من حيث انتهيت. غيّر العدد إن حبيت ثم ولّد."
      : "الخطة اللي كنت عليها ما انحفظت، فالمؤشر ما تقدّم. مواضيع اليوم باقية مثل ما هي.");
    genId.current += 1; setGen(null); setPlan(null); setView("new"); setMode("preview"); setRestoredNotice("");
    restoreScrollRef.current = 0; storeSet(SCROLL_KEY, "0");
    window.scrollTo({ top: 0 });
  };

  /** معاينة أوراق الفصل المحفوظة لحد هسه، من المكتبة نفسها حتى
   * تكون الصورة هي ما سينسحب وينطبع حرفيًا. تشتغل أثناء التوليد
   * أيضًا: المكتمل ينعاين دون انتظار أبطأ خطة. */
  const openBatchPreview = async (job: BatchJob) => {
    try {
      const fresh = await retryQuiet(() => api.listAll({}), 3);
      const byId = new Map(fresh.plans.map((x) => [x.id, x]));
      const plans: Plan[] = job.planIds
        .map((id) => (id ? byId.get(id) : undefined))
        .filter((x): x is NonNullable<typeof x> => !!x)
        .map((x) => ({ id: x.id, grade: x.grade, chapter: x.chapter, date: x.lessonDate, data: x.data }));
      if (!plans.length) { setBatchMsg("ما في خطة محفوظة بعد حتى تنعاين."); return; }
      setGroupPreview({
        name: job.label ?? `فصل ${job.chapter} ${job.startIndex ? `من الموضوع ${job.startIndex + 1}` : "كامل"} — ${CURRICULUM[job.grade]?.label ?? ""}`,
        plans, index: 0,
      });
    } catch {
      setBatchMsg("المعاينة ما انفتحت لأن المكتبة ما وصلت هسه. خططك محفوظة، جرّب مرة ثانية.");
    }
  };

  const batchPanel = batch && (() => {
    const done = batch.planIds.filter(Boolean).length;
    const total = batch.groups.length;
    const complete = done === total;
    const planSections = (g: string[]) => {
      const type = g.every((t) => /مراجعة/.test(t)) ? "مراجعة" : batch.lessonType;
      return type === "امتحان" ? 3 : 2 + g.length;
    };
    const sectionsTotal = batch.groups.reduce((n, g) => n + planSections(g), 0);
    const sectionsDone = batch.groups.reduce((n, g, i) =>
      n + (batch.planIds[i] ? planSections(g) : Math.min(batch.sections?.[i] ?? 0, planSections(g))), 0);
    const firstMissing = batch.planIds.findIndex((x) => !x);
    return (
      <section aria-label="تقدم خطة الفصل الكاملة" className="mt-3 rounded-[22px] bg-[#0b3b39] p-4 text-white">
        <div className="flex items-start gap-2.5">
          <Layers size={20} className="mt-0.5 shrink-0 text-[#c6e265]" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold leading-snug">
              {batch.label ?? `فصل ${batch.chapter} ${batch.startIndex ? `من الموضوع ${batch.startIndex + 1}` : "كامل"}`} — {CURRICULUM[batch.grade]?.label}
            </p>
            <p role="status" className="mt-0.5 text-[13px] leading-relaxed text-white/75">
              {batch.running
                ? `الخطط تتنكتب معًا${batchElapsed > 0 ? ` · ${batchElapsed} ثانية` : ""}… وصل ${sectionsDone} من ${sectionsTotal} قسمًا وانحفظت ${done} من ${total} خطط. كل خطة تنحفظ لحظة اكتمالها وتكدر تعاينها وتسحبها دون انتظار البقية.`
                : complete
                  ? `اكتملت ${plansLabel(total)} وانحفظت بـ«خططي» مجموعة واحدة${batch.kind === "week" ? " باسم خطة الأسبوع" : " باسم الفصل"}.`
                  : `واقفة على ${done} من ${total} محفوظة. اللي اكتمل ما يضيع، والاستئناف يكمل الناقص فقط.`}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[#c6e265] px-2.5 py-1 text-[12px] font-bold text-[#0b3b39]">{done} / {total}</span>
        </div>
        <span className="mt-3 block h-2.5 overflow-hidden rounded-full bg-white/15" role="progressbar"
          aria-valuemin={0} aria-valuemax={sectionsTotal} aria-valuenow={sectionsDone} aria-label={`وصل ${sectionsDone} من ${sectionsTotal} قسمًا`}>
          <span className="block h-full rounded-full bg-[#c6e265] transition-all" style={{ width: `${sectionsTotal ? (sectionsDone / sectionsTotal) * 100 : 0}%` }} />
        </span>
        <ol className="mt-3 space-y-1.5">
          {batch.groups.map((g, i) => {
            const saved = !!batch.planIds[i];
            const isCurrent = batch.running && (batch.active ?? []).includes(i);
            const isFailed = batch.failed.includes(i) && !saved;
            return (
              <li key={i} className={`flex items-start gap-2.5 rounded-xl px-3 py-2.5 ${isCurrent ? "bg-[#c6e265]/20 outline outline-1 outline-[#c6e265]" : "bg-white/8"}`}>
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${saved ? "bg-[#c6e265] text-[#0b3b39]" : isFailed ? "bg-[#b3261e] text-white" : "bg-white/15 text-white"}`}>
                  {saved ? <Check size={14} /> : isCurrent ? <Loader2 size={14} className="animate-spin" /> : isFailed ? <X size={14} /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-snug">{saved && batch.titles[i] ? batch.titles[i] : g.join("، ")}</span>
                  <span className="block text-[11px] text-white/60">
                    خطة {i + 1} من {total} · {g.length === 1 ? "موضوع واحد" : g.length === 2 ? "موضوعان" : `${g.length} مواضيع`} · {weekday(batch.dates[i]!)} {fmtDate(batch.dates[i]!)}
                    {saved ? " · محفوظة وجاهزة" : isFailed && !batch.running ? ` · ${batch.reasons?.[i] ?? "حفظها ما اكتمل"}` : batch.running ? ` · وصل ${Math.min(batch.sections?.[i] ?? 0, planSections(g))} من ${planSections(g)} أقسام${(batch.retrying ?? []).includes(i) ? " · قسم تعثّر ودا ينعاد بهدوء…" : isCurrent ? " · دا تنكتب…" : " · بالطابور"}` : ""}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        {batchStoreWarn && <p role="alert" className="mt-2.5 rounded-xl bg-[#b3261e] px-3 py-2.5 text-sm font-semibold leading-relaxed text-white">{batchStoreWarn}</p>}
        {batchMsg && <p role="status" className="mt-2.5 flex items-start gap-2 text-sm leading-relaxed">{batchPdfBusy && <Loader2 size={15} className="mt-1 shrink-0 animate-spin text-[#c6e265]" />}<span>{batchMsg}</span></p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          {batch.running ? (
            <>
            {done > 0 && (
              <>
                <button type="button" onClick={() => void openBatchPreview(batch)}
                  className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-[#c6e265] px-3 py-3 text-sm font-bold text-[#0b3b39]">
                  <Eye size={16} /> معاينة المكتمل ({done})
                </button>
                <button type="button" disabled={!!batchPdfBusy} onClick={() => void buildBatchPdf(batch)}
                  className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-white/15 px-3 py-3 text-sm font-bold text-white disabled:opacity-40">
                  {batchPdfBusy ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />} PDF بالمكتمل ({done})
                </button>
              </>
            )}
            <button type="button" disabled={batch.stopping}
              onClick={() => { batchStop.current = true; setBatch({ ...batch, stopping: true }); setBatchMsg("راح أوقف بدء أقسام جديدة، والجارية تكمل وتنحفظ حتى ما تضيع كتابتها."); }}
              className="col-span-2 inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl border border-white/35 px-3 py-3 text-[15px] font-bold text-white disabled:opacity-50">
              <X size={17} /> {batch.stopping ? "دا أوقف بعد الأقسام الجارية…" : "إيقاف بعد الأقسام الجارية"}
            </button>
            </>
          ) : (
            <>
              {!complete && (
                <button type="button" onClick={() => void runBatch(batch)}
                  className="col-span-2 inline-flex min-h-[54px] items-center justify-center gap-2 rounded-xl bg-[#c6e265] px-3 py-3 text-[15px] font-bold text-[#0b3b39]">
                  <Sparkles size={17} /> استأنف من خطة {firstMissing + 1} من {total} — الناقص فقط
                </button>
              )}
              {done > 0 && (
                <button type="button" onClick={() => void openBatchPreview(batch)}
                  className="col-span-2 inline-flex min-h-[58px] items-center justify-center gap-2 rounded-xl bg-[#c6e265] px-3 py-3 text-[16px] font-bold text-[#0b3b39]">
                  <Eye size={18} /> معاينة خطط الفصل ({sheetsLabel(done)}) — شوفها ورقة ورقة
                </button>
              )}
              {done > 0 && (
                <button type="button" disabled={!!batchPdfBusy} onClick={() => void buildBatchPdf(batch)}
                  className={`${complete ? "col-span-2 min-h-[54px] bg-white text-[#0b3b39]" : "min-h-[50px] bg-white/15 text-white"} inline-flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-[15px] font-bold disabled:opacity-40`}>
                  {batchPdfBusy === "save" ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}
                  {complete ? `سحب PDF ${batch.kind === "week" ? "الأسبوع" : "الفصل"} كاملًا (${sheetsLabel(total)})` : `PDF بالمكتمل (${done})`}
                </button>
              )}
              {complete && (
                <>
                  <button type="button" disabled={!!batchPdfBusy} onClick={() => void buildBatchPdf(batch, "whatsapp")}
                    className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#128c4a] px-3 py-3 text-sm font-bold text-white disabled:opacity-40">
                    {batchPdfBusy === "whatsapp" ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />} واتساب
                  </button>
                  <button type="button" disabled={!!batchPdfBusy} onClick={() => void buildBatchPdf(batch, "telegram")}
                    className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#1d7fb8] px-3 py-3 text-sm font-bold text-white disabled:opacity-40">
                    {batchPdfBusy === "telegram" ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} تيليغرام
                  </button>
                </>
              )}
              <button type="button" onClick={() => { setBatch(null); setBatchMsg(""); setBatchFile(null); }}
                className={`${done > 0 && !complete ? "" : "col-span-2"} inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-white/70 underline`}>
                {complete ? "إغلاق هاي اللوحة (الخطط تبقى بـ«خططي»)" : "ترك المتبقي (المحفوظ يبقى)"}
              </button>
            </>
          )}
        </div>
      </section>
    );
  })();

  if (plan) {
    return (
      <PlanEditor
        plan={plan}
        gen={gen}
        mode={mode}
        onMode={setMode}
        restoredNotice={restoredNotice}
        initialScroll={restoreScrollRef.current}
        onScrollConsumed={() => { restoreScrollRef.current = 0; }}
        onChange={setPlan}
        header={header}
        onHeader={updateHeader}
        headerState={headerState}
        fontId={fontId}
        onFont={setFontId}
        fontSize={fontSize}
        onFontSize={setFontSize}
        backLabel={previewReturn ? "رجوع لمعاينة الفصل" : undefined}
        onBack={() => {
          genId.current += 1; setGen(null); setRestoredNotice("");
          restoreScrollRef.current = 0; storeSet(SCROLL_KEY, "0");
          if (previewReturn) {
            // الحفظ التلقائي بمهلة، فالرجوع السريع يحفظ صراحة حتى
            // يكون تعديل الورقة بالمكتبة وبالمعاينة وبالملف واحدًا
            const edited = plan;
            if (edited.id) void retryQuiet(() => api.savePlan({
              id: edited.id, grade: edited.grade, chapter: edited.chapter,
              lessonDate: edited.date, data: { ...edited.data, draft: false },
            }), 3).then(() => qc.invalidateQueries({ queryKey: ["all"] })).catch(() => undefined);
            setGroupPreview({
              ...previewReturn,
              plans: previewReturn.plans.map((x, i) => (i === previewReturn.index ? edited : x)),
            });
            setPreviewReturn(null);
          }
          setPlan(null); setMode("preview");
        }}
        onNext={() => nextPlan(plan)}
        onRewrite={rewriteFresh}
      />
    );
  }

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <header className="rise mt-4 overflow-hidden rounded-[28px] bg-[#0b3b39] px-5 pb-4 pt-5 text-white shadow-[0_16px_40px_-16px_rgba(11,59,57,0.55)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[22px] font-bold leading-snug">خطة درس الغد،<br />بثلاث خطوات.</p>
              <p className="mt-1 text-[13px] text-white/65">الثالث متوسط والسادس العلمي · على فورمتك الرسمية</p>
            </div>
            <span className="shrink-0 rounded-full bg-[#c6e265] px-2.5 py-1 text-[11px] font-bold text-[#0b3b39]" dir="ltr">v1.13.0</span>
          </div>
          <nav className="mt-4 flex gap-1 rounded-2xl bg-white/10 p-1" aria-label="أقسام البرنامج">
            {([["new", "خطة جديدة"], ["saved", `خططي${all.data ? ` (${all.data.plans.length})` : ""}`], ["samples", "النموذجان"]] as const).map(([v, l]) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={`flex-1 rounded-xl px-2 py-2.5 text-sm font-semibold transition-colors ${view === v ? "bg-[#c6e265] text-[#0b3b39]" : "text-white/75"}`}>
                {l}
              </button>
            ))}
          </nav>
        </header>

        {all.isError && (
          <div role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-[#7a1f1f] px-3 py-2.5 text-sm font-medium text-white">
            <span className="flex-1">{all.data ? "ما تحدّثت المكتبة من الخادم، فأبقيت آخر نسخة وصلت مثل ما هي." : "ما وصلت المكتبة من الخادم."}</span>
            <button type="button" onClick={() => void all.refetch()} className="shrink-0 rounded-lg bg-white/15 px-3 py-1.5 font-bold">إعادة المحاولة</button>
          </div>
        )}
        {notice && <p role="status" className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm">{notice}</p>}
        {batchPanel}

        {view === "new" && (
          <section className="mt-4">
            {/* نوع الخطة بأول الشاشة (v1.5.3): كان مفتاحًا صغيرًا مدفونًا
                تحت شبكة الفصول فما لقاه raad، فصار زرَّين كبيرين تحت
                الترويسة مباشرة، خطة الفصل أولًا وبشرحها. */}
            <div className="grid gap-2.5" role="group" aria-label="خطة فصل كاملة أو خطة يوم واحد">
              <button type="button" aria-pressed={chapterMode}
                onClick={() => {
                  setChapterMode(true); setWeekMode(false);
                  requestAnimationFrame(() => document.getElementById("plan-steps")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                }}
                className={`flex items-center gap-3 rounded-[24px] bg-[#c6e265] px-4 py-4 text-right text-[#0b3b39] shadow-[0_12px_28px_-12px_rgba(120,150,40,0.9)] ${chapterMode ? "ring-2 ring-[#0b3b39] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}>
                <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#0b3b39] text-[#c6e265]"><Layers size={24} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-bold leading-snug">خطة فصل كاملة</span>
                  <span className="mt-0.5 block text-[13px] font-medium leading-snug text-[#0b3b39]/75">اختر الفصل وكل كم موضوع خطة، ويولّد خطط الفصل كلها PDF واحد</span>
                </span>
                {chapterMode && !weekMode && <span aria-hidden className="shrink-0 rounded-full bg-[#0b3b39] px-2.5 py-1 text-[11px] font-bold text-[#c6e265]">مختارة</span>}
              </button>
              <button type="button" aria-pressed={chapterMode && weekMode}
                onClick={() => {
                  setChapterMode(true); setWeekMode(true);
                  requestAnimationFrame(() => document.getElementById("plan-steps")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                }}
                className={`flex items-center gap-3 rounded-[24px] border border-[#8fb84a]/70 bg-[#c6e265]/25 px-4 py-3 text-right ${chapterMode && weekMode ? "ring-2 ring-[#0b3b39] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}>
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#0b3b39] text-[#c6e265]"><CalendarDays size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold leading-snug">خطة أسبوع</span>
                  <span className="block text-[13px] leading-snug text-[var(--dim)]">حصص الأسبوع القادم بأيام جدولك، من حيث وصل مؤشر الفصل</span>
                </span>
                {chapterMode && weekMode && <span aria-hidden className="shrink-0 rounded-full bg-[#0b3b39] px-2.5 py-1 text-[11px] font-bold text-[#c6e265]">مختارة</span>}
              </button>
              <button type="button" aria-pressed={!chapterMode} onClick={() => { setChapterMode(false); setWeekMode(false); }}
                className={`flex items-center gap-3 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-right ${!chapterMode ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg)]" : ""}`}>
                <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[var(--bg)] text-[var(--accent)]"><FileText size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold leading-snug">خطة يوم واحد</span>
                  <span className="block text-[13px] leading-snug text-[var(--dim)]">ورقة وحدة لدرس واحد بمواضيع تختارها</span>
                </span>
                {!chapterMode && <span aria-hidden className="shrink-0 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-bold text-[var(--on-accent)]">مختارة</span>}
              </button>
            </div>
            <div id="plan-steps" className="scroll-mt-3" />
            <Step n="١" title="الصف" />
            <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="الصف">
              {[3, 6].map((g) => (
                <button key={g} type="button" onClick={() => pickGrade(g)}
                  className={`relative overflow-hidden rounded-[22px] px-4 py-4 text-right transition-all ${grade === g ? "bg-[#0b3b39] text-white shadow-[0_12px_28px_-12px_rgba(11,59,57,0.6)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
                  <span aria-hidden className={`pointer-events-none absolute -left-1 -top-4 text-[76px] font-bold leading-none ${grade === g ? "text-[#c6e265]/25" : "text-[var(--accent)]/10"}`}>{g === 3 ? "٣" : "٦"}</span>
                  <span className="relative block text-base font-bold">{CURRICULUM[g]!.label}</span>
                  <span className={`relative text-xs ${grade === g ? "text-white/65" : "text-[var(--dim)]"}`}>{CURRICULUM[g]!.chapters.length} فصول بمواضيعها</span>
                </button>
              ))}
            </div>

            <Step n="٢" title="الفصل" />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {chapters.map((c, i) => (
                <button key={c.name} type="button"
                  onClick={() => { setChapter(c.name); setTopics([]); setCustomTopics([]); }}
                  className={`rounded-2xl px-3.5 py-3 text-right transition-all ${chapter === c.name ? "bg-[#c6e265] text-[#0b3b39] shadow-[0_8px_20px_-10px_rgba(120,150,40,0.8)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
                  <span className={`block text-[11px] font-bold ${chapter === c.name ? "text-[#0b3b39]/60" : "text-[var(--dim)]"}`}>الفصل {i + 1} · {c.topics.length} مواضيع</span>
                  <span className="mt-0.5 block text-sm font-bold leading-snug">{c.name}</span>
                </button>
              ))}
            </div>

            {(() => {
              const nonReviewTopics = chapterTopics.filter((t) => t.trim() !== "مراجعة الفصل");
              const coveredTopics = chapterTopics
                .slice(0, Math.min(ptr, chapterTopics.length))
                .filter((t) => t.trim() !== "مراجعة الفصل");
              const sendExamScope = (suggestedType: "كوز" | "شهري") => {
                const payload = {
                  action: "openExamScope" as const,
                  grade,
                  chapter,
                  topics: coveredTopics,
                  suggestedType,
                };
                const bridge = (window as unknown as { __raadBridgeSendIntent?: (p: unknown) => boolean }).__raadBridgeSendIntent;
                if (typeof bridge === "function") {
                  bridge(payload);
                  return;
                }
                try {
                  localStorage.setItem("raad-cross-app-intent-v1", JSON.stringify({ ...payload, ts: Date.now() }));
                } catch { /* ignore storage errors in private mode */ }
                const scopeLines = [
                  `الصف: ${CURRICULUM[grade]?.label ?? grade}`,
                  `الفصل: ${chapter}`,
                  `النوع: ${suggestedType}`,
                  `المواضيع المغطّاة: ${coveredTopics.length ? coveredTopics.join("، ") : "الفصل كاملًا"}`,
                ].join("\n");
                try {
                  void navigator.clipboard?.writeText(scopeLines);
                } catch { /* ignore clipboard errors */ }
                setNotice(
                  coveredTopics.length
                    ? `جُهّز ونُسخ نطاق «${chapter}» (${coveredTopics.length} موضوعًا مغطّى · ${suggestedType}) — افتح «مولّد الأسئلة» لتوليد الامتحان.`
                    : `جُهّز ونُسخ نطاق فصل «${chapter}» كاملًا (${suggestedType}) — افتح «مولّد الأسئلة» لتوليد الامتحان.`,
                );
              };
              return (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[var(--text)]">
                      تحويل سريع إلى مولّد الأسئلة — {chapter}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--dim)]">
                      {coveredTopics.length > 0
                        ? `أُنجز ${coveredTopics.length} من ${nonReviewTopics.length} موضوعًا`
                        : "الفصل كاملًا — لم يتقدّم المؤشر بعد"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => sendExamScope("كوز")}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#0b3b39] px-3 py-1.5 text-xs font-bold text-[#c6e265]"
                    >
                      <Sparkles size={13} />
                      {coveredTopics.length > 0 ? "كوز في المغطّى" : "كوز بالفصل"}
                    </button>
                    <button
                      type="button"
                      onClick={() => sendExamScope("شهري")}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-bold text-[var(--text)]"
                    >
                      <FileText size={13} />
                      امتحان شهري
                    </button>
                  </div>
                </div>
              );
            })()}

            {chapterMode ? (() => {
              const weekDates = buildWeekDates(schedule);
              const startIndex = weekMode ? ptr : chapterScope === "rest" ? ptr : 0;
              const scopeTopics = weekMode
                ? chapterTopics.slice(ptr, ptr + weekDates.length * perPlan)
                : chapterTopics.slice(startIndex);
              const groups = chunkTopics(scopeTopics, perPlan);
              const chapterDates = weekMode ? weekDates.slice(0, groups.length) : buildChapterDates(date, groups.length, schedule);
              const dayNames = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
              const toggleDay = (dayIdx: number) => {
                const exists = schedule.days.includes(dayIdx);
                const nextDays = exists
                  ? schedule.days.filter((d) => d !== dayIdx)
                  : [...schedule.days, dayIdx].sort((a, b) => a - b);
                if (nextDays.length === 0) return;
                setSchedule({ ...schedule, days: nextDays });
              };
              const addHoliday = () => {
                if (!holidayDraft || schedule.holidays.includes(holidayDraft)) return;
                setSchedule({ ...schedule, holidays: [...schedule.holidays, holidayDraft].sort() });
                setHolidayDraft("");
              };
              const runningBatch = !!batch?.running;
              return (
                <div>
                  <Step n="٣" title={weekMode ? "حصص الأسبوع القادم" : "تقسيم الفصل"} />
                  <div className="rounded-[22px] bg-[#0b3b39] p-4 text-white">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-bold">كم موضوع بكل خطة؟</span>
                      <div className="flex items-center gap-1 rounded-full bg-white/10 p-1" role="group" aria-label="عدد المواضيع بكل خطة من خطط الفصل">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} type="button" aria-label={`${n} مواضيع بكل خطة`} aria-pressed={perPlan === n} onClick={() => setPerPlan(n)}
                            className={`h-10 w-10 rounded-full text-[15px] font-bold ${perPlan === n ? "bg-[#c6e265] text-[#0b3b39]" : "text-white/75"}`}>{n}</button>
                        ))}
                      </div>
                    </div>
                    {!weekMode && ptr > 0 && (
                      <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-white/10 p-1" role="group" aria-label="الفصل كله أو الباقي منه">
                        <button type="button" aria-pressed={chapterScope === "all"} onClick={() => setChapterScope("all")}
                          className={`rounded-xl px-2 py-2.5 text-[13px] font-bold ${chapterScope === "all" ? "bg-[#c6e265] text-[#0b3b39]" : "text-white/75"}`}>
                          الفصل كله من البداية ({chapterTopics.length})
                        </button>
                        <button type="button" aria-pressed={chapterScope === "rest"} onClick={() => setChapterScope("rest")}
                          className={`rounded-xl px-2 py-2.5 text-[13px] font-bold ${chapterScope === "rest" ? "bg-[#c6e265] text-[#0b3b39]" : "text-white/75"}`}>
                          الباقي فقط من {ptr + 1} ({chapterTopics.length - ptr})
                        </button>
                      </div>
                    )}
                    <p role="status" className="mt-3 text-[15px] font-bold">
                      {weekMode
                        ? groups.length
                          ? `الأسبوع القادم: ${plansLabel(groups.length)} (${weekDates.length} ${weekDates.length === 1 ? "حصة" : "حصص"} بأيام جدولك) من الموضوع ${ptr + 1} بفصل ${chapter}`
                          : !weekDates.length
                            ? "ما في أيام حصص بالأسبوع القادم بعد استثناء العطل — عدّل أيام الحصص أو العطل جوّه."
                            : `انتهى فصل «${chapter}» — ما بقى مواضيع لخطة الأسبوع، اختر الفصل التالي من فوق.`
                        : scopeTopics.length
                          ? `${scopeTopics.length} ${scopeTopics.length === 1 ? "موضوع" : "مواضيع"} ÷ ${perPlan} بكل خطة = ${plansLabel(groups.length)}${groups.length && groups[groups.length - 1]!.length < perPlan ? ` (آخرها ${groups[groups.length - 1]!.length === 1 ? "موضوع واحد" : `${groups[groups.length - 1]!.length} مواضيع`})` : ""}`
                          : "ما بقى مواضيع بهذا الفصل — اختر «الفصل كله من البداية»."}
                    </p>
                    {!weekMode && (
                    <label className="mt-3 block text-[13px] font-bold text-white/85">
                      تاريخ أول خطة — ينعدّل، قديم أو جديد
                      <span className="mt-1.5 flex items-center gap-2">
                        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
                          aria-label="تاريخ بداية خطط الفصل" className="min-h-[48px] flex-1 rounded-xl border border-white/25 bg-white px-3 py-2 text-[15px] font-semibold text-[#122b29] outline-none" />
                        <span className="shrink-0 rounded-full bg-[#c6e265]/20 px-3 py-2 text-[13px] font-bold text-[#c6e265]">{weekday(date)}</span>
                      </span>
                    </label>
                    )}
                    <div className="mt-3 rounded-2xl bg-white/8 p-3">
                      <p className="text-[12px] font-bold text-white/90">أيام الحصص الأسبوعية (تتوزع التواريخ تلقائيًا):</p>
                      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="أيام الحصص الأسبوعية">
                        {dayNames.map((label, dayIdx) => {
                          const on = schedule.days.includes(dayIdx);
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggleDay(dayIdx)}
                              className={`min-h-[36px] rounded-xl px-2.5 py-1.5 text-[12px] font-bold transition-colors ${on ? "bg-[#c6e265] text-[#0b3b39]" : "bg-white/10 text-white/75"}`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-2.5">
                        <p className="text-[12px] font-bold text-white/85">استثناء عطلة رسمية (اختياري):</p>
                        <div className="mt-1.5 flex gap-2">
                          <input
                            type="date"
                            value={holidayDraft}
                            onChange={(e) => setHolidayDraft(e.target.value)}
                            aria-label="تاريخ عطلة مستثناة"
                            className="min-h-[40px] flex-1 rounded-xl border border-white/25 bg-white px-2.5 py-1.5 text-[13px] font-semibold text-[#122b29] outline-none"
                          />
                          <button
                            type="button"
                            disabled={!holidayDraft}
                            onClick={addHoliday}
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-40"
                          >
                            <Plus size={14} /> استثنِ
                          </button>
                        </div>
                        {schedule.holidays.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="العطل المستثناة">
                            {schedule.holidays.map((h) => (
                              <span key={h} className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white">
                                {fmtDate(h)}
                                <button
                                  type="button"
                                  aria-label={`إزالة عطلة ${fmtDate(h)}`}
                                  onClick={() => setSchedule({ ...schedule, holidays: schedule.holidays.filter((x) => x !== h) })}
                                  className="min-h-0 p-0.5 text-white/80 hover:text-white"
                                >
                                  <X size={12} />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="mt-2 text-[12px] leading-relaxed text-white/65">
                      تتوزع التواريخ على أيام جدولك المختارة ({schedule.days.map((d) => dayNames[d]).join("، ")}){schedule.holidays.length ? ` مع تخطّي ${schedule.holidays.length} ${schedule.holidays.length === 1 ? "عطلة" : "عطل"}` : ""}، وتكدر تعدّل تاريخ أي خطة وحدها بعد ما تنولد.
                    </p>
                  </div>
                  {groups.length > 0 && (
                    <ol className="mt-2.5 space-y-1.5" aria-label="خطط الفصل كما راح تنولد">
                      {groups.map((g, i) => {
                        const dIso = chapterDates[i] ?? date;
                        return (
                          <li key={i} className="flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0b3b39] text-xs font-bold text-[#c6e265]">{i + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold leading-snug">{g.join("، ")}</span>
                              <span className="mt-0.5 block text-[11px] text-[var(--dim)]">
                                المواضيع {startIndex + i * perPlan + 1}–{startIndex + i * perPlan + g.length} · {weekday(dIso)} {fmtDate(dIso)}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  <details className="group mt-3 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
                    <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                      تفاصيل الحصص
                      <span className="text-xs font-normal text-[var(--dim)]">{lessonType}{lessonNo ? ` · الدرس ${lessonNo}` : ""}{section ? ` · شعبة ${section}` : ""}</span>
                      <ChevronDown size={16} className="ms-auto transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="grid grid-cols-3 gap-2 pb-4">
                      <label className="text-xs font-bold text-[var(--dim)]">نوع الحصة
                        <select value={lessonType} onChange={(e) => setLessonType(e.target.value)} aria-label="نوع حصص الفصل" className={`${input} mt-1`}>
                          {LESSON_TYPES.map((t) => <option key={t}>{t}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-bold text-[var(--dim)]">الدرس (الحصة)
                        <input value={lessonNo} onChange={(e) => setLessonNo(e.target.value)} aria-label="رقم درس حصص الفصل" placeholder="الأول" className={`${input} mt-1`} />
                      </label>
                      <label className="text-xs font-bold text-[var(--dim)]">الشعبة
                        <input value={section} onChange={(e) => setSection(e.target.value)} aria-label="شعبة حصص الفصل" placeholder="أ" className={`${input} mt-1`} />
                      </label>
                    </div>
                  </details>
                  <button type="button" disabled={!groups.length || runningBatch} onClick={weekMode ? startWeek : startChapter}
                    className="mt-4 flex min-h-[62px] w-full items-center justify-center gap-2 rounded-[20px] bg-[#c6e265] px-4 text-[16px] font-bold text-[#0b3b39] shadow-[0_14px_30px_-12px_rgba(120,150,40,0.9)] transition-transform active:scale-[0.99] disabled:opacity-35 disabled:shadow-none">
                    <Sparkles size={19} className="shrink-0" />
                    {runningBatch ? "خطط دا تنولد هسه فوگ…" : groups.length ? (weekMode ? `ولّد خطة أسبوع (${plansLabel(groups.length)}) وجهّز PDF واحدًا` : `ولّد ${plansLabel(groups.length)} الفصل وجهّز PDF واحدًا`) : "ما في مواضيع"}
                  </button>
                  <p className="mt-2 text-center text-xs leading-relaxed text-[var(--dim)]">
                    تنكتب خطة خطة، وكل وحدة تنحفظ بـ«خططي» فور اكتمالها ضمن مجموعة {weekMode ? "خطة الأسبوع" : "الفصل"} — تقريبًا نصف دقيقة للخطة،
                    وتكدر توقف أو تطلع وترجع؛ الاستئناف يكمل الناقص فقط. من تخلص، ملف PDF واحد يجهز للسحب مباشرة.
                  </p>
                </div>
              );
            })() : (<>

            <div className="flex items-center justify-between">
              <Step n="٣" title="مواضيع هذا الدرس" />
              <span className="text-sm font-semibold text-[var(--accent)]">
                {effTopics.length ? `${effTopics.length} ${effTopics.length === 1 ? "موضوع" : effTopics.length === 2 ? "موضوعان" : "مواضيع"} بالخطة` : ""}
              </span>
            </div>
            {(() => {
              const list = chapters.find((c) => c.name === chapter)?.topics ?? [];
              const n = Math.min(ptr, list.length);
              return (
                <div className="mb-2.5 flex items-center gap-2.5 text-xs text-[var(--dim)]">
                  <span className="shrink-0 font-semibold">أُنجز {n} · بقي {list.length - n} من {list.length}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--border)]">
                    <span className="block h-full rounded-full bg-[#8fb84a] transition-all" style={{ width: `${list.length ? (n / list.length) * 100 : 0}%` }} />
                  </span>
                </div>
              );
            })()}
            {!manual ? (
              <div className="rounded-[22px] bg-[#0b3b39] p-4 text-white">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-bold">كم موضوع بخطة اليوم؟</span>
                  <div className="flex items-center gap-1 rounded-full bg-white/10 p-1" role="group" aria-label="عدد مواضيع خطة اليوم">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" aria-label={`${n} مواضيع`} aria-pressed={count === n} onClick={() => setCount(n)}
                        className={`h-9 w-9 rounded-full text-sm font-bold ${count === n ? "bg-[#c6e265] text-[#0b3b39]" : "text-white/75"}`}>{n}</button>
                    ))}
                  </div>
                </div>
                {queueTopics.length ? (
                  <>
                    <ol className="mt-3 space-y-1.5">
                      {queueTopics.map((t, i) => (
                        <li key={t} className="flex items-center gap-2.5 rounded-xl bg-white/8 px-3 py-2.5">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#c6e265] text-xs font-bold text-[#0b3b39]">{ptr + i + 1}</span>
                          <span className="text-[15px] font-semibold">{t}</span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-2.5 text-[13px] text-white/65">
                      {afterTopic ? <>الموضوع اللي يليها: <b className="text-white/90">{ptr + queueTopics.length + 1}. {afterTopic}</b></> : "هاي آخر خطة بالفصل؛ بعدها ينتهي الفصل."}
                    </p>
                  </>
                ) : (
                  <p className="mt-3 rounded-xl bg-[#c6e265]/15 px-3 py-3 text-sm leading-relaxed">
                    انتهى فصل «{chapter}» — غطيت مواضيعه كلها. ما أنقلك لفصل ثاني وحدي؛ اختر الفصل التالي من فوق، أو صفّر المؤشر إذا تريد تعيد الفصل.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  <button type="button" disabled={ptr === 0 || movePtr.isPending} onClick={() => movePtr.mutate(ptr - 1)}
                    className="rounded-full border border-white/25 px-3 py-2 font-semibold disabled:opacity-35">رجّع موضوع</button>
                  <button type="button" disabled={ptr >= chapterTopics.length || movePtr.isPending} onClick={() => movePtr.mutate(ptr + 1)}
                    className="rounded-full border border-white/25 px-3 py-2 font-semibold disabled:opacity-35">قدّم موضوع</button>
                  <button type="button" disabled={ptr === 0 || movePtr.isPending} onClick={() => movePtr.mutate(0)}
                    className="rounded-full border border-white/25 px-3 py-2 font-semibold disabled:opacity-35">من بداية الفصل</button>
                  <button type="button" onClick={() => { setManual(true); setTopics(queueTopics); }}
                    className="ms-auto rounded-full px-3 py-2 font-semibold text-white/70 underline">اختيار يدوي</button>
                </div>
              </div>
            ) : (
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-[var(--dim)]">اختيار يدوي — المؤشر ما يتحرك بهاي الخطة</span>
                <button type="button" onClick={() => setManual(false)} className="font-bold text-[var(--accent)] underline">رجوع للتسلسل</button>
              </div>
            )}
            {manual && (
            <div className="overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)]">
              {chapterTopics.map((t, i) => {
                const on = topics.includes(t);
                return (
                  <label key={t} className={`flex cursor-pointer items-center gap-3 px-3.5 py-3 ${i ? "border-t border-[var(--border)]" : ""} ${on ? "bg-[#c6e265]/20" : ""}`}>
                    <input type="checkbox" checked={on} onChange={() => toggleTopic(t)}
                      aria-label={`موضوع ${t}`} className="h-5 w-5 shrink-0 accent-[#0b3b39]" />
                    <span className={`text-[15px] ${on ? "font-semibold" : ""}`}>{t}</span>
                    {on && <span className="ms-auto rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold text-[var(--on-accent)]">{topics.indexOf(t) + 1}</span>}
                  </label>
                );
              })}
            </div>
            )}
            {manual && (
            <form className="mt-2 flex gap-2" onSubmit={(e) => {
              e.preventDefault();
              const t = customTopic.trim();
              if (t && !chapterTopics.includes(t)) { setCustomTopics((s) => [...s, t]); setTopics((s) => [...s, t]); }
              setCustomTopic("");
            }}>
              <input value={customTopic} onChange={(e) => setCustomTopic(e.target.value)}
                aria-label="موضوع تضيفه بنفسك" placeholder="موضوع مو بالقائمة؟ ضيفه هنا" className={input} />
              <button type="submit" className={btn} disabled={!customTopic.trim()}><Plus size={16} /> ضيف</button>
            </form>
            )}

            <label className="mt-4 block rounded-[22px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-sm font-bold">
              تاريخ الخطة <span className="text-xs font-normal text-[var(--dim)]">— ينعدّل بيومه وشهره وسنته، قديم أو مستقبلي، واسم اليوم يتحدث وحده</span>
              <span className="mt-2 flex items-center gap-2">
                <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
                  aria-label="تاريخ الدرس" className={`${input} min-h-[50px] flex-1 font-semibold`} />
                <span role="status" className="shrink-0 rounded-full bg-[#0b3b39] px-3.5 py-2 text-[13px] font-bold text-[#c6e265]">{weekday(date)}</span>
              </span>
            </label>

            <details className="group mt-4 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                تفاصيل الحصة
                <span className="text-xs font-normal text-[var(--dim)]">{lessonType} · {weekday(date)} {fmtDate(date)}{lessonNo ? ` · الدرس ${lessonNo}` : ""}{section ? ` · شعبة ${section}` : ""}</span>
                <ChevronDown size={16} className="ms-auto transition-transform group-open:rotate-180" />
              </summary>
            <div className="grid grid-cols-3 gap-2 pb-4">
              <label className="text-xs font-bold text-[var(--dim)]">نوع الحصة
                <select value={lessonType} onChange={(e) => setLessonType(e.target.value)} aria-label="نوع الحصة" className={`${input} mt-1`}>
                  {LESSON_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold text-[var(--dim)]">الدرس (الحصة)
                <input value={lessonNo} onChange={(e) => setLessonNo(e.target.value)} aria-label="رقم الدرس" placeholder="الأول" className={`${input} mt-1`} />
              </label>
              <label className="text-xs font-bold text-[var(--dim)]">الشعبة
                <input value={section} onChange={(e) => setSection(e.target.value)} aria-label="الشعبة" placeholder="أ" className={`${input} mt-1`} />
              </label>
            </div>
            </details>

            <button type="button" disabled={!effTopics.length} onClick={startGeneration}
              className="mt-5 flex min-h-[60px] w-full items-center justify-center gap-2 rounded-[20px] bg-[#c6e265] text-[17px] font-bold text-[#0b3b39] shadow-[0_14px_30px_-12px_rgba(120,150,40,0.9)] transition-transform active:scale-[0.99] disabled:opacity-35 disabled:shadow-none">
              <Sparkles size={19} />
              {effTopics.length ? "ولّد الخطة" : "انتهى الفصل"}
            </button>
            <button type="button" disabled={!effTopics.length}
              onClick={() => { setGen(null); openPlan({ id: null, grade, chapter, date, queueStart: manual ? undefined : ptr, queueMax: chapterTopics.length, data: baseData() }); }}
              className={`${btn} mt-2 w-full`}>
              <Pencil size={16} /> ابدأ بفورما فارغة وأكتبها بنفسي
            </button>
            <p className="mt-2 text-center text-xs leading-relaxed text-[var(--dim)]">
              الورقة تفتح فورًا وتمتلئ قسمًا قسمًا أثناء الكتابة؛ كل خانة تنعدّل قبل الحفظ.
            </p>
            </>)}
          </section>
        )}

        {view === "saved" && (
          <SavedPlans
            plans={all.data?.plans ?? []}
            trash={all.data?.trash ?? []}
            header={header}
            fontId={fontId}
            fontSize={fontSize}
            loading={all.isPending}
            onOpen={(pl) => { setGen(null); openPlan({ id: pl.id, grade: pl.grade, chapter: pl.chapter, date: pl.lessonDate, data: pl.data }); }}
            onCopy={(pl) => copyPlan.mutate(pl)}
            onDelete={(id) => deletePlan.mutate(id)}
            onToggleFavorite={(id) => toggleFavorite.mutate(id)}
            onRestore={(id) => restorePlan.mutate(id)}
            onRestoreLast={() => restorePlan.mutate(undefined)}
            onDeleteForever={(id) => deleteTrashedPlan.mutate(id)}
            onEmptyTrash={() => emptyTrash.mutate()}
            onPreviewGroup={(name, list) => setGroupPreview({
              name, index: 0,
              plans: list.map((x) => {
                const clean = purifiedSheetPlan({ grade: x.grade, chapter: x.chapter, date: x.lessonDate, data: x.data });
                return { id: x.id, grade: x.grade, chapter: x.chapter, date: x.lessonDate, data: clean.data };
              }),
            })}
          />
        )}

        {view === "samples" && (
          <section className="mt-4">
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              نموذج مكتوب كامل لكل صف حتى تشوف الصياغة على فورمتك وتعتمدها أو تعدّل عليها.
              افتح أي نموذج، شوفه بورقة A4، وعدّل أي خانة؛ ما ينحفظ عندك إلا إذا ضغطت حفظ.
            </p>
            <div className="mt-3 space-y-2">
              {SAMPLES.map((s) => (
                <button key={s.label} type="button"
                  onClick={() => { setGen(null); openPlan({ id: null, grade: s.grade, chapter: s.chapter, date: todayISO(), sample: true, data: { ...s.data, school: header.school } }); }}
                  className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-right">
                  <span className="text-xs font-bold text-[var(--gold)]">{CURRICULUM[s.grade]!.label}</span>
                  <span className="mt-0.5 block text-base font-bold">{s.data.title}</span>
                  <span className="mt-1 line-clamp-2 block text-sm text-[var(--dim)]">{s.data.specialGoal}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <details className="group mt-8 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-3.5 font-semibold [&::-webkit-details-marker]:hidden">
            <Type size={17} className="text-[var(--accent)]" />
            خط البرنامج والورقة
            <span className="min-w-0 truncate text-xs font-normal text-[var(--dim)]">
              {fontChoice(fontId).label} · {fontSize} نقطة — غيّره من هنا
            </span>
            <ChevronDown size={18} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <FontSettings fontId={fontId} onChange={setFontId} fontSize={fontSize} onFontSize={setFontSize} />
        </details>

        <details className="group mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-3.5 font-semibold [&::-webkit-details-marker]:hidden">
            <Pencil size={17} className="text-[var(--accent)]" />
            ترويسة الورقة
            <span className="min-w-0 truncate text-xs font-normal text-[var(--dim)]">
              {[header.right1, header.title].filter(Boolean).join(" · ")} — عدّل أي سطر منها
            </span>
            <ChevronDown size={18} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <HeaderSettings header={header} onChange={updateHeader} state={headerState}
            subject="الأحياء" />
        </details>

        <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          <button type="button" onClick={() => setAnnualOpen((o) => !o)} aria-expanded={annualOpen}
            className="flex w-full items-center gap-2 px-4 py-3.5 text-right font-semibold">
            <CalendarDays size={18} className="text-[var(--accent)]" />
            الخطة السنوية
            <span className="text-xs font-normal text-[var(--dim)]">
              {all.data?.annual.length ? `${all.data.annual.length} ملف محفوظ` : "مكان ملفك الجاهز"}
            </span>
            <ChevronDown size={18} className={`ms-auto transition-transform ${annualOpen ? "rotate-180" : ""}`} />
          </button>
          {annualOpen && <AnnualPanel files={all.data?.annual ?? []} />}
        </section>

        <details className="group mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-3.5 font-semibold [&::-webkit-details-marker]:hidden">
            <Save size={17} className="text-[var(--accent)]" />
            النسخة الاحتياطية للخطط (JSON)
            <span className="text-xs font-normal text-[var(--dim)]">تصدير واستيراد بلا أسرار</span>
            <ChevronDown size={18} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-[var(--border)] pb-4 pt-3">
            <p className="text-[12px] leading-relaxed text-[var(--dim)]">
              تحفظ خططك، الترويسة، اسم المدرسة، مؤشرات التقدم، الجدول الأسبوعي والعطل، وملفات الخطة السنوية في ملف JSON مستقل.
              <b> لا تتضمن أبدًا</b> مفتاح Gemini أو رمز تيليغرام أو التخزين المؤقت.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                className={btnPrimary}
                onClick={() => {
                  void (async () => {
                    try {
                      const { json, filename, counts } = await exportStandaloneBackup();
                      const blob = new Blob([json], { type: "application/json" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = filename;
                      a.style.display = "none";
                      document.body.appendChild(a);
                      a.click();
                      window.setTimeout(() => a.remove(), 1500);
                      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                      setBackupKind("ok");
                      setBackupMsg(
                        `انصدّرت النسخة الاحتياطية (${counts.plans} خطة${counts.trash ? `، ${counts.trash} بالسلة` : ""}، ${counts.pointers} مؤشر، ${counts.holidays} عطلة${counts.annual ? `، ${counts.annual} ملف سنوي` : ""})${counts.annualSkipped > 0 ? ` (تُرك ${counts.annualSkipped} ملف سنوي كبير لتجاوز حد 50 ميغابايت)` : ""} بلا أي مفاتيح سرية ✓`,
                      );
                    } catch {
                      setBackupKind("err");
                      setBackupMsg("تعذر تصدير النسخة الاحتياطية.");
                    }
                  })();
                }}
              >
                <Download size={16} /> تصدير نسخة احتياطية (JSON)
              </button>
              {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    void (async () => {
                      try {
                        const { json, filename } = await exportStandaloneBackup();
                        const fileObj = new File([json], filename, { type: "application/json" });
                        const nav = navigator as Navigator & {
                          canShare?: (d: { files: File[] }) => boolean;
                          share: (d: { files: File[] }) => Promise<void>;
                        };
                        if (nav.canShare && !nav.canShare({ files: [fileObj] })) {
                          setBackupKind("err");
                          setBackupMsg("المشاركة غير مدعومة بهذا المتصفح؛ استعمل زر التصدير المباشر.");
                          return;
                        }
                        void nav.share({ files: [fileObj] }).then(
                          () => {
                            setBackupKind("ok");
                            setBackupMsg("تمت مشاركة النسخة الاحتياطية ✓");
                          },
                          (e: unknown) => {
                            const name = (e as { name?: string } | null)?.name ?? "";
                            if (name === "AbortError") return;
                            setBackupKind("err");
                            setBackupMsg("تعذرت فتح المشاركة؛ جرّب زر التصدير المباشر.");
                          },
                        );
                      } catch {
                        setBackupKind("err");
                        setBackupMsg("تعذرت مشاركة النسخة الاحتياطية.");
                      }
                    })();
                  }}
                >
                  <Share2 size={16} /> مشاركة النسخة
                </button>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <p className="text-xs font-bold text-[var(--dim)]">استيراد نسخة احتياطية (JSON)</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="طريقة استيراد النسخة">
                <button
                  type="button"
                  aria-pressed={backupMode === "merge"}
                  onClick={() => setBackupMode("merge")}
                  className={`rounded-xl px-2 py-2 text-xs font-bold ${backupMode === "merge" ? "bg-[#0b3b39] text-[#c6e265]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}
                >
                  دمج مع خططي الحالية
                </button>
                <button
                  type="button"
                  aria-pressed={backupMode === "replace"}
                  onClick={() => setBackupMode("replace")}
                  className={`rounded-xl px-2 py-2 text-xs font-bold ${backupMode === "replace" ? "bg-[#7a1f1f] text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}
                >
                  استبدال كامل
                </button>
              </div>
              <button
                type="button"
                className={`${btn} mt-2.5 w-full`}
                onClick={() => backupFileRef.current?.click()}
              >
                <Upload size={15} /> اختيار ملف JSON للاستيراد
              </button>
              <input
                ref={backupFileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="ملف النسخة الاحتياطية JSON"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  if (f.size > 50 * 1024 * 1024) {
                    setBackupKind("err");
                    setBackupMsg("حجم ملف النسخة الاحتياطية أكبر من الحد المسموح (50 ميغابايت).");
                    return;
                  }
                  if (
                    backupMode === "replace" &&
                    !window.confirm("سيتم استبدال خططك ومؤشراتك وترويستك بالنسخة المختارة (تبقى المفاتيح المحلية كما هي). هل أنت متأكد؟")
                  ) {
                    return;
                  }
                  void f.text().then(
                    async (raw) => {
                      try {
                        const res = await importStandaloneBackup(raw, backupMode);
                        setHeaderEdit(null);
                        setScheduleState(loadSchedule());
                        void qc.invalidateQueries({ queryKey: ["all"] });
                        setBackupKind("ok");
                        setBackupMsg(
                          backupMode === "merge"
                            ? `تم الدمج بنجاح ✓ أُضيفت ${res.mergedAdded} خطة جديدة (المجموع ${res.plans} خطة، ${res.pointers} مؤشر${res.annualAdded ? `، ${res.annualAdded} ملف سنوي` : ""}).`
                            : `تم الاستبدال بنجاح ✓ استُعيدت ${res.plans} خطة و${res.pointers} مؤشر${res.annualAdded ? ` و${res.annualAdded} ملف سنوي` : ""} (المفاتيح المحلية بقيت محفوظة).`,
                        );
                      } catch (err) {
                        setBackupKind("err");
                        setBackupMsg(err instanceof Error ? err.message : "تعذر استيراد النسخة.");
                      }
                    },
                    () => {
                      setBackupKind("err");
                      setBackupMsg("تعذرت قراءة الملف المختار.");
                    },
                  );
                }}
              />
            </div>

            {backupMsg && (
              <p
                role={backupKind === "err" ? "alert" : "status"}
                className={`rounded-xl px-3 py-2 text-[13px] font-medium ${backupKind === "err" ? "bg-[#7a1f1f] text-white" : "bg-[#0b3b39] text-white"}`}
              >
                {backupMsg}
              </p>
            )}
          </div>
        </details>

        <details className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
          <summary className="cursor-pointer list-none py-3 text-sm font-semibold text-[var(--dim)] [&::-webkit-details-marker]:hidden">
            سجل أحداث تشخيصي <span className="text-xs font-normal">(بلا أي محتوى خطط — يفيد إذا صارت مشكلة)</span>
          </summary>
          <ol className="space-y-1 pb-3 text-[12px] leading-relaxed text-[var(--dim)]">
            {(() => {
              let v: { t: string; e: string }[] = [];
              try { v = JSON.parse(storeGet(LOG_KEY) ?? "[]") as { t: string; e: string }[]; } catch { v = []; }
              return v.length
                ? [...v].reverse().slice(0, 20).map((x, i) => (
                    <li key={i}><span dir="ltr">{new Date(x.t).toLocaleTimeString("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span> — {x.e}</li>
                  ))
                : <li>بعد ما في أحداث مسجلة على هذا الجهاز.</li>;
            })()}
          </ol>
        </details>
      </main>
      {batchFile && <FileBar file={batchFile} onClose={() => setBatchFile(null)} />}
      {groupPreview && (
        <ChapterPreview
          name={groupPreview.name}
          plans={groupPreview.plans}
          index={groupPreview.index}
          header={header}
          fontId={fontId}
          onFont={setFontId}
          fontSize={fontSize}
          onFontSize={setFontSize}
          onIndex={(i) => setGroupPreview((v) => (v ? { ...v, index: i } : v))}
          onClose={() => setGroupPreview(null)}
          onHeader={updateHeader}
          onSheetChange={(i, sheet) => setGroupPreview((v) => (v ? { ...v, plans: v.plans.map((x, j) => (j === i ? sheet : x)) } : v))}
          onEditSheet={(i) => {
            const sheet = groupPreview.plans[i]!;
            setPreviewReturn({ ...groupPreview, index: i });
            setGroupPreview(null); setGen(null);
            openPlan(sheet); setMode("edit");
          }}
        />
      )}
    </div>
  );
}

type SavedPlan = { id: number; grade: number; chapter: string; title: string; lessonDate: string; data: PlanData };

/**
 * مكتبة الخطط، وبها تجميع عدة أوراق متسلسلة بملف PDF واحد كامل:
 * تحديد متعدد (أو كل ما بين خطتين)، ترتيب الصفحات بالأسهم، ثم ملف
 * واحد يُشارك لواتساب أو تيليغرام أو يُنزَّل.
 */
function SavedPlans({ plans: allPlans, trash, header, fontId, fontSize, loading, onOpen, onCopy, onDelete, onToggleFavorite, onRestore, onRestoreLast, onDeleteForever, onEmptyTrash, onPreviewGroup }: {
  plans: SavedPlan[]; trash: TrashRow[]; header: SheetHeader; fontId: FontId; fontSize: number; loading: boolean;
  onOpen: (p: SavedPlan) => void; onCopy: (p: SavedPlan) => void; onDelete: (id: number) => void;
  onToggleFavorite: (id: number) => void; onRestore: (id: number) => void; onRestoreLast: () => void;
  onDeleteForever: (id: number) => void; onEmptyTrash: () => void;
  onPreviewGroup: (name: string, list: SavedPlan[]) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [favOnly, setFavOnly] = useState(false);
  const [confirmForever, setConfirmForever] = useState<number | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const favCount = allPlans.filter((x) => x.data.favorite).length;
  // مرشح المفضلة يضيّق المكتبة كلها (القائمة والتحديد والسحب) لما يبين
  const plans = favOnly ? allPlans.filter((x) => x.data.favorite) : allPlans;
  const [savedSel] = useState(() => {
    try { return JSON.parse(storeGet("lkht-selection-v1") ?? "null") as { selecting: boolean; selected: number[] } | null; }
    catch { return null; }
  });
  const [selecting, setSelecting] = useState(savedSel?.selecting ?? false);
  const [selected, setSelected] = useState<number[]>(savedSel?.selected ?? []);
  useEffect(() => { storeSet("lkht-selection-v1", JSON.stringify({ selecting, selected })); }, [selecting, selected]);
  const [busy, setBusy] = useState("");
  type Prep = { label: string; done: number; total: number; bytes: number };
  const [progress, setProgress] = useState<Prep | null>(null);
  const [prep, setPrep] = useState<Prep | null>(null);
  const [readyInfo, setReadyInfo] = useState<{ key: string; bytes: number; pages: number } | null>(null);
  // ملفات مجهّزة بحد بايتات وعدد معًا، وتنفرغ كلها بعد تسليم ملف:
  // الملف المسلّم ما إله شغل بالذاكرة، وبقاؤه يم ذاكرة الأوراق هو
  // الضغط اللي يخلي iOS يقفل التبويب (v1.8.1)
  const readyRef = useRef(new ByteCache<{ blob: Blob; pages: number; pageCounts: number[] }>(8 * 1024 * 1024, 4));
  const [msg, setMsg] = useState("");
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const dragRef = useRef<{ id: number; startY: number; height: number; startIndex: number } | null>(null);

  // أثناء التجميع تنعرض الخطط بتسلسل دروسها (التاريخ ثم الحفظ)
  const ordered = selecting
    ? [...plans].sort((a, b) => (a.lessonDate || "9999").localeCompare(b.lessonDate || "9999") || a.id - b.id)
    : plans;
  const chosen = selected.map((id) => plans.find((x) => x.id === id)).filter((x): x is SavedPlan => !!x);
  // خطط الفصول الكاملة مجموعات باسم الفصل، بترتيب خططها داخل الفصل؛
  // البقية خطط مفردة كما كانت.
  const byDate = [...plans].sort((a, b) => (a.lessonDate || "9999").localeCompare(b.lessonDate || "9999") || a.id - b.id);
  const groupMap = new Map<string, SavedPlan[]>();
  for (const pl of plans) if (pl.data.batchId) {
    const k = `${pl.data.batchId}|${pl.grade}|${pl.chapter}|${pl.data.batchName ?? ""}`;
    groupMap.set(k, [...(groupMap.get(k) ?? []), pl]);
  }
  const groups = [...groupMap.entries()]
    .map(([id, list]) => ({ id, name: list[0]?.data.batchName ?? "فصل كامل", list: [...list].sort((a, b) => (a.data.batchIndex ?? 0) - (b.data.batchIndex ?? 0)) }))
    .sort((a, b) => Math.max(...b.list.map((x) => x.id)) - Math.max(...a.list.map((x) => x.id)));
  const singles = plans.filter((pl) => !pl.data.batchId);
  const toggle = (id: number) => setSelected((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));
  const move = (i: number, dir: -1 | 1) => setSelected((v) => {
    const j = i + dir;
    if (j < 0 || j >= v.length) return v;
    const next = [...v];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });
  const selectRange = () => {
    const idx = selected.map((id) => ordered.findIndex((x) => x.id === id)).filter((i) => i >= 0);
    if (idx.length < 2) return;
    setSelected(ordered.slice(Math.min(...idx), Math.max(...idx) + 1).map((x) => x.id));
  };

  // سحب بمقبض لمسي (pointer events، لا HTML5 drag اللي ما يشتغل باللمس):
  // الصف يتبدّل مكانه حيًّا وأرقام الصفحات تتحدث أثناء السحب نفسه،
  // وأزرار أعلى/أسفل باقية بديلًا دقيقًا.
  const dragStart = (e: React.PointerEvent<HTMLButtonElement>, id: number, index: number) => {
    const row = e.currentTarget.closest("li");
    const height = (row?.getBoundingClientRect().height ?? 56) + 6;
    dragRef.current = { id, startY: e.clientY, height, startIndex: index };
    setDragId(id);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* المقبض يشتغل دون التقاط أيضًا */ }
  };
  const dragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.preventDefault();
    setSelected((v) => {
      const cur = v.indexOf(d.id);
      if (cur < 0) return v;
      const want = Math.max(0, Math.min(v.length - 1, d.startIndex + Math.round((e.clientY - d.startY) / d.height)));
      if (want === cur) return v;
      const next = v.filter((x) => x !== d.id);
      next.splice(want, 0, d.id);
      return next;
    });
  };
  const dragEnd = () => { dragRef.current = null; setDragId(null); };

  const asPlans = (list: SavedPlan[]): Plan[] =>
    list.map((pl) => {
      const clean = purifiedSheetPlan({ grade: pl.grade, chapter: pl.chapter, date: pl.lessonDate, data: pl.data });
      return { id: pl.id, grade: pl.grade, chapter: pl.chapter, date: pl.lessonDate, data: clean.data };
    });
  // التجهيز المسبق: الملف ينبني بالخلفية من يكتمل التحديد (أو خططك
  // كلها من تفتح المكتبة، حتى 16 خطة)، فضغطة السحب أو تيليغرام تفتح
  // بطاقة الملف فورًا بدل ما تنتظر رسم عشر أوراق. الأوراق المرسومة
  // قبل تجي من ذاكرة planSheet، فتبديل التحديد ما يعيد رسم شي.
  // اقتراح «المحدد بس» (مراجعة Antigravity الثانية) ما انأخذ
  // بـv1.8.3: «سحب الكل» بضغطة فورية طلب raad نفسه، وخططه 14
  // دون سقف 16، فإلغاء تجهيز الكل يرجّع انتظار رسمها كلها عند
  // الضغطة. ذروة الذاكرة عولجت بتوازي ورقة وحدة على الجوال
  // وبفحص الملف بشرائح، والذواكر محدودة البايتات أصلًا.
  const prepTarget = chosen.length ? chosen : plans.length <= 16 ? byDate : [];
  const prepKey = useMemo(
    () => (prepTarget.length ? pdfKey(asPlans(prepTarget), header, fontId, fontSize) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(prepTarget.map((x) => x.id)), JSON.stringify(header), plans, fontId, fontSize],
  );
  useEffect(() => {
    if (!prepKey || !prepTarget.length) { setPrep(null); return; }
    const hit = readyRef.current.get(prepKey);
    if (hit) { setPrep(null); setReadyInfo({ key: prepKey, bytes: hit.blob.size, pages: hit.pages }); return; }
    let dead = false;
    const t = setTimeout(() => {
      const list = asPlans(prepTarget);
      setPrep({ label: chosen.length ? "دا أجهّز ملف المحدد بالخلفية…" : "دا أجهّز أوراقك بالخلفية…", done: 0, total: list.length, bytes: 0 });
      buildPdf(list, header, fontId, fontSize, (done, total, bytes) => {
        if (!dead) setPrep((v) => (v ? { ...v, done, total, bytes } : v));
      }).then((r) => {
        const kept = readyRef.current.set(prepKey, r, r.blob.size + prepKey.length * 2);
        if (!dead) { setPrep(null); setReadyInfo(kept ? { key: prepKey, bytes: r.blob.size, pages: r.pages } : null); }
      }).catch(() => { if (!dead) setPrep(null); });
    }, chosen.length ? 350 : 700);
    return () => { dead = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepKey]);

  const build = async (intent: Intent, list?: SavedPlan[], busyKey = "sel", nameHint?: string) => {
    if (busy) return;
    const t0 = performance.now();
    // لقطة ترتيب ثابتة لحظة التصدير، وعنصر مفقود يرفض التصدير
    // بدل ما يسقط صامتًا من الملف
    const snapshot = list ? [...list] : [...chosen];
    if (!snapshot.length) return;
    if (!list && snapshot.length !== selected.length) {
      setMsg("دمج الـ PDF ما بدأ: خطة مختارة ما موجودة بالمكتبة بعد (انحذفت على الأغلب). فضّي التحديد وحدّد الأوراق من جديد.");
      return;
    }
    setBusy(`${busyKey}:${intent}`); setMsg("");
    try {
      const list = asPlans(snapshot);
      const ready = readyRef.current.get(pdfKey(list, header, fontId, fontSize));
      if (!ready) setProgress({ label: `دا أجهّز ${sheetsLabel(snapshot.length)} بملف واحد…`, done: 0, total: snapshot.length, bytes: 0 });
      const { blob, pages, pageCounts } = ready ?? await buildPdf(list, header, fontId, fontSize,
        (done, total, bytes) => setProgress({ label: "دا أرسم الأوراق وأضغطها…", done, total, bytes }));
      const grades = [...new Set(snapshot.map((x) => x.grade))];
      const who = grades.length === 1 ? CURRICULUM[grades[0]!]!.label : "الأحياء";
      const dates = snapshot.map((x) => x.lessonDate).filter(Boolean).sort();
      const first = dates[0], last = dates[dates.length - 1];
      const span = first && last && first !== last ? `-${first}-إلى-${last}` : first ? `-${first}` : "";
      if (!ready) setProgress({ label: "دا أفحص الملف قبل ما أتيح مشاركته…", done: snapshot.length, total: snapshot.length, bytes: blob.size });
      const text = snapshot.map((pl, i) =>
        `===== الخطة ${i + 1} من ${snapshot.length} =====\n${planToText({ id: pl.id, grade: pl.grade, chapter: pl.chapter, date: pl.lessonDate, data: pl.data }, header.school)}`).join("\n\n");
      setFile(await readyFile(blob, nameHint ? `${nameHint} - ${pages} صفحات.pdf` : `خطط-${who}-${pages}-صفحات${span}.pdf`, intent, "pdf", text, pages,
        snapshot.map((x, i) => (pageCounts[i] ?? 1) > 1 ? `${x.title} (${pageCounts[i]} صفحات دون قص)` : x.title), t0));
      setProgress(null);
    } catch (e) {
      setProgress(null);
      const why = e instanceof Error ? e.message : "خطأ غير معروف";
      setMsg(`دمج الـ PDF ما اكتمل: ${why}. قلّل عدد الأوراق أو جرّب مرة ثانية؛ خططك بالمكتبة محفوظة مثل ما هي.`);
    } finally {
      setBusy("");
    }
  };

  const trashSection = trash.length > 0 && (
    <section aria-label="سلة المحذوفات" className="mt-5 rounded-[22px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Trash2 size={18} className="text-[var(--dim)]" />
        <p className="flex-1 text-[15px] font-bold">سلة المحذوفات ({trash.length})</p>
        <button type="button" onClick={onRestoreLast}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0b3b39] px-3 py-2 text-[13px] font-bold text-[#c6e265]">
          <RotateCcw size={15} /> استرجاع آخر حذف
        </button>
        {confirmEmpty ? (
          <span className="flex items-center gap-1.5 text-[13px]">
            <span>أفرغها نهائيًا؟</span>
            <button type="button" className="rounded-lg bg-red-700 px-3 py-2 font-bold text-white"
              onClick={() => { onEmptyTrash(); setConfirmEmpty(false); }}>اي، فرّغ</button>
            <button type="button" className={btn} onClick={() => setConfirmEmpty(false)}>لا</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmEmpty(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-700/40 px-3 py-2 text-[13px] font-bold text-red-700">
            <Trash2 size={15} /> إفراغ السلة
          </button>
        )}
      </div>
      <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
        المحذوف يبقى هنا بنجمته وبياناته لحد ما تسترجعه أو تحذفه حذفًا كاملًا نهائيًا.
      </p>
      <div className="mt-3 space-y-2">
        {trash.map(({ plan: pl, deletedAt }) => (
          <article key={pl.id} className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 opacity-90">
            <p className="font-bold">{pl.title}
              {pl.data.favorite && <Star size={14} className="ms-1.5 inline fill-[#e3a008] text-[#e3a008]" aria-label="مفضلة" />}
            </p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {CURRICULUM[pl.grade]?.label} · {pl.chapter}
              {pl.lessonDate ? ` · ${weekday(pl.lessonDate)} ${fmtDate(pl.lessonDate)}` : ""}
              {` · انحذفت ${fmtDate(deletedAt.slice(0, 10))}`}
            </p>
            {confirmForever === pl.id ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>حذف كامل نهائي ما يرجع؟</span>
                <button type="button" className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white"
                  onClick={() => { onDeleteForever(pl.id); setConfirmForever(null); }}>اي، احذف نهائيًا</button>
                <button type="button" className={btn} onClick={() => setConfirmForever(null)}>لا</button>
              </div>
            ) : (
              <span className="mt-2 flex gap-2">
                <button type="button" aria-label={`استرجاع خطة ${pl.title}`} onClick={() => onRestore(pl.id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#c6e265] px-3 py-1.5 text-[13px] font-bold text-[#0b3b39]">
                  <RotateCcw size={14} /> استرجاع
                </button>
                <button type="button" aria-label={`حذف كامل نهائي لخطة ${pl.title}`} onClick={() => setConfirmForever(pl.id)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-red-700/40 px-3 py-1.5 text-[13px] font-bold text-red-700">
                  <Trash2 size={14} /> حذف كامل
                </button>
              </span>
            )}
          </article>
        ))}
      </div>
    </section>
  );

  return (
    <section className="mt-4">
      {loading && <p className="py-8 text-center text-sm text-[var(--dim)]">دا أجيب خططك…</p>}
      {!loading && allPlans.length > 0 && (
        <div className="mb-3 flex items-center gap-2">
          <button type="button" aria-pressed={favOnly} onClick={() => { setFavOnly((v) => !v); setSelected([]); setSelecting(false); }}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold ${favOnly ? "bg-[#e3a008] text-white" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
            <Star size={16} className={favOnly ? "fill-white" : "text-[#e3a008]"} />
            المفضلة فقط ({favCount})
          </button>
          {favOnly && (
            <button type="button" onClick={() => { setFavOnly(false); setSelected([]); setSelecting(false); }} className="text-sm font-bold text-[var(--accent)] underline">
              عرض الكل ({allPlans.length})
            </button>
          )}
        </div>
      )}
      {!loading && allPlans.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-10 text-center">
          <FileText className="mx-auto text-[var(--dim)]" />
          <p className="mt-2 font-semibold">بعد ما عندك خطط محفوظة</p>
          <p className="mt-1 text-sm text-[var(--dim)]">ولّد أول خطة من تبويب «خطة جديدة» واحفظها، وتطلع لك هنا.</p>
        </div>
      )}
      {!loading && favOnly && plans.length === 0 && allPlans.length > 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-10 text-center">
          <Star className="mx-auto text-[#e3a008]" />
          <p className="mt-2 font-semibold">ما عندك خطط مفضلة بعد</p>
          <p className="mt-1 text-sm text-[var(--dim)]">اضغط نجمة أي خطة بالمكتبة حتى تطلع هنا.</p>
        </div>
      )}
      {plans.length > 0 && (
        <div className="mb-3 rounded-[22px] bg-[#0b3b39] p-4 text-white">
          <div className="flex items-center gap-3">
            <Layers size={20} className="shrink-0 text-[#c6e265]" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold">سحب عدة خطط بملف PDF واحد</p>
              <p className="text-[12px] leading-relaxed text-white/65">
                ورقتان أو عشر أو أكثر: حدّد اللي تريده واسحبه ملفًا واحدًا جاهزًا، أو اسحب خططك كلها بضغطة.
              </p>
            </div>
            {selecting && (
              <span role="status" className="shrink-0 rounded-full bg-[#c6e265] px-3 py-1.5 text-[13px] font-bold text-[#0b3b39]">
                المحدد: {chosen.length}
              </span>
            )}
          </div>
          {prep && !progress && <div className="mt-3"><PrepBar {...prep} /></div>}
          {!prep && !progress && readyInfo?.key === prepKey && prepKey && (
            <p role="status" className="mt-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#c6e265]">
              <Check size={14} /> {chosen.length ? "ملف المحدد مجهّز" : "أوراقك مجهّزة"} — {readyInfo.pages} {readyInfo.pages === 1 ? "صفحة" : "صفحات"} · {fmtSize(readyInfo.bytes)}، وضغطة السحب تطلعه فورًا.
            </p>
          )}
          {!selecting ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" aria-pressed={selecting}
                onClick={() => { setSelecting(true); setSelected([]); setMsg(""); }}
                className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-[#c6e265] px-3 py-3 text-[15px] font-bold text-[#0b3b39]">
                <Check size={18} /> تحديد عدة خطط
              </button>
              <button type="button" disabled={!!busy} onClick={() => void build("save", byDate, "all")}
                className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-xl bg-white/15 px-3 py-3 text-[14px] font-bold text-white disabled:opacity-40">
                {busy === "all:save" ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}
                سحب الكل PDF واحد ({plans.length})
              </button>
              {progress && <div className="col-span-2"><PrepBar {...progress} /></div>}
            </div>
          ) : (
            <button type="button" onClick={() => { setSelecting(false); setSelected([]); setMsg(""); }}
              className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/30 px-3 py-2.5 text-sm font-bold text-white">
              <X size={16} /> إلغاء التحديد والرجوع لخططي
            </button>
          )}
          {selecting && (
            <div className="mt-3">
              <p className="text-[13px] text-white/75">
                {chosen.length
                  ? `المحدد: ${chosen.length} من ${plans.length} — رقم كل ورقة هو ترتيب صفحتها بالملف. اسحب المقبض لتبديل الترتيب، أو استعمل الأسهم.`
                  : "المحدد: 0 — علّم الخطط اللي تريدها من القائمة جوّه، أو اضغط «حدّد الكل»."}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                <button type="button" onClick={() => setSelected(ordered.map((x) => x.id))}
                  className="rounded-full bg-[#c6e265] px-3.5 py-2 font-bold text-[#0b3b39]">حدّد الكل ({plans.length})</button>
                <button type="button" disabled={chosen.length < 2} onClick={selectRange}
                  className="rounded-full border border-white/25 px-3 py-2 font-semibold disabled:opacity-35">حدّد كل المتسلسلة بينها</button>
                <button type="button" disabled={!chosen.length} onClick={() => setSelected([])}
                  className="rounded-full border border-white/25 px-3 py-2 font-semibold disabled:opacity-35">فضّي التحديد</button>
              </div>
              {chosen.length > 0 && (
                <ol className="mt-3 space-y-1.5">
                  {chosen.map((pl, i) => (
                    <li key={pl.id} data-page={i + 1}
                      className={`flex items-center gap-1.5 rounded-xl px-2 py-2 ${dragId === pl.id ? "bg-[#c6e265]/25 outline outline-1 outline-[#c6e265]" : "bg-white/8"}`}>
                      <button type="button" aria-label={`اسحب لترتيب صفحة ${pl.title}، الصفحة ${i + 1}`}
                        title="اسحب للترتيب"
                        onPointerDown={(e) => dragStart(e, pl.id, i)}
                        onPointerMove={dragMove}
                        onPointerUp={dragEnd}
                        onPointerCancel={dragEnd}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp") { e.preventDefault(); move(i, -1); }
                          if (e.key === "ArrowDown") { e.preventDefault(); move(i, 1); }
                        }}
                        className="shrink-0 touch-none cursor-grab rounded-lg bg-white/10 px-1.5 py-2.5 text-[#c6e265] active:cursor-grabbing">
                        <GripVertical size={17} />
                      </button>
                      <span aria-label={`الصفحة ${i + 1}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#c6e265] text-xs font-bold text-[#0b3b39]">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold leading-snug">{pl.title}</span>
                        <span className="block text-[11px] text-white/60">{CURRICULUM[pl.grade]?.label}{pl.lessonDate ? ` · ${weekday(pl.lessonDate)} ${fmtDate(pl.lessonDate)}` : ""}</span>
                      </span>
                      <button type="button" aria-label={`قدّم صفحة ${pl.title}`} disabled={i === 0} onClick={() => move(i, -1)}
                        className="rounded-lg bg-white/10 p-2 disabled:opacity-30"><ArrowUp size={15} /></button>
                      <button type="button" aria-label={`أخّر صفحة ${pl.title}`} disabled={i === chosen.length - 1} onClick={() => move(i, 1)}
                        className="rounded-lg bg-white/10 p-2 disabled:opacity-30"><ArrowDown size={15} /></button>
                      <button type="button" aria-label={`شيل ${pl.title} من الملف`} onClick={() => toggle(pl.id)}
                        className="rounded-lg bg-white/10 p-2"><X size={15} /></button>
                    </li>
                  ))}
                </ol>
              )}
              {progress && <div className="mt-2.5"><PrepBar {...progress} /></div>}
              {msg && <p role="status" className="mt-2.5 text-sm leading-relaxed">{msg}</p>}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" disabled={!chosen.length || !!busy} onClick={() => void build("save")}
                  className="col-span-2 inline-flex min-h-[60px] items-center justify-center gap-2 rounded-xl bg-[#c6e265] px-3 py-3 text-[16px] font-bold text-[#0b3b39] disabled:opacity-35">
                  {busy === "sel:save" ? <Loader2 size={17} className="animate-spin" /> : <FileText size={17} />}
                  {chosen.length ? `سحب PDF واحد (${sheetsLabel(chosen.length)})` : "حدّد الأوراق أولًا"}
                </button>
                <button type="button" disabled={!chosen.length || !!busy} onClick={() => void build("whatsapp")}
                  className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#128c4a] px-3 py-3 text-sm font-bold text-white disabled:opacity-35">
                  {busy === "sel:whatsapp" ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />} واتساب
                </button>
                <button type="button" disabled={!chosen.length || !!busy} onClick={() => void build("telegram")}
                  className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#1d7fb8] px-3 py-3 text-sm font-bold text-white disabled:opacity-35">
                  {busy === "sel:telegram" ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} تيليغرام
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {(() => {
        const card = (pl: SavedPlan) => {
          const order = selected.indexOf(pl.id);
          return (
            <article key={pl.id} className={`rounded-2xl border bg-[var(--surface)] p-3.5 ${order >= 0 ? "border-[#8fb84a] bg-[#c6e265]/12" : "border-[var(--border)]"}`}>
              <div className="flex items-start gap-2.5">
                {selecting && (
                  <label className="flex shrink-0 cursor-pointer flex-col items-center gap-1 pt-0.5">
                    <input type="checkbox" checked={order >= 0} onChange={() => toggle(pl.id)}
                      aria-label={`ضمّن خطة ${pl.title} بالملف المجموع`} className="h-6 w-6 accent-[#0b3b39]" />
                    {order >= 0 && <span className="rounded-full bg-[#0b3b39] px-2 py-0.5 text-[11px] font-bold text-[#c6e265]">صفحة {order + 1}</span>}
                  </label>
                )}
                <button type="button"
                  aria-label={pl.data.favorite ? `إزالة خطة ${pl.title} من المفضلة` : `إضافة خطة ${pl.title} للمفضلة`}
                  aria-pressed={!!pl.data.favorite}
                  title={pl.data.favorite ? "مفضلة — اضغط للإزالة" : "أضفها للمفضلة"}
                  onClick={() => onToggleFavorite(pl.id)}
                  className="shrink-0 rounded-full p-2">
                  <Star size={20} className={pl.data.favorite ? "fill-[#e3a008] text-[#e3a008]" : "text-[var(--dim)]"} />
                </button>
                <button type="button" className="min-w-0 flex-1 text-right"
                  onClick={() => (selecting ? toggle(pl.id) : onOpen(pl))}>
                  <span className="block font-bold">{pl.title}
                    {pl.data.draft && <span className="ms-2 rounded-full bg-[#7a1f1f]/12 px-2 py-0.5 text-[11px] font-bold text-[#7a1f1f]">مسودة</span>}
                  </span>
                  <span className="mt-0.5 block text-sm text-[var(--dim)]">
                    {CURRICULUM[pl.grade]?.label} · {pl.chapter} · {pl.data.topics.length} مواضيع
                    {pl.lessonDate ? ` · ${weekday(pl.lessonDate)} ${fmtDate(pl.lessonDate)}` : ""}
                  </span>
                </button>
              </div>
              {!selecting && (confirmDelete === pl.id ? (
                <div className="mt-2 flex items-center gap-2 text-sm">
                  <span>أحذفها؟ تروح لسلة المحذوفات وتكدر تسترجعها.</span>
                  <button type="button" className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white" onClick={() => { onDelete(pl.id); setConfirmDelete(null); }}>اي، احذف</button>
                  <button type="button" className={btn} onClick={() => setConfirmDelete(null)}>لا</button>
                </div>
              ) : (
                <span className="mt-1.5 flex gap-3">
                  <button type="button" aria-label={`نسخ خطة ${pl.title}`} onClick={() => onCopy(pl)}
                    className="inline-flex items-center gap-1 text-xs text-[var(--dim)]"><FileText size={13} /> نسخ</button>
                  <button type="button" aria-label={`حذف خطة ${pl.title}`} onClick={() => setConfirmDelete(pl.id)}
                    className="inline-flex items-center gap-1 text-xs text-[var(--dim)]"><Trash2 size={13} /> حذف</button>
                </span>
              ))}
            </article>
          );
        };
        if (selecting) return <div className="space-y-2">{ordered.map(card)}</div>;
        return (
          <div className="space-y-3">
            {groups.map((g) => {
              const open = openGroups.includes(g.id);
              const dates = g.list.map((x) => x.lessonDate).filter(Boolean);
              return (
                <section key={g.id} aria-label={`مجموعة ${g.name}`} className="overflow-hidden rounded-[22px] border border-[#8fb84a]/60 bg-[var(--surface)]">
                  <div className="bg-[#0b3b39] px-4 py-3.5 text-white">
                    <div className="flex items-start gap-2.5">
                      <Layers size={19} className="mt-0.5 shrink-0 text-[#c6e265]" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold leading-snug">{g.name}</span>
                        <span className="mt-0.5 block text-[12px] text-white/65">
                          {CURRICULUM[g.list[0]?.grade ?? 3]?.label} · {plansLabel(g.list.length)} {g.name.startsWith("خطة أسبوع") ? "بترتيب أيام الأسبوع" : "بترتيب الفصل"}
                          {dates.length ? ` · ${fmtDate(dates[0]!)} إلى ${fmtDate(dates[dates.length - 1]!)}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full bg-[#c6e265] px-2.5 py-1 text-[12px] font-bold text-[#0b3b39]">{g.list.length}</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => onPreviewGroup(g.name, g.list)}
                        className="col-span-2 inline-flex min-h-[54px] items-center justify-center gap-1.5 rounded-xl bg-[#c6e265] px-2 py-2.5 text-[15px] font-bold text-[#0b3b39]">
                        <Eye size={17} /> معاينة {g.name.startsWith("خطة أسبوع") ? "خطط الأسبوع" : "خطط الفصل"} ({g.list.length}) — ورقة ورقة قبل الطباعة
                      </button>
                      <button type="button" disabled={!!busy} onClick={() => void build("save", g.list, g.id, `خطة ${g.name}`)}
                        className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-white px-2 py-2.5 text-sm font-bold text-[#0b3b39] disabled:opacity-40">
                        {busy === `${g.id}:save` ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                        سحب PDF {g.name.startsWith("خطة أسبوع") ? "الأسبوع" : "الفصل"} ({g.list.length})
                      </button>
                      <button type="button" aria-expanded={open}
                        onClick={() => setOpenGroups((v) => (v.includes(g.id) ? v.filter((x) => x !== g.id) : [...v, g.id]))}
                        className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-white/15 px-2 py-2.5 text-sm font-bold text-white">
                        {open ? "طيّ الخطط" : "عرض الخطط وتعديلها"} <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>
                    </div>
                  </div>
                  {open && <div className="space-y-2 p-2.5">{g.list.map(card)}</div>}
                </section>
              );
            })}
            {singles.length > 0 && (
              <div className="space-y-2">
                {groups.length > 0 && <p className="px-1 pt-1 text-sm font-bold text-[var(--dim)]">خطط مفردة</p>}
                {singles.map(card)}
              </div>
            )}
          </div>
        );
      })()}
      {trashSection}
      {msg && !file && (
        <div role="alert" className="no-print fixed inset-x-3 bottom-safe-offset-3 z-40 mx-auto flex max-w-xl items-start gap-2 rounded-2xl bg-[#7a1f1f] px-4 py-3 text-sm font-medium leading-relaxed text-white shadow-[0_12px_32px_-10px_rgba(0,0,0,0.5)]">
          <X size={17} className="mt-0.5 shrink-0" />
          <span className="flex-1">{msg}</span>
          <button type="button" aria-label="إغلاق الرسالة" onClick={() => setMsg("")} className="p-1 text-white/70"><X size={16} /></button>
        </div>
      )}
      {file && <FileBar file={file} onClose={() => setFile(null)}
        onDelivered={() => { readyRef.current.clear(); setReadyInfo(null); }} />}
    </section>
  );
}

/**
 * عارض قراءة الخطة السنوية: الورقة كاملة قائمة بدقة عالية، قرص
 * بإصبعين للتكبير والتصغير، سحب داخل الصفحة المكبّرة، ونقرة مزدوجة.
 * العارض يُحمَّل عند الحاجة فقط (pdfLite.ts) ويرسم صفحة وحدة كل مرة
 * بعرض 1600 بكسل فتبقى الحروف حادة عند التكبير. الحركة أثناء القرص
 * والسحب تروح لتحويل العنصر مباشرة دون حالة React، فما تنعاد رسمة
 * الواجهة مع كل حركة إصبع — هذا كان تقطيع التكبير. الصفحة الحالية
 * محفوظة لكل ملف.
 */
function ZoomPdf({ src, name, fileId }: { src: string; name: string; fileId: number }) {
  const LAYOUT_W = 1000;
  const viewRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const docRef = useRef<PdfDoc | null>(null);
  const [viewW, setViewW] = useState(340);
  const [aspect, setAspect] = useState(1.414);
  const [page, setPage] = useState(() => Number(storeGet(`lkht-annual-page-${fileId}`) ?? 1) || 1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errMsg, setErrMsg] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const tr = useRef({ z: 1, x: 0, y: 0 });
  const dims = useRef({ w: 340, h: 481 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ kind: "pan" | "pinch"; sx: number; sy: number; tx: number; ty: number; z: number; dist: number; moved: boolean; at: number } | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const viewH = Math.round(viewW * aspect);
  dims.current = { w: viewW, h: viewH };

  const clamp = (z: number, x: number, y: number) => ({
    x: z <= 1 ? 0 : Math.min(0, Math.max(dims.current.w - dims.current.w * z, x)),
    y: z <= 1 ? 0 : Math.min(0, Math.max(dims.current.h - dims.current.h * z, y)),
  });
  /** يطبّق التحويل على العنصر مباشرة: سلسلة القرص كلها بلا إعادة رسم. */
  const apply = () => {
    const { z, x, y } = tr.current;
    const el = innerRef.current;
    if (el) el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${(dims.current.w / LAYOUT_W) * z})`;
    if (labelRef.current) labelRef.current.textContent = `${Math.round(z * 100)}%`;
    if (viewRef.current) viewRef.current.style.touchAction = z > 1 ? "none" : "pan-y";
  };
  const setTr = (z: number, x: number, y: number, commit = false) => {
    const nz = Math.min(6, Math.max(1, z));
    tr.current = { z: nz, ...clamp(nz, x, y) };
    apply();
    if (commit) setZoomed(nz > 1);
  };
  const fit = () => setTr(1, 0, 0, true);
  const zoomAt = (z: number, cx: number, cy: number) => {
    const c = tr.current;
    const nz = Math.min(6, Math.max(1, z));
    setTr(nz, cx - (cx - c.x) * (nz / c.z), cy - (cy - c.y) * (nz / c.z), true);
  };

  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const ro = new ResizeObserver(() => setViewW(v.clientWidth || 340));
    ro.observe(v);
    return () => ro.disconnect();
  }, []);
  // دوران الجهاز أو تبدّل نسبة الصفحة: التحويل يرجع لحدوده
  useEffect(() => { setTr(tr.current.z, tr.current.x, tr.current.y); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [viewW, viewH]);

  useEffect(() => {
    let dead = false;
    let task: { cancel: () => void } | null = null;
    setStatus((s) => (docRef.current ? s : "loading"));
    (async () => {
      try {
        if (!docRef.current) {
          const lib = await loadPdfJs();
          const doc = await lib.getDocument({ url: src }).promise;
          if (dead) { void doc.destroy(); return; }
          docRef.current = doc;
          setTotal(doc.numPages);
          if (page > doc.numPages) { setPage(1); return; }
        }
        const doc = docRef.current;
        const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
        if (dead) return;
        const base = pg.getViewport({ scale: 1 });
        setAspect(base.height / base.width);
        // صفحة وحدة بالذاكرة، بعرض 1600: حادة لقرص 300% وخفيفة على iOS
        const vp = pg.getViewport({ scale: 1600 / base.width });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const r = pg.render({ canvasContext: ctx, viewport: vp });
        task = r;
        await r.promise;
        if (dead) return;
        setStatus("ready");
        storeSet(`lkht-annual-page-${fileId}`, String(page));
      } catch (e) {
        if (dead || (e instanceof Error && /cancel/i.test(e.message))) return;
        setErrMsg("ما كدرت أفتح الملف هنا هسه. أعد المحاولة، أو افتحه بعارض النظام.");
        setStatus("error");
      }
    })();
    return () => { dead = true; task?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, page, attempt]);
  useEffect(() => () => { void docRef.current?.destroy().catch(() => undefined); docRef.current = null; }, [src]);

  const go = (n: number) => { if (n >= 1 && (!total || n <= total)) { fit(); setPage(n); } };
  const rel = (e: React.PointerEvent) => {
    const r = viewRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = rel(e);
    pointers.current.set(e.pointerId, p);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* يكمل دون التقاط */ }
    const c = tr.current;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = { kind: "pinch", sx: (a.x + b.x) / 2, sy: (a.y + b.y) / 2, tx: c.x, ty: c.y, z: c.z, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, moved: true, at: Date.now() };
    } else if (pointers.current.size === 1) {
      gesture.current = { kind: "pan", sx: p.x, sy: p.y, tx: c.x, ty: c.y, z: c.z, dist: 1, moved: false, at: Date.now() };
    }
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    const p = rel(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const nz = Math.min(6, Math.max(1, g.z * (dist / g.dist)));
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      setTr(nz, mx - (g.sx - g.tx) * (nz / g.z), my - (g.sy - g.ty) * (nz / g.z));
    } else if (g.kind === "pan") {
      if (Math.hypot(p.x - g.sx, p.y - g.sy) > 8) g.moved = true;
      if (tr.current.z > 1 && g.moved) setTr(tr.current.z, g.tx + p.x - g.sx, g.ty + p.y - g.sy);
    }
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const p = rel(e);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 1) {
      const [q] = [...pointers.current.values()] as [{ x: number; y: number }];
      const c = tr.current;
      gesture.current = { kind: "pan", sx: q.x, sy: q.y, tx: c.x, ty: c.y, z: c.z, dist: 1, moved: true, at: Date.now() };
      return;
    }
    if (pointers.current.size > 0) return;
    gesture.current = null;
    setZoomed(tr.current.z > 1);
    if (!g || g.kind !== "pan" || g.moved || Date.now() - g.at > 350) return;
    const last = lastTap.current;
    if (last && Date.now() - last.at < 380 && Math.hypot(p.x - last.x, p.y - last.y) < 48) {
      lastTap.current = null;
      if (tr.current.z > 1.05) fit(); else zoomAt(2.6, p.x, p.y);
    } else {
      lastTap.current = { at: Date.now(), x: p.x, y: p.y };
    }
  };

  const ctl = "inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#0b3b39] px-3 py-2.5 text-sm font-bold text-white active:opacity-80 disabled:opacity-30";
  return (
    <div className="mt-3">
      <div className="flex items-center gap-2" role="navigation" aria-label="تنقل صفحات الخطة السنوية">
        <button type="button" className={ctl} disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronRight size={17} /> السابقة
        </button>
        <span role="status" className="flex-1 text-center text-sm font-bold">
          {total ? `صفحة ${page} من ${total}` : "دا أفتح الملف…"}
        </span>
        <button type="button" className={ctl} disabled={!total || page >= total} onClick={() => go(page + 1)}>
          التالية <ChevronLeft size={17} />
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label="تكبير الصفحة" className={`${btn} flex-1`}
          onClick={() => zoomAt(tr.current.z * 1.5, viewW / 2, viewH / 2)}><ZoomIn size={16} /> تكبير</button>
        <span ref={labelRef} className="w-16 text-center text-sm font-bold" dir="ltr">100%</span>
        <button type="button" aria-label="تصغير الصفحة" className={`${btn} flex-1`} disabled={!zoomed}
          onClick={() => zoomAt(tr.current.z / 1.5, viewW / 2, viewH / 2)}><ZoomOut size={16} /> تصغير</button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label="إظهار الورقة كاملة" className={`${btn} flex-1`} disabled={!zoomed}
          onClick={fit}><Maximize size={15} /> الورقة كاملة</button>
        <a href={src} target="_blank" rel="noopener" aria-label="فتح الخطة السنوية بعارض النظام"
          className={`${btn} flex-1 no-underline`}><ExternalLink size={15} /> عارض النظام</a>
      </div>
      <p className="mt-1.5 text-center text-[12px] text-[var(--dim)]">
        قرّب إصبعيك وباعدهما فوق الورقة للتكبير، واسحب للتنقل بيها، ونقرة مزدوجة تكبّر وترجّع.
      </p>
      <div ref={viewRef} dir="ltr" role="img" aria-label={`الخطة السنوية ${name}، صفحة ${page}${total ? ` من ${total}` : ""}. قرص للتكبير وسحب للتنقل.`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        className="relative mt-2 w-full select-none overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-[0_10px_28px_-14px_rgba(0,0,0,0.35)]"
        style={{ height: viewH, touchAction: "pan-y" }}>
        <div ref={innerRef}
          style={{ position: "absolute", left: 0, top: 0, width: LAYOUT_W, transformOrigin: "0 0", willChange: "transform" }}>
          <canvas ref={canvasRef} style={{ display: "block", width: LAYOUT_W, height: "auto", background: "#fff" }} />
        </div>
        {status === "loading" && (
          <p dir="rtl" role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-white text-sm font-semibold text-[#0b3b39]">
            <Loader2 size={17} className="animate-spin" /> دا أفتح الخطة السنوية…
          </p>
        )}
        {status === "error" && (
          <div dir="rtl" role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white px-6 text-center">
            <p className="text-sm font-semibold text-[#7a1f1f]">{errMsg}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button type="button" className={btn} onClick={() => { docRef.current = null; setStatus("loading"); setAttempt((a) => a + 1); }}>
                <RefreshCw size={15} /> إعادة المحاولة
              </button>
              <a href={src} download={name} className={`${btnPrimary} no-underline`}>
                <Download size={15} /> فتح / حفظ الملف
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AnnualPanel({ files }: { files: { id: number; grade: number; name: string; url: string; contentType: string }[] }) {
  const qc = useQueryClient();
  // الصف اختيار صريح كل مرة (v1.8.1): ما في صف افتراضي من الشاشة،
  // واسم الملف تنبيه بس إن خالف الاختيار، ما يتجاوزه بصمت أبدًا.
  // قبلها كان الاسم يفوز وحده، فملف مسمى غلط ينرفع بصف ما اختاره raad.
  const [g, setG] = useState(0);
  const [pending, setPending] = useState<{ file: File; chosen: number; detected: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // القسم انفتح: العارض يتهيّأ بوقت الفراغ حتى «عرضها هنا» ما تنتظر
  useEffect(() => { if (files.some((f) => f.contentType === "application/pdf")) warmPdfJs(); }, [files]);
  const upload = useMutation({
    mutationFn: async ({ f, grade }: { f: File; grade: number }) => {
      const { dataBase64 } = await fileToBase64(f);
      return api.uploadAnnual({ grade, name: f.name, contentType: f.type || "application/pdf", dataBase64 });
    },
    onSuccess: (_r, v) => {
      setPending(null);
      setMsg(`انحفظ ملف الخطة السنوية لل${CURRICULUM[v.grade]!.label} هنا، يطلع لك بس من تفتح هذا القسم.`);
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: (err) =>
      setMsg(
        err instanceof Error && err.message
          ? err.message
          : "ما انرفع الملف. جرّب ملف PDF أصغر أو أعد المحاولة.",
      ),
  });
  const pickFile = (f: File) => {
    if (!g) { setMsg("اختر صف الملف أولًا، بعدها ارفعه."); return; }
    const detected = detectedAnnualGrade(f.name);
    if (detected && detected !== g) { setPending({ file: f, chosen: g, detected }); setMsg(""); return; }
    setPending(null);
    upload.mutate({ f, grade: g });
  };
  const fixGrade = useMutation({
    mutationFn: (v: { id: number; grade: number }) => api.setAnnualGrade(v),
    onSuccess: () => { setMsg("انصحّح صف الملف."); void qc.invalidateQueries({ queryKey: ["all"] }); },
    onError: () => setMsg("ما انصحّح الصف، جرّب مرة ثانية."),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteAnnual({ id }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["all"] }),
    onError: () => setMsg("ما انحذف الملف، جرّب مرة ثانية."),
  });
  return (
    <div className="border-t border-[var(--border)] px-4 py-3.5">
      {files.length === 0 && (
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          من تجهّز الخطة السنوية PDF ارفعها هنا مرة وحدة، وتبقى مطوية بهذا الزر؛ ترجع لها بس من تحتاجها.
        </p>
      )}
      <div className="space-y-2">
        {files.map((f) => (
          <div key={f.id} className="rounded-xl border border-[var(--border)] px-3 py-2.5">
            <div className="flex items-center gap-2">
              <FileText size={18} className="shrink-0 text-[var(--accent)]" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold leading-snug">{f.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
                  <span>{CURRICULUM[f.grade]?.label ?? ""} · محفوظة هنا</span>
                  {(() => {
                    const detected = detectedAnnualGrade(f.name);
                    return detected && detected !== f.grade ? (
                      <button type="button" disabled={fixGrade.isPending}
                        onClick={() => fixGrade.mutate({ id: f.id, grade: detected })}
                        className="rounded-full bg-[#7a1f1f] px-2.5 py-1 font-bold text-white">
                        الاسم يقول {detected === 6 ? "السادس" : "الثالث"} — صحّح الصف
                      </button>
                    ) : null;
                  })()}
                  <select value={f.grade} aria-label={`صف ملف ${f.name}`}
                    onChange={(e) => fixGrade.mutate({ id: f.id, grade: Number(e.target.value) })}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-xs font-semibold text-[var(--text)]">
                    <option value={3}>الثالث متوسط</option>
                    <option value={6}>السادس العلمي</option>
                  </select>
                </span>
              </span>
              {f.contentType === "application/pdf" ? (
                <button type="button" aria-expanded={openId === f.id}
                  onClick={() => setOpenId(openId === f.id ? null : f.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-[13px] font-semibold text-[var(--on-accent)]">
                  <Eye size={15} /> {openId === f.id ? "إغلاق" : "عرضها هنا"}
                </button>
              ) : (
                <a href={f.url} target="_blank" rel="noreferrer" className={btn}>فتح</a>
              )}
              <button type="button" aria-label={`حذف ${f.name}`} onClick={() => del.mutate(f.id)} className="p-2 text-[var(--dim)]"><Trash2 size={16} /></button>
            </div>
            {openId === f.id && f.contentType === "application/pdf" && (
              <ZoomPdf src={f.url} name={f.name} fileId={f.id} />
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <select value={g} onChange={(e) => { setG(Number(e.target.value)); setMsg(""); }} aria-label="صف الخطة السنوية" className={`${input} min-h-[48px] sm:w-auto`}>
          <option value={0} disabled>اختر صف الملف</option>
          <option value={3}>الثالث متوسط</option>
          <option value={6}>السادس العلمي</option>
        </select>
        <button type="button" className={`${btn} min-h-[48px] flex-1`} disabled={upload.isPending || !g}
          onClick={() => fileRef.current?.click()}>
          {upload.isPending ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          {g ? `ارفع PDF سنوية ${CURRICULUM[g]!.label}` : "اختر الصف أولًا"}
        </button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" aria-label="ملف الخطة السنوية"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) pickFile(f); e.target.value = ""; }} />
      </div>
      {pending && (
        <div role="alert" className="mt-3 rounded-xl bg-[#7a1f1f]/10 px-3.5 py-3 text-sm leading-relaxed">
          <p>
            انتبه: اخترت <b>{CURRICULUM[pending.chosen]!.label}</b>، بس اسم الملف
            «{pending.file.name}» يقول <b>{CURRICULUM[pending.detected]!.label}</b>.
            ما رفعت شيئًا بعد، واختيارك هو اللي ينكتب.
          </p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            <button type="button" disabled={upload.isPending} className={`${btnPrimary} min-h-[46px]`}
              onClick={() => upload.mutate({ f: pending.file, grade: pending.chosen })}>
              ارفعها لل{CURRICULUM[pending.chosen]!.label} مثل ما اخترت
            </button>
            <button type="button" disabled={upload.isPending} className={`${btn} min-h-[46px]`}
              onClick={() => { setG(pending.detected); upload.mutate({ f: pending.file, grade: pending.detected }); }}>
              غيّر لل{CURRICULUM[pending.detected]!.label} وارفع
            </button>
            <button type="button" disabled={upload.isPending} className={`${btn} min-h-[46px]`}
              onClick={() => setPending(null)}>
              إلغاء
            </button>
          </div>
        </div>
      )}
      {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
    </div>
  );
}

function PlanEditor({ plan, gen, mode, onMode: setMode, restoredNotice, initialScroll, onScrollConsumed, onChange, header, onHeader, headerState, fontId, onFont, fontSize, onFontSize, onBack, onNext, onRewrite, backLabel }: {
  plan: Plan; gen: GenState | null; mode: "edit" | "preview"; onMode: (m: "edit" | "preview") => void;
  restoredNotice: string; initialScroll: number; onScrollConsumed: () => void;
  onChange: React.Dispatch<React.SetStateAction<Plan | null>>;
  header: SheetHeader; onHeader: (h: SheetHeader) => void; headerState: string;
  fontId: FontId; onFont: (id: FontId) => void;
  fontSize: number; onFontSize: (v: number) => void;
  onBack: () => void; onNext: () => void; onRewrite: () => void; backLabel?: string;
}) {
  // ورقة مستعادة ترجع لموضع تمريرها، وورقة فُتحت هسه تبدأ من الأعلى.
  // التأخير البسيط لأن ورقة A4 تقيس عرضها بعد أول رسم.
  useEffect(() => {
    const y = initialScroll;
    if (y > 0) logEvent(`استعادة موضع التمرير ${y}`);
    onScrollConsumed();
    if (y > 0) applyScroll(y);
    const raf = requestAnimationFrame(() => { if (y > 0) applyScroll(y); });
    const t = setTimeout(() => applyScroll(y), y > 0 ? 120 : 0);
    const t2 = y > 0 ? setTimeout(() => applyScroll(y), 450) : 0;
    return () => { cancelAnimationFrame(raf); clearTimeout(t); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const writing = (gen?.pending.length ?? 0) > 0;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!writing || !gen) return;
    setElapsed(Math.round((Date.now() - gen.started) / 1000));
    const t = setInterval(() => setElapsed(Math.round((Date.now() - gen.started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [writing, gen?.started]);
  // خانات بعدها تنكتب: تنقفل بالتعديل حتى لا يمسح وصولها كتابة raad
  const pendingKeys = new Set<string>();
  for (const k of gen?.pending ?? []) {
    if (k === "head") ["title", "specialGoal", "objectives"].forEach((x) => pendingKeys.add(x));
    else if (k === "tail") pendingKeys.add("homework");
    else pendingKeys.add("presentation");
  }
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [regen, setRegen] = useState<string>("");
  useEffect(() => {
    if (!msg || /ما اكتمل|ما تجهّزت|محجوب|ما انعرضت/.test(msg)) return;
    const t = setTimeout(() => setMsg(""), 7000);
    return () => clearTimeout(t);
  }, [msg]);
  const [autoState, setAutoState] = useState("");
  const [showRestored, setShowRestored] = useState(true);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveSeq = useRef(0);
  const firstRender = useRef(true);
  /**
   * تقديم مؤشر الفصل عند أول حفظ مكتمل بس (v1.8.1). قبلها حفظ
   * المسودة أثناء الكتابة كان يقدّم المؤشر ويمسح queueStart،
   * فلو انقفل البرنامج أو ما اكتملت الخطة، المواضيع تنحسب مغطاة
   * وهي ما انكتبت أصلًا. هسه المسودة ما تمس المؤشر، وأول حفظ
   * مكتمل — بضغطة raad أو بالحفظ التلقائي لحظة اكتمال الأقسام —
   * يقدّمه مرة وحدة: محروسًا بحد مواضيع الفصل وبوضع advance اللي
   * ما يرجّعه لورا، ورد الخادم ينفحص قبل أي رسالة نجاح. الفشل
   * يبقي queueStart بمكانه، فالحفظ التالي يعيد المؤشر وحده.
   * يرجع سبب الفشل، أو null عند النجاح.
   */
  const pointerRunRef = useRef<Promise<string | null> | null>(null);
  const advanceQueuePointer = (): Promise<string | null> => {
    if (plan.queueStart === undefined) return Promise.resolve(null);
    if (pointerRunRef.current) return pointerRunRef.current;
    const start = plan.queueStart;
    const topics = plan.data.topics;
    const rawTarget = start + topics.length;
    const curriculumLen = CURRICULUM[plan.grade]?.chapters.find((c) => c.name === plan.chapter)?.topics.length ?? 0;
    const maxIndex = plan.queueMax ?? Math.max(curriculumLen, rawTarget);
    const target = Math.max(0, Math.min(rawTarget, maxIndex));
    const lastTopicId = target > 0
      ? topicIdAt(plan.grade, plan.chapter, target - 1, topics[target - start - 1])
      : null;
    pointerRunRef.current = (async () => {
      try {
        const out = await retryQuiet(() => api.setPointer({
          grade: plan.grade, chapter: plan.chapter, nextIndex: target,
          lastTopicId, maxIndex, mode: "advance",
        }), 3);
        if (!out.ok || out.nextIndex < target || (out.nextIndex === target && out.lastTopicId !== lastTopicId))
          throw new Error(`المؤشر المخزّن (${out.nextIndex}) ما طابق المطلوب (${target})`);
        onChange((prev) => (prev ? { ...prev, queueStart: undefined, queueMax: undefined } : prev));
        logEvent(`تقدّم مؤشر الفصل إلى ${out.nextIndex} عند أول حفظ مكتمل`);
        return null;
      } catch (e) {
        const why = failureReason(e);
        logEvent(`تقديم مؤشر الفصل فشل (${why})`);
        return why;
      } finally {
        pointerRunRef.current = null;
      }
    })();
    return pointerRunRef.current;
  };
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (!plan.id) return;
    setAutoState("تعديلات غير محفوظة…");
    const t = setTimeout(() => {
      setAutoState("دا أحفظ تلقائيًا…");
      const seq = ++saveSeq.current;
      api.savePlan({ id: plan.id, grade: plan.grade, chapter: plan.chapter, lessonDate: plan.date, data: { ...plan.data, draft: writing } })
        .then(async () => {
          if (saveSeq.current !== seq) return;
          // الأقسام اكتملت بعد حفظ مسودة: هذا أول حفظ مكتمل،
          // فالمؤشر يتقدم هسه، لا عند المسودة ولا يبقى واقفًا
          if (!writing && plan.queueStart !== undefined) {
            const why = await advanceQueuePointer();
            if (why) {
              setAutoState("انحفظت الخطة، بس مؤشر الفصل ما تقدّم");
              setMsg(`انحفظت الخطة كاملة بالمكتبة، بس مؤشر مواضيع الفصل ما تقدّم: ${why}. اضغط «حفظ» حتى ينعاد المؤشر وحده؛ خطتك محفوظة وما تضيع.`);
              void qc.invalidateQueries({ queryKey: ["all"] });
              return;
            }
          }
          if (saveSeq.current !== seq) return;
          setSaveFailed(false); setAutoState(`انحفظ تلقائيًا ${new Date().toLocaleTimeString("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit" })}`); void qc.invalidateQueries({ queryKey: ["all"] });
        })
        .catch(() => { if (saveSeq.current !== seq) return; setSaveFailed(true); logEvent("حفظ تلقائي فشل"); setAutoState("حفظ المكتبة التلقائي ما اكتمل؛ اضغط حفظ"); setMsg("حفظ المكتبة: الحفظ التلقائي ما اكتمل. نصوصك باقية بالورقة ومحفوظة على جهازك، اضغط «إعادة محاولة الحفظ»."); });
    }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(plan.data), plan.date]);
  // الورقة النهائية نفسها: تُرسم بدوال مولّد الأسئلة مع كل تغيير
  // (بمهلة قصيرة حتى لا تُرسم مع كل حرف)، وتنعرض هنا وبالمعاينة
  // وتدخل الملف صورًا واحدة، فلا فرق بين ما يُشاف وما يُطبع.
  const [rendered, setRendered] = useState<RenderedPlan | null>(null);
  const [renderError, setRenderError] = useState("");
  const [printOpen, setPrintOpen] = useState(false);
  const renderedRef = useRef<RenderedPlan | null>(null);
  const currentKey = planKey(plan, header, fontId, fontSize);
  useEffect(() => {
    let dead = false;
    const t = setTimeout(() => {
      renderPlanPages(plan, true, header, fontId, fontSize).then((r) => {
        if (dead) { releaseRendered(r); return; }
        releaseRendered(renderedRef.current);
        renderedRef.current = r;
        setRendered(r);
        setRenderError("");
      }).catch((e: unknown) => {
        if (!dead) setRenderError(e instanceof Error ? e.message : "ما كدرت أرسم الورقة");
      });
    }, 160);
    return () => { dead = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);
  useEffect(() => () => releaseRendered(renderedRef.current), []);
  // ملف PDF ينبني بالخلفية من تستقر الورقة، فضغطة تيليغرام أو واتساب
  // تفتح بطاقة الملف فورًا. أي تعديل يغيّر المفتاح فيبطل التجهيز وحده.
  const readyPdfRef = useRef<{ key: string; blob: Blob; pages: number } | null>(null);
  useEffect(() => {
    if (!rendered || rendered.key !== currentKey || writing) return;
    let dead = false;
    const t = setTimeout(() => {
      pdfFromRendered([rendered])
        .then((r) => { if (!dead) readyPdfRef.current = { key: rendered.key, ...r }; })
        .catch(() => undefined);
    }, 350);
    return () => { dead = true; clearTimeout(t); };
  }, [rendered, currentKey, writing]);
  const ensureRendered = async (): Promise<RenderedPlan> => {
    if (renderedRef.current?.key === planKey(plan, header, fontId, fontSize)) return renderedRef.current;
    const r = await renderPlanPages(plan, true, header, fontId, fontSize);
    releaseRendered(renderedRef.current);
    renderedRef.current = r;
    setRendered(r);
    setRenderError("");
    return r;
  };
  const printIssues: PlanIssue[] = [
    ...(writing ? [{
      id: "writing", severity: "warning" as const, title: "أقسام بعدها تنكتب",
      detail: "المعاينة على اللي وصل هسه. انتظر اكتمال الكتابة حتى تحكم على الورقة النهائية.",
    }] : []),
    ...(rendered?.key === currentKey ? rendered.issues : []),
  ];
  const d = plan.data;
  // تحديث وظيفي دائمًا: قسم يوصل أو تعديل يصير أثناء طلب جارٍ
  // ما يرجع لنسخة قديمة من الخطة ويمسح اللي وصل
  // أي كتابة للتقويم من هنا — تعديل يدوي أو تبديل مجموعة أو
  // سؤال — تضبط علامة البوابة لفصل الخطة ومواضيعها (v1.13.0)،
  // فما ينمسح تعديل raad اليدوي عند إعادة الفتح
  const set = (patch: Partial<PlanData>) =>
    onChange((prev) => (prev ? {
      ...prev,
      data: {
        ...prev.data, ...patch,
        ...(patch.evaluation !== undefined && patch.evalGate === undefined
          ? { evalGate: evalGateKey(prev.grade, prev.chapter, prev.data.topics) } : {}),
      },
    } : prev));
  const evalInfo = useMemo(
    () => buildEvaluation(plan.grade, plan.chapter, d.topics, d.evalVariant ?? 0),
    [plan.grade, plan.chapter, d.topics, d.evalVariant],
  );
  const evalNote = evalShortNote(plan.chapter, evalLines(d.evaluation).length,
    evalInfo.matchedCount, (d.blankOk ?? []).includes("evaluation"));

  const save = useMutation({
    // لقطة ثابتة لحظة الضغطة، موسومة مسودة إن كانت الأقسام لم تكتمل.
    // ما في رسالة نجاح إلا بعد ما يأكد الخادم الكتابة.
    mutationFn: () => { saveSeq.current += 1; return api.savePlan({ id: plan.id, grade: plan.grade, chapter: plan.chapter, lessonDate: plan.date, data: { ...d, draft: writing } }); },
    onSuccess: async (r) => {
      setSaveFailed(false); logEvent(writing ? "حفظ أثناء الكتابة (مسودة) تم" : "حفظ بالمكتبة تم");
      // queueStart يبقى حتى ينجح المؤشر فعلًا: مسحه هنا كان يخلي
      // فشل المؤشر أو المسودة ينهيان التسلسل بلا ما يتقدم
      onChange((prev) => (prev ? { ...prev, id: r.id, sample: false } : prev));
      if (writing) {
        setMsg(plan.queueStart !== undefined
          ? "انحفظ اللي وصل كمسودة بالمكتبة، وأنت باقٍ على الورقة. مؤشر الفصل بعد ما تقدّم؛ يتقدم وحده من تكتمل الأقسام وتنحفظ الخطة كاملة."
          : "انحفظ اللي وصل كمسودة بالمكتبة، وأنت باقٍ على الورقة؛ الأقسام الباقية تكمل وتنحفظ ويّاها.");
      } else if (plan.queueStart !== undefined) {
        const why = await advanceQueuePointer();
        setMsg(why
          ? `انحفظت الخطة بالمكتبة، بس مؤشر مواضيع الفصل ما تقدّم: ${why}. اضغط «حفظ» مرة ثانية حتى ينعاد المؤشر وحده؛ خطتك محفوظة وما تنعاد ولا تضيع.`
          : "انحفظت الخطة، وتقدّم مؤشر الفصل بعدد مواضيعها؛ الخطة التالية تكمل من حيث انتهيت.");
      } else {
        setMsg("انحفظت الخطة. تلقاها بتبويب «خططي».");
      }
      void qc.invalidateQueries({ queryKey: ["all"] });
    },
    onError: (e) => { setSaveFailed(true); logEvent("حفظ بالمكتبة فشل"); setMsg(`حفظ المكتبة ما اكتمل: ${e instanceof Error ? e.message : "خطأ غير معروف"}. نصوصك باقية مثل ما هي ومحفوظة على جهازك.`); },
  });

  // الخروج السريع لحظة اكتمال الأقسام، قبل مهلة الحفظ التلقائي،
  // كان بيضيّع أول حفظ مكتمل فيبقى المؤشر واقفًا وخطة اليوم التالية
  // تعيد نفس المواضيع. هسه الرجوع و«الخطة التالية» يحفظان المكتمل
  // ويقدّمان المؤشر أولًا إن كانت الخطة محفوظة مسودةً من قبل؛ الخطة
  // اللي ما انحفظت أصلًا ما تحرك شيئًا، مثل ما كان دائمًا.
  const [leaving, setLeaving] = useState(false);
  const leaveAfterFlush = async (action: () => void) => {
    if (writing || !plan.id || plan.queueStart === undefined) { action(); return; }
    setLeaving(true);
    try {
      saveSeq.current += 1;
      await retryQuiet(() => api.savePlan({
        id: plan.id, grade: plan.grade, chapter: plan.chapter, lessonDate: plan.date,
        data: { ...plan.data, draft: false },
      }), 3);
      const why = await advanceQueuePointer();
      if (why) {
        setMsg(`انحفظت الخطة كاملة، بس مؤشر مواضيع الفصل ما تقدّم: ${why}. بقيت على الورقة حتى لا يضيع التسلسل؛ اضغط «حفظ» حتى ينعاد المؤشر وحده.`);
        setLeaving(false);
        return;
      }
      void qc.invalidateQueries({ queryKey: ["all"] });
      action();
    } catch (e) {
      setMsg(`حفظ الخطة المكتملة ما اكتمل: ${failureReason(e)}. بقيت على الورقة ونصوصك محفوظة على جهازك؛ اضغط «حفظ» وجرّب مرة ثانية.`);
      setLeaving(false);
    }
  };

  const regenerate = useMutation({
    // التقويم برا إعادة الصياغة بالذكاء (v1.10.0): بدائله وزارية من البنك
    mutationFn: (section: Exclude<SectionKey, "evaluation">) => {
      setRegen(section);
      return aiSection(() => api.regenerateSection({
        grade: plan.grade, chapter: plan.chapter, topics: d.topics, lessonType: d.lessonType, section,
        current: (section === "objectives" ? d.objectives.join("\n") : String(d[section] ?? "")).slice(0, 8000),
      }), { attempts: 1, hedge: false, timeoutMs: 15_000 }).then((r) => ({ section, ...r }));
    },
    onSuccess: ({ section, text, objectives }) => {
      if (section === "objectives" && objectives.length) set({ objectives: objectives.slice(0, 6) });
      else set({ [section]: text } as Partial<PlanData>);
      setRegen("");
    },
    onError: () => { setRegen(""); setMsg("ما كدرت أعيد صياغة هذا القسم هسه، جرّب مرة ثانية."); },
  });

  const exportFile = async (kind: "pdf" | "png", intent: Intent = "save") => {
    const path = kind === "png" ? "الصورة" : intent === "whatsapp" ? "PDF للمشاركة لواتساب" : intent === "telegram" ? "PDF للمشاركة لتيليغرام" : "الـ PDF";
    const t0 = performance.now();
    setBusy(intent === "save" ? kind : intent); setMsg("");
    try {
      const r = await ensureRendered();
      const name = `خطة-${CURRICULUM[plan.grade]!.label}-${d.title || plan.chapter}`.replace(/[\\/:*?"<>|]/g, " ").slice(0, 80);
      if (kind === "png") {
        setFile(await readyFile(await pngFromRendered(r), `${name}.png`, intent, "png", planToText(plan, header.school), undefined, undefined, t0));
      } else {
        const ready = readyPdfRef.current?.key === r.key ? readyPdfRef.current : null;
        const { blob, pages } = ready ?? await pdfFromRendered([r]);
        setFile(await readyFile(blob, `${name}.pdf`, intent, "pdf", planToText(plan, header.school), pages, undefined, t0));
      }
    } catch (e) {
      const why = e instanceof Error ? e.message : "خطأ غير معروف";
      setMsg(kind === "png"
        ? `الصورة ما تجهّزت: ${why}. جرّب مرة ثانية، أو سوّي PDF بدلها.`
        : `${path} ما اكتمل: ${why}. جرّب مرة ثانية؛ الخطة نفسها ما انمسّت.`);
    }
    setBusy("");
  };

  // بدائل كل مرحلة بالخطة (v1.10.0، طلب raad): أكثر من سؤال
  // تقويم وأكثر من شرح وأكثر من مقدمة بمنطوق وسياق آخر، يختار
  // البديل فينحفظ ويظهر بالمعاينة والطباعة وPDF مثل أي تعديل
  const [altOpen, setAltOpen] = useState<SectionKey | null>(null);
  const [altText, setAltText] = useState("");
  const [altBusy, setAltBusy] = useState(false);
  const [altCount, setAltCount] = useState(0);
  const aiAlternative = async (section: Exclude<SectionKey, "evaluation">) => {
    setAltBusy(true); setAltText("");
    try {
      const r = await aiSection(() => api.regenerateSection({
        grade: plan.grade, chapter: plan.chapter, topics: d.topics, lessonType: d.lessonType, section,
        current: String(d[section] ?? "").slice(0, 8000),
      }), { attempts: 3, timeoutMs: 135_000 });
      setAltText(r.text);
    } catch {
      setMsg("البديل بالذكاء ما وصل هسه. جرّب البديل الفوري أو أعد المحاولة بعد شوية.");
    }
    setAltBusy(false);
  };
  const altPreview = (apply: (text: string) => void) => altText ? (
    <div className="mt-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--surface)] px-3 py-2.5">
      <p className="text-[12px] font-bold text-[var(--dim)]">البديل المقترح — قارنه بالحالي قبل الاعتماد:</p>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{altText}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={`${btnPrimary} min-h-[44px]`}
          onClick={() => { apply(altText); setAltText(""); setMsg("اناعتمد البديل وانحفظ ويّا الخطة."); }}>
          <Check size={15} /> اعتماد هذا البديل
        </button>
        <button type="button" className={`${btn} min-h-[44px]`} onClick={() => setAltText("")}>إلغاء</button>
      </div>
    </div>
  ) : null;
  const altPanel = (key: SectionKey) => {
    if (altOpen !== key) return null;
    const box = "mt-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3";
    if (key === "evaluation") {
      const variant = d.evalVariant ?? 0;
      const info = buildEvaluation(plan.grade, plan.chapter, d.topics, variant);
      const lines = d.evaluation.split("\n").map((x) => x.trim()).filter(Boolean);
      const applySet = (v: number) => {
        set({ evalVariant: v, evaluation: buildEvaluation(plan.grade, plan.chapter, d.topics, v).text });
        setMsg("تبدّلت مجموعة التقويم بمجموعة وزارية أخرى من بنكك، وانحفظت ويّا الخطة.");
      };
      return (
        <div className={box} role="group" aria-label="بدائل أسئلة التقويم الوزارية">
          <p className="text-[13px] leading-relaxed">
            <b>أسئلة وزارية حقيقية من بنكك</b> خاصة بفصل {plan.chapter} وموضوع الدرس نفسه
            فقط، وبلا وسوم سنة ودور بالورقة: {info.matchedCount} مطابقة للفصل والموضوع،
            من {info.chapterCount} بفصل {plan.chapter} كله
            {plan.grade === 3 ? " (الثالث على اعتمادك: وزاري ٢٠٢٥ و٢٠٢٦ فقط)" : ""}.
            الأسئلة المركّبة اللي أي جزء منها من فصل أو موضوع آخر تُستبعد كليًا.
            {info.pickedCount === 0
              ? " ما في سؤال وزاري مطابق لهذا الفصل والموضوع بالبنك، فالتقويم فارغ وما ملّيناه بأسئلة من فصول أو مواضيع أخرى."
              : info.pickedCount < 5
                ? ` المطابق للفصل والموضوع ${info.pickedCount} فقط، فعرضناها كلها وما أكملنا العدد بأسئلة من فصول أو مواضيع أخرى.`
                : ""}
          </p>
          {d.evaluation.trim() && !isMinisterialEvaluation(plan.grade, plan.chapter, d.topics, d.evaluation) && (
            <p className="mt-1.5 rounded-xl bg-[#7a1f1f]/10 px-3 py-2 text-[13px] leading-relaxed">
              التقويم الحالي مو كله وزاريًا من فصل {plan.chapter} وموضوع الدرس (خطة قديمة أو مكتوب يدويًا أو بيه سؤال مركّب أجزاؤه من فصول أخرى). استبدله بمجموعة وزارية خاصة بالفصل والموضوع:
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" className={`${btnPrimary} min-h-[46px]`} onClick={() => applySet(variant + 1)}>
              <RefreshCw size={15} /> مجموعة وزارية أخرى
            </button>
            {variant > 0 && (
              <button type="button" className={`${btn} min-h-[46px]`} onClick={() => applySet(0)}>
                رجّع المجموعة الأولى
              </button>
            )}
          </div>
          {lines.length > 0 && (
            <>
              <p className="mt-3 text-[12px] font-bold text-[var(--dim)]">أو بدّل سؤالًا واحدًا بسؤال وزاري آخر:</p>
              <ol className="mt-1.5 space-y-1.5">
                {lines.map((line, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-xl bg-[var(--surface)] px-3 py-2">
                    <span className="min-w-0 flex-1 text-[13px] leading-relaxed">{stripEvalTags(line)}</span>
                    <button type="button" aria-label={`بدّل سؤال التقويم ${i + 1} بسؤال وزاري آخر`}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-bold"
                      onClick={() => {
                        const alt = alternativeEvalQuestion(plan.grade, plan.chapter, d.topics, d.evaluation, variant * 7 + altCount + i);
                        if (!alt) { setMsg("ما بقى سؤال وزاري آخر ملمّ بموضوع الدرس خارج المجموعة الحالية."); return; }
                        setAltCount((n) => n + 1);
                        const next = [...lines];
                        next[i] = `${i + 1}- ${alt.q}`;
                        set({ evaluation: next.join("\n") });
                      }}>
                      <RefreshCw size={13} /> بدّل
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      );
    }
    if (key === "intro") {
      const all = CURRICULUM[plan.grade]?.chapters.find((c) => c.name === plan.chapter)?.topics ?? [];
      const first = all.indexOf(d.topics[0] ?? "");
      const variants = introVariants(d.topics, plan.chapter, d.lessonType, first > 0 ? all[first - 1] : undefined);
      return (
        <div className={box} role="group" aria-label="بدائل المقدمة">
          <p className="text-[13px] font-bold">مقدمات بديلة بمنطوق وسياق آخر — اضغط وحدة تعتمدها:</p>
          <div className="mt-2 space-y-1.5">
            {variants.map((v, i) => (
              <button key={i} type="button" aria-label={`اعتماد المقدمة البديلة ${i + 1}`}
                aria-pressed={v === d.intro}
                onClick={() => { set({ intro: v }); setMsg("اناعتمدت المقدمة البديلة وانحفظت ويّا الخطة."); }}
                className={`block w-full rounded-xl px-3 py-2.5 text-right text-[13px] leading-relaxed ${v === d.intro ? "bg-[#c6e265]/30 outline outline-1 outline-[var(--accent)]" : "bg-[var(--surface)]"}`}>
                {v === d.intro && <b className="mb-0.5 block text-[11px]">الحالية ✓</b>}
                {v}
              </button>
            ))}
          </div>
          <button type="button" disabled={altBusy} className={`${btn} mt-2.5 min-h-[46px]`}
            onClick={() => void aiAlternative("intro")}>
            {altBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} مقدمة بديلة بالذكاء
          </button>
          {altPreview((text) => set({ intro: text }))}
        </div>
      );
    }
    if (key === "presentation") {
      return (
        <div className={box} role="group" aria-label="بدائل شرح تنفيذ الدرس">
          <p className="text-[13px] leading-relaxed">
            شرح بديل بمنطوق وسياق آخر لنفس المواضيع. الفوري يجهز لحظته، وبديل الذكاء ياخذ وقته؛
            الاثنين ينعرضان قبل الاعتماد فما يضيع شرحك الحالي إلا بضغطتك.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" className={`${btnPrimary} min-h-[46px]`}
              onClick={() => {
                const v = altCount + 1;
                setAltCount(v);
                setAltText(d.topics.map((t, i) =>
                  localPart([t], plan.chapter, d.lessonType, i, d.topics.length, v)).join("\n"));
              }}>
              <RefreshCw size={15} /> شرح بديل فوري
            </button>
            <button type="button" disabled={altBusy} className={`${btn} min-h-[46px]`}
              onClick={() => void aiAlternative("presentation")}>
              {altBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} شرح بديل بالذكاء
            </button>
          </div>
          {altPreview((text) => set({ presentation: text }))}
        </div>
      );
    }
    if (key === "homework") {
      const variants = homeworkVariants(d.topics, d.lessonType);
      return (
        <div className={box} role="group" aria-label="بدائل الواجب البيتي">
          <p className="text-[13px] font-bold">واجبات بديلة — اضغط واحدًا تعتمده:</p>
          <div className="mt-2 space-y-1.5">
            {variants.map((v, i) => (
              <button key={i} type="button" aria-label={`اعتماد الواجب البديل ${i + 1}`}
                aria-pressed={v === d.homework}
                onClick={() => { set({ homework: v }); setMsg("اناعتمد الواجب البديل وانحفظ ويّا الخطة."); }}
                className={`block w-full rounded-xl px-3 py-2.5 text-right text-[13px] leading-relaxed ${v === d.homework ? "bg-[#c6e265]/30 outline outline-1 outline-[var(--accent)]" : "bg-[var(--surface)]"}`}>
                {v === d.homework && <b className="mb-0.5 block text-[11px]">الحالي ✓</b>}
                {v}
              </button>
            ))}
          </div>
          <button type="button" disabled={altBusy} className={`${btn} mt-2.5 min-h-[46px]`}
            onClick={() => void aiAlternative("homework")}>
            {altBusy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} واجب بديل بالذكاء
          </button>
          {altPreview((text) => set({ homework: text }))}
        </div>
      );
    }
    return null;
  };

  const sectionBtn = (s: Exclude<SectionKey, "evaluation">, label: string) => (
    <button type="button" aria-label={`أعد صياغة ${label}`} disabled={!!regen || pendingKeys.has(s)}
      onClick={() => regenerate.mutate(s)}
      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs font-medium text-[var(--dim)] disabled:opacity-40">
      {regen === s ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} أعد صياغته
    </button>
  );
  const field = (label: string, key: SectionKey, rows: number, hint?: string) => (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={`f-${key}`} className="text-sm font-bold">{label}</label>
        <span className="flex items-center gap-1.5">
          {(key === "intro" || key === "presentation" || key === "evaluation" || key === "homework") && (
            <button type="button" aria-label={`بدائل ${label}`} aria-expanded={altOpen === key}
              disabled={pendingKeys.has(key)}
              onClick={() => { setAltOpen(altOpen === key ? null : key); setAltText(""); }}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-40 ${altOpen === key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--accent)]/50 bg-[#c6e265]/25 text-[var(--text)]"}`}>
              <Layers size={13} /> {key === "evaluation" ? "بدائل وزارية" : "بدائل"}
            </button>
          )}
          {key !== "evaluation" && sectionBtn(key, label)}
        </span>
      </div>
      <textarea {...(key === "presentation" ? FIELDS.savePlan.data.presentation
        : key === "evaluation" ? FIELDS.savePlan.data.evaluation
        : key === "intro" ? FIELDS.savePlan.data.intro
        : key === "homework" ? FIELDS.savePlan.data.homework
        : key === "aids" ? FIELDS.savePlan.data.aids
        : FIELDS.savePlan.data.specialGoal)} id={`f-${key}`} rows={rows} value={String(d[key] ?? "")}
        placeholder={pendingKeys.has(key) ? "دا ينكتب…" : hint} disabled={pendingKeys.has(key)}
        onChange={(e) => set({ [key]: e.target.value } as Partial<PlanData>)}
        className={`${input} leading-relaxed disabled:opacity-60`} />
      {key === "evaluation" && (
        <>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">
            أسئلة وزارية حقيقية من بنكك خاصة بفصل {plan.chapter} وموضوع الدرس نفسه فقط، وبلا وسوم سنة ودور بالورقة. إن قلّ المطابق يطلع التقويم أقل من خمسة أو فارغًا ولا يُملأ من فصول أخرى.
            بدّل المجموعة أو سؤالًا واحدًا من «بدائل وزارية»، وتكدر تعدّل النص يدويًا هم وتعديلك يبقى عند إعادة الفتح.
          </p>
          {evalNote && (
            <p role="status" className="mt-1.5 rounded-xl bg-[#7a1f1f]/10 px-3 py-2 text-[13px] leading-relaxed">{evalNote}</p>
          )}
        </>
      )}
      {altPanel(key)}
    </div>
  );

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-28">
        <div className="no-print flex items-center gap-2 pt-4">
          <button type="button" disabled={leaving} onClick={() => void leaveAfterFlush(onBack)} className={btn}>{leaving ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />} {backLabel ?? "رجوع"}</button>
          <div className="ms-auto flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="group" aria-label="وضع العرض">
            <button type="button" onClick={() => setMode("preview")}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === "preview" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
              <Eye size={15} /> ورقة A4
            </button>
            <button type="button" onClick={() => setMode("edit")}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold ${mode === "edit" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
              <Pencil size={15} /> تعديل
            </button>
          </div>
        </div>

        <h1 className="mt-3 text-lg font-bold">{d.title || plan.chapter}</h1>
        <p className="text-sm text-[var(--dim)]">
          {CURRICULUM[plan.grade]!.label} · فصل {plan.chapter} · {d.topics.join("، ")}
          {d.batchName ? ` · ${d.batchName}، خطة ${(d.batchIndex ?? 0) + 1} من ${d.batchTotal ?? ""}` : ""}
        </p>
        <label className="no-print mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-bold">
          تاريخ هاي الخطة
          <input type="date" value={plan.date}
            onChange={(e) => { const v = e.target.value; if (v) onChange((prev) => (prev ? { ...prev, date: v } : prev)); }}
            aria-label="تاريخ هاي الخطة، ينعدّل باليوم والشهر والسنة" className="min-h-[46px] min-w-[170px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[15px] font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)]" />
          <span role="status" className="shrink-0 rounded-full bg-[#0b3b39] px-3.5 py-2 text-[13px] font-bold text-[#c6e265]">{weekday(plan.date) || "بدون تاريخ"}</span>
          <span className="w-full text-[11px] font-normal leading-relaxed text-[var(--dim)]">
            تكدر تختار تاريخًا قديمًا أو مستقبليًا باليوم والشهر والسنة؛ اسم اليوم يتحدث وحده، والتاريخ ينحفظ مع الخطة ويطلع بالمعاينة وPDF مثل ما اخترته.
          </span>
        </label>
        {restoredNotice && showRestored && (
          <div role="status" className="no-print mt-3 flex items-start gap-2 rounded-xl bg-[#0b3b39] px-3.5 py-2.5 text-sm font-medium leading-relaxed text-white">
            <span className="flex-1">{restoredNotice}</span>
            <button type="button" aria-label="إغلاق رسالة الاستعادة" onClick={() => setShowRestored(false)} className="p-0.5 text-white/70"><X size={15} /></button>
          </div>
        )}
        {gen && (writing || gen.failed.length > 0 || (gen.cachedKeys?.length ?? 0) > 0) && (
          <div role="status" className="no-print mt-3 rounded-[20px] bg-[#0b3b39] px-4 py-3.5 text-white">
            <p className="flex items-center gap-2 text-sm font-bold">
              {writing ? <Loader2 size={16} className="animate-spin text-[#c6e265]" /> : <X size={16} className="text-[#c6e265]" />}
              {writing
                ? `دا تنكتب الخطة…${elapsed > 0 ? ` ${elapsed} ثانية ·` : ""} وصل ${gen.done.length} من ${gen.done.length + gen.pending.length + gen.failed.length} أقسام`
                : gen.failed.length ? "أقسام ما انكتبت هالمرة" : "جاهزة فورًا من كتابة سابقة لنفس المواضيع"}
            </p>
            <ul className="mt-2 space-y-1 text-[13px]">
              {Object.keys(gen.labels).map((k) => (
                <li key={k} className={`flex items-center gap-2 ${gen.pending.includes(k) ? "text-white/60" : ""}`}>
                  {gen.done.includes(k)
                    ? <Check size={14} className="shrink-0 text-[#c6e265]" />
                    : gen.failed.includes(k)
                      ? <X size={14} className="shrink-0 text-red-300" />
                      : <Loader2 size={14} className="shrink-0 animate-spin" />}
                  <span className="min-w-0 truncate">{gen.labels[k]}</span>
                  {(gen.retrying ?? []).includes(k) && gen.pending.includes(k) && (
                    <span className="shrink-0 text-[11px] text-[#c6e265]">تعثّر ودا ينعاد…</span>
                  )}
                  {gen.timings?.[k] !== undefined && !gen.pending.includes(k) && (
                    <span className="shrink-0 text-[11px] text-white/55">{(gen.cachedKeys ?? []).includes(k) ? "فوري" : `${gen.timings[k]} ث`}</span>
                  )}
                  {gen.failed.includes(k) && gen.reasons?.[k] && (
                    <span className="min-w-0 text-[11px] text-red-200">{gen.reasons[k]}</span>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs leading-relaxed text-white/65">
              {writing
                ? elapsed > 30
                  ? "خدمة الكتابة بطيئة هالمرة، بس الأقسام اللي وصلت باقية بالورقة وتكدر تقراها وتحفظ اللي وصل هسه؛ الباقي يكمل ويّاها من يوصل."
                  : "كل قسم يظهر بالورقة لحظة وصوله وتكدر تعدّله فورًا؛ الخانات اللي بعدها تنكتب مقفولة مؤقتًا حتى لا يضيع تعديلك. تكدر تحفظ اللي وصل دون ما تنتظر الباقي."
                : gen.failed.length
                  ? "هاي أقسام من جلسة قديمة ما وصلت. ولّد الخطة من جديد وستكتمل كلها، أو اكتبها من «تعديل»."
                  : "نفس المواضيع انكتبت قبل، فالأقسام رجعت من التخزين فورًا. عدّلها بحرية، أو اطلب كتابة جديدة مختلفة."}
            </p>
            {!writing && (gen.cachedKeys?.length ?? 0) > 0 && (
              <button type="button" onClick={onRewrite}
                className="mt-2.5 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/35 px-3.5 py-2 text-sm font-bold text-white">
                <RefreshCw size={15} /> كتابة جديدة مختلفة
              </button>
            )}
          </div>
        )}
        {plan.genSecs && !plan.id && !writing && (
          <p role="status" className="mt-2 text-[13px] font-medium text-[var(--dim)]">
            اكتملت المسودة بـ{plan.genSecs} ثانية. راجعها وعدّل أي خانة من «تعديل» قبل الحفظ.
          </p>
        )}
        {plan.sample && (
          <p className="mt-2 rounded-xl border border-[var(--gold)]/50 bg-[var(--surface)] px-3 py-2.5 text-sm">
            هذا نموذج للتجربة حتى تعتمد الصياغة. عدّل أي خانة من «تعديل»، وإذا عجبتك احفظها وتصير خطتك.
          </p>
        )}
        {msg && <p role="status" className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm">{msg}</p>}
        {plan.id && <p role="status" className="mt-1.5 text-xs font-medium text-[var(--dim)]">{autoState || "محفوظة · تعديلاتك تنحفظ تلقائيًا"}</p>}

        <button type="button" disabled={busy === "preview"}
          onClick={() => {
            setBusy("preview");
            ensureRendered().then(() => setPrintOpen(true))
              .catch((e: unknown) => setMsg(`المعاينة ما انفتحت: ${e instanceof Error ? e.message : "خطأ غير معروف"}`))
              .finally(() => setBusy(""));
          }}
          className="no-print mt-3 flex min-h-[58px] w-full items-center gap-2.5 rounded-[20px] bg-[#0b3b39] px-4 py-3 text-right text-white shadow-[0_12px_28px_-12px_rgba(11,59,57,0.65)] active:opacity-85 disabled:opacity-50">
          {busy === "preview" ? <Loader2 size={20} className="shrink-0 animate-spin text-[#c6e265]" /> : <Printer size={20} className="shrink-0 text-[#c6e265]" />}
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold">معاينة قبل الطباعة</span>
            <span className="block text-[12px] text-white/65">
              الورقة النهائية نفسها بتكبير وقرص، وقائمة مشاكل الصورة والكلام بمواضعها
            </span>
          </span>
          {rendered?.key === currentKey && (
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${printIssues.length === 0 ? "bg-[#c6e265] text-[#0b3b39]" : printIssues.some((i) => i.severity === "error") ? "bg-[#b3261e] text-white" : "bg-[#e8a13a] text-[#3a2703]"}`}>
              {printIssues.length === 0 ? "جاهزة ✓" : `${printIssues.length} ${printIssues.length === 1 ? "مشكلة" : "مشاكل"}`}
            </span>
          )}
        </button>

        <FontBar fontId={fontId} onFont={onFont} fontSize={fontSize} onFontSize={onFontSize} />
        <details className="group no-print mt-2 rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
          <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 py-2 text-sm font-bold [&::-webkit-details-marker]:hidden">
            <Type size={16} className="text-[var(--accent)]" />
            خطوط الترويسة والعناوين والتذييل
            <span className="min-w-0 truncate text-xs font-normal text-[var(--dim)]">
              نوع وحجم مستقل لكل وحدة بهاي الخطة
            </span>
            <ChevronDown size={16} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <SheetFontSettings prefs={d.fontPrefs ?? {}} bodyFontId={fontId} bodyFontSize={fontSize}
            onChange={(p) => {
              set({ fontPrefs: p });
              storeSet(FONT_PREFS_KEY, JSON.stringify(p));
              logEvent("تبدّلت خطوط الترويسة والعناوين والتذييل لهاي الخطة");
            }} />
        </details>

        {mode === "edit" ? (
          <section className="no-print mt-4 space-y-4">
            <details className="group rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
                ترويسة الورقة
                <span className="min-w-0 truncate text-xs font-normal text-[var(--dim)]">
                  {[header.right1, header.right2, header.title].filter(Boolean).join(" · ")}
                </span>
                <ChevronDown size={16} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <HeaderSettings header={header} onChange={onHeader} state={headerState}
                subject={d.subject || "الأحياء"} />
            </details>
            <details className="group rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-1">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
                <Type size={16} className="text-[var(--accent)]" />
                خط البرنامج والورقة
                <span className="min-w-0 truncate text-xs font-normal text-[var(--dim)]">
                  {fontChoice(fontId).label} · {fontSize} نقطة — غيّره من هنا
                </span>
                <ChevronDown size={16} className="ms-auto shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <FontSettings fontId={fontId} onChange={onFont} fontSize={fontSize} onFontSize={onFontSize} />
            </details>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <label className="text-xs font-bold text-[var(--dim)]">اسم المدرسة
                <input {...FIELDS.saveHeader.school} value={header.school} onChange={(e) => onHeader({ ...header, school: e.target.value })} aria-label="اسم المدرسة" className={`${input} mt-1`} /></label>
              <label className="text-xs font-bold text-[var(--dim)]">الشعبة
                <input {...FIELDS.savePlan.data.section} value={d.section} onChange={(e) => set({ section: e.target.value })} aria-label="الشعبة" className={`${input} mt-1`} /></label>
              <label className="text-xs font-bold text-[var(--dim)]">الدرس (الحصة)
                <input {...FIELDS.savePlan.data.lessonNo} value={d.lessonNo} onChange={(e) => set({ lessonNo: e.target.value })} aria-label="رقم الدرس" className={`${input} mt-1`} /></label>
              <label className="text-xs font-bold text-[var(--dim)]">التاريخ
                <input type="date" value={plan.date} onChange={(e) => onChange((prev) => (prev ? { ...prev, date: e.target.value } : prev))} aria-label="تاريخ الدرس" className={`${input} mt-1`} /></label>
              <label className="text-xs font-bold text-[var(--dim)]">نوع الحصة
                <select value={d.lessonType} onChange={(e) => set({ lessonType: e.target.value })} aria-label="نوع الحصة" className={`${input} mt-1`}>
                  {LESSON_TYPES.map((t) => <option key={t}>{t}</option>)}
                </select></label>
              <label className="text-xs font-bold text-[var(--dim)]">المادة
                <input {...FIELDS.savePlan.data.subject} value={d.subject} onChange={(e) => set({ subject: e.target.value })} aria-label="المادة" className={`${input} mt-1`} /></label>
            </div>
            <div>
              <label htmlFor="f-title" className="mb-1 block text-sm font-bold">عنوان الدرس</label>
              <input {...FIELDS.savePlan.data.title} id="f-title" value={d.title} disabled={pendingKeys.has("title")}
                onChange={(e) => set({ title: e.target.value })} className={`${input} disabled:opacity-60`} />
            </div>
            {field("الهدف الخاص", "specialGoal", 3)}
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-sm font-bold">الأهداف السلوكية — جعل الطالب قادرًا على أن:</span>
                {sectionBtn("objectives", "الأهداف السلوكية")}
              </div>
              <label className="mb-2 flex items-center gap-2 text-sm text-[var(--dim)]">
                <input type="checkbox" checked={d.showObjectives} onChange={(e) => set({ showObjectives: e.target.checked })}
                  aria-label="إظهار الأهداف السلوكية بالورقة" className="h-4 w-4 accent-[#14532d]" />
                تظهر بالورقة
              </label>
              <div className="space-y-1.5">
                {d.objectives.map((o, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <span className="pt-2.5 text-sm font-bold text-[var(--dim)]">{i + 1}-</span>
                    <textarea rows={2} value={o} aria-label={`الهدف السلوكي ${i + 1}`}
                      disabled={pendingKeys.has("objectives")} placeholder={pendingKeys.has("objectives") ? "دا تنكتب…" : undefined}
                      onChange={(e) => set({ objectives: d.objectives.map((x, j) => (j === i ? e.target.value : x)) })}
                      className={`${input} leading-relaxed disabled:opacity-60`} />
                    <button type="button" aria-label={`حذف الهدف ${i + 1}`} disabled={pendingKeys.has("objectives")}
                      onClick={() => set({ objectives: d.objectives.filter((_, j) => j !== i) })}
                      className="pt-2.5 text-[var(--dim)]"><X size={16} /></button>
                  </div>
                ))}
              </div>
              {d.objectives.length < 6 && (
                <button type="button" className={`${btn} mt-2`} disabled={pendingKeys.has("objectives")} onClick={() => set({ objectives: [...d.objectives, ""] })}>
                  <Plus size={15} /> هدف إضافي
                </button>
              )}
            </div>
            {field("الوسائل التعليمية والتوضيحية", "aids", 2)}
            <div>
              <span className="mb-1.5 block text-sm font-bold">طرائق التدريس</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {METHODS.map((m) => {
                  const on = d.methods.includes(m);
                  return (
                    <button key={m} type="button" aria-pressed={on}
                      onClick={() => set({ methods: on ? d.methods.filter((x) => x !== m) : [...d.methods, m] })}
                      className={`rounded-full px-3 py-2 text-sm ${on ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
            {field("المقدمة", "intro", 4, "مناقشة الدرس السابق + نبذة مختصرة + أسئلة تشويقية + ربط السابق بالجديد")}
            {field("تنفيذ الدرس (العرض)", "presentation", 10)}
            {field("التقويم", "evaluation", 6)}
            {field("الواجب البيتي", "homework", 3)}
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold">أقسام إضافية بصفحة الخطة</span>
                <button type="button" disabled={(d.extraSections ?? []).length >= 6}
                  onClick={() => set({ extraSections: [...(d.extraSections ?? []), { title: "", text: "" }] })}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[#c6e265]/25 px-2.5 py-1 text-xs font-bold disabled:opacity-40">
                  <Plus size={13} /> أضف قسمًا
                </button>
              </div>
              <p className="text-[12px] leading-relaxed text-[var(--dim)]">
                كل صفحة الخطة قابلة للتعديل والإضافة: أضف قسمًا بعنوانك ونصك فينرسم بالورقة بعد الواجب البيتي وقبل الملاحظات،
                وينحفظ ويّا الخطة ويطلع بالمعاينة والطباعة وPDF. الورقة تبقى صفحة واحدة ما دام النص يدخلها.
              </p>
              <div className="mt-2 space-y-3">
                {(d.extraSections ?? []).map((x, i) => (
                  <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3">
                    <div className="flex items-center gap-2">
                      <input {...FIELDS.savePlan.data.extraSections.title} value={x.title} aria-label={`عنوان القسم الإضافي ${i + 1}`}
                        placeholder="عنوان القسم، مثل: نشاط صفي"
                        onChange={(e) => set({ extraSections: (d.extraSections ?? []).map((y, j) => j === i ? { ...y, title: e.target.value } : y) })}
                        className={`${input} font-bold`} />
                      <button type="button" aria-label={`رفع القسم الإضافي ${i + 1}`} disabled={i === 0}
                        onClick={() => {
                          const xs = [...(d.extraSections ?? [])];
                          [xs[i - 1], xs[i]] = [xs[i]!, xs[i - 1]!];
                          set({ extraSections: xs });
                        }}
                        className="shrink-0 p-2 text-[var(--dim)] disabled:opacity-30"><ArrowUp size={16} /></button>
                      <button type="button" aria-label={`تنزيل القسم الإضافي ${i + 1}`} disabled={i === (d.extraSections ?? []).length - 1}
                        onClick={() => {
                          const xs = [...(d.extraSections ?? [])];
                          [xs[i + 1], xs[i]] = [xs[i]!, xs[i + 1]!];
                          set({ extraSections: xs });
                        }}
                        className="shrink-0 p-2 text-[var(--dim)] disabled:opacity-30"><ArrowDown size={16} /></button>
                      <button type="button" aria-label={`حذف القسم الإضافي ${i + 1}`}
                        onClick={() => set({ extraSections: (d.extraSections ?? []).filter((_, j) => j !== i) })}
                        className="shrink-0 p-2 text-[var(--dim)]"><Trash2 size={16} /></button>
                    </div>
                    <textarea {...FIELDS.savePlan.data.extraSections.text} rows={3} value={x.text} aria-label={`نص القسم الإضافي ${i + 1}`}
                      placeholder="نص القسم…"
                      onChange={(e) => set({ extraSections: (d.extraSections ?? []).map((y, j) => j === i ? { ...y, text: e.target.value } : y) })}
                      className={`${input} mt-2 leading-relaxed`} />
                  </div>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="f-notes" className="mb-1 block text-sm font-bold">الملاحظات</label>
              <textarea {...FIELDS.savePlan.data.notes} id="f-notes" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} className={`${input} leading-relaxed`} />
            </div>
          </section>
        ) : (
          <div className="mt-4">
            {renderError && !rendered && (
              <p role="alert" className="rounded-xl bg-[#7a1f1f] px-3.5 py-3 text-sm font-medium text-white">
                ما كدرت أرسم الورقة: {renderError}. عدّل أي خانة أو أعد فتح الخطة حتى تنرسم من جديد.
              </p>
            )}
            {!rendered && !renderError && (
              <p role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-16 text-sm font-semibold text-[var(--dim)]">
                <Loader2 size={17} className="animate-spin" /> دا أرسم ورقة A4…
              </p>
            )}
            {rendered && (
              <>
                <p role="status" className="mb-2 text-[13px] font-medium text-[var(--dim)]">
                  {rendered.pages.length === 1
                    ? `صفحة A4 واحدة كاملة بخط ${rendered.pt} نقطة، بحقول الفورما كلها وخانتي اسم المشرف والتوقيع.`
                    : `النص أطول من ورقة واحدة، فتوزّع على ${rendered.pages.length} صفحات بخط ${rendered.pt} نقطة دون قص أي سطر.`}
                  {" "}اضغط الورقة أو زر المعاينة حتى تكبّرها وتشوف مشاكلها.
                </p>
                <div className="space-y-3">
                  {rendered.pages.map((pg, i) => (
                    <button key={i} type="button" aria-label={`معاينة الصفحة ${i + 1} قبل الطباعة`}
                      onClick={() => setPrintOpen(true)} className="block w-full">
                      <img src={pg.url} alt={`الصفحة ${i + 1} من خطة ${d.title || plan.chapter} كما ستُطبع`}
                        className="w-full rounded-[4px] bg-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)]" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        <div className="no-print mt-5 grid grid-cols-2 gap-2">
          <button type="button" className={`${btnPrimary} min-h-[52px] text-[15px]`} disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} {plan.id ? "حفظ التعديلات" : writing ? "حفظ اللي وصل" : "حفظ الخطة"}
          </button>
          <button type="button" className={`${btn} min-h-[52px] font-bold`} disabled={!!busy} onClick={() => void exportFile("pdf")}>
            {busy === "pdf" ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />} ملف PDF
          </button>
          <button type="button" disabled={!!busy} onClick={() => void exportFile("pdf", "whatsapp")}
            className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-[#128c4a] px-3 py-3 text-[15px] font-bold text-white active:opacity-80 disabled:opacity-40">
            {busy === "whatsapp" ? <Loader2 size={17} className="animate-spin" /> : <MessageCircle size={17} />} واتساب
          </button>
          <button type="button" disabled={!!busy} onClick={() => void exportFile("pdf", "telegram")}
            className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl bg-[#1d7fb8] px-3 py-3 text-[15px] font-bold text-white active:opacity-80 disabled:opacity-40">
            {busy === "telegram" ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />} تيليغرام
          </button>
          <button type="button" className={btn} disabled={!!busy} onClick={() => void exportFile("png")}>
            {busy === "png" ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />} صورة الخطة
          </button>
          <button type="button" className={btn} disabled={writing || leaving} onClick={() => void leaveAfterFlush(onNext)}>{leaving ? "دا أحفظ وأقدّم المؤشر…" : "الخطة التالية ←"}</button>
        </div>
        <p className="no-print mt-2 text-[12px] leading-relaxed text-[var(--dim)]">
          واتساب وتيليغرام يجهّزان ملف PDF ثم يفتحان قائمة مشاركة جهازك والملف ويّاها؛ تختار البرنامج والمحادثة بنفسك.
          ولعدة أوراق بملف واحد، ارجع لتبويب «خططي» وجمّعها من هناك.
        </p>
      </main>
      {msg && !file && (
        <div role="status" className="no-print fixed inset-x-3 bottom-safe-offset-3 z-40 mx-auto flex max-w-xl items-start gap-2 rounded-2xl bg-[#0b3b39] px-4 py-3 text-sm font-medium leading-relaxed text-white shadow-[0_12px_32px_-10px_rgba(0,0,0,0.5)]">
          <Check size={17} className="mt-0.5 shrink-0 text-[#c6e265]" />
          <span className="flex-1">
            {msg}
            {saveFailed && (
              <button type="button" disabled={save.isPending} onClick={() => save.mutate()}
                className="mt-2 block rounded-lg bg-[#c6e265] px-3 py-2 text-[13px] font-bold text-[#0b3b39] disabled:opacity-40">
                {save.isPending ? "دا أحفظ…" : "إعادة محاولة الحفظ"}
              </button>
            )}
          </span>
          <button type="button" aria-label="إغلاق الرسالة" onClick={() => setMsg("")} className="p-1 text-white/70"><X size={16} /></button>
        </div>
      )}
      {printOpen && rendered && (
        <PrintPreview
          fontBar={<FontBar dark fontId={fontId} onFont={onFont} fontSize={fontSize} onFontSize={onFontSize} />}
          rendered={rendered}
          extraIssues={printIssues.filter((i) => i.id === "writing")}
          title={d.title || plan.chapter}
          busy={busy}
          onClose={() => setPrintOpen(false)}
          onEdit={() => { setPrintOpen(false); setMode("edit"); }}
          onExport={(kind) => void exportFile(kind)}
          note={evalNote || undefined}
          fix={{
            date: plan.date, data: plan.data, school: header.school,
            save: async (patch) => {
              const nextDate = patch.date ?? plan.date;
              const dataPatch = gateEvalPatch(plan.grade, plan.chapter, plan.data.topics, patch.data);
              const nextData = { ...plan.data, ...dataPatch };
              if (patch.school !== undefined) {
                const h = { ...header, school: patch.school };
                onHeader(h);
                await api.saveHeader(h);
              }
              // الحفظ فوري لا بمهلة الحفظ التلقائي: إغلاق المعاينة أو
              // إعادة التحميل بعد الضغطة مباشرة ما يضيّعان التعديل
              // ولا قرار «خلّيها فارغة». خطة بعد ما انحفظت بالمكتبة
              // تبقى تعديلاتها بالجلسة على الجهاز مثل بقية خاناتها.
              if (plan.id && (patch.data || patch.date !== undefined)) {
                saveSeq.current += 1;
                await retryQuiet(() => api.savePlan({
                  id: plan.id!, grade: plan.grade, chapter: plan.chapter,
                  lessonDate: nextDate, data: { ...nextData, draft: writing },
                }), 3);
                void qc.invalidateQueries({ queryKey: ["all"] });
              }
              onChange((prev) => (prev ? { ...prev, date: nextDate, data: { ...prev.data, ...dataPatch } } : prev));
            },
          }}
        />
      )}
      {file && <FileBar file={file} onClose={() => setFile(null)} />}
    </div>
  );
}


/**
 * معاينة خطط فصل كاملة قبل الطباعة والسحب (v1.8.0): الأوراق كلها
 * ورقة ورقة بصور ملف PDF نفسها وبمعاينة الورقة الواحدة نفسها —
 * قرص وسحب ومشاكل بمواضعها — مع تنقّل سابق/تالي وسحب أفقي وأزرار
 * أوراق تبين مشاكل كل ورقة قبل ما يوصلها. الأوراق تُرسم الحالية
 * أولًا ثم البقية بالخلفية، وذاكرة الرسم تخلي الرجوع فوريًا.
 * «تعديل هاي الورقة» يفتحها بالمحرر، والرجوع يرجع لنفس موضعها
 * هنا بتعديلها ظاهرًا بالصورة وبالملف.
 */
function ChapterPreview({ name, plans, index, header, fontId, onFont, fontSize, onFontSize, onIndex, onClose, onEditSheet, onHeader, onSheetChange }: {
  name: string; plans: Plan[]; index: number; header: SheetHeader; fontId: FontId;
  onFont: (id: FontId) => void; fontSize: number; onFontSize: (v: number) => void;
  onIndex: (i: number) => void; onClose: () => void; onEditSheet: (i: number) => void;
  onHeader: (h: SheetHeader) => void; onSheetChange: (i: number, plan: Plan) => void;
}) {
  const qc = useQueryClient();
  const [rendered, setRendered] = useState<(RenderedPlan | null)[]>(() => plans.map(() => null));
  const [renderError, setRenderError] = useState("");
  const [busy, setBusy] = useState("");
  const [file, setFile] = useState<ReadyFile | null>(null);
  const [msg, setMsg] = useState("");
  const renderedRef = useRef<(RenderedPlan | null)[]>(rendered);
  renderedRef.current = rendered;
  useEffect(() => {
    let dead = false;
    // الحالية أولًا حتى تفتح المعاينة فورًا، ثم البقية بترتيبها
    const order = [index, ...plans.map((_, i) => i).filter((i) => i !== index)];
    void (async () => {
      for (const i of order) {
        if (dead) return;
        // ورقة انعدّلت من المعاينة نفسها (أو مدرسة تغيرت بالترويسة)
        // مفتاحها تغيّر فلازم تنرسم من جديد؛ «موجودة» وحدها ما تكفي
        if (renderedRef.current[i]?.key === planKey(plans[i]!, header, fontId, fontSize)) continue;
        try {
          const r = await renderPlanPages(plans[i]!, true, header, fontId, fontSize);
          if (dead) { releaseRendered(r); return; }
          releaseRendered(renderedRef.current[i] ?? null);
          setRendered((v) => v.map((x, j) => (j === i ? r : x)));
        } catch (e) {
          if (!dead && i === index) setRenderError(e instanceof Error ? e.message : "ما كدرت أرسم الورقة");
        }
      }
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, plans, header, fontId, fontSize]);
  useEffect(() => () => { renderedRef.current.forEach((r) => r && releaseRendered(r)); }, []);

  const plan = plans[index]!;
  const current = rendered[index];
  const issuesPerSheet = rendered.map((r) => (r ? r.issues.length : null));
  const totalIssues = issuesPerSheet.every((n) => n !== null)
    ? issuesPerSheet.reduce((a, n) => a + (n ?? 0), 0) : null;
  const totalBlank = rendered.reduce((a, r) => a + (r?.silenced.length ?? 0), 0);
  const evalNote = useMemo(() => {
    const clean = purifiedSheetPlan(plan).data;
    const info = buildEvaluation(plan.grade, plan.chapter, clean.topics, clean.evalVariant ?? 0);
    return evalShortNote(plan.chapter, evalLines(clean.evaluation).length, info.matchedCount,
      (clean.blankOk ?? []).includes("evaluation"));
  }, [plan]);

  const build = async (intent: Intent) => {
    if (busy) return;
    const t0 = performance.now();
    setBusy(intent); setMsg("");
    try {
      const { blob, pages, pageCounts } = await buildPdf(plans, header, fontId, fontSize);
      const text = plans.map((pl, i) => `===== الخطة ${i + 1} من ${plans.length} =====\n${planToText(pl, header.school)}`).join("\n\n");
      setFile(await readyFile(blob,
        `خطة ${name} - ${pages} صفحات.pdf`.replace(/[\\/:*?"<>|]/g, " ").slice(0, 110),
        intent, "pdf", text, pages,
        plans.map((pl, i) => (pageCounts[i] ?? 1) > 1 ? `${pl.data.title} (${pageCounts[i]} صفحات دون قص)` : pl.data.title), t0));
    } catch (e) {
      setMsg(`ملف الفصل ما اكتمل: ${e instanceof Error ? e.message : "خطأ غير معروف"}. خططك محفوظة بـ«خططي»، جرّب مرة ثانية.`);
    }
    setBusy("");
  };

  if (!current) {
    return (
      <div dir="rtl" role="dialog" aria-modal="true" aria-label="معاينة خطط الفصل"
        className="no-print fixed inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[#1d2623] px-6 pt-safe text-white">
        {renderError ? (
          <>
            <p role="alert" className="text-center text-[15px] leading-relaxed">المعاينة ما انفتحت: {renderError}</p>
            <button type="button" onClick={onClose}
              className="inline-flex min-h-[50px] items-center justify-center rounded-xl bg-[#c6e265] px-5 py-3 text-sm font-bold text-[#0b3b39]">رجوع</button>
          </>
        ) : (
          <>
            <Loader2 size={26} className="animate-spin text-[#c6e265]" />
            <p role="status" className="text-center text-[15px]">دا أرسم أوراق {name} بصورة الملف نفسه…</p>
          </>
        )}
      </div>
    );
  }
  return (
    <>
      <PrintPreview
        fontBar={<FontBar dark fontId={fontId} onFont={onFont} fontSize={fontSize} onFontSize={onFontSize} />}
        rendered={current}
        extraIssues={[]}
        title={name}
        busy={busy}
        onClose={onClose}
        onEdit={() => onEditSheet(index)}
        editLabel="تعديل هاي الورقة"
        note={evalNote || undefined}
        fix={{
          date: plan.date, data: plan.data, school: header.school,
          save: async (patch) => {
            const dataPatch = gateEvalPatch(plan.grade, plan.chapter, plan.data.topics, patch.data);
            const next = { ...plan, date: patch.date ?? plan.date, data: { ...plan.data, ...dataPatch } };
            if (patch.school !== undefined) {
              const h = { ...header, school: patch.school };
              onHeader(h);
              await api.saveHeader(h);
            }
            if (plan.id && (patch.data || patch.date !== undefined)) {
              await retryQuiet(() => api.savePlan({
                id: plan.id!, grade: plan.grade, chapter: plan.chapter,
                lessonDate: next.date, data: { ...next.data, draft: false },
              }), 3);
              void qc.invalidateQueries({ queryKey: ["all"] });
            }
            onSheetChange(index, next);
          },
        }}
        nav={{
          index, total: plans.length,
          sheetTitle: plan.data.title || plan.chapter,
          dateLabel: plan.date ? `${weekday(plan.date)} ${fmtDate(plan.date)}` : "بدون تاريخ",
          issuesPerSheet,
          onSheet: (i) => onIndex(Math.max(0, Math.min(plans.length - 1, i))),
        }}
        actions={(
          <div className="pb-2">
            <p role="status" className="mt-2.5 text-[13px] font-semibold leading-relaxed">
              {totalIssues === null
                ? `دا أفحص بقية الأوراق بالخلفية… انفحصت ${issuesPerSheet.filter((n) => n !== null).length} من ${plans.length}.`
                : totalIssues === 0
                  ? `الأوراق ${plans.length} كلها جاهزة للطباعة ✓ ما بيها قص ولا قسم ناقص${totalBlank ? `، و${totalBlank === 1 ? "حقل واحد فارغ بقصدك" : `${totalBlank} حقول فارغة بقصدك`} يطلع مثل ما ردت` : " ولا حقل فارغ"}.`
                  : `بالمجموعة كلها ${totalIssues} ${totalIssues === 1 ? "مشكلة" : "مشاكل"}، وأزرار الأوراق فوگ تبين مواضعها. عدّل الورقة اللي تحتاج، أو اسحب الملف مثل ما هو إن كانت المشاكل تنبيهات بس.`}
            </p>
            {msg && <p role="alert" className="mt-2 rounded-xl bg-[#7a1f1f] px-3 py-2.5 text-sm font-medium text-white">{msg}</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => onEditSheet(index)}
                className="inline-flex min-h-[54px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-bold">
                <Pencil size={16} /> تعديل هاي الورقة
              </button>
              <button type="button" disabled={!!busy} onClick={() => void build("save")}
                className="inline-flex min-h-[54px] items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-40">
                {busy === "save" ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} PDF واحد للطباعة والسحب
              </button>
              <button type="button" disabled={!!busy} onClick={() => void build("whatsapp")}
                className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#128c4a] px-2 text-sm font-bold text-white disabled:opacity-40">
                {busy === "whatsapp" ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />} واتساب
              </button>
              <button type="button" disabled={!!busy} onClick={() => void build("telegram")}
                className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#1d7fb8] px-2 text-sm font-bold text-white disabled:opacity-40">
                {busy === "telegram" ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} تيليغرام
              </button>
            </div>
          </div>
        )}
      />
      {file && <FileBar file={file} onClose={() => setFile(null)} />}
    </>
  );
}

/**
 * شريط تسليم الملف المفحوص. لا رابط تنزيل عام هنا عمدًا — خطط raad
 * ما تنرفع لعنوان يقدر أي أحد يفتحه؛ الملف يبقى بجهازه:
 * ١) ورقة مشاركة النظام والملف نفسه ويّاها، تُستدعى فورًا من الضغطة
 *    (الملف وفحص canShare جهزا أثناء التجهيز، فما في await قبلها).
 *    واتساب وتيليغرام يروحان من هنا أيضًا؛ روابطهما العميقة تحمل
 *    نصًا أو رابطًا فقط وما ترفق ملفًا.
 * ٢) داخل إطار Muse زر التنزيل مخفي لأنه محجوب ويسكت؛ البدائل
 *    فتح بتبويب، وضغط مطوّل على الصورة، ونسخ نص الخطة.
 */
function FileBar({ file, onClose, onDelivered }: {
  file: ReadyFile; onClose: () => void;
  /** الملف وصل لraad (مشاركة أو حفظ أو تنزيل أو تبويب): صاحب الذاكرة يفرغها */
  onDelivered?: () => void;
}) {
  const localUrl = useMemo(() => URL.createObjectURL(file.blob), [file]);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState<"ok" | "err">("ok");
  const [showImage, setShowImage] = useState(file.blob.type === "image/png");
  const framed = useMemo(isFramed, []);
  const [picker] = useState(canSaveWithPicker);
  useEffect(() => () => URL.revokeObjectURL(localUrl), [localUrl]);
  const pages = file.pages || 0;
  const isImage = file.blob.type === "image/png";
  const dest = file.intent === "whatsapp" ? "واتساب" : file.intent === "telegram" ? "تيليغرام" : "";
  const blockedMsg =
    "المشاركة محجوبة داخل هذا الإطار: الجهاز ما يسمح للبرنامج يفتح قائمة مشاركة النظام هنا. الملف نفسه جاهز وسليم — افتحه بتبويب واحفظه من هناك، أو انسخ نص الخطة،" +
    (isImage ? " أو اضغط ضغطة مطولة على الصورة فوگ واختر «حفظ في الصور»." : " وبعدين أرسله لواتساب أو تيليغرام من ملفات جهازك.");

  // لا await ولا تجهيز قبل navigator.share: الملف مفحوص من قبل،
  // والاستدعاء يصير بنفس لحظة الضغطة حتى تبقى إيماءة المستخدم صالحة.
  const doShare = (target: string) => {
    const f = file.shareFile;
    if (!f) { setMsgKind("err"); setMsg(blockedMsg); return; }
    const nav = navigator as Navigator & { share: (d: { files: File[]; title?: string }) => Promise<void> };
    // ملف فقط بلا title/text: بعض مستقبلات iOS تفضّل النص
    // على المرفق إذا اجتمعا، والملف هو المطلوب هنا.
    nav.share({ files: [f] }).then(
      () => {
        onDelivered?.();
        setMsgKind("ok");
        setMsg(target
          ? `انفتحت قائمة جهازك والملف ويّاها ✓ إذا اخترت ${target} فالملف راح للمحادثة اللي اخترتها.`
          : "تم الحفظ / المشاركة ✓");
      },
      (e: unknown) => {
        // إلغاء المستخدم مو خطأ: ما تطلع له أي رسالة خطأ.
        // الرفض DOMException، ومو بالضرورة Error، فنقرأ الاسم مباشرة.
        const name = (e as { name?: string } | null)?.name ?? "خطأ";
        if (name === "AbortError") { setMsg(""); return; }
        setMsgKind("err");
        setMsg(`المشاركة ما انفتحت (${name}). ${blockedMsg}`);
      },
    );
  };

  const copyText = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(file.text);
      else {
        const ta = document.createElement("textarea");
        ta.value = file.text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("copy");
      }
      setMsgKind("ok");
      setMsg(pages > 1 ? `اننسخ نص الأوراق الـ${pages} كاملًا بترتيب صفحاتها ✓ الصقه وين ما تريد.` : "اننسخ نص الخطة كاملًا ✓ الصقه وين ما تريد.");
    } catch {
      setMsgKind("err");
      setMsg("نسخ النص انحجب بهذا الإطار. افتح الملف بتبويب بدلها، أو جرّب المشاركة.");
    }
  };

  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-50 max-h-[88vh] overflow-y-auto border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-safe shadow-[0_-4px_24px_rgba(0,0,0,0.18)]" dir="rtl" role="status" aria-label="الملف جاهز">
      <div className="mx-auto max-w-3xl pb-2">
        <div className="flex items-start gap-2">
          <FileText size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <span className="min-w-0 flex-1 text-sm font-bold leading-snug">
            الملف جاهز وانفحص ✓ <span className="break-all font-normal">{file.name}</span>
            <span className="mt-1 flex flex-wrap gap-1.5">
              {pages > 0 && (
                <span className="rounded-full bg-[#0b3b39] px-2.5 py-1 text-[12px] font-bold text-[#c6e265]">
                  {pages} {pages === 1 ? "صفحة A4" : "صفحات A4"}
                </span>
              )}
              <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[12px] font-bold text-[var(--text)]">
                الحجم {fmtSize(file.blob.size)}
              </span>
              {file.prepMs !== undefined && (
                <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[12px] font-bold text-[var(--text)]">
                  تجهّز بـ{file.prepMs < 950 ? `${Math.max(1, Math.round(file.prepMs))} مللي ثانية` : `${(file.prepMs / 1000).toFixed(1)} ثانية`}
                </span>
              )}
              <span className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[12px] font-normal text-[var(--dim)]">
                {isImage ? "صورة PNG بحجم A4" : "PDF واحد بترتيب صفحاتك"}
              </span>
            </span>
            {dest && file.shareFile && (
              <span className="block text-[12px] font-normal leading-5 text-[var(--dim)]">
                اضغط زر {dest}، تنفتح قائمة جهازك والملف ويّاها، واختر {dest} ثم المحادثة.
              </span>
            )}
          </span>
          <button type="button" aria-label="إغلاق شريط الملف" onClick={onClose} className="p-1.5 text-[var(--dim)]"><X size={18} /></button>
        </div>

        {file.order && file.order.length > 1 && (
          <ol className="mt-2.5 space-y-1" aria-label="ترتيب صفحات الملف">
            {file.order.map((t, i) => (
              <li key={i} className="flex items-center gap-2 text-[13px]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#c6e265] text-[11px] font-bold text-[#0b3b39]">{i + 1}</span>
                <span className="min-w-0 font-medium leading-snug">{t}</span>
              </li>
            ))}
          </ol>
        )}

        {!file.shareFile && (
          <p role="alert" className="mt-2.5 rounded-xl bg-[#7a1f1f]/10 px-3 py-2.5 text-[13px] font-medium leading-relaxed text-[var(--text)]">
            {blockedMsg}
          </p>
        )}

        {showImage && isImage && (
          <figure className="mt-2">
            <img src={localUrl} alt={`صورة الخطة ${file.name}`}
              className="mx-auto max-h-[38vh] w-auto rounded-lg border border-[var(--border)]" />
            <figcaption className="mt-1 text-center text-[12px] text-[var(--dim)]">
              بالآيفون: ضغطة مطولة على الصورة ثم «حفظ في الصور» — هاي أضمن طريقة داخل التطبيق.
            </figcaption>
          </figure>
        )}

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {picker && (
            <button type="button" className={`${btnPrimary} col-span-2 min-h-[50px] py-3`}
              onClick={() => {
                void saveWithPicker(file.blob, file.name).then((r) => {
                  if (r === "saved") { onDelivered?.(); setMsgKind("ok"); setMsg("انحفظ الملف مباشرة على حاسبتك ✓"); }
                  else if (r === "failed") { setMsgKind("err"); setMsg("الحفظ المباشر ما اكتمل. جرّب المشاركة أو فتح الملف بتبويب."); }
                });
              }}>
              <Download size={17} /> حفظ مباشر على الحاسبة
            </button>
          )}
          <button type="button" onClick={() => doShare("واتساب")}
            className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#128c4a] px-3 py-3 text-[15px] font-bold text-white active:opacity-80">
            <MessageCircle size={18} /> مشاركة لواتساب
          </button>
          <button type="button" onClick={() => doShare("تيليغرام")}
            className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[#1d7fb8] px-3 py-3 text-[15px] font-bold text-white active:opacity-80">
            <Send size={18} /> مشاركة لتيليغرام
          </button>
          <button type="button" className={`${btnPrimary} min-h-[48px] py-3`} onClick={() => doShare("")}>
            <Share2 size={16} /> حفظ في الملفات / مشاركة
          </button>
          <a href={localUrl} target="_blank" rel="noopener" aria-label={`فتح الملف بتبويب جديد ${file.name}`}
            onClick={() => { onDelivered?.(); setMsgKind("ok"); setMsg("دا أفتح الملف بتبويب جديد؛ احفظه أو أرسله من هناك. إذا ما انفتح تبويب، فالإطار حاجبه — استعمل نسخ النص أو المشاركة."); }}
            className={`${btn} min-h-[48px] py-3 font-bold no-underline`}>
            <ExternalLink size={16} /> فتح بتبويب جديد
          </a>
          <button type="button" className={`${btn} py-2.5`} onClick={() => void copyText()}>
            <Copy size={15} /> {pages > 1 ? "نسخ نص الأوراق" : "نسخ نص الخطة"}
          </button>
          {isImage
            ? <button type="button" className={`${btn} py-2.5`} onClick={() => setShowImage((v) => !v)}><ImageIcon size={15} /> {showImage ? "إخفاء الصورة" : "عرض الصورة هنا"}</button>
            : !framed
              ? <a href={localUrl} download={file.name} onClick={() => onDelivered?.()} aria-label={`تنزيل الملف ${file.name}`}
                  className={`${btn} py-2.5 no-underline`}><Download size={15} /> تنزيل الملف</a>
              : <button type="button" className={`${btn} py-2.5`} onClick={onClose}><X size={15} /> إغلاق</button>}
        </div>
        {framed && (
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--dim)]">
            زر التنزيل مخفي داخل التطبيق لأنه محجوب ويسكت دون ما ينزّل شي؛ «حفظ في الملفات / مشاركة» و«فتح بتبويب» ونسخ النص هي الطرق اللي تشتغل هنا.
          </p>
        )}
        {msg && (
          <p role={msgKind === "err" ? "alert" : "status"}
            className={`mt-2 rounded-xl px-3 py-2.5 text-[13px] font-medium leading-relaxed ${msgKind === "err" ? "bg-[#7a1f1f] text-white" : "bg-[#0b3b39] text-white"}`}>
            {msg}
          </p>
        )}
      </div>
    </div>
  );
}
