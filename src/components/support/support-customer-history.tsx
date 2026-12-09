"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, Wrench, Receipt } from "lucide-react";
import { StatusPill, Modal, inputCls, PrimaryButton, cairoTime, minutesLabel, statusLabel, trSystemText, productName, planLabel, useSupportT, type CaseStatus } from "@/components/support/support-ui";

type History = {
  phone: string;
  name: string | null;
  owner: { owner_name?: string | null; assigned_by?: string | null; first_contact_at?: string | null } | null;
  messages: number;
  cases: Array<{ id: number; status: CaseStatus; owner_name: string | null; source: string; sent_by_name: string | null; odoo_ticket: string | null; opened_at: string; first_response_at: string | null; closed_at: string | null; escalation_reason: string | null }>;
  events: Array<{ case_id: number | null; at: string; kind: string; actor_name: string | null; from_status: string | null; to_status: string | null; from_agent_name: string | null; to_agent_name: string | null; reason: string | null; ref: string | null }>;
  renewals: Array<{ id: number; device: string | null; product: string | null; plan: string | null; renewal_due: string | null; amount: number | null; status: string; owner_name: string | null; invoice_ref: string | null }>;
  maintenance_tickets: string[];
};

const KIND: Record<string, [string, string]> = {
  opened: ["اتفتحت", "Opened"], assigned: ["اتسندت", "Assigned"], auto_assigned: ["توزيع آلي", "Auto-assigned"], status: ["تغيير حالة", "Status change"], transfer: ["نقل", "Transfer"], break_move: ["نقل (بريك)", "Moved (break)"],
  escalated: ["تصعيد للمدير", "Escalated"], escalation_returned: ["المدير رجّعها", "Manager handed it back"], escalation_closed: ["المدير قفلها", "Manager closed it"],
  returned_to_sender: ["رجعت للكول سنتر", "Back to the call center"], customer_replied: ["العميل رد", "Customer replied"],
  renewal_paid: ["تجديد — تم الدفع", "Renewal — paid"], renewal_status: ["تجديد — حالة", "Renewal — status"], renewal_assigned: ["تجديد — اتسند", "Renewal — assigned"], renewal_device: ["تجديد — الجهاز", "Renewal — device"],
};
const RENEWAL: Record<string, [string, string]> = { pending: ["لم يتم التواصل", "Not contacted"], contacted: ["تم التواصل", "Contacted"], no_answer: ["لم يرد", "No answer"], paid: ["تم الدفع", "Paid"], declined: ["رفض", "Declined"] };

/** Task 22: one customer's whole story — every case, every move, tickets, renewals. */
export function SupportCustomerHistory({ phone: initial, onClose }: { phone: string | null; onClose: () => void }) {
  const { isAr, t } = useSupportT();
  const [phone, setPhone] = useState(initial || "");
  const [query, setQuery] = useState(initial || "");
  const [h, setH] = useState<History | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const pick = (pair: [string, string] | undefined, fallback: string) => (pair ? pair[isAr ? 0 : 1] : fallback);

  useEffect(() => {
    if (!phone) return;
    setLoading(true);
    setErr("");
    fetch(`/api/support/customer?phone=${encodeURIComponent(phone)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setH(j.history) : setErr(isAr ? j.error : j.error_en || j.error)))
      .catch(() => setErr(t("تعذّر التحميل", "Could not load")))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);

  return (
    <Modal title={t("سجل العميل", "Customer history")} onClose={onClose} wide>
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPhone(query.replace(/\D/g, ""));
        }}
      >
        <input className={inputCls} dir="ltr" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("رقم العميل", "Customer number")} />
        <PrimaryButton type="submit">
          <Search className="h-4 w-4" /> {t("اعرض", "Show")}
        </PrimaryButton>
      </form>
      {loading && <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" />}
      {err && <p className="text-sm font-bold text-rose-600">{err}</p>}
      {h && !loading && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <div className="min-w-0">
              <p className="truncate text-base font-extrabold text-slate-900">{h.name || h.phone}</p>
              <p className="text-xs font-semibold text-slate-500" dir="ltr">+{h.phone}</p>
            </div>
            <div className="ms-auto flex flex-wrap gap-2 text-xs font-bold text-slate-600">
              <span className="rounded-full bg-white px-2.5 py-1">{t(`${h.cases.length} حالة`, `${h.cases.length} case(s)`)}</span>
              <span className="rounded-full bg-white px-2.5 py-1">{t(`${h.messages} رسالة`, `${h.messages} message(s)`)}</span>
              <span className="rounded-full bg-white px-2.5 py-1">{t("صاحبه الآن:", "Owner now:")} {h.owner?.owner_name || "—"}</span>
              {h.maintenance_tickets.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1">
                  <Wrench className="h-3 w-3" /> {t("صيانة", "Maintenance")} {h.maintenance_tickets.length}: {h.maintenance_tickets.join(isAr ? "، " : ", ")}
                </span>
              )}
            </div>
          </div>

          <section>
            <h4 className="mb-2 text-xs font-extrabold text-slate-500">{t("الحالات", "Cases")}</h4>
            {h.cases.length === 0 && <p className="text-sm font-semibold text-slate-400">{t("مفيش حالات دعم قبل كده.", "No support cases before.")}</p>}
            <div className="space-y-2">
              {h.cases.map((c) => (
                <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black text-slate-400">#{c.id}</span>
                    <StatusPill status={c.status} small />
                    <span className="text-xs font-bold text-slate-600">{c.owner_name || "—"}</span>
                    {c.source === "call_center" && <span className="text-[11px] font-bold text-slate-500">{t("من الكول سنتر", "From the call center")} ({c.sent_by_name})</span>}
                    {c.odoo_ticket && <span className="text-[11px] font-bold text-slate-500">🔧 {c.odoo_ticket}</span>}
                    <span className="ms-auto text-[11px] font-semibold text-slate-400">
                      {cairoTime(c.opened_at, isAr)}
                      {c.first_response_at &&
                        ` · ${t("أول رد بعد", "first reply after")} ${minutesLabel(Math.round((Date.parse(c.first_response_at) - Date.parse(c.opened_at)) / 60000), isAr)}`}
                      {c.closed_at && ` · ${t("اتقفلت", "closed")} ${cairoTime(c.closed_at, isAr)}`}
                    </span>
                  </div>
                  <ol className="mt-2 space-y-1 border-s-2 border-slate-200 ps-3">
                    {h.events
                      .filter((e) => e.case_id === c.id)
                      .slice()
                      .reverse()
                      .map((e, i) => (
                        <li key={i} className="text-xs font-semibold text-slate-600">
                          <span className="font-extrabold text-slate-700">{pick(KIND[e.kind], e.kind)}</span>
                          {e.kind === "status" && ` → ${statusLabel(e.to_status, isAr)}`}
                          {(e.kind === "transfer" || e.kind === "break_move" || e.kind === "returned_to_sender" || e.kind === "assigned" || e.kind === "auto_assigned") &&
                            ` ${e.from_agent_name ? t(`من ${e.from_agent_name} `, `from ${e.from_agent_name} `) : ""}${e.to_agent_name ? t(`لـ${e.to_agent_name}`, `to ${e.to_agent_name}`) : ""}`}
                          {e.ref && ` · ${e.ref}`}
                          {e.reason && <span className="text-slate-500"> — {trSystemText(e.reason, isAr)}</span>}
                          <span className="ms-2 text-[10px] text-slate-400">
                            {cairoTime(e.at, isAr)}
                            {e.actor_name ? ` · ${trSystemText(e.actor_name, isAr)}` : ""}
                          </span>
                        </li>
                      ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>

          {h.renewals.length > 0 && (
            <section>
              <h4 className="mb-2 text-xs font-extrabold text-slate-500">{t("التجديدات", "Renewals")}</h4>
              <div className="space-y-1.5">
                {h.renewals.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                    <Receipt className="h-3.5 w-3.5" />
                    🔄 {t("عميل تجديد", "Renewal customer")}
                    {r.device ? ` (${productName(r.device, isAr)})` : ""} — {planLabel(r.product, isAr)} {planLabel(r.plan, isAr)} · {r.renewal_due} · {r.amount ?? "—"} {t("ر.س", "SAR")}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5">{pick(RENEWAL[r.status], r.status)}</span>
                    {r.invoice_ref && <span dir="ltr">{r.invoice_ref}</span>}
                    <span className="ms-auto text-slate-400">{r.owner_name || t("غير موزّع", "Unassigned")}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
