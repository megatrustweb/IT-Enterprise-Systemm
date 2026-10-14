"use client";

import { useState } from "react";
import { Loader2, Phone } from "lucide-react";

/**
 * Dial a customer by their code — Phase 3 of the masked-data design.
 *
 * The bar never holds a phone number: it posts a code and reads back only
 * ok/error, so there is nothing for the agent to copy out of the page, the
 * network tab, or a screenshot.
 */
export function VaultCallBar() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const dial = async () => {
    const c = code.trim().toUpperCase();
    if (!c || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/vault/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c }),
      });
      const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (j?.ok) {
        setMsg({ kind: "ok", text: `بنرنّ على تحويلتك — ردّ وهتتوصّل بـ ${c}` });
        setCode("");
      } else {
        setMsg({ kind: "err", text: j?.error === "unknown code" ? "الكود دا مش موجود" : j?.error || "الاتصال ما نجحش" });
      }
    } catch {
      setMsg({ kind: "err", text: "تعذّر الوصول للسيستم" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
      <span className="text-xs font-black text-slate-600">اتصال بالكود</span>
      <input
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void dial(); }}
        placeholder="QN-4K7M-P2XQ"
        dir="ltr"
        className="w-48 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-center text-xs font-black tracking-wider text-slate-700 outline-none focus:border-emerald-400"
      />
      <button
        type="button"
        onClick={() => void dial()}
        disabled={busy || !code.trim()}
        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-black text-white transition hover:bg-emerald-700 disabled:opacity-40"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Phone className="h-3.5 w-3.5" />}
        اتصل
      </button>
      {msg && (
        <span className={`text-xs font-bold ${msg.kind === "ok" ? "text-emerald-700" : "text-rose-600"}`}>
          {msg.text}
        </span>
      )}
    </div>
  );
}
