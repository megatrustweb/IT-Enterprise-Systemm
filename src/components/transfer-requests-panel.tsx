"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Check, Loader2, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Transfer = {
  id: string;
  customer_phone: string;
  customer_name: string | null;
  from_username: string;
  to_username: string;
  requested_by: string;
  reason: string | null;
};

/** Pending ownership-transfer requests. The owner (or a manager) approves/rejects. */
export function TransferRequestsPanel() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [me, setMe] = useState<{ username: string; seeAll: boolean } | null>(null);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase();
    const role = localStorage.getItem("user_role") || "";
    setMe({ username, seeAll: role === "admin" || username === "m_518" });
  }, []);

  const load = useCallback(async () => {
    if (!me) return;
    const params = new URLSearchParams({ status: "pending" });
    if (me.seeAll) params.set("all", "1");
    else params.set("owner", me.username);
    try {
      const res = await fetch(`/api/whatsapp/inbox/transfer?${params.toString()}`);
      const json = await res.json();
      if (json.ok) setTransfers(json.transfers || []);
    } catch {
      /* ignore */
    }
  }, [me]);

  useEffect(() => {
    if (!me) return;
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [me, load]);

  async function decide(id: string, decision: "approve" | "reject") {
    setBusy(id);
    try {
      await fetch("/api/whatsapp/inbox/transfer/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transferId: id, decision, decidedBy: me?.username }),
      });
      setTransfers((prev) => prev.filter((x) => x.id !== id));
    } finally {
      setBusy(null);
    }
  }

  if (!transfers.length) return null;

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4" dir={isAr ? "rtl" : "ltr"}>
      <p className="mb-3 flex items-center gap-2 text-sm font-black text-amber-900">
        <ArrowRightLeft className="h-4 w-4" />
        {t("طلبات نقل العملاء", "Transfer requests")}
        <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs">{transfers.length}</span>
      </p>
      <div className="space-y-2">
        {transfers.map((tr) => (
          <div key={tr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2">
            <p className="text-sm font-semibold text-slate-700">
              <span className="font-black">{tr.to_username}</span>{" "}
              {t("طلب نقل العميل", "requests customer")}{" "}
              <span dir="ltr" className="font-mono">{tr.customer_name || tr.customer_phone}</span>{" "}
              {t("من", "from")} <span className="font-black">{tr.from_username}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => decide(tr.id, "approve")}
                disabled={busy === tr.id}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy === tr.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {t("موافقة", "Approve")}
              </button>
              <button
                onClick={() => decide(tr.id, "reject")}
                disabled={busy === tr.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                {t("رفض", "Reject")}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
