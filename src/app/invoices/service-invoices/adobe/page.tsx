"use client";

import Link from "next/link";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  DollarSign,
  ExternalLink,
  FileText,
  Layers3,
  Loader2,
  PackageCheck,
  Plus,
  ReceiptText,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { supabase } from "@/lib/supabase";

type AdobeAccount = {
  id: string;
  name: string;
  email: string;
  packageName: string;
};

type AdobeProgram = {
  id: string;
  name: string;
  category: string;
  accent: string;
  logoUrl: string;
};

type AdobeInvoice = {
  id: string;
  account_id: string;
  account_name: string;
  package_name: string;
  program_id: string;
  program_name: string;
  billing_cycle: "monthly" | "annual";
  paid_at: string;
  next_due_at: string;
  amount_usd: number;
  file_url: string | null;
  storage_path: string | null;
  created_at?: string;
};

const storageBucket = "adobe-invoices";

const adobeAccounts: AdobeAccount[] = [
  {
    id: "adobe-creative-cloud-01",
    name: "Adobe Account 01",
    email: "it.megatrust@gmail.com",
    packageName: "Adobe Creative Cloud",
  },
  {
    id: "adobe-creative-cloud-02",
    name: "Adobe Account 02",
    email: "design.megatrust@gmail.com",
    packageName: "Adobe Creative Cloud",
  },
];

const adobeLogoUrl = "/logos/adobe/adobe.svg";

const creativeCloudPrograms: AdobeProgram[] = [
  {
    id: "photoshop",
    name: "Photoshop",
    category: "Design & Retouching",
    accent: "from-blue-500/25",
    logoUrl: "/logos/adobe/photoshop.svg",
  },
  {
    id: "illustrator",
    name: "Illustrator",
    category: "Vector & Branding",
    accent: "from-orange-500/25",
    logoUrl: "/logos/adobe/illustrator.svg",
  },
  {
    id: "premiere-pro",
    name: "Premiere Pro",
    category: "Video Editing",
    accent: "from-violet-500/25",
    logoUrl: "/logos/adobe/premiere-pro.svg",
  },
  {
    id: "after-effects",
    name: "After Effects",
    category: "Motion Graphics",
    accent: "from-indigo-500/25",
    logoUrl: "/logos/adobe/after-effects.svg",
  },
  {
    id: "lightroom",
    name: "Lightroom",
    category: "Photo Workflow",
    accent: "from-cyan-500/25",
    logoUrl: "/logos/adobe/lightroom.svg",
  },
  {
    id: "acrobat-pro",
    name: "Acrobat Pro",
    category: "PDF & Documents",
    accent: "from-rose-500/25",
    logoUrl: "/logos/adobe/acrobat-pro.svg",
  },
  {
    id: "indesign",
    name: "InDesign",
    category: "Publishing",
    accent: "from-pink-500/25",
    logoUrl: "/logos/adobe/indesign.svg",
  },
  {
    id: "audition",
    name: "Audition",
    category: "Audio Production",
    accent: "from-emerald-500/25",
    logoUrl: "/logos/adobe/audition.svg",
  },
];

function formatCurrency(value: number, currency: "USD" | "EGP") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "USD" ? 2 : 0,
  }).format(value);
}

function getMonthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function isSameMonth(dateString: string, monthValue: string) {
  if (!dateString) return false;
  return dateString.slice(0, 7) === monthValue;
}

export default function AdobeInvoicesPage() {
  const now = new Date();
  const [selectedAccountId, setSelectedAccountId] = useState(adobeAccounts[0].id);
  const [selectedMonth, setSelectedMonth] = useState(getMonthValue(now));
  const [selectedProgram, setSelectedProgram] = useState<AdobeProgram | null>(null);
  const [invoices, setInvoices] = useState<AdobeInvoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [usdEgpRate, setUsdEgpRate] = useState(50.5);
  const [rateStatus, setRateStatus] = useState("Fallback FX rate");
  const [form, setForm] = useState({
    billing_cycle: "monthly" as "monthly" | "annual",
    paid_at: now.toISOString().slice(0, 10),
    next_due_at: new Date(now.getFullYear(), now.getMonth() + 1, now.getDate()).toISOString().slice(0, 10),
    amount_usd: "",
  });
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const selectedAccount = adobeAccounts.find((account) => account.id === selectedAccountId) ?? adobeAccounts[0];

  const filteredInvoices = useMemo(
    () => invoices.filter((invoice) => invoice.account_id === selectedAccount.id),
    [invoices, selectedAccount.id],
  );

  const monthlyInvoices = useMemo(
    () => filteredInvoices.filter((invoice) => isSameMonth(invoice.paid_at, selectedMonth)),
    [filteredInvoices, selectedMonth],
  );

  const monthlyTotalUsd = monthlyInvoices.reduce((total, invoice) => total + Number(invoice.amount_usd || 0), 0);
  const monthlyTotalEgp = monthlyTotalUsd * usdEgpRate;

  const programInvoices = useMemo(() => {
    if (!selectedProgram) return [];
    return filteredInvoices
      .filter((invoice) => invoice.program_id === selectedProgram.id)
      .sort((a, b) => b.paid_at.localeCompare(a.paid_at));
  }, [filteredInvoices, selectedProgram]);

  useEffect(() => {
    let isMounted = true;

    const fetchRate = async () => {
      try {
        const response = await fetch("https://open.er-api.com/v6/latest/USD", { cache: "no-store" });
        const payload = await response.json();
        const rate = Number(payload?.rates?.EGP);

        if (isMounted && Number.isFinite(rate) && rate > 0) {
          setUsdEgpRate(rate);
          setRateStatus(
            `Live USD/EGP updated ${new Date().toLocaleTimeString("en-GB", {
              hour: "2-digit",
              minute: "2-digit",
            })}`,
          );
        }
      } catch {
        if (isMounted) setRateStatus("Live FX unavailable. Using fallback rate.");
      }
    };

    void fetchRate();
    const timer = window.setInterval(fetchRate, 30 * 60 * 1000);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
    };
  }, []);

  const fetchInvoices = async () => {
    setIsLoading(true);
    const { data, error } = await supabase
      .from("adobe_invoices")
      .select("*")
      .order("paid_at", { ascending: false });

    if (error) {
      setMessage(`Database load failed: ${error.message}. Create table adobe_invoices to enable persistence.`);
      setInvoices([]);
    } else {
      setInvoices((data as AdobeInvoice[]) ?? []);
      setMessage(null);
    }

    setIsLoading(false);
  };

  useEffect(() => {
    void fetchInvoices();
  }, []);

  const openInvoiceModal = (program: AdobeProgram) => {
    setSelectedProgram(program);
    setInvoiceFile(null);
    setForm({
      billing_cycle: "monthly",
      paid_at: now.toISOString().slice(0, 10),
      next_due_at: new Date(now.getFullYear(), now.getMonth() + 1, now.getDate()).toISOString().slice(0, 10),
      amount_usd: "",
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file && file.type !== "application/pdf") {
      setMessage("Only PDF invoice files are allowed.");
      event.target.value = "";
      return;
    }

    setInvoiceFile(file);
  };

  const saveInvoice = async () => {
    if (!selectedProgram) return;
    if (!form.amount_usd || Number(form.amount_usd) <= 0) {
      setMessage("Invoice value is required.");
      return;
    }
    if (!invoiceFile) {
      setMessage("Upload the PDF invoice before saving.");
      return;
    }

    setIsSaving(true);
    setMessage(null);

    const storagePath = `${selectedAccount.id}/${selectedProgram.id}/${form.paid_at}-${invoiceFile.name}`;
    const { error: uploadError } = await supabase.storage
      .from(storageBucket)
      .upload(storagePath, invoiceFile, {
        contentType: "application/pdf",
        upsert: true,
      });

    if (uploadError) {
      setMessage(`PDF upload failed: ${uploadError.message}. Check Supabase bucket ${storageBucket}.`);
      setIsSaving(false);
      return;
    }

    const { data: publicUrlData } = supabase.storage.from(storageBucket).getPublicUrl(storagePath);
    const payload = {
      account_id: selectedAccount.id,
      account_name: selectedAccount.name,
      package_name: selectedAccount.packageName,
      program_id: selectedProgram.id,
      program_name: selectedProgram.name,
      billing_cycle: form.billing_cycle,
      paid_at: form.paid_at,
      next_due_at: form.next_due_at,
      amount_usd: Number(form.amount_usd),
      file_url: publicUrlData.publicUrl,
      storage_path: storagePath,
    };

    const { data, error } = await supabase
      .from("adobe_invoices")
      .insert(payload)
      .select("*")
      .single();

    if (error) {
      setMessage(`Invoice save failed: ${error.message}.`);
      setIsSaving(false);
      return;
    }

    setInvoices((current) => [data as AdobeInvoice, ...current]);
    setSelectedProgram(null);
    setInvoiceFile(null);
    setIsSaving(false);
    setMessage("Adobe invoice saved successfully.");
  };

  return (
    <main className="min-h-screen bg-transparent p-4 text-slate-100 sm:p-8">
      <section className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard/subscriptions"
            className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-slate-950/60 px-4 py-2 text-sm text-cyan-100 transition hover:border-cyan-300/50 hover:bg-cyan-500/10"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Subscriptions
          </Link>

          <span className="inline-flex items-center gap-2 rounded-full border border-red-300/25 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-100">
            <ReceiptText className="h-3.5 w-3.5" />
            Adobe Invoice Workspace
          </span>
        </div>

        <header className="relative overflow-hidden rounded-[2rem] border border-cyan-300/15 bg-slate-950/65 p-6 shadow-[0_0_80px_rgba(34,211,238,0.13)] backdrop-blur-2xl">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(239,68,68,0.05)_1px,transparent_1px)] bg-[size:34px_34px] opacity-45" />
          <div className="pointer-events-none absolute -right-24 top-0 h-80 w-80 rounded-full bg-red-500/15 blur-3xl" />

          <div className="relative grid gap-5 lg:grid-cols-[1fr_360px] lg:items-center">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-[1.75rem] border border-red-300/30 bg-red-500/10 p-5 shadow-[0_0_42px_rgba(239,68,68,0.18)]">
                <img
                  src={adobeLogoUrl}
                  alt="Adobe logo"
                  className="h-full w-full object-contain brightness-0 invert"
                  loading="lazy"
                />
              </div>
              <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-red-300/30 bg-red-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.24em] text-red-100">
                <PackageCheck className="h-3.5 w-3.5" />
                Adobe Creative Cloud
              </p>
              <h1 className="mt-4 text-3xl font-black tracking-tight text-white sm:text-5xl">
                Adobe Accounts & Invoice Control
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
                Manage two Adobe Creative Cloud accounts, inspect package applications, upload PDF invoices by program, and track monthly totals in USD and EGP.
              </p>
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-slate-950/75 p-5">
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                Current Month Total
              </p>
              <p className="mt-3 text-4xl font-black text-white">
                {formatCurrency(monthlyTotalUsd, "USD")}
              </p>
              <p className="mt-2 text-2xl font-black text-cyan-100">
                {formatCurrency(monthlyTotalEgp, "EGP")}
              </p>
              <p className="mt-2 text-xs text-slate-400">
                USD/EGP {usdEgpRate.toFixed(2)} · {rateStatus}
              </p>
            </div>
          </div>
        </header>

        <section className="grid gap-4 rounded-3xl border border-white/10 bg-slate-950/55 p-5 backdrop-blur-2xl lg:grid-cols-[1fr_240px]">
          <label className="block">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
              Adobe Login Account
            </span>
            <select
              value={selectedAccountId}
              onChange={(event) => setSelectedAccountId(event.target.value)}
              className="w-full rounded-2xl border border-red-300/25 bg-slate-950/80 px-4 py-3 text-sm text-red-50 outline-none transition focus:border-red-300/70"
            >
              {adobeAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.email}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-slate-400">
              Package: {selectedAccount.packageName}
            </p>
          </label>

          <label className="block">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
              Month Summary
            </span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="w-full rounded-2xl border border-cyan-300/25 bg-slate-950/80 px-4 py-3 text-sm text-cyan-50 outline-none transition focus:border-cyan-300/70"
            />
          </label>
        </section>

        {message && (
          <div className="rounded-3xl border border-amber-300/25 bg-amber-500/10 px-5 py-4 text-sm text-amber-100">
            {message}
          </div>
        )}

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {creativeCloudPrograms.map((program) => {
            const count = filteredInvoices.filter((invoice) => invoice.program_id === program.id).length;
            const currentMonthProgramTotal = monthlyInvoices
              .filter((invoice) => invoice.program_id === program.id)
              .reduce((total, invoice) => total + Number(invoice.amount_usd || 0), 0);

            return (
              <motion.article
                key={program.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className={`relative overflow-hidden rounded-3xl border border-white/10 bg-slate-950/60 p-5 shadow-[0_18px_55px_rgba(2,6,23,0.32)] backdrop-blur-2xl transition hover:-translate-y-1 hover:border-red-300/35`}
              >
                <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${program.accent} to-transparent opacity-70`} />
                <div className="relative z-10">
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                      <img
                        src={program.logoUrl}
                        alt={`${program.name} logo`}
                        loading="lazy"
                        className="h-full w-full object-contain brightness-0 invert"
                        onError={(event) => {
                          const target = event.currentTarget;
                          target.style.display = "none";
                          const fallback = target.nextElementSibling as HTMLElement | null;
                          if (fallback) fallback.style.display = "block";
                        }}
                      />
                      <Layers3 className="hidden h-6 w-6 text-white" />
                    </div>
                    <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                      {count} invoices
                    </span>
                  </div>
                  <h2 className="text-xl font-black text-white">{program.name}</h2>
                  <p className="mt-1 text-sm text-slate-400">{program.category}</p>
                  <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 p-4">
                    <p className="text-xs text-slate-500">This month</p>
                    <p className="mt-1 text-2xl font-black text-white">
                      {formatCurrency(currentMonthProgramTotal, "USD")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openInvoiceModal(program)}
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-red-300/35 bg-red-500/15 px-4 py-3 text-sm font-bold text-red-100 transition hover:bg-red-500/25"
                  >
                    <Plus className="h-4 w-4" />
                    Add Program Invoice
                  </button>
                </div>
              </motion.article>
            );
          })}
        </section>

        <section className="rounded-3xl border border-cyan-300/15 bg-slate-950/55 p-5 backdrop-blur-2xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-cyan-300/80">
                Monthly Ledger
              </p>
              <h2 className="mt-1 text-xl font-black text-white">
                Visible invoices for {selectedMonth}
              </h2>
            </div>
            {isLoading && <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-separate border-spacing-y-2 text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Program</th>
                  <th className="px-4 py-2 text-left font-medium">Account</th>
                  <th className="px-4 py-2 text-left font-medium">Cycle</th>
                  <th className="px-4 py-2 text-left font-medium">Paid Date</th>
                  <th className="px-4 py-2 text-left font-medium">Next Payment</th>
                  <th className="px-4 py-2 text-left font-medium">Amount</th>
                  <th className="px-4 py-2 text-left font-medium">PDF</th>
                </tr>
              </thead>
              <tbody>
                {monthlyInvoices.length ? (
                  monthlyInvoices.map((invoice) => (
                    <tr key={invoice.id} className="bg-slate-950/70">
                      <td className="rounded-l-2xl border-y border-l border-white/10 px-4 py-3 font-bold text-white">
                        {invoice.program_name}
                      </td>
                      <td className="border-y border-white/10 px-4 py-3 text-slate-300">
                        {invoice.account_name}
                      </td>
                      <td className="border-y border-white/10 px-4 py-3">
                        <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
                          {invoice.billing_cycle}
                        </span>
                      </td>
                      <td className="border-y border-white/10 px-4 py-3 text-slate-300">
                        {invoice.paid_at}
                      </td>
                      <td className="border-y border-white/10 px-4 py-3 text-slate-300">
                        {invoice.next_due_at}
                      </td>
                      <td className="border-y border-white/10 px-4 py-3 font-mono font-black text-cyan-100">
                        {formatCurrency(invoice.amount_usd, "USD")}
                      </td>
                      <td className="rounded-r-2xl border-y border-r border-white/10 px-4 py-3">
                        {invoice.file_url ? (
                          <a
                            href={invoice.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 rounded-full border border-red-300/25 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-100 transition hover:bg-red-500/20"
                          >
                            Open PDF
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : (
                          <span className="text-slate-500">No file</span>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-slate-400">
                      No invoices registered for this month.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </section>

      <AnimatePresence>
        {selectedProgram && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-xl"
          >
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              className="mx-auto my-8 w-full max-w-4xl rounded-3xl border border-red-300/20 bg-slate-950/95 p-6 shadow-[0_0_70px_rgba(239,68,68,0.16)]"
            >
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-2 rounded-full border border-red-300/25 bg-red-500/10 px-3 py-1 text-xs text-red-100">
                    <FileText className="h-3.5 w-3.5" />
                    Add Invoice
                  </p>
                  <h3 className="mt-4 text-2xl font-black text-white">
                    {selectedProgram.name}
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    Account: {selectedAccount.name} · Package: {selectedAccount.packageName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProgram(null)}
                  className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:border-red-300/40 hover:text-red-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-sm text-slate-300">
                  Billing Cycle
                  <select
                    value={form.billing_cycle}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        billing_cycle: event.target.value as "monthly" | "annual",
                      }))
                    }
                    className="mt-2 w-full rounded-2xl border border-red-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-red-300/70"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </label>
                <label className="block text-sm text-slate-300">
                  Invoice Amount USD
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.amount_usd}
                    onChange={(event) => setForm((current) => ({ ...current, amount_usd: event.target.value }))}
                    className="mt-2 w-full rounded-2xl border border-red-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-red-300/70"
                    placeholder="79.99"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Payment Date
                  <input
                    type="date"
                    value={form.paid_at}
                    onChange={(event) => setForm((current) => ({ ...current, paid_at: event.target.value }))}
                    className="mt-2 w-full rounded-2xl border border-red-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-red-300/70"
                  />
                </label>
                <label className="block text-sm text-slate-300">
                  Next Payment Date
                  <input
                    type="date"
                    value={form.next_due_at}
                    onChange={(event) => setForm((current) => ({ ...current, next_due_at: event.target.value }))}
                    className="mt-2 w-full rounded-2xl border border-red-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none focus:border-red-300/70"
                  />
                </label>
                <label className="md:col-span-2">
                  <span className="mb-2 block text-sm text-slate-300">PDF Invoice File</span>
                  <div className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-3xl border border-dashed border-red-300/25 bg-red-500/10 p-6 text-center transition hover:border-red-300/55">
                    <CloudUpload className="mb-3 h-9 w-9 text-red-200" />
                    <p className="font-bold text-white">
                      {invoiceFile ? invoiceFile.name : "Upload Adobe invoice PDF"}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">PDF only</p>
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={handleFileChange}
                      className="mt-4 text-sm text-slate-300 file:mr-4 file:rounded-full file:border-0 file:bg-red-500/20 file:px-4 file:py-2 file:text-red-100"
                    />
                  </div>
                </label>
              </div>

              <button
                type="button"
                onClick={saveInvoice}
                disabled={isSaving}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-red-300/35 bg-red-500/15 px-5 py-3 font-bold text-red-100 transition hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {isSaving ? "Saving invoice..." : "Save Invoice"}
              </button>

              <div className="mt-6 rounded-3xl border border-white/10 bg-slate-900/35 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="font-bold text-white">Program Invoice History</h4>
                  <span className="text-xs text-slate-500">{programInvoices.length} records</span>
                </div>
                <div className="space-y-2">
                  {programInvoices.length ? (
                    programInvoices.map((invoice) => (
                      <div
                        key={invoice.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3"
                      >
                        <div>
                          <p className="font-bold text-white">
                            {invoice.billing_cycle} · {formatCurrency(invoice.amount_usd, "USD")}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            Paid {invoice.paid_at} · Next {invoice.next_due_at}
                          </p>
                        </div>
                        {invoice.file_url ? (
                          <a
                            href={invoice.file_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 rounded-full border border-red-300/25 bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-100"
                          >
                            PDF <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <p className="rounded-2xl border border-dashed border-white/10 p-5 text-center text-sm text-slate-400">
                      No invoices for this program yet.
                    </p>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
