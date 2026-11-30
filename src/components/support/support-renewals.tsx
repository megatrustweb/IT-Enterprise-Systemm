"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, Download, FileUp, Headphones, Loader2, PhoneCall, PhoneOff, Receipt, RefreshCw, Search, Shuffle, UserPlus, XCircle } from "lucide-react";
import { Modal, PrimaryButton, GhostButton, Field, inputCls, supportPost, errText, cairoTime, productName, planLabel, useSupportT, type CasesFeed } from "@/components/support/support-ui";
import { BIRDIE_PRODUCTS } from "@/data/birdie-products";

type Renewal = {
  id: number; customer_phone: string; customer_name: string | null; device: string | null; product: string | null; plan: string | null; renewal_due: string | null; amount: number | null;
  owner_username: string | null; owner_name: string | null; status: "pending" | "contacted" | "no_answer" | "paid" | "declined"; invoice_ref: string | null; paid_at: string | null; support_case_id: number | null; notes: string | null;
};
const ST: Record<Renewal["status"], { ar: string; en: string; color: string }> = {
  pending: { ar: "لم يتم التواصل", en: "Not contacted", color: "#99886F" },
  contacted: { ar: "تم التواصل", en: "Contacted", color: "#D99A3D" },
  no_answer: { ar: "لم يرد", en: "No answer", color: "#8C7C82" },
  paid: { ar: "تم الدفع", en: "Paid", color: "#93AC79" },
  declined: { ar: "رفض التجديد", en: "Declined", color: "#CC7A5C" },
};
type Due = "all" | "overdue" | "week" | "month";

/**
 * Renewals control (MC-SUP-01 phase 2, tasks 26-30): every renewal customer on one page;
 * the manager imports and hands them out; agents work their own and close them as Paid
 * only with a receipt/invoice number (recorded for the manager to review); "needs support" puts the customer into
 * the support lifecycle with their history.
 */
export function SupportRenewals({ feed, onOpenHistory }: { feed: CasesFeed | null; onOpenHistory: (phone: string) => void }) {
  const { isAr, t } = useSupportT();
  const [rows, setRows] = useState<Renewal[] | null>(null);
  const [manager, setManager] = useState(false);
  const [status, setStatus] = useState<"all" | Renewal["status"]>("all");
  const [due, setDue] = useState<Due>("all");
  const [owner, setOwner] = useState("all");
  const [device, setDevice] = useState("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [assignTo, setAssignTo] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [payFor, setPayFor] = useState<Renewal | null>(null);
  const [invoice, setInvoice] = useState("");
  const [payErr, setPayErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const j = await fetch("/api/support/renewals", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) {
      setRows(j.renewals);
      setManager(Boolean(j.manager));
    }
  }, []);
  useEffect(() => void load(), [load]);
  const say = (x: string) => {
    setMsg(x);
    setTimeout(() => setMsg(""), 4500);
  };
  const stLabel = (s: Renewal["status"]) => (isAr ? ST[s].ar : ST[s].en);
  const sar = t("ر.س", "SAR");
  const money = (n: number) => n.toLocaleString(isAr ? "ar-EG" : "en-US");

  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const open = (r: Renewal) => r.status !== "paid" && r.status !== "declined";
  const shown = useMemo(
    () =>
      (rows || []).filter((r) => {
        if (status !== "all" && r.status !== status) return false;
        if (device === "none" && r.device) return false;
        if (device !== "all" && device !== "none" && r.device !== device) return false;
        if (owner === "none" && r.owner_username) return false;
        if (owner !== "all" && owner !== "none" && r.owner_username !== owner) return false;
        if (due === "overdue" && !(r.renewal_due && r.renewal_due < today && open(r))) return false;
        if (due === "week" && !(r.renewal_due && r.renewal_due >= today && r.renewal_due <= in7)) return false;
        if (due === "month" && !(r.renewal_due && r.renewal_due >= today && r.renewal_due <= in30)) return false;
        if (q.trim()) {
          const s = q.trim().toLowerCase();
          if (!r.customer_phone.includes(s.replace(/\D/g, "") || "~") && !(r.customer_name || "").toLowerCase().includes(s)) return false;
        }
        return true;
      }),
    [rows, status, owner, device, due, q, today, in7, in30],
  );
  const all = rows || [];
  const sum = (xs: Renewal[]) => xs.reduce((a, r) => a + Number(r.amount || 0), 0);
  const team = (feed?.team || []).filter((a) => a.role !== "manager");

  async function action(r: Renewal, act: string) {
    setBusy(`${r.id}`);
    const res = await supportPost<{ caseId?: number }>("/api/support/renewals", { op: "action", id: r.id, action: act });
    setBusy("");
    if (!res.ok) return say(errText(res, isAr));
    say(act === "needs_support" ? t("العميل دخل دورة الدعم الفني (قيد الحل) — هتلاقيه في الشات", "The customer is now in the support cycle (In Progress) — find them in the chats") : t("اتسجّل", "Saved"));
    await load();
  }
  async function setDeviceFor(r: Renewal, value: string) {
    setBusy(`d${r.id}`);
    const res = await supportPost("/api/support/renewals", { op: "device", id: r.id, device: value || null });
    setBusy("");
    if (!res.ok) return say(errText(res, isAr));
    setRows((prev) => (prev || []).map((x) => (x.id === r.id ? { ...x, device: value || null } : x)));
    say(t(`الجهاز اتسجّل: ${value || "من غير جهاز"}`, `Device saved: ${value ? productName(value, false) : "none"}`));
  }
  async function pay() {
    if (!payFor) return;
    setBusy(`${payFor.id}`);
    setPayErr("");
    const res = await supportPost("/api/support/renewals", { op: "action", id: payFor.id, action: "paid", invoice });
    setBusy("");
    if (!res.ok) return setPayErr(errText(res, isAr));
    setPayFor(null);
    setInvoice("");
    say(t("تم الدفع ✓ — اتسجّل برقم الفاتورة", "Paid ✓ — recorded with the invoice number"));
    await load();
  }
  async function assign(auto: boolean) {
    const ids = [...sel];
    if (!ids.length) return say(t("اختار عملاء الأول", "Select customers first"));
    setBusy("assign");
    const res = await supportPost<{ assigned?: number }>("/api/support/renewals", { op: "assign", ids, to: auto ? null : assignTo, auto });
    setBusy("");
    if (!res.ok) return say(errText(res, isAr));
    setSel(new Set());
    say(t(`اتوزّع ${res.assigned ?? 0} عميل`, `${res.assigned ?? 0} customer(s) assigned`));
    await load();
  }
  async function importFile(f: File) {
    setBusy("import");
    const b64 = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
      fr.readAsDataURL(f);
    });
    const res = await supportPost<{ imported?: number; skipped?: { row: number; why: string }[] }>("/api/support/renewals", { op: "import", fileBase64: b64, filename: f.name });
    setBusy("");
    if (!res.ok) return say(errText(res, isAr));
    const skipped = res.skipped?.length ? t(` — اتساب ${res.skipped.length} (رقم غلط أو مكرر)`, ` — ${res.skipped.length} skipped (bad or duplicate number)`) : "";
    say(t(`اتضاف ${res.imported ?? 0} عميل`, `${res.imported ?? 0} customer(s) added`) + skipped);
    await load();
  }

  return (
    <div className="space-y-4 p-4 md:p-6" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
          <CalendarClock className="h-5 w-5" style={{ color: "var(--mc-amber)" }} /> {t("كنترول التجديدات", "Renewals control")}
        </h2>
        <div className="ms-auto flex flex-wrap gap-1.5">
          <GhostButton onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> {t("تحديث", "Refresh")}
          </GhostButton>
          {manager && (
            <>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />
              <GhostButton
                disabled={busy === "import"}
                onClick={() => fileRef.current?.click()}
                title={t("ملف فيه أعمدة: الرقم، الاسم، الجهاز، المنتج، الباقة، تاريخ التجديد، المبلغ", "A file with columns: number, name, device, product, plan, renewal date, amount")}
              >
                {busy === "import" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />} {t("استيراد إكسل", "Import Excel")}
              </GhostButton>
              <a href={`/api/support/export?report=renewals&lang=${isAr ? "ar" : "en"}`} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
                <Download className="h-3.5 w-3.5" /> {t("إكسل", "Excel")}
              </a>
            </>
          )}
        </div>
      </div>
      {msg && <p className="rounded-xl px-3 py-2 text-sm font-extrabold" style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}>{msg}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label={t("كل العملاء", "All customers")} value={all.length} />
        <Tile label={t("متأخرين عن موعدهم", "Overdue")} value={all.filter((r) => r.renewal_due && r.renewal_due < today && open(r)).length} color="#CC7A5C" />
        <Tile label={t("موعدهم خلال أسبوع", "Due within a week")} value={all.filter((r) => r.renewal_due && r.renewal_due >= today && r.renewal_due <= in7 && open(r)).length} color="#D99A3D" />
        <Tile label={t("تم الدفع", "Paid")} value={all.filter((r) => r.status === "paid").length} sub={`${money(sum(all.filter((r) => r.status === "paid")))} ${sar}`} color="#93AC79" />
        <Tile label={t("لسه مفتوحين", "Still open")} value={all.filter(open).length} sub={t(`${money(sum(all.filter(open)))} ${sar} متوقعة`, `${money(sum(all.filter(open)))} ${sar} expected`)} />
        <Tile label={t("غير موزّعين", "Unassigned")} value={all.filter((r) => !r.owner_username).length} color="#6E8CA0" />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(["all", "pending", "contacted", "no_answer", "paid", "declined"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-extrabold text-slate-600"
            style={status === s ? (s === "all" ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : { background: `${ST[s].color}22`, color: ST[s].color }) : undefined}
          >
            {s !== "all" && <span className="h-2 w-2 rounded-full" style={{ background: ST[s].color }} />}
            {s === "all" ? t("الكل", "All") : stLabel(s)} {s === "all" ? all.length : all.filter((r) => r.status === s).length}
          </button>
        ))}
        <select className={`${inputCls} !w-auto !py-1 !text-xs`} value={due} onChange={(e) => setDue(e.target.value as Due)}>
          <option value="all">{t("كل المواعيد", "All dates")}</option>
          <option value="overdue">{t("متأخرين", "Overdue")}</option>
          <option value="week">{t("خلال أسبوع", "Within a week")}</option>
          <option value="month">{t("خلال شهر", "Within a month")}</option>
        </select>
        <select className={`${inputCls} !w-auto !py-1 !text-xs`} value={device} onChange={(e) => setDevice(e.target.value)}>
          <option value="all">{t("كل الأجهزة", "All devices")}</option>
          {BIRDIE_PRODUCTS.map((p) => (
            <option key={p.id} value={p.name}>{isAr ? p.name : p.en} ({all.filter((r) => r.device === p.name).length})</option>
          ))}
          <option value="none">{t("من غير جهاز", "No device")}</option>
        </select>
        {manager && (
          <select className={`${inputCls} !w-auto !py-1 !text-xs`} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="all">{t("كل الموظفين", "All agents")}</option>
            <option value="none">{t("غير موزّعين", "Unassigned")}</option>
            {team.map((a) => (
              <option key={a.username} value={a.username}>{a.name}</option>
            ))}
          </select>
        )}
        <div className="relative ms-auto">
          <Search className="pointer-events-none absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input className={`${inputCls} !py-1.5 !ps-8 !text-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("اسم أو رقم", "Name or number")} />
        </div>
      </div>

      {manager && sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <span className="text-xs font-extrabold text-slate-600">{t(`اخترت ${sel.size}`, `${sel.size} selected`)}</span>
          <select className={`${inputCls} !w-auto !py-1.5 !text-xs`} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
            <option value="">{t("وزّع على…", "Assign to…")}</option>
            {team.map((a) => (
              <option key={a.username} value={a.username}>{a.name}</option>
            ))}
          </select>
          <GhostButton disabled={!assignTo || busy === "assign"} onClick={() => void assign(false)}>
            <UserPlus className="h-3.5 w-3.5" /> {t("وزّع", "Assign")}
          </GhostButton>
          <GhostButton disabled={busy === "assign"} onClick={() => void assign(true)} title={t("على الفريق كله، الأقل تجديدات مفتوحة الأول", "Across the team, fewest open renewals first")}>
            <Shuffle className="h-3.5 w-3.5" /> {t("وزّع تلقائي", "Auto-assign")}
          </GhostButton>
          <button onClick={() => setSel(new Set())} className="ms-auto text-xs font-bold text-slate-400">{t("إلغاء الاختيار", "Clear selection")}</button>
        </div>
      )}

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
        {rows === null ? (
          <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-slate-400" />
        ) : (
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-extrabold text-slate-500">
                {manager && (
                  <th className="px-3 py-2.5">
                    <input type="checkbox" checked={shown.length > 0 && shown.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((r) => r.id)) : new Set())} />
                  </th>
                )}
                {[t("العميل", "Customer"), t("الجهاز / الاشتراك", "Device / subscription"), t("موعد التجديد", "Renewal date"), t("المبلغ", "Amount"), t("الموظف", "Agent"), t("الحالة", "Status"), ""].map((h, i) => (
                  <th key={i} className="px-3 py-2.5 text-start">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-10 text-center text-sm font-semibold text-slate-400">{t("مفيش عملاء بالفلتر ده.", "No customers match this filter.")}</td>
                </tr>
              )}
              {shown.map((r) => {
                const overdue = r.renewal_due && r.renewal_due < today && open(r);
                const canEdit = manager || r.owner_username === feed?.me.username;
                return (
                  <tr key={r.id} className="border-t border-slate-100">
                    {manager && (
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={sel.has(r.id)}
                          onChange={(e) => {
                            const n = new Set(sel);
                            if (e.target.checked) n.add(r.id);
                            else n.delete(r.id);
                            setSel(n);
                          }}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5">
                      <button onClick={() => onOpenHistory(r.customer_phone)} className="text-start">
                        <span className="block font-extrabold text-slate-800 hover:underline">{r.customer_name || "—"}</span>
                        <span className="block text-[11px] font-semibold text-slate-400" dir="ltr">+{r.customer_phone}</span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-xs font-bold text-slate-600">
                      {canEdit ? (
                        <select
                          className="w-full max-w-[190px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-extrabold text-slate-700 outline-none"
                          value={r.device || ""}
                          disabled={busy === `d${r.id}`}
                          onChange={(e) => void setDeviceFor(r, e.target.value)}
                          title={t("الجهاز اللي العميل مشترك عليه — من منتجات store.birdieksa.com", "The device the customer subscribes on — from store.birdieksa.com")}
                        >
                          <option value="">{t("— اختار الجهاز —", "— pick the device —")}</option>
                          {BIRDIE_PRODUCTS.map((p) => (
                            <option key={p.id} value={p.name}>{isAr ? p.name : p.en}</option>
                          ))}
                          {r.device && !BIRDIE_PRODUCTS.some((p) => p.name === r.device) && <option value={r.device}>{r.device} {t("(مش في المتجر)", "(not in the store)")}</option>}
                        </select>
                      ) : (
                        <span className="block font-extrabold text-slate-700">{productName(r.device, isAr) || "—"}</span>
                      )}
                      <span className="mt-0.5 block text-[11px] text-slate-400">{planLabel(r.product, isAr)} · {planLabel(r.plan, isAr)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-extrabold" style={overdue ? { color: "#CC7A5C" } : undefined}>
                      {r.renewal_due || "—"}
                      {overdue && <span className="block text-[10px]">{t("متأخر", "Overdue")}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-bold text-slate-700">{r.amount != null ? `${r.amount} ${sar}` : "—"}</td>
                    <td className="px-3 py-2.5 text-xs font-bold text-slate-600">{(r.owner_name || "").split(" ").slice(0, 2).join(" ") || <span className="text-slate-400">{t("غير موزّع", "Unassigned")}</span>}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: `${ST[r.status].color}22`, color: ST[r.status].color }}>{stLabel(r.status)}</span>
                      {r.invoice_ref && <span className="mt-0.5 block text-[10px] font-bold text-slate-400" dir="ltr">{r.invoice_ref} · {cairoTime(r.paid_at, isAr)}</span>}
                      {r.support_case_id && <span className="mt-0.5 block text-[10px] font-bold text-slate-400">{t("في الدعم الفني", "In technical support")}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        {busy === `${r.id}` && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
                        {open(r) && canEdit && (
                          <>
                            {r.status !== "contacted" && <IconBtn title={t("تم التواصل", "Contacted")} onClick={() => void action(r, "contacted")}><PhoneCall className="h-3.5 w-3.5" /></IconBtn>}
                            {r.status !== "no_answer" && <IconBtn title={t("لم يرد", "No answer")} onClick={() => void action(r, "no_answer")}><PhoneOff className="h-3.5 w-3.5" /></IconBtn>}
                            <IconBtn title={t("رفض التجديد", "Declined")} onClick={() => void action(r, "declined")}><XCircle className="h-3.5 w-3.5" /></IconBtn>
                            <PrimaryButton className="!px-2.5 !py-1 !text-[11px]" onClick={() => { setPayFor(r); setInvoice(""); setPayErr(""); }}>
                              <Receipt className="h-3.5 w-3.5" /> {t("تم الدفع", "Paid")}
                            </PrimaryButton>
                          </>
                        )}
                        {r.status === "paid" && !r.support_case_id && canEdit && (
                          <GhostButton className="!px-2 !py-1 !text-[11px]" onClick={() => void action(r, "needs_support")}>
                            <Headphones className="h-3.5 w-3.5" /> {t("يحتاج دعم فني", "Needs support")}
                          </GhostButton>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {payFor && (
        <Modal title={`${t("تم الدفع", "Paid")} — ${payFor.customer_name || payFor.customer_phone}`} onClose={() => setPayFor(null)}>
          <div className="space-y-3">
            <p className="text-sm font-semibold text-slate-600">
              {payFor.device ? `${productName(payFor.device, isAr)} · ` : ""}
              {planLabel(payFor.product, isAr)} — {planLabel(payFor.plan, isAr)} · {payFor.amount ?? "—"} {sar}
            </p>
            <Field
              label={t("رقم الإيصال / الفاتورة (إجباري)", "Receipt / invoice number (required)")}
              hint={t("بيتسجّل زي ما هتكتبه، والمدير بيراجعه على سيستم التجديدات.", "Recorded exactly as you type it; the manager checks it in the renewals system.")}
            >
              <input className={inputCls} dir="ltr" value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="INV/2026/00105" />
            </Field>
            {payErr && <p className="text-xs font-bold text-rose-600">{payErr}</p>}
            <PrimaryButton className="w-full" disabled={!invoice.trim() || busy === `${payFor.id}`} onClick={() => void pay()}>
              <CheckCircle2 className="h-4 w-4" /> {t("سجّل الدفع", "Record the payment")}
            </PrimaryButton>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Tile({ label, value, sub, color }: { label: string; value: React.ReactNode; sub?: string; color?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xl font-extrabold" style={{ color: color || "var(--mc-text-primary, #2B2017)" }}>{value}</div>
      <div className="text-xs font-bold text-slate-500">{label}</div>
      {sub && <div className="mt-0.5 text-[11px] font-semibold text-slate-400">{sub}</div>}
    </div>
  );
}
function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50">
      {children}
    </button>
  );
}
