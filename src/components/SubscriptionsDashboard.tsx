"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, BarChart3, FileText, ReceiptText, Trash2 } from "lucide-react";
import { serviceInvoicesData, type SubscriptionItem } from "@/data/subscriptionsData";
import { supabase } from "@/lib/supabase";

type HeaderCard = {
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  value: "active" | "cancelled";
};

type DashboardRow = {
  id: string;
  service: string;
  email: string;
  purpose: string;
  renewal: string;
  baselineAmount: number;
  currency: "EGP" | "USD" | "EUR" | "SAR";
  notes?: string;
};

type CurrencyCode = DashboardRow["currency"];

type LiveTotal = {
  amount: number;
  currency: CurrencyCode;
  source: string;
};

type FxRates = Record<CurrencyCode, number>;

const headerCards: HeaderCard[] = [
  {
    title: "Core Billing Accounts",
    subtitle: "Active monthly and yearly billing accounts",
    icon: FileText,
    value: "active",
  },
  {
    title: "Cancelled Accounts",
    subtitle: "Cancelled or disabled subscriptions archive",
    icon: Archive,
    value: "cancelled",
  },
];

const activeServiceIds = [
  "hetzner",
  "adobe",
  "name-com",
  "sendgrid-twillo",
  "oursms-ksa",
  "respond",
  "vercel",
  "cloud-flare",
  "figma",
  "chatgpt",
  "stc-ksa",
  "vodafone-business-bill",
  "google-suite",
  "google-one-100gb",
  "google-gemini",
  "google-cloud-firebase",
  "google-veo3-invoices",
  "elevnlaps",
  "lebara-e-sim",
  "whysms",
  "smsmisr",
];

const cancelledServiceIds = [
  "atlassian",
  "semrrush",
  "contapo",
  "cursor",
  "we-agreement",
  "zain",
];

const billingDashboardRows: DashboardRow[] = [
  {
    id: "adobe",
    service: "Adobe",
    email: "dr_islamns@appsanad.com / IT.egypt@megatrust.net",
    purpose: "Design, editing, and creative production tools",
    renewal: "17 / 31 monthly",
    baselineAmount: 5529,
    currency: "EGP",
  },
  {
    id: "atlassian",
    service: "Atlassian",
    email: "megatrust.tech@gmail.com",
    purpose: "Project management and technical team collaboration",
    renewal: "28 monthly",
    baselineAmount: 233,
    currency: "USD",
    notes: "Not required",
  },
  {
    id: "cloud-flare",
    service: "Cloudflare",
    email: "dr_islamns@hotmail.com",
    purpose: "Domain protection and cloud security",
    renewal: "17 monthly",
    baselineAmount: 10,
    currency: "USD",
  },
  {
    id: "cursor",
    service: "Cursor",
    email: "web@megatrust.net",
    purpose: "AI coding and development environment",
    renewal: "17 monthly",
    baselineAmount: 40,
    currency: "USD",
    notes: "Not required",
  },
  {
    id: "elevnlaps",
    service: "ElevenLabs",
    email: "IT.egypt@megatrust.net",
    purpose: "Voice generation and AI audio services",
    renewal: "27 monthly",
    baselineAmount: 22,
    currency: "USD",
  },
  {
    id: "figma",
    service: "Figma",
    email: "taskedinforever@gmail.com",
    purpose: "UI/UX design and prototype workflow",
    renewal: "27 monthly",
    baselineAmount: 35,
    currency: "USD",
  },
  {
    id: "google-cloud-firebase",
    service: "Google Cloud Firebase",
    email: "melesya.tech@gmail.com",
    purpose: "Apps, notifications, and cloud backend services",
    renewal: "30 monthly",
    baselineAmount: 65.95,
    currency: "USD",
  },
  {
    id: "google-one-100gb",
    service: "Google One 100GB",
    email: "DR Email",
    purpose: "Personal cloud storage",
    renewal: "5 monthly",
    baselineAmount: 750,
    currency: "EGP",
  },
  {
    id: "google-suite",
    service: "Google Workspace",
    email: "administrator@gmail.com",
    purpose: "Corporate email and collaboration services",
    renewal: "Active",
    baselineAmount: 0,
    currency: "EGP",
  },
  {
    id: "hetzner",
    service: "Hetzner",
    email: "K0247059023 / K1160897420",
    purpose: "Servers and data center hosting",
    renewal: "11 / 17 monthly",
    baselineAmount: 1600.29,
    currency: "EUR",
  },
  {
    id: "name-com",
    service: "Name.com",
    email: "with DR",
    purpose: "Domain reservation and renewal",
    renewal: "According to renewal date",
    baselineAmount: 0,
    currency: "EGP",
  },
  {
    id: "oursms-ksa",
    service: "OurSMS KSA",
    email: "Amr Roumesh Number",
    purpose: "Bulk SMS balance recharge",
    renewal: "Balance recharge",
    baselineAmount: 0,
    currency: "SAR",
  },
  {
    id: "respond",
    service: "Omnichannel Platform",
    email: "megatrust4037@gmail.com",
    purpose: "Omnichannel communication and support platform",
    renewal: "14 monthly",
    baselineAmount: 439,
    currency: "USD",
  },
  {
    id: "semrrush",
    service: "Semrush",
    email: "IT.egypt@megatrust.net",
    purpose: "SEO, competitor analysis, and marketing analytics",
    renewal: "11 monthly",
    baselineAmount: 279.94,
    currency: "USD",
    notes: "Not required",
  },
  {
    id: "sendgrid-twillo",
    service: "SendGrid / Twilio",
    email: "support@taskedin.net",
    purpose: "Email, OTP, and notification delivery",
    renewal: "1 monthly",
    baselineAmount: 19.95,
    currency: "USD",
  },
  {
    id: "stc-ksa",
    service: "STC KSA",
    email: "Amr Roumesh Number",
    purpose: "KSA telecom and business internet services",
    renewal: "23 monthly",
    baselineAmount: 10492.51,
    currency: "SAR",
    notes: "Variable monthly bill",
  },
  {
    id: "vodafone-business-bill",
    service: "Vodafone Business Bill",
    email: "1063332935",
    purpose: "Egypt corporate phone lines",
    renewal: "5 monthly",
    baselineAmount: 19200,
    currency: "EGP",
    notes: "Variable monthly bill",
  },
  {
    id: "whysms",
    service: "WhySMS",
    email: "ceo@megatrust.net",
    purpose: "Short SMS gateways and campaigns",
    renewal: "Balance recharge",
    baselineAmount: 0,
    currency: "EGP",
  },
  {
    id: "google-veo3-invoices",
    service: "Google VEO3",
    email: "megatrust.veo3@gmail.com",
    purpose: "AI content and media generation",
    renewal: "5 monthly",
    baselineAmount: 86,
    currency: "SAR",
  },
  {
    id: "vercel",
    service: "Vercel",
    email: "Deployment team",
    purpose: "Hosting and web app deployment",
    renewal: "27 yearly",
    baselineAmount: 0,
    currency: "USD",
  },
];

const defaultRates: FxRates = {
  EGP: 1,
  USD: 50.5,
  EUR: 54.5,
  SAR: 13.45,
};

const archivedSubscriptionsStorageKey = "megamatrix_archived_subscriptions_v1";
const adminDeletePassword = "REMOVED";

function getServiceHref(id: string) {
  return id === "hetzner"
    ? "/dashboard/invoices/service-invoices/hetzner"
    : `/invoices/service-invoices/${id}`;
}

function formatDashboardMoney(amount: number, currency: CurrencyCode) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "EGP" || currency === "SAR" ? 0 : 2,
  }).format(amount || 0);
}

function toEgp(amount: number, currency: CurrencyCode, rates: FxRates) {
  return (amount || 0) * (rates[currency] || 1);
}

function getInitials(name: string) {
  return name
    .replace(/[()]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function InvoiceInitial({ name }: { name: string }) {
  const initials = getInitials(name);

  return (
    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-200/15 bg-slate-800/70 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_18px_rgba(34,211,238,0.09)]">
      <span className="flex h-full w-full items-center justify-center rounded-lg bg-cyan-500/12 text-xs font-black text-cyan-100">
        {initials || "?"}
      </span>
    </div>
  );
}

export function SubscriptionsDashboard() {
  const router = useRouter();
  const [billingTab, setBillingTab] = useState<"active" | "cancelled">("active");
  const [fxRates, setFxRates] = useState<FxRates>(defaultRates);
  const [liveTotals, setLiveTotals] = useState<Record<string, LiveTotal>>({});
  const [archivedServiceIds, setArchivedServiceIds] = useState<string[]>([]);
  const [pendingArchiveService, setPendingArchiveService] = useState<SubscriptionItem | null>(null);
  const [archivePassword, setArchivePassword] = useState("");
  const [archiveError, setArchiveError] = useState("");
  const activeServices = activeServiceIds
    .filter((id) => !archivedServiceIds.includes(id))
    .map((id) => serviceInvoicesData.find((item) => item.id === id))
    .filter((item): item is (typeof serviceInvoicesData)[number] => Boolean(item));
  const cancelledServices = Array.from(new Set([...cancelledServiceIds, ...archivedServiceIds]))
    .map((id) => serviceInvoicesData.find((item) => item.id === id))
    .filter((item): item is (typeof serviceInvoicesData)[number] => Boolean(item));
  const visibleServices = billingTab === "active" ? activeServices : cancelledServices;

  const openServiceInvoice = (id: string) => {
    if (billingTab === "cancelled") return;
    router.push(getServiceHref(id));
  };

  const openArchiveModal = (service: SubscriptionItem) => {
    setPendingArchiveService(service);
    setArchivePassword("");
    setArchiveError("");
  };

  const closeArchiveModal = () => {
    setPendingArchiveService(null);
    setArchivePassword("");
    setArchiveError("");
  };

  const confirmArchiveService = () => {
    if (!pendingArchiveService) return;

    if (archivePassword !== adminDeletePassword) {
      setArchiveError("Admin password is incorrect. This subscription was not archived.");
      return;
    }

    const nextArchivedIds = Array.from(new Set([...archivedServiceIds, pendingArchiveService.id]));
    setArchivedServiceIds(nextArchivedIds);
    window.localStorage.setItem(archivedSubscriptionsStorageKey, JSON.stringify(nextArchivedIds));
    setBillingTab("cancelled");
    closeArchiveModal();
  };

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(archivedSubscriptionsStorageKey);
      const parsed = stored ? JSON.parse(stored) : [];
      if (Array.isArray(parsed)) {
        setArchivedServiceIds(parsed.filter((id) => typeof id === "string"));
      }
    } catch (error) {
      console.warn("Unable to load archived subscriptions.", error);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadFxRates() {
      try {
        const response = await fetch("https://open.er-api.com/v6/latest/USD", {
          cache: "no-store",
        });
        const data = await response.json();
        const egp = Number(data?.rates?.EGP);
        const eur = Number(data?.rates?.EUR);
        const sar = Number(data?.rates?.SAR);

        if (!isMounted || !egp) return;

        setFxRates({
          EGP: 1,
          USD: egp,
          EUR: eur ? egp / eur : defaultRates.EUR,
          SAR: sar ? egp / sar : defaultRates.SAR,
        });
      } catch (error) {
        console.warn("Unable to refresh FX rates for subscriptions dashboard.", error);
      }
    }

    loadFxRates();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadLiveSubscriptionTotals() {
      const today = new Date();
      const billingYear = today.getFullYear();
      const billingMonth = today.getMonth() + 1;
      const startOfMonth = new Date(billingYear, billingMonth - 1, 1).toISOString();
      const startOfNextMonth = new Date(billingYear, billingMonth, 1).toISOString();
      const nextTotals: Record<string, LiveTotal> = {};

      try {
        const { data: adobeInvoices } = await supabase
          .from("adobe_invoices")
          .select("amount_usd, paid_at")
          .gte("paid_at", startOfMonth)
          .lt("paid_at", startOfNextMonth);

        const adobeTotal = (adobeInvoices || []).reduce(
          (sum, invoice: any) => sum + Number(invoice.amount_usd || 0),
          0,
        );

        if (adobeTotal > 0) {
          nextTotals.adobe = {
            amount: adobeTotal,
            currency: "USD",
            source: "Live from Adobe page",
          };
        }
      } catch (error) {
        console.warn("Adobe live total unavailable.", error);
      }

      try {
        const { data: vodafoneRows } = await supabase
          .from("vodafone_monthly_billing")
          .select("package_price, extra_recharges, extra_recharge_cost")
          .eq("billing_year", billingYear)
          .eq("billing_month", billingMonth);

        const vodafoneTotal = (vodafoneRows || []).reduce((sum, row: any) => {
          const packagePrice = Number(row.package_price || 0);
          const extraCount = Number(row.extra_recharges || 0);
          const extraCost = Number(row.extra_recharge_cost || 0);
          return sum + packagePrice + extraCount * extraCost;
        }, 0);

        if (vodafoneTotal > 0) {
          nextTotals["vodafone-business-bill"] = {
            amount: vodafoneTotal,
            currency: "EGP",
            source: "Live from Vodafone page",
          };
        }
      } catch (error) {
        console.warn("Vodafone live total unavailable.", error);
      }

      try {
        const storedHetznerAccounts = window.localStorage.getItem("hetzner_accounts_v2");
        const accounts = storedHetznerAccounts ? JSON.parse(storedHetznerAccounts) : [];
        const hetznerTotal = Array.isArray(accounts)
          ? accounts.reduce((accountSum: number, account: any) => {
              const nodeSum = Array.isArray(account.nodes)
                ? account.nodes.reduce((nodesTotal: number, node: any) => {
                    const serverSum = Array.isArray(node.servers)
                      ? node.servers.reduce(
                          (serversTotal: number, server: any) =>
                            serversTotal + Number(server.monthlyUsd || server.priceUsd || 0),
                          0,
                        )
                      : 0;
                    return nodesTotal + serverSum;
                  }, 0)
                : 0;
              return accountSum + nodeSum;
            }, 0)
          : 0;

        if (hetznerTotal > 0) {
          nextTotals.hetzner = {
            amount: hetznerTotal,
            currency: "USD",
            source: "Live from Hetzner page",
          };
        }
      } catch (error) {
        console.warn("Hetzner live total unavailable.", error);
      }

      if (isMounted) {
        setLiveTotals(nextTotals);
      }
    }

    loadLiveSubscriptionTotals();

    return () => {
      isMounted = false;
    };
  }, []);

  const dashboardRows = useMemo(
    () =>
      billingDashboardRows.map((row) => {
        const live = liveTotals[row.id];
        return {
          ...row,
          effectiveAmount: live?.amount ?? row.baselineAmount,
          effectiveCurrency: live?.currency ?? row.currency,
          source: live?.source ?? "Baseline from billing sheet",
          isLive: Boolean(live),
        };
      }),
    [liveTotals],
  );

  const dashboardGrandTotalEgp = useMemo(
    () =>
      dashboardRows.reduce(
        (sum, row) => sum + toEgp(row.effectiveAmount, row.effectiveCurrency, fxRates),
        0,
      ),
    [dashboardRows, fxRates],
  );

  return (
    <section
      dir="ltr"
      className="min-h-[calc(100vh-8rem)] space-y-5 rounded-[2rem] border border-cyan-300/20 bg-slate-950/28 p-5 text-zinc-100 shadow-[0_30px_90px_rgba(0,0,0,0.22)] backdrop-blur-2xl sm:p-7"
    >
      <div className="rounded-3xl border border-cyan-300/20 bg-slate-950/55 p-6 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-2xl">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-100">
          <ReceiptText className="h-3.5 w-3.5" />
          Monthly Subscriptions & Invoices
        </p>
        <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
          Monthly Invoices Center
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-300">
          A clean workspace for scanning monthly billing services and opening each independent management page.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {headerCards.map((card) => {
          const Icon = card.icon;
          const isActive = billingTab === card.value;
          const count = card.value === "active" ? activeServices.length : cancelledServices.length;

          return (
            <button
              key={card.title}
              type="button"
              onClick={() => setBillingTab(card.value)}
              className={`group grid min-h-24 grid-cols-[auto_1fr_auto] items-center gap-4 rounded-2xl border p-4 text-left transition duration-200 ${
                isActive
                  ? "border-cyan-300/45 bg-cyan-500/10 shadow-[0_0_28px_rgba(34,211,238,0.11)]"
                  : "border-white/10 bg-slate-950/45 hover:border-cyan-300/35 hover:bg-slate-900/45"
              }`}
              aria-pressed={isActive}
            >
              <span
                className={`rounded-xl border p-2.5 ${
                  isActive
                    ? "border-cyan-300/35 bg-cyan-500/12 text-cyan-100"
                    : "border-rose-300/25 bg-rose-500/10 text-rose-100"
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-black text-white">{card.title}</span>
                <span className="mt-1 block text-xs text-zinc-400">{card.subtitle}</span>
              </span>
              <span className={`text-right font-mono text-xs font-bold ${isActive ? "text-cyan-100" : "text-rose-100"}`}>
                <span className="block">{isActive ? "Active" : "Open"}</span>
                <span className="mt-1 block text-2xl font-black text-white">{count}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-3xl border border-cyan-300/15 bg-slate-950/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_22px_70px_rgba(8,47,73,0.18)] backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-5">
          <div className="flex items-center gap-3 text-left">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-300/25 bg-cyan-500/10 text-cyan-100 shadow-[0_0_24px_rgba(34,211,238,0.12)]">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.24em] text-cyan-200">
                Billing dashboard
              </p>
              <h2 className="mt-1 text-xl font-black tracking-tight text-white">
                Monthly subscriptions live ledger
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Service names are linked to their own pages. Adobe, Hetzner, and Vodafone totals refresh from their workspaces.
              </p>
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 px-5 py-3 text-right">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-emerald-200">
              Estimated month total
            </p>
            <p className="mt-1 text-2xl font-black text-white">
              {formatDashboardMoney(dashboardGrandTotalEgp, "EGP")}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[940px] w-full text-left text-sm">
            <thead className="bg-slate-950/45 text-[11px] uppercase tracking-[0.14em] text-cyan-100/80">
              <tr>
                <th className="px-5 py-4 font-semibold">Service</th>
                <th className="px-5 py-4 font-semibold">User email / account</th>
                <th className="px-5 py-4 font-semibold">Usage purpose</th>
                <th className="px-5 py-4 font-semibold">Renewal</th>
                <th className="px-5 py-4 font-semibold">Monthly cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {dashboardRows.map((row) => (
                <tr
                  key={row.id}
                  className="group transition hover:bg-cyan-500/[0.04]"
                >
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      onClick={() => router.push(getServiceHref(row.id))}
                      className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/15 bg-cyan-500/5 px-3 py-2 text-sm font-black text-white transition hover:border-cyan-300/45 hover:bg-cyan-500/10 hover:text-cyan-100"
                    >
                      <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.9)]" />
                      {row.service}
                    </button>
                  </td>
                  <td className="max-w-[210px] px-5 py-4 text-xs font-semibold leading-5 text-zinc-300">
                    {row.email}
                  </td>
                  <td className="max-w-[280px] px-5 py-4 text-xs leading-5 text-zinc-400">
                    {row.purpose}
                  </td>
                  <td className="px-5 py-4 text-xs font-semibold text-zinc-300">
                    {row.renewal}
                  </td>
                  <td className="px-5 py-4">
                    <p className="font-mono text-sm font-black text-white">
                      {formatDashboardMoney(row.effectiveAmount, row.effectiveCurrency)}
                    </p>
                    <p className={`mt-1 text-[10px] font-semibold ${row.isLive ? "text-emerald-300" : "text-zinc-500"}`}>
                      {row.source}
                    </p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-3xl border border-cyan-300/15 bg-slate-950/45 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3 px-1 text-left">
          <div>
            <h2 className="text-lg font-bold text-white">
              {billingTab === "active" ? "Core Billing Accounts" : "Cancelled Accounts"}
            </h2>
            <p className="mt-1 text-sm text-zinc-500">
              {billingTab === "active"
                ? "Select an active service card to open its monthly invoice workspace."
                : "Cancelled accounts archive for historical review."}
            </p>
          </div>
          <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
            {visibleServices.length} services
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          {visibleServices.map((item) => {
            const isCancelledView = billingTab === "cancelled";

            return (
              <div
                key={item.id}
                className={`group relative min-h-[116px] overflow-hidden rounded-xl border p-3 text-center transition duration-200 ${
                  isCancelledView
                    ? "border-rose-300/15 bg-slate-950/28 opacity-80"
                    : "border-white/10 bg-slate-950/38 hover:-translate-y-0.5 hover:border-cyan-300/35 hover:bg-slate-900/55 hover:shadow-[0_18px_45px_rgba(8,145,178,0.12)]"
                }`}
              >
                <span className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/30 to-transparent opacity-0 transition group-hover:opacity-100" />
                {!isCancelledView && (
                  <button
                    type="button"
                    onClick={() => openArchiveModal(item)}
                    className="absolute right-2 top-2 z-10 rounded-lg border border-rose-300/20 bg-rose-500/10 p-1.5 text-rose-200 opacity-80 transition hover:border-rose-300/50 hover:bg-rose-500/20 hover:text-rose-100"
                    title="Archive subscription"
                    aria-label={`Archive ${item.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  disabled={isCancelledView}
                  onClick={() => openServiceInvoice(item.id)}
                  className={`block h-full w-full text-center ${isCancelledView ? "cursor-default" : "cursor-pointer"}`}
                >
                  <span className="mb-3 flex justify-center">
                    <InvoiceInitial name={item.name} />
                  </span>
                  <span className="line-clamp-2 block min-h-8 text-[11px] font-black leading-4 text-zinc-100 transition group-hover:text-white">
                    {item.name}
                  </span>
                  <span
                    className={`mt-2 inline-flex items-center gap-1 text-[10px] font-semibold ${
                      isCancelledView ? "text-rose-200" : "text-emerald-300"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isCancelledView
                          ? "bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.75)]"
                          : "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]"
                      }`}
                    />
                    {isCancelledView ? "Archived" : "Active"}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {pendingArchiveService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl">
          <div className="w-full max-w-md rounded-3xl border border-rose-300/20 bg-slate-950/90 p-6 text-left shadow-[0_30px_100px_rgba(0,0,0,0.45),0_0_45px_rgba(244,63,94,0.12)]">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-rose-300/25 bg-rose-500/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-rose-100">
              <Trash2 className="h-3.5 w-3.5" />
              Admin protected archive
            </p>
            <h3 className="text-2xl font-black text-white">
              Move {pendingArchiveService.name} to Cancelled Accounts?
            </h3>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              This will remove the subscription from Core Billing and place it in the Cancelled archive. Existing uploaded invoices and page data are not deleted.
            </p>

            <label className="mt-5 block text-xs font-bold uppercase tracking-[0.14em] text-zinc-400">
              Admin password
            </label>
            <input
              type="password"
              value={archivePassword}
              onChange={(event) => {
                setArchivePassword(event.target.value);
                setArchiveError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  confirmArchiveService();
                }
              }}
              className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm font-semibold text-white outline-none transition placeholder:text-zinc-600 focus:border-rose-300/45 focus:ring-2 focus:ring-rose-400/20"
              placeholder="Enter admin password"
              autoFocus
            />
            {archiveError && (
              <p className="mt-3 rounded-xl border border-rose-300/20 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-100">
                {archiveError}
              </p>
            )}

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={closeArchiveModal}
                className="rounded-xl border border-white/10 bg-slate-900/70 px-4 py-2 text-sm font-bold text-zinc-200 transition hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmArchiveService}
                className="rounded-xl border border-rose-300/30 bg-rose-500/15 px-4 py-2 text-sm font-black text-rose-100 transition hover:bg-rose-500/25 hover:shadow-[0_0_24px_rgba(244,63,94,0.18)]"
              >
                Confirm archive
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
