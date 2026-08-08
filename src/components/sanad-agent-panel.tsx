"use client";

import { useCallback, useState } from "react";
import { HeartHandshake, Loader2, CheckCircle2, Building2, User, FileAudio, PhoneCall } from "lucide-react";
import { SanadRecordings } from "@/components/sanad-recordings";

/**
 * Wraps the Sanad agent's call workspace in a tab bar so the extra charity tools
 * (record a donation, my recordings, my Odoo leads) sit NEXT TO the call/WhatsApp
 * workspace instead of stacking below it (which made the page very long).
 *
 * The workspace tab stays MOUNTED (just hidden) when another tab is active, so an
 * in-progress call never loses its state. The heavier panels (recordings, Odoo
 * iframe) are mounted lazily on first open, then kept alive.
 */
type Tab = "work" | "donate" | "rec";

export function SanadAgentTabs({ children }: { children: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>("work");
  const [seen, setSeen] = useState<Set<Tab>>(new Set(["work"]));

  const open = (t: Tab) => { setTab(t); setSeen((s) => (s.has(t) ? s : new Set(s).add(t))); };

  const tabs: Array<{ key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: "work", label: "الاتصال والواتساب", icon: PhoneCall },
    { key: "donate", label: "تسجيل تبرع", icon: HeartHandshake },
    { key: "rec", label: "تسجيلاتي", icon: FileAudio },
  ];

  return (
    <div dir="rtl">
      {/* Tab bar */}
      <div className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-3 py-2 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-1">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button key={key} onClick={() => open(key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-black transition ${
                tab === key ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Workspace stays mounted so an active call is never lost. */}
      <div className={tab === "work" ? "" : "hidden"}>{children}</div>

      {seen.has("donate") && (
        <div className={tab === "donate" ? "" : "hidden"}>
          <div className="mx-auto max-w-3xl px-3 py-6"><DonationForm /></div>
        </div>
      )}
      {seen.has("rec") && (
        <div className={tab === "rec" ? "" : "hidden"}>
          <div className="mx-auto max-w-4xl px-3 py-6">
            <h3 className="mb-2 flex items-center gap-2 text-lg font-black text-slate-800">
              <FileAudio className="h-5 w-5 text-emerald-600" /> تسجيلات مكالماتي
            </h3>
            <SanadRecordings />
          </div>
        </div>
      )}
    </div>
  );
}

const DTYPES: Array<[string, string]> = [
  ["general", "تبرع عام"], ["zakat", "زكاة"], ["sadaqa", "صدقة"], ["case", "حالة / مشروع"],
];
const METHODS: Array<[string, string]> = [
  ["cash", "نقدي"], ["instapay", "انستاباي"], ["vcash", "فودافون كاش"], ["fawry", "فوري"], ["bank", "تحويل بنكي"],
];

function DonationForm() {
  const [isCompany, setIsCompany] = useState(false);
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [donorName, setDonorName] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [address, setAddress] = useState("");
  const [dtype, setDtype] = useState("general");
  const [caseName, setCaseName] = useState("");
  const [method, setMethod] = useState("cash");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ receiptNo?: string; error?: string } | null>(null);

  const reset = () => {
    setAmount(""); setPhone(""); setDonorName(""); setIdNumber(""); setAddress("");
    setDtype("general"); setCaseName(""); setMethod("cash"); setIsCompany(false);
  };

  const submit = useCallback(async () => {
    if (!amount || Number(amount) <= 0) { setResult({ error: "اكتب مبلغ صحيح" }); return; }
    setSaving(true); setResult(null);
    try {
      const res = await fetch("/api/sanad/donation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Number(amount), phone, donorName, isCompany, idNumber, address, dtype, caseName, method, status: "collected" }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || "فشل التسجيل");
      setResult({ receiptNo: j.receiptNo });
      reset();
    } catch (e) {
      setResult({ error: e instanceof Error ? e.message : "فشل" });
    } finally { setSaving(false); }
  }, [amount, phone, donorName, isCompany, idNumber, address, dtype, caseName, method]);

  const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-400 focus:outline-none";

  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm">
      <h3 className="mb-4 flex items-center gap-2 text-lg font-black text-emerald-800">
        <HeartHandshake className="h-5 w-5" /> تسجيل تبرع
      </h3>
      <div className="space-y-3">
        <div className="inline-flex rounded-xl border border-emerald-200 bg-white p-1">
          <button onClick={() => setIsCompany(false)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${!isCompany ? "bg-emerald-600 text-white" : "text-slate-600"}`}>
            <User className="h-4 w-4" /> فرد
          </button>
          <button onClick={() => setIsCompany(true)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${isCompany ? "bg-emerald-600 text-white" : "text-slate-600"}`}>
            <Building2 className="h-4 w-4" /> مؤسسة
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input className={field} placeholder="المبلغ (ج.م) *" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
          <input className={field} placeholder="رقم الموبايل (لربط الليد)" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className={field} placeholder={isCompany ? "اسم المؤسسة" : "اسم المتبرع"} value={donorName} onChange={(e) => setDonorName(e.target.value)} />
          <input className={field} placeholder={isCompany ? "السجل التجاري" : "الرقم القومي"} value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
          <input className={`${field} sm:col-span-2`} placeholder="العنوان" value={address} onChange={(e) => setAddress(e.target.value)} />
          <select className={field} value={dtype} onChange={(e) => setDtype(e.target.value)}>
            {DTYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className={field} value={method} onChange={(e) => setMethod(e.target.value)}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {dtype === "case" && (
            <input className={`${field} sm:col-span-2`} placeholder="اسم الحالة / المشروع" value={caseName} onChange={(e) => setCaseName(e.target.value)} />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => void submit()} disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-60">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <HeartHandshake className="h-4 w-4" />}
            تسجيل التبرع
          </button>
          {result?.receiptNo && (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm font-black text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-4 w-4" /> تم — إيصال رقم {result.receiptNo}
            </span>
          )}
          {result?.error && <span className="text-sm font-bold text-rose-600">{result.error}</span>}
        </div>
      </div>
    </div>
  );
}
