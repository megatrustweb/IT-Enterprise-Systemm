"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader2, MessageCircle, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { sendManualWhatsApp } from "@/lib/whatsappClient";
import { getCallCenterBrandFromPathname, type CallCenterBrand } from "@/lib/call-center-workspaces";
import {
  isSameWhatsAppThread,
  notifyWhatsAppThreadInbound,
  registerActiveWhatsAppThread,
} from "@/lib/whatsapp-active-thread";
import {
  formatWhatsAppPhoneLabel,
  formatWhatsAppDeliveryStatus,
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

type ThreadMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
  wa_message_id?: string | null;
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
    chatHistory: "سجل المحادثة",
    inbound: "واردة",
    outbound: "صادرة",
    loadingHistory: "جاري تحميل المحادثة...",
    noHistory: "لا توجد رسائل سابقة",
    historyFailed: "تعذر تحميل سجل المحادثة",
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
    chatHistory: "Chat history",
    inbound: "Inbound",
    outbound: "Outbound",
    loadingHistory: "Loading conversation...",
    noHistory: "No previous messages",
    historyFailed: "Could not load chat history",
  },
} as const;

function getShownIdsStorageKey(brand: CallCenterBrand | null) {
  return brand ? `${STORAGE_KEY}:${brand}` : STORAGE_KEY;
}

function loadShownIds(brand: CallCenterBrand | null): Record<string, boolean> {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage.getItem(getShownIdsStorageKey(brand));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveShownIds(brand: CallCenterBrand | null, ids: Record<string, boolean>) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(getShownIdsStorageKey(brand), JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function GlobalWhatsAppNotifier() {
  const pathname = usePathname();
  // The Omnichannel Inbox (and the agent-desk WhatsApp view) already shows every
  // conversation, so the floating popup is redundant there — suppress it on those
  // pages only (it still shows on the Calls page so agents don't miss messages).
  // The Technical Support workspace is chat-only and always on its inbox, so the
  // popup is pure noise there — suppress it for all support agents (current + new).
  const onInboxPage =
    (pathname || "").startsWith("/dashboard/crm/omnichannel-inbox") ||
    (pathname || "").startsWith("/dashboard/agent-desk") ||
    (pathname || "").startsWith("/dashboard/birdie-support");
  const brand = getCallCenterBrandFromPathname(pathname || "");
  const { language } = useLanguage();
  const t = copy[language];
  const locale = language === "ar" ? "ar-EG" : "en-GB";

  const [messages, setMessages] = useState<InboundMessage[]>([]);
  const [activeMessage, setActiveMessage] = useState<InboundMessage | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isReplying, setIsReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isCenterOpen, setIsCenterOpen] = useState(false);
  const [chatHistory, setChatHistory] = useState<ThreadMessage[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">(
    "default",
  );

  const shownMessageIdsRef = useRef<Record<string, boolean>>({});
  const lastSeenAtRef = useRef<string>(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  const chatHistoryEndRef = useRef<HTMLDivElement | null>(null);
  const activeMessageRef = useRef<InboundMessage | null>(null);
  // On the chat pages the popup is never drawn, so it must never open either.
  // Until 2 Dec 2026 it did open there, invisibly, on the last customer who wrote;
  // nobody could close what nobody could see, so it stayed on him and marked his
  // NEXT message read within 3 s, before the agent ever saw it as unread (and, by
  // conversation id, even his support chat when the alert was a sales agent's).
  // There it now only rings and notifies; reading is the agent opening the chat.
  const onInboxPageRef = useRef(onInboxPage);
  onInboxPageRef.current = onInboxPage;

  // Admin & the CRM manager (m_518) use MegaChat instead — never show the floating
  // popup/notification for them.
  const [isAdminUser, setIsAdminUser] = useState(false);
  const isAdminRef = useRef(false);
  useEffect(() => {
    const role = (localStorage.getItem("user_role") || "").toLowerCase();
    const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase();
    const suppress = role === "admin" || username === "admin" || username === "m_518" || username === "dr.nessren" || username === "reem.youssif" || username === "asmaa.ahmed";
    isAdminRef.current = suppress;
    setIsAdminUser(suppress);
  }, []);

  useEffect(() => {
    shownMessageIdsRef.current = loadShownIds(brand);
    lastSeenAtRef.current = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    setMessages([]);
    setActiveMessage(null);
    setIsCenterOpen(false);

    if (typeof window !== "undefined" && "Notification" in window) {
      setNotificationPermission(Notification.permission);
    } else {
      setNotificationPermission("unsupported");
    }
  }, [brand]);

  useEffect(() => {
    activeMessageRef.current = activeMessage;
  }, [activeMessage]);

  // Arriving on a chat page with a popup still open (opened on the Calls page, say)
  // closes it WITHOUT marking anything read: the chat list there shows it as unread.
  useEffect(() => {
    if (!onInboxPage) return;
    activeMessageRef.current = null;
    setActiveMessage(null);
    setIsCenterOpen(false);
  }, [onInboxPage]);

  useEffect(() => {
    if (activeMessage?.customer_phone) {
      registerActiveWhatsAppThread("popup", activeMessage.customer_phone);
      return () => registerActiveWhatsAppThread("popup", null);
    }

    registerActiveWhatsAppThread("popup", null);
    return undefined;
  }, [activeMessage?.customer_phone]);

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

      // Never on a chat page (see onInboxPageRef): there it only rings.
      if (!onInboxPageRef.current) {
        setActiveMessage(message);
        setReplyText("");
        setReplyError(null);
      }

      void playNotificationSound();
      void showBrowserNotification(message);
    },
    [playNotificationSound, showBrowserNotification],
  );

  const loadChatHistory = useCallback(
    async (phone: string, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setIsLoadingHistory(true);
        setHistoryError(null);
        setChatHistory([]);
      }

      try {
        const response = await fetch(
          `/api/whatsapp/history/messages?phone=${encodeURIComponent(phone)}${
            brand ? `&brand=${encodeURIComponent(brand)}` : ""
          }`,
          { cache: "no-store" },
        );
        const result = await response.json();

        if (!response.ok || !result.ok) {
          throw new Error(result.error || t.historyFailed);
        }

        const incoming = Array.isArray(result.messages) ? result.messages : [];
        setChatHistory((prev) => {
          if (!options?.silent) return incoming;
          if (incoming.length === 0) return prev;
          return incoming;
        });
      } catch (error: unknown) {
        if (!options?.silent) {
          setHistoryError(error instanceof Error ? error.message : t.historyFailed);
        }
      } finally {
        if (!options?.silent) {
          setIsLoadingHistory(false);
        }
      }
    },
    [brand, t.historyFailed],
  );

  const loadChatHistoryRef = useRef(loadChatHistory);
  loadChatHistoryRef.current = loadChatHistory;

  useEffect(() => {
    let stopped = false;

    async function pollInbound() {
      if (isAdminRef.current) return; // admin: no WhatsApp popup/notification at all
      try {
        // An agent only ever receives popups for numbers assigned to them — always
        // pass owner=<username> so the server filters by ownership, regardless of
        // which page/brand they're on (admin & m_518 are already suppressed above).
        const agentUsername =
          (typeof window !== "undefined"
            ? window.localStorage.getItem("ops_matrix_username")
            : ""
          )?.trim().toLowerCase() || "";
        // Fail closed: a non-admin agent with no resolvable username must NEVER see
        // other agents' messages. Without an owner the server returns everything, so
        // if we can't identify the agent we simply don't poll.
        if (!agentUsername) return;
        const ownerParam = `&owner=${encodeURIComponent(agentUsername)}`;

        const response = await fetch(
          `/api/whatsapp/inbound/latest?since=${encodeURIComponent(lastSeenAtRef.current)}${
            brand ? `&brand=${encodeURIComponent(brand)}` : ""
          }${ownerParam}`,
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
          if (shownMessageIdsRef.current[msg.id]) continue;

          const customerPhone =
            normalizeWhatsAppPhone(msg.customer_phone) ||
            String(msg.customer_phone || "").trim();

          if (!customerPhone) continue;

          const msgTime = new Date(msg.created_at).getTime();
          const lastSeenTime = new Date(lastSeenAtRef.current).getTime();
          if (msgTime > lastSeenTime) {
            lastSeenAtRef.current = msg.created_at;
          }

          // A message in the chat the agent is looking at needs no ring. On a chat
          // page that is the chat open in the inbox, and only while this window is in
          // front: a minimised or covered window still rings for it.
          const onChatPage = onInboxPageRef.current;
          const lookingAtIt =
            isSameWhatsAppThread(customerPhone) &&
            (!onChatPage || (document.visibilityState === "visible" && document.hasFocus()));
          if (lookingAtIt) {
            shownMessageIdsRef.current[msg.id] = true;
            saveShownIds(brand, shownMessageIdsRef.current);
            notifyWhatsAppThreadInbound(customerPhone);

            // Marks read only from the popup the agent can SEE (never on a chat page,
            // where the inbox's own open chat keeps itself read).
            const openPopup = onChatPage ? null : activeMessageRef.current;
            if (openPopup && isSameWhatsAppThread(openPopup.customer_phone)) {
              void loadChatHistoryRef.current(openPopup.customer_phone, { silent: true });
              void markConversationRead(msg.conversation_id);
            }
            continue;
          }

          shownMessageIdsRef.current[msg.id] = true;
          saveShownIds(brand, shownMessageIdsRef.current);

          addInboundMessage({
            ...msg,
            customer_phone: customerPhone,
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
  }, [addInboundMessage, brand]);

  useEffect(() => {
    if (!activeMessage?.customer_phone) {
      if (!activeMessage) {
        setChatHistory([]);
        setHistoryError(null);
      }
      return;
    }

    void loadChatHistory(activeMessage.customer_phone);
  }, [activeMessage?.customer_phone, activeMessage?.id, loadChatHistory]);

  useEffect(() => {
    if (!activeMessage || isLoadingHistory) return;
    chatHistoryEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessage, chatHistory, isLoadingHistory]);

  const displayMessages = useMemo(() => {
    if (chatHistory.length > 0) return chatHistory;

    if (!activeMessage) return [];

    return [
      {
        id: activeMessage.id,
        customer_phone: activeMessage.customer_phone,
        body: activeMessage.body,
        created_at: activeMessage.created_at,
        direction: activeMessage.direction || "inbound",
        status: activeMessage.status ?? null,
        wa_message_id: activeMessage.wa_message_id ?? null,
      },
    ];
  }, [activeMessage, chatHistory]);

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
        brand: brand ?? undefined,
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
    setChatHistory([]);
    setHistoryError(null);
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

  // On the Omnichannel Inbox page, hide the notifier entirely (all hooks above
  // still run — this only skips rendering the popup/center).
  if (onInboxPage) return null;
  // Admin never sees the WhatsApp popup/notification (uses MegaChat instead).
  if (isAdminUser) return null;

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
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-emerald-200 bg-white shadow-2xl">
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

            <div className="flex min-h-0 flex-1 flex-col space-y-4 px-5 py-5">
              <div>
                <div className="mb-2 text-xs font-bold text-slate-600">{t.chatHistory}</div>
                <div className="max-h-[280px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                  {isLoadingHistory && (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                      <span className="ms-2 text-sm text-slate-500">{t.loadingHistory}</span>
                    </div>
                  )}

                  {!isLoadingHistory && historyError && (
                    <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                      {historyError}
                    </div>
                  )}

                  {!isLoadingHistory && displayMessages.length === 0 && (
                    <div className="py-6 text-center text-sm text-slate-500">{t.noHistory}</div>
                  )}

                  {!isLoadingHistory && displayMessages.length > 0 && (
                    <div className="space-y-3">
                      {displayMessages.map((message, index) => {
                        const isInbound = message.direction === "inbound";
                        const isLatest = index === displayMessages.length - 1;

                        return (
                          <div
                            key={message.id}
                            className={`flex ${isInbound ? "justify-start" : "justify-end"}`}
                          >
                            <div
                              className={`max-w-[90%] rounded-2xl border px-3 py-2.5 shadow-sm ${
                                isInbound
                                  ? "border-violet-200 bg-violet-50 text-slate-800"
                                  : "border-emerald-200 bg-emerald-50 text-slate-800"
                              } ${isLatest ? "ring-2 ring-emerald-300" : ""}`}
                            >
                              <div className="mb-1 text-[10px] font-bold">
                                <span className={isInbound ? "text-violet-700" : "text-emerald-700"}>
                                  {isInbound ? t.inbound : t.outbound}
                                </span>
                                {formatWhatsAppDeliveryStatus(message.status, language) && (
                                  <span className="ms-2 font-semibold text-slate-500">
                                    · {formatWhatsAppDeliveryStatus(message.status, language)}
                                  </span>
                                )}
                              </div>
                              <p className="whitespace-pre-wrap text-sm leading-relaxed">{message.body}</p>
                              <p className="mt-1.5 text-[10px] text-slate-400">
                                {new Date(message.created_at).toLocaleString(locale, {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                      <div ref={chatHistoryEndRef} />
                    </div>
                  )}
                </div>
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
