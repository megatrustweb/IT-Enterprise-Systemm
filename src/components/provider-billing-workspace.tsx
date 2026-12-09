"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { verifyAdminGate } from "@/lib/admin-gate";
import {
  ArrowLeft,
  CalendarClock,
  CloudUpload,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  ReceiptText,
  Save,
  Trash2,
  Wallet,
} from "lucide-react";
import type { CoreBillingProvider } from "@/lib/core-billing-providers";
import {
  deleteProviderBillingInvoice,
  emptyProviderProfile,
  fetchProviderBillingInvoices,
  fetchProviderBillingProfile,
  formatBillingMoney,
  type ProviderBillingInvoice,
  type ProviderBillingProfile,
  uploadProviderBillingInvoice,
  upsertProviderBillingProfile,
} from "@/lib/provider-billing";
import { useLanguage } from "@/context/LanguageContext";

type ProviderBillingWorkspaceProps = {
  provider: CoreBillingProvider;
  /** Compact mode for embedding under an existing page (e.g. Vodafone) */
  embed?: boolean;
  showProfileEditor?: boolean;
};


export function ProviderBillingWorkspace({
  provider,
  embed = false,
  showProfileEditor = true,
}: ProviderBillingWorkspaceProps) {
  const { language } = useLanguage();
  const isArabic = language === "ar";
  const [profile, setProfile] = useState<ProviderBillingProfile>(
    emptyProviderProfile(provider),
  );
  const [invoices, setInvoices] = useState<ProviderBillingInvoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageType, setMessageType] = useState<"success" | "error">("success");
  const [invoiceForm, setInvoiceForm] = useState({
    title: "",
    invoice_date: new Date().toISOString().slice(0, 10),
    renewal_date: "",
    amount: "",
    currency: provider.currency,
    notes: "",
  });
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const totalsByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of invoices) {
      map.set(row.currency, (map.get(row.currency) || 0) + Number(row.amount || 0));
    }
    return Array.from(map.entries());
  }, [invoices]);

  const showMessage = (type: "success" | "error", text: string) => {
    setMessageType(type);
    setMessage(text);
  };

  const loadData = async () => {
    setIsLoading(true);
    const [profileResult, invoicesResult] = await Promise.all([
      fetchProviderBillingProfile(provider.id),
      fetchProviderBillingInvoices(provider.id),
    ]);

    if (profileResult.error || invoicesResult.error) {
      const err =
        profileResult.error?.message ||
        invoicesResult.error?.message ||
        "Unknown error";
      showMessage(
        "error",
        isArabic
          ? `تعذر التحميل. شغّل supabase/provider_billing.sql وأنشئ bucket التخزين — ${err}`
          : `Load failed. Run supabase/provider_billing.sql and create the storage bucket — ${err}`,
      );
    } else {
      setMessage(null);
    }

    if (profileResult.profile) {
      setProfile({
        ...emptyProviderProfile(provider),
        ...profileResult.profile,
        renewal_date: profileResult.profile.renewal_date || "",
        account_email: profileResult.profile.account_email || "",
        plan_name: profileResult.profile.plan_name || "",
        notes: profileResult.profile.notes || "",
      });
    } else {
      setProfile(emptyProviderProfile(provider));
    }

    setInvoices(invoicesResult.invoices);
    setIsLoading(false);
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider.id]);

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setIsSavingProfile(true);
    const { error } = await upsertProviderBillingProfile({
      ...profile,
      provider_id: provider.id,
      provider_name: provider.name,
    });
    setIsSavingProfile(false);

    if (error) {
      showMessage(
        "error",
        isArabic
          ? `تعذر حفظ الاشتراك: ${error.message}`
          : `Unable to save subscription: ${error.message}`,
      );
      return;
    }

    showMessage(
      "success",
      isArabic ? "تم حفظ بيانات الاشتراك والتجديد." : "Subscription & renewal saved.",
    );
  };

  const handleUploadInvoice = async (event: FormEvent) => {
    event.preventDefault();
    if (!invoiceFile) {
      showMessage(
        "error",
        isArabic ? "اختر ملف PDF للفاتورة أولاً." : "Choose a PDF invoice first.",
      );
      return;
    }

    if (invoiceFile.type !== "application/pdf" && !invoiceFile.name.toLowerCase().endsWith(".pdf")) {
      showMessage(
        "error",
        isArabic ? "يُسمح بملفات PDF فقط." : "Only PDF files are allowed.",
      );
      return;
    }

    setIsUploading(true);
    const { invoice, error } = await uploadProviderBillingInvoice({
      provider,
      title: invoiceForm.title,
      invoiceDate: invoiceForm.invoice_date,
      renewalDate: invoiceForm.renewal_date,
      amount: Number(invoiceForm.amount || 0),
      currency: invoiceForm.currency,
      notes: invoiceForm.notes,
      file: invoiceFile,
    });
    setIsUploading(false);

    if (error || !invoice) {
      showMessage(
        "error",
        isArabic
          ? `فشل رفع الفاتورة: ${error?.message || "خطأ غير معروف"}. تأكد من bucket: provider-billing-invoices`
          : `Invoice upload failed: ${error?.message || "Unknown error"}. Check bucket: provider-billing-invoices`,
      );
      return;
    }

    setInvoices((prev) => [invoice, ...prev]);
    setInvoiceFile(null);
    setInvoiceForm((prev) => ({
      ...prev,
      title: "",
      amount: "",
      notes: "",
    }));
    showMessage(
      "success",
      isArabic ? "تم رفع الفاتورة وإضافتها للجدول." : "Invoice uploaded and added to the table.",
    );
  };

  const handleDeleteInvoice = async (invoice: ProviderBillingInvoice) => {
    const password = window.prompt(
      isArabic
        ? "أدخل باسورد الأدمن لحذف الفاتورة"
        : "Enter admin password to delete this invoice",
    );
    if (!(await verifyAdminGate(password))) {
      showMessage(
        "error",
        isArabic ? "باسورد الأدمن غير صحيح." : "Invalid admin password.",
      );
      return;
    }

    const { error } = await deleteProviderBillingInvoice(invoice);
    if (error) {
      showMessage(
        "error",
        isArabic ? `تعذر الحذف: ${error.message}` : `Delete failed: ${error.message}`,
      );
      return;
    }

    setInvoices((prev) => prev.filter((row) => row.id !== invoice.id));
    showMessage(
      "success",
      isArabic ? "تم حذف الفاتورة." : "Invoice deleted.",
    );
  };

  const shellClass = embed
    ? "rounded-3xl border border-cyan-300/20 bg-slate-950/50 p-5 sm:p-6"
    : "mx-auto w-full max-w-6xl space-y-6";

  return (
    <div className={shellClass} dir={isArabic ? "rtl" : "ltr"}>
      {!embed && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard/invoices"
            className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-100"
          >
            <ArrowLeft className="h-4 w-4" />
            {isArabic ? "رجوع لـ Core Billing" : "Back to Core Billing"}
          </Link>
          <span className="rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
            {provider.abbreviation} · {provider.name}
          </span>
        </div>
      )}

      {!embed && (
        <header className="rounded-3xl border border-white/10 bg-gradient-to-br from-cyan-500/10 via-slate-950/80 to-emerald-500/10 p-6 sm:p-8">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
            <ReceiptText className="h-3.5 w-3.5" />
            {isArabic ? "مساحة فواتير المزود" : "Provider Billing Workspace"}
          </p>
          <h1 className="text-3xl font-black text-white sm:text-4xl">
            {isArabic ? provider.name_ar : provider.name}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
            {isArabic
              ? "سجّل الاشتراك وموعد التجديد، ارفع فواتير PDF، وتابع كل فاتورة وإجمالي التكاليف في جدول حي محفوظ على Supabase."
              : "Save subscription & renewal, upload PDF invoices, and track every invoice amount plus totals in a live Supabase-backed table."}
          </p>
        </header>
      )}

      {embed && (
        <div className="mb-5">
          <h2 className="text-xl font-black text-white">
            {isArabic ? "أرشيف فواتير PDF + جدول التكاليف" : "PDF Invoice Archive + Cost Table"}
          </h2>
          <p className="mt-2 text-sm text-slate-400">
            {isArabic
              ? "ارفع فواتير فودافون PDF هنا. كل فاتورة تُضاف للجدول مع المبلغ والإجمالي."
              : "Upload Vodafone PDF invoices here. Each file is added to the cost table with amount and running total."}
          </p>
        </div>
      )}

      {message && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm ${
            messageType === "success"
              ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-100"
              : "border-rose-300/30 bg-rose-500/10 text-rose-100"
          }`}
        >
          {message}
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          {isArabic ? "جاري التحميل..." : "Loading..."}
        </div>
      ) : (
        <>
          {showProfileEditor && (
            <form
              onSubmit={handleSaveProfile}
              className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 sm:p-6"
            >
              <div className="mb-4 flex items-center gap-2 text-cyan-100">
                <CalendarClock className="h-5 w-5" />
                <h2 className="text-lg font-bold">
                  {isArabic ? "بيانات الاشتراك والتجديد" : "Subscription & Renewal"}
                </h2>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="text-sm text-slate-300">
                  {isArabic ? "إيميل الحساب" : "Account email"}
                  <input
                    value={profile.account_email || ""}
                    onChange={(event) =>
                      setProfile((prev) => ({ ...prev, account_email: event.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                    placeholder="billing@company.com"
                  />
                </label>
                <label className="text-sm text-slate-300">
                  {isArabic ? "اسم الخطة / الباقة" : "Plan / package"}
                  <input
                    value={profile.plan_name || ""}
                    onChange={(event) =>
                      setProfile((prev) => ({ ...prev, plan_name: event.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                    placeholder={isArabic ? "مثال: Pro Monthly" : "e.g. Pro Monthly"}
                  />
                </label>
                <label className="text-sm text-slate-300">
                  {isArabic ? "دورة الفوترة" : "Billing cycle"}
                  <select
                    value={profile.billing_cycle}
                    onChange={(event) =>
                      setProfile((prev) => ({
                        ...prev,
                        billing_cycle: event.target.value as ProviderBillingProfile["billing_cycle"],
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  >
                    <option value="monthly">{isArabic ? "شهري" : "Monthly"}</option>
                    <option value="yearly">{isArabic ? "سنوي" : "Yearly"}</option>
                    <option value="custom">{isArabic ? "مخصص" : "Custom"}</option>
                  </select>
                </label>
                <label className="text-sm text-slate-300">
                  {isArabic ? "موعد التجديد" : "Renewal date"}
                  <input
                    type="date"
                    value={profile.renewal_date || ""}
                    onChange={(event) =>
                      setProfile((prev) => ({ ...prev, renewal_date: event.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  />
                </label>
                <label className="text-sm text-slate-300">
                  {isArabic ? "مبلغ الاشتراك" : "Subscription amount"}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={profile.amount}
                    onChange={(event) =>
                      setProfile((prev) => ({
                        ...prev,
                        amount: Number(event.target.value || 0),
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  />
                </label>
                <label className="text-sm text-slate-300">
                  {isArabic ? "العملة" : "Currency"}
                  <select
                    value={profile.currency}
                    onChange={(event) =>
                      setProfile((prev) => ({
                        ...prev,
                        currency: event.target.value as ProviderBillingProfile["currency"],
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  >
                    <option value="USD">USD</option>
                    <option value="EGP">EGP</option>
                    <option value="EUR">EUR</option>
                    <option value="SAR">SAR</option>
                  </select>
                </label>
                <label className="text-sm text-slate-300 md:col-span-2">
                  {isArabic ? "ملاحظات" : "Notes"}
                  <textarea
                    value={profile.notes || ""}
                    onChange={(event) =>
                      setProfile((prev) => ({ ...prev, notes: event.target.value }))
                    }
                    rows={3}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={isSavingProfile}
                className="mt-5 inline-flex items-center gap-2 rounded-2xl border border-cyan-300/35 bg-cyan-500/15 px-5 py-2.5 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-500/25 disabled:opacity-60"
              >
                {isSavingProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {isArabic ? "حفظ الاشتراك" : "Save subscription"}
              </button>
            </form>
          )}

          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="mb-1 flex items-center gap-2 text-emerald-100">
                  <Wallet className="h-5 w-5" />
                  <h2 className="text-lg font-bold">
                    {isArabic ? "جدول تكاليف الفواتير" : "Invoice Cost Table"}
                  </h2>
                </div>
                <p className="text-sm text-slate-400">
                  {isArabic
                    ? `${invoices.length} فاتورة محفوظة`
                    : `${invoices.length} saved invoices`}
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 px-4 py-3 text-right">
                <p className="text-xs text-emerald-200/80">
                  {isArabic ? "إجمالي الفواتير" : "Invoices total"}
                </p>
                <p className="mt-1 text-xl font-black text-emerald-50">
                  {totalsByCurrency.length === 0
                    ? formatBillingMoney(0, provider.currency)
                    : totalsByCurrency
                        .map(([currency, amount]) =>
                          formatBillingMoney(
                            amount,
                            currency as ProviderBillingInvoice["currency"],
                          ),
                        )
                        .join(" · ")}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-white/10">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-950/80 text-slate-400">
                  <tr>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "العنوان" : "Title"}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "تاريخ الفاتورة" : "Invoice date"}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "التجديد" : "Renewal"}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "المبلغ" : "Amount"}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "الملف" : "File"}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {isArabic ? "إجراء" : "Action"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                        {isArabic
                          ? "لا توجد فواتير بعد. ارفع أول PDF بالأسفل."
                          : "No invoices yet. Upload the first PDF below."}
                      </td>
                    </tr>
                  ) : (
                    invoices.map((invoice) => (
                      <tr key={invoice.id} className="border-t border-white/5 bg-slate-950/40">
                        <td className="px-3 py-3 text-slate-100">
                          {invoice.title || invoice.file_name}
                        </td>
                        <td className="px-3 py-3 text-slate-300">{invoice.invoice_date}</td>
                        <td className="px-3 py-3 text-slate-300">
                          {invoice.renewal_date || "—"}
                        </td>
                        <td className="px-3 py-3 font-semibold text-emerald-100">
                          {formatBillingMoney(invoice.amount, invoice.currency)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            <a
                              href={invoice.file_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-cyan-300/30 bg-cyan-500/10 px-2.5 py-1 text-xs text-cyan-100"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              {isArabic ? "عرض" : "View"}
                            </a>
                            <a
                              href={invoice.file_url}
                              download={invoice.file_name}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-100"
                            >
                              <Download className="h-3.5 w-3.5" />
                              {isArabic ? "تحميل" : "Download"}
                            </a>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => void handleDeleteInvoice(invoice)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-300/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {isArabic ? "حذف" : "Delete"}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <form
            onSubmit={handleUploadInvoice}
            className="rounded-3xl border border-dashed border-cyan-300/30 bg-cyan-500/5 p-5 sm:p-6"
          >
            <div className="mb-4 flex items-center gap-2 text-cyan-100">
              <CloudUpload className="h-5 w-5" />
              <h2 className="text-lg font-bold">
                {isArabic ? "رفع فاتورة PDF جديدة" : "Upload new PDF invoice"}
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-slate-300">
                {isArabic ? "عنوان الفاتورة" : "Invoice title"}
                <input
                  value={invoiceForm.title}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({ ...prev, title: event.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                  placeholder={isArabic ? "فاتورة مارس 2026" : "March 2026 invoice"}
                />
              </label>
              <label className="text-sm text-slate-300">
                {isArabic ? "تاريخ الفاتورة" : "Invoice date"}
                <input
                  type="date"
                  required
                  value={invoiceForm.invoice_date}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({
                      ...prev,
                      invoice_date: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                />
              </label>
              <label className="text-sm text-slate-300">
                {isArabic ? "موعد التجديد المرتبط" : "Related renewal date"}
                <input
                  type="date"
                  value={invoiceForm.renewal_date}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({
                      ...prev,
                      renewal_date: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                />
              </label>
              <label className="text-sm text-slate-300">
                {isArabic ? "مبلغ الفاتورة" : "Invoice amount"}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={invoiceForm.amount}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({ ...prev, amount: event.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                />
              </label>
              <label className="text-sm text-slate-300">
                {isArabic ? "العملة" : "Currency"}
                <select
                  value={invoiceForm.currency}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({
                      ...prev,
                      currency: event.target.value as ProviderBillingInvoice["currency"],
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                >
                  <option value="USD">USD</option>
                  <option value="EGP">EGP</option>
                  <option value="EUR">EUR</option>
                  <option value="SAR">SAR</option>
                </select>
              </label>
              <label className="text-sm text-slate-300">
                {isArabic ? "ملف PDF" : "PDF file"}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(event) => setInvoiceFile(event.target.files?.[0] ?? null)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-slate-200 file:me-3 file:rounded-lg file:border-0 file:bg-cyan-500/20 file:px-3 file:py-1.5 file:text-cyan-100"
                />
              </label>
              <label className="text-sm text-slate-300 md:col-span-2">
                {isArabic ? "ملاحظات الفاتورة" : "Invoice notes"}
                <textarea
                  value={invoiceForm.notes}
                  onChange={(event) =>
                    setInvoiceForm((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  rows={2}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-white outline-none focus:border-cyan-300/50"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={isUploading}
                className="inline-flex items-center gap-2 rounded-2xl border border-cyan-300/40 bg-cyan-500/20 px-5 py-2.5 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-500/30 disabled:opacity-60"
              >
                {isUploading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                {isArabic ? "رفع وإضافة للجدول" : "Upload & add to table"}
              </button>
              {invoiceFile && (
                <span className="text-xs text-slate-400">
                  {invoiceFile.name} · {(invoiceFile.size / 1024).toFixed(0)} KB
                </span>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
