"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Signal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Country = "EG" | "SA" | "AE";
type Brand = "sanad" | "birdie" | "melsya" | "uae";

type NumberInfo = {
  ok: boolean;
  display_phone_number: string | null;
  verified_name: string | null;
  quality_rating: string | null;
  code_verification_status: string | null;
  error?: string;
} | null;

type CloudNumber = {
  key: string;
  phone_number_id: string;
  waba_id: string;
  display_number: string;
  country: Country;
  brand: Brand;
  label: string;
  active: boolean;
  /**
   * A token belonging to THIS number's Meta business. Left empty, the number
   * uses the shared WHATSAPP_CLOUD_ACCESS_TOKEN — which only works for numbers
   * in the same business as that token. A number in another business answers
   * "missing permissions" to it: sending fails and the card below shows a
   * connection error although the number is healthy.
   */
  access_token?: string;
  /** Server-reported: a token is stored for this number (the value never comes back). */
  has_token?: boolean;
  info?: NumberInfo;
};

const COUNTRIES: { value: Country; flag: string; ar: string; en: string; dial: string }[] = [
  { value: "SA", flag: "🇸🇦", ar: "السعودية", en: "Saudi", dial: "966" },
  { value: "EG", flag: "🇪🇬", ar: "مصر", en: "Egypt", dial: "20" },
  { value: "AE", flag: "🇦🇪", ar: "الإمارات", en: "UAE", dial: "971" },
];

const BRANDS: { value: Brand; ar: string; en: string }[] = [
  { value: "birdie", ar: "بيردي", en: "Birdie" },
  { value: "melsya", ar: "ميليسا", en: "Melsya" },
  { value: "sanad", ar: "سند", en: "Sanad" },
  { value: "uae", ar: "الإمارات", en: "UAE" },
];

const flagFor = (c: Country) => COUNTRIES.find((x) => x.value === c)?.flag || "🌐";
const emptyForm = (): CloudNumber => ({
  key: "",
  phone_number_id: "",
  waba_id: "",
  display_number: "",
  country: "SA",
  brand: "birdie",
  label: "",
  active: true,
  access_token: "",
});

export function WhatsAppNumbersManager() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [numbers, setNumbers] = useState<CloudNumber[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<CloudNumber | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  // Adding, stopping and removing a number are the owner's alone (the server says
  // which one the viewer is); Hoda and Dr. Nessren see the numbers and rename them.
  const [canManage, setCanManage] = useState(false);
  const [pageMsg, setPageMsg] = useState("");

  const errorOf = (json: { messageAr?: string; messageEn?: string; error?: string } | null, fallbackAr: string, fallbackEn: string) =>
    (isAr ? json?.messageAr : json?.messageEn) || json?.error || t(fallbackAr, fallbackEn);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/whatsapp/cloud/numbers", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setNumbers(json.numbers || []);
        setConfigured(Boolean(json.configured));
        setCanManage(json.canManage === true);
      } else {
        setPageMsg(errorOf(json, "مش قادر أجيب الأرقام", "Could not load the numbers"));
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAr]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!form) return;
    if (canManage && !form.phone_number_id.trim()) {
      setMsg(t("Phone Number ID مطلوب", "Phone Number ID is required"));
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch("/api/whatsapp/cloud/numbers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A rename sends the name only; the server keeps every other field as stored.
        body: JSON.stringify(canManage ? form : { key: form.key, label: form.label }),
      });
      const json = await res.json();
      if (json.ok) {
        setForm(null);
        await load();
      } else {
        setMsg(errorOf(json, "فشل الحفظ", "Save failed"));
      }
    } catch {
      setMsg(t("خطأ في الحفظ", "Save error"));
    } finally {
      setSaving(false);
    }
  }

  async function remove(key: string) {
    if (!window.confirm(t("حذف الرقم من النظام؟ (مش بيمسحه من Meta)", "Remove this number from the system? (does not delete it from Meta)"))) return;
    const res = await fetch(`/api/whatsapp/cloud/numbers?key=${encodeURIComponent(key)}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
    });
    const json = await res.json().catch(() => null);
    await load();
    setPageMsg(json?.ok ? "" : errorOf(json, "الحذف ما تمّش", "The number was not removed"));
  }

  async function toggle(key: string, active: boolean) {
    const res = await fetch("/api/whatsapp/cloud/numbers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggleKey: key, active }),
    });
    const json = await res.json().catch(() => null);
    await load();
    setPageMsg(json?.ok ? "" : errorOf(json, "التغيير ما تمّش", "The change was not saved"));
  }

  const qualityChip = (q: string | null) => {
    const map: Record<string, { c: string; ar: string; en: string }> = {
      GREEN: { c: "bg-emerald-50 text-emerald-700", ar: "جودة عالية", en: "High quality" },
      YELLOW: { c: "bg-amber-50 text-amber-700", ar: "جودة متوسطة", en: "Medium quality" },
      RED: { c: "bg-rose-50 text-rose-700", ar: "جودة منخفضة ⚠️", en: "Low quality ⚠️" },
    };
    const m = map[String(q || "").toUpperCase()] || { c: "bg-slate-100 text-slate-500", ar: "غير معروف", en: "Unknown" };
    return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${m.c}`}><Signal className="h-3 w-3" />{t(m.ar, m.en)}</span>;
  };

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      {/* Header */}
      <section className="rounded-3xl border border-violet-200 bg-violet-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-violet-900">
          <Sparkles className="h-3.5 w-3.5" />
          WHATSAPP CLOUD API
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {t("أرقام الواتساب الرسمية", "Official WhatsApp Numbers")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {t(
            "أرقام رسمية مستضافة عند Meta — بدون QR وبدون فصل. أضف كل رقم بالـ Phone Number ID وربطه ببراند ودولة. الحالة بتتحدّث مباشرة من Meta.",
            "Official numbers hosted by Meta — no QR, no disconnects. Add each number by its Phone Number ID, mapped to a brand and country. Status is live from Meta.",
          )}
        </p>
      </section>

      {/* Config status */}
      {configured === false && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="text-sm font-black text-amber-900">{t("الاتصال بـ Meta لسه متظبطش", "Meta connection not configured yet")}</p>
            <p className="mt-1 text-xs font-semibold text-amber-800">
              {t(
                "محتاج تضيف WHATSAPP_CLOUD_ACCESS_TOKEN و APP_SECRET و VERIFY_TOKEN في إعدادات السيرفر، وتحوّل WHATSAPP_PROVIDER=cloud. تقدر تضيف الأرقام دلوقتي، والحالة الحيّة هتشتغل بعد التوصيل.",
                "Add WHATSAPP_CLOUD_ACCESS_TOKEN, APP_SECRET and VERIFY_TOKEN to the server, and set WHATSAPP_PROVIDER=cloud. You can add numbers now — live status appears once connected.",
              )}
            </p>
          </div>
        </div>
      )}
      {configured === true && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-bold text-emerald-800">
          <BadgeCheck className="h-4 w-4" />
          {t("متصل بـ Meta Cloud API", "Connected to Meta Cloud API")}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between">
        {canManage ? (
          <button
            onClick={() => { setForm(emptyForm()); setMsg(""); }}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-black text-white transition hover:bg-violet-700"
          >
            <Plus className="h-4 w-4" />{t("إضافة رقم", "Add number")}
          </button>
        ) : (
          <p className="text-xs font-bold text-slate-500">
            {t("تقدر تشوف الأرقام وتغيّر أساميها. الإضافة والإيقاف والحذف للأدمن بس.", "You can see the numbers and rename them. Adding, stopping and removing are for the admin only.")}
          </p>
        )}
        <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />{t("تحديث", "Refresh")}
        </button>
      </div>

      {pageMsg && <p className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-700">{pageMsg}</p>}

      {/* Rename form (Hoda / Dr. Nessren): the name only */}
      {form && !canManage && (
        <div className="rounded-2xl border border-violet-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.08)]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-black text-slate-900">{t("تغيير اسم الرقم", "Rename number")}</h2>
            <button onClick={() => setForm(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
          <Field label={t("الاسم/الوصف", "Label")}>
            <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={t("مثلاً: بيردي السعودية #1", "e.g. Birdie KSA #1")} className={inputCls} />
          </Field>
          {msg && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{msg}</p>}
          <div className="mt-4 flex gap-2">
            <button onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-black text-white transition hover:bg-violet-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}{t("حفظ", "Save")}
            </button>
            <button onClick={() => setForm(null)} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50">{t("إلغاء", "Cancel")}</button>
          </div>
        </div>
      )}

      {/* Add / edit form (owner) */}
      {form && canManage && (
        <div className="rounded-2xl border border-violet-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.08)]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-black text-slate-900">{form.key ? t("تعديل الرقم", "Edit number") : t("رقم جديد", "New number")}</h2>
            <button onClick={() => setForm(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("الاسم/الوصف", "Label")}>
              <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={t("مثلاً: بيردي السعودية #1", "e.g. Birdie KSA #1")} className={inputCls} />
            </Field>
            <Field label={t("الرقم للعرض (بمفتاح الدولة)", "Display number (with country code)")}>
              <input value={form.display_number} onChange={(e) => setForm({ ...form, display_number: e.target.value.replace(/[^\d+]/g, "") })} placeholder="9665xxxxxxxx" dir="ltr" className={`${inputCls} font-mono`} />
            </Field>
            <Field label={t("الدولة", "Country")}>
              <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value as Country })} className={inputCls}>
                {COUNTRIES.map((c) => <option key={c.value} value={c.value}>{c.flag} {t(c.ar, c.en)}</option>)}
              </select>
            </Field>
            <Field label={t("البراند (الخط)", "Brand (line)")}>
              <select value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value as Brand })} className={inputCls}>
                {BRANDS.map((b) => <option key={b.value} value={b.value}>{t(b.ar, b.en)}</option>)}
              </select>
            </Field>
            <Field label="Phone Number ID">
              <input value={form.phone_number_id} onChange={(e) => setForm({ ...form, phone_number_id: e.target.value.trim() })} placeholder="123456789012345" dir="ltr" className={`${inputCls} font-mono`} />
            </Field>
            <Field label="WhatsApp Business Account ID (WABA)">
              <input value={form.waba_id} onChange={(e) => setForm({ ...form, waba_id: e.target.value.trim() })} placeholder="098765432109876" dir="ltr" className={`${inputCls} font-mono`} />
            </Field>
            <Field label={t("توكن خاص بهذا الرقم (اختياري)", "Token for this number (optional)")}>
              <input
                type="password"
                value={form.access_token ?? ""}
                onChange={(e) => setForm({ ...form, access_token: e.target.value.trim() })}
                placeholder={t("اتركه فارغاً لاستخدام التوكن العام", "Leave empty to use the shared token")}
                dir="ltr"
                className={`${inputCls} font-mono`}
                autoComplete="off"
              />
              <span className="mt-1 block text-[10.5px] font-semibold leading-snug text-slate-400">
                {form.has_token
                  ? t(
                      "فيه توكن محفوظ بالفعل. اتركه فارغاً للإبقاء عليه، أو الصق واحداً جديداً ليحل محله.",
                      "A token is already saved. Leave empty to keep it, or paste a new one to replace it.",
                    )
                  : t(
                      "املأه فقط لو الرقم تحت حساب Meta Business مختلف عن باقي الأرقام.",
                      "Only needed when this number sits under a different Meta Business than the others.",
                    )}
              </span>
            </Field>
          </div>
          {msg && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{msg}</p>}
          <div className="mt-4 flex gap-2">
            <button onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-black text-white transition hover:bg-violet-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}{t("حفظ", "Save")}
            </button>
            <button onClick={() => setForm(null)} className="rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50">{t("إلغاء", "Cancel")}</button>
          </div>
        </div>
      )}

      {/* Numbers grid */}
      {loading && numbers.length === 0 ? (
        <div className="flex h-40 items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-violet-500" /></div>
      ) : numbers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 py-14 text-center">
          <p className="text-sm font-bold text-slate-500">{t("لا توجد أرقام بعد — اضغط \"إضافة رقم\"", "No numbers yet — click \"Add number\"")}</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {numbers.map((n) => (
            <div key={n.key} className={`flex flex-col rounded-2xl border bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)] ${n.active ? "border-slate-200" : "border-slate-200 opacity-60"}`}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{flagFor(n.country)}</span>
                  <div>
                    <p className="text-base font-black text-slate-900">{n.label || t(BRANDS.find((b) => b.value === n.brand)?.ar || n.brand, BRANDS.find((b) => b.value === n.brand)?.en || n.brand)}</p>
                    <p className="font-mono text-[12px] font-bold text-slate-500" dir="ltr">{n.display_number ? `+${n.display_number.replace(/^\+/, "")}` : n.info?.display_phone_number || "—"}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => { setForm({ ...n, access_token: "" }); setMsg(""); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-violet-600"><Pencil className="h-4 w-4" /></button>
                  {canManage && (
                    <button onClick={() => void remove(n.key)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-700">{t(BRANDS.find((b) => b.value === n.brand)?.ar || n.brand, BRANDS.find((b) => b.value === n.brand)?.en || n.brand)}</span>
                {n.info?.ok && qualityChip(n.info.quality_rating)}
                {n.info?.ok && n.info.verified_name && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600"><BadgeCheck className="h-3 w-3" />{n.info.verified_name}</span>
                )}
                {n.info && !n.info.ok && (
                  <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">{t("خطأ اتصال", "Connection error")}</span>
                )}
              </div>

              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-400" dir="ltr">ID: {n.phone_number_id}</p>

              <div className="mt-auto flex items-center justify-between pt-4">
                <span className={`text-xs font-bold ${n.active ? "text-emerald-600" : "text-slate-400"}`}>{n.active ? t("فعّال", "Active") : t("متوقف", "Inactive")}</span>
                {canManage && (
                  <button
                    onClick={() => void toggle(n.key, !n.active)}
                    className={`relative h-6 w-11 rounded-full transition ${n.active ? "bg-emerald-500" : "bg-slate-300"}`}
                    aria-label="toggle"
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${n.active ? "left-0.5" : "left-[22px]"}`} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-violet-300 focus:bg-white";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-black uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
