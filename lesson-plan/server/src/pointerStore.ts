/**
 * صيغة مؤشر المواضيع بالمخزن (v1.8.1): {nextIndex, lastTopicId}
 * بدل رقم وحده. المؤشرات القديمة برقم وحده تنقرأ مثل ما هي
 * موسومة legacy، والواجهة وحدها تعرف المنهج فهي اللي ترحّلها
 * صامتًا بمعرّف الموضوع اللي قبل الرقم. الخادم ما يصفّر ولا
 * يعيد ترقيم شي أبدًا.
 */
export type StoredPointer = { nextIndex: number; lastTopicId: string | null; legacy?: boolean };

export function parseStoredPointer(raw: string): StoredPointer | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^-?\d+$/.test(text)) {
    return { nextIndex: Math.max(0, Number(text) || 0), lastTopicId: null, legacy: true };
  }
  try {
    const v = JSON.parse(text) as { nextIndex?: unknown; lastTopicId?: unknown };
    if (typeof v.nextIndex !== "number" || !Number.isFinite(v.nextIndex)) return null;
    return {
      nextIndex: Math.max(0, Math.trunc(v.nextIndex)),
      lastTopicId: typeof v.lastTopicId === "string" && v.lastTopicId ? v.lastTopicId.slice(0, 80) : null,
    };
  } catch {
    return null;
  }
}

/**
 * حارس التقدم: حفظ خطة يقدّم المؤشر وما يرجّعه أبدًا. خطة انفتحت
 * قبل ما يتحرك المؤشر من جهاز ثاني أو خطة فصل، وحفظها اكتمل
 * بعدها، كانت ترجّع المؤشر لورا بلا ما ينتبه أحد. عند التساوي
 * يفوز الطلب الجديد لأنه يحمل معرّفًا متحققًا منه بالقائمة
 * الحالية. الرجوع القصدي (رجّع موضوع، من بداية الفصل) يروح
 * بوضع set الصريح، لا من هنا.
 */
export function advancePointer(
  existing: StoredPointer | null,
  requested: { nextIndex: number; lastTopicId: string | null },
): { nextIndex: number; lastTopicId: string | null } {
  if (existing && existing.nextIndex > requested.nextIndex) {
    return { nextIndex: existing.nextIndex, lastTopicId: existing.lastTopicId };
  }
  return requested;
}
