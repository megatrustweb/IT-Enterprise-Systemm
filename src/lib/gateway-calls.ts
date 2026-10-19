/**
 * One shape for the analog gateway's call log, whatever produced the row.
 *
 * Two very different sources feed the same table and must not be allowed to
 * drift apart:
 *
 *   * the device's own sqlite files, read once for the 27 days of history it
 *     still holds (it deletes the oldest when its 90 MB flash fills), and
 *   * the live AMI feed, which carries a row per call from now on.
 *
 * They name the same things differently — sqlite says `calltype: IP->Port`,
 * AMI says `Destination`/`Channel` — so the translation lives here rather than
 * in each caller, and the table can trust that `direction` means one thing.
 */

export type RawGatewayRow = {
  /** 'YYYY-MM-DD HH:MM:SS' as the device writes it, or an ISO string. */
  datetime?: string;
  src?: string;
  dst?: string;
  srctrunk?: string;
  dstrunk?: string;
  duration?: string | number;
  billable?: string | number;
  billsec?: string | number;
  disposition?: string;
  /** 'IP->Port' (outbound) or 'Port->IP' (inbound), as the device labels it. */
  calltype?: string;
};

export type GatewayCall = {
  fingerprint: string;
  started_at: string;
  src: string | null;
  dst: string | null;
  direction: "inbound" | "outbound";
  src_trunk: string | null;
  dst_trunk: string | null;
  port: string | null;
  duration: number;
  billsec: number;
  disposition: string | null;
  device: string;
  source: string;
};

const str = (v: unknown) => String(v ?? "").trim();
const num = (v: unknown) => {
  const n = Number(str(v));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};

/**
 * The device writes local time with no zone. Cairo is UTC+2 with no DST since
 * 2015, and the device's own clock showed 17:41 against a 15:41 UTC PBX, so the
 * offset is applied explicitly. Guessing the server's zone instead would move
 * every timestamp the day this runs anywhere else.
 */
const DEVICE_UTC_OFFSET_HOURS = 2;

function toIso(value: string): string | null {
  const raw = str(value);
  if (!raw) return null;
  if (/\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const ms = Date.UTC(+y, +mo - 1, +d, +h - DEVICE_UTC_OFFSET_HOURS, +mi, +s);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * The gateway gives a call no id of its own, so one is derived. Start time,
 * both numbers and the duration together are unique in practice: four analog
 * lines cannot produce two identical calls in the same second. This is what
 * makes a re-send harmless — the same call lands on the same row instead of
 * doubling the log.
 */
function fingerprintOf(parts: Array<string | number>): string {
  return parts.map((p) => str(p).toLowerCase()).join("|");
}

/** 'Port2' out of either trunk field; null when both legs were the SIP side. */
function physicalPort(srcTrunk: string, dstTrunk: string): string | null {
  const hit = [srcTrunk, dstTrunk].find((t) => /^port\d+$/i.test(t));
  return hit ? hit.replace(/^port/i, "Port") : null;
}

export function normaliseGatewayRow(
  raw: RawGatewayRow,
  device: string,
  source: string,
): GatewayCall | null {
  const startedAt = toIso(str(raw.datetime));
  if (!startedAt) return null;

  const srcTrunk = str(raw.srctrunk);
  const dstTrunk = str(raw.dstrunk);

  // 'IP->Port' means we dialled out through a line; 'Port->IP' means a line
  // rang us. When the label is missing — an AMI row, say — fall back to which
  // side the physical port sat on.
  const label = str(raw.calltype).toLowerCase();
  let direction: "inbound" | "outbound";
  if (label.startsWith("port->")) direction = "inbound";
  else if (label.startsWith("ip->")) direction = "outbound";
  else direction = /^port\d+$/i.test(srcTrunk) ? "inbound" : "outbound";

  const src = str(raw.src) || null;
  const dst = str(raw.dst) || null;
  const duration = num(raw.duration);
  const billsec = num(raw.billsec ?? raw.billable);

  return {
    fingerprint: fingerprintOf([startedAt, src ?? "", dst ?? "", duration, device]),
    started_at: startedAt,
    src,
    dst,
    direction,
    src_trunk: srcTrunk || null,
    dst_trunk: dstTrunk || null,
    port: physicalPort(srcTrunk, dstTrunk),
    duration,
    billsec,
    disposition: str(raw.disposition).toUpperCase() || null,
    device,
    source,
  };
}

/** Arabic/English label for a disposition, used by the page and the export. */
export function dispositionLabel(value: string | null | undefined, isAr: boolean): string {
  switch (str(value).toUpperCase()) {
    case "ANSWERED":
      return isAr ? "تم الرد" : "Answered";
    case "NO ANSWER":
      return isAr ? "لم يرد" : "No answer";
    case "BUSY":
      return isAr ? "مشغول" : "Busy";
    case "FAILED":
      return isAr ? "فشلت" : "Failed";
    default:
      return str(value) || (isAr ? "غير معروف" : "Unknown");
  }
}
