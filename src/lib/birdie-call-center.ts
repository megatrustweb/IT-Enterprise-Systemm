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

/** Local Saudi mobile for storage/display: 05xxxxxxxx */
export function normalizeSaudiLocalMobileNumber(input: string): string {
  const digits = cleanPhoneDigits(input);
  if (!digits) return "";

  if (digits.startsWith("9665") && digits.length === 12) {
    return `0${digits.slice(3)}`;
  }

  if (digits.startsWith("5") && digits.length === 9) {
    return `0${digits}`;
  }

  if (digits.startsWith("05") && digits.length === 10) {
    return digits;
  }

  if (digits.startsWith("966") && digits.length > 3) {
    const withoutCountry = digits.slice(3);
    if (withoutCountry.startsWith("5") && withoutCountry.length === 9) {
      return `0${withoutCountry}`;
    }
  }

  return digits;
}

export function isSaudiMobileNumber(value: string) {
  const local = normalizeSaudiLocalMobileNumber(value);
  return /^05\d{8}$/.test(local);
}

export const BIRDIE_OUTBOUND_ROUTE_EXAMPLES = [
  { input: "0573625009", phone: "0573625009", route: "2000573625009" },
  { input: "573625009", phone: "0573625009", route: "2000573625009" },
  { input: "966573625009", phone: "0573625009", route: "2000573625009" },
] as const;

/** PBX dial string for KSA outbound: 200 + local 05xxxxxxxx */
export function buildBirdieOutboundRoute(cleanedDigits: string) {
  const local = normalizeSaudiLocalMobileNumber(cleanedDigits);
  if (!local) return cleanedDigits || "";
  return `200${local}`;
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
