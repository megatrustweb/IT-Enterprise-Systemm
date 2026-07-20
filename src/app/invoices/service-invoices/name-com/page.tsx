"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Database,
  Download,
  FileText,
  Globe2,
  Loader2,
  Plus,
  UploadCloud,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

type NameComDomain = {
  id: string;
  domain_name: string;
  domain_price: number;
  next_renewal_at: string;
  created_at: string;
};

type NameComInvoice = {
  id: string;
  domain_id: string | null;
  file_name: string;
  file_url: string;
  storage_path: string | null;
  size: number;
  uploaded_at: string;
};

const domainsStorageKey = "megamatrix_namecom_domains_v1";
const invoicesStorageKey = "megamatrix_namecom_invoices_v1";
const storageBucket = "namecom-invoices";

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

function formatFileSize(size: number) {
  if (!size) return "0 KB";
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function readStoredArray<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]") as T[];
  } catch {
    return [];
  }
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function NameComInvoicesPage() {
  const [domains, setDomains] = useState<NameComDomain[]>([]);
  const [invoices, setInvoices] = useState<NameComInvoice[]>([]);
  const [domainName, setDomainName] = useState("");
  const [domainPrice, setDomainPrice] = useState("");
  const [nextRenewalAt, setNextRenewalAt] = useState("");
  const [selectedDomainId, setSelectedDomainId] = useState("");
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingDomain, setIsSavingDomain] = useState(false);
  const [isUploadingInvoice, setIsUploadingInvoice] = useState(false);
  const [message, setMessage] = useState("");
  const [usesLocalFallback, setUsesLocalFallback] = useState(false);

  const totalDomainsCost = useMemo(
    () => domains.reduce((total, domain) => total + Number(domain.domain_price || 0), 0),
    [domains],
  );

  const invoicesByDomain = useMemo(() => {
    return invoices.reduce<Record<string, NameComInvoice[]>>((groups, invoice) => {
      const key = invoice.domain_id || "general";
      groups[key] = groups[key] || [];
      groups[key].push(invoice);
      return groups;
    }, {});
  }, [invoices]);

  const sortedInvoices = useMemo(
    () =>
      [...invoices].sort(
        (a, b) => new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime(),
      ),
    [invoices],
  );

  useEffect(() => {
    const loadData = async () => {
      setIsLoading(true);
      const [domainsResult, invoicesResult] = await Promise.all([
        supabase
          .from("namecom_domains")
          .select("id, domain_name, domain_price, next_renewal_at, created_at")
          .order("created_at", { ascending: false }),
        supabase
          .from("namecom_invoices")
          .select("id, domain_id, file_name, file_url, storage_path, size, uploaded_at")
          .order("uploaded_at", { ascending: false }),
      ]);

      if (domainsResult.error || invoicesResult.error) {
        setUsesLocalFallback(true);
        setDomains(readStoredArray<NameComDomain>(domainsStorageKey));
        setInvoices(readStoredArray<NameComInvoice>(invoicesStorageKey));
        setMessage(
          "Supabase tables are not ready yet. Data is being saved locally in this browser until namecom_domains and namecom_invoices are created.",
        );
      } else {
        setUsesLocalFallback(false);
        setDomains((domainsResult.data as NameComDomain[]) ?? []);
        setInvoices((invoicesResult.data as NameComInvoice[]) ?? []);
        setMessage("");
      }

      setIsLoading(false);
    };

    void loadData();
  }, []);

  useEffect(() => {
    if (!usesLocalFallback) return;
    localStorage.setItem(domainsStorageKey, JSON.stringify(domains));
  }, [domains, usesLocalFallback]);

  useEffect(() => {
    if (!usesLocalFallback) return;
    localStorage.setItem(invoicesStorageKey, JSON.stringify(invoices));
  }, [invoices, usesLocalFallback]);

  const handleSaveDomain = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = domainName.trim();
    const cleanPrice = Number(domainPrice);

    if (!cleanName || Number.isNaN(cleanPrice) || !nextRenewalAt) {
      setMessage("Enter domain name, valid price, and next renewal date.");
      return;
    }

    setIsSavingDomain(true);
    const payload = {
      domain_name: cleanName,
      domain_price: cleanPrice,
      next_renewal_at: nextRenewalAt,
    };

    if (!usesLocalFallback) {
      const { data, error } = await supabase
        .from("namecom_domains")
        .insert(payload)
        .select("id, domain_name, domain_price, next_renewal_at, created_at")
        .single();

      if (!error && data) {
        setDomains((current) => [data as NameComDomain, ...current]);
      } else {
        setUsesLocalFallback(true);
        const fallbackDomain: NameComDomain = {
          id: createId("domain"),
          ...payload,
          created_at: new Date().toISOString(),
        };
        setDomains((current) => [fallbackDomain, ...current]);
        setMessage(`Database save failed, saved locally instead: ${error?.message ?? "Unknown error"}`);
      }
    } else {
      const fallbackDomain: NameComDomain = {
        id: createId("domain"),
        ...payload,
        created_at: new Date().toISOString(),
      };
      setDomains((current) => [fallbackDomain, ...current]);
    }

    setDomainName("");
    setDomainPrice("");
    setNextRenewalAt("");
    setIsSavingDomain(false);
  };

  const handleUploadInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!invoiceFile) {
      setMessage("Choose a PDF invoice first.");
      return;
    }

    if (invoiceFile.type !== "application/pdf") {
      setMessage("Only PDF invoices are allowed.");
      return;
    }

    setIsUploadingInvoice(true);
    const uploadedAt = new Date().toISOString();
    const domainId = selectedDomainId || null;
    const safeFileName = invoiceFile.name.replace(/[^\w.\-]+/g, "_");
    const storagePath = `${domainId || "general"}/${Date.now()}-${safeFileName}`;

    if (!usesLocalFallback) {
      const { error: uploadError } = await supabase.storage
        .from(storageBucket)
        .upload(storagePath, invoiceFile, { upsert: true, contentType: invoiceFile.type });

      if (!uploadError) {
        const { data: publicUrlData } = supabase.storage
          .from(storageBucket)
          .getPublicUrl(storagePath);

        const payload = {
          domain_id: domainId,
          file_name: invoiceFile.name,
          file_url: publicUrlData.publicUrl,
          storage_path: storagePath,
          size: invoiceFile.size,
          uploaded_at: uploadedAt,
        };

        const { data, error } = await supabase
          .from("namecom_invoices")
          .insert(payload)
          .select("id, domain_id, file_name, file_url, storage_path, size, uploaded_at")
          .single();

        if (!error && data) {
          setInvoices((current) => [data as NameComInvoice, ...current]);
          setMessage("Invoice uploaded and saved successfully.");
        } else {
          setMessage(`Invoice metadata save failed: ${error?.message ?? "Unknown error"}`);
        }
      } else {
        setMessage(`Storage upload failed: ${uploadError.message}. Saving PDF locally in this browser.`);
        setUsesLocalFallback(true);
      }
    }

    if (usesLocalFallback) {
      const fileUrl = await fileToDataUrl(invoiceFile);
      const fallbackInvoice: NameComInvoice = {
        id: createId("invoice"),
        domain_id: domainId,
        file_name: invoiceFile.name,
        file_url: fileUrl,
        storage_path: null,
        size: invoiceFile.size,
        uploaded_at: uploadedAt,
      };
      setInvoices((current) => [fallbackInvoice, ...current]);
    }

    setInvoiceFile(null);
    setSelectedDomainId("");
    setIsUploadingInvoice(false);
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-slate-950 p-4 text-slate-100 sm:p-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(34,211,238,0.22),transparent_28%),radial-gradient(circle_at_82%_6%,rgba(124,58,237,0.20),transparent_30%),linear-gradient(135deg,#020617,#06182b_48%,#020617)]" />
      <div className="pointer-events-none absolute inset-0 opacity-50 [background-image:linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(34,211,238,0.08)_1px,transparent_1px)] [background-size:72px_72px]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(14,165,233,0.16),transparent_36%)]" />
      <section className="relative z-10 mx-auto max-w-7xl space-y-6 rounded-[2rem] border border-cyan-300/20 bg-slate-950/55 p-5 shadow-[0_30px_100px_rgba(0,0,0,0.45)] backdrop-blur-2xl sm:p-8">
        <nav className="flex items-center gap-2 text-sm text-slate-400">
          <Link
            href="/dashboard/subscriptions"
            className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-slate-900/70 px-4 py-2 text-cyan-100 transition hover:border-cyan-300/50 hover:bg-cyan-500/10"
          >
            <ArrowRight className="h-4 w-4" />
            Back to Subscriptions
          </Link>
          <span>/</span>
          <span>Name.com</span>
        </nav>

        <header className="rounded-3xl border border-white/10 bg-slate-950/70 p-6 shadow-[0_0_60px_rgba(34,211,238,0.08)]">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.22em] text-cyan-200">
            <Globe2 className="h-3.5 w-3.5" />
            Domain Billing Workspace
          </p>
          <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:items-end">
            <div>
              <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
                Name.com Domain Renewal Control
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
                Add each domain, its renewal price, next renewal date, and keep the official PDF
                invoices archived in upload order.
              </p>
            </div>
            <div className="rounded-3xl border border-emerald-300/25 bg-emerald-500/10 p-5">
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-200">
                Total Registered Domains
              </p>
              <p className="mt-3 text-4xl font-black text-white">{domains.length}</p>
              <p className="mt-2 text-sm font-bold text-emerald-100">
                {formatCurrency(totalDomainsCost)} total renewal value
              </p>
            </div>
          </div>
        </header>

        {message && (
          <div className="rounded-2xl border border-amber-300/25 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
            {message}
          </div>
        )}

        <section className="grid gap-6 lg:grid-cols-[420px_1fr]">
          <form
            onSubmit={handleSaveDomain}
            className="rounded-3xl border border-cyan-300/20 bg-slate-950/65 p-5 backdrop-blur-xl"
          >
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-bold text-cyan-100">
              <Plus className="h-3.5 w-3.5" />
              Add Domain
            </p>
            <div className="space-y-4">
              <label className="block">
                <span className="text-xs font-bold text-slate-300">Domain Name</span>
                <input
                  value={domainName}
                  onChange={(event) => setDomainName(event.target.value)}
                  placeholder="example.com"
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-sm font-semibold text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/60 focus:shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-slate-300">Domain Price</span>
                <input
                  type="number"
                  step="0.01"
                  value={domainPrice}
                  onChange={(event) => setDomainPrice(event.target.value)}
                  placeholder="15.90"
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-sm font-semibold text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/60 focus:shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-bold text-slate-300">Next Renewal Date</span>
                <input
                  type="date"
                  value={nextRenewalAt}
                  onChange={(event) => setNextRenewalAt(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-sm font-semibold text-white outline-none transition focus:border-cyan-300/60 focus:shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                />
              </label>
              <button
                type="submit"
                disabled={isSavingDomain}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/15 px-4 py-3 text-sm font-black text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
              >
                {isSavingDomain ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
                Save Domain
              </button>
            </div>
          </form>

          <div className="rounded-3xl border border-white/10 bg-slate-950/55 p-5 backdrop-blur-xl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-cyan-300">
                  Domain Ledger
                </p>
                <h2 className="mt-1 text-xl font-black text-white">Saved Domains</h2>
              </div>
              {isLoading && <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />}
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {domains.map((domain) => (
                <article
                  key={domain.id}
                  className="rounded-3xl border border-white/10 bg-white/[0.035] p-4 transition hover:border-cyan-300/30 hover:bg-cyan-500/10"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-black text-white">{domain.domain_name}</p>
                      <p className="mt-1 inline-flex items-center gap-2 text-sm font-bold text-emerald-200">
                        {formatCurrency(domain.domain_price)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-cyan-300/20 bg-cyan-500/10 p-3 text-cyan-100">
                      <Globe2 className="h-5 w-5" />
                    </div>
                  </div>
                  <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-300/20 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-100">
                    <CalendarDays className="h-3.5 w-3.5" />
                    Next renewal: {domain.next_renewal_at}
                  </p>
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <p className="text-xs font-bold text-slate-400">
                      {invoicesByDomain[domain.id]?.length || 0} linked invoices
                    </p>
                  </div>
                </article>
              ))}

              {!isLoading && domains.length === 0 && (
                <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.025] p-10 text-center text-sm text-slate-400 md:col-span-2">
                  No domains saved yet.
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-violet-300/20 bg-slate-950/65 p-5 backdrop-blur-xl">
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-violet-300">
                Invoice Upload Archive
              </p>
              <h2 className="mt-2 text-2xl font-black text-white">Official Name.com PDF Invoices</h2>
              <p className="mt-1 text-sm text-slate-400">
                Upload new invoices here. They remain listed below in newest-first order.
              </p>
            </div>
            <form onSubmit={handleUploadInvoice} className="flex flex-col gap-2 sm:flex-row">
              <select
                value={selectedDomainId}
                onChange={(event) => setSelectedDomainId(event.target.value)}
                className="rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm font-semibold text-white outline-none focus:border-violet-300/60"
              >
                <option value="">General invoice</option>
                {domains.map((domain) => (
                  <option key={domain.id} value={domain.id}>
                    {domain.domain_name}
                  </option>
                ))}
              </select>
              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-violet-300/25 bg-violet-500/10 px-4 py-3 text-sm font-bold text-violet-100 transition hover:bg-violet-500/20">
                <UploadCloud className="h-4 w-4" />
                {invoiceFile ? invoiceFile.name : "Choose PDF"}
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(event) => setInvoiceFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <button
                type="submit"
                disabled={isUploadingInvoice}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/15 px-4 py-3 text-sm font-black text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60"
              >
                {isUploadingInvoice ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                Upload Invoice
              </button>
            </form>
          </div>

          <div className="space-y-3">
            {sortedInvoices.map((invoice) => {
              const invoiceDomain = domains.find((domain) => domain.id === invoice.domain_id);
              return (
                <a
                  key={invoice.id}
                  href={invoice.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-white/[0.035] p-4 transition hover:border-violet-300/35 hover:bg-violet-500/10 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="rounded-2xl border border-violet-300/20 bg-violet-500/10 p-3 text-violet-100">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-bold text-white">{invoice.file_name}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {invoiceDomain?.domain_name || "General"} ·{" "}
                        {new Date(invoice.uploaded_at).toLocaleString("en-US")} ·{" "}
                        {formatFileSize(invoice.size)}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex w-fit items-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-bold text-cyan-100">
                    <Download className="h-3.5 w-3.5" />
                    Open PDF
                  </span>
                </a>
              );
            })}

            {!isLoading && sortedInvoices.length === 0 && (
              <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.025] p-10 text-center text-sm text-slate-400">
                No uploaded invoices yet.
              </div>
            )}
          </div>
        </section>
      </section>
    </main>
  );
}
