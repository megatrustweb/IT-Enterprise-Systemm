"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Paperclip, X } from "lucide-react";
import { sendManualWhatsApp } from "@/lib/whatsappClient";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import {
  registerActiveWhatsAppThread,
  WHATSAPP_THREAD_INBOUND_EVENT,
} from "@/lib/whatsapp-active-thread";
import {
  buildWhatsAppMediaAttachment,
  formatMediaMessageBody,
  type WhatsAppMediaAttachment,
  validateWhatsAppMediaFile,
} from "@/lib/whatsapp-media-utils";
import { formatWhatsAppDeliveryStatus, isWhatsAppLidPhone } from "@/lib/whatsappPhoneUtils";

type ConversationSummary = {
  phone: string;
  displayPhone: string;
  isWhatsAppLid: boolean;
  lastMessage: string;
  lastDirection: string;
  lastAt: string;
  messageCount: number;
  inboundCount: number;
  outboundCount: number;
};

type ThreadMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
  wa_message_id?: string | null;
  raw_payload?: { media_kind?: string; media_mime?: string; media_data_url?: string } | null;
};

type WhatsAppHistoryLabels = {
  noConversations: string;
  noMessages: string;
  loadFailed: string;
  inbound: string;
  outbound: string;
  messagesCount: (n: number) => string;
  lastActivity: string;
  openConversation: string;
  conversationTitle: string;
  whatsAppId: string;
  close: string;
  replyPlaceholder: string;
  replyLabel: string;
  sendReply: string;
  sending: string;
  replyFailed: string;
  attachFile: string;
  removeAttachment: string;
  mediaUnsupported: string;
  mediaTooLarge: string;
};

type WhatsAppHistoryPanelProps = {
  date: string;
  search: string;
  locale: string;
  labels: WhatsAppHistoryLabels;
  onCountChange?: (count: number) => void;
  brand?: CallCenterBrand;
};

function formatPhoneLabel(phone: string, whatsAppIdLabel: string) {
  if (isWhatsAppLidPhone(phone)) {
    return `${whatsAppIdLabel}: ${phone}`;
  }
  return phone;
}

export function WhatsAppHistoryPanel({
  date,
  search,
  locale,
  labels,
  onCountChange,
  brand,
}: WhatsAppHistoryPanelProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activePhone, setActivePhone] = useState<string | null>(null);
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<WhatsAppMediaAttachment | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const searchDigits = search.replace(/\D/g, "");

  const loadConversations = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const params = new URLSearchParams();
      if (searchDigits) {
        params.set("search", searchDigits);
      } else {
        params.set("date", date);
      }
      if (brand) params.set("brand", brand);

      const response = await fetch(`/api/whatsapp/history?${params.toString()}`, {
        cache: "no-store",
      });
      const result = await response.json();

      if (!response.ok || !result.ok) {
        throw new Error(result.error || labels.loadFailed);
      }

      setConversations(Array.isArray(result.conversations) ? result.conversations : []);
    } catch (error: unknown) {
      setConversations([]);
      setLoadError(error instanceof Error ? error.message : labels.loadFailed);
    } finally {
      setIsLoading(false);
    }
  }, [brand, date, labels.loadFailed, searchDigits]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    onCountChange?.(conversations.length);
  }, [conversations.length, onCountChange]);

  const loadThreadMessages = useCallback(
    async (phone: string, options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setIsLoadingThread(true);
        setThreadError(null);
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
          throw new Error(result.error || labels.loadFailed);
        }

        const incoming = Array.isArray(result.messages) ? result.messages : [];
        setThreadMessages((prev) => {
          if (!options?.silent) return incoming;
          if (incoming.length === 0) return prev;
          return incoming;
        });
      } catch (error: unknown) {
        if (!options?.silent) {
          setThreadError(error instanceof Error ? error.message : labels.loadFailed);
        }
      } finally {
        if (!options?.silent) {
          setIsLoadingThread(false);
        }
      }
    },
    [brand, labels.loadFailed],
  );

  useEffect(() => {
    if (!activePhone) return;

    const interval = window.setInterval(() => {
      void loadThreadMessages(activePhone, { silent: true });
    }, 3000);

    return () => window.clearInterval(interval);
  }, [activePhone, loadThreadMessages]);

  useEffect(() => {
    if (!activePhone || isLoadingThread) return;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activePhone, threadMessages, isLoadingThread]);

  useEffect(() => {
    if (!activePhone) return;

    registerActiveWhatsAppThread("history", activePhone);
    return () => registerActiveWhatsAppThread("history", null);
  }, [activePhone]);

  useEffect(() => {
    if (!activePhone) return;

    const handler = () => {
      void loadThreadMessages(activePhone, { silent: true });
    };

    window.addEventListener(WHATSAPP_THREAD_INBOUND_EVENT, handler);
    return () => window.removeEventListener(WHATSAPP_THREAD_INBOUND_EVENT, handler);
  }, [activePhone, loadThreadMessages]);

  useEffect(() => {
    return () => {
      if (attachment?.previewUrl) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    };
  }, [attachment]);

  function clearAttachment() {
    setAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function openConversation(phone: string) {
    setActivePhone(phone);
    setThreadMessages([]);
    setThreadError(null);
    setReplyText("");
    setSendError(null);
    clearAttachment();
    await loadThreadMessages(phone);
  }

  function closeConversation() {
    setActivePhone(null);
    setThreadMessages([]);
    setThreadError(null);
    setReplyText("");
    setSendError(null);
    clearAttachment();
  }

  async function handleAttachmentSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const validation = validateWhatsAppMediaFile(file);
    if (!validation.ok) {
      setSendError(
        validation.error === "unsupported_type" ? labels.mediaUnsupported : labels.mediaTooLarge,
      );
      event.target.value = "";
      return;
    }

    try {
      setSendError(null);
      clearAttachment();
      const nextAttachment = await buildWhatsAppMediaAttachment(file);
      setAttachment(nextAttachment);
    } catch (error: unknown) {
      setSendError(error instanceof Error ? error.message : labels.replyFailed);
    } finally {
      event.target.value = "";
    }
  }

  async function handleSendReply() {
    if (!activePhone) return;
    if (!replyText.trim() && !attachment) return;

    const outgoingBody = attachment
      ? formatMediaMessageBody(replyText, attachment)
      : replyText.trim();

    try {
      setIsSending(true);
      setSendError(null);

      await sendManualWhatsApp({
        phone: activePhone,
        message: replyText.trim() || undefined,
        mediaBase64: attachment?.base64,
        mimeType: attachment?.mimeType,
        filename: attachment?.filename,
        brand,
      });

      setReplyText("");
      clearAttachment();
      setThreadMessages((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          customer_phone: activePhone,
          body: outgoingBody,
          created_at: new Date().toISOString(),
          direction: "outbound",
          status: "sent",
        },
      ]);

      void loadThreadMessages(activePhone, { silent: true });
    } catch (error: unknown) {
      setSendError(error instanceof Error ? error.message : labels.replyFailed);
    } finally {
      setIsSending(false);
    }
  }

  const canSendReply = Boolean(replyText.trim() || attachment);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-dashed border-emerald-200 bg-white p-10">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-700">
        {loadError}
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-emerald-200 bg-white p-7 text-center text-sm text-slate-500">
        {labels.noConversations}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {conversations.map((conversation) => (
          <button
            key={conversation.phone}
            type="button"
            onClick={() => void openConversation(conversation.phone)}
            className="w-full rounded-2xl border border-emerald-200 bg-white p-4 text-start shadow-sm transition hover:border-emerald-300 hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-800">
                    WhatsApp
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      conversation.lastDirection === "inbound"
                        ? "border-violet-200 bg-violet-50 text-violet-800"
                        : "border-teal-200 bg-teal-50 text-teal-800"
                    }`}
                  >
                    {conversation.lastDirection === "inbound"
                      ? labels.inbound
                      : labels.outbound}
                  </span>
                </div>

                <p className="truncate text-lg font-black text-slate-900" dir="ltr">
                  {formatPhoneLabel(conversation.displayPhone, labels.whatsAppId)}
                </p>

                <p className="mt-2 line-clamp-2 text-sm text-slate-600">
                  {conversation.lastMessage}
                </p>
              </div>

              <span className="shrink-0 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                {labels.messagesCount(conversation.messageCount)}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                {labels.lastActivity}{" "}
                {new Date(conversation.lastAt).toLocaleString(locale, {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
              <span className="rounded-xl border border-violet-100 bg-violet-50 px-3 py-2 font-semibold text-violet-700">
                {labels.inbound}: {conversation.inboundCount}
              </span>
              <span className="rounded-xl border border-teal-100 bg-teal-50 px-3 py-2 font-semibold text-teal-700">
                {labels.outbound}: {conversation.outboundCount}
              </span>
            </div>
          </button>
        ))}
      </div>

      {activePhone && (
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-emerald-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-emerald-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 p-2.5 text-white">
                  <MessageCircle className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-base font-bold text-emerald-800">
                    {labels.conversationTitle}
                  </div>
                  <div className="text-xs text-slate-500" dir="ltr">
                    {formatPhoneLabel(activePhone, labels.whatsAppId)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={closeConversation}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"
                aria-label={labels.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              {isLoadingThread && (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                </div>
              )}

              {!isLoadingThread && threadError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  {threadError}
                </div>
              )}

              {!isLoadingThread && !threadError && threadMessages.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                  {labels.noMessages}
                </div>
              )}

              {!isLoadingThread && !threadError && threadMessages.length > 0 && (
                <div className="space-y-3">
                      {threadMessages.map((message) => {
                    const isInbound = message.direction === "inbound";
                    const deliveryLabel = formatWhatsAppDeliveryStatus(
                      message.status,
                      locale.startsWith("ar") ? "ar" : "en",
                    );

                    return (
                      <div
                        key={message.id}
                        className={`flex ${isInbound ? "justify-start" : "justify-end"}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl border px-4 py-3 shadow-sm ${
                            isInbound
                              ? "border-violet-200 bg-violet-50 text-slate-800"
                              : "border-emerald-200 bg-emerald-50 text-slate-800"
                          }`}
                        >
                          <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                            <span
                              className={
                                isInbound ? "text-violet-700" : "text-emerald-700"
                              }
                            >
                              {isInbound ? labels.inbound : labels.outbound}
                            </span>
                            {deliveryLabel && (
                              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                {deliveryLabel}
                              </span>
                            )}
                          </div>
                          {message.raw_payload?.media_kind === "audio" && message.raw_payload?.media_data_url ? (
                            <audio controls src={message.raw_payload.media_data_url} className="h-9 max-w-[220px]" />
                          ) : (
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">
                              {message.body}
                            </p>
                          )}
                          <p className="mt-2 text-[11px] text-slate-400">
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
                  <div ref={chatEndRef} />
                </div>
              )}
            </div>

            <div className="space-y-3 border-t border-emerald-100 px-5 py-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,.doc,.docx,.xls,.xlsx,text/plain"
                className="hidden"
                onChange={(event) => void handleAttachmentSelect(event)}
              />

              {attachment && (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                  {attachment.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={attachment.previewUrl}
                      alt={attachment.filename}
                      className="h-14 w-14 rounded-lg border border-emerald-100 object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-emerald-100 bg-white text-[10px] font-bold text-emerald-700">
                      FILE
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-800">{attachment.filename}</div>
                    <div className="text-[11px] text-slate-500">
                      {(attachment.size / 1024 / 1024).toFixed(2)} MB
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearAttachment}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-white"
                    aria-label={labels.removeAttachment}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="whatsapp-history-reply"
                    className="block text-xs font-bold text-slate-600"
                  >
                    {labels.replyLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-50"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    {labels.attachFile}
                  </button>
                </div>
                <textarea
                  id="whatsapp-history-reply"
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  placeholder={labels.replyPlaceholder}
                  dir="auto"
                  rows={3}
                  className="min-h-[88px] w-full resize-none rounded-xl border border-emerald-200 bg-white px-4 py-3 text-base leading-relaxed text-slate-900 caret-emerald-600 placeholder:text-slate-400 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-200"
                />
              </div>

              {sendError && (
                <div className="text-sm font-medium text-rose-600">{sendError}</div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isSending || !canSendReply}
                  onClick={() => void handleSendReply()}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-3 text-sm font-bold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {labels.sending}
                    </>
                  ) : (
                    labels.sendReply
                  )}
                </button>

                <button
                  type="button"
                  onClick={closeConversation}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  {labels.close}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export type { WhatsAppHistoryLabels };
