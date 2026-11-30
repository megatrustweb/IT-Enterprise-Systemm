"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, Loader2, Receipt, Undo2, Wrench } from "lucide-react";
import { GhostButton, PrimaryButton, supportPost, errText, cairoTime, productName, planLabel, useSupportT } from "@/components/support/support-ui";

type Row = {
  id: number; type: "maintenance" | "invoice"; ref: string; at: string; phone: string; customer: string | null; by: string | null;
  case_id: number | null; device: string | null; product: string | null; plan: string | null; amount: number | null;
  reviewed_at: string | null; reviewed_by: string | null;
};

/**
 * Numbers for the manager to check (owner, 28 Nov): maintenance ticket numbers and
 * renewal receipt / invoice numbers are recorded exactly as the agent typed them — no
 * lookup in this system's Odoo — and land here until the manager ticks them off.
 */
export function SupportReviewList({ onOpenHistory }: { onOpenHistory: (phone: string) => void }) {
  const { isAr, t } = useSupportT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [pending, setPending] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const j = await fetch(`/api/support/review?days=60${showAll ? "&all=1" : ""}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) {
      setRows(j.rows);
      setPending(j.pending);
    }
  }, [showAll]);
  useEffect(() => void load(), [load]);

  async function mark(r: Row, reviewed: boolean) {
    setBusy(r.id);
    setErr("");
    const res = await supportPost("/api/support/review", { id: r.id, reviewed });
    setBusy(0);
    if (!res.ok) return setErr(errText(res, isAr));
    await load();
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-xs font-extrabold text-slate-500">
          <ClipboardCheck className="h-4 w-4" style={{ color: "var(--mc-amber)" }} />
          {t("أرقام للمراجعة — تيكتات الصيانة وفواتير التجديد", "Numbers to review — maintenance tickets and renewal invoices")}
          {pending > 0 && <span className="rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}>{t(`${pending} مستني`, `${pending} pending`)}</span>}
        </p>
        <button onClick={() => setShowAll((v) => !v)} className="ms-auto text-[11px] font-extrabold text-slate-500 hover:underline">
          {showAll ? t("اعرض اللي لسه بس", "Show pending only") : t("اعرض الكل (آخر 60 يوم)", "Show all (last 60 days)")}
        </button>
      </div>
      <p className="mb-3 text-[11px] font-semibold text-slate-400">
        {t("الأرقام دي بتتسجل زي ما الموظف كتبها — راجعها على السيستم التاني وعلّم عليها.", "These are recorded exactly as the agent typed them — check them in the other system and tick them off.")}
      </p>
      {err && <p className="mb-2 text-xs font-bold text-rose-600">{err}</p>}
      {rows === null && <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" />}
      {rows && rows.length === 0 && <p className="rounded-2xl bg-slate-50 px-4 py-5 text-center text-sm font-semibold text-slate-400">{t("مفيش أرقام مستنية مراجعة.", "Nothing waiting for review.")}</p>}
      <div className="space-y-2">
        {(rows || []).map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}>
              {r.type === "maintenance" ? <Wrench className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-800">
                <span dir="ltr">{r.ref}</span>
                <span className="ms-2 text-[11px] font-bold text-slate-500">{r.type === "maintenance" ? t("تيكت صيانة", "Maintenance ticket") : t("فاتورة تجديد", "Renewal invoice")}</span>
              </p>
              <p className="text-[11px] font-semibold text-slate-500">
                <button onClick={() => onOpenHistory(r.phone)} className="font-extrabold hover:underline">{r.customer || r.phone}</button>
                {r.device && ` · ${productName(r.device, isAr)}`}
                {r.type === "invoice" && r.product && ` · ${planLabel(r.product, isAr)} ${planLabel(r.plan, isAr)}`}
                {r.amount != null && ` · ${r.amount} ${t("ر.س", "SAR")}`}
                {` · ${t("سجّلها", "by")} ${r.by || "—"} · ${cairoTime(r.at, isAr)}`}
              </p>
            </div>
            <div className="ms-auto flex items-center gap-1.5">
              {r.reviewed_at ? (
                <>
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold" style={{ color: "#5d7b3f" }}>
                    <CheckCircle2 className="h-3.5 w-3.5" /> {t("اتراجعت", "Reviewed")} · {r.reviewed_by}
                  </span>
                  <GhostButton className="!px-2 !py-1 !text-[11px]" disabled={busy === r.id} onClick={() => void mark(r, false)} title={t("رجّعها للمراجعة", "Back to pending")}>
                    <Undo2 className="h-3.5 w-3.5" />
                  </GhostButton>
                </>
              ) : (
                <PrimaryButton className="!px-3 !py-1 !text-[11px]" disabled={busy === r.id} onClick={() => void mark(r, true)}>
                  {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} {t("راجعتها", "Reviewed")}
                </PrimaryButton>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
