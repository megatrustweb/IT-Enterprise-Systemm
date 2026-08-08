"use client";

import { useState } from "react";
import { Headphones, Loader2, PhoneForwarded, MessageSquare } from "lucide-react";

/**
 * Compact "hand over to Technical Support" panel for the call-center agent:
 *  - Transfer the LIVE call → the support ring group (customer keeps talking,
 *    starts ringing support). The server finds the agent's active call by their
 *    extension, so no call context is needed here.
 *  - Transfer a WhatsApp number → opens a support ticket + moves the chat.
 */
export function SupportTransferPanel() {
  const [busyCall, setBusyCall] = useState(false);
  const [callMsg, setCallMsg] = useState("");
  const [waNumber, setWaNumber] = useState("");
  const [busyWa, setBusyWa] = useState(false);
  const [waMsg, setWaMsg] = useState("");

  async function transferCall() {
    setBusyCall(true); setCallMsg("");
    try {
      const r = await fetch("/api/calls/transfer-to-support", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json();
      setCallMsg(j.ok ? "✅ تم تحويل المكالمة للدعم الفني" : (j.message || "تعذّر التحويل"));
    } catch { setCallMsg("تعذّر التحويل"); }
    finally { setBusyCall(false); window.setTimeout(() => setCallMsg(""), 6000); }
  }

  async function transferWa() {
    const phone = waNumber.replace(/\D/g, "");
    if (!phone) { setWaMsg("اكتب رقم العميل"); return; }
    setBusyWa(true); setWaMsg("");
    try {
      const r = await fetch("/api/whatsapp/handoff-support", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
      const j = await r.json();
      setWaMsg(j.ok ? `✅ تم تحويل الرقم للدعم${j.ticketNumber ? ` — تذكرة ${j.ticketNumber}` : ""}` : (j.message || "تعذّر التحويل"));
      if (j.ok) setWaNumber("");
    } catch { setWaMsg("تعذّر التحويل"); }
    finally { setBusyWa(false); window.setTimeout(() => setWaMsg(""), 8000); }
  }

  return (
    <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/50 p-4" dir="rtl">
      <div className="mb-3 flex items-center gap-2 text-sm font-black text-amber-800">
        <Headphones className="h-4 w-4" /> تحويل للدعم الفني
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {/* live call transfer */}
        <button onClick={() => void transferCall()} disabled={busyCall}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60">
          {busyCall ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneForwarded className="h-4 w-4" />}
          تحويل المكالمة الجارية
        </button>
        {callMsg && <span className="text-sm font-medium text-slate-700">{callMsg}</span>}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <MessageSquare className="h-4 w-4 text-emerald-600" />
        <input value={waNumber} onChange={(e) => setWaNumber(e.target.value)} placeholder="رقم واتساب العميل" inputMode="tel" dir="ltr"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <button onClick={() => void transferWa()} disabled={busyWa}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-60">
          {busyWa ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquare className="h-4 w-4" />}
          تحويل محادثة الواتساب
        </button>
        {waMsg && <span className="text-sm font-medium text-slate-700">{waMsg}</span>}
      </div>
    </div>
  );
}
