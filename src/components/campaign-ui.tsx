"use client";

/**
 * Shared look for the Campaigns page (campaigns-workspace, campaign-monitor, campaign-composer).
 *
 * The page renders inside three different shells: Hoda's and Nessren's MegaChat (.mc-redesign,
 * warm light or dark), the owner's manager dashboard, and the moderation page (both under
 * .dashboard-light-theme). Those shells recolour Tailwind's slate/violet/white classes with
 * !important, so this page uses none of them: every colour comes from the variables below,
 * scoped to .cw, and the dark set follows MegaChat's own theme switch.
 */
import type { CSSProperties, ReactNode } from "react";
import type { CampaignStats } from "@/lib/campaign-stats";

export type T = (ar: string, en: string) => string;

export const CW_CSS = `
.cw{
  --cw-surface:#ffffff; --cw-surface-2:#FBF7F0; --cw-sunken:#F7EFE3; --cw-border:#E9DCC6; --cw-line:#F1E7D7;
  --cw-text:#2B2017; --cw-text-2:#6B5945; --cw-muted:#9A8A73;
  --cw-accent:#9C6425; --cw-accent-fill:#D99A3D; --cw-accent-hover:#C98A2F; --cw-accent-soft:rgba(217,154,61,.15); --cw-on-accent:#1E1822;
  --cw-good:#0ca30c; --cw-good-text:#14713B; --cw-good-soft:rgba(12,163,12,.09);
  --cw-crit:#d03b3b; --cw-crit-text:#B42318; --cw-crit-soft:rgba(208,59,59,.08); --cw-crit-line:rgba(208,59,59,.28); --cw-crit-bg:#FCEEEC;
  --cw-warn:#c98500; --cw-warn-text:#8A5A00; --cw-warn-soft:rgba(201,133,0,.11); --cw-warn-bg:#FBF1DC;
  --cw-live:#16a34a;
  --cw-d-sent:#86b6ef; --cw-d-delivered:#3987e5; --cw-d-read:#1c5cab; --cw-d-pending:#EFE4D2;
  --cw-t-sent:#3987e5; --cw-grid:#F1E7D7; --cw-bubble:#E7F8DD; --cw-chat:#EFE7DC;
  --cw-shadow:0 1px 2px rgba(43,32,23,.05),0 12px 30px rgba(43,32,23,.06);
  font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;
  color:var(--cw-text); font-weight:500; line-height:1.5;
}
.mc-redesign[data-mc-theme="dark"] .cw{
  --cw-surface:#2A222F; --cw-surface-2:#2E2633; --cw-sunken:#352C3B; --cw-border:#3F3446; --cw-line:#372E3D;
  --cw-text:#F3ECE6; --cw-text-2:#C2B4B9; --cw-muted:#948389;
  --cw-accent:#E3A94C; --cw-accent-fill:#E3A94C; --cw-accent-hover:#EDB862; --cw-accent-soft:rgba(227,169,76,.16); --cw-on-accent:#1E1822;
  --cw-good-text:#5DD879; --cw-good-soft:rgba(12,163,12,.16);
  --cw-crit-text:#F08A8A; --cw-crit-soft:rgba(208,59,59,.16); --cw-crit-line:rgba(240,138,138,.35); --cw-crit-bg:#3B232A;
  --cw-warn-text:#F2C14E; --cw-warn-soft:rgba(201,133,0,.18); --cw-warn-bg:#382F1F;
  --cw-d-sent:#256abf; --cw-d-delivered:#5598e7; --cw-d-read:#9ec5f4; --cw-d-pending:#3F3446;
  --cw-grid:#3A3140; --cw-bubble:#1F4D3A; --cw-chat:#231C27;
  --cw-shadow:0 1px 2px rgba(0,0,0,.25),0 12px 30px rgba(0,0,0,.25);
}
.cw :is(p,span,label,li,small,strong,em,b,time,td,th,dt,dd,summary,div,a,button,input,textarea,select,option){color:inherit;font-weight:inherit;line-height:inherit;text-shadow:none}
.cw *{box-sizing:border-box}
.cw .cw-card{background:var(--cw-surface);border:1px solid var(--cw-border);border-radius:20px;box-shadow:var(--cw-shadow)}
.cw .cw-h1{font-size:24px;font-weight:700;letter-spacing:0;line-height:1.25}
.cw .cw-h2{font-size:16px;font-weight:700;line-height:1.35}
.cw .cw-h3{font-size:13px;font-weight:700;line-height:1.35}
.cw .cw-sub{font-size:13px;color:var(--cw-text-2);font-weight:500}
.cw .cw-cap{font-size:11.5px;color:var(--cw-muted);font-weight:600}
.cw .cw-num{font-variant-numeric:tabular-nums}
.cw .cw-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:12px;border:1px solid var(--cw-border);background:var(--cw-surface);color:var(--cw-text);font-size:13px;font-weight:700;cursor:pointer;transition:background .15s,border-color .15s,color .15s;white-space:nowrap}
.cw .cw-btn:hover{border-color:var(--cw-accent);color:var(--cw-accent)}
.cw .cw-btn:disabled{opacity:.55;cursor:not-allowed}
.cw .cw-btn-primary{background:var(--cw-accent-fill);border-color:var(--cw-accent-fill);color:var(--cw-on-accent)}
.cw .cw-btn-primary:hover{background:var(--cw-accent-hover);border-color:var(--cw-accent-hover);color:var(--cw-on-accent)}
.cw .cw-btn-danger{color:var(--cw-crit-text)}
.cw .cw-btn-danger:hover{border-color:var(--cw-crit);color:var(--cw-crit-text);background:var(--cw-crit-soft)}
.cw .cw-btn-sm{height:32px;padding:0 12px;font-size:12px;border-radius:10px}
.cw .cw-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:10px;border:1px solid transparent;background:transparent;color:var(--cw-muted);cursor:pointer}
.cw .cw-icon-btn:hover{background:var(--cw-sunken);color:var(--cw-text)}
.cw .cw-seg{display:inline-flex;gap:4px;padding:4px;border-radius:14px;background:var(--cw-sunken);border:1px solid var(--cw-line)}
.cw .cw-seg button{height:34px;padding:0 14px;border-radius:10px;border:0;background:transparent;color:var(--cw-text-2);font-size:13px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:7px}
.cw .cw-seg button[aria-pressed="true"]{background:var(--cw-surface);color:var(--cw-text);box-shadow:0 1px 2px rgba(43,32,23,.08),0 0 0 1px var(--cw-border)}
.cw .cw-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:var(--cw-sunken);color:var(--cw-text-2);white-space:nowrap}
.cw .cw-pill{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap}
.cw .cw-pill-live{background:var(--cw-good-soft);color:var(--cw-good-text)}
.cw .cw-pill-done{background:var(--cw-sunken);color:var(--cw-text-2)}
.cw .cw-pill-paused{background:var(--cw-warn-soft);color:var(--cw-warn-text)}
.cw .cw-pill-cancel{background:var(--cw-crit-soft);color:var(--cw-crit-text)}
.cw .cw-dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.cw .cw-pulse{position:relative}
.cw .cw-pulse::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid currentColor;opacity:0;animation:cwPulse 1.8s ease-out infinite}
@keyframes cwPulse{0%{transform:scale(.6);opacity:.7}100%{transform:scale(1.6);opacity:0}}
@media (prefers-reduced-motion:reduce){.cw .cw-pulse::after{animation:none}}
.cw .cw-segbar{display:flex;gap:2px;width:100%;overflow:hidden;border-radius:999px;background:var(--cw-d-pending)}
.cw .cw-segbar > i{display:block;height:100%;min-width:0}
.cw .cw-segbar-tall{height:28px;border-radius:8px;background:transparent}
.cw .cw-segbar-tall > i{border-radius:4px;display:flex;align-items:center;padding:0 8px;font-style:normal;font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden}
.cw .cw-legend{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:12px;color:var(--cw-text-2);font-weight:600}
.cw .cw-legend span{display:inline-flex;align-items:center;gap:6px}
.cw .cw-legend i{width:10px;height:10px;border-radius:3px;display:inline-block;flex:none}
.cw .cw-field{display:block}
.cw .cw-label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:12px;font-weight:700;color:var(--cw-text-2)}
.cw .cw-input{width:100%;height:42px;padding:0 12px;border-radius:12px;border:1px solid var(--cw-border);background:var(--cw-surface);color:var(--cw-text);font-size:14px;font-weight:500;outline:none;transition:border-color .15s,box-shadow .15s}
.cw textarea.cw-input{height:auto;padding:10px 12px;line-height:1.7;resize:vertical}
.cw .cw-input:focus{border-color:var(--cw-accent-fill);box-shadow:0 0 0 3px var(--cw-accent-soft)}
.cw .cw-input::placeholder{color:var(--cw-muted)}
.cw .cw-mono{font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace}
.cw .cw-note{border-radius:12px;padding:10px 12px;font-size:12.5px;font-weight:600;line-height:1.7}
.cw .cw-note-good{background:var(--cw-good-soft);color:var(--cw-good-text)}
.cw .cw-note-warn{background:var(--cw-warn-soft);color:var(--cw-warn-text)}
.cw .cw-note-crit{background:var(--cw-crit-soft);color:var(--cw-crit-text)}
.cw .cw-note-plain{background:var(--cw-sunken);color:var(--cw-text-2)}
.cw .cw-scroll{overflow:auto;scrollbar-width:thin}
.cw .cw-skel{background:linear-gradient(90deg,var(--cw-sunken),var(--cw-line),var(--cw-sunken));background-size:200% 100%;animation:cwSk 1.4s linear infinite;border-radius:10px}
@keyframes cwSk{to{background-position:-200% 0}}
`;

export const STATUS_KEYS = ["running", "paused", "done", "cancelled"] as const;

export function statusLabel(t: T, s: string): string {
  if (s === "running") return t("شغالة", "Running");
  if (s === "paused") return t("متوقفة مؤقتًا", "Paused");
  if (s === "done") return t("خلصت", "Finished");
  if (s === "cancelled") return t("اتلغت", "Cancelled");
  return s;
}

export function kindLabel(t: T, k: CampaignStats["kind"]): string {
  if (k === "carousel") return t("عرض كروسيل", "Carousel offer");
  if (k === "template") return t("قالب معتمد", "Approved template");
  return t("رسالة عادية", "Free text");
}

export function brandLabel(t: T, b: string | null): string {
  const k = String(b || "").toLowerCase();
  if (k === "birdie") return t("بيردي · السعودية", "Birdie · KSA");
  if (k === "melsya") return t("ميلسا · السعودية", "Melsya · KSA");
  if (k === "sanad") return t("سند · مصر", "Sanad · Egypt");
  return b || "—";
}

/** Plain-language reason for a failed or skipped send. */
export function errorLabel(t: T, key: string, raw: string): string {
  switch (key) {
    case "template_paused": return t("ميتا أوقفت القالب مؤقتًا، فالرسايل اترفضت", "Meta paused the template, so sends were refused");
    case "bad_number": return t("الرقم مكتوب غلط", "Malformed phone number");
    case "reply_only_window_closed": return t("الخط ده بيرد بس، والعميل مكلّمناش آخر 24 ساعة", "Reply-only line, and the customer hasn't written in 24 h");
    case "not_opted_in": return t("العميل مكلّمناش قبل كده (رقم بارد)", "Never messaged us (cold number)");
    case "meta_131049": return t("ميتا منعتها: العميل وصله رسايل تسويق كتير", "Meta held it back: the customer got too many marketing messages");
    case "meta_131026": return t("الرقم مش على واتساب أو مش بيستقبل", "Number not on WhatsApp or can't receive");
    case "meta_130472": return t("الرقم ضمن تجربة من ميتا ومش بيستقبل تسويق", "Number is part of a Meta experiment");
    case "meta_130497": return t("الحساب ممنوع يبعت للبلد دي", "Account can't message this country");
    case "meta_131047": return t("عدّى 24 ساعة من آخر رسالة من العميل", "More than 24 h since the customer last wrote");
    case "template_missing": return t("القالب مش موجود أو اتمسح", "Template not found");
    case "line_down": return t("الخط كان فاصل وقت الإرسال", "The line was down");
    case "failed_unknown": return t("فشلت من غير سبب مسجّل", "Failed, no reason recorded");
    case "skipped_unknown": return t("اتخطّت من غير سبب مسجّل", "Skipped, no reason recorded");
    case "delivery_unknown": return t("ميتا ماقالتش السبب", "Meta gave no reason");
    default: return raw || t("سبب تاني", "Other reason");
  }
}

export const fmtNum = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString("en-US") : "—");

export function fmtPct(part: number, whole: number): string {
  if (!whole) return "—";
  const p = (part / whole) * 100;
  if (p > 0 && p < 1) return "<1%";
  return `${p >= 10 || Number.isInteger(p) ? Math.round(p) : p.toFixed(1)}%`;
}

export function fmtDate(isAr: boolean, iso: string | null | undefined, withTime = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(d);
}

export function fmtClock(isAr: boolean, iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit" }).format(d);
}

export function fmtSpan(t: T, ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const min = Math.round(ms / 60_000);
  if (min < 60) return t(`${min} دقيقة`, `${min} min`);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 48) return m ? t(`${h} س ${m} د`, `${h} h ${m} min`) : t(`${h} ساعة`, `${h} h`);
  const d = Math.floor(h / 24);
  const hh = h % 24;
  return hh ? t(`${d} يوم و${hh} س`, `${d} d ${hh} h`) : t(`${d} يوم`, `${d} d`);
}

export function fmtAgo(t: T, iso: string | null | undefined, now: number): string {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return t("دلوقتي", "just now");
  const m = Math.round(s / 60);
  if (m < 60) return t(`من ${m} د`, `${m} min ago`);
  const h = Math.round(m / 60);
  if (h < 48) return t(`من ${h} س`, `${h} h ago`);
  return t(`من ${Math.round(h / 24)} يوم`, `${Math.round(h / 24)} d ago`);
}

export const cssVar = (name: string, value: string) => ({ [name]: value }) as unknown as CSSProperties;

export function StatusPill({ t, status }: { t: T; status: string }) {
  const cls =
    status === "running" ? "cw-pill-live" : status === "paused" ? "cw-pill-paused" : status === "cancelled" ? "cw-pill-cancel" : "cw-pill-done";
  return (
    <span className={`cw-pill ${cls}`}>
      <span className={`cw-dot ${status === "running" ? "cw-pulse" : ""}`} aria-hidden />
      {statusLabel(t, status)}
    </span>
  );
}

/** The parts of a campaign's audience, in the order they are drawn and listed. */
export function outcomeParts(t: T, s: CampaignStats) {
  const parts = [
    { key: "read", label: t("اتقرت", "Read"), value: s.delivery.read, color: "var(--cw-d-read)", ink: "#ffffff" },
    { key: "delivered", label: t("وصلت", "Delivered"), value: s.delivery.delivered, color: "var(--cw-d-delivered)", ink: "#ffffff" },
    { key: "sent", label: t("اتبعتت ولسه", "Sent, not yet delivered"), value: s.delivery.sent + s.delivery.unknown, color: "var(--cw-d-sent)", ink: "#0b2a4f" },
    { key: "failed", label: t("فشلت", "Failed"), value: s.counts.failed + s.delivery.failed, color: "var(--cw-crit)", ink: "#ffffff" },
    { key: "skipped", label: t("اتخطّت", "Skipped"), value: s.counts.skipped + s.coldFiltered, color: "var(--cw-warn)", ink: "#1f1400" },
    { key: "pending", label: t("في الطابور", "Queued"), value: s.counts.pending, color: "var(--cw-d-pending)", ink: "var(--cw-text-2)" },
  ];
  return parts;
}

export function SegBar({ parts, total, tall = false, label }: { parts: ReturnType<typeof outcomeParts>; total: number; tall?: boolean; label: string }) {
  const shown = parts.filter((p) => p.value > 0);
  const sum = total || shown.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div
      className={`cw-segbar ${tall ? "cw-segbar-tall" : ""}`}
      style={{ height: tall ? 28 : 8 }}
      role="img"
      aria-label={`${label}: ${shown.map((p) => `${p.label} ${fmtNum(p.value)}`).join("، ")}`}
    >
      {shown.map((p) => {
        const w = (p.value / sum) * 100;
        const fits = tall && w >= 9;
        return (
          <i key={p.key} title={`${p.label}: ${fmtNum(p.value)} (${fmtPct(p.value, sum)})`} style={{ width: `${w}%`, background: p.color, color: p.ink }}>
            {fits ? fmtPct(p.value, sum) : null}
          </i>
        );
      })}
    </div>
  );
}

export function Legend({ parts }: { parts: Array<{ key: string; label: string; color: string; value?: number }> }) {
  return (
    <div className="cw-legend">
      {parts.map((p) => (
        <span key={p.key}>
          <i style={{ background: p.color }} aria-hidden />
          {p.label}
          {typeof p.value === "number" ? <b className="cw-num" style={{ color: "var(--cw-text)" }}>{fmtNum(p.value)}</b> : null}
        </span>
      ))}
    </div>
  );
}

export function Section({ title, aside, children, pad = 20 }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; pad?: number }) {
  return (
    <section className="cw-card" style={{ padding: pad }}>
      {(title || aside) && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
          {title ? <div role="heading" aria-level={3} className="cw-h2">{title}</div> : <span />}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}
