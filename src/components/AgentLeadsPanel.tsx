"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MapPin, PhoneCall, RefreshCw, Target } from "lucide-react";

type AgentLead = {
  id: string;
  name: string;
  phone: string;
  city?: string;
  status?: string;
  description?: string;
};

type AgentLeadsPanelProps = {
  agentUsername: string;
  onCall: (phone: string) => void;
  isCallDisabled?: boolean;
  language: "ar" | "en";
};

const copy = {
  ar: {
    title: "ليدز الـ CRM المسندة لك",
    subtitle: "الأرقام المعيّنة عليك من الـ CRM — اضغط اتصال للطلب فوراً",
    refresh: "تحديث",
    empty: "لا توجد ليدز مسندة لك حالياً.",
    failed: "تعذّر تحميل الليدز.",
    call: "اتصال",
    noPhone: "بدون رقم",
    status: "الحالة",
  },
  en: {
    title: "Your assigned CRM leads",
    subtitle: "Numbers assigned to you from the CRM — click call to dial instantly",
    refresh: "Refresh",
    empty: "No leads are assigned to you yet.",
    failed: "Could not load leads.",
    call: "Call",
    noPhone: "No number",
    status: "Status",
  },
} as const;

export function AgentLeadsPanel({
  agentUsername,
  onCall,
  isCallDisabled,
  language,
}: AgentLeadsPanelProps) {
  const t = copy[language];
  const [leads, setLeads] = useState<AgentLead[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const fetchLeads = useCallback(async () => {
    if (!agentUsername) return;
    setIsLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/crm/leads?agent=${encodeURIComponent(agentUsername)}&limit=300`,
        { cache: "no-store" },
      );
      const payload = (await response.json()) as {
        ok: boolean;
        leads?: AgentLead[];
        message?: string;
      };
      if (!response.ok || !payload.ok) throw new Error(payload.message || t.failed);
      setLeads(Array.isArray(payload.leads) ? payload.leads : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.failed);
      setLeads([]);
    } finally {
      setIsLoading(false);
    }
  }, [agentUsername, t.failed]);

  useEffect(() => {
    void fetchLeads();
  }, [fetchLeads]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-[var(--b-800)]">{t.title}</p>
          <p className="text-xs text-slate-500">{t.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void fetchLeads()}
          disabled={isLoading}
          className="mobile-touch inline-flex shrink-0 items-center gap-2 rounded-xl border border-[var(--b-200)] bg-[var(--b-50)] px-3 py-2 text-xs font-bold text-[var(--b-700)] transition hover:bg-[var(--b-100)] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          {t.refresh}
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          {error}
        </div>
      )}

      {isLoading && leads.length === 0 && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white p-7 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> ...
        </div>
      )}

      {!isLoading && leads.length === 0 && !error && (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-7 text-center text-sm text-slate-500">
          {t.empty}
        </div>
      )}

      <div className="space-y-2">
        {leads.map((lead) => (
          <div
            key={lead.id}
            className="flex max-w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-[var(--b-200)] hover:shadow-md sm:rounded-2xl sm:p-4"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Target className="h-4 w-4 shrink-0 text-[var(--b-600)]" />
                <span className="truncate text-sm font-black text-slate-800">{lead.name || "—"}</span>
                {lead.status && (
                  <span className="rounded-full border border-[var(--b-200)] bg-[var(--b-50)] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[var(--b-800)]">
                    {lead.status}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="font-mono font-bold text-slate-700" dir="ltr">
                  {lead.phone || t.noPhone}
                </span>
                {lead.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" />
                    {lead.city}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => lead.phone && onCall(lead.phone)}
              disabled={!lead.phone || isCallDisabled}
              className="mobile-touch inline-flex shrink-0 items-center gap-2 rounded-xl border border-[var(--b-300)] bg-[var(--b-600)] px-4 py-2.5 text-sm font-black text-white transition active:scale-[0.98] hover:bg-[var(--b-700)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <PhoneCall className="h-4 w-4" />
              {t.call}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
