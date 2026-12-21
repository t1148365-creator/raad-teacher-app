/**
 * PDF خفيف بلا مكتبات ثقيلة (2026-12-21، بلاغ raad «ثقيله بالفتح
 * ما فتحت» ثم «اريد البرنامج خفيف سلس»).
 *
 * القياس قبل: حزمة الفتح 2.63 ميغابايت، منها عارض PDF.js المدمج
 * 1.45 ميغابايت وjsPDF بتوابعها 0.83. الباني يدمج كل شي بملف واحد
 * (لا تقسيم حزم)، فالاستيراد الكسول داخل الحزمة ما يخفف التنزيل.
 * الحل الحقيقي الوحيد إخراج الثقيل من الحزمة:
 * - توليد PDF هنا مباشرة: صفحاتنا صور JPEG جاهزة، وملف PDF اللي
 *   يضمها بنية بسيطة معروفة (DCTDecode)، فلا حاجة لمكتبة 0.83
 *   ميغابايت — وتنتهي معها تنبيهات أمان jsPDF القديمة كلها.
 * - عارض السنوية يُحمَّل من شبكة توصيل عند أول فتح لقسم السنوية
 *   فقط، بمرآتين وإعادة محاولة، ولا يمسّ فتح البرنامج أبدًا.
 */

export type JpegPage = { bytes: Uint8Array; width: number; height: number };

/** صفحة مفهرسة الألوان (v1.7.0): 16 لونًا من الفورما نفسها بفهارس
 * 4-بت مضغوطة Flate. القياس على ورقة عربية كثيفة: JPEG ‏695
 * كيلوبايت والمفهرسة 223 بنفس البكسلات وحروف أنظف عند تكبير 230٪
 * (لا هالات ضغط حول الحروف). ملف raad أبو 3 ميغابايت صار بهذا
 * بحدود ثلثه. */
export type PdfPageImage =
  | ({ kind: "jpeg" } & JpegPage)
  | { kind: "indexed"; bytes: Uint8Array; width: number; height: number; paletteHex: string };

/** ملف PDF واحد بصفحات A4، كل صفحة صورة JPEG بترتيب المصفوفة. */
export function pdfFromJpegs(pages: PdfPageImage[]): Blob {
  const W = 595.28, H = 841.89; // A4 بالنقاط
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let len = 0;
  const push = (u: Uint8Array) => { chunks.push(u); len += u.length; };
  const text = (s: string) => push(enc.encode(s));
  const offsets: number[] = [];

  // الكائنات: 1 فهرس، 2 صفحات، ثم لكل صفحة (صفحة، محتوى، صورة)
  const pageObj = (i: number) => 3 + i * 3;
  const total = 2 + pages.length * 3;

  text("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const obj = (n: number, body: () => void) => {
    offsets[n] = len;
    text(`${n} 0 obj\n`);
    body();
    text("\nendobj\n");
  };
  obj(1, () => text("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => text(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] /Count ${pages.length} >>`));
  pages.forEach((p, i) => {
    const n = pageObj(i);
    obj(n, () => text(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
      `/Resources << /XObject << /Im${i} ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
    ));
    const stream = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(n + 1, () => text(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`));
    obj(n + 2, () => {
      text(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} ` +
        (p.kind === "indexed"
          ? `/ColorSpace [/Indexed /DeviceRGB 15 <${p.paletteHex}>] /BitsPerComponent 4 /Filter /FlateDecode `
          : `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `) +
        `/Length ${p.bytes.length} >>\nstream\n`);
      push(p.bytes);
      text("\nendstream");
    });
  });
  const xref = len;
  text(`xref\n0 ${total + 1}\n0000000000 65535 f \n`);
  for (let n = 1; n <= total; n++) text(`${String(offsets[n] ?? 0).padStart(10, "0")} 00000 n \n`);
  text(`trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

/* ---------- عارض PDF عند الحاجة فقط ---------- */

export type PdfDoc = {
  numPages: number;
  getPage: (n: number) => Promise<PdfPage>;
  destroy: () => Promise<void>;
};
export type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) =>
    { promise: Promise<void>; cancel: () => void };
};
type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (o: { url: string }) => { promise: Promise<PdfDoc> };
};

const MIRRORS = [
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174",
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build",
];
let cached: Promise<PdfJs> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    const t = setTimeout(() => { s.remove(); reject(new Error("مهلة تحميل العارض")); }, 20_000);
    s.onload = () => { clearTimeout(t); resolve(); };
    s.onerror = () => { clearTimeout(t); s.remove(); reject(new Error("ما وصل العارض")); };
    document.head.appendChild(s);
  });
}

/** يحمّل PDF.js مرة وحدة عند أول حاجة، ويجرّب المرآة الثانية إن
 * فشلت الأولى. الفشل ما ينحفظ، فزر إعادة المحاولة يجرّب صدقًا. */
export function loadPdfJs(): Promise<PdfJs> {
  if (cached) return cached;
  cached = (async () => {
    let last: unknown = null;
    for (const base of MIRRORS) {
      try {
        await loadScript(`${base}/pdf.min.js`);
        const lib = (window as unknown as { pdfjsLib?: PdfJs }).pdfjsLib;
        if (!lib) throw new Error("العارض ما تهيّأ");
        lib.GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.min.js`;
        return lib;
      } catch (e) { last = e; }
    }
    cached = null;
    throw last instanceof Error ? last : new Error("ما وصل العارض");
  })();
  return cached;
}

/** تجهيز صامت بوقت الفراغ، مثلًا من ينفتح قسم السنوية، حتى ضغطة
 * «عرضها هنا» تلقى العارض جاهزًا. الفشل هنا ساكت عمدًا: الرسالة
 * تطلع عند الحاجة الحقيقية فقط. */
export function warmPdfJs() {
  const run = () => { void loadPdfJs().catch(() => undefined); };
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback;
  if (ric) ric(run); else setTimeout(run, 400);
}
