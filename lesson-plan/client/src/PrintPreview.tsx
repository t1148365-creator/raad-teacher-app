/**
 * معاينة قبل الطباعة — منطق معاينة «سجلّي» نفسه (قرص بإصبعين حول نقطة
 * المنتصف، نقرة مزدوجة، سحب طبيعي، أزرار تكبير وملاءمة تُقاس من حاوية
 * التمرير الفعلية لا من عرض النافذة)، مطبّقًا على ورقة الخطة العمودية.
 *
 * الصورة المعروضة هي صور JPEG النهائية نفسها اللي تدخل ملف PDF،
 * فما يشوفه raad هنا هو ما يُطبع حرفيًا. علامات المشاكل طبقة فوگ
 * الصورة تنطفئ بزر، وما تدخل الملف أبدًا.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle, Bell, BellOff, Check, ChevronLeft, ChevronRight, Eye, EyeOff, FileText, Image as ImageIcon, Loader2,
  Maximize, Pencil, X, ZoomIn, ZoomOut,
} from "lucide-react";
import type { PlanIssue, RenderedPlan } from "./planSheet";
import { METHODS, type PlanData } from "./data";

// أبعاد A4 العمودي بالبكسل عند 96dpi، وفراغ الشاشة حول كل صفحة (سجلّي)
const A4 = { width: 794, height: 1123, gap: 16 };

/** تنقّل معاينة الفصل الكاملة: ورقة ورقة بصورة الملف نفسه، وعدد
 * مشاكل كل ورقة (null بعدها تُرسم بالخلفية). */
export type SheetNav = {
  index: number; total: number; sheetTitle: string; dateLabel: string;
  issuesPerSheet: (number | null)[]; onSheet: (i: number) => void;
};

export function PrintPreview({ rendered, extraIssues, title, busy, onClose, onEdit, onExport, nav, actions, editLabel, fix, fontBar, note }: {
  rendered: RenderedPlan; extraIssues: PlanIssue[]; title: string; busy: string;
  /** شرح واجهة بس (مثل قلّة أسئلة التقويم المطابقة): ما يدخل الورقة ولا الملف */
  note?: string;
  onClose: () => void; onEdit: () => void; onExport?: (kind: "pdf" | "png") => void;
  nav?: SheetNav; actions?: ReactNode; editLabel?: string;
  /** تعديل الحقول المنبّه عليها من المعاينة نفسها وإسكات تنبيهاتها */
  fix?: IssueFix;
  /** تغيير نوع خط الورقة وحجمه فوق المعاينة نفسها */
  fontBar?: ReactNode;
}) {
  const issues = [...extraIssues, ...rendered.issues];
  const errors = issues.filter((i) => i.severity === "error").length;
  const [zoom, setZoom] = useState(45);
  const [marks, setMarks] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ field: string; empty?: boolean } | null>(null);
  const [fixErr, setFixErr] = useState("");
  const [fixBusy, setFixBusy] = useState("");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(45);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);

  // الملاءمة تُقاس من حاوية التمرير الفعلية لا من window.innerWidth
  // (قد يختلفان داخل إطار Muse فتُقصّ الورقة) — ملاحظة سجلّي نفسها.
  const fitWidthZoom = useCallback(() => {
    const w = scrollerRef.current?.clientWidth ?? window.innerWidth;
    return Math.max(10, Math.min(130, Math.floor((w - 24) / A4.width * 100)));
  }, []);
  const fitPageZoom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return fitWidthZoom();
    return Math.max(10, Math.min(fitWidthZoom(), Math.floor((el.clientHeight - 24) / A4.height * 100)));
  }, [fitWidthZoom]);
  const goZoom = useCallback((z: number, resetScroll = false) => {
    zoomRef.current = z;
    setZoom(z);
    if (resetScroll) {
      requestAnimationFrame(() => {
        const s = scrollerRef.current;
        if (s) { s.scrollLeft = 0; s.scrollTop = 0; }
      });
    }
  }, []);
  useLayoutEffect(() => { goZoom(fitWidthZoom(), true); }, [fitWidthZoom, goZoom]);

  // تكبير بالأزرار حول مركز الشاشة حتى لا تقفز الورقة أو تعلق مزاحة
  const zoomTo = useCallback((raw: number) => {
    const z = Math.max(10, Math.min(400, Math.round(raw)));
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!scroller || !sheet || z === zoomRef.current) { goZoom(z); return; }
    const sr = scroller.getBoundingClientRect();
    const cx = sr.left + sr.width / 2;
    const cy = sr.top + sr.height / 2;
    const r = sheet.getBoundingClientRect();
    const rx = r.width ? (cx - r.left) / r.width : 0.5;
    const ry = r.height ? (cy - r.top) / r.height : 0.5;
    goZoom(z);
    requestAnimationFrame(() => {
      const nr = sheet.getBoundingClientRect();
      scroller.scrollLeft += (nr.left + rx * nr.width) - cx;
      scroller.scrollTop += (nr.top + ry * nr.height) - cy;
      if (A4.width * z / 100 <= scroller.clientWidth - 24) scroller.scrollLeft = 0;
    });
  }, [goZoom]);

  // قرص ونقرة مزدوجة وCtrl+عجلة: مستمعات أصلية غير سلبية لمنع
  // تقريب المتصفح نفسه، وإصبع واحد يبقى تمريرًا طبيعيًا.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const clampZoom = (z: number) => Math.max(10, Math.min(400, Math.round(z)));
    let pinch: { dist: number; zoom: number; rx: number; ry: number } | null = null;
    let tapStart: { t: number; x: number; y: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    let raf = 0;
    const sheetRatio = (clientX: number, clientY: number) => {
      const sheet = sheetRef.current;
      if (!sheet) return { rx: 0.5, ry: 0.5 };
      const r = sheet.getBoundingClientRect();
      return {
        rx: r.width ? (clientX - r.left) / r.width : 0.5,
        ry: r.height ? (clientY - r.top) / r.height : 0.5,
      };
    };
    const applyZoom = (z: number, clientX: number, clientY: number, rx: number, ry: number) => {
      if (z === zoomRef.current) return;
      zoomRef.current = z;
      setZoom(z);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const sheet = sheetRef.current;
        if (!sheet) return;
        if (A4.width * z / 100 <= scroller.clientWidth - 24) { scroller.scrollLeft = 0; return; }
        const r = sheet.getBoundingClientRect();
        scroller.scrollLeft += (r.left + rx * r.width) - clientX;
        scroller.scrollTop += (r.top + ry * r.height) - clientY;
      });
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const a = e.touches[0]!, b = e.touches[1]!;
        pinch = {
          dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
          zoom: zoomRef.current,
          ...sheetRatio((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
        };
        tapStart = null;
      } else if (e.touches.length === 1) {
        const t = e.touches[0]!;
        tapStart = { t: Date.now(), x: t.clientX, y: t.clientY };
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinch && pinch.dist > 0) {
        e.preventDefault();
        const a = e.touches[0]!, b = e.touches[1]!;
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        applyZoom(clampZoom(pinch.zoom * d / pinch.dist),
          (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, pinch.rx, pinch.ry);
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0 && tapStart && e.changedTouches.length === 1) {
        const t = e.changedTouches[0]!;
        const quick = Date.now() - tapStart.t < 250
          && Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y) < 12;
        if (quick) {
          if (Date.now() - lastTap.t < 350 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 40) {
            e.preventDefault();
            const f = fitWidthZoom();
            if (zoomRef.current <= f + 5) {
              const { rx, ry } = sheetRatio(t.clientX, t.clientY);
              applyZoom(Math.min(400, Math.max(140, f * 3)), t.clientX, t.clientY, rx, ry);
            } else {
              zoomRef.current = f;
              setZoom(f);
              requestAnimationFrame(() => { scroller.scrollLeft = 0; scroller.scrollTop = 0; });
            }
            lastTap = { t: 0, x: 0, y: 0 };
          } else {
            lastTap = { t: Date.now(), x: t.clientX, y: t.clientY };
          }
        }
        tapStart = null;
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const { rx, ry } = sheetRatio(e.clientX, e.clientY);
      applyZoom(clampZoom(zoomRef.current * Math.exp(-e.deltaY * 0.002)), e.clientX, e.clientY, rx, ry);
    };
    let lastFit = fitWidthZoom();
    const onResize = () => {
      const f = fitWidthZoom();
      if (zoomRef.current <= lastFit + 1 && f !== zoomRef.current) {
        zoomRef.current = f;
        setZoom(f);
        requestAnimationFrame(() => { scroller.scrollLeft = 0; scroller.scrollTop = 0; });
      }
      lastFit = f;
    };
    window.addEventListener("resize", onResize);
    scroller.addEventListener("touchstart", onTouchStart, { passive: false });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd, { passive: false });
    scroller.addEventListener("touchcancel", onTouchEnd, { passive: false });
    scroller.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      scroller.removeEventListener("wheel", onWheel);
    };
  }, [fitWidthZoom]);

  // ورقة جديدة تبدأ ملامة من الأعلى وبلا مشكلة مختارة من سابقتها
  const navIndex = nav?.index;
  useEffect(() => {
    if (navIndex === undefined) return;
    setSelected(null); setEditing(null); setFixErr("");
    goZoom(fitWidthZoom(), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navIndex]);

  // سحب أفقي واضح والورقة بملاءمتها ينقل بين أوراق الفصل (يمينًا
  // للتالية مثل تقليب كتاب عربي)؛ مكبّرةً يبقى السحب تنقّلًا بيها.
  const navRef = useRef(nav);
  navRef.current = nav;
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let start: { x: number; y: number; t: number } | null = null;
    const down = (e: TouchEvent) => {
      start = e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, t: Date.now() } : null;
    };
    const up = (e: TouchEvent) => {
      const n = navRef.current;
      if (!start || !n || e.changedTouches.length !== 1) { start = null; return; }
      const dx = e.changedTouches[0]!.clientX - start.x;
      const dy = e.changedTouches[0]!.clientY - start.y;
      const quick = Date.now() - start.t < 600;
      start = null;
      if (!quick || Math.abs(dx) < 70 || Math.abs(dy) > 45) return;
      if (zoomRef.current > fitWidthZoom() + 5) return;
      if (dx > 0 && n.index < n.total - 1) n.onSheet(n.index + 1);
      else if (dx < 0 && n.index > 0) n.onSheet(n.index - 1);
    };
    scroller.addEventListener("touchstart", down, { passive: true });
    scroller.addEventListener("touchend", up, { passive: true });
    return () => { scroller.removeEventListener("touchstart", down); scroller.removeEventListener("touchend", up); };
  }, [fitWidthZoom]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      const n = navRef.current;
      if (!n) return;
      if (e.key === "ArrowLeft" && n.index < n.total - 1) n.onSheet(n.index + 1);
      if (e.key === "ArrowRight" && n.index > 0) n.onSheet(n.index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const locate = (issue: PlanIssue) => {
    setSelected(issue.id);
    setMarks(true);
    const scroller = scrollerRef.current;
    if (!scroller || issue.page === undefined || !issue.rect) return;
    const z = Math.max(zoomRef.current, Math.min(170, fitWidthZoom() * 2));
    goZoom(z);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const pageH = A4.height * z / 100;
      const pageW = A4.width * z / 100;
      const top = 12 + issue.page! * (pageH + A4.gap) + (issue.rect!.y / 297) * pageH;
      scroller.scrollTo({
        top: Math.max(0, top - 70),
        left: Math.max(0, (issue.rect!.x / 210) * pageW - 30),
        behavior: "smooth",
      });
    }));
  };

  // ضغطة المشكلة تفتح تعديل حقلها هنا (v1.8.2)، لا تودي raad
  // للمحرر وترجّعه. المشكلة بلا حقل (أقسام بعدها تنكتب) توديه لموضعها بس.
  const openIssue = (issue: PlanIssue, show = true) => {
    if (show) locate(issue); else { setSelected(issue.id); setMarks(true); }
    if (fix && issue.field) setEditing({ field: issue.field, empty: issue.empty });
  };
  const blankOk = fix?.data.blankOk ?? [];
  const setBlank = async (field: string, on: boolean) => {
    if (!fix) return;
    setFixBusy(field); setFixErr("");
    try {
      await fix.save({ data: { blankOk: on ? [...new Set([...blankOk, field])] : blankOk.filter((f) => f !== field) } });
    } catch (e) {
      setFixErr(e instanceof Error ? e.message : "الحفظ ما اكتمل، جرّب مرة ثانية.");
    }
    setFixBusy("");
  };

  const ctl = "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-2 text-sm font-bold text-white active:opacity-75 disabled:opacity-30";
  const pageW = A4.width * zoom / 100;
  const pageH = A4.height * zoom / 100;

  return (
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="معاينة قبل الطباعة"
      className="no-print fixed inset-0 z-40 flex flex-col bg-[#1d2623] pt-safe">
      <header className="px-3 pb-2 pt-2 text-white">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="إغلاق المعاينة" onClick={onClose} className={`${ctl} shrink-0 px-2.5`}>
            <X size={18} />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold">معاينة قبل الطباعة — {title}</span>
            <span className="block text-[12px] text-white/65">
              {rendered.pages.length === 1 ? "صفحة A4 واحدة كاملة" : `${rendered.pages.length} صفحات A4 دون قص`}
              {" · "}خط {rendered.pt} نقطة · هاي صورة الملف نفسه، لا تقريب
            </span>
          </span>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${issues.length === 0 ? "bg-[#c6e265] text-[#0b3b39]" : errors ? "bg-[#b3261e] text-white" : "bg-[#e8a13a] text-[#3a2703]"}`}>
            {issues.length === 0 ? "جاهزة للطباعة ✓" : `${issues.length} ${issues.length === 1 ? "مشكلة" : "مشاكل"}`}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <button type="button" aria-label="تصغير المعاينة" className={ctl} disabled={zoom <= 10}
            onClick={() => zoomTo(zoom - 10)}><ZoomOut size={16} /></button>
          <output aria-live="polite" aria-label="نسبة التكبير" className="w-14 text-center text-sm font-bold" dir="ltr">{zoom}%</output>
          <button type="button" aria-label="تكبير المعاينة" className={ctl} disabled={zoom >= 400}
            onClick={() => zoomTo(zoom + 10)}><ZoomIn size={16} /></button>
          <button type="button" className={`${ctl} flex-1 whitespace-nowrap`} onClick={() => goZoom(fitPageZoom(), true)}>
            <Maximize size={15} /> الورقة كاملة
          </button>
          <button type="button" aria-pressed={marks} className={ctl} onClick={() => setMarks((v) => !v)}>
            {marks ? <Eye size={15} /> : <EyeOff size={15} />} العلامات
          </button>
        </div>
        {fontBar}
        {nav && (
          <div className="mt-2 rounded-2xl bg-white/8 px-2.5 py-2">
            <div className="flex items-center gap-1.5">
              <button type="button" aria-label="الورقة السابقة" disabled={nav.index === 0}
                onClick={() => nav.onSheet(nav.index - 1)} className={`${ctl} shrink-0`}>
                <ChevronRight size={18} /> السابقة
              </button>
              <span className="min-w-0 flex-1 text-center">
                <span role="status" className="block text-[13px] font-bold">
                  ورقة {nav.index + 1} من {nav.total}
                  <span className="font-normal text-white/65"> · {nav.dateLabel}</span>
                </span>
                <span className="block text-[12px] leading-snug text-white/75">{nav.sheetTitle}</span>
              </span>
              <button type="button" aria-label="الورقة التالية" disabled={nav.index >= nav.total - 1}
                onClick={() => nav.onSheet(nav.index + 1)} className={`${ctl} shrink-0`}>
                التالية <ChevronLeft size={18} />
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap justify-center gap-1.5" role="group" aria-label="أوراق الفصل">
              {nav.issuesPerSheet.map((n, i) => (
                <button key={i} type="button" onClick={() => nav.onSheet(i)}
                  aria-current={i === nav.index ? "true" : undefined}
                  aria-label={`ورقة ${i + 1}${n === null ? "، بعدها تُفحص" : n === 0 ? "، جاهزة بلا مشاكل" : `، بيها ${n} ${n === 1 ? "مشكلة" : "مشاكل"}`}`}
                  className={`inline-flex min-h-[38px] items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold ${i === nav.index ? "bg-[#c6e265] text-[#0b3b39]" : "bg-white/10 text-white"}`}>
                  {i + 1}
                  {n === null
                    ? <Loader2 size={11} className="animate-spin opacity-60" />
                    : n === 0
                      ? <Check size={12} className={i === nav.index ? "" : "text-[#c6e265]"} />
                      : <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d92d20] px-1 text-[10px] text-white">{n}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={scrollerRef} dir="ltr" aria-label="صورة الورقة النهائية. قرص للتكبير وسحب للتنقل ونقرة مزدوجة."
          className="min-h-0 flex-1 overflow-auto bg-[#39433f]" style={{ touchAction: "pan-x pan-y" }}>
          <div style={{ padding: 12, width: "max-content", minWidth: "100%", boxSizing: "border-box" }}>
            <div ref={sheetRef} className="mx-auto" style={{ width: pageW }}>
              {rendered.pages.map((p, pi) => (
                <div key={pi} className="relative bg-white shadow-[0_4px_24px_rgba(0,0,0,0.45)]"
                  style={{ width: pageW, height: pageH, marginTop: pi ? A4.gap : 0 }}>
                  <img src={p.url} alt={`الصفحة ${pi + 1} من الخطة كما ستُطبع بالضبط`}
                    draggable={false} className="block h-full w-full select-none" />
                  {marks && issues.map((issue, ii) => issue.page === pi && issue.rect && (
                    <button key={issue.id} type="button" onClick={() => openIssue(issue, false)}
                      aria-label={`مشكلة ${ii + 1} على الورقة: ${issue.title}${fix && issue.field ? ". اضغط حتى تعدّلها هنا" : ""}`}
                      className="absolute min-h-0 cursor-pointer rounded-[3px] p-0"
                      style={{
                        left: `${(issue.rect.x / 210) * 100}%`,
                        top: `${(issue.rect.y / 297) * 100}%`,
                        width: `${(issue.rect.w / 210) * 100}%`,
                        height: `${(issue.rect.h / 297) * 100}%`,
                        border: `${selected === issue.id ? 3 : 2}px solid ${issue.severity === "error" ? "#d92d20" : "#e8871a"}`,
                        background: selected === issue.id
                          ? (issue.severity === "error" ? "rgba(217,45,32,0.14)" : "rgba(232,135,26,0.16)")
                          : "transparent",
                      }}>
                      <span className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold text-white"
                        style={{ background: issue.severity === "error" ? "#d92d20" : "#e8871a" }}>
                        {ii + 1}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>

        <aside className="max-h-[42%] shrink-0 overflow-y-auto bg-[var(--surface)] px-3.5 pt-3 pb-safe text-[var(--text)] lg:max-h-none lg:w-[350px]"
          aria-label="مشاكل الصورة والكلام قبل الطباعة">
          {issues.length === 0 ? (
            <div className="rounded-2xl bg-[#0b3b39] px-4 py-3.5 text-white" role="status">
              <p className="flex items-center gap-2 text-[15px] font-bold">
                <Check size={18} className="text-[#c6e265]" /> جاهزة للطباعة ✓
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-white/75">
                {rendered.silenced.length
                  ? `ما بيها قص ولا فيض ولا مشكلة كلام. ${rendered.silenced.length === 1 ? "حقل واحد خلّيته فارغًا بقصدك" : `${rendered.silenced.length} حقول خلّيتها فارغة بقصدك`} بهاي الخطة، فيطلع فارغًا بالطباعة مثل ما ردت.`
                  : "الفورما كاملة بحقولها الستة عشر وخانتي اسم المشرف والتوقيع، وما بيها قص ولا فيض ولا حقل فارغ ولا مشكلة كلام."}
              </p>
            </div>
          ) : (
            <>
              <h2 className="text-[15px] font-bold">
                مشاكل الصورة والكلام
                <span className="ms-2 text-[12px] font-normal text-[var(--dim)]">
                  {errors ? `${errors} لازم تتصلح · ` : ""}اضغط المشكلة أو علامتها على الورقة وعدّلها هنا قبل الطبع
                </span>
              </h2>
              <ol className="mt-2 space-y-1.5">
                {issues.map((issue, ii) => (
                  <li key={issue.id} className={`rounded-xl border ${selected === issue.id ? "border-[var(--accent)] bg-[var(--bg)]" : "border-[var(--border)]"}`}>
                    <button type="button" onClick={() => openIssue(issue)}
                      aria-label={`مشكلة ${ii + 1}: ${issue.title}. ${fix && issue.field ? "تعديلها هنا بالمعاينة" : issue.rect ? "إظهار موضعها على الورقة" : ""}`}
                      className="flex w-full items-start gap-2.5 px-3 py-2.5 text-right">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white"
                        style={{ background: issue.severity === "error" ? "#d92d20" : "#e8871a" }}>
                        {ii + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-sm font-bold">
                          <AlertTriangle size={14} className={issue.severity === "error" ? "shrink-0 text-[#d92d20]" : "shrink-0 text-[#e8871a]"} />
                          {issue.title}
                          {issue.page !== undefined && rendered.pages.length > 1 && (
                            <span className="shrink-0 rounded-full bg-[var(--bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]">صفحة {issue.page + 1}</span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-[13px] leading-relaxed text-[var(--dim)]">{issue.detail}</span>
                      </span>
                    </button>
                    {fix && issue.field && (
                      <div className="flex flex-wrap gap-2 px-3 pb-2.5 ps-11">
                        <button type="button" onClick={() => openIssue(issue)}
                          aria-label={`عدّل ${FIELD_LABELS[issue.field] ?? issue.title} هنا`}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-[13px] font-bold text-[var(--on-accent)]">
                          <Pencil size={13} /> عدّلها هنا
                        </button>
                        {issue.empty && (
                          <button type="button" disabled={!!fixBusy} onClick={() => void setBlank(issue.field!, true)}
                            aria-label={`خلّي ${FIELD_LABELS[issue.field] ?? issue.title} فارغًا بهاي الخطة واسكت تنبيهه`}
                            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-bold disabled:opacity-40">
                            {fixBusy === issue.field ? <Loader2 size={13} className="animate-spin" /> : <BellOff size={13} />} خلّيها فارغة
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
          {note && (
            <p role="status" className="mt-2.5 rounded-xl bg-[#7a1f1f]/10 px-3 py-2.5 text-[13px] leading-relaxed">{note}</p>
          )}
          {fixErr && <p role="alert" className="mt-2 rounded-xl bg-[#7a1f1f] px-3 py-2.5 text-sm font-medium text-white">{fixErr}</p>}
          {rendered.silenced.length > 0 && (
            <div className="mt-2.5 rounded-2xl border border-[var(--border)] px-3.5 py-3">
              <h2 className="flex items-center gap-1.5 text-sm font-bold"><BellOff size={15} /> فارغة بقصدك بهاي الخطة</h2>
              <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--dim)]">
                تنبيهها ساكت لهاي الخطة وحدها وقرارك محفوظ ويّاها، فالورقة جاهزة وهي فارغة. عبّي أي حقل منها هنا، أو رجّع تنبيهه إن تريد البرنامج يذكّرك بيه.
              </p>
              <ul className="mt-2 space-y-1.5">
                {rendered.silenced.map((issue) => (
                  <li key={issue.id} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm font-semibold">{FIELD_LABELS[issue.field ?? ""] ?? issue.title}</span>
                    {fix && issue.field && (
                      <>
                        <button type="button" onClick={() => setEditing({ field: issue.field!, empty: true })}
                          aria-label={`عبّي ${FIELD_LABELS[issue.field] ?? issue.title} هنا`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-[13px] font-bold">
                          <Pencil size={13} /> عبّيها
                        </button>
                        <button type="button" disabled={!!fixBusy} onClick={() => void setBlank(issue.field!, false)}
                          aria-label={`رجّع تنبيه ${FIELD_LABELS[issue.field] ?? issue.title}`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-[13px] font-bold disabled:opacity-40">
                          {fixBusy === issue.field ? <Loader2 size={13} className="animate-spin" /> : <Bell size={13} />} رجّع التنبيه
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--dim)]">
            قرّب إصبعيك وباعدهما فوق الورقة للتكبير، واسحب للتنقل بيها، ونقرة مزدوجة تكبّر وترجّع.
            علامات المشاكل للفحص بس وما تطلع بالملف، والملاحظات وخانتا المشرف والتوقيع الفارغتان مقصودة للكتابة اليدوية فما تنحسب مشكلة.
          </p>
          {actions ?? (
          <div className="mt-3 grid grid-cols-3 gap-2 pb-2">
            <button type="button" onClick={onEdit}
              className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-bold">
              <Pencil size={15} /> {editLabel ?? "أصلحها"}
            </button>
            <button type="button" disabled={!!busy} onClick={() => onExport?.("pdf")}
              className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-40">
              {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} PDF
            </button>
            <button type="button" disabled={!!busy} onClick={() => onExport?.("png")}
              className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 text-sm font-bold disabled:opacity-40">
              {busy === "png" ? <Loader2 size={15} className="animate-spin" /> : <ImageIcon size={15} />} صورة
            </button>
          </div>
          )}
        </aside>
      </div>
      {fix && editing && (
        <IssueEditor key={`${nav?.index ?? 0}-${editing.field}`} fix={fix} field={editing.field}
          empty={editing.empty} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

/** أسماء الحقول اللي تنعدّل من المعاينة نفسها، وكل حقل منبّه عليه
 * بيه بابه: الفارغ والطويل والناقص ومشاكل الكلام كلها (v1.8.2). */
const FIELD_LABELS: Record<string, string> = {
  school: "اسم المدرسة", lessonNo: "الدرس (الحصة)", title: "عنوان الدرس",
  date: "تاريخ الدرس", subject: "المادة", specialGoal: "الهدف الخاص",
  objectives: "الأهداف السلوكية", aids: "الوسائل التعليمية",
  methods: "طرائق التدريس", intro: "المقدمة", presentation: "تنفيذ الدرس (العرض)",
  evaluation: "التقويم", homework: "الواجب البيتي",
};
const LONG_FIELDS = new Set(["specialGoal", "aids", "intro", "presentation", "evaluation", "homework", "objectives"]);
const LESSONS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس"];

/** تعديل الحقل المنبّه عليه من المعاينة نفسها: لوحة قصيرة بأسفل
 * الشاشة، والحفظ يروح للخطة المحفوظة (أو الترويسة للمدرسة) ثم
 * تنرسم المعاينة من جديد ويختفي التنبيه، بلا خروج منها أبدًا. */
export type IssueFix = {
  date: string; data: PlanData; school: string;
  save: (patch: { data?: Partial<PlanData>; date?: string; school?: string }) => Promise<void>;
};

function IssueEditor({ fix, field, empty, onClose }: {
  fix: IssueFix; field: string; empty?: boolean; onClose: () => void;
}) {
  const d = fix.data;
  const [value, setValue] = useState(() =>
    field === "school" ? fix.school
      : field === "date" ? fix.date
        : field === "objectives" ? d.objectives.filter((o) => o.trim()).join("\n")
          : String((d as unknown as Record<string, unknown>)[field] ?? ""));
  const [methods, setMethods] = useState<string[]>(d.methods);
  const [showObj, setShowObj] = useState(d.showObjectives || field === "objectives");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const label = FIELD_LABELS[field] ?? field;

  const run = async (kind: string, patch: { data?: Partial<PlanData>; date?: string; school?: string }) => {
    setBusy(kind); setErr("");
    try { await fix.save(patch); onClose(); }
    catch (e) {
      setBusy("");
      setErr(e instanceof Error ? e.message : "الحفظ ما اكتمل، جرّب مرة ثانية.");
    }
  };
  // حقل انملأ ما يبقى مسكّتًا: لو فرغ بعدين يرجع تنبيهه مثل أي حقل
  const unmute = (d.blankOk ?? []).filter((f) => f !== field);
  const saveValue = (raw: string) => {
    const v = raw.trim();
    if (field === "school")
      return run("save", { school: v, ...(v ? { data: { blankOk: unmute } } : {}) });
    if (field === "date") {
      if (!v) { setErr("اختر تاريخًا، أو اضغط «خلّيها فارغة» إن تريده فارغًا بقصدك."); return; }
      return run("save", { date: v, data: { blankOk: unmute } });
    }
    if (field === "objectives") {
      const lines = raw.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 8);
      while (lines.length < 5) lines.push("");
      return run("save", { data: { objectives: lines, showObjectives: showObj, ...(lines.some(Boolean) ? { blankOk: unmute } : {}) } });
    }
    if (field === "methods")
      return run("save", { data: { methods, ...(methods.length ? { blankOk: unmute } : {}) } });
    return run("save", { data: { [field]: field === "presentation" || LONG_FIELDS.has(field) ? raw.trim() : v, ...(v ? { blankOk: unmute } : {}) } as Partial<PlanData> });
  };
  const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[15px] text-[var(--text)]";
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={`تعديل ${label} من المعاينة`}>
      <button type="button" aria-label="إغلاق التعديل والرجوع للمعاينة" onClick={onClose} className="min-h-0 flex-1 bg-black/45" />
      <div dir="rtl" className="mx-auto w-full max-w-xl rounded-t-3xl bg-[var(--surface)] px-4 pt-3.5 pb-safe text-[var(--text)] shadow-[0_-12px_40px_rgba(0,0,0,0.4)]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[16px] font-bold">تعديل {label}</h2>
          <button type="button" aria-label="إغلاق" onClick={onClose}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[var(--border)]"><X size={17} /></button>
        </div>
        {field === "school" && (
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">اسم المدرسة موحّد بالترويسة، فحفظه هنا ينعكس على خططك كلها. «خلّيها فارغة» وحدها لهاي الخطة بس.</p>
        )}
        <div className="mt-2.5">
          {field === "lessonNo" && (
            <div className="mb-2.5 grid grid-cols-3 gap-2" role="group" aria-label="اختر الحصة">
              {LESSONS.map((l) => (
                <button key={l} type="button" disabled={!!busy} onClick={() => { setValue(l); void saveValue(l); }}
                  aria-label={`الدرس ${l}، حفظ فوري`}
                  className={`inline-flex min-h-[50px] items-center justify-center rounded-xl text-[15px] font-bold disabled:opacity-40 ${value === l ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
                  {l}
                </button>
              ))}
            </div>
          )}
          {field === "methods" ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="طرائق التدريس">
              {METHODS.map((m) => {
                const on = methods.includes(m);
                return (
                  <button key={m} type="button" aria-pressed={on}
                    onClick={() => setMethods(on ? methods.filter((x) => x !== m) : [...methods, m])}
                    className={`inline-flex min-h-[46px] items-center gap-1.5 rounded-full px-3.5 text-sm font-bold ${on ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)]"}`}>
                    {on && <Check size={14} />} {m}
                  </button>
                );
              })}
            </div>
          ) : field === "date" ? (
            <input type="date" autoFocus value={value} onChange={(e) => setValue(e.target.value)}
              aria-label={label} className={`${inputCls} min-h-[52px] font-semibold`} />
          ) : LONG_FIELDS.has(field) ? (
            <>
              <textarea autoFocus rows={field === "presentation" ? 8 : 5} value={value}
                onChange={(e) => setValue(e.target.value)} aria-label={label}
                placeholder={field === "objectives" ? "هدف واحد بكل سطر" : undefined}
                className={`${inputCls} max-h-[42vh] leading-relaxed`} />
              {field === "objectives" && (
                <label className="mt-2 flex min-h-[44px] items-center gap-2 text-sm font-bold">
                  <input type="checkbox" checked={showObj} onChange={(e) => setShowObj(e.target.checked)}
                    className="h-5 w-5 accent-[#0b3b39]" />
                  إظهار الأهداف السلوكية بالورقة (هدف بكل سطر)
                </label>
              )}
            </>
          ) : (
            <input autoFocus={field !== "lessonNo"} value={value} onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void saveValue(value); }}
              aria-label={field === "lessonNo" ? "أو اكتب الحصة كتابة حرة" : label}
              placeholder={field === "lessonNo" ? "أو اكتبها كتابة حرة، مثل: السابع" : undefined}
              className={`${inputCls} min-h-[52px]`} />
          )}
        </div>
        {err && <p role="alert" className="mt-2 rounded-xl bg-[#7a1f1f] px-3 py-2.5 text-sm font-medium text-white">{err}</p>}
        <div className="mt-3 flex flex-wrap gap-2 pb-2">
          <button type="button" disabled={!!busy} onClick={() => void saveValue(value)}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-[15px] font-bold text-[var(--on-accent)] disabled:opacity-40">
            {busy === "save" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} حفظ بالورقة
          </button>
          {empty && (
            <button type="button" disabled={!!busy}
              onClick={() => void run("blank", { data: { blankOk: [...new Set([...(d.blankOk ?? []), field])] } })}
              className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] px-4 text-[15px] font-bold disabled:opacity-40">
              {busy === "blank" ? <Loader2 size={16} className="animate-spin" /> : <BellOff size={16} />} خلّيها فارغة
            </button>
          )}
        </div>
        {empty && (
          <p className="pb-1 text-[12px] leading-relaxed text-[var(--dim)]">
            «خلّيها فارغة» تبقي الحقل فارغًا بالطباعة وتسكت تنبيهه لهاي الخطة تحديدًا، وقرارك ينحفظ ويّاها وتقدر ترجّع التنبيه من المعاينة بأي وقت.
          </p>
        )}
      </div>
    </div>
  );
}
