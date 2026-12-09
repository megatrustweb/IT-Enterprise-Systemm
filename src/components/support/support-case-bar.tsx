"use client";

import { useState } from "react";
import { ArrowLeftRight, CheckCircle2, Clock3, History, Loader2, PhoneOff, Plus, RotateCcw, ShieldAlert, Wrench, Undo2 } from "lucide-react";
import { STATUS, StatusPill, RenewalTag, Modal, PrimaryButton, GhostButton, Field, inputCls, supportPost, errText, timeAgo, trSystemText, useSupportT, type CasesFeed, type SupportCase } from "@/components/support/support-ui";

/** Compact buttons: the chat column is narrow. */
const SM = "!rounded-lg !px-2 !py-1 !text-[11px]";

/**
 * The bar under the chat header in the support inbox: where this case stands, how it
 * got here, and the lifecycle actions (MC-SUP-01 tasks 14, 17-21). Everyone on the
 * team sees every chat; only the case's own agent — or the manager — can act on it.
 */
export function SupportCaseBar({
  phone,
  name,
  feed,
  supportCase,
  refresh,
  onHistory,
}: {
  phone: string;
  name: string | null;
  feed: CasesFeed | null;
  supportCase: SupportCase | undefined;
  refresh: () => Promise<void> | void;
  onHistory: (phone: string) => void;
}) {
  const { isAr, t } = useSupportT();
  const [modal, setModal] = useState<null | "transfer" | "maintenance" | "escalate" | "solve" | "decide-maintenance" | "no_answer">(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [reason, setReason] = useState("");
  const [ticket, setTicket] = useState("");
  const [to, setTo] = useState("");
  const [flash, setFlash] = useState("");

  const me = feed?.me;
  const c = supportCase;
  const mine = Boolean(c && me && String(c.owner_username || "").toLowerCase() === me.username);
  const canAct = Boolean(c && !c.closed_at && (mine || me?.manager));
  const move = c ? feed?.moves?.[c.id] : undefined;
  const first = (n: string | null | undefined, fallback: string) => (n || fallback).split(" ")[0];

  async function act(body: Record<string, unknown>, done?: string) {
    setBusy(true);
    setErr("");
    const r = await supportPost("/api/support/cases/action", { phone, ...body });
    setBusy(false);
    if (!r.ok) {
      setErr(errText(r, isAr));
      return false;
    }
    setModal(null);
    setReason("");
    setTicket("");
    setTo("");
    if (done) {
      setFlash(done);
      setTimeout(() => setFlash(""), 3500);
    }
    await refresh();
    return true;
  }
  const open = (m: typeof modal) => {
    setErr("");
    setModal(m);
  };

  const teammates = (feed?.team || []).filter((a) => a.role !== "manager" && a.status !== "paused" && a.username !== String(c?.owner_username || "").toLowerCase());

  return (
    <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center gap-2">
        {c ? (
          <>
            <StatusPill status={c.status} />
            <span className="text-xs font-bold text-slate-500">
              {c.closed_at ? t("اتقفلت", "Closed") : t("مع", "With")} <b className="text-slate-700">{c.owner_name || t("لسه محدش (مستنية موظف متاح)", "nobody yet (waiting for a free agent)")}</b>
            </span>
            {c.source === "call_center" && (
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600" title={t("لما تتحل بترجع لنفس الموظف ده", "Goes back to this agent when solved")}>
                {t("محوّلة من الكول سنتر", "From the call center")} — {c.sent_by_name || c.sent_by_username || "?"}
              </span>
            )}
            {c.source === "renewal" && !feed?.renewals?.[phone] && (
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600">{t("من التجديدات", "From renewals")}</span>
            )}
            {c.odoo_ticket && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600">
                <Wrench className="h-3 w-3" /> {c.odoo_ticket}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
              <Clock3 className="h-3 w-3" /> {timeAgo(c.status_changed_at, isAr)}
            </span>
          </>
        ) : (
          <span className="text-xs font-bold text-slate-500">{t("مفيش حالة دعم مفتوحة للعميل ده.", "This customer has no open support case.")}</span>
        )}
        <RenewalTag info={feed?.renewals?.[phone]} />

        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          {!c && (
            <GhostButton className={SM} disabled={busy} onClick={() => void act({ action: "open", name }, t("اتفتحت حالة جديدة", "A new case is open"))}>
              <Plus className="h-3.5 w-3.5" /> {t("افتح حالة", "Open a case")}
            </GhostButton>
          )}
          {canAct && c && c.status !== "escalated" && (
            <>
              {c.status !== "in_progress" && (
                <GhostButton className={SM} disabled={busy} onClick={() => void act({ action: "status", to: "in_progress" }, t("رجعت قيد الحل", "Back to In Progress"))}>
                  <RotateCcw className="h-3.5 w-3.5" /> {t("قيد الحل", "In Progress")}
                </GhostButton>
              )}
              {c.status === "in_progress" && (
                <GhostButton className={SM} disabled={busy} onClick={() => open("no_answer")}>
                  <PhoneOff className="h-3.5 w-3.5" /> {t("لم يرد", "No Answer")}
                </GhostButton>
              )}
              {c.status !== "maintenance" && (
                <GhostButton className={SM} disabled={busy} onClick={() => open("maintenance")}>
                  <Wrench className="h-3.5 w-3.5" /> {t("صيانة", "Maintenance")}
                </GhostButton>
              )}
              <GhostButton className={SM} disabled={busy} onClick={() => open("transfer")}>
                <ArrowLeftRight className="h-3.5 w-3.5" /> {t("نقل", "Transfer")}
              </GhostButton>
              <GhostButton className={SM} disabled={busy} onClick={() => open("escalate")}>
                <ShieldAlert className="h-3.5 w-3.5" /> {t("تصعيد للمدير", "Escalate")}
              </GhostButton>
              <PrimaryButton className={SM} disabled={busy} onClick={() => open("solve")}>
                <CheckCircle2 className="h-3.5 w-3.5" /> {t("تم الحل", "Solved")}
              </PrimaryButton>
            </>
          )}
          {c && c.status === "escalated" && me?.manager && (
            <>
              <GhostButton className={SM} disabled={busy} onClick={() => void act({ action: "decide", decision: "return" }, t("رجعت لنفس الموظف", "Back to the same agent"))}>
                <Undo2 className="h-3.5 w-3.5" /> {t(`رجّعها لـ${first(c.escalated_by_name, "الموظف")}`, `Back to ${first(c.escalated_by_name, "the agent")}`)}
              </GhostButton>
              <GhostButton className={SM} disabled={busy} onClick={() => open("decide-maintenance")}>
                <Wrench className="h-3.5 w-3.5" /> {t("صيانة", "Maintenance")}
              </GhostButton>
              <PrimaryButton className={SM} disabled={busy} onClick={() => void act({ action: "decide", decision: "solve" }, t("اتقفلت", "Closed"))}>
                <CheckCircle2 className="h-3.5 w-3.5" /> {t("اقفلها — تم الحل", "Close — solved")}
              </PrimaryButton>
            </>
          )}
          <GhostButton className={SM} onClick={() => onHistory(phone)}>
            <History className="h-3.5 w-3.5" /> {t("سجل العميل", "Customer history")}
          </GhostButton>
          {busy && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
        </div>
      </div>

      {/* Why is this chat here? The new owner reads the reason first (task 14). */}
      {c && !c.closed_at && c.status === "escalated" && (
        <p className="mt-2 rounded-xl px-3 py-2 text-xs font-bold" style={{ background: `${STATUS.escalated.dot}1f`, color: STATUS.escalated.dot }}>
          {t(`صعّدها ${c.escalated_by_name || "الموظف"} للمدير — السبب:`, `Escalated by ${c.escalated_by_name || "the agent"} — reason:`)} {c.escalation_reason || "—"}
          {!me?.manager && t(" · مستنية قرار المدير", " · waiting for the manager")}
        </p>
      )}
      {c && !c.closed_at && move && move.kind !== "escalated" && c.status !== "escalated" && (mine || me?.manager) && (
        <p className="mt-2 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-600">
          {move.kind === "transfer" && (
            <>
              {t(`اتنقلت من ${move.from || "؟"} لـ${move.to || "؟"} — السبب:`, `Moved from ${move.from || "?"} to ${move.to || "?"} — reason:`)} <span className="text-slate-800">{move.reason}</span>
            </>
          )}
          {move.kind === "break_move" && t(`اتنقلت من ${move.from || "؟"} لأنه دخل بريك`, `Moved from ${move.from || "?"} because they went on break`)}
          {move.kind === "auto_assigned" && t("اتوزّعت آلي — كانت مستنية موظف متاح", "Auto-assigned — it was waiting for a free agent")}
          {move.kind === "assigned" && (
            <>
              {trSystemText(move.reason, isAr) || t("اتسندت", "Assigned")}
              {move.from ? t(` — من ${move.from}`, ` — from ${move.from}`) : ""}
            </>
          )}
          {move.kind === "escalation_returned" && (
            <>
              {t("المدير رجّعها:", "The manager handed it back:")} <span className="text-slate-800">{trSystemText(move.reason, isAr)}</span>
            </>
          )}
          <span className="ms-2 text-[11px] font-semibold text-slate-400">{timeAgo(move.at, isAr)}</span>
        </p>
      )}
      {flash && <p className="mt-2 text-xs font-extrabold" style={{ color: STATUS.solved.dot }}>✓ {flash}</p>}

      {modal === "transfer" && c && (
        <Modal title={t("نقل الشات لموظف تاني", "Transfer the chat to another agent")} onClose={() => setModal(null)}>
          <div className="space-y-3">
            <Field label={t("لمين؟", "To whom?")}>
              <select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{t("اختار موظف", "Pick an agent")}</option>
                {teammates.map((a) => (
                  <option key={a.username} value={a.username} disabled={a.on_break}>
                    {a.name} {a.on_break ? t("— في بريك", "— on break") : a.online ? t("— متصل", "— online") : t("— مش فاتح", "— offline")}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={t("سبب النقل (إجباري)", "Reason (required)")}
              hint={t("الموظف اللي هيستلم هيشوف السبب ده فوق الشات، وهيظهر في تقرير التحويلات.", "The new agent sees this above the chat, and it appears in the transfers report.")}
            >
              <textarea className={`${inputCls} min-h-[80px]`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("مثلاً: المشكلة في التطبيق وسالي متخصصة فيه", "e.g. the problem is in the app and Sally specialises in it")} />
            </Field>
            {err && <p className="text-xs font-bold text-rose-600">{err}</p>}
            <PrimaryButton className="w-full" disabled={busy || !to || reason.trim().length < 3} onClick={() => void act({ action: "transfer", to, reason }, t("اتنقلت", "Transferred"))}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowLeftRight className="h-4 w-4" />} {t("انقل", "Transfer")}
            </PrimaryButton>
          </div>
        </Modal>
      )}

      {(modal === "maintenance" || modal === "decide-maintenance") && c && (
        <Modal title={t("تحويل لصيانة", "Move to maintenance")} onClose={() => setModal(null)}>
          <div className="space-y-3">
            <Field
              label={t("رقم تيكت الصيانة", "Maintenance ticket number")}
              hint={t("بيتسجّل على العميل زي ما هتكتبه، والمدير بيراجعه.", "Recorded on the customer exactly as you type it; the manager reviews it.")}
            >
              <input className={inputCls} dir="ltr" value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="HT00655" />
            </Field>
            {err && <p className="text-xs font-bold text-rose-600">{err}</p>}
            <PrimaryButton
              className="w-full"
              disabled={busy || !ticket.trim()}
              onClick={() => void act(modal === "maintenance" ? { action: "status", to: "maintenance", ticket } : { action: "decide", decision: "maintenance", ticket }, t("اتحولت لصيانة", "Moved to maintenance"))}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />} {t("حوّل لصيانة", "Move to maintenance")}
            </PrimaryButton>
          </div>
        </Modal>
      )}

      {modal === "escalate" && c && (
        <Modal title={t("تصعيد للمدير", "Escalate to the manager")} onClose={() => setModal(null)}>
          <div className="space-y-3">
            <Field label={t("ليه؟ (إجباري)", "Why? (required)")} hint={t("المدير هيستلمها ويقرر: يقفلها أو يرجّعها ليك.", "The manager takes it and decides: close it or hand it back to you.")}>
              <textarea className={`${inputCls} min-h-[80px]`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("مثلاً: العميل طالب يكلم المدير", "e.g. the customer asked for the manager")} />
            </Field>
            {err && <p className="text-xs font-bold text-rose-600">{err}</p>}
            <PrimaryButton className="w-full" disabled={busy || reason.trim().length < 3} onClick={() => void act({ action: "escalate", reason }, t("اتصعّدت للمدير", "Escalated"))}>
              <ShieldAlert className="h-4 w-4" /> {t("صعّد", "Escalate")}
            </PrimaryButton>
          </div>
        </Modal>
      )}

      {modal === "no_answer" && c && (
        <Modal title={t("العميل لم يرد", "The customer did not answer")} onClose={() => setModal(null)}>
          <p className="mb-3 text-sm font-semibold text-slate-600">
            {t("الشات هيتنقل لتاب «لم يرد». لو العميل كتب تاني بيرجع «قيد الحل» لوحده.", "The chat moves to the No Answer tab. If the customer writes again it returns to In Progress by itself.")}
          </p>
          <p className="mb-3 text-xs font-semibold text-slate-400">
            {t(
              `على فكرة: أي شات آخر رسالة فيه منك والعميل ما ردش بيتحول لوحده الساعة ${feed?.settings.no_answer_hour ?? 17}:00.`,
              `Note: any chat where your message is the last and the customer never replied moves by itself at ${feed?.settings.no_answer_hour ?? 17}:00.`,
            )}
          </p>
          {err && <p className="mb-2 text-xs font-bold text-rose-600">{err}</p>}
          <PrimaryButton className="w-full" disabled={busy} onClick={() => void act({ action: "status", to: "no_answer" }, t("اتحولت لم يرد", "Moved to No Answer"))}>
            <PhoneOff className="h-4 w-4" /> {t("حوّلها «لم يرد»", "Mark No Answer")}
          </PrimaryButton>
        </Modal>
      )}

      {modal === "solve" && c && (
        <Modal title={t("تم الحل؟", "Solved?")} onClose={() => setModal(null)}>
          <p className="mb-3 text-sm font-semibold text-slate-600">
            {c.source === "call_center" && c.sent_by_name
              ? t(`الشات هيتقفل في الدعم ويرجع للكول سنتر لـ ${c.sent_by_name} (نفس الموظف اللي بعته).`, `The chat closes in support and goes back to ${c.sent_by_name} in the call center (the agent who sent it).`)
              : t("الشات هيتقفل. لو العميل كتب تاني هتتفتح له حالة جديدة معاك.", "The chat closes. If the customer writes again, a new case opens with you.")}
          </p>
          {err && <p className="mb-2 text-xs font-bold text-rose-600">{err}</p>}
          <PrimaryButton
            className="w-full"
            disabled={busy}
            onClick={() => void act({ action: "status", to: "solved" }, c.source === "call_center" ? t("اتقفلت ورجعت للكول سنتر", "Closed and back to the call center") : t("اتقفلت", "Closed"))}
          >
            <CheckCircle2 className="h-4 w-4" /> {t("أيوه، تم الحل", "Yes, solved")}
          </PrimaryButton>
        </Modal>
      )}
    </div>
  );
}
