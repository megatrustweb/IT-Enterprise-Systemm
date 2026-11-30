"use client";

/*
 * The manager's Lines page (Hoda, Dr. Nessren and the owner), components/whatsapp-lines-board.tsx.
 *
 * Every live WhatsApp line with its real state, a live "connected for" counter, re-linking a
 * line WhatsApp unlinked (QR or pairing code), and for the owner only, adding a number from
 * Meta. It talks only to /api/call-center/whatsapp-lines/** (contract: lib/whatsapp-lines-types)
 * and, for the owner's agent picker, the existing GET /api/call-center/team. Every refusal is
 * decided on the server; this screen shows what the server said.
 *
 * Theming follows team-agents-manager.tsx: neutral (white/slate) and violet classes for chrome,
 * which `.mc-redesign` remaps to the warm palette in both themes; semantic colours only as tints,
 * dots and icons. Dialogs are portalled into <body> carrying the page's theme and direction.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import {
  CircleAlert,
  CircleCheck,
  Clock,
  KeyRound,
  Link2,
  LoaderCircle,
  Lock,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  TriangleAlert,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type {
  LineHealth,
  LineRow,
  LinesBoardResponse,
  MetaAddRequest,
  MetaAddResponse,
  MetaDiscoverResponse,
  MetaNumber,
  RelinkState,
} from "@/lib/whatsapp-lines-types";

type Translate = (ar: string, en: string) => string;
type Failure = { status: number; error: string; messageAr: string; messageEn: string };
type Result<T> = { ok: true; data: T } | { ok: false; failure: Failure };
/** The project compiles without strictNullChecks, so `r.ok` does not narrow the union by itself. */
const failOf = (r: Result<unknown>): Failure => (r as { ok: false; failure: Failure }).failure;

const BASE = "/api/call-center/whatsapp-lines";
const BOARD_POLL_MS = 30_000;
const RELINK_POLL_MS = 3_000;
/** The Embedded Signup app (same as /dashboard/admin/whatsapp-onboarding). */
// Embedded Signup (Coexistence) runs on the MegaChat app, owned by Mega Trust Group.
// The Birdie number stays on app 1565941428557156 and its shared token; nothing here touches it.
const SIGNUP_APP_ID = "2947837032219906";
const SIGNUP_CONFIG_ID = "1172839688516313";

/* --------------------------------- helpers ------------------------------------ */

async function call<T>(url: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<Result<T>> {
  try {
    const res = await fetch(url, {
      method: init?.method || "GET",
      cache: "no-store",
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && json?.ok) return { ok: true, data: json as T };
    return {
      ok: false,
      failure: {
        status: res.status,
        error: String(json?.error || "failed"),
        messageAr: String(json?.messageAr || "حصلت مشكلة — جرّب تاني"),
        messageEn: String(json?.messageEn || "Something went wrong — try again"),
      },
    };
  } catch {
    return { ok: false, failure: { status: 0, error: "network", messageAr: "مفيش اتصال بالسيرفر — جرّب تاني", messageEn: "Could not reach the server — try again" } };
  }
}

function splitDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return { days, clock: `${pad(h)}:${pad(m)}:${pad(s)}`, hoursTotal: Math.floor(total / 3600) };
}

function ago(iso: string | null, now: number, t: Translate): string {
  if (!iso) return t("مفيش في آخر أسبوعين", "none in the last two weeks");
  const mins = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (mins < 1) return t("دلوقتي", "just now");
  if (mins < 60) return t(`من ${mins} دقيقة`, `${mins} min ago`);
  const hours = Math.floor(mins / 60);
  const m = mins % 60;
  if (hours < 24) return t(`من ${hours} ساعة${m ? ` و${m} دقيقة` : ""}`, `${hours} h${m ? ` ${m} min` : ""} ago`);
  const days = Math.floor(hours / 24);
  const h = hours % 24;
  return t(`من ${days} يوم${h ? ` و${h} ساعة` : ""}`, `${days} d${h ? ` ${h} h` : ""} ago`);
}

function when(iso: string, isAr: boolean): string {
  return new Date(iso).toLocaleString(isAr ? "ar-EG-u-nu-latn" : "en-GB", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
}

const HEALTH: Record<LineHealth, { ar: string; en: string; dot: string; tint: string; icon: typeof CircleCheck }> = {
  connected: { ar: "متصل", en: "Connected", dot: "bg-emerald-500", tint: "bg-emerald-50 ring-emerald-200", icon: CircleCheck },
  quiet: { ar: "متصل — هادي", en: "Connected — quiet", dot: "bg-amber-400", tint: "bg-amber-50 ring-amber-200", icon: Clock },
  needs_relink: { ar: "محتاج إعادة ربط", en: "Needs re-linking", dot: "bg-rose-500", tint: "bg-rose-50 ring-rose-200", icon: CircleAlert },
  stuck: { ar: "عالق — للأدمن", en: "Stuck — admin", dot: "bg-rose-500", tint: "bg-rose-50 ring-rose-200", icon: ShieldAlert },
  unknown: { ar: "مش واضح دلوقتي", en: "Unclear right now", dot: "bg-slate-400", tint: "bg-slate-50 ring-slate-200", icon: CircleAlert },
  meta_problem: { ar: "مش متصل عند ميتا", en: "Not connected at Meta", dot: "bg-rose-500", tint: "bg-rose-50 ring-rose-200", icon: CircleAlert },
};

/* ------------------------------ theme + portal --------------------------------- */

function useHostTheme(ref: RefObject<HTMLElement>): string | null {
  const [theme, setTheme] = useState<string | null>(null);
  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>(".mc-redesign[data-mc-theme]") ?? null;
    const read = () => setTheme(host?.getAttribute("data-mc-theme") || null);
    read();
    if (!host) return;
    const watch = new MutationObserver(read);
    watch.observe(host, { attributes: true, attributeFilter: ["data-mc-theme"] });
    return () => watch.disconnect();
  }, [ref]);
  return theme;
}

function Dialog({ theme, dir, title, onClose, children, wide }: { theme: string | null; dir: string; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={theme ? "mc-redesign" : undefined} data-mc-theme={theme ?? undefined} dir={dir} style={{ display: "contents" }}>
      <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 text-slate-800 shadow-2xl sm:rounded-3xl ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-500 ring-violet-300 focus:outline-none focus:ring-2" aria-label="close">
              <X className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------- page --------------------------------------- */

export function WhatsAppLinesBoard() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t: Translate = useCallback((ar, en) => (isAr ? ar : en), [isAr]);
  const dir = isAr ? "rtl" : "ltr";
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = useHostTheme(rootRef);

  const [board, setBoard] = useState<LinesBoardResponse | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [relinkFor, setRelinkFor] = useState<LineRow | null>(null);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    const r = await call<LinesBoardResponse>(`${BASE}${fresh ? "?fresh=1" : ""}`);
    if (r.ok) {
      setBoard(r.data);
      setFailure(null);
    } else setFailure(failOf(r));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, BOARD_POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const counts = useMemo(() => {
    const lines = board?.lines || [];
    const up = lines.filter((l) => l.health === "connected" || l.health === "quiet").length;
    return { up, down: lines.filter((l) => l.health !== "connected" && l.health !== "quiet" && l.health !== "unknown").length, total: lines.length };
  }, [board]);

  if (failure && !board) {
    const locked = failure.status === 401 || failure.status === 403;
    return (
      <div ref={rootRef} dir={dir} className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center text-slate-700">
        {locked ? <Lock className="h-10 w-10 text-slate-400" /> : <TriangleAlert className="h-10 w-10 text-amber-500" />}
        <p className="max-w-md text-base font-bold">{isAr ? failure.messageAr : failure.messageEn}</p>
        {!locked && (
          <button type="button" onClick={() => void load(true)} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white ring-violet-300 focus:outline-none focus:ring-2">
            {t("جرّب تاني", "Try again")}
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} dir={dir} className="min-h-full space-y-5 p-4 text-slate-800 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-slate-900">
            <Smartphone className="h-6 w-6 text-violet-600" />
            {t("خطوط الواتساب", "WhatsApp lines")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {board
              ? t(
                  `${counts.up} متصل من ${counts.total}${counts.down ? ` • ${counts.down} محتاج تدخل` : ""} • آخر فحص ${ago(board.checkedAt, now, t)}`,
                  `${counts.up} of ${counts.total} connected${counts.down ? ` • ${counts.down} need attention` : ""} • checked ${ago(board.checkedAt, now, t)}`,
                )
              : t("بنفحص الخطوط…", "Checking the lines…")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {t("افحص دلوقتي", "Check now")}
        </button>
      </div>

      {failure && board && (
        <div className="rounded-2xl bg-amber-50 p-3 text-sm text-slate-700 ring-1 ring-amber-200">{isAr ? failure.messageAr : failure.messageEn}</div>
      )}

      {/* Cards */}
      {!board ? (
        <div className="flex min-h-[30vh] items-center justify-center text-slate-500">
          <LoaderCircle className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {board.lines.map((line) => (
            <LineCard key={line.key} line={line} now={now} t={t} isAr={isAr} isOwner={board.isOwner} onRelink={() => setRelinkFor(line)} onChanged={() => void load(true)} />
          ))}
        </div>
      )}

      <p className="text-xs leading-relaxed text-slate-500">
        {t(
          "العداد بيحسب من آخر مرة الخط اتربط أو رجع بعد فصل حقيقي. واتساب بيقطع الاتصال لثانيتين كل حوالي 50 دقيقة ويرجع لوحده — ده مش بيصفّر العداد. «متصل» هنا معناه إن الخط رد على اختبار حي دلوقتي، مش بس إن Evolution قال إنه مفتوح.",
          "The counter runs from the line's last link, or from its return after a real outage. WhatsApp drops the connection for two seconds about every 50 minutes and it comes straight back — that does not reset it. \"Connected\" means the line answered a live test just now, not only that Evolution calls it open.",
        )}
      </p>

      {board?.isOwner && <MetaSection t={t} isAr={isAr} theme={theme} dir={dir} onAdded={() => void load(true)} />}

      {relinkFor && <RelinkDialog line={relinkFor} t={t} theme={theme} dir={dir} onClose={() => { setRelinkFor(null); void load(true); }} />}
    </div>
  );
}

/* --------------------------------- line card ------------------------------------ */

function LineCard({ line, now, t, isAr, isOwner, onRelink, onChanged }: { line: LineRow; now: number; t: Translate; isAr: boolean; isOwner: boolean; onRelink: () => void; onChanged: () => void }) {
  const h = HEALTH[line.health];
  const Icon = h.icon;
  const counter = line.since ? splitDuration(now - Date.parse(line.since)) : null;
  const outage = line.sinceIsOutage;
  const [accepting, setAccepting] = useState(false);

  const accept = async () => {
    setAccepting(true);
    await call(`${BASE}/accept-number`, { method: "POST", body: { line: line.key } });
    setAccepting(false);
    onChanged();
  };

  return (
    <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* identity */}
      <div className="flex items-start gap-3">
        {line.logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={line.logo} alt="" className="h-11 w-11 shrink-0 rounded-2xl object-cover ring-1 ring-slate-200" />
        ) : (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-600 ring-1 ring-slate-200">
            <MessageCircle className="h-5 w-5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-extrabold text-slate-900">{line.label}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
              {line.kind === "cloud" ? t("رسمي — ميتا", "Official — Meta") : t("واتساب ويب", "WhatsApp Web")}
            </span>
            {line.replyOnly && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">{t("رد بس", "Replies only")}</span>}
          </div>
          <div className="mt-0.5 text-sm text-slate-500" dir="ltr" style={{ textAlign: isAr ? "right" : "left" }}>
            {line.number || "—"}
          </div>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-slate-800 ring-1 ${h.tint}`}>
          <span className={`h-2 w-2 rounded-full ${h.dot} ${line.health === "connected" ? "animate-pulse" : ""}`} />
          {isAr ? h.ar : h.en}
        </span>
      </div>

      {/* counter */}
      <div className={`rounded-2xl p-3 ring-1 ${outage ? "bg-rose-50 ring-rose-200" : "bg-slate-50 ring-slate-200"}`}>
        <div className="text-xs font-bold text-slate-500">{outage ? t("فاصل من", "Disconnected for") : t("متصل من", "Connected for")}</div>
        {counter ? (
          <>
            <div className="mt-1 flex flex-wrap items-baseline gap-2" dir="ltr" style={{ justifyContent: isAr ? "flex-end" : "flex-start" }}>
              {counter.days > 0 && (
                <span className="rounded-lg bg-white px-2 py-0.5 text-sm font-extrabold text-slate-800 ring-1 ring-slate-200">
                  {counter.days} {t("يوم", counter.days === 1 ? "day" : "days")}
                </span>
              )}
              <span className="font-mono text-3xl font-black tabular-nums tracking-tight text-slate-900">{counter.clock}</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {t("ساعة : دقيقة : ثانية", "hours : minutes : seconds")} • {t("من", "since")} {when(line.since!, isAr)}
              {line.sinceSource === "last_link"
                ? t(" (آخر ربط)", " (last link)")
                : line.sinceSource === "first_message"
                  ? t(" (أول رسالة)", " (first message)")
                  : line.sinceSource === "last_message"
                    ? t(" (آخر رسالة وصلت)", " (last message received)")
                    : ""}
            </div>
          </>
        ) : (
          <div className="mt-1 text-sm text-slate-500">{t("لسه بنحسب — هيظهر خلال دقايق", "Not measured yet — shows within minutes")}</div>
        )}
      </div>

      {/* facts */}
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-slate-50 p-2.5">
          <div className="text-[11px] font-bold text-slate-500">{t("آخر رسالة من عميل", "Last customer message")}</div>
          <div className="mt-0.5 font-bold text-slate-800">{ago(line.lastCustomerMessageAt, now, t)}</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5">
          <div className="text-[11px] font-bold text-slate-500">
            {line.kind === "cloud" ? t("الجودة عند ميتا", "Quality at Meta") : t("سرعة الاستجابة", "Response time")}
          </div>
          <div className="mt-0.5 font-bold text-slate-800">
            {line.kind === "cloud"
              ? line.quality === "GREEN"
                ? t("خضرا ✓", "Green ✓")
                : line.quality || "—"
              : line.probeMs !== null
                ? `${(line.probeMs / 1000).toFixed(1)} ${t("ثانية", "s")}`
                : "—"}
          </div>
        </div>
      </div>

      <div className="flex items-start gap-2 text-sm text-slate-600">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>{isAr ? line.noteAr : line.noteEn}</span>
      </div>

      {line.wrongNumber && (
        <div className="rounded-2xl bg-rose-50 p-3 text-sm text-slate-800 ring-1 ring-rose-200">
          <div className="flex items-center gap-2 font-extrabold">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            {t("الخط ده اتربط برقم مختلف!", "This line was linked to a different number!")}
          </div>
          <div className="mt-1" dir="ltr" style={{ textAlign: isAr ? "right" : "left" }}>
            +{line.wrongNumber.got} ≠ +{line.wrongNumber.expected}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {t("رسايل الرقم الجديد بتدخل السيستم باسم الخط ده. لو ده مش مقصود، كلّم الأدمن فوراً.", "That number's chats now enter the system as this line. If that was not intended, tell the admin now.")}
          </div>
          {isOwner && (
            <button type="button" onClick={() => void accept()} disabled={accepting} className="mt-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60">
              {t("ده مقصود — اعتمد الرقم الجديد", "Intended — accept the new number")}
            </button>
          )}
        </div>
      )}

      {line.canRelink && (
        <button type="button" onClick={onRelink} className="mt-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 py-2.5 text-sm font-extrabold text-white ring-violet-300 focus:outline-none focus:ring-2">
          <Link2 className="h-4 w-4" />
          {t("إعادة ربط الخط", "Re-link this line")}
        </button>
      )}
    </div>
  );
}

/* --------------------------------- re-link -------------------------------------- */

function RelinkDialog({ line, t, theme, dir, onClose }: { line: LineRow; t: Translate; theme: string | null; dir: string; onClose: () => void }) {
  const [mode, setMode] = useState<"qr" | "code">("qr");
  const [state, setState] = useState<RelinkState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { language } = useLanguage();
  const isAr = language === "ar";

  const start = useCallback(async (m: "qr" | "code") => {
    setBusy(true);
    setErr(null);
    const r = await call<RelinkState>(`${BASE}/relink`, { method: "POST", body: { line: line.key, mode: m } });
    setBusy(false);
    if (r.ok) setState(r.data);
    else setErr(isAr ? failOf(r).messageAr : failOf(r).messageEn);
  }, [line.key, isAr]);

  // Poll while waiting for the scan.
  useEffect(() => {
    if (!state || state.phase !== "connecting") return;
    let stop = false;
    const id = window.setInterval(async () => {
      const r = await call<RelinkState>(`${BASE}/relink?line=${encodeURIComponent(line.key)}&mode=${mode}`);
      if (stop || !r.ok) return;
      setState((prev) => ({
        ...r.data,
        // Keep what is on screen when the poll has nothing newer (a pairing code is never re-sent).
        qr: r.data.qr || (r.data.phase === "connecting" ? prev?.qr ?? null : null),
        pairingCode: r.data.pairingCode || (r.data.phase === "connecting" ? prev?.pairingCode ?? null : null),
      }));
    }, RELINK_POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [state, line.key, mode]);

  return (
    <Dialog theme={theme} dir={dir} title={t(`إعادة ربط ${line.label}`, `Re-link ${line.label}`)} onClose={onClose}>
      {!state || state.phase === "expired" ? (
        <div className="space-y-4 text-sm">
          {state?.phase === "expired" && (
            <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">{t("الكود خلص من غير ما يتعمل سكان. ابدأ تاني.", "The code ran out before a scan. Start again.")}</div>
          )}
          <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="font-extrabold text-slate-900">{t("لازم يتعمل من موبايل الخط نفسه", "It must be done from this line's own phone")}</div>
            <div className="mt-1 text-lg font-black text-slate-900" dir="ltr" style={{ textAlign: isAr ? "right" : "left" }}>{line.number || "—"}</div>
            <div className="mt-1 text-xs text-slate-600">
              {t("أي حد يعمل سكان بموبايل تاني هيربط رقمه هو مكان الخط. السيستم هيقارن الرقم بعد الربط وينبّه لو مختلف.", "Anyone who scans with another phone links THEIR number to this line. The system compares the number after linking and warns if it differs.")}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["qr", "code"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`flex flex-col items-center gap-1 rounded-2xl border p-3 font-bold ring-violet-300 focus:outline-none focus:ring-2 ${mode === m ? "border-violet-600 bg-violet-50 text-violet-700" : "border-slate-200 bg-white text-slate-700"}`}>
                {m === "qr" ? <QrCode className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
                {m === "qr" ? t("QR — سكان", "QR — scan") : t("كود من 8 حروف", "8-letter code")}
              </button>
            ))}
          </div>
          <ol className="list-decimal space-y-1 ps-5 text-slate-700">
            <li>{t("افتح واتساب على موبايل الخط", "Open WhatsApp on the line's phone")}</li>
            <li>{t("الإعدادات ← الأجهزة المرتبطة ← ربط جهاز", "Settings → Linked devices → Link a device")}</li>
            <li>{mode === "qr" ? t("وجّه الكاميرا على الـ QR اللي هيظهر هنا", "Point the camera at the QR shown here") : t("اختار «الربط برقم الهاتف بدلاً من ذلك» واكتب الكود", "Choose \"Link with phone number instead\" and type the code")}</li>
          </ol>
          {err && <div className="rounded-2xl bg-rose-50 p-3 text-slate-800 ring-1 ring-rose-200">{err}</div>}
          <button type="button" onClick={() => void start(mode)} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 py-3 font-extrabold text-white ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60">
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <Link2 className="h-5 w-5" />}
            {mode === "qr" ? t("اعرض الـ QR", "Show the QR") : t("طلّع الكود", "Get the code")}
          </button>
        </div>
      ) : state.phase === "connected" ? (
        <div className="space-y-4 text-center">
          {state.wrongNumber ? (
            <>
              <ShieldAlert className="mx-auto h-14 w-14 text-rose-600" />
              <div className="text-lg font-extrabold text-slate-900">{t("اتربط — بس برقم مختلف!", "Linked — but to a different number!")}</div>
              <div className="text-sm text-slate-700" dir="ltr">{state.linkedNumber} ≠ {state.expectedNumber}</div>
              <div className="rounded-2xl bg-rose-50 p-3 text-sm text-slate-800 ring-1 ring-rose-200">{t("الأدمن اتبلّغ. لو ده غلط، كلّمه فوراً.", "The admin has been notified. If this is a mistake, tell them now.")}</div>
            </>
          ) : (
            <>
              <CircleCheck className="mx-auto h-14 w-14 text-emerald-500" />
              <div className="text-lg font-extrabold text-slate-900">{t("الخط اتربط ورجع يشتغل", "The line is linked and working again")}</div>
              <div className="text-sm text-slate-600" dir="ltr">{state.linkedNumber}</div>
            </>
          )}
          <button type="button" onClick={onClose} className="w-full rounded-2xl bg-violet-600 px-4 py-3 font-extrabold text-white ring-violet-300 focus:outline-none focus:ring-2">{t("تمام", "Done")}</button>
        </div>
      ) : (
        <div className="space-y-4 text-center text-sm">
          {mode === "qr" ? (
            state.qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={state.qr} alt="QR" className="mx-auto h-64 w-64 rounded-2xl bg-white p-2 ring-1 ring-slate-200" />
            ) : (
              <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-2xl bg-slate-50 ring-1 ring-slate-200">
                <LoaderCircle className="h-8 w-8 animate-spin text-slate-400" />
              </div>
            )
          ) : state.pairingCode ? (
            <div className="mx-auto rounded-2xl bg-slate-50 p-4 font-mono text-4xl font-black tracking-[0.3em] text-slate-900 ring-1 ring-slate-200" dir="ltr">
              {state.pairingCode.length === 8 ? `${state.pairingCode.slice(0, 4)}-${state.pairingCode.slice(4)}` : state.pairingCode}
            </div>
          ) : (
            <div className="rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200">{t("Evolution مرجّعش كود لسه — اضغط «كود جديد» بعد ثواني", "Evolution has not returned a code yet — press \"New code\" in a few seconds")}</div>
          )}
          <div className="flex items-center justify-center gap-2 text-slate-600">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {mode === "qr" ? t("الـ QR بيتجدد لوحده — مستنيين السكان…", "The QR refreshes by itself — waiting for the scan…") : t("مستنيين تكتب الكود على الموبايل…", "Waiting for the code on the phone…")}
          </div>
          <div className="text-xs text-slate-500" dir="ltr">{state.expectedNumber}</div>
          {mode === "code" && (
            <button type="button" onClick={() => void start("code")} disabled={busy} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60">
              {t("كود جديد", "New code")}
            </button>
          )}
          {err && <div className="rounded-2xl bg-rose-50 p-3 text-slate-800 ring-1 ring-rose-200">{err}</div>}
        </div>
      )}
    </Dialog>
  );
}

/* ------------------------------ Meta (owner only) -------------------------------- */

type FbSdk = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { code?: string } }) => void, o: Record<string, unknown>) => void;
};
type FbWindow = Window & { FB?: FbSdk; fbAsyncInit?: () => void };
type AgentOption = { username: string; displayName: string; team: string };
type AddDraft = { phone_number_id: string; waba_id: string; display: string; status: string | null; onApp: boolean | null; signupCode?: string };

function loadFbSdk(): Promise<FbSdk> {
  const w = window as FbWindow;
  if (w.FB) return Promise.resolve(w.FB);
  return new Promise((resolve, reject) => {
    w.fbAsyncInit = () => {
      w.FB?.init({ appId: SIGNUP_APP_ID, cookie: true, xfbml: true, version: "v21.0" });
      if (w.FB) resolve(w.FB);
      else reject(new Error("sdk"));
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("sdk"));
    document.body.appendChild(s);
  });
}

function MetaSection({ t, isAr, theme, dir, onAdded }: { t: Translate; isAr: boolean; theme: string | null; dir: string; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<MetaDiscoverResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<AddDraft | null>(null);
  const [signupNote, setSignupNote] = useState<string | null>(null);
  const signupInfo = useRef<{ phone_number_id?: string; waba_id?: string }>({});

  const discover = async () => {
    setBusy(true);
    setErr(null);
    const r = await call<MetaDiscoverResponse>(`${BASE}/meta`);
    setBusy(false);
    if (r.ok) setFound(r.data);
    else setErr(isAr ? failOf(r).messageAr : failOf(r).messageEn);
  };

  // Embedded Signup: for a number in ANOTHER Meta business that our token cannot see.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      try {
        if (!/facebook\.com$/.test(new URL(event.origin).hostname)) return;
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        const d = (data.data || {}) as { phone_number_id?: string; waba_id?: string; error_message?: string };
        signupInfo.current = { ...signupInfo.current, ...d };
        if (d.error_message) setSignupNote(d.error_message);
      } catch {
        /* not Meta's message */
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const signup = async () => {
    setErr(null);
    setSignupNote(t("بنفتح نافذة ميتا…", "Opening Meta's window…"));
    try {
      const fb = await loadFbSdk();
      signupInfo.current = {};
      fb.login(
        (resp) => {
          const code = resp?.authResponse?.code;
          const info = signupInfo.current;
          if (!code || !info.phone_number_id || !info.waba_id) {
            setSignupNote(t("النافذة اتقفلت من غير ربط كامل", "The window closed without a complete link"));
            return;
          }
          setSignupNote(null);
          setDraft({ phone_number_id: info.phone_number_id, waba_id: info.waba_id, display: info.phone_number_id, status: null, onApp: null, signupCode: code });
        },
        {
          config_id: SIGNUP_CONFIG_ID,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
        },
      );
    } catch {
      setSignupNote(t("مقدرتش أحمّل أداة ميتا", "Could not load Meta's SDK"));
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 text-start ring-violet-300 focus:outline-none focus:ring-2">
        <span className="flex items-center gap-2 text-base font-extrabold text-slate-900">
          <Plus className="h-5 w-5 text-violet-600" />
          {t("إضافة خط جديد من ميتا (للأدمن بس)", "Add a new line from Meta (admin only)")}
        </span>
        <span className="text-sm text-slate-500">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="mt-4 space-y-4 text-sm">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void discover()} disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 font-bold text-white ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60">
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {t("دوّر على الأرقام في حساب ميتا", "Find the numbers in our Meta account")}
            </button>
            <button type="button" onClick={() => void signup()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 font-bold text-slate-700 ring-violet-300 focus:outline-none focus:ring-2">
              <Link2 className="h-4 w-4" />
              {t("رقم في حساب ميتا تاني (ربط بميتا)", "A number in another Meta business (Meta sign-up)")}
            </button>
          </div>
          {signupNote && <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">{signupNote}</div>}
          {err && <div className="rounded-2xl bg-rose-50 p-3 ring-1 ring-rose-200">{err}</div>}
          {found && (
            <div className="space-y-2">
              {found.wabaErrors.length > 0 && (
                <div className="text-xs text-slate-600">
                  {t("الحسابات دي التوكن مش شايفها — لو الرقم فيها استخدم «رقم في حساب ميتا تاني»:", "The token cannot see these accounts — for a number there use \"A number in another Meta business\":")}
                </div>
              )}
              {found.wabaErrors.map((e) => (
                <div key={e} className="rounded-xl bg-amber-50 p-2 text-xs ring-1 ring-amber-200" dir="ltr">{e}</div>
              ))}
              {found.numbers.length === 0 && <div className="text-slate-500">{t("مفيش أرقام ظاهرة للتوكن ده", "No numbers visible to this token")}</div>}
              {found.numbers.map((n) => (
                <MetaNumberRow key={n.phone_number_id} n={n} t={t} onAdd={() => setDraft({ phone_number_id: n.phone_number_id, waba_id: n.waba_id, display: n.display_phone_number, status: n.status, onApp: n.is_on_biz_app })} />
              ))}
            </div>
          )}
        </div>
      )}
      {draft && (
        <AddDialog
          draft={draft}
          t={t}
          isAr={isAr}
          theme={theme}
          dir={dir}
          onClose={() => setDraft(null)}
          onDone={() => {
            setDraft(null);
            setFound(null);
            onAdded();
          }}
        />
      )}
    </div>
  );
}

function MetaNumberRow({ n, t, onAdd }: { n: MetaNumber; t: Translate; onAdd: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="min-w-0">
        <div className="font-extrabold text-slate-900" dir="ltr">{n.display_phone_number}</div>
        <div className="text-xs text-slate-600">
          {n.verified_name || "—"} • {n.waba_name || n.waba_id} • {n.status || "?"}
          {n.quality_rating ? ` • ${n.quality_rating}` : ""}
          {n.is_on_biz_app ? ` • ${t("على تطبيق البيزنس كمان", "also on the Business app")}` : ""}
        </div>
      </div>
      {n.addedAs ? (
        <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-600 ring-1 ring-slate-200">{t(`متضاف (${n.addedAs})`, `Added (${n.addedAs})`)}</span>
      ) : (
        <button type="button" onClick={onAdd} className="rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-bold text-white ring-violet-300 focus:outline-none focus:ring-2">
          {t("إضافة للسيستم", "Add to the system")}
        </button>
      )}
    </div>
  );
}

function AddDialog({ draft, t, isAr, theme, dir, onClose, onDone }: { draft: AddDraft; t: Translate; isAr: boolean; theme: string | null; dir: string; onClose: () => void; onDone: () => void }) {
  const [brand, setBrand] = useState<MetaAddRequest["brand"]>("birdie");
  const [country, setCountry] = useState<MetaAddRequest["country"]>("SA");
  const [label, setLabel] = useState("");
  const [repliesOnly, setRepliesOnly] = useState(true);
  const [pin, setPin] = useState("");
  const [agents, setAgents] = useState<AgentOption[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [needPin, setNeedPin] = useState(draft.status !== null && draft.status.toUpperCase() !== "CONNECTED" && draft.onApp !== true);
  const [done, setDone] = useState<MetaAddResponse | null>(null);

  useEffect(() => {
    void (async () => {
      const r = await call<{ agents: Array<{ username: string; displayName: string; team: string; status: string }> }>("/api/call-center/team");
      if (r.ok) setAgents(r.data.agents.filter((a) => a.status === "active" && (a.team === "call_center" || a.team === "moderation")).map((a) => ({ username: a.username, displayName: a.displayName, team: a.team })));
      else setAgents([]);
    })();
  }, []);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const body: MetaAddRequest = {
      phone_number_id: draft.phone_number_id,
      waba_id: draft.waba_id,
      brand,
      country,
      label,
      distribute_to: Array.from(picked),
      replies_only: repliesOnly,
      ...(pin ? { pin } : {}),
      ...(draft.signupCode ? { signupCode: draft.signupCode } : {}),
    };
    const r = await call<MetaAddResponse>(`${BASE}/meta`, { method: "POST", body });
    setBusy(false);
    if (r.ok) setDone(r.data);
    else {
      if (failOf(r).error === "pin_required") setNeedPin(true);
      setErr(isAr ? failOf(r).messageAr : failOf(r).messageEn);
    }
  };

  const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-800 ring-violet-300 focus:outline-none focus:ring-2";

  return (
    <Dialog theme={theme} dir={dir} title={t("إضافة خط من ميتا", "Add a line from Meta")} onClose={done ? onDone : onClose} wide>
      {done ? (
        <div className="space-y-3 text-center text-sm">
          <CircleCheck className="mx-auto h-14 w-14 text-emerald-500" />
          <div className="text-lg font-extrabold text-slate-900">{t(`اتضاف باسم ${done.key}`, `Added as ${done.key}`)}</div>
          <div className="text-slate-600">
            {done.registered ? t("اتسجل عند ميتا • ", "Registered at Meta • ") : ""}
            {t("الويب هوك متوصل", "Webhook subscribed")}
            {done.usesOwnToken ? t(" • بتوكن خاص بيه", " • with its own token") : ""}
          </div>
          <button type="button" onClick={onDone} className="w-full rounded-2xl bg-violet-600 px-4 py-3 font-extrabold text-white ring-violet-300 focus:outline-none focus:ring-2">{t("تمام", "Done")}</button>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="font-extrabold text-slate-900" dir="ltr">{draft.display}</div>
            <div className="text-xs text-slate-600" dir="ltr">phone_number_id {draft.phone_number_id} • WABA {draft.waba_id}</div>
            {draft.signupCode && <div className="mt-1 text-xs text-slate-600">{t("من ربط ميتا — هيتحفظ بتوكن خاص بيه", "From Meta sign-up — saved with its own token")}</div>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-600">{t("البراند", "Brand")}</span>
              <select value={brand} onChange={(e) => setBrand(e.target.value as MetaAddRequest["brand"])} className={field}>
                <option value="birdie">Birdie — بيردي</option>
                <option value="melsya">Melsya — ميلسا (ومس مون/إيبوريا)</option>
                <option value="sanad">Sanad — سند</option>
                <option value="uae">UAE</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-600">{t("الدولة", "Country")}</span>
              <select value={country} onChange={(e) => setCountry(e.target.value as MetaAddRequest["country"])} className={field}>
                <option value="SA">{t("السعودية", "Saudi Arabia")}</option>
                <option value="AE">{t("الإمارات", "UAE")}</option>
                <option value="EG">{t("مصر", "Egypt")}</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-600">{t("اسم يظهر للخط (اختياري)", "Display name for the line (optional)")}</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} className={field} />
          </label>
          <div className="space-y-1">
            <span className="text-xs font-bold text-slate-600">{t("الإيجنتس اللي هيستلموا عملاء الخط ده", "Agents who receive this line's customers")}</span>
            <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {agents === null ? (
                <LoaderCircle className="mx-auto h-5 w-5 animate-spin text-slate-400" />
              ) : agents.length === 0 ? (
                <div className="p-2 text-slate-500">{t("مفيش إيجنتس — هيتوزع على البراند كله", "No agents — the brand's default distribution applies")}</div>
              ) : (
                agents.map((a) => (
                  <label key={a.username} className="flex items-center gap-2 rounded-lg px-2 py-1">
                    <input
                      type="checkbox"
                      checked={picked.has(a.username)}
                      onChange={(e) =>
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(a.username);
                          else next.delete(a.username);
                          return next;
                        })
                      }
                    />
                    <span className="text-slate-800">{a.displayName}</span>
                    <span className="text-xs text-slate-500" dir="ltr">{a.username}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          <label className="flex items-start gap-2 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <input type="checkbox" checked={repliesOnly} onChange={(e) => setRepliesOnly(e.target.checked)} className="mt-1" />
            <span>
              <span className="font-bold text-slate-900">{t("رد بس (مُوصى بيه)", "Replies only (recommended)")}</span>
              <span className="block text-xs text-slate-600">
                {t("الخط يستقبل ويرد، بس الحملات ورسايل البداية مش هتتبعت منه. لو اتشال، جزء من كل حملة هيتحول عليه فوراً — وده خطر على رقم جديد.", "The line receives and replies, but campaigns and first messages are not sent from it. Unticked, a share of every campaign moves onto it at once — risky for a new number.")}
              </span>
            </span>
          </label>
          {needPin && (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600">{t("PIN التحقق بخطوتين (6 أرقام) — الرقم لسه مش متسجل", "Two-step verification PIN (6 digits) — the number is not registered yet")}</span>
              <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" dir="ltr" className={field} />
            </label>
          )}
          {err && <div className="rounded-2xl bg-rose-50 p-3 ring-1 ring-rose-200">{err}</div>}
          <button type="button" onClick={() => void submit()} disabled={busy || (needPin && pin.length !== 6)} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 py-3 font-extrabold text-white ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-60">
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
            {t("أضف الخط", "Add the line")}
          </button>
        </div>
      )}
    </Dialog>
  );
}
