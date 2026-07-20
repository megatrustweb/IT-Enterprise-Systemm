"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useParams } from "next/navigation";
import { ProviderBillingWorkspace } from "@/components/provider-billing-workspace";
import { getCoreBillingProvider } from "@/lib/core-billing-providers";

export default function ProviderBillingPage() {
  const params = useParams<{ id: string }>();
  const providerId = String(params?.id || "");
  const provider = useMemo(() => getCoreBillingProvider(providerId), [providerId]);

  if (!provider || provider.id === "vodafone") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-6 text-center">
          <h1 className="text-xl font-bold">Provider not found</h1>
          <p className="mt-2 text-sm text-slate-400">
            This billing provider does not exist, or it uses a dedicated workspace.
          </p>
          <Link
            href="/dashboard/invoices"
            className="mt-4 inline-flex rounded-2xl border border-cyan-300/30 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-100"
          >
            Back to Core Billing
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-transparent p-4 text-slate-100 sm:p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(34,211,238,0.14),transparent_35%),radial-gradient(circle_at_85%_20%,rgba(16,185,129,0.12),transparent_30%)]" />
      <div className="relative">
        <ProviderBillingWorkspace provider={provider} />
      </div>
    </main>
  );
}
