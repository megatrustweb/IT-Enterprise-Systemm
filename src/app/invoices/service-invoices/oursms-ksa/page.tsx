"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Coins,
  Download,
  FileImage,
  FileText,
  Loader2,
  MessageSquareText,
  Plus,
  UploadCloud,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

type OurSmsPurchase = {
  id: string;
  points_count: number;
  price: number;
  invoice_file_name: string;
  invoice_file_url: string;
  storage_path: string | null;
  file_type: string | null;
  size: number;
  uploaded_at: string;
  created_at: string;
};

const purchasesStorageKey = "megamatrix_oursms_purchases_v1";
const storageBucket = "oursms-invoices";

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "SAR",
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

function isPreviewableImage(purchase: OurSmsPurchase) {
  return Boolean(
    purchase.file_type?.startsWith("image/") ||
      /\.(png|jpe?g|webp|gif)$/i.test(purchase.invoice_file_name),
  );
}

export default function OurSmsKsaInvoicesPage() {
  const [purchases, setPurchases] = useState<OurSmsPurchase[]>([]);
  const [pointsCount, setPointsCount] = useState("");
  const [price, setPrice] = useState("");
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [usesLocalFallback, setUsesLocalFallback] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    let isMounted = true;

    async function loadPurchases() {
      setIsLoading(true);
      const { data, error } = await supabase
        .from("oursms_purchases")
        .select("*")
        .order("uploaded_at", { ascending: false });

      if (!isMounted) return;

      if (error) {
        setUsesLocalFallback(true);
        setPurchases(readStoredArray<OurSmsPurchase>(purchasesStorageKey));
        setStatusMessage(
          "Supabase table not ready yet. Purchases are temporarily saved in this browser.",
        );
      } else {
        setUsesLocalFallback(false);
        setPurchases((data || []) as OurSmsPurchase[]);
        setStatusMessage("");
      }

      setIsLoading(false);
    }

    loadPurchases();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!usesLocalFallback || typeof window === "undefined") return;
    localStorage.setItem(purchasesStorageKey, JSON.stringify(purchases));
  }, [purchases, usesLocalFallback]);

  const sortedPurchases = useMemo(
    () =>
      [...purchases].sort(
        (a, b) =>
          new Date(b.uploaded_at || b.created_at).getTime() -
          new Date(a.uploaded_at || a.created_at).getTime(),
      ),
    [purchases],
  );

  const totals = useMemo(
    () =>
      purchases.reduce(
        (summary, purchase) => ({
          points: summary.points + Number(purchase.points_count || 0),
          spend: summary.spend + Number(purchase.price || 0),
        }),
        { points: 0, spend: 0 },
      ),
    [purchases],
  );

  async function saveLocalPurchase(file: File, reason?: string) {
    const now = new Date().toISOString();
    const fileUrl = await fileToDataUrl(file);
    const fallbackPurchase: OurSmsPurchase = {
      id: createId("oursms"),
      points_count: Number(pointsCount || 0),
      price: Number(price || 0),
      invoice_file_name: file.name,
      invoice_file_url: fileUrl,
      storage_path: null,
      file_type: file.type || null,
      size: file.size,
      uploaded_at: now,
      created_at: now,
    };

    setUsesLocalFallback(true);
    setPurchases((current) => [fallbackPurchase, ...current]);
    setStatusMessage(reason || "Saved locally until Supabase table and bucket are ready.");
  }

  async function handleSavePurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage("");

    const normalizedPoints = Number(pointsCount);
    const normalizedPrice = Number(price);

    if (!normalizedPoints || normalizedPoints <= 0) {
      setStatusMessage("Please enter a valid points count.");
      return;
    }

    if (!normalizedPrice || normalizedPrice <= 0) {
      setStatusMessage("Please enter a valid purchase price.");
      return;
    }

    if (!invoiceFile) {
      setStatusMessage("Please upload the invoice image or PDF first.");
      return;
    }

    setIsSaving(true);

    try {
      if (usesLocalFallback) {
        await saveLocalPurchase(invoiceFile);
      } else {
        const now = new Date();
        const safeFileName = invoiceFile.name.replace(/[^\w.\-]+/g, "_");
        const storagePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(
          2,
          "0",
        )}/${Date.now()}-${safeFileName}`;

        const uploadResult = await supabase.storage
          .from(storageBucket)
          .upload(storagePath, invoiceFile, {
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadResult.error) {
          await saveLocalPurchase(
            invoiceFile,
            "Storage bucket not ready. Purchase saved locally for now.",
          );
        } else {
          const {
            data: { publicUrl },
          } = supabase.storage.from(storageBucket).getPublicUrl(storagePath);

          const payload = {
            points_count: normalizedPoints,
            price: normalizedPrice,
            invoice_file_name: invoiceFile.name,
            invoice_file_url: publicUrl,
            storage_path: storagePath,
            file_type: invoiceFile.type || null,
            size: invoiceFile.size,
            uploaded_at: now.toISOString(),
          };

          const { data, error } = await supabase
            .from("oursms_purchases")
            .insert(payload)
            .select("*")
            .single();

          if (error) {
            await saveLocalPurchase(
              invoiceFile,
              "Supabase table not ready. Purchase saved locally for now.",
            );
          } else {
            setPurchases((current) => [data as OurSmsPurchase, ...current]);
            setStatusMessage("Purchase saved successfully.");
          }
        }
      }

      setPointsCount("");
      setPrice("");
      setInvoiceFile(null);
    } catch (error) {
      console.error("OurSMS purchase save error:", error);
      setStatusMessage("Unable to save purchase. Please try again.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-slate-950 p-4 text-slate-100 sm:p-8">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(34,211,238,0.22),transparent_28%),radial-gradient(circle_at_82%_6%,rgba(124,58,237,0.20),transparent_30%),linear-gradient(135deg,#020617,#06182b_48%,#020617)]" />
      <div className="pointer-events-none absolute inset-0 opacity-50 [background-image:linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(34,211,238,0.08)_1px,transparent_1px)] [background-size:72px_72px]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(14,165,233,0.16),transparent_36%)]" />

      <section className="relative z-10 mx-auto max-w-7xl space-y-6 rounded-[2rem] border border-cyan-300/20 bg-slate-950/55 p-5 shadow-[0_30px_100px_rgba(0,0,0,0.45)] backdrop-blur-2xl sm:p-8">
        <nav className="flex flex-col gap-3 text-sm text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span>Service Invoices</span>
            <span>/</span>
            <span className="text-cyan-200">OurSMS KSA</span>
          </div>
          <Link
            href="/dashboard/subscriptions"
            className="inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-slate-950/70 px-4 py-2 text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-100"
          >
            <ArrowRight className="h-4 w-4" />
            Back to subscriptions
          </Link>
        </nav>

        <header className="grid gap-5 rounded-[2rem] border border-cyan-300/20 bg-slate-950/60 p-6 shadow-[0_0_55px_rgba(34,211,238,0.08)] backdrop-blur-2xl lg:grid-cols-[1fr_320px]">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.22em] text-cyan-200">
              <MessageSquareText className="h-3.5 w-3.5" />
              OurSMS KSA Credits
            </p>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
              OurSMS Purchase Ledger
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
              Register every OurSMS points purchase, attach the invoice image or PDF, and keep the full
              purchase history visible in one clean workspace.
            </p>
          </div>

          <div className="grid gap-3 rounded-3xl border border-emerald-300/20 bg-emerald-500/10 p-5">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-200">
              Current Ledger Total
            </p>
            <div>
              <p className="text-sm text-slate-300">Total Points</p>
              <p className="mt-1 text-3xl font-black text-white">{totals.points.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-sm text-slate-300">Total Spend</p>
              <p className="mt-1 text-2xl font-black text-emerald-100">{formatCurrency(totals.spend)}</p>
            </div>
          </div>
        </header>

        {statusMessage && (
          <div className="rounded-3xl border border-amber-300/25 bg-amber-500/10 px-5 py-4 text-sm font-semibold text-amber-100">
            {statusMessage}
          </div>
        )}

        <section className="grid gap-6 lg:grid-cols-[420px_1fr]">
          <form
            onSubmit={handleSavePurchase}
            className="rounded-[2rem] border border-white/10 bg-slate-950/65 p-5 shadow-[0_0_45px_rgba(14,165,233,0.06)] backdrop-blur-2xl"
          >
            <p className="font-mono text-xs uppercase tracking-[0.24em] text-cyan-300">
              New Purchase
            </p>
            <h2 className="mt-2 text-2xl font-black text-white">Register OurSMS Credits</h2>

            <div className="mt-6 space-y-4">
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-200">Points Count | عدد النقط</span>
                <div className="flex items-center gap-3 rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 focus-within:border-cyan-300/60">
                  <Coins className="h-5 w-5 text-cyan-200" />
                  <input
                    type="number"
                    min="1"
                    value={pointsCount}
                    onChange={(event) => setPointsCount(event.target.value)}
                    placeholder="Example: 50000"
                    className="w-full bg-transparent text-sm font-semibold text-white outline-none placeholder:text-slate-500"
                  />
                </div>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-200">Price | السعر</span>
                <div className="flex items-center gap-3 rounded-2xl border border-emerald-300/20 bg-slate-950/80 px-4 py-3 focus-within:border-emerald-300/60">
                  <Wallet className="h-5 w-5 text-emerald-200" />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    placeholder="Example: 250"
                    className="w-full bg-transparent text-sm font-semibold text-white outline-none placeholder:text-slate-500"
                  />
                </div>
              </label>

              <label className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-violet-300/30 bg-violet-500/10 p-6 text-center transition hover:border-violet-200/50 hover:bg-violet-500/15">
                <UploadCloud className="h-9 w-9 text-violet-100" />
                <div>
                  <p className="font-black text-white">
                    {invoiceFile ? invoiceFile.name : "Upload Invoice Image or PDF"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    The invoice will appear inside the purchase row after saving.
                  </p>
                </div>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(event) => setInvoiceFile(event.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={isSaving}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-cyan-300/40 bg-cyan-500/15 px-5 py-4 text-sm font-black text-cyan-50 shadow-[0_0_30px_rgba(34,211,238,0.14)] transition hover:bg-cyan-500/25 disabled:opacity-60"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Save Purchase
            </button>
          </form>

          <section className="rounded-[2rem] border border-white/10 bg-slate-950/55 p-5 backdrop-blur-2xl">
            <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.24em] text-cyan-300">
                  Purchase Archive
                </p>
                <h2 className="mt-2 text-2xl font-black text-white">Saved OurSMS Purchases</h2>
              </div>
              <span className="w-fit rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-bold text-cyan-100">
                {sortedPurchases.length} records
              </span>
            </div>

            <div className="space-y-3">
              {isLoading && (
                <div className="flex items-center justify-center gap-2 rounded-3xl border border-white/10 bg-white/[0.03] p-10 text-sm text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-200" />
                  Loading purchases...
                </div>
              )}

              {!isLoading &&
                sortedPurchases.map((purchase) => (
                  <article
                    key={purchase.id}
                    className="grid gap-4 rounded-3xl border border-white/10 bg-white/[0.035] p-4 transition hover:border-cyan-300/35 hover:bg-cyan-500/10 md:grid-cols-[120px_1fr_auto]"
                  >
                    <a
                      href={purchase.invoice_file_url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex aspect-video items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-slate-950/70"
                    >
                      {isPreviewableImage(purchase) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={purchase.invoice_file_url}
                          alt={purchase.invoice_file_name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FileText className="h-8 w-8 text-violet-100" />
                      )}
                    </a>

                    <div className="min-w-0">
                      <p className="text-lg font-black text-white">
                        {Number(purchase.points_count || 0).toLocaleString("en-US")} points
                      </p>
                      <p className="mt-1 text-sm font-semibold text-emerald-100">
                        {formatCurrency(Number(purchase.price || 0))}
                      </p>
                      <p className="mt-2 truncate text-xs text-slate-400">
                        {purchase.invoice_file_name} · {formatFileSize(purchase.size)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Uploaded {new Date(purchase.uploaded_at || purchase.created_at).toLocaleString("en-US")}
                      </p>
                    </div>

                    <a
                      href={purchase.invoice_file_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-fit items-center justify-center gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-500/10 px-4 py-3 text-xs font-black text-cyan-100 transition hover:bg-cyan-500/20"
                    >
                      {isPreviewableImage(purchase) ? (
                        <FileImage className="h-4 w-4" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                      Open Invoice
                    </a>
                  </article>
                ))}

              {!isLoading && sortedPurchases.length === 0 && (
                <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.025] p-10 text-center text-sm text-slate-400">
                  No OurSMS purchases saved yet.
                </div>
              )}
            </div>
          </section>
        </section>
      </section>
    </main>
  );
}
