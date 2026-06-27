"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MessageCircle, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { sendManualWhatsApp } from "@/lib/whatsappClient";
import {
  formatWhatsAppPhoneLabel,
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
} from "@/lib/whatsappPhoneUtils";

type InboundMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  conversation_id?: string | null;
  direction?: string;
  status?: string;
  wa_message_id?: string | null;
  source?: "conversation" | "message";
};

function formatSenderLabel(
  phone: string,
  labels: { from: string; whatsAppId: string },
) {
  const { isLid, label } = formatWhatsAppPhoneLabel(normalizeWhatsAppPhone(phone) || phone);
  if (isLid || isWhatsAppLidPhone(phone)) {
    return `${labels.whatsAppId}: ${label}`;
  }
  return `${labels.from} ${label}`;
}

const STORAGE_KEY = "shown_whatsapp_inbound_message_ids_v4";

async function markConversationRead(conversationId: string | null | undefined) {
  if (!conversationId) return;

  try {
    await fetch("/api/whatsapp/conversations/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId }),
    });
  } catch {
    // non-blocking
  }
}

const copy = {
  ar: {
    whatsApp: "واتساب",
    centerTitle: "رسائل واتساب واردة",
    centerSubtitle: (n: number) => `${n} رسالة غير مغلقة`,
    popupTitle: "رسالة واتساب جديدة",
    from: "من الرقم:",
    whatsAppId: "WhatsApp ID",
    replyPlaceholder: "اكتب رد الموظفة هنا...",
    replyLabel: "رد الموظفة",
    replyFailed: "فشل إرسال الرد",
    sendReply: "رد واتساب",
    sending: "جاري الإرسال...",
    close: "إغلاق",
    enableNotifications: "تفعيل إشعارات الواتساب",
    browserNotificationTitle: "رسالة واتساب جديدة",
  },
  en: {
    whatsApp: "WhatsApp",
    centerTitle: "Inbound WhatsApp messages",
    centerSubtitle: (n: number) => `${n} open message${n === 1 ? "" : "s"}`,
    popupTitle: "New WhatsApp message",
    from: "From:",
    whatsAppId: "WhatsApp ID",
    replyPlaceholder: "Type your reply here...",
    replyLabel: "Your reply",
    replyFailed: "Failed to send reply",
    sendReply: "Send reply",
    sending: "Sending...",
    close: "Close",
    enableNotifications: "Enable WhatsApp Notifications",
    browserNotificationTitle: "New WhatsApp message",
  },
} as const;

function loadShownIds(): Record<string, boolean> {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveShownIds(ids: Record<string, boolean>) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function GlobalWhatsAppNotifier() {
  const { language } = useLanguage();
  const t = copy[language];
  const locale = language === "ar" ? "ar-EG" : "en-GB";

  const [messages, setMessages] = useState<InboundMessage[]>([]);
  const [activeMessage, setActiveMessage] = useState<InboundMessage | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isReplying, setIsReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isCenterOpen, setIsCenterOpen] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">(
    "default",
  );

  const shownMessageIdsRef = useRef<Record<string, boolean>>({});
  const lastSeenAtRef = useRef<string>(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

  useEffect(() => {
    shownMessageIdsRef.current = loadShownIds();

    if (typeof window !== "undefined" && "Notification" in window) {
      setNotificationPermission(Notification.permission);
    } else {
      setNotificationPermission("unsupported");
    }
  }, []);

  const unreadCount = messages.length;

  const playNotificationSound = useCallback(async () => {
    try {
      const audio = new Audio("/notification.mp3");
      audio.volume = 0.8;
      await audio.play();
    } catch {
      // Browser may block autoplay.
    }
  }, []);

  const showBrowserNotification = useCallback(
    async (message: InboundMessage) => {
      try {
        if (!("Notification" in window)) return;
        if (Notification.permission !== "granted") return;

        new Notification(t.browserNotificationTitle, {
          body: `${formatSenderLabel(message.customer_phone, t)}: ${message.body}`,
          icon: "/favicon.ico",
        });
      } catch {
        // ignore notification errors
      }
    },
    [t.browserNotificationTitle],
  );

  const addInboundMessage = useCallback(
    (message: InboundMessage) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [message, ...prev].slice(0, 50);
      });

      setActiveMessage(message);
      setReplyText("");
      setReplyError(null);

      void playNotificationSound();
      void showBrowserNotification(message);
    },
    [playNotificationSound, showBrowserNotification],
  );

  useEffect(() => {
    let stopped = false;

    async function pollInbound() {
      try {
        const response = await fetch(
          `/api/whatsapp/inbound/latest?since=${encodeURIComponent(lastSeenAtRef.current)}`,
          { cache: "no-store" },
        );

        const result = await response.json();

        if (!response.ok || !result.ok) {
          console.warn("[WhatsApp] inbound polling failed:", result.error);
          return;
        }

        const incomingMessages: InboundMessage[] = Array.isArray(result.messages)
          ? result.messages
          : [];

        if (!incomingMessages.length) return;

        const sorted = [...incomingMessages].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        );

        for (const msg of sorted) {
          if (!msg?.id) continue;

          const senderKey =
            String(msg.customer_phone || "").trim() ||
            String(msg.wa_message_id || "").trim() ||
            msg.id;

          if (!senderKey) continue;
          if (shownMessageIdsRef.current[msg.id]) continue;

          shownMessageIdsRef.current[msg.id] = true;
          saveShownIds(shownMessageIdsRef.current);

          const msgTime = new Date(msg.created_at).getTime();
          const lastSeenTime = new Date(lastSeenAtRef.current).getTime();
          if (msgTime > lastSeenTime) {
            lastSeenAtRef.current = msg.created_at;
          }

          addInboundMessage({
            ...msg,
            customer_phone: senderKey,
            body: String(msg.body || "").trim() || "(no text)",
          });
        }
      } catch (error) {
        console.warn("[WhatsApp] inbound polling error:", error);
      }
    }

    void pollInbound();

    const interval = window.setInterval(() => {
      if (!stopped) {
        void pollInbound();
      }
    }, 3000);

    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [addInboundMessage]);

  async function handleEnableNotifications() {
    if (!("Notification" in window)) return;

    if (Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
    }
  }

  async function handleReply(message: InboundMessage | null) {
    if (!message?.customer_phone) return;
    if (!replyText.trim()) return;

    try {
      setIsReplying(true);
      setReplyError(null);

      await sendManualWhatsApp({
        phone: message.customer_phone,
        message: replyText.trim(),
      });

      await markConversationRead(message.conversation_id);

      setMessages((prev) => prev.filter((m) => m.id !== message.id));
      setActiveMessage(null);
      setReplyText("");
    } catch (error: unknown) {
      setReplyError(error instanceof Error ? error.message : t.replyFailed);
    } finally {
      setIsReplying(false);
    }
  }

  function dismissActive() {
    void markConversationRead(activeMessage?.conversation_id);
    setActiveMessage(null);
    setReplyText("");
    setReplyError(null);
  }

  function openMessage(message: InboundMessage) {
    setActiveMessage(message);
    setIsCenterOpen(false);
    setReplyText("");
    setReplyError(null);
  }

  function dismissFromCenter(messageId: string) {
    const message = messages.find((m) => m.id === messageId);
    void markConversationRead(message?.conversation_id);
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    if (activeMessage?.id === messageId) {
      dismissActive();
    }
  }

  const sortedMessages = useMemo(() => {
    return [...messages].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
  }, [messages]);

  const showEnableNotificationsButton =
    notificationPermission === "default" || notificationPermission === "denied";

  return (
    <>
      <div className="fixed bottom-20 end-3 z-[99998] flex flex-col items-end gap-2 pb-safe sm:bottom-6 sm:start-6 sm:items-start">
        {showEnableNotificationsButton && (
          <button
            type="button"
            onClick={() => void handleEnableNotifications()}
            className="rounded-full border border-emerald-200 bg-white px-3 py-2 text-[11px] font-bold text-emerald-800 shadow-md transition hover:bg-emerald-50"
          >
            {t.enableNotifications}
          </button>
        )}

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => setIsCenterOpen((value) => !value)}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-3 text-sm font-bold text-white shadow-2xl transition hover:brightness-105"
          >
            <MessageCircle className="h-4 w-4" />
            <span>{t.whatsApp}</span>
            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-black text-emerald-700">
              {unreadCount}
            </span>
          </button>
        )}
      </div>

      {isCenterOpen && unreadCount > 0 && (
        <div className="fixed bottom-36 end-3 z-[99999] w-[min(360px,calc(100vw-1.5rem))] rounded-2xl border border-emerald-200 bg-white pb-safe shadow-2xl sm:bottom-24 sm:start-6">
          <div className="flex items-center justify-between border-b border-emerald-100 px-4 py-3">
            <div>
              <div className="text-sm font-bold text-emerald-800">{t.centerTitle}</div>
              <div className="text-xs text-slate-500">{t.centerSubtitle(unreadCount)}</div>
            </div>

            <button
              type="button"
              onClick={() => setIsCenterOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"
              aria-label={t.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-[360px] overflow-y-auto p-2">
            {sortedMessages.map((msg) => (
              <div
                key={msg.id}
                className="mb-2 rounded-xl border border-emerald-100 bg-emerald-50/80 p-3"
              >
                <button
                  type="button"
                  onClick={() => openMessage(msg)}
                  className="w-full text-start hover:opacity-90"
                >
                  <div className="text-xs font-bold text-emerald-800" dir="ltr">
                    {formatSenderLabel(msg.customer_phone, t)}
                  </div>
                  <div className="mt-1 line-clamp-2 text-sm text-slate-800">{msg.body}</div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {new Date(msg.created_at).toLocaleString(locale)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => dismissFromCenter(msg.id)}
                  className="mt-2 text-[11px] font-semibold text-slate-500 hover:text-slate-700"
                >
                  {t.close}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeMessage && (
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="whatsapp-popup-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-emerald-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-emerald-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 p-2.5 text-white">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div>
                  <div id="whatsapp-popup-title" className="text-base font-bold text-emerald-800">
                    {t.popupTitle}
                  </div>
                  <div className="text-xs text-slate-500" dir="ltr">
                    {formatSenderLabel(activeMessage.customer_phone, t)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={dismissActive}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-5">
              <div className="whitespace-pre-wrap rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm leading-relaxed text-slate-800">
                {activeMessage.body}
              </div>

              <div>
                <label
                  htmlFor="whatsapp-reply-input"
                  className="mb-1.5 block text-xs font-bold text-slate-600"
                >
                  {t.replyLabel}
                </label>
                <textarea
                  id="whatsapp-reply-input"
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  placeholder={t.replyPlaceholder}
                  autoFocus
                  dir="auto"
                  className="min-h-[110px] w-full resize-none rounded-xl border border-emerald-200 bg-white px-4 py-3 text-base leading-relaxed text-slate-900 caret-emerald-600 placeholder:text-slate-400 outline-none ring-0 transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
                />
              </div>

              {replyError && <div className="text-sm font-medium text-rose-600">{replyError}</div>}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isReplying || !replyText.trim()}
                  onClick={() => void handleReply(activeMessage)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-3 text-sm font-bold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isReplying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t.sending}
                    </>
                  ) : (
                    t.sendReply
                  )}
                </button>

                <button
                  type="button"
                  onClick={dismissActive}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  {t.close}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
