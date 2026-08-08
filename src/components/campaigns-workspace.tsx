"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  Calculator,
  Eye,
  Loader2,
  Megaphone,
  RefreshCw,
  Send,
  Sparkles,
  Users2,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

// Campaigns run on the official product numbers only (KSA). Sanad (charity) is excluded.
type Brand = "birdie" | "melsya";

type Campaign = {
  id: string;
  name: string;
  brand: string | null;
  status: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  created_at?: string;
};

const brandLabel: Record<string, string> = { birdie: "🇸🇦 Birdie", melsya: "🇸🇦 Melsya", sanad: "🇪🇬 Sanad", uae: "🇦🇪 UAE" };

type Estimate = {
  total: number; newCount: number; existingCount: number;
  rateUsd: number; market: string; costUsd: number; costEgp: number; costSar: number;
};

export function CampaignsWorkspace() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [name, setName] = useState("");
  const [brand, setBrand] = useState<Brand>("birdie");
  const [strategy, setStrategy] = useState<"session_first" | "template_all">("session_first");
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [template, setTemplate] = useState("{مرحباً|أهلاً|السلام عليكم} {{name}} 👋 {معاك|بكلمك من} فريق المبيعات.");
  const [recipientsText, setRecipientsText] = useState("");
  const [preview, setPreview] = useState<{ totalVariations: number; samples: string[] } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [result, setResult] = useState<{ accepted: number; skipped: number } | null>(null);
  const [error, setError] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);

  // Official template mode — business-initiated, can reach brand-new numbers.
  const [sendMode, setSendMode] = useState<"text" | "template">("text");
  const [templates, setTemplates] = useState<
    Array<{ name: string; language: string; varCount: number; bodyText: string; category: string }>
  >([]);
  const [templateName, setTemplateName] = useState("");
  const [templateLang, setTemplateLang] = useState("ar");
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const res = await fetch("/api/whatsapp/cloud/templates");
      const json = await res.json();
      if (json.ok) setTemplates(json.templates || []);
    } catch {
      /* ignore */
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const selectedTemplate = templates.find((x) => `${x.name}::${x.language}` === `${templateName}::${templateLang}`);

  const recipientCount = recipientsText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean).length;

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/whatsapp/campaign");
      const json = await res.json();
      if (json.ok) setCampaigns(json.campaigns || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCampaigns();
    const timer = window.setInterval(loadCampaigns, 15000);
    return () => window.clearInterval(timer);
  }, [loadCampaigns]);

  // Live cost estimate at Meta's per-market rate (debounced) whenever the audience,
  // line, or strategy changes.
  useEffect(() => {
    const phones = recipientsText
      .split("\n")
      .map((l) => l.split(/[,\t]/)[0].trim())
      .filter(Boolean);
    if (!phones.length) {
      setEstimate(null);
      return;
    }
    const handle = window.setTimeout(() => {
      setEstimating(true);
      fetch("/api/whatsapp/campaign/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand, recipients: phones, strategy }),
      })
        .then((r) => r.json())
        .then((j) => { if (j.ok) setEstimate(j); })
        .catch(() => {})
        .finally(() => setEstimating(false));
    }, 600);
    return () => window.clearTimeout(handle);
  }, [recipientsText, brand, strategy]);

  async function doPreview() {
    setPreviewing(true);
    try {
      const res = await fetch("/api/whatsapp/campaign/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, variables: { name: isAr ? "أحمد" : "Ahmed" }, count: 4 }),
      });
      const json = await res.json();
      if (json.ok) setPreview({ totalVariations: json.totalVariations, samples: json.samples });
    } finally {
      setPreviewing(false);
    }
  }

  function parseRecipients() {
    return recipientsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [phone, ...rest] = line.split(/[,\t]/).map((s) => s.trim());
        const nm = rest.join(" ");
        return { phone, variables: nm ? { name: nm } : {} };
      });
  }

  async function launch() {
    setError("");
    setResult(null);
    if (!name.trim()) return setError(t("اكتب اسم الحملة", "Enter a campaign name"));
    if (sendMode === "template" && !templateName) return setError(t("اختر قالب معتمد", "Choose an approved template"));
    const recipients = parseRecipients();
    if (!recipients.length) return setError(t("أضف أرقام", "Add recipients"));

    setLaunching(true);
    try {
      const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase();
      const payload =
        sendMode === "template"
          ? { name: name.trim(), brand, createdBy: username, recipients, templateName, templateLang, strategy }
          : { name: name.trim(), brand, template, createdBy: username, recipients, strategy };
      const res = await fetch("/api/whatsapp/campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || t("فشل إنشاء الحملة", "Failed to create campaign"));
        return;
      }
      setResult({ accepted: json.accepted, skipped: json.skippedColdNumbers });
      setName("");
      setRecipientsText("");
      await loadCampaigns();
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-violet-200 bg-violet-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-violet-900">
          <Sparkles className="h-3.5 w-3.5" />
          CAMPAIGNS
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {t("حملات الواتساب", "WhatsApp Campaigns")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {t(
            "إرسال مجدول بحدود آمنة ضد البلوك — يفلتر الأرقام الباردة تلقائياً، ينوّع النصوص، ويمشي بتأخير عشوائي. الحملة تكمّل حتى لو قفلت الصفحة.",
            "Paced, anti-ban sending — auto-filters cold numbers, varies text, random delays. Keeps running even if you close the tab.",
          )}
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        {/* Create */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-black text-slate-900">
            <Megaphone className="h-5 w-5 text-violet-600" />
            {t("حملة جديدة", "New campaign")}
          </h2>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">{t("اسم الحملة", "Name")}</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">{t("الرقم/الخط", "Line")}</span>
                <select
                  value={brand}
                  onChange={(e) => setBrand(e.target.value as Brand)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                >
                  <option value="birdie">🇸🇦 Birdie</option>
                  <option value="melsya">🇸🇦 Melsya</option>
                </select>
              </label>
            </div>

            {/* Send mode: free-form text (opted-in only) vs official approved template */}
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setSendMode("text")}
                className={`flex-1 rounded-lg py-2 text-xs font-black transition ${sendMode === "text" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
              >
                {t("رسالة عادية", "Free text")}
              </button>
              <button
                type="button"
                onClick={() => { setSendMode("template"); if (!templates.length) void loadTemplates(); }}
                className={`flex-1 rounded-lg py-2 text-xs font-black transition ${sendMode === "template" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
              >
                {t("قالب رسمي معتمد", "Approved template")}
              </button>
            </div>

            {sendMode === "text" ? (
              <>
                <label className="block">
                  <span className="mb-1.5 flex items-center justify-between text-xs font-black uppercase tracking-wide text-slate-500">
                    {t("القالب (نوّع بـ {أهلاً|مرحباً} ومتغير {{name}})", "Template (spintax {a|b} + {{name}})")}
                    <button onClick={doPreview} disabled={previewing} className="inline-flex items-center gap-1 text-violet-600 hover:text-violet-800">
                      {previewing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
                      {t("معاينة", "Preview")}
                    </button>
                  </span>
                  <textarea
                    value={template}
                    onChange={(e) => setTemplate(e.target.value)}
                    rows={3}
                    dir="auto"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                  />
                </label>
                {preview && (
                  <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-3">
                    <p className="mb-2 text-xs font-bold text-violet-700">
                      {t(`عدد النسخ الممكنة: ${preview.totalVariations} — عيّنات:`, `${preview.totalVariations} variations — samples:`)}
                    </p>
                    <ul className="space-y-1">
                      {preview.samples.map((s, i) => (
                        <li key={i} dir="auto" className="rounded-lg bg-white px-2.5 py-1.5 text-xs text-slate-700">{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1.5 flex items-center justify-between text-xs font-black uppercase tracking-wide text-slate-500">
                    {t("القالب المعتمد", "Approved template")}
                    <button type="button" onClick={() => void loadTemplates()} className="inline-flex items-center gap-1 text-violet-600 hover:text-violet-800">
                      {loadingTemplates ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                      {t("تحديث", "Refresh")}
                    </button>
                  </span>
                  <select
                    value={`${templateName}::${templateLang}`}
                    onChange={(e) => { const [n, l] = e.target.value.split("::"); setTemplateName(n); setTemplateLang(l || "ar"); }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
                  >
                    <option value="::">{t("— اختر قالب —", "— choose a template —")}</option>
                    {templates.map((tpl) => (
                      <option key={`${tpl.name}::${tpl.language}`} value={`${tpl.name}::${tpl.language}`}>
                        {tpl.name} ({tpl.language}) · {tpl.category}
                      </option>
                    ))}
                  </select>
                </label>
                {!templates.length && !loadingTemplates && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                    {t("مفيش قوالب معتمدة — وصّل الواتساب الرسمي واعتمد قالب من Meta الأول.", "No approved templates — connect the official API and approve a template in Meta first.")}
                  </p>
                )}
                {selectedTemplate && (
                  <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-3">
                    <p dir="auto" className="text-xs font-medium text-slate-700">{selectedTemplate.bodyText}</p>
                    <p className="mt-2 text-[11px] font-bold text-violet-700">
                      {t(`متغيرات القالب: ${selectedTemplate.varCount} — أول متغير بياخد الاسم من الأرقام.`, `${selectedTemplate.varCount} variable(s) — the first uses the recipient name.`)}
                    </p>
                  </div>
                )}
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                  {t("✅ القالب المعتمد ينفع لأرقام جديدة (مش بيتفلتر) — الطريقة الرسمية الآمنة.", "✅ Approved templates can reach brand-new numbers (no cold filter) — the official, safe way.")}
                </p>
              </div>
            )}

            <label className="block">
              <span className="mb-1.5 flex items-center justify-between text-xs font-black uppercase tracking-wide text-slate-500">
                {t("الأرقام (رقم في كل سطر · اختياري: رقم,الاسم)", "Recipients (one per line · optional: phone,name)")}
                <span className="text-slate-400">{recipientCount}</span>
              </span>
              <textarea
                value={recipientsText}
                onChange={(e) => setRecipientsText(e.target.value)}
                rows={6}
                dir="ltr"
                placeholder={"201000000000,أحمد\n201111111111"}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-sm text-slate-800 outline-none focus:border-violet-300 focus:bg-white"
              />
            </label>

            {/* Strategy */}
            <div>
              <span className="mb-1.5 block text-xs font-black uppercase tracking-wide text-slate-500">{t("استراتيجية الإرسال", "Sending strategy")}</span>
              <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setStrategy("session_first")}
                  className={`flex-1 rounded-lg px-2 py-2 text-[11px] font-black transition ${strategy === "session_first" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
                >
                  {t("الأرخص — القدامى مجانًا", "Cheapest — warm free")}
                </button>
                <button
                  type="button"
                  onClick={() => setStrategy("template_all")}
                  className={`flex-1 rounded-lg px-2 py-2 text-[11px] font-black transition ${strategy === "template_all" ? "bg-white text-violet-700 shadow-sm" : "text-slate-500"}`}
                >
                  {t("قالب للكل — أوسع وصول", "Template all — max reach")}
                </button>
              </div>
            </div>

            {/* Live cost estimate (Meta rate for today) */}
            <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-violet-700">
                  <Calculator className="h-4 w-4" />{t("تكلفة الحملة التقديرية", "Estimated campaign cost")}
                </span>
                {estimating && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-500" />}
              </div>
              {estimate ? (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white p-2 shadow-sm">
                      <p className="text-lg font-black text-slate-900">${estimate.costUsd.toLocaleString()}</p>
                      <p className="text-[10px] font-bold text-slate-400">USD</p>
                    </div>
                    <div className="rounded-xl bg-white p-2 shadow-sm">
                      <p className="text-lg font-black text-slate-900">{estimate.costEgp.toLocaleString()}</p>
                      <p className="text-[10px] font-bold text-slate-400">{t("ج.م", "EGP")}</p>
                    </div>
                    <div className="rounded-xl bg-white p-2 shadow-sm">
                      <p className="text-lg font-black text-slate-900">{estimate.costSar.toLocaleString()}</p>
                      <p className="text-[10px] font-bold text-slate-400">{t("ر.س", "SAR")}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold">
                    <span className="text-slate-600">{t("الإجمالي", "Total")}: {estimate.total}</span>
                    <span className="text-emerald-600">{t("قدامى (مجاني)", "Warm (free)")}: {estimate.existingCount}</span>
                    <span className="text-violet-600">{t("جدد (مدفوع)", "New (billed)")}: {estimate.newCount}</span>
                    <span className="ms-auto text-slate-400">{t(`سعر ميتا/رسالة: $${estimate.rateUsd} (${estimate.market})`, `Meta/msg: $${estimate.rateUsd} (${estimate.market})`)}</span>
                  </div>
                </>
              ) : (
                <p className="text-xs font-semibold text-slate-400">{t("أضف أرقام لحساب التكلفة تلقائيًا قبل الإطلاق.", "Add recipients to auto-calculate the cost before launch.")}</p>
              )}
              <p className="mt-2 text-[10px] font-medium text-slate-400">
                {t("سعر الصرف يتحدّث يوميًا. القدامى (راسلوك خلال ٢٤ ساعة) رسالتهم مجانية على ميتا؛ الجدد بتكلفة قالب تسويقي.", "FX updates daily. Warm recipients (messaged you within 24h) are free on Meta; new numbers cost a marketing template.")}
              </p>
            </div>

            {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
            {result && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-bold text-emerald-800">
                <p className="flex items-center gap-2"><BadgeCheck className="h-4 w-4" />{t(`اتقبلت ${result.accepted} — اتفلتر ${result.skipped} رقم بارد`, `${result.accepted} accepted — ${result.skipped} cold skipped`)}</p>
              </div>
            )}

            <button
              onClick={launch}
              disabled={launching}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 text-sm font-black text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {t("إطلاق الحملة", "Launch campaign")}
            </button>
            <p className="text-xs font-medium text-slate-400">
              {t("الأرقام اللي مكلمتناش هتتفلتر تلقائياً (حماية من البلوك). الإرسال بيمشي بالتدريج.", "Cold numbers are auto-filtered. Sending is paced automatically.")}
            </p>
          </div>
        </section>

        {/* List */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-black text-slate-900">
              <Users2 className="h-5 w-5 text-violet-600" />
              {t("الحملات", "Campaigns")}
            </h2>
            <button onClick={loadCampaigns} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {campaigns.length === 0 ? (
            <p className="py-10 text-center text-sm font-semibold text-slate-400">{t("لا توجد حملات بعد", "No campaigns yet")}</p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => {
                const done = c.sent + c.failed + c.skipped;
                const pct = c.total ? Math.round((done / c.total) * 100) : 100;
                return (
                  <div key={c.id} className="rounded-xl border border-slate-100 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-black text-slate-800">{c.name}</p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === "running" ? "bg-amber-50 text-amber-700" : c.status === "done" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {c.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-semibold text-slate-400">{brandLabel[c.brand || ""] || c.brand}</p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="mt-1.5 flex gap-3 text-[11px] font-bold">
                      <span className="text-emerald-600">✓ {c.sent}</span>
                      <span className="text-slate-400">⏳ {Math.max(0, c.total - done)}</span>
                      {c.failed > 0 && <span className="text-rose-500">✕ {c.failed}</span>}
                      {c.skipped > 0 && <span className="text-amber-500">⤳ {c.skipped}</span>}
                      <span className="ms-auto text-slate-400">{done}/{c.total}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
