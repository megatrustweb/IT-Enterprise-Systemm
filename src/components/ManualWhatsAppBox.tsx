"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Paperclip, X } from "lucide-react";
import { VoiceRecorderButton } from "@/components/VoiceRecorderButton";
import { useLanguage } from "@/context/LanguageContext";
import { sendManualWhatsApp } from "@/lib/whatsappClient";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import {
  buildWhatsAppMediaAttachment,
  formatMediaMessageBody,
  type WhatsAppMediaAttachment,
  validateWhatsAppMediaFile,
} from "@/lib/whatsapp-media-utils";
import { formatWhatsAppDeliveryStatus } from "@/lib/whatsappPhoneUtils";

type ManualWhatsAppBoxProps = {
  defaultPhone?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
  brand?: CallCenterBrand;
};

const copy = {
  ar: {
    title: "واتساب العميل",
    subtitle: "أرسلي رسالة واتساب يدوياً لأي رقم عميل.",
    phoneLabel: "رقم الواتساب",
    phonePlaceholder: "05xxxxxxxx",
    messageLabel: "الرسالة",
    messagePlaceholder: "اكتب رسالة الواتساب هنا...",
    send: "إرسال واتساب",
    sending: "جاري الإرسال...",
    success: "تم إرسال رسالة الواتساب بنجاح",
    phoneRequired: "يرجى إدخال رقم الواتساب",
    messageRequired: "يرجى إدخال الرسالة أو إرفاق ملف",
    sendFailed: "فشل إرسال رسالة الواتساب",
    attachFile: "إرفاق ملف",
    removeAttachment: "إزالة المرفق",
    mediaUnsupported:
      "نوع الملف غير مدعوم. يُسمح بالصور (JPG, PNG, WebP, GIF) وPDF وWord وExcel وTXT.",
    mediaTooLarge: "حجم الملف أكبر من 16MB — الحد الأقصى المسموح به في واتساب.",
    tplBtn: "بدء برقم جديد (قالب)",
    tplHint: "الرقم الجديد لازم يبدأ بقالب معتمد (ضمن حد 250/يوم).",
    tplChoose: "اختر القالب",
    tplName: "اسم العميل (اختياري)",
    tplSend: "إرسال القالب",
    tplNone: "لا توجد قوالب معتمدة بعد (قيد المراجعة من ميتا).",
    tplSent: "تم إرسال القالب بنجاح",
    tplPickFirst: "اختر قالباً أولاً",
  },
  en: {
    title: "Customer WhatsApp",
    subtitle: "Send a WhatsApp message manually to any customer number.",
    phoneLabel: "WhatsApp number",
    phonePlaceholder: "05xxxxxxxx",
    messageLabel: "Message",
    messagePlaceholder: "Type your WhatsApp message here...",
    send: "Send WhatsApp",
    sending: "Sending...",
    success: "WhatsApp message sent successfully",
    phoneRequired: "Please enter WhatsApp number",
    messageRequired: "Please enter a message or attach a file",
    sendFailed: "Failed to send WhatsApp message",
    attachFile: "Attach file",
    removeAttachment: "Remove attachment",
    mediaUnsupported:
      "Unsupported file type. Allowed: images (JPG, PNG, WebP, GIF), PDF, Word, Excel, TXT.",
    mediaTooLarge: "File exceeds 16MB — WhatsApp maximum allowed size.",
    tplBtn: "Start a new number (template)",
    tplHint: "A new number must be opened with an approved template (within the 250/day tier).",
    tplChoose: "Choose template",
    tplName: "Customer name (optional)",
    tplSend: "Send template",
    tplNone: "No approved templates yet (pending Meta review).",
    tplSent: "Template sent successfully",
    tplPickFirst: "Choose a template first",
  },
} as const;

export function ManualWhatsAppBox({
  defaultPhone = "",
  leadId,
  agentId,
  agentName,
  customerName,
  brand,
}: ManualWhatsAppBoxProps) {
  const { language } = useLanguage();
  const t = copy[language];
  const [phone, setPhone] = useState(defaultPhone);
  const [message, setMessage] = useState("");
  const [attachment, setAttachment] = useState<WhatsAppMediaAttachment | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [result, setResult] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  type ThreadMsg = {
    id: string;
    body: string;
    created_at: string;
    direction: string;
    status?: string | null;
    raw_payload?: { media_kind?: string; media_mime?: string; media_data_url?: string } | null;
  };
  const [thread, setThread] = useState<ThreadMsg[]>([]);
  const [ownerInfo, setOwnerInfo] = useState<{ owner_username: string | null; owner_name: string | null } | null>(null);
  const [transferMsg, setTransferMsg] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [cooldown, setCooldown] = useState<{ remainingMinutes: number; message: string } | null>(null);
  // Template send — open a chat with a NEW/cold number (business-initiated).
  const [tplOpen, setTplOpen] = useState(false);
  const [templates, setTemplates] = useState<{ name: string; language: string }[]>([]);
  const [tplSel, setTplSel] = useState("");
  const [tplVar, setTplVar] = useState(customerName || "");
  const [tplSending, setTplSending] = useState(false);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const lastMarkedReadRef = useRef<string>("");
  const locale = language === "ar" ? "ar-EG" : "en-GB";

  const loadThread = async (rawPhone: string) => {
    const digits = String(rawPhone || "").replace(/\D/g, "");
    if (digits.length < 8) {
      setThread([]);
      setOwnerInfo(null);
      return;
    }
    // Once per opened number (not on every poll): send a WhatsApp read receipt
    // (blue ✓✓) AND mark our conversation read so its popup won't fire again.
    if (lastMarkedReadRef.current !== digits) {
      lastMarkedReadRef.current = digits;
      void fetch("/api/whatsapp/mark-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits, brand: brand || undefined }),
      }).catch(() => null);
      void fetch("/api/whatsapp/conversations/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits }),
      }).catch(() => null);
    }
    try {
      const params = new URLSearchParams({ phone: digits });
      if (brand) params.set("brand", brand);
      const res = await fetch(`/api/whatsapp/history/messages?${params.toString()}`);
      const json = await res.json();
      if (json.ok) setThread(json.messages || []);
    } catch {
      /* ignore */
    }
    // Ownership (for the "registered with another agent" banner).
    try {
      const ownerRes = await fetch(`/api/whatsapp/inbox/owner?phone=${digits}`);
      const ownerJson = await ownerRes.json();
      if (ownerJson.ok) setOwnerInfo({ owner_username: ownerJson.owner_username, owner_name: ownerJson.owner_name });
    } catch {
      /* ignore */
    }
    // Anti-ban cooldown (cold numbers that haven't replied yet).
    try {
      const cdRes = await fetch(`/api/whatsapp/send-cooldown?phone=${digits}`);
      const cdJson = await cdRes.json();
      if (cdJson.ok && !cdJson.allowed) {
        setCooldown({ remainingMinutes: cdJson.remainingMinutes, message: cdJson.message });
      } else {
        setCooldown(null);
      }
    } catch {
      setCooldown(null);
    }
  };

  const ownedByAnother =
    ownerInfo?.owner_username &&
    agentId &&
    ownerInfo.owner_username.toLowerCase() !== String(agentId).toLowerCase();

  async function requestTransfer() {
    const digits = phone.replace(/\D/g, "");
    if (!digits || !agentId) return;
    setRequesting(true);
    setTransferMsg("");
    try {
      const res = await fetch("/api/whatsapp/inbox/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits, toUsername: agentId, requestedBy: agentId, customerName }),
      });
      const json = await res.json();
      setTransferMsg(
        json.ok
          ? language === "ar"
            ? "✅ اتبعت طلب النقل — في انتظار موافقة المالك/المدير"
            : "✅ Transfer requested — awaiting approval"
          : json.error || (language === "ar" ? "فشل الطلب" : "Request failed"),
      );
    } catch {
      setTransferMsg(language === "ar" ? "خطأ في الطلب" : "Request error");
    } finally {
      setRequesting(false);
    }
  }

  useEffect(() => {
    if (defaultPhone) {
      setPhone(defaultPhone);
    }
  }, [defaultPhone]);

  // Show the existing conversation for the typed number (if any).
  useEffect(() => {
    const timer = window.setTimeout(() => void loadThread(phone), 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, brand]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [thread]);

  useEffect(() => {
    return () => {
      if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl);
    };
  }, [attachment]);

  function clearAttachment() {
    setAttachment((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleAttachmentSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const validation = validateWhatsAppMediaFile(file);
    if (!validation.ok) {
      setResult({
        type: "error",
        message: validation.error === "unsupported_type" ? t.mediaUnsupported : t.mediaTooLarge,
      });
      event.target.value = "";
      return;
    }

    try {
      setResult(null);
      clearAttachment();
      setAttachment(await buildWhatsAppMediaAttachment(file));
    } catch (error: unknown) {
      setResult({
        type: "error",
        message: error instanceof Error ? error.message : t.sendFailed,
      });
    } finally {
      event.target.value = "";
    }
  }

  async function handleSend() {
    if (!phone.trim()) {
      setResult({ type: "error", message: t.phoneRequired });
      return;
    }

    if (!message.trim() && !attachment) {
      setResult({ type: "error", message: t.messageRequired });
      return;
    }

    try {
      setIsSending(true);
      setResult(null);

      const response = await sendManualWhatsApp({
        phone: phone.trim(),
        message: message.trim() || undefined,
        mediaBase64: attachment?.base64,
        mimeType: attachment?.mimeType,
        filename: attachment?.filename,
        leadId,
        agentId,
        agentName,
        customerName,
        brand,
      });

      const deliveryLabel = formatWhatsAppDeliveryStatus(
        (response as { deliveryStatus?: string; status?: string }).deliveryStatus ||
          (response as { status?: string }).status ||
          "sent",
        language,
      );

      setResult({
        type: "success",
        message: deliveryLabel ? `${t.success} (${deliveryLabel})` : t.success,
      });
      setMessage("");
      clearAttachment();
      // Refresh the conversation so the just-sent message shows.
      window.setTimeout(() => void loadThread(phone), 800);
    } catch (error: unknown) {
      setResult({
        type: "error",
        message: error instanceof Error ? error.message : t.sendFailed,
      });
    } finally {
      setIsSending(false);
    }
  }

  async function openTemplatePanel() {
    setTplOpen((v) => !v);
    if (templates.length === 0) {
      try {
        const res = await fetch("/api/whatsapp/cloud/templates", { cache: "no-store" });
        const json = await res.json();
        if (json.ok) {
          const list = (json.templates || []).map((x: { name: string; language: string }) => ({ name: x.name, language: x.language }));
          setTemplates(list);
          if (list.length === 1) setTplSel(list[0].name);
        }
      } catch {
        /* ignore */
      }
    }
  }

  async function sendTemplate() {
    if (!phone.trim()) {
      setResult({ type: "error", message: t.phoneRequired });
      return;
    }
    if (!tplSel) {
      setResult({ type: "error", message: t.tplPickFirst });
      return;
    }
    try {
      setTplSending(true);
      setResult(null);
      const lang = templates.find((x) => x.name === tplSel)?.language || "ar";
      const res = await fetch("/api/whatsapp/cloud/send-template", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.trim(),
          brand: brand || undefined,
          templateName: tplSel,
          language: lang,
          variables: tplVar.trim() ? [tplVar.trim()] : [],
          agentId,
          agentName,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setResult({ type: "error", message: json.error || t.sendFailed });
        return;
      }
      setResult({ type: "success", message: t.tplSent });
      setTplOpen(false);
      window.setTimeout(() => void loadThread(phone), 800);
    } catch (error: unknown) {
      setResult({ type: "error", message: error instanceof Error ? error.message : t.sendFailed });
    } finally {
      setTplSending(false);
    }
  }

  const canSend = Boolean(phone.trim() && (message.trim() || attachment));

  async function sendVoice(base64: string, mime: string) {
    if (!phone.trim()) {
      setResult({ type: "error", message: t.phoneRequired });
      return;
    }
    try {
      setIsSending(true);
      setResult(null);
      await sendManualWhatsApp({
        phone: phone.trim(),
        mediaBase64: base64,
        mimeType: mime,
        voiceNote: true,
        leadId,
        agentId,
        agentName,
        customerName,
        brand,
      });
      setResult({ type: "success", message: t.success });
      window.setTimeout(() => void loadThread(phone), 800);
    } catch (error: unknown) {
      setResult({ type: "error", message: error instanceof Error ? error.message : t.sendFailed });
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
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/mp4,video/3gpp,video/quicktime,video/webm,audio/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.csv,text/plain"
          className="hidden"
          onChange={(event) => void handleAttachmentSelect(event)}
        />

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

        {ownedByAnother && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5">
            <p className="flex items-center gap-2 text-sm font-black text-amber-800">
              ⚠️ {language === "ar" ? "العميل مسجّل عند:" : "Registered with:"} {ownerInfo?.owner_name}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-amber-700">
              {language === "ar"
                ? "تقدر تبعتله، بس لو عايزه ينتقل ليك اطلب النقل (المالك/المدير يوافق)."
                : "You can still message, but request a transfer to own this customer (owner/manager approves)."}
            </p>
            {transferMsg ? (
              <p className="mt-2 text-xs font-bold text-emerald-700">{transferMsg}</p>
            ) : (
              <button
                type="button"
                onClick={() => void requestTransfer()}
                disabled={requesting}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-black text-white transition hover:bg-amber-700 disabled:opacity-50"
              >
                {requesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {language === "ar" ? "طلب نقل العميل" : "Request transfer"}
              </button>
            )}
          </div>
        )}

        {thread.length > 0 && (
          <div className="rounded-xl border border-emerald-100 bg-white">
            <p className="border-b border-emerald-50 px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-emerald-700">
              {language === "ar" ? "المحادثة" : "Conversation"} · {thread.length}
            </p>
            <div className="max-h-56 space-y-1.5 overflow-y-auto p-2.5">
              {thread.map((m) => {
                const out = String(m.direction || "").toLowerCase() !== "inbound";
                return (
                  <div key={m.id} className={`flex ${out ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm ${
                        out
                          ? "rounded-br-sm bg-emerald-600 text-white"
                          : "rounded-bl-sm border border-slate-200 bg-slate-50 text-slate-800"
                      }`}
                    >
                      {m.raw_payload?.media_kind === "audio" && m.raw_payload?.media_data_url ? (
                        <audio controls src={m.raw_payload.media_data_url} className="h-8 max-w-[200px]" />
                      ) : (
                        <p className="whitespace-pre-wrap leading-5">{m.body}</p>
                      )}
                      <p className={`mt-0.5 text-[9px] ${out ? "text-emerald-100" : "text-slate-400"}`} dir="ltr">
                        {new Date(m.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={threadEndRef} />
            </div>
          </div>
        )}

        {attachment && (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            {attachment.previewUrl && attachment.mimeType.startsWith("video/") ? (
              <video
                src={attachment.previewUrl}
                className="h-14 w-14 rounded-lg border border-emerald-100 object-cover"
                muted
              />
            ) : attachment.previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={attachment.previewUrl}
                alt={attachment.filename}
                className="h-14 w-14 rounded-lg border border-emerald-100 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-emerald-100 bg-white text-[10px] font-bold text-emerald-700">
                {attachment.mimeType.startsWith("audio/") ? "AUDIO" : "FILE"}
              </div>
            )}
            <div className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">
              {attachment.filename}
            </div>
            <button
              type="button"
              onClick={clearAttachment}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-white"
              aria-label={t.removeAttachment}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="block text-xs font-bold text-slate-600">{t.messageLabel}</label>
            <div className="flex items-center gap-1.5">
              <VoiceRecorderButton onRecorded={sendVoice} disabled={!phone.trim()} isAr={language === "ar"} />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-50"
              >
                <Paperclip className="h-3.5 w-3.5" />
                {t.attachFile}
              </button>
            </div>
          </div>
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={t.messagePlaceholder}
            dir="auto"
            className="mobile-input min-h-[100px] w-full resize-none rounded-xl border border-emerald-100 bg-white px-3 py-3 text-slate-800 outline-none transition focus:border-emerald-400 sm:min-h-[110px]"
          />
        </div>

        {cooldown && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold leading-6 text-amber-800">
            {cooldown.message}
          </div>
        )}

        <button
          type="button"
          disabled={isSending || !canSend}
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

        {/* Send via an approved template — the only way to open a NEW/cold number. */}
        <div className="overflow-hidden rounded-xl border border-emerald-100 bg-white/60">
          <button
            type="button"
            onClick={() => void openTemplatePanel()}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-black text-emerald-700 transition hover:bg-emerald-50"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            {t.tplBtn}
          </button>
          {tplOpen && (
            <div className="space-y-2 border-t border-emerald-50 p-2.5">
              <p className="text-[11px] font-semibold text-slate-500">{t.tplHint}</p>
              {templates.length === 0 ? (
                <p className="text-xs font-semibold text-amber-600">{t.tplNone}</p>
              ) : (
                <>
                  <select
                    value={tplSel}
                    onChange={(event) => setTplSel(event.target.value)}
                    className="w-full rounded-lg border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-400"
                  >
                    <option value="">{t.tplChoose}</option>
                    {templates.map((x) => (
                      <option key={x.name} value={x.name}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={tplVar}
                    onChange={(event) => setTplVar(event.target.value)}
                    placeholder={t.tplName}
                    className="w-full rounded-lg border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    disabled={tplSending || !tplSel}
                    onClick={() => void sendTemplate()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-black text-white transition hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {tplSending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {t.tplSend}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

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
