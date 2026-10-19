/**
 * WhatsApp's 24-hour service window.
 *
 * Outside it, Meta refuses free-form text with error 131047 ("Re-engagement
 * message") and only an approved template gets through. The window is measured
 * from the customer's LAST INBOUND message — not from the last message in the
 * thread, which is usually ours and would make a dead conversation look open.
 *
 * This existed only as a rejection: the agent wrote a full reply, pressed send,
 * and then read an English error code. Three hundred and thirty-three of those
 * in one log. The rule is knowable before a single character is typed, so this
 * is what lets the composer say so up front.
 */

/** Meta's window, to the millisecond. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ServiceWindow = {
  /** Can we still send plain text? */
  open: boolean;
  /** When the customer last wrote, or null if they never have. */
  lastInboundAt: Date | null;
  /** Milliseconds left, 0 once closed. */
  remainingMs: number;
  /**
   * Why it is closed — so the UI can say something true rather than generic:
   * "never_wrote" needs a template because there is no conversation to continue.
   */
  reason: "open" | "expired" | "never_wrote";
};

type MessageLike = { direction?: string | null; created_at?: string | null };

/**
 * Work the window out from the thread the agent is already looking at.
 *
 * Deliberately offline: the messages are in the browser, so no request is made
 * and the answer cannot lag behind what is on screen. A thread capped at the
 * newest 500 messages is not a problem — if the last inbound fell off the end
 * it is months old, which the caller is told anyway.
 */
export function serviceWindow(messages: MessageLike[], now: Date = new Date()): ServiceWindow {
  let last: number | null = null;
  for (const m of messages) {
    if (m?.direction !== "inbound") continue;
    const t = Date.parse(String(m.created_at || ""));
    if (Number.isNaN(t)) continue;
    if (last === null || t > last) last = t;
  }

  if (last === null) {
    return { open: false, lastInboundAt: null, remainingMs: 0, reason: "never_wrote" };
  }

  const remaining = last + SERVICE_WINDOW_MS - now.getTime();
  return {
    open: remaining > 0,
    lastInboundAt: new Date(last),
    remainingMs: Math.max(0, remaining),
    reason: remaining > 0 ? "open" : "expired",
  };
}

/** "3 ساعات" / "3h" — for "the window closes in …". Hours, then minutes. */
export function formatRemaining(ms: number, isAr: boolean): string {
  const mins = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return isAr ? `${h} ساعة${m ? ` و${m} دقيقة` : ""}` : `${h}h${m ? ` ${m}m` : ""}`;
  return isAr ? `${m} دقيقة` : `${m}m`;
}

/** "منذ 3 أيام" / "3 days ago" — how long the thread has been cold. */
export function formatSince(from: Date, isAr: boolean, now: Date = new Date()): string {
  const mins = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60000));
  const days = Math.floor(mins / 1440);
  if (days >= 1) return isAr ? `${days} يوم` : `${days} day${days === 1 ? "" : "s"}`;
  const h = Math.floor(mins / 60);
  if (h >= 1) return isAr ? `${h} ساعة` : `${h}h`;
  return isAr ? `${mins} دقيقة` : `${mins}m`;
}
