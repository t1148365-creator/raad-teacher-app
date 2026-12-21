/**
 * ذاكرة مؤقتة بحد بايتات وعدد معًا (v1.8.1، مراجعة Antigravity).
 * العدد وحده ما يحمي الآيفون: 28 ورقة خفيفة شي، و28 ورقة بصفحتين
 * كثيفتين شي ثاني تمامًا، والفرق هو اللي يخلي iOS يقفل التبويب
 * ويطلع raad للرئيسية. الأقدم استعمالًا يطلع أولًا حتى يدخل
 * المجموع بالحدين، والعنصر الأكبر من الحد كله ما ينخزن أصلًا:
 * يستعمله الطالب مرة وحدة ويموت ويّاه، لا يطرد كل شي غيره.
 */
export class ByteCache<V> {
  private map = new Map<string, { value: V; bytes: number }>();
  private total = 0;

  constructor(private maxBytes: number, private maxCount: number) {}

  get size() { return this.map.size; }
  get bytes() { return this.total; }
  has(key: string) { return this.map.has(key); }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // الاستعمال يجدد الموضع: الورقة اللي يرجع لها raad ما تطلع
    // لأنها انرسمت من زمان
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /** يرجع false إن العنصر أكبر من الحد كله فما انخزن. */
  set(key: string, value: V, bytes: number): boolean {
    this.delete(key);
    const size = Math.max(0, Math.round(bytes) || 0);
    if (size > this.maxBytes || this.maxCount < 1) return false;
    this.map.set(key, { value, bytes: size });
    this.total += size;
    while (this.total > this.maxBytes || this.map.size > this.maxCount) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
    return this.map.has(key);
  }

  delete(key: string): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.map.delete(key);
    this.total -= entry.bytes;
    return true;
  }

  clear() {
    this.map.clear();
    this.total = 0;
  }
}
