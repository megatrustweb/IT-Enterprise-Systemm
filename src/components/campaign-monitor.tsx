"use client";

/**
 * Campaigns page, "follow" view: the campaign list and everything one campaign did —
 * the funnel (aimed at → sent → delivered → read → replied), hour-by-hour sending, every
 * failure with its reason, the message itself, and the latest sends. Data comes from
 * /api/whatsapp/campaign/stats (lib/campaign-stats.ts); nothing here writes except the
 * pause / resume / cancel buttons, which call /api/whatsapp/campaign/control.
 */
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCheck,
  Check,
  Clock3,
  Image as ImageIcon,
  Loader2,
  MessageCircleReply,
  Pause,
  Play,
  Send,
  Table2,
  UserRound,
  Users2,
  X,
} from "lucide-react";
import type { CampaignStats } from "@/lib/campaign-stats";
import {
  Legend,
  SegBar,
  StatusPill,
  brandLabel,
  errorLabel,
  fmtAgo,
  fmtClock,
  fmtDate,
  fmtNum,
  fmtPct,
  fmtSpan,
  kindLabel,
  outcomeParts,
  type T,
} from "@/components/campaign-ui";

export const MONITOR_CSS = `
.cw .cw-monitor{display:grid;grid-template-columns:minmax(280px,340px) minmax(0,1fr);gap:16px;align-items:start}
@media (max-width:1100px){.cw .cw-monitor{grid-template-columns:minmax(0,1fr)}}
.cw .cw-list{display:flex;flex-direction:column;gap:8px}
.cw .cw-item{display:block;width:100%;text-align:start;padding:14px;border-radius:16px;border:1px solid var(--cw-border);background:var(--cw-surface);cursor:pointer;transition:border-color .15s,background .15s,box-shadow .15s}
.cw .cw-item:hover{border-color:var(--cw-accent)}
.cw .cw-item[aria-current="true"]{border-color:var(--cw-accent-fill);background:var(--cw-surface-2);box-shadow:0 0 0 3px var(--cw-accent-soft)}
.cw .cw-item-name{font-size:14px;font-weight:700;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw .cw-item-stats{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--cw-text-2);font-weight:600}
.cw .cw-item-stats b{color:var(--cw-text);font-weight:700}
.cw .cw-detail{display:flex;flex-direction:column;gap:16px;min-width:0}
.cw .cw-funnel{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
@media (max-width:760px){.cw .cw-funnel{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cw .cw-step{position:relative;padding:14px;border-radius:16px;background:var(--cw-surface-2);border:1px solid var(--cw-line);min-width:0}
.cw .cw-step-label{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--cw-text-2)}
.cw .cw-step-value{margin-top:6px;font-size:26px;font-weight:700;line-height:1.1;letter-spacing:0}
.cw .cw-step-pct{margin-top:4px;font-size:12px;font-weight:600;color:var(--cw-muted);min-height:18px}
.cw .cw-step-bar{margin-top:10px;height:6px;border-radius:999px;background:var(--cw-d-pending);overflow:hidden}
.cw .cw-step-bar > i{display:block;height:100%;border-radius:999px}
.cw .cw-alert{display:flex;gap:12px;padding:14px 16px;border-radius:16px;border:1px solid var(--cw-crit-line);background:var(--cw-crit-bg)}
.cw .cw-alert-warn{border-color:rgba(201,133,0,.35);background:var(--cw-warn-bg)}
.cw .cw-alert-title{font-size:14px;font-weight:700;color:var(--cw-crit-text)}
.cw .cw-alert-warn .cw-alert-title{color:var(--cw-warn-text)}
.cw .cw-alert-body{margin-top:3px;font-size:13px;font-weight:500;color:var(--cw-text);line-height:1.75}
.cw .cw-live{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;padding:12px 16px;border-radius:16px;background:var(--cw-good-soft);color:var(--cw-good-text);font-size:13px;font-weight:700}
.cw .cw-live span{display:inline-flex;align-items:center;gap:6px}
.cw .cw-two{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:16px}
@media (max-width:1280px){.cw .cw-two{grid-template-columns:minmax(0,1fr)}}
.cw .cw-err{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:10px 0;border-top:1px solid var(--cw-line)}
.cw .cw-err:first-of-type{border-top:0}
.cw .cw-err-name{font-size:13px;font-weight:600;line-height:1.6}
.cw .cw-err-count{font-size:14px;font-weight:700;text-align:end}
.cw .cw-err-bar{grid-column:1 / -1;height:6px;border-radius:999px;background:var(--cw-d-pending);overflow:hidden}
.cw .cw-err-bar > i{display:block;height:100%;border-radius:999px;background:var(--cw-crit)}
.cw .cw-chat{border-radius:16px;background:var(--cw-chat);padding:14px;min-height:120px}
.cw .cw-bubble{max-width:92%;padding:10px 12px 18px;border-radius:14px;border-start-end-radius:4px;background:var(--cw-bubble);font-size:13.5px;line-height:1.8;position:relative;box-shadow:0 1px 1px rgba(0,0,0,.06);white-space:pre-wrap;word-break:break-word}
.cw .cw-bubble small{position:absolute;bottom:4px;inset-inline-end:10px;font-size:10.5px;color:var(--cw-muted);display:inline-flex;align-items:center;gap:3px}
.cw .cw-cards{display:flex;gap:8px;margin-top:8px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin}
.cw .cw-ccard{flex:0 0 132px;border-radius:12px;background:var(--cw-surface);overflow:hidden;box-shadow:0 1px 1px rgba(0,0,0,.06)}
.cw .cw-ccard-img{height:88px;display:flex;align-items:center;justify-content:center;background:var(--cw-sunken);color:var(--cw-muted)}
.cw .cw-ccard-cap{padding:8px;font-size:11.5px;font-weight:600;line-height:1.55;min-height:46px}
.cw .cw-ccard-btn{border-top:1px solid var(--cw-line);padding:6px;text-align:center;font-size:11.5px;font-weight:700;color:#1f7ae0}
.cw .cw-feed{display:flex;flex-direction:column}
.cw .cw-feed-row{display:grid;grid-template-columns:22px 56px minmax(0,1fr) auto;align-items:center;gap:10px;padding:9px 2px;border-top:1px solid var(--cw-line);font-size:13px}
.cw .cw-feed-row:first-child{border-top:0}
.cw .cw-tail{font-family:'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;color:var(--cw-text-2);direction:ltr;text-align:start}
.cw .cw-ticks-read{color:#1f7ae0}
.cw .cw-replied{display:inline-flex;align-items:center;gap:4px;height:22px;padding:0 8px;border-radius:999px;background:var(--cw-good-soft);color:var(--cw-good-text);font-size:11px;font-weight:700}
.cw .cw-chart{position:relative;direction:ltr}
.cw .cw-chart svg text{font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif}
.cw .cw-tip{position:absolute;pointer-events:none;z-index:5;min-width:170px;padding:10px 12px;border-radius:12px;background:var(--cw-surface);border:1px solid var(--cw-border);box-shadow:0 10px 30px rgba(0,0,0,.14);font-size:12px;font-weight:600;color:var(--cw-text)}
.cw .cw-tip-row{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:4px}
.cw .cw-tip-row span{display:inline-flex;align-items:center;gap:6px;color:var(--cw-text-2)}
.cw .cw-tip-row i{width:8px;height:8px;border-radius:2px;display:inline-block}
.cw .cw-table{width:100%;border-collapse:collapse;font-size:12px}
.cw .cw-table th,.cw .cw-table td{padding:6px 8px;border-top:1px solid var(--cw-line);text-align:start}
.cw .cw-table th{color:var(--cw-text-2);font-weight:700}
.cw .cw-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:36px 16px;text-align:center;color:var(--cw-text-2);font-size:13px;font-weight:600}
`;

type Props = {
  t: T;
  isAr: boolean;
  campaigns: CampaignStats[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  now: number;
  canControl: boolean;
  onChanged: () => void;
  /** Approved template bodies by name, so the preview shows the exact text Meta sends. */
  templateBodies: Record<string, string>;
};

export function CampaignMonitor(props: Props) {
  const { t, campaigns, selectedId, onSelect, onNew } = props;
  const selected = campaigns.find((c) => c.id === selectedId) || campaigns[0] || null;
  if (!campaigns.length) {
    return (
      <div className="cw-card">
        <div className="cw-empty" style={{ padding: "64px 16px" }}>
          <Send size={28} style={{ color: "var(--cw-accent)" }} />
          <div role="heading" aria-level={3} className="cw-h2" style={{ color: "var(--cw-text)" }}>
            {t("لسه مفيش حملات", "No campaigns yet")}
          </div>
          <div>{t("أول حملة هتظهر هنا، ومعاها كل حاجة حصلت فيها لحظة بلحظة.", "Your first campaign will show here, with everything it does as it happens.")}</div>
          <button type="button" className="cw-btn cw-btn-primary" style={{ marginTop: 8 }} onClick={onNew}>
            {t("ابدأ حملة جديدة", "Start a campaign")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="cw-monitor">
      <div className="cw-list" role="list" aria-label={t("الحملات", "Campaigns")}>
        {campaigns.map((c) => (
          <CampaignItem key={c.id} {...props} c={c} active={selected?.id === c.id} onClick={() => onSelect(c.id)} />
        ))}
      </div>
      {selected ? <CampaignDetail {...props} s={selected} /> : null}
    </div>
  );
}

function CampaignItem({ t, isAr, c, active, onClick }: Props & { c: CampaignStats; active: boolean; onClick: () => void }) {
  const parts = outcomeParts(t, c);
  const reached = c.delivery.delivered + c.delivery.read;
  return (
    <button type="button" role="listitem" className="cw-item" aria-current={active ? "true" : "false"} onClick={onClick}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div className="cw-item-name" title={c.name}>{c.name}</div>
        <StatusPill t={t} status={c.status} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        <span className="cw-chip">{brandLabel(t, c.brand)}</span>
        <span className="cw-chip">{kindLabel(t, c.kind)}</span>
        <span className="cw-chip">{fmtDate(isAr, c.createdAt, false)}</span>
        {c.alert ? (
          <span className="cw-chip" style={{ background: "var(--cw-crit-soft)", color: "var(--cw-crit-text)" }}>
            <AlertTriangle size={12} />
            {c.alert.kind === "stalled" ? t("واقفة", "Stalled") : t("فيها مشكلة", "Needs a look")}
          </span>
        ) : null}
      </div>
      <div style={{ marginTop: 12 }}>
        <SegBar parts={parts} total={c.audience} label={c.name} />
      </div>
      <div className="cw-item-stats" style={{ marginTop: 8 }}>
        {c.counts.sent + c.counts.failed + c.counts.pending > 0 ? (
          <>
            <span>{t("اتبعتت", "Sent")} <b className="cw-num">{fmtNum(c.counts.sent)}</b></span>
            <span>{t("وصلت", "Delivered")} <b className="cw-num">{fmtNum(reached)}</b></span>
            <span>{t("ردود", "Replies")} <b className="cw-num">{fmtNum(c.replied)}</b></span>
            {c.status === "running" ? <span>{t("فاضل", "Left")} <b className="cw-num">{fmtNum(c.counts.pending)}</b></span> : null}
          </>
        ) : (
          <span>{t(`اتفلتر ${fmtNum(c.coldFiltered)} رقم، ومفيش ولا رسالة اتبعتت`, `${fmtNum(c.coldFiltered)} numbers filtered, nothing sent`)}</span>
        )}
      </div>
    </button>
  );
}

function CampaignDetail({ t, isAr, s, now, canControl, onChanged, templateBodies }: Props & { s: CampaignStats }) {
  const parts = outcomeParts(t, s);
  const attempted = s.counts.sent + s.counts.failed + s.counts.skipped;
  const nothingSent = attempted === 0 && s.counts.pending === 0;
  return (
    <div className="cw-detail">
      <section className="cw-card" style={{ padding: 20 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <div role="heading" aria-level={2} className="cw-h1" style={{ fontSize: 22 }}>{s.name}</div>
              <StatusPill t={t} status={s.status} />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              <span className="cw-chip">{brandLabel(t, s.brand)}</span>
              <span className="cw-chip">{kindLabel(t, s.kind)}</span>
              {s.templateName ? <span className="cw-chip cw-mono" style={{ direction: "ltr" }}>{s.templateName}</span> : null}
              {s.createdBy ? (
                <span className="cw-chip">
                  <UserRound size={12} />
                  {s.createdByName || s.createdBy}
                </span>
              ) : null}
            </div>
          </div>
          {canControl && (s.status === "running" || s.status === "paused") ? <Controls t={t} s={s} onChanged={onChanged} /> : null}
        </div>
        <div className="cw-sub" style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px", marginTop: 12 }}>
          <span>{t("اتعملت", "Created")}: <b style={{ color: "var(--cw-text)" }}>{fmtDate(isAr, s.createdAt)}</b></span>
          {s.startedAt ? <span>{t("أول رسالة", "First send")}: <b style={{ color: "var(--cw-text)" }}>{fmtDate(isAr, s.startedAt)}</b></span> : null}
          {s.finishedAt && s.lastActivityAt ? <span>{t("آخر رسالة", "Last send")}: <b style={{ color: "var(--cw-text)" }}>{fmtDate(isAr, s.lastActivityAt)}</b></span> : null}
          {s.startedAt && s.lastActivityAt ? (
            <span>{t("مدة الإرسال", "Sending time")}: <b style={{ color: "var(--cw-text)" }}>{fmtSpan(t, Date.parse(s.lastActivityAt) - Date.parse(s.startedAt))}</b></span>
          ) : null}
        </div>

        {s.status === "running" ? (
          <div className="cw-live" style={{ marginTop: 14 }}>
            <span><span className="cw-dot cw-pulse" aria-hidden />{t("بتبعت دلوقتي", "Sending now")}</span>
            <span>{t(`${fmtNum(s.lastHour)} رسالة في آخر ساعة`, `${fmtNum(s.lastHour)} in the last hour`)}</span>
            <span>{t(`فاضل ${fmtNum(s.counts.pending)}`, `${fmtNum(s.counts.pending)} left`)}</span>
            {s.etaAt ? <span><Clock3 size={14} />{t(`تخلص حوالي ${fmtDate(isAr, s.etaAt)}`, `Done around ${fmtDate(isAr, s.etaAt)}`)}</span> : null}
            {s.lastActivityAt ? <span style={{ marginInlineStart: "auto", fontWeight: 600 }}>{t("آخر رسالة", "Last send")} {fmtAgo(t, s.lastActivityAt, now)}</span> : null}
          </div>
        ) : null}
        {s.status === "paused" ? (
          <div className="cw-note cw-note-warn" style={{ marginTop: 14 }}>
            {t(
              `الحملة واقفة مؤقتًا. ${fmtNum(s.counts.pending)} رقم مستنيين في الطابور، وهيكمّلوا من نفس المكان لما تضغط «كمّل».`,
              `Paused. ${fmtNum(s.counts.pending)} numbers are waiting and will continue from the same place when you resume.`,
            )}
          </div>
        ) : null}

        <div style={{ marginTop: 18 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
            <div className="cw-h3">{t("كل رقم في الحملة وصل لفين", "Where every number ended up")}</div>
            <div className="cw-cap cw-num">{t(`${fmtNum(s.audience)} رقم`, `${fmtNum(s.audience)} numbers`)}</div>
          </div>
          <SegBar parts={parts} total={s.audience} tall label={t("نتيجة الحملة", "Campaign outcome")} />
          <div style={{ marginTop: 10 }}>
            <Legend parts={parts.filter((p) => p.value > 0)} />
          </div>
        </div>
      </section>

      {s.alert ? <AlertBanner t={t} isAr={isAr} s={s} now={now} /> : null}
      {s.partial ? (
        <div className="cw-note cw-note-warn">
          {t("جزء من الأرقام ماتقريش من قاعدة البيانات المرة دي، فممكن تكون أقل من الحقيقة. هتتحدّث لوحدها.", "Part of the numbers could not be read this time and may be low. They refresh on their own.")}
        </div>
      ) : null}

      {nothingSent ? (
        <section className="cw-card" style={{ padding: 20 }}>
          <div className="cw-note cw-note-plain" style={{ fontSize: 13.5 }}>
            {s.coldFiltered > 0
              ? t(
                  `الـ ${fmtNum(s.coldFiltered)} رقم كلهم اتفلتروا قبل ما الحملة تبدأ، لأنهم مكلّموناش قبل كده. الرسالة العادية مينفعش تتبعت لرقم بارد عشان الخط مايتقفلش. للأرقام الجديدة استخدم «قالب معتمد».`,
                  `All ${fmtNum(s.coldFiltered)} numbers were filtered before the start because they never messaged us. Free text can't go to cold numbers without risking the line; use an approved template for new numbers.`,
                )
              : t("الحملة دي مابعتتش ولا رسالة.", "This campaign sent nothing.")}
          </div>
        </section>
      ) : (
        <>
          <Funnel t={t} s={s} />
          <section className="cw-card" style={{ padding: 20 }}>
            <Timeline t={t} isAr={isAr} s={s} />
          </section>
          <div className="cw-two">
            <section className="cw-card" style={{ padding: 20 }}>
              <Errors t={t} isAr={isAr} s={s} />
            </section>
            <section className="cw-card" style={{ padding: 20 }}>
              <Recent t={t} s={s} now={now} />
            </section>
          </div>
        </>
      )}
      <section className="cw-card" style={{ padding: 20 }}>
        <MessagePreview t={t} isAr={isAr} s={s} templateBodies={templateBodies} />
      </section>
    </div>
  );
}

function Controls({ t, s, onChanged }: { t: T; s: CampaignStats; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  async function act(action: "pause" | "resume" | "cancel") {
    if (
      action === "cancel" &&
      !window.confirm(
        t(
          `إلغاء «${s.name}» نهائيًا؟ الـ ${fmtNum(s.counts.pending)} رقم اللي في الطابور مش هيتبعتلهم. اللي اتبعت خلاص مش هيتأثر.`,
          `Cancel “${s.name}” for good? The ${fmtNum(s.counts.pending)} queued numbers will not be sent. What was sent stays as is.`,
        ),
      )
    )
      return;
    setBusy(action);
    setErr("");
    try {
      const res = await fetch("/api/whatsapp/campaign/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: s.id, action }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) setErr(j.error || t("ماقدرناش ننفّذ ده دلوقتي", "Couldn't do that right now"));
      else onChanged();
    } catch {
      setErr(t("ماقدرناش نوصل للسيرفر", "Couldn't reach the server"));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {s.status === "running" ? (
          <button type="button" className="cw-btn cw-btn-sm" disabled={!!busy} onClick={() => void act("pause")}>
            {busy === "pause" ? <Loader2 size={14} className="animate-spin" /> : <Pause size={14} />}
            {t("إيقاف مؤقت", "Pause")}
          </button>
        ) : (
          <button type="button" className="cw-btn cw-btn-sm cw-btn-primary" disabled={!!busy} onClick={() => void act("resume")}>
            {busy === "resume" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            {t("كمّل", "Resume")}
          </button>
        )}
        <button type="button" className="cw-btn cw-btn-sm cw-btn-danger" disabled={!!busy} onClick={() => void act("cancel")}>
          {busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />}
          {t("إلغاء الحملة", "Cancel")}
        </button>
      </div>
      {err ? <div className="cw-cap" style={{ color: "var(--cw-crit-text)" }}>{err}</div> : null}
    </div>
  );
}

function AlertBanner({ t, isAr, s, now }: { t: T; isAr: boolean; s: CampaignStats; now: number }) {
  const a = s.alert!;
  if (a.kind === "template_paused") {
    const after = a.at && s.lastActivityAt ? Date.parse(s.lastActivityAt) - Date.parse(a.at) : NaN;
    const before = s.counts.sent;
    return (
      <div className="cw-alert" role="alert">
        <AlertTriangle size={20} style={{ color: "var(--cw-crit)", flex: "none", marginTop: 2 }} />
        <div>
          <div className="cw-alert-title">
            {t(`ميتا أوقفت القالب «${a.template || "—"}» في نص الحملة`, `Meta paused the template “${a.template || "—"}” mid-campaign`)}
          </div>
          <div className="cw-alert-body">
            {t(
              `حصل ${fmtDate(isAr, a.at)}. قبلها اتبعت ${fmtNum(before)} رسالة عادي، وبعدها الحملة فضلت تحاول ${Number.isFinite(after) ? fmtSpan(t, after) : ""} و${fmtNum(a.count)} رسالة اترفضت. ميتا بتوقف القالب لما ناس كتير تعمل بلوك أو تبلّغ عنه.`,
              `It happened ${fmtDate(isAr, a.at)}. ${fmtNum(before)} messages had gone out before that; afterwards the campaign kept trying for ${Number.isFinite(after) ? fmtSpan(t, after) : "a while"} and ${fmtNum(a.count)} sends were refused. Meta pauses a template when many recipients block or report it.`,
            )}
          </div>
        </div>
      </div>
    );
  }
  if (a.kind === "mostly_failed") {
    return (
      <div className="cw-alert" role="alert">
        <AlertTriangle size={20} style={{ color: "var(--cw-crit)", flex: "none", marginTop: 2 }} />
        <div>
          <div className="cw-alert-title">{t(`أكتر من نص الرسايل فشلت (${fmtNum(a.count)})`, `More than half the sends failed (${fmtNum(a.count)})`)}</div>
          <div className="cw-alert-body">{t("الأسباب بالتفصيل في «ليه رسايل مااتبعتتش» تحت.", "The reasons are listed under “Why messages didn't go through” below.")}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="cw-alert cw-alert-warn" role="alert">
      <Clock3 size={20} style={{ color: "var(--cw-warn)", flex: "none", marginTop: 2 }} />
      <div>
        <div className="cw-alert-title">
          {t(`الحملة مابعتتش حاجة ${a.at ? fmtAgo(t, a.at, now) : "من فترة"}`, `Nothing sent ${a.at ? fmtAgo(t, a.at, now) : "for a while"}`)}
        </div>
        <div className="cw-alert-body">
          {t(
            `فيه ${fmtNum(a.count)} رقم مستنيين. غالبًا الخط فاصل أو وصل لحد الإرسال في الساعة، والحملة هتكمّل لوحدها لما يرجع.`,
            `${fmtNum(a.count)} numbers are waiting. Usually the line is down or hit its hourly limit; the campaign continues on its own when it's back.`,
          )}
        </div>
      </div>
    </div>
  );
}

function Funnel({ t, s }: { t: T; s: CampaignStats }) {
  const reached = s.delivery.delivered + s.delivery.read;
  const steps = [
    {
      key: "aim",
      icon: <Users2 size={14} />,
      label: t("المستهدفين", "Aimed at"),
      value: s.audience,
      pct: s.coldFiltered ? t(`منهم ${fmtNum(s.coldFiltered)} اتفلتروا قبل البدء`, `${fmtNum(s.coldFiltered)} filtered before start`) : t("كل الأرقام اللي اتحطّت", "Every number added"),
      color: "var(--cw-text-2)",
    },
    {
      key: "sent",
      icon: <Send size={14} />,
      label: t("اتبعتت", "Sent"),
      value: s.counts.sent,
      pct: t(`${fmtPct(s.counts.sent, s.audience)} من المستهدفين`, `${fmtPct(s.counts.sent, s.audience)} of target`),
      color: "var(--cw-d-sent)",
    },
    {
      key: "reached",
      icon: <CheckCheck size={14} />,
      label: t("وصلت", "Delivered"),
      value: reached,
      pct: t(`${fmtPct(reached, s.counts.sent)} من اللي اتبعتت`, `${fmtPct(reached, s.counts.sent)} of sent`),
      color: "var(--cw-d-delivered)",
    },
    {
      key: "read",
      icon: <CheckCheck size={14} className="cw-ticks-read" />,
      label: t("اتقرت", "Read"),
      value: s.delivery.read,
      pct: t(`${fmtPct(s.delivery.read, reached)} من اللي وصلت`, `${fmtPct(s.delivery.read, reached)} of delivered`),
      color: "var(--cw-d-read)",
    },
    {
      key: "replied",
      icon: <MessageCircleReply size={14} />,
      label: t(`ردّوا خلال ${s.replyWindowHours} س`, `Replied in ${s.replyWindowHours} h`),
      value: s.replied,
      pct: t(`${fmtPct(s.replied, s.counts.sent)} من اللي اتبعتت`, `${fmtPct(s.replied, s.counts.sent)} of sent`),
      color: "var(--cw-good)",
    },
  ];
  return (
    <div className="cw-funnel">
      {steps.map((st) => (
        <div key={st.key} className="cw-step">
          <div className="cw-step-label">{st.icon}{st.label}</div>
          <div className="cw-step-value">{fmtNum(st.value)}</div>
          <div className="cw-step-pct">{st.pct}</div>
          <div className="cw-step-bar" aria-hidden>
            <i style={{ width: `${s.audience ? Math.max(st.value ? 1.5 : 0, (st.value / s.audience) * 100) : 0}%`, background: st.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setW(Math.round(entries[0].contentRect.width)));
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

/** Round axis ticks: a 1/2/2.5/5 × 10ⁿ step, about four steps up to the tallest bar. */
function niceTicks(v: number): number[] {
  const raw = Math.max(1, v) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = ([1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p);
  const clean = step < 1 ? 1 : step;
  const top = Math.max(clean, Math.ceil(Math.max(1, v) / clean) * clean);
  const out: number[] = [];
  for (let x = 0; x <= top + 1e-9; x += clean) out.push(Math.round(x * 100) / 100);
  return out;
}

function Timeline({ t, isAr, s }: { t: T; isAr: boolean; s: CampaignStats }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const data = s.hourly;
  const H = 230;
  const pad = { l: 40, r: 10, t: 22, b: 40 };
  const W = Math.max(320, w);
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const n = Math.max(1, data.length);
  const band = plotW / n;
  const barW = Math.max(2, Math.min(24, band - 2));
  const ticks = niceTicks(Math.max(1, ...data.map((d) => d.sent + d.failed + d.skipped)));
  const maxV = ticks[ticks.length - 1];
  const y = (v: number) => pad.t + plotH - (v / maxV) * plotH;
  const size = s.bucketHours * 3_600_000;
  const start = data.length ? Date.parse(data[0].at) : 0;
  const series = [
    { key: "sent" as const, label: t("اتبعتت", "Sent"), color: "var(--cw-t-sent)" },
    { key: "skipped" as const, label: t("اتخطّت", "Skipped"), color: "var(--cw-warn)" },
    { key: "failed" as const, label: t("فشلت", "Failed"), color: "var(--cw-crit)" },
  ];
  const labelEvery = Math.max(1, Math.ceil(64 / band));
  const hourFmt = new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", { hour: "numeric" });
  const dayFmt = new Intl.DateTimeFormat(isAr ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short" });
  const alertX =
    s.alert?.at && data.length ? pad.l + ((Date.parse(s.alert.at) - start) / size) * band : null;
  const totals = useMemo(
    () => data.reduce((a, d) => ({ sent: a.sent + d.sent, failed: a.failed + d.failed, skipped: a.skipped + d.skipped }), { sent: 0, failed: 0, skipped: 0 }),
    [data],
  );
  const peak = data.reduce((m, d) => Math.max(m, d.sent + d.failed + d.skipped), 0);

  function onMove(e: ReactMouseEvent<SVGSVGElement>) {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const x = e.clientX - rect.left - pad.l;
    const i = Math.floor(x / band);
    setHover(i >= 0 && i < data.length ? i : null);
  }

  const hd = hover !== null ? data[hover] : null;
  const legendParts = series.filter((sr) => totals[sr.key] > 0).map((sr) => ({ key: sr.key, label: sr.label, color: sr.color, value: totals[sr.key] }));
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
        <div>
          <div role="heading" aria-level={3} className="cw-h2">
            {s.bucketHours === 1 ? t("حركة الإرسال ساعة بساعة", "Sending, hour by hour") : t(`حركة الإرسال كل ${s.bucketHours} ساعات`, `Sending, every ${s.bucketHours} hours`)}
          </div>
          <div className="cw-cap" style={{ marginTop: 2 }}>
            {t(`أعلى ساعة: ${fmtNum(peak)} رسالة`, `Busiest hour: ${fmtNum(peak)} sends`)}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {legendParts.length > 1 ? <Legend parts={legendParts} /> : null}
          <button type="button" className="cw-icon-btn" title={t("عرض كجدول", "Show as table")} aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
            <Table2 size={16} />
          </button>
        </div>
      </div>
      {showTable ? (
        <div className="cw-scroll" style={{ maxHeight: 260 }}>
          <table className="cw-table" dir={isAr ? "rtl" : "ltr"}>
            <thead>
              <tr>
                <th>{t("الوقت", "Time")}</th>
                {series.map((sr) => <th key={sr.key}>{sr.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.at}>
                  <td>{fmtDate(isAr, d.at)}</td>
                  {series.map((sr) => <td key={sr.key} className="cw-num">{fmtNum(d[sr.key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="cw-chart">
          {w > 0 ? (
            <svg width={W} height={H} role="img" aria-label={t("رسم الإرسال على مدار الحملة", "Sends over the campaign")} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--cw-grid)" strokeWidth={1} />
                  <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--cw-muted)">{fmtNum(v)}</text>
                </g>
              ))}
              {hover !== null ? (
                <rect x={pad.l + hover * band} y={pad.t} width={band} height={plotH} fill="var(--cw-accent-soft)" rx={4} />
              ) : null}
              {data.map((d, i) => {
                const x = pad.l + i * band + (band - barW) / 2;
                let acc = 0;
                const segs = series.map((sr) => ({ ...sr, v: d[sr.key] })).filter((sg) => sg.v > 0);
                return (
                  <g key={d.at}>
                    {segs.map((sg, j) => {
                      const top = j === segs.length - 1;
                      const y0 = y(acc);
                      acc += sg.v;
                      const y1 = y(acc);
                      const h = Math.max(1, y0 - y1 - (top ? 0 : 2));
                      const yy = y0 - h - (j > 0 ? 0 : 0);
                      if (!top || h < 5) return <rect key={sg.key} x={x} y={yy} width={barW} height={h} fill={sg.color} />;
                      const r = Math.min(4, barW / 2, h);
                      return (
                        <path
                          key={sg.key}
                          d={`M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y0} Z`}
                          fill={sg.color}
                        />
                      );
                    })}
                  </g>
                );
              })}
              <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--cw-border)" strokeWidth={1} />
              {data.map((d, i) => {
                const dt = new Date(d.at);
                const isDay = dt.getHours() < s.bucketHours;
                if (i % labelEvery !== 0 && !isDay) return null;
                if (!isDay && data.some((dd, k) => Math.abs(k - i) < labelEvery && k !== i && new Date(dd.at).getHours() < s.bucketHours)) return null;
                const x = pad.l + i * band + band / 2;
                return (
                  <g key={`l${d.at}`}>
                    {isDay ? <line x1={pad.l + i * band} x2={pad.l + i * band} y1={pad.t} y2={y(0) + 4} stroke="var(--cw-border)" strokeWidth={1} /> : null}
                    <text x={x} y={H - pad.b + 16} textAnchor="middle" fontSize={11} fill="var(--cw-muted)">{hourFmt.format(dt)}</text>
                    {isDay || i === 0 ? (
                      <text x={x} y={H - pad.b + 32} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--cw-text-2)">{dayFmt.format(dt)}</text>
                    ) : null}
                  </g>
                );
              })}
              {alertX !== null && alertX >= pad.l && alertX <= W - pad.r ? (
                <g>
                  <line x1={alertX} x2={alertX} y1={pad.t - 6} y2={y(0)} stroke="var(--cw-crit)" strokeWidth={1.5} />
                  <circle cx={alertX} cy={pad.t - 6} r={4} fill="var(--cw-crit)" stroke="var(--cw-surface)" strokeWidth={2} />
                  <text
                    x={alertX + (alertX > W * 0.7 ? -8 : 8)}
                    y={pad.t - 2}
                    textAnchor={alertX > W * 0.7 ? "end" : "start"}
                    fontSize={11.5}
                    fontWeight={700}
                    fill="var(--cw-crit-text)"
                  >
                    {s.alert?.kind === "template_paused" ? t("هنا ميتا أوقفت القالب", "Meta paused the template here") : t("هنا بدأت المشكلة", "Problem starts here")}
                  </text>
                </g>
              ) : null}
            </svg>
          ) : (
            <div className="cw-skel" style={{ height: H }} />
          )}
          {hd && hover !== null ? (
            <div
              className="cw-tip"
              style={{
                top: 8,
                left: Math.min(Math.max(0, pad.l + hover * band + band / 2 - 90), Math.max(0, W - 190)),
              }}
            >
              <div style={{ fontWeight: 700 }}>
                {fmtDate(isAr, hd.at)} – {fmtClock(isAr, new Date(Date.parse(hd.at) + size).toISOString())}
              </div>
              {series.map((sr) => (
                <div key={sr.key} className="cw-tip-row">
                  <span><i style={{ background: sr.color }} />{sr.label}</span>
                  <b className="cw-num">{fmtNum(hd[sr.key])}</b>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Errors({ t, isAr, s }: { t: T; isAr: boolean; s: CampaignStats }) {
  const total = s.errors.reduce((a, e) => a + e.count, 0);
  const groups = [
    { stage: "before" as const, title: t("اترفضت وقت الإرسال", "Refused at send time") },
    { stage: "after" as const, title: t("ميتا استلمتها بس مااتسلّمتش", "Accepted by Meta, not delivered") },
  ];
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div role="heading" aria-level={3} className="cw-h2">{t("ليه رسايل مااتبعتتش", "Why messages didn't go through")}</div>
        {total ? <div className="cw-cap cw-num">{t(`${fmtNum(total)} رسالة`, `${fmtNum(total)} messages`)}</div> : null}
      </div>
      {!total ? (
        <div className="cw-empty" style={{ padding: "28px 8px" }}>
          <Check size={22} style={{ color: "var(--cw-good)" }} />
          {t("مفيش ولا رسالة فشلت لحد دلوقتي", "Nothing has failed so far")}
        </div>
      ) : (
        groups.map((g) => {
          const rows = s.errors.filter((e) => e.stage === g.stage);
          if (!rows.length) return null;
          return (
            <div key={g.stage} style={{ marginTop: 10 }}>
              <div className="cw-cap" style={{ marginBottom: 2 }}>{g.title}</div>
              {rows.map((e) => (
                <div key={`${e.stage}${e.key}${e.raw}`} className="cw-err">
                  <div className="cw-err-name">
                    {errorLabel(t, e.key, e.raw)}
                    {e.key === "template_paused" && e.firstAt ? (
                      <span className="cw-cap" style={{ display: "block" }}>{t(`من ${fmtDate(isAr, e.firstAt)}`, `from ${fmtDate(isAr, e.firstAt)}`)}</span>
                    ) : null}
                  </div>
                  <div className="cw-err-count cw-num">{fmtNum(e.count)}</div>
                  <div className="cw-err-bar" aria-hidden><i style={{ width: `${Math.max(1.5, (e.count / total) * 100)}%` }} /></div>
                </div>
              ))}
            </div>
          );
        })
      )}
    </div>
  );
}

function DeliveryTicks({ t, d }: { t: T; d: CampaignStats["recent"][number]["delivery"] }) {
  if (d === "read") return <span className="cw-ticks-read" title={t("اتقرت", "Read")} style={{ display: "inline-flex" }}><CheckCheck size={16} /></span>;
  if (d === "delivered") return <span title={t("وصلت", "Delivered")} style={{ display: "inline-flex", color: "var(--cw-text-2)" }}><CheckCheck size={16} /></span>;
  if (d === "failed") return <span title={t("مااتسلّمتش", "Not delivered")} style={{ display: "inline-flex", color: "var(--cw-crit)" }}><X size={16} /></span>;
  return <span title={t("اتبعتت", "Sent")} style={{ display: "inline-flex", color: "var(--cw-muted)" }}><Check size={16} /></span>;
}

function Recent({ t, s, now }: { t: T; s: CampaignStats; now: number }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
        <div role="heading" aria-level={3} className="cw-h2">{t("آخر الرسايل", "Latest sends")}</div>
        <div className="cw-cap">{t("آخر 3 أرقام بس من كل رقم", "Last 3 digits only")}</div>
      </div>
      {!s.recent.length ? (
        <div className="cw-empty" style={{ padding: "28px 8px" }}>{t("لسه مفيش رسايل", "No sends yet")}</div>
      ) : (
        <div className="cw-feed">
          {s.recent.map((r) => (
            <div key={r.key} className="cw-feed-row">
              {r.status === "sent" ? <DeliveryTicks t={t} d={r.delivery} /> : r.status === "failed" ? (
                <span style={{ display: "inline-flex", color: "var(--cw-crit)" }} title={t("فشلت", "Failed")}><X size={16} /></span>
              ) : (
                <span style={{ display: "inline-flex", color: "var(--cw-warn)" }} title={t("اتخطّت", "Skipped")}><Clock3 size={16} /></span>
              )}
              <span className="cw-tail">…{r.tail}</span>
              <span style={{ color: "var(--cw-text-2)", fontWeight: 600, fontSize: 12.5 }}>
                {r.status === "failed"
                  ? t("فشلت", "Failed")
                  : r.status === "skipped"
                    ? t("اتخطّت", "Skipped")
                    : r.delivery === "read"
                      ? t("اتقرت", "Read")
                      : r.delivery === "delivered"
                        ? t("وصلت", "Delivered")
                        : r.delivery === "failed"
                          ? t("مااتسلّمتش", "Not delivered")
                          : t("اتبعتت", "Sent")}
                {r.replied ? <span className="cw-replied" style={{ marginInlineStart: 8 }}><MessageCircleReply size={12} />{t("ردّ", "Replied")}</span> : null}
              </span>
              <span className="cw-cap">{fmtAgo(t, r.at, now)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A readable sample of a spintax text: the first option of every {a|b}, and {{name}} filled in. */
export function spintaxSample(text: string, name: string): string {
  return text.replace(/\{\{\s*name\s*\}\}/gi, name).replace(/\{([^{}]*\|[^{}]*)\}/g, (_, body: string) => body.split("|")[0]);
}

export function spintaxCount(text: string): number {
  let n = 1;
  for (const m of text.matchAll(/\{([^{}]*\|[^{}]*)\}/g)) n *= m[1].split("|").length;
  return n;
}

/** Fill a template body's {{1}}, {{2}} … with values; a missing value shows as [n]. */
export function fillTemplate(body: string, values: string[]): string {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n: string) => {
    const v = values[Number(n) - 1];
    return v && v.trim() ? v : `[${n}]`;
  });
}

export function CarouselBubble({
  t,
  text,
  cards,
}: {
  t: T;
  text: string;
  cards: Array<{ cap: string; hasImage: boolean; preview?: string }>;
}) {
  return (
    <>
      <div className="cw-bubble" dir="rtl">
        {text}
        <small>{t("قالب", "Template")}</small>
      </div>
      <div className="cw-cards" dir="rtl">
        {cards.map((c, i) => (
          <div key={i} className="cw-ccard">
            <div className="cw-ccard-img">
              {c.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.preview} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <ImageIcon size={22} />
              )}
            </div>
            <div className="cw-ccard-cap">{c.cap || t(`منتج ${i + 1}`, `Product ${i + 1}`)}</div>
            <div className="cw-ccard-btn">{t("تسوّقي الآن", "Shop now")}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function MessagePreview({ t, isAr, s, templateBodies }: { t: T; isAr: boolean; s: CampaignStats; templateBodies: Record<string, string> }) {
  const name = isAr ? "أحمد" : "Ahmed";
  const body = s.templateName ? templateBodies[s.templateName] : undefined;
  const customer = t("[اسم العميل]", "[name]");
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
        <div role="heading" aria-level={3} className="cw-h2">{t("الرسالة اللي اتبعتت", "The message")}</div>
        {s.kind === "text" && s.message ? (
          <div className="cw-cap">{t(`${fmtNum(spintaxCount(s.message))} نسخة مختلفة · دي واحدة منهم`, `${fmtNum(spintaxCount(s.message))} variations · one shown`)}</div>
        ) : null}
      </div>
      <div className="cw-chat">
        {s.kind === "carousel" && s.carousel ? (
          <CarouselBubble
            t={t}
            text={
              body
                ? fillTemplate(body, [customer, ...s.carousel.body])
                : t(
                    `أهلاً ${customer} 🤍 · خصم ${s.carousel.body[0] || "—"} · لمدة ${s.carousel.body[1] || "—"} · الكود ${s.carousel.body[2] || "—"}`,
                    `Hi ${customer} · ${s.carousel.body.join(" · ")}`,
                  )
            }
            cards={s.carousel.cards}
          />
        ) : s.kind === "template" ? (
          <div className="cw-bubble" dir="auto">
            {body ? fillTemplate(body, [customer]) : t(`قالب معتمد من ميتا: ${s.templateName || "—"}`, `Meta-approved template: ${s.templateName || "—"}`)}
            <small>{t("قالب", "Template")}</small>
          </div>
        ) : (
          <div className="cw-bubble" dir="auto">
            {spintaxSample(s.message || "", name)}
            <small><CheckCheck size={12} /></small>
          </div>
        )}
      </div>
    </div>
  );
}
