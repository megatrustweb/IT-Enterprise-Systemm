"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Target,
  CheckCircle2,
  Clock3,
  Wallet,
  Save,
  Check,
  X,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Management console for the Birdie sales target tracker (Hoda / Dr. Nessren):
 * set each agent's monthly target, confirm installations (moving a sale from
 * pending to counted), watch progress and commissions, and edit the tiers.
 * All reads/writes go through /api/sales-targets/manage (manager-gated).
 */

type Row = {
  agentUsername: string;
  displayName: string;
  target: number;
  confirmed: number;
  pending: number;
  commission: number;
};
type Tier = { id?: number; min_sales: number; max_sales: number | null; rate_per_sale: number; active?: boolean };
type PendingSale = {
  id: number;
  agentUsername: string;
  customerName: string | null;
  customerPhone: string | null;
  productName: string | null;
  amount: number | null;
  currency: string;
  createdAt: string;
};
type Payload = {
  ok: boolean;
  month: string;
  currency: string;
  rows: Row[];
  totals: { target: number; confirmed: number; pending: number; commission: number };
  tiers: Tier[];
  pendingSales: PendingSale[];
  message?: string;
};

function thisMonth(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function BirdieSalesTargetsManager() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const nf = (n: number) => n.toLocaleString(isAr ? "ar-EG" : "en-US");

  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [targetEdits, setTargetEdits] = useState<Record<string, string>>({});
  const [tierEdits, setTierEdits] = useState<Tier[]>([]);
  const [busy, setBusy] = useState<string>("");
  const [savedTiers, setSavedTiers] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await fetch(`/api/sales-targets/manage?month=${encodeURIComponent(month)}`, { cache: "no-store" });
      const json = (await res.json()) as Payload;
      if (!res.ok || !json.ok) {
        setErr(
          res.status === 403
            ? t("ليس لديك صلاحية على هذه الصفحة.", "You don't have access to this page.")
            : json.message || t("تعذّر تحميل البيانات", "Failed to load"),
        );
        setData(null);
      } else {
        setData(json);
        setTierEdits(json.tiers.map((x) => ({ ...x })));
        setTargetEdits({});
      }
    } catch {
      setErr(t("تعذّر الاتصال بالخادم", "Could not reach the server"));
    } finally {
      setLoading(false);
    }
  }, [month, isAr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(bodyObj: Record<string, unknown>, key: string) {
    setBusy(key);
    try {
      const res = await fetch("/api/sales-targets/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || "failed");
      await load();
      return true;
    } catch {
      setErr(t("تعذّر حفظ التغيير", "Could not save the change"));
      return false;
    } finally {
      setBusy("");
    }
  }

  const pendingByAgent = useMemo(() => {
    const m = new Map<string, PendingSale[]>();
    for (const p of data?.pendingSales || []) {
      const list = m.get(p.agentUsername) || [];
      list.push(p);
      m.set(p.agentUsername, list);
    }
    return m;
  }, [data]);

  const money = (n: number) => `${nf(n)} ${t("﷼", "SAR")}`;

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="mx-auto max-w-6xl space-y-5 p-4 text-slate-800">
      {/* header */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-extrabold">{t("تارجت مبيعات بيردي — لوحة الإدارة", "Birdie Sales Targets")}</h1>
          <p className="text-sm text-slate-500">
            {t("تحديد التارجت، تأكيد التركيب، ومتابعة العمولات.", "Set targets, confirm installations, track commissions.")}
          </p>
        </div>
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value || thisMonth())}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" /> {t("تحديث", "Refresh")}
        </button>
      </div>

      {err && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</div>}

      {loading && !data ? (
        <div className="flex items-center gap-2 py-16 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" /> {t("جارٍ التحميل…", "Loading…")}
        </div>
      ) : data ? (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi icon={<Target className="h-4 w-4 text-blue-500" />} label={t("إجمالي التارجت", "Total target")} value={nf(data.totals.target)} />
            <Kpi icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />} label={t("مبيعات مؤكّدة", "Confirmed")} value={nf(data.totals.confirmed)} tone="text-emerald-600" />
            <Kpi icon={<Clock3 className="h-4 w-4 text-amber-500" />} label={t("تحت التأكيد", "Pending")} value={nf(data.totals.pending)} tone="text-amber-600" />
            <Kpi icon={<Wallet className="h-4 w-4 text-violet-500" />} label={t("إجمالي العمولات", "Total commission")} value={money(data.totals.commission)} tone="text-violet-700" />
          </div>

          {/* agents table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="p-3 text-start font-semibold">{t("الموظف", "Agent")}</th>
                  <th className="p-3 text-start font-semibold">{t("التارجت", "Target")}</th>
                  <th className="p-3 text-start font-semibold">{t("مؤكّد", "Confirmed")}</th>
                  <th className="p-3 text-start font-semibold">{t("تحت التأكيد", "Pending")}</th>
                  <th className="p-3 text-start font-semibold">{t("نسبة الإنجاز", "Progress")}</th>
                  <th className="p-3 text-start font-semibold">{t("العمولة", "Commission")}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-400">
                      {t("لا يوجد إيجنتس بيردي للمبيعات.", "No Birdie sales agents found.")}
                    </td>
                  </tr>
                )}
                {data.rows.map((r) => {
                  const pct = r.target > 0 ? Math.round((r.confirmed / r.target) * 100) : 0;
                  const edited = targetEdits[r.agentUsername];
                  const shownTarget = edited ?? String(r.target);
                  const dirty = edited !== undefined && Number(edited) !== r.target;
                  return (
                    <tr key={r.agentUsername} className="border-b border-slate-100 last:border-0">
                      <td className="p-3 font-medium">{r.displayName}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            value={shownTarget}
                            inputMode="numeric"
                            onChange={(e) =>
                              setTargetEdits((m) => ({ ...m, [r.agentUsername]: e.target.value.replace(/[^\d]/g, "") }))
                            }
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center"
                          />
                          {dirty && (
                            <button
                              disabled={busy === `tg:${r.agentUsername}`}
                              onClick={() =>
                                void post({ action: "set_target", agent: r.agentUsername, month, target: Number(edited) }, `tg:${r.agentUsername}`)
                              }
                              className="inline-flex items-center rounded-md bg-blue-600 px-2 py-1 text-xs font-bold text-white hover:bg-blue-700"
                              title={t("حفظ التارجت", "Save target")}
                            >
                              {busy === `tg:${r.agentUsername}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="p-3 font-bold text-emerald-600">{nf(r.confirmed)}</td>
                      <td className="p-3 text-amber-600">{nf(r.pending)}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                            <span className="block h-full bg-gradient-to-r from-emerald-500 to-emerald-400" style={{ width: `${Math.min(pct, 100)}%` }} />
                          </div>
                          <span className="text-xs text-slate-400">{pct}%</span>
                        </div>
                      </td>
                      <td className="p-3 font-bold text-violet-700">{money(r.commission)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* pending installations to confirm */}
          {(data.pendingSales?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <h2 className="mb-3 text-sm font-bold text-amber-800">
                {t("مبيعات بانتظار تأكيد التركيب", "Sales awaiting installation confirmation")} ({nf(data.pendingSales.length)})
              </h2>
              <div className="space-y-2">
                {data.rows
                  .filter((r) => pendingByAgent.has(r.agentUsername))
                  .map((r) => (
                    <div key={r.agentUsername} className="rounded-lg border border-amber-100 bg-white p-3">
                      <div className="mb-2 text-xs font-bold text-slate-500">{r.displayName}</div>
                      <div className="space-y-1.5">
                        {(pendingByAgent.get(r.agentUsername) || []).map((p) => (
                          <div key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="font-medium">{p.customerName || p.customerPhone || t("عميل", "customer")}</span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500">{p.productName || t("منتج", "product")}</span>
                            {p.amount != null && (
                              <span className="text-slate-400">· {nf(p.amount)} {p.currency}</span>
                            )}
                            <div className="ms-auto flex gap-1.5">
                              <button
                                disabled={busy === `cf:${p.id}`}
                                onClick={() => void post({ action: "confirm_sale", id: p.id }, `cf:${p.id}`)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                {busy === `cf:${p.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                {t("تأكيد التركيب", "Confirm")}
                              </button>
                              <button
                                disabled={busy === `cx:${p.id}`}
                                onClick={() => void post({ action: "cancel_sale", id: p.id }, `cx:${p.id}`)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                {t("إلغاء", "Cancel")}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* commission tiers */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-bold text-slate-600">{t("شرائح العمولة", "Commission tiers")}</h2>
            <div className="space-y-2">
              {tierEdits.map((tier, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-500">{t("من بيعة", "From sale")}</span>
                  <input
                    value={String(tier.min_sales)}
                    inputMode="numeric"
                    onChange={(e) => editTier(i, "min_sales", e.target.value)}
                    className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center"
                  />
                  <span className="text-slate-500">{t("إلى", "to")}</span>
                  <input
                    value={tier.max_sales == null ? "" : String(tier.max_sales)}
                    placeholder={t("∞", "∞")}
                    inputMode="numeric"
                    onChange={(e) => editTier(i, "max_sales", e.target.value)}
                    className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center"
                  />
                  <span className="text-slate-500">← {t("العمولة", "rate")}</span>
                  <input
                    value={String(tier.rate_per_sale)}
                    inputMode="numeric"
                    onChange={(e) => editTier(i, "rate_per_sale", e.target.value)}
                    className="w-20 rounded-md border border-slate-300 px-2 py-1 text-center"
                  />
                  <span className="text-slate-500">{t("﷼ / بيعة", "SAR / sale")}</span>
                  <button
                    onClick={() => setTierEdits((xs) => xs.filter((_, j) => j !== i))}
                    className="text-slate-300 hover:text-rose-500"
                    title={t("حذف الشريحة", "Remove tier")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                onClick={() => setTierEdits((xs) => [...xs, { min_sales: (xs.at(-1)?.max_sales ?? 0) + 1, max_sales: null, rate_per_sale: 0 }])}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                + {t("إضافة شريحة", "Add tier")}
              </button>
              <button
                disabled={busy === "tiers"}
                onClick={async () => {
                  const ok = await post({ action: "update_tiers", tiers: tierEdits }, "tiers");
                  if (ok) {
                    setSavedTiers(true);
                    window.setTimeout(() => setSavedTiers(false), 2500);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700"
              >
                {busy === "tiers" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {t("حفظ الشرائح", "Save tiers")}
              </button>
              {savedTiers && <span className="text-xs text-emerald-600">{t("تم الحفظ ✓", "Saved ✓")}</span>}
            </div>
            <p className="mt-2 text-xs text-slate-400">
              {t(
                "العمولة تُحسب على المبيعات المؤكّدة (المركّبة) فقط. التصفير يتم تلقائيًا كل شهر مع حفظ الأرشيف.",
                "Commission counts confirmed (installed) sales only. Monthly reset is automatic, with history kept.",
              )}
            </p>
          </div>
        </>
      ) : null}
    </div>
  );

  function editTier(i: number, field: keyof Tier, raw: string) {
    setTierEdits((xs) =>
      xs.map((tier, j) => {
        if (j !== i) return tier;
        if (field === "max_sales") {
          const v = raw.replace(/[^\d]/g, "");
          return { ...tier, max_sales: v === "" ? null : Number(v) };
        }
        const v = raw.replace(/[^\d.]/g, "");
        return { ...tier, [field]: v === "" ? 0 : Number(v) } as Tier;
      }),
    );
  }
}

function Kpi({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5">
      <div className="flex items-center gap-1.5 text-xs text-slate-500">
        {icon}
        {label}
      </div>
      <div className={`mt-1 text-2xl font-extrabold ${tone || "text-slate-800"}`}>{value}</div>
    </div>
  );
}
