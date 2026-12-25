import {
  localAids,
  localHead,
  localIntro,
  localPart,
  localTail,
  type PlanData,
} from "./data";
import type { SheetHeader } from "./planSheet";
import { DEFAULT_HEADER } from "./planSheet";

export const PLANS_KEY = "lkht-plans-v1";
export const TRASH_KEY = "lkht-trash-v1";
export const HEADER_KEY = "lkht-header-v1";
export const SCHOOL_KEY = "lkht-school-v1";
export const POINTERS_KEY = "lkht-pointers-v1";
export const GENCACHE_KEY = "lkht-gencache-v2";
export const SCHEDULE_KEY = "lkht-schedule-v1";
export const ANNUAL_META_KEY = "lkht-annual-meta-v1";
export const GEMINI_KEY_STORAGE = "raad-gemini-api-key";
export const TELEGRAM_KEY_STORAGE = "raad-telegram-publish-key";

const SECRET_KEYS = [GEMINI_KEY_STORAGE, TELEGRAM_KEY_STORAGE] as const;
const MAX_GENCACHE_ENTRIES = 120;
const MAX_LOCAL_ANNUAL_BYTES = 2.5 * 1024 * 1024;
const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

const ANNUAL_DB_NAME = "lkht-annual-db";
const ANNUAL_STORE_NAME = "files";
const ANNUAL_BIN_PREFIX = "lkht-annual-bin-";

export type StoredPointer = {
  nextIndex: number;
  lastTopicId: string | null;
  legacy?: boolean;
};

export type PlanRow = {
  id: number;
  grade: number;
  chapter: string;
  title: string;
  lessonDate: string;
  data: PlanData;
  updatedAt: string;
};

export type TrashRow = {
  plan: PlanRow;
  deletedAt: string;
};

export type AnnualMeta = {
  id: number;
  grade: number;
  name: string;
  contentType: string;
};

export type AnnualRow = AnnualMeta & {
  url: string;
};

export type ListAllResponse = {
  plans: PlanRow[];
  trash: TrashRow[];
  annual: AnnualRow[];
  school: string;
  pointers: Record<string, StoredPointer>;
  header: SheetHeader | null;
};

export type DraftArgs = {
  grade: number;
  chapter: string;
  topics: string[];
  lessonType: string;
  previous?: string;
  otherTopics?: string[];
  force?: boolean;
};

export type PartArgs = DraftArgs & {
  group: string[];
  index: number;
  count: number;
};

export type RegenerateSectionKey =
  | "specialGoal"
  | "objectives"
  | "aids"
  | "intro"
  | "presentation"
  | "homework";

export type ScheduleConfig = {
  /** أيام الأسبوع المسموحة (0 = الأحد .. 6 = السبت). الافتراضي: الأحد–الخميس */
  days: number[];
  /** تواريخ العطل المستثناة بصيغة YYYY-MM-DD */
  holidays: string[];
};

export type AnnualBackupFile = {
  id: number;
  grade: number;
  name: string;
  contentType: string;
  dataBase64: string;
};

export type StandaloneBackup = {
  app: "raad-lesson-plan";
  version: 1;
  exportedAt: string;
  plans: PlanRow[];
  /** سلة المحذوفات؛ اختيارية حتى النسخ الاحتياطية القديمة تُستورد كما هي */
  trash?: TrashRow[];
  header: SheetHeader | null;
  school: string;
  pointers: Record<string, StoredPointer>;
  schedule: ScheduleConfig;
  annualFiles?: AnnualBackupFile[];
};

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  days: [0, 1, 2, 3, 4],
  holidays: [],
};

const memStorage = new Map<string, string>();
const annualUrlCache = new Map<number, string>();

function lsGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memStorage.get(key) ?? null;
  }
}

function lsSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memStorage.set(key, value);
    throw new Error("تخزين الجهاز ممتلئ أو غير متاح");
  }
}

function lsRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    memStorage.delete(key);
  }
}

function readJson<T>(key: string, fallback: T): T {
  const raw = lsGet(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hashKey(parts: unknown[]): string {
  const s = JSON.stringify(parts);
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  }
  return `${h.toString(36)}-${s.length}`;
}

function advancePointer(
  existing: StoredPointer | null,
  requested: { nextIndex: number; lastTopicId: string | null },
): { nextIndex: number; lastTopicId: string | null } {
  if (existing && existing.nextIndex > requested.nextIndex) {
    return { nextIndex: existing.nextIndex, lastTopicId: existing.lastTopicId };
  }
  return requested;
}

/* ---------- مفتاح Gemini المحلي (لا يدخل أي نسخة احتياطية) ---------- */

// قاطع دائرة بدرجتين:
//  • حاسم (400/401/403/404): المفتاح أو النموذج أو شكل الطلب مرفوض،
//    فإعادة المحاولة ما تنفع — يبقى مقفولًا لبقية الجلسة.
//  • مؤقت (429/مهلة): تعثّر زمني، فتُهدّأ الطلبات مدة قصيرة وترجع
//    وحدها بدل ما تخسّر raad خدمة الكتابة لبقية الجلسة.
// عند تراكم GEMINI_SOFT_LIMIT تعثّرات مؤقتة يصير حاسمًا، حتى لا
// يتحوّل كل قسم إلى انتظار 12 ثانية. كل الحالة تُصفَّر بتغيير المفتاح.
let geminiCircuitOpen = false;
let geminiCooldownUntil = 0;
let geminiSoftFails = 0;
const GEMINI_SOFT_LIMIT = 3;
const GEMINI_429_COOLDOWN_MS = 60_000;
const GEMINI_TIMEOUT_COOLDOWN_MS = 20_000;

// عدّ الموجات لا الطلبات: التوليد متوازٍ حتى 6 طلبات، فموجة 429/مهلة
// واحدة تصلنا 6 مرات دفعة واحدة. أول فشل بالموجة يفتح التهدئة ويُحسب
// مرة واحدة، وبقية فشل الموجة نفسها (التهدئة فعّالة أصلًا) لا يزيد
// العدّاد، وإلا تجاوزنا حدّ 3 فورًا وقفلنا الجلسة — وهو ما صُممت
// التهدئة لتفاديه. التهدئة تُمدَّد للأطول دائمًا.
function noteGeminiSoftFail(cooldownMs: number): void {
  const now = Date.now();
  const waveAlreadyCounted = geminiCooldownUntil > now;
  geminiCooldownUntil = Math.max(geminiCooldownUntil, now + cooldownMs);
  if (waveAlreadyCounted) return;
  geminiSoftFails += 1;
  if (geminiSoftFails >= GEMINI_SOFT_LIMIT) geminiCircuitOpen = true;
}

export function getGeminiApiKey(): string {
  return (lsGet(GEMINI_KEY_STORAGE) ?? "").trim();
}

export function setGeminiApiKey(key: string): void {
  geminiCircuitOpen = false;
  geminiCooldownUntil = 0;
  geminiSoftFails = 0;
  const trimmed = key.trim();
  if (!trimmed) {
    lsRemove(GEMINI_KEY_STORAGE);
    return;
  }
  lsSet(GEMINI_KEY_STORAGE, trimmed);
}

/* ---------- الجدول الأسبوعي والعطل لتواريخ خطط الفصل ---------- */

function normalizeSchedule(raw: unknown): ScheduleConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  // توافق خلفي: بعض النسخ المبكرة كانت تخزّن الحقل باسم weekdays
  const rawDaysSource = Array.isArray(obj.days)
    ? obj.days
    : Array.isArray(obj.weekdays)
      ? obj.weekdays
      : null;
  const rawDays = rawDaysSource ?? DEFAULT_SCHEDULE.days;
  const days = Array.from(
    new Set(
      rawDays
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
    ),
  ).sort((a, b) => a - b);
  const rawHolidays = Array.isArray(obj.holidays) ? obj.holidays : [];
  const holidays = Array.from(
    new Set(
      rawHolidays
        .filter((h): h is string => typeof h === "string" && /^\d{4}-\d{2}-\d{2}$/.test(h)),
    ),
  ).sort();
  return {
    days: days.length > 0 ? days : [...DEFAULT_SCHEDULE.days],
    holidays,
  };
}

export function loadSchedule(): ScheduleConfig {
  return normalizeSchedule(readJson<unknown>(SCHEDULE_KEY, DEFAULT_SCHEDULE));
}

export function saveSchedule(config: ScheduleConfig): ScheduleConfig {
  const clean = normalizeSchedule(config);
  try {
    lsSet(SCHEDULE_KEY, JSON.stringify(clean));
  } catch {
    // إن امتلأ التخزين يبقى الجدول بالجلسة دون كسر الواجهة
  }
  return clean;
}

const formatIsoLocal = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function buildChapterDates(
  startIso: string,
  count: number,
  schedule: ScheduleConfig,
): string[] {
  if (count <= 0) return [];
  const clean = normalizeSchedule(schedule);
  const allowed = new Set(clean.days);
  const holidays = new Set(clean.holidays);
  const base = /^\d{4}-\d{2}-\d{2}$/.test(startIso)
    ? new Date(`${startIso}T12:00:00`)
    : new Date();
  base.setHours(12, 0, 0, 0);
  const out: string[] = [];
  const maxSteps = Math.max(400, count * 60 + 400);
  const cursor = new Date(base.getTime());
  for (let step = 0; step < maxSteps && out.length < count; step++) {
    const iso = formatIsoLocal(cursor);
    if (allowed.has(cursor.getDay()) && !holidays.has(iso)) {
      out.push(iso);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  // شبكة أمان: لو نفدت المحاولات قبل بلوغ العدد (أيام مسموحة نادرة
  // أو عطل ممتدة) نكمل من اليوم التالي لآخر تاريخ بدل تكرار القديم.
  let guard = 0;
  while (out.length < count && guard < count * 4 + 60) {
    const iso = formatIsoLocal(cursor);
    if (!out.includes(iso)) out.push(iso);
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return out;
}

/** تواريخ حصص الأسبوع القادم (يبدأ الأحد): أيام الحصص الأسبوعية
 * المختارة داخل ذلك الأسبوع وحده، مع تخطي العطل المستثناة. */
export function buildWeekDates(schedule: ScheduleConfig, fromIso?: string): string[] {
  const clean = normalizeSchedule(schedule);
  const allowed = new Set(clean.days);
  const holidays = new Set(clean.holidays);
  const base = fromIso && /^\d{4}-\d{2}-\d{2}$/.test(fromIso)
    ? new Date(`${fromIso}T12:00:00`)
    : new Date();
  base.setHours(12, 0, 0, 0);
  // الأحد القادم بصرامة: إن اليوم الأحد فالأسبوع القادم يبدأ بعد 7 أيام
  const untilSunday = (7 - base.getDay()) % 7 || 7;
  const sunday = new Date(base.getTime());
  sunday.setDate(sunday.getDate() + untilSunday);
  const out: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday.getTime());
    d.setDate(d.getDate() + i);
    const iso = formatIsoLocal(d);
    if (allowed.has(d.getDay()) && !holidays.has(iso)) out.push(iso);
  }
  return out;
}

/* ---------- التخزين المؤقت لأقسام التوليد ---------- */

type GenCacheMap = Record<string, { v: unknown; t: number }>;

function readGenCache(): GenCacheMap {
  const parsed = readJson<unknown>(GENCACHE_KEY, {});
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as GenCacheMap)
    : {};
}

function getCachedValue<T>(key: string, validate: (v: unknown) => T | null): T | null {
  const cache = readGenCache();
  const entry = cache[key];
  if (!entry) return null;
  return validate(entry.v);
}

function setCachedValue(key: string, value: unknown): void {
  const cache = readGenCache();
  cache[key] = { v: value, t: Date.now() };
  const keys = Object.keys(cache);
  if (keys.length > MAX_GENCACHE_ENTRIES) {
    keys
      .sort((a, b) => (cache[a]?.t ?? 0) - (cache[b]?.t ?? 0))
      .slice(0, keys.length - MAX_GENCACHE_ENTRIES)
      .forEach((k) => {
        delete cache[k];
      });
  }
  try {
    lsSet(GENCACHE_KEY, JSON.stringify(cache));
  } catch {
    // التخزين المؤقت اختياري، لا يعطّل توليد الخطة
  }
}

/* ---------- التخزين الداخلي للخطط والترويسة والمؤشرات ---------- */

function readPlans(): PlanRow[] {
  const parsed = readJson<unknown>(PLANS_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (p): p is PlanRow =>
      !!p &&
      typeof p === "object" &&
      typeof (p as PlanRow).id === "number" &&
      typeof (p as PlanRow).grade === "number" &&
      typeof (p as PlanRow).chapter === "string" &&
      !!(p as PlanRow).data &&
      typeof (p as PlanRow).data === "object",
  );
}

function writePlans(plans: PlanRow[]): void {
  lsSet(PLANS_KEY, JSON.stringify(plans));
}

function isPlanRow(p: unknown): p is PlanRow {
  return !!p && typeof p === "object" &&
    typeof (p as PlanRow).id === "number" &&
    typeof (p as PlanRow).grade === "number" &&
    typeof (p as PlanRow).chapter === "string" &&
    !!(p as PlanRow).data && typeof (p as PlanRow).data === "object";
}

function readTrash(): TrashRow[] {
  const parsed = readJson<unknown>(TRASH_KEY, []);
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<number>();
  return parsed
    .filter((x): x is TrashRow =>
      !!x && typeof x === "object" && isPlanRow((x as TrashRow).plan) &&
      typeof (x as TrashRow).deletedAt === "string")
    .filter((x) => (seen.has(x.plan.id) ? false : (seen.add(x.plan.id), true)))
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

function writeTrash(trash: TrashRow[]): void {
  lsSet(TRASH_KEY, JSON.stringify(trash));
}

function readPointers(): Record<string, StoredPointer> {
  const parsed = readJson<unknown>(POINTERS_KEY, {});
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: Record<string, StoredPointer> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (v && typeof v === "object") {
      const p = v as { nextIndex?: unknown; lastTopicId?: unknown; legacy?: unknown };
      if (typeof p.nextIndex === "number" && Number.isFinite(p.nextIndex)) {
        out[k] = {
          nextIndex: Math.max(0, Math.trunc(p.nextIndex)),
          lastTopicId: typeof p.lastTopicId === "string" && p.lastTopicId ? p.lastTopicId : null,
          ...(p.legacy ? { legacy: true } : {}),
        };
      }
    }
  }
  return out;
}

function writePointers(pointers: Record<string, StoredPointer>): void {
  lsSet(POINTERS_KEY, JSON.stringify(pointers));
}

function normalizeHeader(raw: unknown, fallbackSchool: string): SheetHeader | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const str = (v: unknown, def = "") => (typeof v === "string" ? v : def);
  return {
    right1: str(obj.right1, DEFAULT_HEADER.right1),
    right2: str(obj.right2, DEFAULT_HEADER.right2),
    right3: str(obj.right3, ""),
    title: str(obj.title, DEFAULT_HEADER.title),
    subtitle: str(obj.subtitle, ""),
    leftExtra: str(obj.leftExtra, ""),
    school: "school" in obj ? str(obj.school, "") : fallbackSchool,
    footerRight: str(obj.footerRight, ""),
    footerLeft: str(obj.footerLeft, ""),
    footerNote: str(obj.footerNote, ""),
  };
}

/* ---------- تخزين ملفات الخطة السنوية (IndexedDB + بدائل آمنة) ---------- */

function readAnnualMeta(): AnnualMeta[] {
  const parsed = readJson<unknown>(ANNUAL_META_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (x): x is AnnualMeta =>
      !!x &&
      typeof x === "object" &&
      typeof (x as AnnualMeta).id === "number" &&
      typeof (x as AnnualMeta).grade === "number" &&
      typeof (x as AnnualMeta).name === "string",
  );
}

function writeAnnualMeta(list: AnnualMeta[]): void {
  lsSet(ANNUAL_META_KEY, JSON.stringify(list));
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function openAnnualDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(ANNUAL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ANNUAL_STORE_NAME)) {
        db.createObjectStore(ANNUAL_STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

async function idbPutAnnual(id: number, bytes: Uint8Array, contentType: string): Promise<void> {
  try {
    const db = await openAnnualDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ANNUAL_STORE_NAME, "readwrite");
      tx.objectStore(ANNUAL_STORE_NAME).put({ id, bytes, contentType });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error("IndexedDB write failed"));
      };
    });
    return;
  } catch {
    if (bytes.byteLength <= MAX_LOCAL_ANNUAL_BYTES) {
      try {
        lsSet(
          `${ANNUAL_BIN_PREFIX}${id}`,
          JSON.stringify({ contentType, dataBase64: bytesToBase64(bytes) }),
        );
        return;
      } catch {
        // يسقط للذاكرة فقط عند امتلاء localStorage
      }
    }
    throw new Error(
      "تعذر حفظ ملف الخطة السنوية على هذا الجهاز (التخزين غير متاح أو ممتلئ)، فلم يُضف الملف. حرّر مساحة أو افتح الصفحة في متصفح عادي ثم أعد المحاولة.",
    );
  }
}

async function idbGetAnnual(
  id: number,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  try {
    const db = await openAnnualDb();
    const rec = await new Promise<{ bytes: Uint8Array; contentType: string } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(ANNUAL_STORE_NAME, "readonly");
        const req = tx.objectStore(ANNUAL_STORE_NAME).get(id);
        req.onsuccess = () => {
          db.close();
          resolve(req.result as { bytes: Uint8Array; contentType: string } | undefined);
        };
        req.onerror = () => {
          db.close();
          reject(req.error ?? new Error("IndexedDB read failed"));
        };
      },
    );
    if (rec?.bytes) {
      const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
      return { bytes, contentType: rec.contentType || "application/pdf" };
    }
  } catch {
    // يجرّب البدائل بالأسفل
  }
  const fallback = readJson<{ contentType?: string; dataBase64?: string } | null>(
    `${ANNUAL_BIN_PREFIX}${id}`,
    null,
  );
  if (fallback?.dataBase64) {
    return {
      bytes: base64ToBytes(fallback.dataBase64),
      contentType: fallback.contentType || "application/pdf",
    };
  }
  return null;
}

async function idbDeleteAnnual(id: number): Promise<void> {
  const cachedUrl = annualUrlCache.get(id);
  if (cachedUrl) {
    URL.revokeObjectURL(cachedUrl);
    annualUrlCache.delete(id);
  }
  lsRemove(`${ANNUAL_BIN_PREFIX}${id}`);
  try {
    const db = await openAnnualDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ANNUAL_STORE_NAME, "readwrite");
      tx.objectStore(ANNUAL_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // لا شي إضافي
  }
}

async function getAnnualUrl(meta: AnnualMeta): Promise<string> {
  const existing = annualUrlCache.get(meta.id);
  if (existing) return existing;
  const bin = await idbGetAnnual(meta.id);
  if (!bin) return "";
  const url = URL.createObjectURL(
    new Blob([bin.bytes as BlobPart], { type: bin.contentType || meta.contentType || "application/pdf" }),
  );
  annualUrlCache.set(meta.id, url);
  return url;
}

/* ---------- استدعاء Gemini الاختياري عند وجود مفتاح ---------- */

function lessonContext(a: DraftArgs): string {
  const grade = a.grade === 3 ? "الثالث متوسط (الإنسان وصحته)" : "السادس العلمي";
  return `مدرّس أحياء عراقي يكتب خطة يومية وزارية لل${grade}. الفصل: ${a.chapter}. مواضيع اليوم فقط: ${a.topics.join("، ")} (بقية الفصل دروس أخرى لا تفصّلها). نوع الحصة: ${a.lessonType}. مصطلحات الكتاب العراقي كما هي (التشجرات، السايتوبلازم، النطف والبيوض)، لا خارج المنهج ولا أرقام صفحات أو أشكال. فصحى كثيفة وحدود الكلمات صارمة لا تتجاوزها حتى تدخل الخطة ورقة A4 واحدة، مسافة قبل « وبعد » والترقيم ملتصق بما قبله، بلا عناوين أقسام داخل النصوص.`;
}

function draftPrompt(a: DraftArgs): string {
  return `${lessonContext(a)}

- الأهداف السلوكية قابلة للملاحظة والقياس: «أن يعرّف/يعدد/يقارن/يرسم/يوضح الطالب…» وخمسة أهداف تغطي المواضيع المختارة.
- تنفيذ الدرس عملي: ماذا يشرح المدرّس، ماذا يرسم أو يعرض، وأسئلة مناقشة أثناء العرض، بترتيب المواضيع. لا تنسخ نص الكتاب حرفيًا؛ اكتب خطوات تدريس.
- إن كانت الحصة عملية فاجعل العرض فحصًا وتشريحًا أو شرائح مجهرية بحسب الموضوع، وإن كانت امتحانًا فاجعله ترتيب الامتحان ومراجعة سريعة قبله.
`;
}

/**
 * استدعاء Gemini السريع: نموذج gemini-3.5-flash-lite (القديم
 * gemini-2.5-flash تقاعد للمفاتيح الجديدة ويرجع 404)، بلا
 * thinkingConfig، وسقف إخراج لكل قسم على كدّه (512 للرأس
 * والذيل، 768 لتنفيذ الدرس وإعادة الصياغة)، ومهلة 12 ثانية
 * ومحاولة واحدة بس، وقاطع دائرة يفتح عند أول فشل حاسم
 * (400/401/403/404/429 أو مهلة) فيسقط كل قسم بعده فورًا
 * للبديل المحلي الكامل بلا شبكة بدل تعليق التوليد. المفتاح
 * يروح بترويسة x-goog-api-key لا بالرابط.
 */
const GEMINI_TIMEOUT_MS = 12_000;
const GEMINI_ATTEMPTS = 1;

async function callGeminiText(
  prompt: string, apiKey: string, jsonMode: boolean, maxOutputTokens: number,
): Promise<string> {
  if (geminiCircuitOpen) {
    throw new Error("Gemini متوقف هالجلسة بعد فشل سابق — البديل المحلي");
  }
  if (geminiCooldownUntil > Date.now()) {
    throw new Error("Gemini مهدّأ مؤقتًا بعد تعثّر — البديل المحلي");
  }
  let lastError: Error = new Error("تعثّر الاتصال بخدمة Gemini");
  for (let attempt = 1; attempt <= GEMINI_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
    try {
      const res = await fetch(GEMINI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            ...(jsonMode ? { responseMimeType: "application/json" } : {}),
            temperature: 0.45,
            maxOutputTokens,
          },
        }),
      });
      if (!res.ok) {
        if ([400, 401, 403, 404].includes(res.status)) {
          geminiCircuitOpen = true;
        } else if (res.status === 429) {
          // مزدحم مؤقتًا: تهدئة بدل قفل الجلسة، واحترام retry-after إن وصل
          const retryAfter = Number(res.headers.get("retry-after") ?? 0);
          noteGeminiSoftFail(Math.max(
            GEMINI_429_COOLDOWN_MS,
            Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1_000 : 0,
          ));
        }
        // مفتاح مرفوض ما يتصلّح بإعادة المحاولة؛ نرجع فورًا للبديل المحلي
        if (res.status === 401 || res.status === 403) {
          throw new Error("مفتاح Gemini غير صالح أو مرفوض");
        }
        throw new Error(res.status === 429
          ? "خدمة الكتابة مزدحمة هالمرة (429)"
          : `تعثّر الاتصال بخدمة Gemini (${res.status})`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
      if (!text) throw new Error("رد خدمة الكتابة وصل فارغًا");
      // نجح الطلب: المفتاح والدائرة سليمان، فما يبقى أثر تعثّر قديم
      geminiCooldownUntil = 0;
      geminiSoftFails = 0;
      return text;
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        // مهلة مو مفتاح مرفوض: تهدئة قصيرة، وتصير حاسمة إذا تكرّرت
        noteGeminiSoftFail(GEMINI_TIMEOUT_COOLDOWN_MS);
      }
      lastError = e instanceof Error && e.name === "AbortError"
        ? new Error("خدمة الكتابة ما ردّت ضمن 12 ثانية")
        : e instanceof Error ? e : new Error(String(e));
      if (/غير صالح أو مرفوض/.test(lastError.message)) break;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw lastError;
}


function parseJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("رد خدمة الكتابة بصيغة غير مقروءة");
  }
  return parsed as Record<string, unknown>;
}

/* ---------- النسخة الاحتياطية المستقلة بصيغة JSON (بلا أسرار) ---------- */

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const MAX_BACKUP_CHARS = MAX_BACKUP_BYTES;

export async function exportStandaloneBackup(): Promise<{
  json: string;
  filename: string;
  counts: {
    plans: number;
    trash: number;
    pointers: number;
    holidays: number;
    annual: number;
    annualSkipped: number;
  };
}> {
  const plans = readPlans();
  const schoolRaw = (lsGet(SCHOOL_KEY) ?? "").trim();
  const school =
    schoolRaw || plans.find((p) => (p.data.school ?? "").trim())?.data.school.trim() || "";
  const header = normalizeHeader(readJson<unknown>(HEADER_KEY, null), school);
  const pointers = readPointers();
  const schedule = loadSchedule();

  const trash = readTrash();
  const payload: StandaloneBackup = {
    app: "raad-lesson-plan",
    version: 1,
    exportedAt: new Date().toISOString(),
    plans,
    trash,
    header,
    school,
    pointers,
    schedule,
    annualFiles: [],
  };

  // تأكيد أمني صارم: لا أسرار ولا تخزين مؤقت داخل النسخة الاحتياطية
  const record = payload as unknown as Record<string, unknown>;
  for (const secretKey of SECRET_KEYS) {
    delete record[secretKey];
  }
  delete record[GENCACHE_KEY];
  delete record.gencache;

  // ملفات الخطة السنوية (PDF) تنحفظ مع النسخة الاحتياطية مثلها مثل الخطط،
  // وبميزانية حجم تخلّي الملف الناتج تحت حد الاستيراد (50 ميغابايت) —
  // لو الملفات أكبر من الحد تنشال الكبيرة وتُترك الصغيرة.
  const annualFiles: AnnualBackupFile[] = [];
  let annualSkipped = 0;
  let budget = MAX_BACKUP_CHARS - 1024 * 1024 - JSON.stringify(payload, null, 2).length;
  for (const m of readAnnualMeta().sort((a, b) => b.id - a.id)) {
    const bin = await idbGetAnnual(m.id);
    if (!bin || !bin.bytes || bin.bytes.byteLength === 0) continue;
    const entry: AnnualBackupFile = {
      id: m.id,
      grade: m.grade === 6 ? 6 : 3,
      name: m.name,
      contentType: m.contentType || bin.contentType || "application/pdf",
      dataBase64: bytesToBase64(bin.bytes),
    };
    const cost = entry.dataBase64.length + JSON.stringify({ ...entry, dataBase64: "" }).length + 16;
    if (cost > budget) {
      annualSkipped += 1;
      continue;
    }
    budget -= cost;
    annualFiles.push(entry);
  }
  payload.annualFiles = annualFiles;

  const json = JSON.stringify(payload, null, 2);
  const day = formatIsoLocal(new Date());
  return {
    json,
    filename: `raad-lesson-plan-backup-${day}.json`,
    counts: {
      plans: plans.length,
      trash: trash.length,
      pointers: Object.keys(pointers).length,
      holidays: schedule.holidays.length,
      annual: annualFiles.length,
      annualSkipped,
    },
  };
}

export async function importStandaloneBackup(
  rawJson: string,
  mode: "merge" | "replace",
): Promise<{ plans: number; pointers: number; mergedAdded: number; annualAdded: number }> {
  if (rawJson.length > MAX_BACKUP_CHARS) {
    throw new Error("حجم ملف النسخة الاحتياطية أكبر من الحد المسموح (50 ميغابايت).");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("الملف ليس ملف JSON صالحًا.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("صيغة ملف النسخة الاحتياطية غير صحيحة.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.app !== "raad-lesson-plan" || obj.version !== 1) {
    throw new Error("هذا الملف ليس نسخة احتياطية من برنامج الخطة اليومية.");
  }
  if (!Array.isArray(obj.plans)) {
    throw new Error("ملف النسخة الاحتياطية يفتقد قائمة الخطط.");
  }

  // إزالة أي مفاتيح سرية إن حاول ملف خارجي تمريرها
  for (const secretKey of SECRET_KEYS) {
    delete obj[secretKey];
  }

  const incomingPlans = obj.plans.filter(
    (p): p is PlanRow =>
      !!p &&
      typeof p === "object" &&
      typeof (p as PlanRow).grade === "number" &&
      typeof (p as PlanRow).chapter === "string" &&
      !!(p as PlanRow).data &&
      typeof (p as PlanRow).data === "object",
  );
  const hasTrashField = Array.isArray(obj.trash);
  const incomingTrash: TrashRow[] = hasTrashField
    ? (obj.trash as unknown[])
        .filter((x): x is TrashRow =>
          !!x && typeof x === "object" &&
          !!(x as TrashRow).plan && typeof (x as TrashRow).plan === "object" &&
          typeof (x as TrashRow).plan.grade === "number" &&
          typeof (x as TrashRow).plan.chapter === "string" &&
          !!(x as TrashRow).plan.data && typeof (x as TrashRow).plan.data === "object")
        .map((x) => ({
          plan: {
            ...x.plan,
            id: typeof x.plan.id === "number" && Number.isFinite(x.plan.id) && x.plan.id > 0 ? x.plan.id : 0,
            title: typeof x.plan.title === "string" ? x.plan.title : x.plan.data.title || x.plan.chapter,
            lessonDate: typeof x.plan.lessonDate === "string" ? x.plan.lessonDate : "",
            updatedAt: typeof x.plan.updatedAt === "string" ? x.plan.updatedAt : new Date().toISOString(),
          },
          deletedAt: typeof x.deletedAt === "string" ? x.deletedAt : new Date().toISOString(),
        }))
    : [];
  const incomingSchool = typeof obj.school === "string" ? obj.school.trim() : "";
  const incomingHeader = normalizeHeader(obj.header, incomingSchool);
  const incomingSchedule = obj.schedule ? normalizeSchedule(obj.schedule) : null;

  const incomingPointers: Record<string, StoredPointer> = {};
  if (obj.pointers && typeof obj.pointers === "object" && !Array.isArray(obj.pointers)) {
    for (const [k, v] of Object.entries(obj.pointers as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        const pv = v as { nextIndex?: unknown; lastTopicId?: unknown; legacy?: unknown };
        if (typeof pv.nextIndex === "number" && Number.isFinite(pv.nextIndex)) {
          incomingPointers[k] = {
            nextIndex: Math.max(0, Math.trunc(pv.nextIndex)),
            lastTopicId:
              typeof pv.lastTopicId === "string" && pv.lastTopicId ? pv.lastTopicId : null,
            ...(pv.legacy ? { legacy: true } : {}),
          };
        }
      }
    }
  }

  // ملفات الخطة السنوية داخل النسخة: نتحقق من كل ملف ونفكّ ترميزه مرة واحدة فقط
  const hasAnnualFilesField = Array.isArray(obj.annualFiles);
  const incomingAnnual: Array<{
    id: number;
    grade: number;
    name: string;
    contentType: string;
    bytes: Uint8Array;
  }> = [];
  if (hasAnnualFilesField) {
    for (const item of obj.annualFiles as unknown[]) {
      if (!item || typeof item !== "object") continue;
      const f = item as Record<string, unknown>;
      if (typeof f.name !== "string" || !f.name.trim()) continue;
      if (typeof f.dataBase64 !== "string" || f.dataBase64.length === 0) continue;
      let bytes: Uint8Array;
      try {
        bytes = base64ToBytes(f.dataBase64);
      } catch {
        continue;
      }
      if (bytes.byteLength === 0) continue;
      incomingAnnual.push({
        id: typeof f.id === "number" && Number.isFinite(f.id) && f.id > 0 ? Math.trunc(f.id) : 0,
        grade: f.grade === 6 ? 6 : 3,
        name: f.name.trim().slice(0, 200),
        contentType:
          typeof f.contentType === "string" && f.contentType ? f.contentType : "application/pdf",
        bytes,
      });
    }
  }

  if (mode === "replace") {
    const cleanPlans = incomingPlans.map((p, idx) => ({
      ...p,
      id: typeof p.id === "number" && Number.isFinite(p.id) && p.id > 0 ? p.id : idx + 1,
      title: typeof p.title === "string" ? p.title : p.data.title || p.chapter,
      lessonDate: typeof p.lessonDate === "string" ? p.lessonDate : "",
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
    }));
    // Atomic replace: write new annual files under fresh ids first,
    // then plans/pointers/header, then swap the annual index last,
    // and only then delete the old files. Any failure before the
    // index swap leaves the previous state intact.
    const oldAnnualMeta = hasAnnualFilesField ? readAnnualMeta() : [];
    const replacedAnnual: AnnualMeta[] = [];
    if (hasAnnualFilesField) {
      const usedAnnualIds = new Set<number>(oldAnnualMeta.map((m) => m.id));
      let annualNextId = Math.max(0, ...oldAnnualMeta.map((m) => m.id)) + 1;
      for (const f of incomingAnnual) {
        let id = annualNextId;
        while (usedAnnualIds.has(id)) id += 1;
        usedAnnualIds.add(id);
        annualNextId = id + 1;
        await idbPutAnnual(id, f.bytes, f.contentType);
        replacedAnnual.push({ id, grade: f.grade, name: f.name, contentType: f.contentType });
      }
    }
    // السلة: النسخة الجديدة تحمل سلتها، والقديمة بلا حقل سلة تُبقي
    // سلة الجهاز كما هي؛ معرّفات السلة تُعاد ترقيمها عند أي تصادم
    // مع خطط الاستبدال حتى لا يلتبس استرجاع خطة بأخرى.
    const baseTrash = hasTrashField ? incomingTrash : readTrash();
    let trashNextId = cleanPlans.reduce((m, p) => Math.max(m, p.id), 0) + 1;
    const usedReplaceIds = new Set(cleanPlans.map((p) => p.id));
    const cleanTrash = baseTrash.map((x) => {
      let id = x.plan.id;
      if (!id || usedReplaceIds.has(id)) id = trashNextId++;
      else trashNextId = Math.max(trashNextId, id + 1);
      usedReplaceIds.add(id);
      return { ...x, plan: { ...x.plan, id } };
    });
    writePlans(cleanPlans);
    writeTrash(cleanTrash);
    writePointers(incomingPointers);
    if (incomingHeader) {
      lsSet(HEADER_KEY, JSON.stringify(incomingHeader));
    } else {
      lsRemove(HEADER_KEY);
    }
    lsSet(SCHOOL_KEY, (incomingHeader?.school ?? incomingSchool).trim());
    if (incomingSchedule) {
      saveSchedule(incomingSchedule);
    }
    if (hasAnnualFilesField) {
      writeAnnualMeta(replacedAnnual);
      for (const m of oldAnnualMeta) {
        await idbDeleteAnnual(m.id);
      }
    }

    return {
      plans: cleanPlans.length,
      pointers: Object.keys(incomingPointers).length,
      mergedAdded: cleanPlans.length,
      annualAdded: replacedAnnual.length,
    };
  }

  // وضع الدمج: تجنب التكرار وتقديم المؤشر للأعلى فقط
  const existingPlans = readPlans();
  const existingTrash = readTrash();
  let nextId = Math.max(
    existingPlans.reduce((m, p) => Math.max(m, p.id), 0),
    existingTrash.reduce((m, x) => Math.max(m, x.plan.id), 0),
  ) + 1;
  const usedIds = new Set([
    ...existingPlans.map((p) => p.id),
    ...existingTrash.map((x) => x.plan.id),
  ]);
  const sig = (p: PlanRow) =>
    JSON.stringify({
      g: p.grade,
      c: p.chapter,
      d: p.lessonDate,
      t: p.title,
      b: p.data.batchId ?? "",
      bi: p.data.batchIndex ?? -1,
      topics: p.data.topics,
    });
  const seenSigs = new Set(existingPlans.map(sig));
  let mergedAdded = 0;

  const finalPlans = [...existingPlans];
  for (const p of incomingPlans) {
    const normalized: PlanRow = {
      ...p,
      id: typeof p.id === "number" && p.id > 0 ? p.id : 0,
      title: typeof p.title === "string" ? p.title : p.data.title || p.chapter,
      lessonDate: typeof p.lessonDate === "string" ? p.lessonDate : "",
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
    };
    const s = sig(normalized);
    if (seenSigs.has(s)) continue;
    seenSigs.add(s);
    if (!normalized.id || usedIds.has(normalized.id)) {
      normalized.id = nextId++;
    } else {
      nextId = Math.max(nextId, normalized.id + 1);
    }
    usedIds.add(normalized.id);
    finalPlans.push(normalized);
    mergedAdded += 1;
  }
  finalPlans.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  writePlans(finalPlans);

  // سلة النسخة تُدمج دون تكرار: نفس بصمة خطة موجودة (حية أو
  // بالسلة) تُتخطى، والمعرّف المتصادم يُعاد ترقيمه.
  const trashSigs = new Set([...finalPlans.map(sig), ...existingTrash.map((x) => sig(x.plan))]);
  const mergedTrash = [...existingTrash];
  for (const x of incomingTrash) {
    const s = sig(x.plan);
    if (trashSigs.has(s)) continue;
    trashSigs.add(s);
    let id = x.plan.id;
    if (!id || usedIds.has(id)) id = nextId++;
    else nextId = Math.max(nextId, id + 1);
    usedIds.add(id);
    mergedTrash.push({ ...x, plan: { ...x.plan, id } });
  }
  if (mergedTrash.length !== existingTrash.length) {
    mergedTrash.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    writeTrash(mergedTrash);
  }

  const existingPointers = readPointers();
  const mergedPointers: Record<string, StoredPointer> = { ...existingPointers };
  for (const [k, v] of Object.entries(incomingPointers)) {
    const cur = mergedPointers[k];
    if (!cur || v.nextIndex > cur.nextIndex) {
      mergedPointers[k] = v;
    }
  }
  writePointers(mergedPointers);

  const existingSchool = (lsGet(SCHOOL_KEY) ?? "").trim();
  const existingHeader = normalizeHeader(readJson<unknown>(HEADER_KEY, null), existingSchool);
  if (!existingHeader && incomingHeader) {
    lsSet(HEADER_KEY, JSON.stringify(incomingHeader));
  } else if (existingHeader && !existingHeader.school.trim() && (incomingHeader?.school ?? incomingSchool).trim()) {
    lsSet(
      HEADER_KEY,
      JSON.stringify({
        ...existingHeader,
        school: (incomingHeader?.school ?? incomingSchool).trim(),
      }),
    );
  }
  if (!existingSchool && (incomingHeader?.school ?? incomingSchool).trim()) {
    lsSet(SCHOOL_KEY, (incomingHeader?.school ?? incomingSchool).trim());
  }

  if (incomingSchedule) {
    const curSchedule = loadSchedule();
    const mergedHolidays = Array.from(
      new Set([...curSchedule.holidays, ...incomingSchedule.holidays]),
    ).sort();
    saveSchedule({
      days: curSchedule.days.length ? curSchedule.days : incomingSchedule.days,
      holidays: mergedHolidays,
    });
  }

  // الخطة السنوية: تُضاف الملفات الجديدة فقط؛ نفس الصف والاسم تتجاهل
  const existingAnnual = readAnnualMeta();
  const seenAnnual = new Set(existingAnnual.map((m) => `${m.grade}|${m.name}`));
  const mergedAnnual = [...existingAnnual];
  const usedAnnualIds = new Set(existingAnnual.map((m) => m.id));
  let annualNextId = existingAnnual.reduce((mx, m) => Math.max(mx, m.id), 0) + 1;
  let annualAdded = 0;
  for (const f of incomingAnnual) {
    const key = `${f.grade}|${f.name}`;
    if (seenAnnual.has(key)) continue;
    seenAnnual.add(key);
    let id = f.id > 0 && !usedAnnualIds.has(f.id) ? f.id : annualNextId;
    while (usedAnnualIds.has(id)) id += 1;
    usedAnnualIds.add(id);
    annualNextId = Math.max(annualNextId, id + 1);
    await idbPutAnnual(id, f.bytes, f.contentType);
    mergedAnnual.push({ id, grade: f.grade, name: f.name, contentType: f.contentType });
    annualAdded += 1;
  }
  if (annualAdded > 0) writeAnnualMeta(mergedAnnual);

  return {
    plans: finalPlans.length,
    pointers: Object.keys(mergedPointers).length,
    mergedAdded,
    annualAdded,
  };
}

/* ---------- واجهة localApi المطابقة لإجراءات الخادم ---------- */

export const localApi = {
  async listAll(_args: Record<string, never> = {}): Promise<ListAllResponse> {
    const plans = readPlans().sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const schoolRaw = (lsGet(SCHOOL_KEY) ?? "").trim();
    const school =
      schoolRaw || plans.find((p) => (p.data.school ?? "").trim())?.data.school.trim() || "";
    const header = normalizeHeader(readJson<unknown>(HEADER_KEY, null), school);
    const pointers = readPointers();
    const metas = readAnnualMeta().sort((a, b) => b.id - a.id);
    const annual = await Promise.all(
      metas.map(async (m) => ({
        ...m,
        url: await getAnnualUrl(m),
      })),
    );
    return {
      plans,
      trash: readTrash(),
      annual,
      school,
      pointers,
      header,
    };
  },

  async generateHead(
    args: DraftArgs,
  ): Promise<{ title: string; specialGoal: string; objectives: string[]; cached: boolean }> {
    const cacheKey = hashKey(["head", args.grade, args.chapter, args.topics, args.lessonType]);
    if (!args.force) {
      const hit = getCachedValue(cacheKey, (v) => {
        if (!v || typeof v !== "object") return null;
        const o = v as { title?: unknown; specialGoal?: unknown; objectives?: unknown };
        if (
          typeof o.title === "string" &&
          typeof o.specialGoal === "string" &&
          Array.isArray(o.objectives)
        ) {
          return {
            title: o.title,
            specialGoal: o.specialGoal,
            objectives: o.objectives.filter((x): x is string => typeof x === "string"),
          };
        }
        return null;
      });
      if (hit) return { ...hit, cached: true };
    }

    const key = getGeminiApiKey();
    if (!key) {
      return { ...localHead(args.topics, args.chapter, args.lessonType), cached: false };
    }

    const prompt = `${lessonContext(args)}\n\nأعد JSON فقط بهذه المفاتيح: {"title": string (8 كلمات كحد أقصى), "specialGoal": string (20 كلمة كحد أقصى), "objectives": string[] (5 أهداف سلوكية قابلة للقياس بصيغة «أن يعرّف/يعدد/يقارن/يرسم/يوضح الطالب…» كل هدف 14 كلمة كحد أقصى ودون ترقيم)}.`;
    let obj: Record<string, unknown>;
    try {
      obj = parseJsonObject(await callGeminiText(prompt, key, true, 512));
    } catch {
      // بديل محلي كامل بلا تخزين مؤقت، حتى محاولة لاحقة بمفتاح
      // شغّال ما ترجع لها الصياغة المحلية من الذاكرة
      return { ...localHead(args.topics, args.chapter, args.lessonType), cached: false };
    }
    const result = {
      title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : args.topics.join(" + "),
      specialGoal:
        typeof obj.specialGoal === "string" && obj.specialGoal.trim()
          ? obj.specialGoal.trim()
          : localHead(args.topics, args.chapter, args.lessonType).specialGoal,
      objectives: Array.isArray(obj.objectives) && obj.objectives.some((x) => typeof x === "string" && x.trim())
        ? obj.objectives.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 6)
        : localHead(args.topics, args.chapter, args.lessonType).objectives,
    };
    setCachedValue(cacheKey, result);
    return { ...result, cached: false };
  },

  async generateTail(
    args: DraftArgs,
  ): Promise<{ homework: string; cached: boolean }> {
    // التقويم برا الذكاء من v1.10.0: أسئلته وزارية حقيقية من بنك
    // raad بالواجهة (ministerialEval.ts)، والذكاء للواجب البيتي وحده.
    // مفتاح الكاش tail2 حتى ما ترجع صياغة قديمة بيها تقويم مخترع.
    const cacheKey = hashKey(["tail2", args.grade, args.chapter, args.topics, args.lessonType]);
    if (!args.force) {
      const hit = getCachedValue(cacheKey, (v) => {
        if (!v || typeof v !== "object") return null;
        const o = v as { homework?: unknown };
        if (typeof o.homework === "string" && o.homework.trim()) {
          return { homework: o.homework };
        }
        return null;
      });
      if (hit) return { ...hit, cached: true };
    }

    const key = getGeminiApiKey();
    if (!key) {
      return { ...localTail(args.topics, args.chapter, args.lessonType), cached: false };
    }

    const prompt = `${lessonContext(args)}\n\nأعد JSON فقط بهذه المفاتيح: {"homework": string (20 كلمة كحد أقصى، محدد من الكتاب أو أسئلة الفصل، وبيه رسم مع التأشير إن ناسب الموضوع)}`;
    let obj: Record<string, unknown>;
    try {
      obj = parseJsonObject(await callGeminiText(prompt, key, true, 512));
    } catch {
      return { ...localTail(args.topics, args.chapter, args.lessonType), cached: false };
    }
    const fallback = localTail(args.topics, args.chapter, args.lessonType);
    const result = {
      homework: typeof obj.homework === "string" && obj.homework.trim() ? obj.homework.trim() : fallback.homework,
    };
    setCachedValue(cacheKey, result);
    return { ...result, cached: false };
  },

  async generatePart(args: PartArgs): Promise<{ text: string; cached: boolean }> {
    const cacheKey = hashKey([
      "part",
      args.grade,
      args.chapter,
      args.topics,
      args.lessonType,
      args.group,
      args.index,
      args.count,
    ]);
    if (!args.force) {
      const hit = getCachedValue(cacheKey, (v) => (typeof v === "string" && v ? v : null));
      if (hit) return { text: hit, cached: true };
    }

    const key = getGeminiApiKey();
    if (!key) {
      return {
        text: localPart(args.group, args.chapter, args.lessonType, args.index, args.count),
        cached: false,
      };
    }

    const n = args.topics.length;
    const words =
      args.lessonType === "امتحان"
        ? 120
        : n <= 1
          ? 150
          : n === 2
            ? 82
            : n === 3
              ? 66
              : n === 4
                ? 56
                : n === 5
                  ? 48
                  : 42;
    const prompt = `${lessonContext(args)}\n\nاكتب فقرة تنفيذ الدرس ${args.count > 1 ? `للموضوع ${args.index + 1} من ${args.count} فقط: ${args.group.join("، ")} (بقية المواضيع لها فقراتها)` : `لمواضيع الدرس: ${args.group.join("، ")}`}. عنوان الموضوع وحده في سطر، ثم فقرة واحدة ${words} كلمة كحد أقصى لا تتجاوزه بصيغة المدرّس: ماذا يشرح، ماذا يرسم على السبورة أو يعرض، سؤالا مناقشة أثناء العرض، والنقطة المهمة امتحانيًا إن وُجدت. لا تنسخ نص الكتاب، ولا مقدمة ولا تقويم هنا.${args.lessonType === "عملي" ? " الحصة عملية: فحص أو شرائح مجهرية ورسم ما يراه الطالب." : ""}${args.lessonType === "امتحان" ? " الحصة امتحان: ترتيبه وتوزيع وقته ومراجعة سريعة قبله، لا شرح جديد." : ""}${args.count > 1 && args.index === args.count - 1 ? " هذه آخر فقرة: اختمها بجملة تلخيص واحدة لمواضيع اليوم." : ""}`;
    let text: string;
    try {
      text = (await callGeminiText(prompt, key, false, 768)).trim();
    } catch {
      return {
        text: localPart(args.group, args.chapter, args.lessonType, args.index, args.count),
        cached: false,
      };
    }
    setCachedValue(cacheKey, text);
    return { text, cached: false };
  },

  async regenerateSection(args: {
    grade: number;
    chapter: string;
    topics: string[];
    lessonType: string;
    section: RegenerateSectionKey;
    current: string;
  }): Promise<{ text: string; objectives: string[] }> {
    const localSection = (): { text: string; objectives: string[] } => {
      if (args.section === "specialGoal") {
        return { text: localHead(args.topics, args.chapter, args.lessonType).specialGoal, objectives: [] };
      }
      if (args.section === "objectives") {
        const objectives = localHead(args.topics, args.chapter, args.lessonType).objectives;
        return { text: objectives.join("\n"), objectives };
      }
      if (args.section === "aids") {
        return { text: localAids(args.topics, args.chapter, args.lessonType), objectives: [] };
      }
      if (args.section === "intro") {
        return { text: localIntro(args.topics, args.chapter, args.lessonType), objectives: [] };
      }
      if (args.section === "presentation") {
        const text = args.topics
          .map((t, i) => localPart([t], args.chapter, args.lessonType, i, args.topics.length))
          .join("\n");
        return { text, objectives: [] };
      }
      return { text: localTail(args.topics, args.chapter, args.lessonType).homework, objectives: [] };
    };
    const key = getGeminiApiKey();
    if (!key) return localSection();

    const names: Record<RegenerateSectionKey, string> = {
      specialGoal: "الهدف الخاص",
      objectives: "الأهداف السلوكية الخمسة",
      aids: "الوسائل التعليمية",
      intro: "المقدمة",
      presentation: "تنفيذ الدرس (العرض)",
      homework: "الواجب البيتي",
    };
    const prompt = `${draftPrompt(args)}\n\nأعد صياغة قسم واحد فقط هو «${names[args.section]}» بصياغة جديدة أفضل من الحالية، وأقصر منها أو باختصارها نفسه: الهدف الخاص 20 كلمة، كل هدف سلوكي 14، الوسائل 12، المقدمة 40، الواجب 20، وتنفيذ الدرس 85 كلمة لكل موضوع، حتى تدخل الخطة كلها صفحة A4 واحدة بخط مقروء.\nالنص الحالي للقسم:\n${args.current || "(فارغ)"}\n\nأعد JSON فقط بهذه المفاتيح: {"text": string, "objectives": string[]} (إن كان القسم الأهداف السلوكية فضع القائمة في objectives دون ترقيم، وإلا اتركها فارغة).`;
    let obj: Record<string, unknown>;
    try {
      obj = parseJsonObject(await callGeminiText(prompt, key, true, 768));
    } catch {
      return localSection();
    }
    return {
      text: typeof obj.text === "string" && obj.text.trim() ? obj.text.trim() : localSection().text,
      objectives: Array.isArray(obj.objectives)
        ? obj.objectives.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : [],
    };
  },

  async savePlan(args: {
    id: number | null;
    grade: number;
    chapter: string;
    lessonDate: string;
    data: PlanData;
  }): Promise<{ id: number }> {
    const plans = readPlans();
    const now = new Date().toISOString();
    const title = args.data.title || args.chapter;
    if (args.id) {
      const idx = plans.findIndex((p) => p.id === args.id);
      if (idx >= 0) {
        // تعديل الخطة ما يمسح نجمتها إن وصلت البيانات دون حقل المفضلة
        const data = args.data.favorite === undefined && plans[idx]!.data.favorite
          ? { ...args.data, favorite: true }
          : args.data;
        plans[idx] = {
          id: args.id,
          grade: args.grade,
          chapter: args.chapter,
          title,
          lessonDate: args.lessonDate,
          data,
          updatedAt: now,
        };
      } else {
        plans.unshift({
          id: args.id,
          grade: args.grade,
          chapter: args.chapter,
          title,
          lessonDate: args.lessonDate,
          data: args.data,
          updatedAt: now,
        });
      }
      writePlans(plans);
      return { id: args.id };
    }
    const nextId = Math.max(
      plans.reduce((m, p) => Math.max(m, p.id), 0),
      readTrash().reduce((m, x) => Math.max(m, x.plan.id), 0),
    ) + 1;
    plans.unshift({
      id: nextId,
      grade: args.grade,
      chapter: args.chapter,
      title,
      lessonDate: args.lessonDate,
      data: args.data,
      updatedAt: now,
    });
    writePlans(plans);
    return { id: nextId };
  },

  /** حفظ تنقية تقويم خطة محفوظة قديمة (v1.13.0): بس evaluation
   * وعلامة البوابة يتغيران، بنفس المعرف ودون مس بقية البيانات
   * أو تاريخ التحديث أو ترتيب المكتبة أو المفضلة. خطة انحذفت
   * أو صفها وفصلها غير اللي انحسبت التنقية عليه: ما ينكتب شي. */
  async purifyPlanEvaluation(args: {
    id: number;
    grade: number;
    chapter: string;
    evaluation: string;
    evalGate: string;
  }): Promise<{ ok: boolean }> {
    const plans = readPlans();
    const idx = plans.findIndex((x) => x.id === args.id);
    if (idx < 0) return { ok: false };
    const row = plans[idx]!;
    if (row.grade !== args.grade || row.chapter !== args.chapter) return { ok: false };
    if (row.data.evalGate === args.evalGate) return { ok: true };
    plans[idx] = { ...row, data: { ...row.data, evaluation: args.evaluation, evalGate: args.evalGate } };
    writePlans(plans);
    return { ok: true };
  },

  async saveHeader(args: SheetHeader): Promise<{ ok: boolean }> {
    const clean: SheetHeader = {
      right1: args.right1 ?? "",
      right2: args.right2 ?? "",
      right3: args.right3 ?? "",
      title: args.title ?? "",
      subtitle: args.subtitle ?? "",
      leftExtra: args.leftExtra ?? "",
      school: args.school ?? "",
      footerRight: args.footerRight ?? "",
      footerLeft: args.footerLeft ?? "",
      footerNote: args.footerNote ?? "",
    };
    lsSet(HEADER_KEY, JSON.stringify(clean));
    lsSet(SCHOOL_KEY, clean.school.trim());
    return { ok: true };
  },

  async setPointer(args: {
    grade: number;
    chapter: string;
    nextIndex: number;
    lastTopicId: string | null;
    maxIndex: number;
    mode?: "set" | "advance";
  }): Promise<{ ok: boolean; nextIndex: number; lastTopicId: string | null }> {
    if (args.nextIndex > args.maxIndex) {
      throw new Error("المؤشر تجاوز عدد مواضيع الفصل، فما انكتب");
    }
    const pointers = readPointers();
    const key = `${args.grade}:${args.chapter}`;
    const requested = { nextIndex: args.nextIndex, lastTopicId: args.lastTopicId };
    const final =
      args.mode === "advance" ? advancePointer(pointers[key] ?? null, requested) : requested;
    pointers[key] = final;
    writePointers(pointers);
    return { ok: true, ...final };
  },

  /** حذف ناعم: الخطة تروح لسلة المحذوفات كما هي (بنجمتها وبياناتها)،
   * والمؤشرات ما تنمس. الحذف الكامل من السلة وحدها. */
  async deletePlan(args: { id: number }): Promise<{ ok: boolean }> {
    const plans = readPlans();
    const target = plans.find((p) => p.id === args.id);
    if (!target) return { ok: true };
    writeTrash([
      { plan: target, deletedAt: new Date().toISOString() },
      ...readTrash().filter((x) => x.plan.id !== args.id),
    ]);
    writePlans(plans.filter((p) => p.id !== args.id));
    return { ok: true };
  },

  async toggleFavorite(args: { id: number }): Promise<{ ok: boolean; favorite: boolean }> {
    const plans = readPlans();
    const idx = plans.findIndex((p) => p.id === args.id);
    if (idx < 0) return { ok: false, favorite: false };
    const favorite = !plans[idx]!.data.favorite;
    plans[idx] = { ...plans[idx]!, data: { ...plans[idx]!.data, favorite } };
    writePlans(plans);
    return { ok: true, favorite };
  },

  /** استرجاع من السلة بمعرّفها، أو آخر حذف إن ما انذكر معرّف. */
  async restorePlan(args: { id?: number } = {}): Promise<{ ok: boolean; id: number | null }> {
    const trash = readTrash();
    const entry = args.id ? trash.find((x) => x.plan.id === args.id) : trash[0];
    if (!entry) return { ok: false, id: null };
    const plans = readPlans();
    if (!plans.some((p) => p.id === entry.plan.id)) {
      writePlans([{ ...entry.plan, updatedAt: new Date().toISOString() }, ...plans]);
    }
    writeTrash(trash.filter((x) => x.plan.id !== entry.plan.id));
    return { ok: true, id: entry.plan.id };
  },

  async deleteTrashedPlan(args: { id: number }): Promise<{ ok: boolean }> {
    writeTrash(readTrash().filter((x) => x.plan.id !== args.id));
    return { ok: true };
  },

  async emptyTrash(_args: Record<string, never> = {}): Promise<{ ok: boolean; removed: number }> {
    const removed = readTrash().length;
    writeTrash([]);
    return { ok: true, removed };
  },

  async uploadAnnual(args: {
    grade: number;
    name: string;
    contentType: string;
    dataBase64: string;
  }): Promise<{ id: number }> {
    const metas = readAnnualMeta();
    const id = metas.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    const contentType = args.contentType || "application/pdf";
    const bytes = base64ToBytes(args.dataBase64);
    await idbPutAnnual(id, bytes, contentType);
    metas.unshift({ id, grade: args.grade === 6 ? 6 : 3, name: args.name, contentType });
    writeAnnualMeta(metas);
    return { id };
  },

  async setAnnualGrade(args: { id: number; grade: number }): Promise<{ ok: boolean }> {
    const metas = readAnnualMeta().map((m) =>
      m.id === args.id ? { ...m, grade: args.grade === 6 ? 6 : 3 } : m,
    );
    writeAnnualMeta(metas);
    return { ok: true };
  },

  async deleteAnnual(args: { id: number }): Promise<{ ok: boolean }> {
    const metas = readAnnualMeta().filter((m) => m.id !== args.id);
    writeAnnualMeta(metas);
    await idbDeleteAnnual(args.id);
    return { ok: true };
  },
};
