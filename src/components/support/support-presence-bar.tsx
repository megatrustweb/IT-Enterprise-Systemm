"use client";

import { useState } from "react";
import { Coffee, Loader2, Play } from "lucide-react";
import { STATUS, supportPost, errText, timeAgo, useSupportT, type CasesFeed } from "@/components/support/support-ui";

/**
 * The strip above the support inbox: am I online or on break (MC-SUP-01 task 16), and
 * who else on the team is. A break stops new chats coming to me and hands my
 * In Progress chats to whoever is free; ending it puts me back in the rotation.
 */
export function SupportPresenceBar({ feed, refresh }: { feed: CasesFeed | null; refresh: () => Promise<void> | void }) {
  const { isAr, t } = useSupportT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!feed) return null;
  const me = feed.team.find((a) => a.username === feed.me.username);
  const workers = feed.team.filter((a) => a.role !== "manager");
  const isAgent = Boolean(me && me.role !== "manager");

  async function toggle() {
    if (!me) return;
    setBusy(true);
    const r = await supportPost<{ moved?: number; kept?: number; assigned?: number }>("/api/support/break", { on: !me.on_break });
    setBusy(false);
    if (!r.ok) setNote(errText(r, isAr));
    else if (!me.on_break) {
      const moved = r.moved ? t(`، واتنقل ${r.moved} شات قيد الحل لزمايلك`, `, and ${r.moved} in-progress chat(s) moved to your teammates`) : "";
      const kept = r.kept ? t(` (${r.kept} فضلوا معاك: مفيش حد متاح)`, ` (${r.kept} stayed with you: nobody is free)`) : "";
      setNote(t("إنت في بريك — مفيش شات جديد هيوصلك", "You are on break — no new chats will come to you") + moved + kept + ".");
    } else setNote(t("رجعت — الشاتات الجديدة هتوصلك تاني.", "You are back — new chats will come to you again."));
    setTimeout(() => setNote(""), 6000);
    await refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm" dir={isAr ? "rtl" : "ltr"}>
      {isAgent && me && (
        <>
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-extrabold"
            style={me.on_break ? { background: "#D99A3D22", color: "#9C6425" } : { background: `${STATUS.solved.dot}22`, color: "#5d7b3f" }}
          >
            {me.on_break ? <Coffee className="h-3.5 w-3.5" /> : <span className="h-2 w-2 rounded-full" style={{ background: STATUS.solved.dot }} />}
            {me.on_break ? t(`في بريك ${timeAgo(me.break_since, true)}`, `On break · ${timeAgo(me.break_since, false)}`) : t("متصل — بتستقبل شاتات", "Online — receiving chats")}
          </span>
          <button
            onClick={() => void toggle()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition disabled:opacity-50"
            style={me.on_break ? { background: "var(--mc-amber-fill, #D99A3D)", color: "#1E1822" } : { background: "#F0E2C8", color: "#9C6425" }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : me.on_break ? <Play className="h-3.5 w-3.5" /> : <Coffee className="h-3.5 w-3.5" />}
            {me.on_break ? t("إنهاء البريك", "End break") : t("بريك", "Break")}
          </button>
        </>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-extrabold text-slate-400">{t("الفريق:", "Team:")}</span>
        {workers.map((a) => (
          <span
            key={a.username}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600"
            title={a.on_break ? t(`في بريك ${timeAgo(a.break_since, true)}`, `On break · ${timeAgo(a.break_since, false)}`) : a.online ? t("متصل", "Online") : t("مش فاتح", "Offline")}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: a.on_break ? "#D99A3D" : a.online ? STATUS.solved.dot : "#C9BBA8" }} />
            {a.name.split(" ")[0]}
            {a.on_break && <Coffee className="h-3 w-3" />}
          </span>
        ))}
      </div>
      <span className="ms-auto text-[11px] font-bold text-slate-400">
        {t("التوزيع:", "Distribution:")} {feed.settings.distribution_mode === "least_load" ? t("حسب الضغط", "by workload") : t("بالدور", "round-robin")}
        {feed.unassigned > 0 && <span className="ms-2 text-rose-500">· {t(`${feed.unassigned} مستنية موظف متاح`, `${feed.unassigned} waiting for a free agent`)}</span>}
      </span>
      {note && <p className="w-full text-xs font-extrabold" style={{ color: "#9C6425" }}>{note}</p>}
    </div>
  );
}
