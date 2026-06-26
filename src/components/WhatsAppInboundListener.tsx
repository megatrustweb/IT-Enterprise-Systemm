"use client";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { supabase } from "@/lib/supabase";
import { sendWhatsAppAfterCall } from "@/lib/whatsappClient";

type IncomingWhatsAppMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  conversation_id?: string | null;
};

const copy = {
  ar: {
    title: "رسالة واتساب جديدة",
    from: "من الرقم:",
    replyPlaceholder: "اكتب رد الموظفة هنا...",
    replyFailed: "فشل إرسال الرد",
    sendReply: "رد واتساب",
    sending: "جاري الإرسال...",
    close: "إغلاق",
  },
  en: {
    title: "New WhatsApp message",
    from: "From:",
    replyPlaceholder: "Type your reply here...",
    replyFailed: "Failed to send reply",
    sendReply: "Send reply",
    sending: "Sending...",
    close: "Close",
  },
} as const;

export function WhatsAppInboundListener() {
  const { language } = useLanguage();
  const t = copy[language];
  const [incoming, setIncoming] = useState<IncomingWhatsAppMessage | null>(null);
  const [replyText, setReplyText] = useState("");
  const [isReplying, setIsReplying] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);

  useEffect(() => {
    const channel = supabase
      .channel("employee-whatsapp-inbound")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "whatsapp_messages",
          filter: "direction=eq.inbound",
        },
        (payload) => {
          const row = payload.new as IncomingWhatsAppMessage;

          if (!row?.customer_phone || !row?.body) return;

          setIncoming(row);
          setReplyText("");
          setReplyError(null);

          try {
            const audio = new Audio("/notification.mp3");
            void audio.play();
          } catch {
            // Ignore autoplay errors
          }
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  if (!incoming) return null;

  async function handleReply() {
    if (!incoming?.customer_phone) return;
    if (!replyText.trim()) return;

    try {
      setIsReplying(true);
      setReplyError(null);

      await sendWhatsAppAfterCall({
        phone: incoming.customer_phone,
        callId: `reply-${incoming.id}-${Date.now()}`,
        message: replyText.trim(),
      });

      setIncoming(null);
      setReplyText("");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t.replyFailed;
      setReplyError(message);
    } finally {
      setIsReplying(false);
    }
  }

  return (
    <div className="fixed bottom-6 end-6 z-[9999] w-[380px] max-w-[calc(100vw-24px)] rounded-2xl border border-emerald-200 bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-emerald-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 p-2 text-white">
            <MessageCircle className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-emerald-800">{t.title}</div>
            <div className="text-xs text-slate-500" dir="ltr">
              {t.from} {incoming.customer_phone}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIncoming(null)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100"
          aria-label={t.close}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 px-4 py-4">
        <div className="whitespace-pre-wrap rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-slate-800">
          {incoming.body}
        </div>

        <textarea
          value={replyText}
          onChange={(event) => setReplyText(event.target.value)}
          placeholder={t.replyPlaceholder}
          className="min-h-[90px] w-full resize-none rounded-xl border border-slate-200 p-3 text-sm text-slate-800 outline-none transition focus:border-emerald-400"
        />

        {replyError && <div className="text-sm text-rose-600">{replyError}</div>}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={isReplying || !replyText.trim()}
            onClick={() => void handleReply()}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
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
            onClick={() => setIncoming(null)}
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
