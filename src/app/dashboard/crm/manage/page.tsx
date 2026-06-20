"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Bot,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  Edit3,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Target,
  UserRoundCheck,
  Users2,
  X,
} from "lucide-react";
import { motion } from "framer-motion";

type CrmModule = "accounts" | "contacts" | "leads" | "opportunities";

type CrmRecord = {
  id: string;
  module: CrmModule;
  attributes: Record<string, unknown>;
  raw?: unknown;
};

type ModuleConfig = {
  key: CrmModule;
  label: string;
  suiteLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  statusField: string;
  statusOptions: string[];
  columns: Array<{
    key: string;
    label: string;
    fallback?: string[];
    format?: (value: unknown, row: CrmRecord) => string;
  }>;
  createFields: Array<{
    key: string;
    label: string;
    placeholder: string;
    type?: "text" | "number" | "email" | "tel";
  }>;
};

const moduleConfigs: ModuleConfig[] = [
  {
    key: "accounts",
    label: "Accounts",
    suiteLabel: "Corporate account entities",
    icon: Building2,
    accent: "cyan",
    statusField: "account_type",
    statusOptions: ["Customer", "Partner", "Prospect", "Vendor"],
    columns: [
      { key: "name", label: "Account Name" },
      { key: "account_type", label: "Type" },
      { key: "industry", label: "Industry" },
      { key: "phone_office", label: "Office Phone", fallback: ["phone"] },
      { key: "billing_address_city", label: "City", fallback: ["city"] },
    ],
    createFields: [
      { key: "name", label: "Account Name", placeholder: "Mega Trust KSA" },
      { key: "account_type", label: "Type", placeholder: "Customer" },
      { key: "industry", label: "Industry", placeholder: "Technology" },
      { key: "phone_office", label: "Phone", placeholder: "+966..." },
    ],
  },
  {
    key: "contacts",
    label: "Contacts",
    suiteLabel: "Active customer contacts",
    icon: Users2,
    accent: "emerald",
    statusField: "lead_source",
    statusOptions: ["Website", "Phone", "Campaign", "Referral"],
    columns: [
      { key: "name", label: "Contact Name", fallback: ["full_name"] },
      { key: "account_name", label: "Account" },
      { key: "phone_mobile", label: "Mobile", fallback: ["phone"] },
      { key: "email1", label: "Email", fallback: ["email"] },
      { key: "lead_source", label: "Source" },
    ],
    createFields: [
      { key: "first_name", label: "First Name", placeholder: "Fahad" },
      { key: "last_name", label: "Last Name", placeholder: "Al-Otaibi" },
      { key: "phone_mobile", label: "Mobile", placeholder: "+966...", type: "tel" },
      { key: "email1", label: "Email", placeholder: "client@example.com", type: "email" },
    ],
  },
  {
    key: "leads",
    label: "Leads",
    suiteLabel: "Pipeline intake",
    icon: Target,
    accent: "amber",
    statusField: "status",
    statusOptions: ["New", "Assigned", "In Process", "Converted", "Dead"],
    columns: [
      { key: "name", label: "Lead Name" },
      { key: "lead_source", label: "Lead Source" },
      { key: "status", label: "Status" },
      { key: "phone_mobile", label: "Mobile", fallback: ["phone"] },
      { key: "primary_address_city", label: "City", fallback: ["city"] },
    ],
    createFields: [
      { key: "first_name", label: "First Name", placeholder: "Yasser" },
      { key: "last_name", label: "Last Name", placeholder: "Al-Ghamdi" },
      { key: "phone_mobile", label: "Mobile", placeholder: "+966...", type: "tel" },
      { key: "lead_source", label: "Lead Source", placeholder: "Campaign" },
      { key: "status", label: "Status", placeholder: "New" },
    ],
  },
  {
    key: "opportunities",
    label: "Opportunities",
    suiteLabel: "Revenue deals",
    icon: BriefcaseBusiness,
    accent: "violet",
    statusField: "sales_stage",
    statusOptions: [
      "Prospecting",
      "Qualification",
      "Proposal/Price Quote",
      "Negotiation/Review",
      "Closed Won",
      "Closed Lost",
    ],
    columns: [
      { key: "name", label: "Opportunity" },
      { key: "account_name", label: "Account" },
      { key: "sales_stage", label: "Deal Stage" },
      {
        key: "amount",
        label: "Revenue Amount",
        format: (value) =>
          new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "SAR",
            maximumFractionDigits: 0,
          }).format(Number(value || 0)),
      },
      { key: "date_closed", label: "Close Date" },
    ],
    createFields: [
      { key: "name", label: "Opportunity Name", placeholder: "Fleet Dash Cam Deal" },
      { key: "account_name", label: "Account", placeholder: "KSA Customer" },
      { key: "sales_stage", label: "Stage", placeholder: "Prospecting" },
      { key: "amount", label: "Amount", placeholder: "25000", type: "number" },
    ],
  },
];

const accentClasses: Record<string, string> = {
  cyan: "border-cyan-300/30 bg-cyan-500/10 text-cyan-100",
  emerald: "border-emerald-300/30 bg-emerald-500/10 text-emerald-100",
  amber: "border-amber-300/30 bg-amber-500/10 text-amber-100",
  violet: "border-violet-300/30 bg-violet-500/10 text-violet-100",
};

function getAttribute(record: CrmRecord, key: string, fallbacks: string[] = []) {
  const keys = [key, ...fallbacks];
  for (const item of keys) {
    const value = record.attributes[item];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return value;
    }
  }

  if (key === "name") {
    const firstName = String(record.attributes.first_name || "");
    const lastName = String(record.attributes.last_name || "");
    const joined = `${firstName} ${lastName}`.trim();
    if (joined) return joined;
  }

  return "";
}

function getPhone(record: CrmRecord) {
  return String(
    getAttribute(record, "phone_mobile", [
      "phone",
      "mobile",
      "phone_work",
      "phone_office",
      "phone_home",
    ]) || "",
  );
}

function getDisplayName(record: CrmRecord) {
  return String(getAttribute(record, "name", ["full_name", "account_name"]) || "CRM Record");
}

export default function CrmManagePage() {
  const [activeModule, setActiveModule] = useState<CrmModule>("accounts");
  const [recordsByModule, setRecordsByModule] = useState<Record<CrmModule, CrmRecord[]>>({
    accounts: [],
    contacts: [],
    leads: [],
    opportunities: [],
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<Record<string, string>>({});
  const [whatsAppRecord, setWhatsAppRecord] = useState<CrmRecord | null>(null);
  const [whatsAppMessage, setWhatsAppMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const activeConfig =
    moduleConfigs.find((config) => config.key === activeModule) || moduleConfigs[0];
  const activeRecords = recordsByModule[activeModule];

  const stats = useMemo(() => {
    const opportunitiesValue = recordsByModule.opportunities.reduce((total, record) => {
      return total + Number(record.attributes.amount || 0);
    }, 0);

    return [
      {
        label: "Total Accounts",
        value: recordsByModule.accounts.length,
        icon: Building2,
        className: "border-cyan-300/25 bg-cyan-500/10 text-cyan-100",
      },
      {
        label: "Active Contacts",
        value: recordsByModule.contacts.length,
        icon: UserRoundCheck,
        className: "border-emerald-300/25 bg-emerald-500/10 text-emerald-100",
      },
      {
        label: "Leads Pipeline",
        value: recordsByModule.leads.length,
        icon: Target,
        className: "border-amber-300/25 bg-amber-500/10 text-amber-100",
      },
      {
        label: "Opportunities Value",
        value: new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "SAR",
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(opportunitiesValue),
        icon: BriefcaseBusiness,
        className: "border-violet-300/25 bg-violet-500/10 text-violet-100",
      },
    ];
  }, [recordsByModule]);

  async function fetchModule(module: CrmModule) {
    setIsLoading(true);
    setStatusMessage("");

    try {
      const response = await fetch(`/api/crm/${module}`, { cache: "no-store" });
      const payload = (await response.json()) as {
        ok: boolean;
        records?: CrmRecord[];
        message?: string;
      };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || `Unable to load ${module}`);
      }

      setRecordsByModule((current) => ({
        ...current,
        [module]: payload.records || [],
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown CRM loading error";
      setStatusMessage(message);
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void fetchModule(activeModule);
  }, [activeModule]);

  useEffect(() => {
    moduleConfigs.forEach((config) => {
      if (config.key !== activeModule) void fetchModule(config.key);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreateModal() {
    const seed = activeConfig.createFields.reduce<Record<string, string>>((acc, field) => {
      acc[field.key] = "";
      return acc;
    }, {});
    setCreateForm(seed);
    setIsCreateOpen(true);
  }

  async function handleCreateRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage("");

    try {
      const response = await fetch(`/api/crm/${activeModule}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attributes: createForm }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        record?: CrmRecord;
        message?: string;
      };

      if (!response.ok || !payload.ok || !payload.record) {
        throw new Error(payload.message || "Unable to create CRM record");
      }

      setRecordsByModule((current) => ({
        ...current,
        [activeModule]: [payload.record as CrmRecord, ...current[activeModule]],
      }));
      setIsCreateOpen(false);
      setStatusMessage("CRM record created successfully.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown create error";
      setStatusMessage(message);
    }
  }

  async function handleStatusChange(record: CrmRecord, value: string) {
    setStatusMessage("");
    const patch = { [activeConfig.statusField]: value };

    setRecordsByModule((current) => ({
      ...current,
      [activeModule]: current[activeModule].map((item) =>
        item.id === record.id
          ? { ...item, attributes: { ...item.attributes, ...patch } }
          : item,
      ),
    }));

    try {
      const response = await fetch(`/api/crm/${activeModule}/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attributes: patch }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to update CRM status");
      }

      setStatusMessage("Status updated in SuiteCRM.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown update error";
      setStatusMessage(message);
      void fetchModule(activeModule);
    }
  }

  async function handleWhatsAppSend() {
    if (!whatsAppRecord) return;
    setStatusMessage("");

    try {
      const response = await fetch("/api/crm/whatsapp-notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: getPhone(whatsAppRecord),
          name: getDisplayName(whatsAppRecord),
          message: whatsAppMessage,
        }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to send WhatsApp message");
      }

      setWhatsAppRecord(null);
      setWhatsAppMessage("");
      setStatusMessage("WhatsApp message sent successfully.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown WhatsApp error";
      setStatusMessage(message);
    }
  }

  return (
    <div className="space-y-6 text-slate-100">
      <section className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.12)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.04)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative">
          <Link
            href="/dashboard/crm"
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to CRM Gateway
          </Link>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-cyan-100">
            <Bot className="h-3.5 w-3.5" />
            SuiteCRM V8 Control Center
          </p>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-3xl font-black text-white sm:text-5xl">
                CRM Management Hub
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
                Centralized SuiteCRM workspace for Accounts, Contacts, Leads, Opportunities,
                status control, and WhatsApp quick actions through Evolution API.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void fetchModule(activeModule)}
                className="inline-flex items-center gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-500/10 px-4 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-500/20"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-4 py-3 text-sm font-black text-emerald-100 transition hover:bg-emerald-500/25"
              >
                <Plus className="h-4 w-4" />
                New {activeConfig.label.slice(0, -1)}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {stats.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={`rounded-3xl border p-5 backdrop-blur-xl ${item.className}`}
            >
              <div className="flex items-center justify-between">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] opacity-80">
                  {item.label}
                </p>
                <Icon className="h-5 w-5" />
              </div>
              <p className="mt-5 text-3xl font-black text-white">{item.value}</p>
              <p className="mt-2 inline-flex items-center gap-2 text-xs font-bold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Live SuiteCRM bridge
              </p>
            </div>
          );
        })}
      </section>

      {statusMessage && (
        <div className="rounded-3xl border border-amber-300/25 bg-amber-500/10 px-5 py-4 text-sm font-semibold text-amber-100">
          {statusMessage}
        </div>
      )}

      <section className="rounded-3xl border border-white/10 bg-slate-950/65 p-4 backdrop-blur-2xl">
        <div className="mb-5 grid gap-3 md:grid-cols-4">
          {moduleConfigs.map((config) => {
            const Icon = config.icon;
            const isActive = activeModule === config.key;
            return (
              <button
                key={config.key}
                type="button"
                onClick={() => setActiveModule(config.key)}
                className={`rounded-2xl border p-4 text-left transition ${
                  isActive
                    ? accentClasses[config.accent]
                    : "border-white/10 bg-white/[0.035] text-slate-300 hover:border-cyan-300/30 hover:bg-cyan-500/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon className="h-5 w-5" />
                  <span className="rounded-full border border-white/10 bg-slate-950/55 px-2 py-0.5 text-[11px]">
                    {recordsByModule[config.key].length}
                  </span>
                </div>
                <p className="mt-4 text-lg font-black text-white">{config.label}</p>
                <p className="mt-1 text-xs text-slate-400">{config.suiteLabel}</p>
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-3xl border border-white/10 bg-slate-950/70">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                {activeConfig.label} Data Grid
              </p>
              <h2 className="mt-1 text-xl font-black text-white">
                {activeConfig.label} Records
              </h2>
            </div>
            {isLoading && <Loader2 className="h-5 w-5 animate-spin text-cyan-200" />}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-white/[0.035] text-xs uppercase tracking-[0.12em] text-slate-400">
                <tr>
                  {activeConfig.columns.map((column) => (
                    <th key={column.key} className="px-5 py-4 font-bold">
                      {column.label}
                    </th>
                  ))}
                  <th className="px-5 py-4 font-bold">Quick Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeRecords.map((record) => (
                  <tr
                    key={record.id}
                    className="border-t border-white/10 transition hover:bg-cyan-500/[0.045]"
                  >
                    {activeConfig.columns.map((column) => {
                      const value = getAttribute(record, column.key, column.fallback);
                      return (
                        <td key={column.key} className="px-5 py-4 text-slate-200">
                          {column.format ? column.format(value, record) : String(value || "-")}
                        </td>
                      );
                    })}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setWhatsAppRecord(record);
                            setWhatsAppMessage(
                              `Hello ${getDisplayName(record)}, this is MegaTrust CRM support.`,
                            );
                          }}
                          disabled={!getPhone(record)}
                          className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <MessageCircle className="h-4 w-4" />
                          WhatsApp
                        </button>
                        <select
                          value={String(getAttribute(record, activeConfig.statusField) || "")}
                          onChange={(event) =>
                            void handleStatusChange(record, event.target.value)
                          }
                          className="rounded-xl border border-white/10 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-slate-100 outline-none transition focus:border-cyan-300/50"
                        >
                          <option value="">Set Status</option>
                          {activeConfig.statusOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!isLoading && activeRecords.length === 0 && (
            <div className="p-10 text-center text-sm text-slate-400">
              No {activeConfig.label.toLowerCase()} records loaded yet.
            </div>
          )}
        </div>
      </section>

      {isCreateOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsCreateOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateRecord}
            className="w-full max-w-2xl rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(34,211,238,0.18)]"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                  Create SuiteCRM Record
                </p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  New {activeConfig.label.slice(0, -1)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {activeConfig.createFields.map((field) => (
                <label key={field.key} className="text-sm font-bold text-slate-200">
                  {field.label}
                  <input
                    type={field.type || "text"}
                    value={createForm[field.key] || ""}
                    onChange={(event) =>
                      setCreateForm((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                  />
                </label>
              ))}
            </div>

            <button
              type="submit"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
            >
              <Edit3 className="h-4 w-4" />
              Create in SuiteCRM
            </button>
          </form>
        </motion.div>
      )}

      {whatsAppRecord && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWhatsAppRecord(null);
          }}
        >
          <div className="w-full max-w-xl rounded-3xl border border-emerald-300/25 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(16,185,129,0.18)]">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-300">
                  Evolution API Quick Message
                </p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  WhatsApp to {getDisplayName(whatsAppRecord)}
                </h3>
                <p className="mt-1 text-sm text-slate-400">{getPhone(whatsAppRecord)}</p>
              </div>
              <button
                type="button"
                onClick={() => setWhatsAppRecord(null)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              value={whatsAppMessage}
              onChange={(event) => setWhatsAppMessage(event.target.value)}
              rows={5}
              className="w-full rounded-2xl border border-emerald-300/20 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-emerald-300/60"
            />

            <button
              type="button"
              onClick={() => void handleWhatsAppSend()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
            >
              <Send className="h-4 w-4" />
              Send WhatsApp Message
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
}
