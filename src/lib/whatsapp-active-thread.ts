import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

// "inbox" = the chat open in the inbox workspace (support, agent desk, MegaChat).
export type WhatsAppThreadSource = "popup" | "history" | "inbox";

const activeSources = new Map<WhatsAppThreadSource, string>();

export const WHATSAPP_THREAD_INBOUND_EVENT = "whatsapp-thread-inbound";

function normalizeThreadPhone(phone: string) {
  return normalizeWhatsAppPhone(phone) || String(phone || "").replace(/\D/g, "");
}

export function registerActiveWhatsAppThread(source: WhatsAppThreadSource, phone: string | null) {
  if (phone) {
    const normalized = normalizeThreadPhone(phone);
    if (normalized) {
      activeSources.set(source, normalized);
    }
    return;
  }

  activeSources.delete(source);
}

export function getActiveWhatsAppThreadPhone() {
  const values = [...activeSources.values()];
  return values.length ? values[values.length - 1] : null;
}

export function isSameWhatsAppThread(phone: string) {
  const normalized = normalizeThreadPhone(phone);
  if (!normalized) return false;

  for (const active of activeSources.values()) {
    if (active === normalized) return true;
    if (active.replace(/\D/g, "") === normalized.replace(/\D/g, "")) return true;
  }

  return false;
}

export function notifyWhatsAppThreadInbound(phone: string) {
  if (typeof window === "undefined") return;

  window.dispatchEvent(
    new CustomEvent(WHATSAPP_THREAD_INBOUND_EVENT, {
      detail: { phone: normalizeThreadPhone(phone) },
    }),
  );
}
