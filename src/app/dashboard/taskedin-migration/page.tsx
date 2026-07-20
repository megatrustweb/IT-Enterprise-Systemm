"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Copy,
  DatabaseZap,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Webhook,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";
import { supabase } from "@/lib/supabase";

type SyncTargetId = "employees" | "assets" | "tickets" | "subscriptions";
type SchemaTab = "employees" | "assets" | "tickets";

type IntegrationConfig = {
  id: SyncTargetId;
  apiKey: string;
  webhookUrl: string;
  isActive: boolean;
};

const baseUrl = "https://api.megatrust-ops.com/v1/sync";

const schemaPayloads: Record<SchemaTab, Record<string, unknown>> = {
  employees: {
    first_name: "string",
    full_name: "string",
    email_company: "string",
    email_personal: "string",
    phone_eg: "01xxxxxxxxx",
    phone_sa: "05xxxxxxxx",
    job_title: "string",
    department_id: 1,
  },
  assets: {
    asset_name: "string",
    asset_tag: "IT-LAP-001",
    serial_number: "string",
    category: "string",
    manufacturer: "string",
    model: "string",
    specs: "CPU | RAM | Storage",
    status: "في المخزن",
    employee_id: null,
  },
  tickets: {
    title: "string",
    requester_email: "string",
    priority: "low | medium | high | critical",
    status: "open",
    category: "network | hardware | software",
    description: "string",
  },
};

const makeApiKey = (id: SyncTargetId) => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 28);
  const prefix: Record<SyncTargetId, string> = {
    employees: "emp",
    assets: "ast",
    tickets: "tkt",
    subscriptions: "sub",
  };

  return `mt_live_${prefix[id]}_${token}`;
};

const maskKey = (key: string) => {
  if (!key) return "mt_live_••••••••••••";
  return `${key.slice(0, 12)}••••••••${key.slice(-4)}`;
};

export default function TaskedinMigrationPage() {
  const { language } = useLanguage();
  const [activeSchemaTab, setActiveSchemaTab] = useState<SchemaTab>("employees");
  const [toast, setToast] = useState("");
  const [savingTarget, setSavingTarget] = useState<SyncTargetId | null>(null);
  const [configs, setConfigs] = useState<IntegrationConfig[]>([
    { id: "employees", apiKey: "", webhookUrl: "", isActive: true },
    { id: "assets", apiKey: "", webhookUrl: "", isActive: true },
    { id: "tickets", apiKey: "", webhookUrl: "", isActive: false },
    { id: "subscriptions", apiKey: "", webhookUrl: "", isActive: false },
  ]);

  const isAr = language === "ar";

  const syncTargets = useMemo(
    () => [
      {
        id: "employees" as const,
        title: isAr ? "الموظفين" : "Employees",
        endpoint: "/employees",
        icon: ShieldCheck,
        tone: "text-cyan-300",
      },
      {
        id: "assets" as const,
        title: isAr ? "المخازن والعهدة" : "Assets & Custody",
        endpoint: "/assets",
        icon: DatabaseZap,
        tone: "text-violet-300",
      },
      {
        id: "tickets" as const,
        title: isAr ? "الدعم الفني" : "IT Support",
        endpoint: "/tickets",
        icon: Webhook,
        tone: "text-amber-300",
      },
      {
        id: "subscriptions" as const,
        title: isAr ? "الاشتراكات" : "Subscriptions",
        endpoint: "/subscriptions",
        icon: RefreshCw,
        tone: "text-emerald-300",
      },
    ],
    [isAr]
  );

  const schemaCode = JSON.stringify(schemaPayloads[activeSchemaTab], null, 2);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
  };

  const copyText = async (value: string, message: string) => {
    await navigator.clipboard.writeText(value);
    showToast(message);
  };

  const persistConfig = async (config: IntegrationConfig) => {
    setSavingTarget(config.id);

    const { error } = await supabase.from("taskedin_api_integrations").upsert(
      {
        sync_target: config.id,
        api_key: config.apiKey,
        webhook_url: config.webhookUrl || null,
        is_active: config.isActive,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "sync_target" }
    );

    setSavingTarget(null);

    if (error) {
      showToast(
        isAr
          ? "تم تحديث الواجهة محلياً. أنشئ جدول taskedin_api_integrations لحفظها في Supabase."
          : "Updated locally. Create taskedin_api_integrations table to persist in Supabase."
      );
      return;
    }

    showToast(isAr ? "تم حفظ إعدادات التكامل" : "Integration settings saved");
  };

  const updateConfig = (id: SyncTargetId, patch: Partial<IntegrationConfig>) => {
    setConfigs((prev) =>
      prev.map((config) =>
        config.id === id ? { ...config, ...patch } : config
      )
    );
  };

  const generateKey = async (id: SyncTargetId) => {
    const nextKey = makeApiKey(id);
    let nextConfig: IntegrationConfig | undefined;

    setConfigs((prev) =>
      prev.map((config) => {
        if (config.id !== id) return config;
        nextConfig = { ...config, apiKey: nextKey };
        return nextConfig;
      })
    );

    await persistConfig(
      nextConfig ?? {
        id,
        apiKey: nextKey,
        webhookUrl: "",
        isActive: true,
      }
    );
  };

  const toggleTarget = async (id: SyncTargetId) => {
    const current = configs.find((config) => config.id === id);
    if (!current) return;
    const next = { ...current, isActive: !current.isActive };

    updateConfig(id, { isActive: next.isActive });
    await persistConfig(next);
  };

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="fixed left-1/2 top-6 z-[90] -translate-x-1/2 rounded-2xl border border-cyan-300/30 bg-slate-950/90 px-5 py-3 text-sm text-cyan-100 shadow-[0_0_30px_rgba(34,211,238,0.2)] backdrop-blur-2xl"
          >
            <span className="inline-flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4" />
              {toast}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.12)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(167,139,250,0.06)_1px,transparent_1px)] bg-[size:30px_30px] opacity-40" />
        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.95)]" />
              {isAr
                ? "بوابة المزامنة نشطة | API Gateway Online"
                : "API Gateway Online | Sync Gateway Active"}
            </p>
            <h1 className="neon-title text-2xl font-bold tracking-tight text-white sm:text-4xl">
              {isAr
                ? "بوابة المطورين وجسر ربط Taskedin | Taskedin API Gateway"
                : "Developer Portal & Taskedin Bridge | Taskedin API Gateway"}
            </h1>
            <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-200/90">
              {isAr
                ? "المنصة المركزية لإنشاء مفاتيح الـ API وتوثيق Payload المزامنة الحية لربط الأنظمة."
                : "The central platform for API key generation and live sync payload documentation between systems."}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100 shadow-[0_0_24px_rgba(16,185,129,0.16)]">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              {isAr ? "حالة الاتصال مستقرة" : "Stable connection"}
            </span>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-cyan-100">
          <Link2 className="h-4 w-4" />
          {isAr ? "إعدادات الرابط الأساسي" : "Base Configuration"}
        </div>
        <div className="flex flex-col gap-3 rounded-2xl border border-cyan-300/20 bg-slate-950/80 p-3 sm:flex-row sm:items-center">
          <input
            readOnly
            value={baseUrl}
            className="min-w-0 flex-1 bg-transparent px-2 py-2 font-mono text-sm text-slate-100 outline-none"
          />
          <button
            type="button"
            onClick={() =>
              copyText(
                baseUrl,
                isAr ? "تم نسخ رابط الـ Base URL" : "Base URL copied"
              )
            }
            className="rounded-xl border border-cyan-300/35 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-100 transition hover:bg-cyan-500/20"
          >
            <span className="inline-flex items-center gap-2">
              <Copy className="h-4 w-4" />
              {isAr ? "نسخ" : "Copy"}
            </span>
          </button>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-4 rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <KeyRound className="h-5 w-5 text-cyan-300" />
              {isAr
                ? "مصفوفة التحكم والمفاتيح"
                : "Control Matrix & API Keys"}
            </h2>
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
              {syncTargets.length} {isAr ? "مسارات مزامنة" : "sync targets"}
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {syncTargets.map((target) => {
              const Icon = target.icon;
              const config = configs.find((item) => item.id === target.id)!;
              const isSaving = savingTarget === target.id;

              return (
                <motion.div
                  key={target.id}
                  layout
                  className="rounded-3xl border border-white/10 bg-white/[0.04] p-4 shadow-[0_0_24px_rgba(2,6,23,0.35)]"
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="mb-2 inline-flex items-center gap-2">
                        <Icon className={`h-5 w-5 ${target.tone}`} />
                        <h3 className="font-bold text-white">{target.title}</h3>
                      </div>
                      <p className="font-mono text-xs text-cyan-300">
                        {baseUrl}
                        {target.endpoint}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleTarget(target.id)}
                      className={`relative h-7 w-14 rounded-full border transition ${
                        config.isActive
                          ? "border-cyan-300/50 bg-cyan-400/25 shadow-[0_0_18px_rgba(34,211,238,0.2)]"
                          : "border-white/15 bg-slate-800"
                      }`}
                      aria-label={isAr ? "تغيير الحالة" : "Toggle status"}
                    >
                      <span
                        className={`absolute top-1 h-5 w-5 rounded-full bg-white transition ${
                          config.isActive
                            ? isAr
                              ? "right-8"
                              : "left-8"
                            : isAr
                              ? "right-1"
                              : "left-1"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <p className="mb-1 text-xs text-slate-400">
                        {isAr ? "مفتاح API" : "API Key"}
                      </p>
                      <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/80 p-2">
                        <span className="min-w-0 flex-1 truncate font-mono text-sm text-slate-100">
                          {maskKey(config.apiKey)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(
                              config.apiKey || "mt_live_••••••••••••",
                              isAr ? "تم نسخ المفتاح" : "API key copied"
                            )
                          }
                          className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-cyan-200"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => generateKey(target.id)}
                      disabled={isSaving}
                      className="w-full rounded-2xl border border-violet-300/35 bg-violet-500/10 px-4 py-2.5 text-sm font-semibold text-violet-100 transition hover:-translate-y-0.5 hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="inline-flex items-center justify-center gap-2">
                        {isSaving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                        {isAr
                          ? "توليد مفتاح جديد | Generate API Key"
                          : "Generate API Key | توليد مفتاح جديد"}
                      </span>
                    </button>

                    <label className="block">
                      <span className="mb-1 block text-xs text-slate-400">
                        {isAr
                          ? "رابط Webhook القادم من Taskedin"
                          : "Taskedin incoming webhook URL"}
                      </span>
                      <input
                        value={config.webhookUrl}
                        onChange={(event) =>
                          updateConfig(target.id, {
                            webhookUrl: event.target.value,
                          })
                        }
                        onBlur={() => persistConfig(config)}
                        placeholder="https://taskedin.app/webhooks/..."
                        className="w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-300/60 focus:shadow-[0_0_22px_rgba(34,211,238,0.16)]"
                      />
                    </label>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <Terminal className="h-5 w-5 text-emerald-300" />
              {isAr
                ? "كتيب المطور والـ JSON Playground"
                : "Developer Manual & JSON Playground"}
            </h2>
          </div>

          <div className="mb-4 flex flex-wrap gap-2">
            {[
              ["employees", isAr ? "Employees JSON" : "Employees JSON"],
              ["assets", isAr ? "Assets JSON" : "Assets JSON"],
              ["tickets", isAr ? "Tickets JSON" : "Tickets JSON"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSchemaTab(id as SchemaTab)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  activeSchemaTab === id
                    ? "border-cyan-300/60 bg-cyan-500/15 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.16)]"
                    : "border-white/10 bg-white/[0.04] text-slate-300 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-3xl border border-cyan-300/15 bg-[#020617] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
            <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.04] px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
              <span className="ms-auto inline-flex items-center gap-2 text-xs text-slate-400">
                <Code2 className="h-4 w-4" />
                schema.json
              </span>
            </div>
            <pre className="max-h-[460px] overflow-auto p-5 text-left font-mono text-sm leading-7 text-cyan-100">
              <code>{schemaCode}</code>
            </pre>
          </div>

          <button
            type="button"
            onClick={() =>
              copyText(
                schemaCode,
                isAr ? "تم نسخ Schema الكود" : "Schema code copied"
              )
            }
            className="mt-4 w-full rounded-2xl border border-cyan-300/35 bg-cyan-500/10 px-4 py-3 text-sm font-bold text-cyan-100 transition hover:-translate-y-0.5 hover:bg-cyan-500/20 hover:shadow-[0_0_24px_rgba(34,211,238,0.18)]"
          >
            <span className="inline-flex items-center justify-center gap-2">
              <Copy className="h-4 w-4" />
              {isAr ? "نسخ الـ Schema الكود" : "Copy Schema Code"}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
