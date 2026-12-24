import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc, eq, notLike } from "drizzle-orm";
import * as schema from "./schema";
import { advancePointer, parseStoredPointer, type StoredPointer } from "./pointerStore";

const planData = z.object({
  topics: z.array(z.string()).max(12),
  lessonType: z.string().max(20),
  school: z.string().max(120),
  section: z.string().max(40),
  lessonNo: z.string().max(20),
  subject: z.string().max(40),
  // حدود واسعة عمدًا: مسودة مولّدة أطول من المتوقع لازم تنحفظ، لا أن
  // يرفضها الحفظ كله برسالة عامة فيبين زر الحفظ عاطلًا (2026-12-21).
  title: z.string().max(600, "عنوان الدرس أطول من الحد المسموح (600 حرف)"),
  specialGoal: z.string().max(6000, "الهدف الخاص أطول من الحد المسموح (6000 حرف)"),
  objectives: z.array(z.string().max(1500)).max(8),
  aids: z.string().max(3000, "الوسائل أطول من الحد المسموح (3000 حرف)"),
  methods: z.array(z.string().max(60)).max(8),
  intro: z.string().max(8000, "المقدمة أطول من الحد المسموح (8000 حرف)"),
  presentation: z.string().max(24000, "تنفيذ الدرس أطول من الحد المسموح (24000 حرف)"),
  evaluation: z.string().max(8000, "التقويم أطول من الحد المسموح (8000 حرف)"),
  homework: z.string().max(6000, "الواجب البيتي أطول من الحد المسموح (6000 حرف)"),
  notes: z.string().max(6000, "الملاحظات أطول من الحد المسموح (6000 حرف)"),
  showObjectives: z.boolean(),
  // حُفظت أثناء الكتابة والأقسام لم تكتمل بعد؛ تُمحى عند أول حفظ مكتمل
  draft: z.boolean().optional(),
  // مجموعة خطة فصل كاملة: تظهر بـ«خططي» مجموعة واحدة باسم الفصل
  batchId: z.string().max(60).optional(),
  batchName: z.string().max(160).optional(),
  batchIndex: z.number().int().min(0).max(50).optional(),
  batchTotal: z.number().int().min(1).max(50).optional(),
  // حقول قرر raad يخليها فارغة بهاي الخطة تحديدًا (v1.8.2): المعاينة
  // تسكت تنبيهها لهاي الخطة بس وتقول جاهزة، والقرار ينحفظ ويّاها
  blankOk: z.array(z.string().max(30)).max(16).optional(),
  // رقم بديل مجموعة التقويم الوزارية المختارة (v1.10.0): الأسئلة
  // نفسها محفوظة بنص التقويم، وهذا حتى يكمل التبديل من حيث وقف
  evalVariant: z.number().int().min(0).max(999).optional(),
  // خطوط مستقلة لهاي الخطة (v1.10.0، طلب raad): ترويسة الورقة
  // الرسمية وعناوين الأقسام والتذييل، نوعًا وحجمًا لكل وحدة.
  // غيابها = الافتراضي السابق حرفيًا، فالخطط القديمة ما تنمس
  fontPrefs: z.object({
    headerFont: z.string().max(30).optional(),
    headerSize: z.number().min(12).max(26).optional(),
    titleFont: z.string().max(30).optional(),
    titleSize: z.number().min(9).max(18).optional(),
    footerFont: z.string().max(30).optional(),
    footerSize: z.number().min(8).max(18).optional(),
  }).optional(),
  // أقسام إضافية يضيفها raad بنفسه لصفحة الخطة (v1.10.0): عنوان
  // ونص لكل قسم، تنرسم بالورقة وتنحفظ ويّا الخطة
  extraSections: z.array(z.object({
    title: z.string().max(80),
    text: z.string().max(4000),
  })).max(6).optional(),
});

/** نصوص ترويسة الورقة كما عدّلها raad: يمين ووسط ويسار. اسم المدرسة
 * هنا وحده (v1.5.2): مصدر واحد لكل الخطط الجديدة والمحفوظة عند
 * تصديرها، وحقل الخطة القديم ما عاد يُقرأ بالرسم. المادة وحدها من الخطة. */
const sheetHeader = z.object({
  right1: z.string().max(80),
  right2: z.string().max(80),
  right3: z.string().max(80),
  title: z.string().max(60),
  subtitle: z.string().max(80),
  leftExtra: z.string().max(80),
  // ترويسات محفوظة قبل v1.5.2 ما بيها مدرسة؛ listAll يملأها من الإعداد القديم
  school: z.string().max(120).default(""),
  // تسميتا التذييل قابلتان للتعديل (v1.10.0): فارغ = الافتراضي
  // «اسم المشرف:» و«التوقيع:» كما كانا دائمًا
  footerRight: z.string().max(60).default(""),
  footerLeft: z.string().max(60).default(""),
});

const planRow = z.object({
  id: z.number(),
  grade: z.number(),
  chapter: z.string(),
  title: z.string(),
  lessonDate: z.string(),
  data: planData,
  updatedAt: z.string(),
});


type DraftArgs = { grade: number; chapter: string; topics: string[]; lessonType: string; previous?: string; otherTopics?: string[]; force?: boolean };

/** سياق الدرس المشترك لكل طلبات كتابة الخطة. مختصر عمدًا: القواعد
 * المطوّلة قِيس أنها تضيف ثواني لكل طلب دون فرق بالناتج. */
function lessonContext(a: DraftArgs) {
  const grade = a.grade === 3 ? "الثالث متوسط (الإنسان وصحته)" : "السادس العلمي";
  // قياس v1.6.0: طلب الكتابة 11-50 ثانية مهما صغُر، والسياق المكرر
  // (قائمة بقية الفصل كاملة بكل قسم) ما حسّن الناتج. جملة واحدة تكفي.
  return `مدرّس أحياء عراقي يكتب خطة يومية وزارية لل${grade}. الفصل: ${a.chapter}. مواضيع اليوم فقط: ${a.topics.join("، ")} (بقية الفصل دروس أخرى لا تفصّلها). نوع الحصة: ${a.lessonType}. مصطلحات الكتاب العراقي كما هي (التشجرات، السايتوبلازم، النطف والبيوض)، لا خارج المنهج ولا أرقام صفحات أو أشكال. فصحى كثيفة وحدود الكلمات صارمة لا تتجاوزها حتى تدخل الخطة ورقة A4 واحدة، مسافة قبل « وبعد » والترقيم ملتصق بما قبله، بلا عناوين أقسام داخل النصوص.`;
}

function draftPrompt(a: DraftArgs) {
  return `${lessonContext(a)}

- الأهداف السلوكية قابلة للملاحظة والقياس: «أن يعرّف/يعدد/يقارن/يرسم/يوضح الطالب…» وخمسة أهداف تغطي المواضيع المختارة.
- تنفيذ الدرس عملي: ماذا يشرح المدرّس، ماذا يرسم أو يعرض، وأسئلة مناقشة أثناء العرض، بترتيب المواضيع. لا تنسخ نص الكتاب حرفيًا؛ اكتب خطوات تدريس.
- إن كانت الحصة عملية فاجعل العرض فحصًا وتشريحًا أو شرائح مجهرية بحسب الموضوع، وإن كانت امتحانًا فاجعله ترتيب الامتحان ومراجعة سريعة قبله.
`;
}

const draftRequest = z.object({
  grade: z.number().int(),
  chapter: z.string().min(1).max(120),
  topics: z.array(z.string().min(1)).min(1).max(8),
  lessonType: z.string().max(20),
  previous: z.string().max(200).optional(),
  otherTopics: z.array(z.string()).max(15).optional(),
  force: z.boolean().optional(),
});

// كتابة الخطة مقسمة أجزاء متوازية. القياس (2026-12-21): الخطة كلها بطلب
// واحد 28-38 ثانية، وكل جزء وحده 10-24 ثانية بتذبذب كبير من خدمة
// الكتابة نفسها، فالواجهة تطلب الأجزاء معًا وتملأ الورقة كلما وصل جزء،
// بدل ما ينتظر raad أبطأ جزء قبل ما يشوف أي شي.
/** محاولة وحدة بالخادم، والفشل يطلع بسبب مفهوم لا بخطأ خام.
 * إعادة المحاولة صارت عند العميل وحده (v1.8.0): محاولتا الخادم
 * كانتا تحجزان مقعد عامل الإجراءات حتى 152 ثانية لقسم معلّق،
 * والعامل يرفض فوق 8 إجراءات متزامنة (مقاس على الإجراءات
 * الحقيقية: 14 معًا = 6 رفوض overloaded)، فالحجز الطويل كان
 * يصنع الازدحام نفسه اللي يفشل بسببه غيره. */
async function ask<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  try { return await fn(); } catch (e) { last = e; }
  const m = last instanceof Error ? last.message : String(last ?? "");
  if (/timeout|timed out|deadline/i.test(m)) throw new Error("خدمة الكتابة ما ردّت ضمن المهلة");
  if (/schema|invalid|parse|json/i.test(m)) throw new Error("رد خدمة الكتابة وصل ناقصًا أو بصيغة ما تنقرأ");
  if (/rate|limit|429|quota|busy|overload/i.test(m)) throw new Error("خدمة الكتابة مزدحمة هالمرة ورفضت الطلب");
  throw new Error("خدمة الكتابة تعثّرت هالمرة");
}

/** تخزين مؤقت بنفس المواضيع ونوع الحصة: إعادة توليد خطة انكتبت قبل
 * ترجع فورًا من قاعدة البرنامج بدل دقيقة انتظار جديدة. «كتابة جديدة
 * مختلفة» بالواجهة ترسل force فتتجاوز المخزّن وتحدّثه. */
async function cached<T>(
  ctx: Ctx, key: string, force: boolean | undefined,
  parse: (v: unknown) => T | null, fn: () => Promise<T>,
): Promise<{ value: T; cached: boolean }> {
  const db = ctx.db<typeof schema>();
  const k = `gencache:v2:${key}`;
  if (!force) {
    const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, k));
    if (row) { try { const v = parse(JSON.parse(row.value)); if (v !== null) return { value: v, cached: true }; } catch { /* مخزّن تالف: ينكتب من جديد */ } }
  }
  const value = await fn();
  await db.insert(schema.settings).values({ key: k, value: JSON.stringify(value) })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(value) } })
    .catch(() => undefined);
  return { value, cached: false };
}
const hashKey = (parts: unknown[]) => {
  const s = JSON.stringify(parts); let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${s.length}`;
};

// الوسائل والمقدمة برا الذكاء من v1.6.0: قوالب محلية فورية بالواجهة
const headSchema = z.object({
  title: z.string(), specialGoal: z.string(), objectives: z.array(z.string()),
});
// التقويم برا الذكاء من v1.10.0: أسئلته وزارية حقيقية من بنك raad
// (client/src/ministerialEval.ts)، لا مولّدة ولا قالبية. الذكاء
// للواجب البيتي وحده هنا.
const tailSchema = z.object({ homework: z.string() });

function writeHead(ctx: Ctx, args: DraftArgs) {
  return ask(() => ctx.inference.complete(
    `${lessonContext(args)}\n\nاكتب فقط: العنوان (8 كلمات كحد أقصى)، الهدف الخاص (20 كلمة كحد أقصى)، خمسة أهداف سلوكية قابلة للقياس تغطي المواضيع كلها بصيغة «أن يعرّف/يعدد/يقارن/يرسم/يوضح الطالب…» كل هدف 14 كلمة كحد أقصى ودون ترقيم.`,
    { schema: headSchema, timeout_secs: 75 },
  ));
}

function writeTail(ctx: Ctx, args: DraftArgs) {
  return ask(() => ctx.inference.complete(
    `${lessonContext(args)}

اكتب فقط الواجب البيتي (20 كلمة كحد أقصى، محدد من الكتاب أو أسئلة الفصل، وبيه رسم مع التأشير إن ناسب الموضوع).`,
    { schema: tailSchema, timeout_secs: 75 },
  ));
}

function writePart(ctx: Ctx, args: DraftArgs, group: string[], index: number, count: number) {
  const n = args.topics.length;
  // حد الكلمات يصغر كلما كثرت المواضيع حتى تبقى الورقة A4 واحدة مقروءة
  // الحدود مقيسة على فورما A4 الحقيقية (2026-12-21): النموذج يتجاوز
  // الحد عادة بنحو الربع، فالحد نفسه مضبوط دون ما تسعه الورقة.
  const words = args.lessonType === "امتحان" ? 120 : n <= 1 ? 150 : n === 2 ? 82 : n === 3 ? 66 : n === 4 ? 56 : n === 5 ? 48 : 42;
  return ask(() => ctx.inference.complete(
    `${lessonContext(args)}\n\nاكتب فقرة تنفيذ الدرس ${count > 1 ? `للموضوع ${index + 1} من ${count} فقط: ${group.join("، ")} (بقية المواضيع لها فقراتها)` : `لمواضيع الدرس: ${group.join("، ")}`}. عنوان الموضوع وحده في سطر، ثم فقرة واحدة ${words} كلمة كحد أقصى لا تتجاوزه بصيغة المدرّس: ماذا يشرح، ماذا يرسم على السبورة أو يعرض، سؤالا مناقشة أثناء العرض، والنقطة المهمة امتحانيًا إن وُجدت. لا تنسخ نص الكتاب، ولا مقدمة ولا تقويم هنا.${args.lessonType === "عملي" ? " الحصة عملية: فحص أو شرائح مجهرية ورسم ما يراه الطالب." : ""}${args.lessonType === "امتحان" ? " الحصة امتحان: ترتيبه وتوزيع وقته ومراجعة سريعة قبله، لا شرح جديد." : ""}${count > 1 && index === count - 1 ? " هذه آخر فقرة: اختمها بجملة تلخيص واحدة لمواضيع اليوم." : ""}`,
    { schema: z.string(), timeout_secs: 75 },
  ));
}

export const Actions = {
  listAll: defineAction({
    description: "يجلب الخطط اليومية المحفوظة وملفات الخطة السنوية وإعدادات المدرسة.",
    request: z.object({}),
    response: z.object({
      plans: z.array(planRow),
      annual: z.array(z.object({ id: z.number(), grade: z.number(), name: z.string(), url: z.string(), contentType: z.string() })),
      school: z.string(),
      pointers: z.record(z.string(), z.object({
        nextIndex: z.number(), lastTopicId: z.string().nullable(), legacy: z.boolean().optional(),
      })),
      header: sheetHeader.nullable(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.plans).orderBy(desc(schema.plans.updatedAt));
      const files = await db.select().from(schema.annualFiles).orderBy(desc(schema.annualFiles.id));
      const allSettings = await db.select().from(schema.settings).where(notLike(schema.settings.key, "gencache:%"));
      const s = allSettings.find((x) => x.key === "school");
      const pointers: Record<string, StoredPointer> = {};
      for (const x of allSettings) if (x.key.startsWith("ptr:")) {
        const parsed = parseStoredPointer(x.value);
        if (parsed) pointers[x.key.slice(4)] = parsed;
      }
      const parsedPlans = rows.map((r) => planData.parse(JSON.parse(r.data)));
      const schoolName = s?.value?.trim()
        || parsedPlans.find((d) => d.school.trim())?.school.trim() || "";
      return {
        plans: rows.map((r, i) => ({
          id: r.id, grade: r.grade, chapter: r.chapter, title: r.title,
          lessonDate: r.lessonDate, data: parsedPlans[i]!,
          updatedAt: r.updatedAt.toISOString(),
        })),
        annual: await Promise.all(files.map(async (f) => ({
          id: f.id, grade: f.grade, name: f.name, contentType: f.contentType,
          url: await ctx.blobs.getUrl(f.blobKey),
        }))),
        school: schoolName,
        pointers,
        header: (() => {
          const raw = allSettings.find((x) => x.key === "sheetHeader")?.value;
          if (!raw) return null;
          try {
            const obj = JSON.parse(raw) as Record<string, unknown>;
            const parsed = sheetHeader.safeParse(obj);
            if (!parsed.success) return null;
            // مفتاح المدرسة غائب = ترويسة قبل v1.5.2 فيُملأ من القديم؛
            // حاضر وفارغ = raad مسحه قصدًا فما يرجع الاسم القديم
            return "school" in obj ? parsed.data : { ...parsed.data, school: schoolName };
          } catch { return null; }
        })(),
      };
    },
  }),

  generateHead: defineAction({
    description: "يكتب عنوان الخطة اليومية وهدفها الخاص وأهدافها السلوكية (الوسائل والمقدمة قوالب فورية بالواجهة)، ويرجع فورًا من التخزين المؤقت إن انكتبت نفس المواضيع قبل.",
    request: draftRequest,
    response: headSchema.extend({ cached: z.boolean() }),
    async handler(ctx, args) {
      const r = await cached(ctx, hashKey(["head", args.grade, args.chapter, args.topics, args.lessonType]), args.force,
        (v) => { const x = headSchema.safeParse(v); return x.success ? x.data : null; },
        () => writeHead(ctx, args));
      return { ...r.value, cached: r.cached };
    },
  }),

  generateTail: defineAction({
    description: "يكتب الواجب البيتي للخطة اليومية (التقويم أسئلة وزارية من بنك المعلم بالواجهة، لا يُولَّد)، ويرجع فورًا من التخزين المؤقت إن انكتبت نفس المواضيع قبل.",
    request: draftRequest,
    response: tailSchema.extend({ cached: z.boolean() }),
    async handler(ctx, args) {
      const r = await cached(ctx, hashKey(["tail2", args.grade, args.chapter, args.topics, args.lessonType]), args.force,
        (v) => { const x = tailSchema.safeParse(v); return x.success ? x.data : null; },
        () => writeTail(ctx, args));
      return { ...r.value, cached: r.cached };
    },
  }),

  generatePart: defineAction({
    description: "يكتب فقرة تنفيذ موضوع واحد من الخطة اليومية، ويرجع فورًا من التخزين المؤقت إن انكتبت نفس المواضيع قبل.",
    request: draftRequest.extend({
      group: z.array(z.string().min(1)).min(1).max(8),
      index: z.number().int().min(0).max(7),
      count: z.number().int().min(1).max(8),
    }),
    response: z.object({ text: z.string(), cached: z.boolean() }),
    async handler(ctx, args) {
      const r = await cached(ctx,
        hashKey(["part", args.grade, args.chapter, args.topics, args.lessonType, args.group, args.index, args.count]),
        args.force, (v) => (typeof v === "string" && v ? v : null),
        async () => (await writePart(ctx, args, args.group, args.index, args.count)).trim());
      return { text: r.value, cached: r.cached };
    },
  }),

  regenerateSection: defineAction({
    description: "يعيد صياغة قسم واحد من الخطة اليومية دون مس بقية الأقسام.",
    request: z.object({
      grade: z.number().int(),
      chapter: z.string().max(120),
      topics: z.array(z.string()).max(8),
      lessonType: z.string().max(20),
      section: z.enum(["specialGoal", "objectives", "aids", "intro", "presentation", "homework"]),
      current: z.string().max(8000),
    }),
    response: z.object({ text: z.string(), objectives: z.array(z.string()) }),
    async handler(ctx, args) {
      const names: Record<string, string> = {
        specialGoal: "الهدف الخاص", objectives: "الأهداف السلوكية الخمسة", aids: "الوسائل التعليمية",
        intro: "المقدمة", presentation: "تنفيذ الدرس (العرض)", homework: "الواجب البيتي",
      };
      const r = await ctx.inference.complete(
        `${draftPrompt(args)}\n\nأعد صياغة قسم واحد فقط هو «${names[args.section]}» بصياغة جديدة أفضل من الحالية، وأقصر منها أو باختصارها نفسه: الهدف الخاص 20 كلمة، كل هدف سلوكي 14، الوسائل 12، المقدمة 40، الواجب 20، وتنفيذ الدرس 85 كلمة لكل موضوع، حتى تدخل الخطة كلها صفحة A4 واحدة بخط مقروء.\nالنص الحالي للقسم:\n${args.current || "(فارغ)"}\n\nضع الناتج في text، وإن كان القسم الأهداف السلوكية فضعه أيضًا قائمة في objectives دون ترقيم، وإلا اترك objectives قائمة فارغة.`,
        { schema: z.object({ text: z.string(), objectives: z.array(z.string()) }), timeout_secs: 120 },
      );
      return r;
    },
  }),

  savePlan: defineAction({
    description: "يحفظ خطة يومية جديدة أو يحدّث خطة محفوظة.",
    request: z.object({
      id: z.number().int().nullable(),
      grade: z.number().int(),
      chapter: z.string().min(1).max(120),
      lessonDate: z.string().max(20),
      data: planData,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = {
        grade: args.grade, chapter: args.chapter, title: args.data.title || args.chapter,
        lessonDate: args.lessonDate, data: JSON.stringify(args.data), updatedAt: new Date(),
      };
      let id = args.id;
      if (id) {
        await db.update(schema.plans).set(values).where(eq(schema.plans.id, id));
      } else {
        const [row] = await db.insert(schema.plans).values(values).returning();
        if (!row) throw new Error("ما انحفظت الخطة");
        id = row.id;
      }
      // اسم المدرسة ما ينكتب من الخطة بعد: حفظ خطة قديمة كان يرجّع
      // اسمها القديم فوق تعديل raad بالترويسة (v1.5.2)
      ctx.invalidateQueries();
      return { id };
    },
  }),

  saveHeader: defineAction({
    description: "يحفظ نصوص ترويسة ورقة الخطة واسم المدرسة الموحّد (اليمين والوسط ويسار الورقة) فتظهر كما عُدّلت بكل الخطط الجديدة والمحفوظة عند تصديرها.",
    request: sheetHeader,
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.insert(schema.settings)
        .values({ key: "sheetHeader", value: JSON.stringify(args) })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(args) } });
      await db.insert(schema.settings)
        .values({ key: "school", value: args.school.trim() })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.school.trim() } });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPointer: defineAction({
    description: "يضبط مؤشر تسلسل مواضيع فصل معين لصف معين برقم الموضوع التالي ومعرّف آخر موضوع مغطى، ويرجع المؤشر النهائي المخزّن حتى تتحقق منه الواجهة قبل أي رسالة نجاح. وضع advance يقدّم فقط وما يرجّع المؤشر لورا أبدًا.",
    request: z.object({
      grade: z.number().int(),
      chapter: z.string().min(1).max(120),
      // السقف 200 لا 50 (v1.8.3): أطول فصل بالمنهج الحالي 11
      // موضوعًا (التكاثر، السادس) فالسقف ما كان يقيّد شيئًا
      // اليوم، بس فصل مستقبلي أطول من 50 كان يرفض المؤشر كله.
      // رفعه ما يمس المؤشرات المحفوظة: قيمها دون السقفين،
      // وحارس maxIndex بعده يمنع تجاوز قائمة الفصل نفسها.
      nextIndex: z.number().int().min(0).max(200),
      lastTopicId: z.string().max(80).nullable(),
      /** عدد مواضيع القائمة اللي انحسب المؤشر عليها: حارس الحد */
      maxIndex: z.number().int().min(0).max(200),
      mode: z.enum(["set", "advance"]).optional(),
    }),
    response: z.object({ ok: z.boolean(), nextIndex: z.number(), lastTopicId: z.string().nullable() }),
    async handler(ctx, args) {
      if (args.nextIndex > args.maxIndex)
        throw new Error("المؤشر تجاوز عدد مواضيع الفصل، فما انكتب");
      const db = ctx.db<typeof schema>();
      const key = `ptr:${args.grade}:${args.chapter}`;
      const requested = { nextIndex: args.nextIndex, lastTopicId: args.lastTopicId };
      let final = requested;
      if (args.mode === "advance") {
        const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
        final = advancePointer(row ? parseStoredPointer(row.value) : null, requested);
      }
      const value = JSON.stringify(final);
      await db.insert(schema.settings).values({ key, value })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      ctx.invalidateQueries();
      return { ok: true, ...final };
    },
  }),

  deletePlan: defineAction({
    description: "يحذف خطة يومية محفوظة.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await ctx.db<typeof schema>().delete(schema.plans).where(eq(schema.plans.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadAnnual: defineAction({
    description: "يرفع ملف الخطة السنوية الجاهز (PDF) لصف معين ويحفظه خلف القسم المطوي.",
    request: z.object({
      grade: z.number().int(),
      name: z.string().min(1).max(200),
      contentType: z.string().max(100),
      dataBase64: z.string().min(1),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const key = `annual/${args.grade}-${Date.now()}-${args.name.replace(/[^\w.\-]+/g, "_")}`;
      const bytes = Uint8Array.from(atob(args.dataBase64), (c) => c.charCodeAt(0));
      await ctx.blobs.put(key, bytes, { contentType: args.contentType || "application/pdf" });
      const [row] = await ctx.db<typeof schema>().insert(schema.annualFiles)
        .values({ grade: args.grade, name: args.name, blobKey: key, contentType: args.contentType || "application/pdf" })
        .returning();
      if (!row) throw new Error("ما انحفظ الملف");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  // لا يوجد إجراء لرفع ملف التصدير لعنوان قابل للفتح عمدًا: خطط raad
  // ما تنحط على رابط تنزيل عام. التصدير يبقى بجهازه (مشاركة النظام،
  // فتح بتبويب، نسخ نص، ضغط مطوّل على الصورة).

  setAnnualGrade: defineAction({
    description: "يصحّح صف ملف خطة سنوية مرفوع (ثالث أو سادس) إذا انرفع بصف خاطئ.",
    request: z.object({ id: z.number().int(), grade: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await ctx.db<typeof schema>().update(schema.annualFiles)
        .set({ grade: args.grade === 6 ? 6 : 3 }).where(eq(schema.annualFiles.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteAnnual: defineAction({
    description: "يحذف ملف خطة سنوية مرفوعًا.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.annualFiles).where(eq(schema.annualFiles.id, args.id));
      if (row) {
        await ctx.blobs.delete(row.blobKey).catch(() => undefined);
        await db.delete(schema.annualFiles).where(eq(schema.annualFiles.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
