/**
 * خطوط البرنامج والورقة (v1.9.0، طلب raad: «كم نوع للخط بالخطة
 * نغير الخط، أشهر الخطوط، عادية وأخرى ممتازة ومشهورة»).
 *
 * القائمة موحّدة بين برامج raad الثلاثة: أربعة خطوط عادية موجودة
 * بجهازه أصلًا (Tahoma وArial والتقليدي والمبسّط)، وسبعة مفتوحة
 * مشهورة تُحمَّل من Google Fonts عند اختيارها أو فتح قائمة الخطوط
 * (Cairo وTajawal وRubik وAlmarai وIBM Plex Sans Arabic وAmiri
 * وNoto Naskh Arabic). بلا نت يتدهور العرض لخط نظام احتياطي من
 * سلسلة الخط نفسها، والبرنامج يكمل شغله؛ من يرجع النت يتبدّل
 * الخط وحده. الاختيار ينحفظ على الجهاز (localStorage) لا بالخادم،
 * فبيانات الخطط المحفوظة ما تنمس أبدًا.
 *
 * ترويسة الورقة الرسمية (جمهورية العراق/وزارة التربية/العنوان)
 * تبقى Amiri دائمًا، والخط المختار يمشي على جسم الورقة كله
 * وواجهة البرنامج والمعاينة وPDF والطباعة.
 */

export type FontId =
  | "tahoma" | "arial" | "traditional" | "simplified"
  | "cairo" | "tajawal" | "rubik" | "almarai" | "plex" | "amiri" | "noto-naskh";

export type FontChoice = {
  id: FontId;
  /** الاسم بالعربية كما يقرأه raad بالقائمة */
  label: string;
  /** الاسم اللاتيني المعروف بيه الخط */
  latin: string;
  group: "عادية" | "مشهورة وممتازة";
  /** سلسلة font-family كاملة: المختار أولًا ثم احتياطي نظام */
  stack: string;
  /** اسم العائلة وحده لطلب document.fonts.load */
  family: string;
  /** معامل family= برابط Google Fonts؛ غائب = خط جهاز ما يحتاج تحميل */
  google?: string;
  /** خطوط النسخ صواعدها ونوازلها طويلة، فسطرها يحتاج ارتفاعًا
   * أزيد حتى لا تتداخل الحروف؛ القياس يقرر الملاءمة بعدها */
  lineFactor?: number;
};

export const FONT_CHOICES: FontChoice[] = [
  { id: "tahoma", label: "تاهوما", latin: "Tahoma", group: "عادية",
    family: "Tahoma", stack: `Tahoma, "Segoe UI", Arial, sans-serif` },
  { id: "arial", label: "أريال", latin: "Arial", group: "عادية",
    family: "Arial", stack: `Arial, Tahoma, sans-serif` },
  { id: "traditional", label: "العربي التقليدي", latin: "Traditional Arabic", group: "عادية",
    family: "Traditional Arabic", stack: `"Traditional Arabic", Amiri, serif`, lineFactor: 1.1 },
  { id: "simplified", label: "العربي المبسّط", latin: "Simplified Arabic", group: "عادية",
    family: "Simplified Arabic", stack: `"Simplified Arabic", Tahoma, Arial, sans-serif` },
  { id: "cairo", label: "القاهرة", latin: "Cairo", group: "مشهورة وممتازة",
    family: "Cairo", stack: `Cairo, Tahoma, Arial, sans-serif`,
    google: "Cairo:wght@400;500;600;700" },
  { id: "tajawal", label: "تجوّل", latin: "Tajawal", group: "مشهورة وممتازة",
    family: "Tajawal", stack: `Tajawal, Tahoma, Arial, sans-serif`,
    google: "Tajawal:wght@400;500;700;800" },
  { id: "rubik", label: "روبيك", latin: "Rubik", group: "مشهورة وممتازة",
    family: "Rubik", stack: `Rubik, Tahoma, Arial, sans-serif`,
    google: "Rubik:wght@400;500;600;700" },
  { id: "almarai", label: "المراعي", latin: "Almarai", group: "مشهورة وممتازة",
    family: "Almarai", stack: `Almarai, Tahoma, Arial, sans-serif`,
    google: "Almarai:wght@400;700;800" },
  { id: "plex", label: "آي بي إم بليكس", latin: "IBM Plex Sans Arabic", group: "مشهورة وممتازة",
    family: "IBM Plex Sans Arabic", stack: `"IBM Plex Sans Arabic", Tahoma, Arial, sans-serif`,
    google: "IBM+Plex+Sans+Arabic:wght@400;500;600;700" },
  { id: "amiri", label: "أميري", latin: "Amiri", group: "مشهورة وممتازة",
    family: "Amiri", stack: `Amiri, "Traditional Arabic", serif`,
    google: "Amiri:wght@400;700", lineFactor: 1.12 },
  { id: "noto-naskh", label: "نوتو نسخ", latin: "Noto Naskh Arabic", group: "مشهورة وممتازة",
    family: "Noto Naskh Arabic", stack: `"Noto Naskh Arabic", Amiri, serif`,
    google: "Noto+Naskh+Arabic:wght@400;500;600;700", lineFactor: 1.08 },
];

export const DEFAULT_FONT_ID: FontId = "plex";
export const FONT_STORAGE_KEY = "lkht-font-v1";

export const fontChoice = (id: FontId): FontChoice =>
  FONT_CHOICES.find((f) => f.id === id) ?? FONT_CHOICES.find((f) => f.id === DEFAULT_FONT_ID)!;

const isFontId = (v: string | null): v is FontId =>
  !!v && FONT_CHOICES.some((f) => f.id === v);

export function loadStoredFontId(): FontId {
  try {
    const v = localStorage.getItem(FONT_STORAGE_KEY);
    return isFontId(v) ? v : DEFAULT_FONT_ID;
  } catch { return DEFAULT_FONT_ID; }
}

export function storeFontId(id: FontId) {
  try { localStorage.setItem(FONT_STORAGE_KEY, id); } catch { /* التخزين محجوب: الاختيار يبقى لهاي الجلسة */ }
}

/** حجم خط الورقة بالنقطة (طلب raad: تغيير نوع الخط وحجمه فوق
 * المعاينة). الحجم المختار سقف: الرسم يبدأ بيه وينزل تلقائيًا
 * لأكبر حجم يدخل صفحة A4 واحدة، فتكبير الحجم ما يطلّع صفحتين. */
export const FONT_SIZE_MIN = 10.5;
export const FONT_SIZE_MAX = 14;
export const DEFAULT_FONT_SIZE = 11.5;
export const FONT_SIZE_STORAGE_KEY = "lkht-font-size-v1";
export const clampFontSize = (v: number) =>
  Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(v * 2) / 2));

export function loadStoredFontSize(): number {
  try {
    const v = Number(localStorage.getItem(FONT_SIZE_STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? clampFontSize(v) : DEFAULT_FONT_SIZE;
  } catch { return DEFAULT_FONT_SIZE; }
}

export function storeFontSize(v: number) {
  try { localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(clampFontSize(v))); } catch { /* يبقى لهاي الجلسة */ }
}

const GOOGLE_CSS = "https://fonts.googleapis.com/css2";
const injected = new Set<string>();

function injectGoogleStylesheet(key: string, families: string[]) {
  if (injected.has(key) || !families.length) return;
  injected.add(key);
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = `${GOOGLE_CSS}?${families.map((f) => `family=${f}`).join("&")}&display=swap`;
  l.dataset.fontKey = key;
  document.head.appendChild(l);
}

/**
 * ورقة الخطوط المشتركة بين برامج raad الثلاثة (fonts.css: 34 وجهًا
 * لسبع عائلات مفتوحة): بالتطبيق يخدمها LocalSchemeHandler من
 * raadteacher://local/fonts.css، وبالويب تجي بصف البرنامج نفسه،
 * فالرابط النسبي واحد بالحالتين. إن غابت (فتح الملف وحده خارج
 * التطبيق والويب) نرجع لرابط Google المباشر حتى ما تضيع الخطوط.
 */
function injectSharedStylesheet(fallback: () => void) {
  if (injected.has("fonts.css")) return;
  injected.add("fonts.css");
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "./fonts.css";
  l.dataset.fontKey = "fonts.css";
  l.onerror = fallback;
  document.head.appendChild(l);
}

function ensurePreconnect() {
  if (injected.has("preconnect")) return;
  injected.add("preconnect");
  for (const href of ["https://fonts.googleapis.com", "https://fonts.gstatic.com"]) {
    const l = document.createElement("link");
    l.rel = "preconnect"; l.href = href;
    if (href.includes("gstatic")) l.crossOrigin = "anonymous";
    document.head.appendChild(l);
  }
}

/** يحمّل ورقة خط واحد مفتوح (وAmiri الترويسة ويّاه دائمًا) بلا حجب. */
export function ensureFontStylesheet(choice: FontChoice) {
  ensurePreconnect();
  const families = [fontChoice("amiri").google!, ...(choice.google && choice.id !== "amiri" ? [choice.google] : [])];
  injectSharedStylesheet(() => injectGoogleStylesheet(`font:${choice.id}`, families));
}

/** كل الخطوط المفتوحة مرة وحدة، من تنفتح قائمة الاختيار حتى
 * كل خيار ينعرض بخطه الحقيقي. المتصفح ينزّل الجزء العربي بس
 * من كل خط، واللي ما انعرض ما ينزّل. */
export function loadAllFontStylesheets() {
  ensurePreconnect();
  injectSharedStylesheet(() =>
    injectGoogleStylesheet("font:all", FONT_CHOICES.flatMap((f) => (f.google ? [f.google] : []))));
}

/** يطبّق الخط على واجهة البرنامج كلها فورًا (متغير CSS يقرأه body). */
export function applyFontChoice(choice: FontChoice) {
  ensureFontStylesheet(choice);
  document.documentElement.style.setProperty("--app-font", choice.stack);
}

/** عند بدء التشغيل: الخط المحفوظ ينطبق قبل أول رسم حتى ما تومض
 * الواجهة بخط ثم تتبدّل، والتحميل نفسه بلا حجب. */
export function installInitialFont(): FontId {
  const id = loadStoredFontId();
  applyFontChoice(fontChoice(id));
  return id;
}

/**
 * ينتظر وصول الخط المختار (وAmiri الترويسة) قبل قياس الورقة
 * ورسمها، حتى القياس والرسم يصيران على الخط نفسه اللي يطلع
 * بالمعاينة وPDF، لا على احتياطي ثم يتبدّل. المهلة سقفها
 * ثانيتان ونصف: بلا نت أو شبكة بطيئة يكمل الرسم بخط الاحتياطي
 * بدل ما يعلّق التصدير، والقياس يصير على الاحتياطي نفسه فما
 * ينقصّ شي.
 */
export async function waitForFont(choice: FontChoice): Promise<void> {
  ensureFontStylesheet(choice);
  try {
    await Promise.race([
      Promise.all([
        document.fonts?.load(`400 16px "${choice.family}"`, "الخلية العصبية"),
        document.fonts?.load(`600 16px "${choice.family}"`, "الخلية العصبية"),
        document.fonts?.load(`700 16px "${choice.family}"`, "الخلية العصبية"),
        document.fonts?.load(`700 16px "Amiri"`, "جمهورية العراق"),
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* خط الاحتياطي يكفي، والقياس يصير عليه نفسه */ }
}
