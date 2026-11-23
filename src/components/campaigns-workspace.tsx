"use client";

/**
 * WhatsApp Campaigns page (owner's manager dashboard, Hoda's and Nessren's MegaChat, the
 * moderation page, /dashboard/crm/campaigns). Two views:
 *  - "follow": every campaign and what it actually did (campaign-monitor.tsx), refreshed
 *    every 10–15 s while the page is open;
 *  - "new": the launcher (campaign-composer.tsx), same sending logic as before.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, Megaphone, MessageCircleReply, Plus, Radio, RefreshCw, Send } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import type { CampaignStats, CampaignStatsResponse, CampaignStatsTotals } from "@/lib/campaign-stats";
import { CW_CSS, fmtAgo, fmtNum, fmtPct } from "@/components/campaign-ui";
import { CampaignMonitor, MONITOR_CSS } from "@/components/campaign-monitor";
import { CampaignComposer, COMPOSER_CSS, type TemplateInfo } from "@/components/campaign-composer";

const PAGE_CSS = `
.cw .cw-hero{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;padding:20px 22px}
.cw .cw-hero-icon{width:46px;height:46px;border-radius:14px;display:inline-flex;align-items:center;justify-content:center;background:var(--cw-accent-soft);color:var(--cw-accent);flex:none}
.cw .cw-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
@media (max-width:900px){.cw .cw-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cw .cw-kpi{padding:16px 18px}
.cw .cw-kpi-label{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;color:var(--cw-text-2)}
.cw .cw-kpi-value{margin-top:8px;font-size:28px;font-weight:700;line-height:1.1}
.cw .cw-kpi-sub{margin-top:4px;font-size:12px;font-weight:600;color:var(--cw-muted)}
`;

type LegacyCampaign = {
  id: string;
  name: string;
  brand: string | null;
  status: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  created_at?: string;
  created_by?: string | null;
};

/** If the stats endpoint can't answer, the plain campaign list still shows progress. */
function fromLegacy(c: LegacyCampaign): CampaignStats {
  const pending = Math.max(0, c.total - c.sent - c.failed);
  return {
    id: c.id,
    name: c.name,
    brand: c.brand,
    status: c.status,
    createdBy: c.created_by || null,
    createdByName: null,
    createdAt: c.created_at || null,
    updatedAt: null,
    kind: "text",
    templateName: null,
    message: null,
    carousel: null,
    audience: c.total + c.skipped,
    coldFiltered: c.skipped,
    counts: { pending, sent: c.sent, failed: c.failed, skipped: 0 },
    delivery: { sent: 0, delivered: 0, read: 0, failed: 0, unknown: c.sent },
    replied: 0,
    replyWindowHours: 72,
    startedAt: null,
    lastActivityAt: null,
    finishedAt: null,
    lastHour: 0,
    etaAt: null,
    hourly: [],
    bucketHours: 1,
    errors: [],
    recent: [],
    alert: null,
    computedAt: new Date().toISOString(),
    partial: "legacy",
  };
}

export function CampaignsWorkspace() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = useCallback((ar: string, en: string) => (isAr ? ar : en), [isAr]);

  const [view, setView] = useState<"follow" | "new">("follow");
  const [campaigns, setCampaigns] = useState<CampaignStats[]>([]);
  const [totals, setTotals] = useState<CampaignStatsTotals | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [canControl, setCanControl] = useState(true);
  const inflight = useRef(false);

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/whatsapp/campaign/stats", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as CampaignStatsResponse | null;
      if (res.ok && j?.ok) {
        setCampaigns(j.campaigns);
        setTotals(j.totals);
        setFailed(false);
      } else {
        const legacy = await fetch("/api/whatsapp/campaign", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
        if (legacy?.ok) {
          setCampaigns((legacy.campaigns || []).map(fromLegacy));
          setTotals(null);
          setFailed(false);
        } else setFailed(true);
      }
      setFetchedAt(Date.now());
    } catch {
      setFailed(true);
    } finally {
      inflight.current = false;
      setLoading(false);
      setLoaded(true);
    }
  }, []);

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

  useEffect(() => {
    void load();
    void loadTemplates();
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((s) => {
        if (!s?.authenticated) return;
        const role = String(s.role || s.r || "").toLowerCase();
        const ar = String(s.agentRole || s.ar || "").toLowerCase();
        const u = String(s.username || "").toLowerCase();
        // The server decides; this only hides buttons that would be refused.
        if (role || ar) setCanControl(role === "admin" || role === "manager" || ar === "manager" || ar === "supervisor" || u === "m_44077");
      })
      .catch(() => {});
  }, [load, loadTemplates]);

  const anyRunning = campaigns.some((c) => c.status === "running");
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
      const ms = hidden ? 60_000 : anyRunning ? 10_000 : 15_000;
      timer = window.setTimeout(async () => {
        await load();
        schedule();
      }, ms);
    };
    schedule();
    const onVis = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load, anyRunning]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);

  // Keep a selection: the one picked (remembered in this browser), else a running campaign,
  // else the newest. A #cw-new link opens straight on the launcher.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("cw_selected");
      if (saved) setSelectedId(saved);
    } catch {
      /* storage unavailable: no remembered selection */
    }
    if (typeof window !== "undefined" && window.location.hash === "#cw-new") setView("new");
  }, []);
  useEffect(() => {
    if (!campaigns.length) return;
    if (selectedId && campaigns.some((c) => c.id === selectedId)) return;
    setSelectedId((campaigns.find((c) => c.status === "running") || campaigns[0]).id);
  }, [campaigns, selectedId]);
  const select = useCallback((id: string) => {
    setSelectedId(id);
    try {
      localStorage.setItem("cw_selected", id);
    } catch {
      /* storage unavailable: selection just isn't remembered */
    }
  }, []);

  const templateBodies = useMemo(() => Object.fromEntries(templates.map((x) => [x.name, x.bodyText])), [templates]);
  const sums = useMemo(() => {
    if (totals) return totals;
    return campaigns.reduce(
      (a, c) => ({
        running: a.running + (c.status === "running" ? 1 : 0),
        sent: a.sent + c.counts.sent,
        reached: a.reached + c.delivery.delivered + c.delivery.read,
        read: a.read + c.delivery.read,
        replied: a.replied + c.replied,
      }),
      { running: 0, sent: 0, reached: 0, read: 0, replied: 0 },
    );
  }, [totals, campaigns]);

  return (
    <div className="cw" dir={isAr ? "rtl" : "ltr"} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <style>{CW_CSS + PAGE_CSS + MONITOR_CSS + COMPOSER_CSS}</style>

      <section className="cw-card cw-hero">
        <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
          <span className="cw-hero-icon"><Megaphone size={22} /></span>
          <div style={{ minWidth: 0 }}>
            <div role="heading" aria-level={1} className="cw-h1">{t("حملات الواتساب", "WhatsApp campaigns")}</div>
            <div className="cw-sub" style={{ marginTop: 2 }}>
              {t(
                "إرسال متدرّج وآمن من البلوك، بيكمّل حتى لو قفلت الصفحة، وكل حاجة بتحصل في الحملة ظاهرة هنا.",
                "Paced, ban-safe sending that keeps going when you close the page, with everything each campaign does shown here.",
              )}
            </div>
          </div>
        </div>
        <div className="cw-seg" role="tablist">
          <button type="button" role="tab" aria-pressed={view === "follow"} aria-selected={view === "follow"} onClick={() => setView("follow")}>
            <Radio size={15} />
            {t("متابعة الحملات", "Campaigns")}
            {campaigns.length ? <span className="cw-chip" style={{ height: 20, padding: "0 7px" }}>{campaigns.length}</span> : null}
          </button>
          <button type="button" role="tab" aria-pressed={view === "new"} aria-selected={view === "new"} onClick={() => setView("new")}>
            <Plus size={15} />
            {t("حملة جديدة", "New campaign")}
          </button>
        </div>
      </section>

      {view === "follow" ? (
        <>
          <div className="cw-kpis">
            <div className="cw-card cw-kpi">
              <div className="cw-kpi-label">
                <span className={`cw-dot ${sums.running ? "cw-pulse" : ""}`} style={{ color: sums.running ? "var(--cw-live)" : "var(--cw-muted)" }} aria-hidden />
                {t("شغالة دلوقتي", "Running now")}
              </div>
              <div className="cw-kpi-value">{loaded ? fmtNum(sums.running) : "—"}</div>
              <div className="cw-kpi-sub">{t(`من ${fmtNum(campaigns.length)} حملة`, `of ${fmtNum(campaigns.length)} campaigns`)}</div>
            </div>
            <div className="cw-card cw-kpi">
              <div className="cw-kpi-label"><Send size={14} />{t("رسايل اتبعتت", "Messages sent")}</div>
              <div className="cw-kpi-value">{loaded ? fmtNum(sums.sent) : "—"}</div>
              <div className="cw-kpi-sub">{t(`وصل منها ${fmtNum(sums.reached)}`, `${fmtNum(sums.reached)} delivered`)}</div>
            </div>
            <div className="cw-card cw-kpi">
              <div className="cw-kpi-label"><CheckCheck size={14} style={{ color: "#1f7ae0" }} />{t("اتقرت", "Read")}</div>
              <div className="cw-kpi-value">{loaded ? fmtNum(sums.read) : "—"}</div>
              <div className="cw-kpi-sub">{t(`${fmtPct(sums.read, sums.sent)} من اللي اتبعتت`, `${fmtPct(sums.read, sums.sent)} of sent`)}</div>
            </div>
            <div className="cw-card cw-kpi">
              <div className="cw-kpi-label"><MessageCircleReply size={14} />{t("ردود العملاء", "Customer replies")}</div>
              <div className="cw-kpi-value">{loaded ? fmtNum(sums.replied) : "—"}</div>
              <div className="cw-kpi-sub">{t(`${fmtPct(sums.replied, sums.sent)} ردّوا خلال 72 ساعة`, `${fmtPct(sums.replied, sums.sent)} replied within 72 h`)}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: -4 }}>
            <div className="cw-cap">
              {failed
                ? t("ماقدرناش نحدّث دلوقتي، وهنحاول تاني لوحدنا.", "Couldn't refresh right now; retrying on its own.")
                : fetchedAt
                  ? t(`اتحدّثت ${fmtAgo(t, new Date(fetchedAt).toISOString(), now)} · بتتحدّث لوحدها`, `Updated ${fmtAgo(t, new Date(fetchedAt).toISOString(), now)} · refreshes on its own`)
                  : t("بنجيب الحملات…", "Loading campaigns…")}
            </div>
            <button type="button" className="cw-icon-btn" title={t("تحديث", "Refresh")} onClick={() => void load()}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            </button>
          </div>

          {!loaded ? (
            <div className="cw-monitor">
              <div className="cw-list">{[0, 1, 2].map((i) => <div key={i} className="cw-skel" style={{ height: 118 }} />)}</div>
              <div className="cw-skel" style={{ height: 420 }} />
            </div>
          ) : (
            <CampaignMonitor
              t={t}
              isAr={isAr}
              campaigns={campaigns}
              selectedId={selectedId}
              onSelect={select}
              onNew={() => setView("new")}
              now={now}
              canControl={canControl}
              onChanged={() => void load()}
              templateBodies={templateBodies}
            />
          )}
        </>
      ) : (
        <CampaignComposer
          t={t}
          isAr={isAr}
          templates={templates}
          loadingTemplates={loadingTemplates}
          reloadTemplates={() => void loadTemplates()}
          onLaunched={(id) => {
            if (id) setSelectedId(id);
            void load();
            window.setTimeout(() => setView("follow"), 1200);
          }}
        />
      )}
    </div>
  );
}
