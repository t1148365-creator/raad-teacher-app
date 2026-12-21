/** مسبح كتابة واحد للبرنامج كله، بحدٍّ مقاس على الإجراءات الحقيقية.
 *
 * القياس (2026-12-21، بعد لقطة raad بفصل 5 خطط سقطت رابعتها):
 * خدمة الكتابة نفسها ما رفضت شيئًا — 6 و12 و20 طلبًا مباشرًا معًا
 * اكتملت كلها بـ36 و31 و24 ثانية. الاختناق عاملُ إجراءات البرنامج:
 * 14 إجراء توليد معًا رجّع 8 نجاحات و6 رفوض صريحة «space worker
 * overloaded; retry after 2000ms»، و8 معًا و6 معًا مرّوا نظيفين.
 * فالحد 8 إجراءات متزامنة للبرنامج كله، والبرنامج كان يرسل 14 قسمًا
 * ويضاعف أغلبها بسباق مكرر بعد 18 ثانية (أغلب الأقسام تتجاوزها)،
 * فالرفض كان حتميًا لا حظًا سيئًا، وإعادة المحاولة الفورية كانت
 * تزيد الازدحام بدل ما تعالجه.
 *
 * هسه: مسبح عام واحد تمرّ بيه كل كتابة (يوم واحد، فصل كامل، إعادة
 * صياغة، كتابة الخلفية) بستة طلبات كحد أقصى، فيبقى مقعدان للحفظ
 * والمؤشر وقراءة المكتبة أثناء التوليد. السباق المكرر ما يبدأ إلا
 * والقسم وحده بالمسبح وما في شي ينتظر، والرفض بسبب الازدحام يوقف
 * بدء الطلبات الجديدة مدةَ ما طلبه الخادم ثم ترجع بهدوء. */

export const AI_LIMIT = 6;

export const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Waiter = { priority: number; cap: number; resolve: () => void };
let active = 0;
const queue: Waiter[] = [];
let cooldownUntil = 0;
let cooldownTimer = 0;

function pump() {
  const wait = cooldownUntil - Date.now();
  if (wait > 0) {
    if (!cooldownTimer) {
      cooldownTimer = window.setTimeout(() => { cooldownTimer = 0; pump(); }, wait + 50);
    }
    return;
  }
  // الأعلى أولوية أولًا، وضمن الأولوية نفسها بترتيب الوصول حتى
  // تكتمل خطة الفصل الأولى قبل الأخيرة وتنحفظ وتنسحب مبكرًا.
  // مهام الخلفية بسقفها الخاص فما تحجز المسبح كله.
  for (let i = 0; i < queue.length && active < AI_LIMIT; i++) {
    const w = queue[i]!;
    if (active >= w.cap) continue;
    queue.splice(i, 1); i -= 1;
    active += 1;
    w.resolve();
  }
}

function acquire(priority: number, cap: number): Promise<void> {
  return new Promise((resolve) => {
    const w: Waiter = { priority, cap, resolve };
    const at = queue.findIndex((x) => x.priority > priority);
    if (at < 0) queue.push(w); else queue.splice(at, 0, w);
    pump();
  });
}

function release() {
  active = Math.max(0, active - 1);
  pump();
}

/** رفض الازدحام الصريح من عامل الإجراءات، مع المدة اللي طلبها. */
export function overloadedMs(e: unknown): number | null {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (!/overloaded|too many|429|rate.?limit/i.test(m)) return null;
  const n = /retry after (\d+)\s*ms/i.exec(m);
  return n ? Number(n[1]) : 4_000;
}

export class StoppedError extends Error {
  constructor() { super("stopped"); }
}

export type AiOpts = {
  onRetry?: (attempt: number, err: unknown) => void;
  /** 0 لشغل raad المباشر، 1 لكتابة الخلفية */
  priority?: number;
  /** سقف تزامن أضيق من المسبح (الخلفية بمقعدين حتى لا تحجز شيئًا) */
  cap?: number;
  attempts?: number;
  /** لا تبدأ محاولة جديدة بعد هاي المدة من أول محاولة */
  budgetMs?: number;
  hedge?: boolean;
  stopped?: () => boolean;
  timeoutMs?: number;
};

/** محاولة وحدة داخل مقعدها بالمسبح. السباق المكرر ينتظر حتى يصير
 * القسم وحده بالمسبح وما في شي بالطابور — وقتها بس يفيد، لأنه
 * يعالج قسمًا أخيرًا معلّقًا دون ما يزاحم أحدًا. */
function attemptOnce<T>(fn: () => Promise<T>, hedge: boolean, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    let pending = 0;
    let hedged = false;
    const errors: unknown[] = [];
    const t0 = Date.now();
    const finish = () => { done = true; window.clearInterval(timer); window.clearTimeout(deadline); };
    const run = (extra: boolean) => {
      pending += 1;
      if (extra) active += 1;
      fn().then(
        (v) => { if (extra) release(); if (!done) { finish(); resolve(v); } },
        (e) => {
          if (extra) release();
          errors.push(e); pending -= 1;
          if (!done && pending === 0) { finish(); reject(errors[0]); }
        },
      );
    };
    const deadline = window.setTimeout(() => {
      if (!done) { finish(); reject(new Error("timeout")); }
    }, timeoutMs);
    const timer = hedge
      ? window.setInterval(() => {
          if (done || hedged) { window.clearInterval(timer); return; }
          if (Date.now() - t0 >= 22_000 && active === 1 && queue.length === 0) {
            hedged = true;
            window.clearInterval(timer);
            run(true);
          }
        }, 4_000)
      : 0;
    run(false);
  });
}

/**
 * قسم واحد من أوله لآخره: مقعد بالمسبح، محاولات بانتظار متزايد
 * وعشوائية صغيرة حتى لا ترجع الطلبات المرفوضة كلها بنفس اللحظة،
 * وكل محاولة تعيد أخذ مقعدها من آخر طابور أولويتها فما تحجز
 * المسبح وهي تنتظر. رفض الازدحام يبرّد المسبح كله مدةَ ما طلبه
 * الخادم. يرمي آخر خطأ بس بعد ما تخلص المحاولات أو الميزانية،
 * والمنادي يقرر البديل.
 */
export async function aiSection<T>(fn: () => Promise<T>, opts: AiOpts = {}): Promise<T> {
  const attempts = opts.attempts ?? 5;
  const budgetMs = opts.budgetMs ?? 200_000;
  const waits = [5_000, 12_000, 25_000, 40_000];
  const t0 = Date.now();
  let last: unknown;
  for (let n = 1; n <= attempts; n++) {
    if (opts.stopped?.()) throw new StoppedError();
    await acquire(opts.priority ?? 0, opts.cap ?? AI_LIMIT);
    let held = true;
    const giveUp = () => { if (held) { held = false; release(); } };
    try {
      // الإيقاف أثناء الانتظار بالطابور: ما يبدأ طلب جديد أصلًا
      if (opts.stopped?.()) throw new StoppedError();
      return await attemptOnce(fn, opts.hedge ?? true, opts.timeoutMs ?? 100_000);
    } catch (e) {
      if (e instanceof StoppedError) throw e;
      last = e;
      const busy = overloadedMs(e);
      if (busy !== null) cooldownUntil = Math.max(cooldownUntil, Date.now() + busy + 1_000);
      if (n === attempts || Date.now() - t0 > budgetMs) break;
      opts.onRetry?.(n, e);
      // الانتظار برا المقعد: أقسام غيرها تكمل بهذا الوقت
      giveUp();
      const base = waits[n - 1] ?? 40_000;
      await sleepMs(Math.max(base, busy ?? 0) + Math.random() * 3_000);
    } finally {
      giveUp();
    }
  }
  throw last;
}

/** سبب الفشل بجملة يفهمها raad: رسالة الخادم مصنّفة أصلًا، ورفض
 * الازدحام والمهلة المحلية وانقطاع الشبكة ينعرفون من نص الخطأ. */
export function failureReason(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (overloadedMs(e) !== null) return "البرنامج كان مزدحمًا بالطلبات هالمرة";
  if (/مهلة|timeout|timed out/i.test(m)) return "خدمة الكتابة ما ردّت ضمن المهلة رغم إعادتها";
  if (/ناقص|schema|invalid/i.test(m)) return "رد خدمة الكتابة وصل ناقصًا أو بصيغة ما تنقرأ رغم إعادته";
  if (/fetch|network|connection|offline/i.test(m)) return "انقطع الاتصال أثناء الكتابة";
  if (/خدمة الكتابة/.test(m)) return m.replace(/^.*?(خدمة الكتابة)/, "$1").slice(0, 140);
  return "خدمة الكتابة رفضت الطلب أو تعثّرت رغم إعادته";
}
