import { CURRICULUM } from "./data";

/**
 * مؤشر مواضيع الفصل بمعرّف ثابت لا برقم وحده (v1.8.1، مراجعة
 * Antigravity). الرقم وحده كان يقفز أو يكرر بصمت لو تغيّرت قائمة
 * المواضيع أو انكتب المؤشر غلط مرة: ما في شي بالرقم يقول أي موضوع
 * كان آخر ما انغطى. هسه كل مؤشر يحمل معرّف آخر موضوع مغطى ويّا
 * الرقم، وعند القراءة يتحقق البرنامج منهما معًا ويصلّح الرقم من
 * المعرّف إن اختلفا، لأن المعرّف هو الأصدق.
 */
export type TopicPointer = {
  nextIndex: number;
  lastTopicId: string | null;
  /** مؤشر قديم برقم وحده قبل v1.8.1؛ يُرحَّل صامتًا عند أول قراءة */
  legacy?: boolean;
};

const hashTopic = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/** معرّف مشتق ثابت لموضوع منهج، مثل g3-ch1-t1. موضوع ضافه raad
 * بنفسه ما إله مكان بالمنهج، فمعرّفه بصمة اسمه ضمن فصله، فيبقى
 * معروفًا حتى لو تحرك مكانه بالقائمة. */
export function topicIdAt(grade: number, chapter: string, index: number, topic?: string): string {
  const chapters = CURRICULUM[grade]?.chapters ?? [];
  const ci = chapters.findIndex((c) => c.name === chapter);
  const base = `g${grade}-ch${ci >= 0 ? ci + 1 : 0}`;
  if (topic) {
    const known = ci >= 0 ? (chapters[ci]?.topics ?? []) : [];
    const ki = known.indexOf(topic);
    return ki >= 0 ? `${base}-t${ki + 1}` : `${base}-x${hashTopic(topic)}`;
  }
  return `${base}-t${index + 1}`;
}

export const topicIds = (grade: number, chapter: string, topics: string[]): string[] =>
  topics.map((t, i) => topicIdAt(grade, chapter, i, t));

/** مؤشر كامل من رقم الموضوع التالي: الرقم محروس بحد القائمة،
 * والمعرّف هو موضوع ما قبل الرقم (أو لا شي عند بداية الفصل). */
export function pointerForIndex(
  grade: number, chapter: string, topics: string[], index: number,
): TopicPointer {
  const nextIndex = Math.max(0, Math.min(Math.trunc(index) || 0, topics.length));
  return {
    nextIndex,
    lastTopicId: nextIndex > 0 ? topicIdAt(grade, chapter, nextIndex - 1, topics[nextIndex - 1]) : null,
  };
}

/**
 * التحقق عند القراءة وإصلاحه بالبحث عن المعرّف، والترحيل الصامت
 * للمؤشرات القديمة. ثلاث حالات:
 * - معرّف معروف بالقائمة: الرقم يتبعه (المعرّف + 1)، ولو اختلفا
 *   انصلح الرقم دون ما ينتبه raad.
 * - رقم وحده (مؤشر قبل v1.8.1): الرقم يبقى مثل ما هو حرفيًا، بلا
 *   تصفير ولا إعادة ترقيم، وينضاف له معرّف الموضوع اللي قبله.
 * - معرّف ما موجود بالقائمة الحالية (موضوع يدوي راح من الجلسة
 *   مثلًا) أو رقم أبعد من القائمة: ما نعرف الحقيقة، فالمخزّن يبقى
 *   مثل ما هو والعرض وحده ينحرس بحد القائمة. التصفير هنا كان
 *   يمسح تقدم raad كله بلا سبب.
 */
export function resolvePointer(
  stored: TopicPointer | undefined, grade: number, chapter: string, topics: string[],
): { pointer: TopicPointer; changed: boolean } {
  if (!stored) return { pointer: { nextIndex: 0, lastTopicId: null }, changed: false };
  const nextIndex = Math.max(0, Math.trunc(stored.nextIndex) || 0);
  let pointer: TopicPointer;
  if (stored.lastTopicId) {
    const at = topicIds(grade, chapter, topics).indexOf(stored.lastTopicId);
    pointer = at >= 0
      ? { nextIndex: at + 1, lastTopicId: stored.lastTopicId }
      : { nextIndex, lastTopicId: stored.lastTopicId };
  } else if (nextIndex > 0 && nextIndex <= topics.length) {
    pointer = pointerForIndex(grade, chapter, topics, nextIndex);
  } else {
    pointer = { nextIndex, lastTopicId: null };
  }
  return {
    pointer,
    changed: !!stored.legacy
      || pointer.nextIndex !== stored.nextIndex
      || pointer.lastTopicId !== stored.lastTopicId,
  };
}
