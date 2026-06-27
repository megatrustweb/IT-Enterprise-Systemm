export const BIRDIE_CALLS_TABLE = "call_center_birdie_ksa_calls";
export const BIRDIE_INBOUND_ROUTE_PREFIX = "IN:";
export const BIRDIE_SESSION_STATS_KEY = "birdie-ksa-session-stats";
export const BIRDIE_CALL_ME_BACK_KEY = "birdie-ksa-call-me-back";

export type BirdieManualCallLog = {
  id: string;
  agent_username: string;
  agent_display_name: string | null;
  agent_extension: string | null;
  phone_number: string;
  routed_number: string;
  status: string;
  disposition: string | null;
  notes: string | null;
  duration_seconds: number | null;
  started_at: string;
  ended_at: string | null;
  created_at: string;
};

export function getDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getDateRange(dateInput: string) {
  const start = new Date(`${dateInput}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

export function cleanPhoneDigits(input: string) {
  return String(input || "").replace(/\D/g, "");
}

export function normalizeSaudiDialNumber(input: string): string {
  const digits = cleanPhoneDigits(input);
  if (!digits) return "";
  if (digits.startsWith("966")) return digits;
  if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith("5") && digits.length === 9) return `966${digits}`;
  if (digits.startsWith("0")) return digits.slice(1);
  return digits;
}

export function isSaudiMobileNumber(value: string) {
  const digits = cleanPhoneDigits(value);
  return /^(9665\d{8}|05\d{8})$/.test(digits);
}

export function isInboundBirdieCallLog(log: BirdieManualCallLog) {
  return log.routed_number.startsWith(BIRDIE_INBOUND_ROUTE_PREFIX);
}

export function isOutboundBirdieCallLog(log: BirdieManualCallLog) {
  return !isInboundBirdieCallLog(log);
}

export function getInboundCallerExt(log: BirdieManualCallLog) {
  if (log.routed_number.startsWith(BIRDIE_INBOUND_ROUTE_PREFIX)) {
    return log.routed_number.slice(BIRDIE_INBOUND_ROUTE_PREFIX.length);
  }
  return log.phone_number;
}

/** Stored in Supabase + sent to FreePBX for KSA outbound */
export function buildBirdieOutboundRoute(cleanedDigits: string) {
  return normalizeSaudiDialNumber(cleanedDigits) || cleanedDigits;
}

export function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function getLogDurationSeconds(log: BirdieManualCallLog) {
  if (typeof log.duration_seconds === "number" && log.duration_seconds >= 0) {
    return log.duration_seconds;
  }
  if (log.started_at && log.ended_at) {
    const start = new Date(log.started_at).getTime();
    const end = new Date(log.ended_at).getTime();
    if (end >= start) return Math.floor((end - start) / 1000);
  }
  return null;
}

export function formatDispositionLabel(disposition: string | null | undefined, isAr: boolean) {
  if (!disposition) return isAr ? "غير محدد" : "Unknown";
  const map: Record<string, { ar: string; en: string }> = {
    Interested: { ar: "مهتم", en: "Interested" },
    "No Answer": { ar: "لا رد", en: "No Answer" },
    Busy: { ar: "مشغول", en: "Busy" },
    "Call Back Later": { ar: "معاودة لاحقاً", en: "Call Back Later" },
    Dialed: { ar: "تم الاتصال", en: "Dialed" },
    Redial: { ar: "إعادة اتصال", en: "Redial" },
    Completed: { ar: "مكتمل", en: "Completed" },
  };
  const entry = map[disposition];
  return entry ? (isAr ? entry.ar : entry.en) : disposition;
}

export function getSessionValue(key: string, fallback = "") {
  if (typeof window === "undefined") return fallback;
  return window.localStorage.getItem(key) || fallback;
}
