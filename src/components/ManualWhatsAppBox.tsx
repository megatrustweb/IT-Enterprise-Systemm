"use client";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { sendManualWhatsApp } from "@/lib/whatsappClient";

type ManualWhatsAppBoxProps = {
  defaultPhone?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
};

const copy = {
  ar: {
    title: "واتساب العميل",
    subtitle: "أرسلي رسالة واتساب يدوياً لأي رقم عميل.",
    phoneLabel: "رقم الواتساب",
    phonePlaceholder: "01xxxxxxxxx",
    messageLabel: "الرسالة",
    messagePlaceholder: "اكتب رسالة الواتساب هنا...",
    send: "إرسال واتساب",
    sending: "جاري الإرسال...",
    success: "تم إرسال رسالة الواتساب بنجاح",
    phoneRequired: "يرجى إدخال رقم الواتساب",
    messageRequired: "يرجى إدخال الرسالة",
    sendFailed: "فشل إرسال رسالة الواتساب",
  },
  en: {
    title: "Customer WhatsApp",
    subtitle: "Send a WhatsApp message manually to any customer number.",
    phoneLabel: "WhatsApp number",
    phonePlaceholder: "01xxxxxxxxx",
    messageLabel: "Message",
    messagePlaceholder: "اكتب رسالة الواتساب هنا...",
    send: "Send WhatsApp",
    sending: "Sending...",
    success: "WhatsApp message sent successfully",
    phoneRequired: "Please enter WhatsApp number",
    messageRequired: "Please enter message",
    sendFailed: "Failed to send WhatsApp message",
  },
} as const;

export function ManualWhatsAppBox({
  defaultPhone = "",
  leadId,
  agentId,
  agentName,
  customerName,
}: ManualWhatsAppBoxProps) {
  const { language } = useLanguage();
  const t = copy[language];
  const [phone, setPhone] = useState(defaultPhone);
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (defaultPhone) {
      setPhone(defaultPhone);
    }
  }, [defaultPhone]);

  async function handleSend() {
    if (!phone.trim()) {
      setResult({ type: "error", message: t.phoneRequired });
      return;
    }

    if (!message.trim()) {
      setResult({ type: "error", message: t.messageRequired });
      return;
    }

    try {
      setIsSending(true);
      setResult(null);

      await sendManualWhatsApp({
        phone: phone.trim(),
        message: message.trim(),
        leadId,
        agentId,
        agentName,
        customerName,
      });

      setResult({
        type: "success",
        message: t.success,
      });
      setMessage("");
    } catch (error: unknown) {
      setResult({
        type: "error",
        message: error instanceof Error ? error.message : t.sendFailed,
      });
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="mt-3 max-w-full overflow-hidden rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-white p-3 shadow-sm sm:mt-4 sm:rounded-[1.35rem] sm:p-4">
      <div className="mb-3 flex items-center gap-2 sm:mb-4 sm:gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm sm:h-10 sm:w-10 sm:rounded-2xl">
          <MessageCircle className="h-4 w-4 sm:h-5 sm:w-5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-black text-slate-900">{t.title}</h3>
          <p className="hidden text-xs text-slate-500 sm:block">{t.subtitle}</p>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">{t.phoneLabel}</label>
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder={t.phonePlaceholder}
            inputMode="tel"
            dir="ltr"
            className="mobile-input mobile-touch w-full rounded-xl border border-emerald-100 bg-white px-3 py-3 font-mono text-slate-900 outline-none transition focus:border-emerald-400"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-slate-600">{t.messageLabel}</label>
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={t.messagePlaceholder}
            className="mobile-input min-h-[100px] w-full resize-none rounded-xl border border-emerald-100 bg-white px-3 py-3 text-slate-800 outline-none transition focus:border-emerald-400 sm:min-h-[110px]"
          />
        </div>

        <button
          type="button"
          disabled={isSending || !phone.trim() || !message.trim()}
          onClick={() => void handleSend()}
          className="mobile-touch inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-3.5 text-sm font-black text-white shadow-md shadow-emerald-200 transition active:scale-[0.98] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t.sending}
            </>
          ) : (
            t.send
          )}
        </button>

        {result && (
          <p
            className={`text-sm font-semibold ${
              result.type === "success" ? "text-emerald-700" : "text-rose-600"
            }`}
          >
            {result.message}
          </p>
        )}
      </div>
    </div>
  );
}
