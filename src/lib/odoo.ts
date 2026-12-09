/**
 * Odoo CRM integration (JSON-RPC).
 *
 * The system pushes a Lead into Odoo whenever a NEW customer writes on a sales
 * WhatsApp line, so the sales team sees every inbound prospect in Odoo without
 * any manual entry. Odoo runs on the same box (bound to 127.0.0.1:8069), so we
 * talk to it over localhost. Everything here is best-effort and never throws
 * into the caller — a CRM hiccup must never affect WhatsApp handling.
 */

const ODOO_URL = process.env.ODOO_URL || "http://127.0.0.1:8069";
const ODOO_DB = process.env.ODOO_DB || "megatrust";
const ODOO_USER = process.env.ODOO_API_USER || "";
const ODOO_KEY = process.env.ODOO_API_KEY || "";
const WHATSAPP_SOURCE_ID = Number(process.env.ODOO_WHATSAPP_SOURCE_ID || 0) || null;

/**
 * Context for record CREATEs: never send a synchronous notification email.
 * Assigning a lead/ticket/order to a user makes Odoo email that assignee via the
 * outgoing SMTP; when that server is slow/unreachable the create BLOCKS ~60s per
 * record. We don't need Odoo to email our agents (they work in the system), so
 * we suppress it: no auto-subscribe, no field-tracking message, no force-send.
 */
const NO_MAIL_CTX = {
  tracking_disable: true,
  mail_create_nosubscribe: true,
  mail_create_nolog: true,
  mail_notify_force_send: false,
} as const;

/** brand -> Odoo crm.team id. Overridable via env ODOO_TEAM_<BRAND>. */
export function teamForBrand(brand: string | null | undefined): number | null {
  const b = String(brand || "").toLowerCase();
  const envKey = `ODOO_TEAM_${b.toUpperCase()}`;
  const fromEnv = Number(process.env[envKey] || 0);
  if (fromEnv) return fromEnv;
  const defaults: Record<string, number> = {
    birdie: 1, // Birdie (KSA)
    melsya: 6, // Melsya
    uae: 1,
    sanad: 5, // Sanad (Egypt)
  };
  return defaults[b] ?? null;
}

export function isOdooConfigured(): boolean {
  return Boolean(ODOO_USER && ODOO_KEY);
}

async function jsonRpc(service: string, method: string, args: unknown[], timeoutMs = 12_000): Promise<unknown> {
  const res = await fetch(`${ODOO_URL}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args } }),
    // Background lead pushes stay snappy (12s); heavy interactive ops (confirming
    // a sale order, generating an invoice) pass a longer budget.
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json()) as { result?: unknown; error?: { message?: string; data?: { message?: string } } };
  if (json.error) throw new Error(json.error.data?.message || json.error.message || "odoo error");
  return json.result;
}

let cachedUid: number | null = null;
async function odooUid(): Promise<number> {
  if (cachedUid) return cachedUid;
  const uid = (await jsonRpc("common", "authenticate", [ODOO_DB, ODOO_USER, ODOO_KEY, {}])) as number;
  if (!uid) throw new Error("odoo auth failed");
  cachedUid = uid;
  return uid;
}

/** Low-level: call a model method (execute_kw). Optional per-call timeout for
 *  heavy interactive operations (sale confirm, invoicing). */
export async function odooExecute(
  model: string,
  method: string,
  args: unknown[],
  kwargs: Record<string, unknown> = {},
  timeoutMs = 12_000,
): Promise<unknown> {
  const uid = await odooUid();
  return jsonRpc("object", "execute_kw", [ODOO_DB, uid, ODOO_KEY, model, method, args, kwargs], timeoutMs);
}

// Small in-process guard so a chatty conversation doesn't hit Odoo on every
// message. Correctness across restarts still relies on the Odoo-side dedup.
const ensuredPhones = new Set<string>();

/**
 * Create a CRM lead for a new WhatsApp customer — idempotent (skips if a lead
 * with the same phone already exists in Odoo). Best-effort: never throws.
 */
export async function ensureOdooLeadForWhatsApp(opts: {
  phone: string;
  name?: string | null;
  brand?: string | null;
  /** The actual product line for the lead's name tag, when it differs from
   *  `brand` (Mismon/Iboria ride Melsya's team/routing but must not be
   *  mislabeled "ميلسيا"). Defaults to `brand`. */
  productLine?: string | null;
  message?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  /** Channel word in the lead name (default "واتساب"); pass "" for Excel imports. */
  channelLabel?: string;
}): Promise<void> {
  try {
    if (!isOdooConfigured()) return;
    const phone = String(opts.phone || "").replace(/\D/g, "");
    if (!phone) return;

    const team = teamForBrand(opts.brand);
    // Attribute to the owning agent when known (so the lead lands on their page).
    const userId = opts.agentEmail
      ? await ensureOdooUserForEmail({ name: opts.agentName || opts.agentEmail, email: opts.agentEmail }).catch(() => null)
      : null;
    if (userId && team) {
      try { await odooExecute("crm.team", "write", [[team], { member_ids: [[4, userId]] }], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
    }

    // Odoo-side dedup: one lead per phone. If it exists but is unattributed and we
    // now know the owner, attribute it (so an existing auto-lead becomes "theirs").
    const existing = (await odooExecute("crm.lead", "search", [[["phone", "=", phone]]], { limit: 1, order: "id desc" })) as number[];
    if (Array.isArray(existing) && existing.length) {
      if (userId) {
        const rows = (await odooExecute("crm.lead", "read", [[existing[0]], ["user_id"]])) as Array<{ user_id?: [number, string] | false }>;
        if (!rows?.[0]?.user_id) {
          await odooExecute("crm.lead", "write", [[existing[0]], { user_id: userId }], { context: NO_MAIL_CTX }).catch(() => {});
        }
      }
      return;
    }
    // In-process guard only for brand-new (unowned) leads — an attributed retry
    // above must still be able to run, so we skip the cache when we have an agent.
    if (!userId) {
      if (ensuredPhones.has(phone)) return;
      ensuredPhones.add(phone);
      if (ensuredPhones.size > 50_000) ensuredPhones.clear();
    }

    const name = (opts.name || "").trim();
    const partnerId = await ensureOdooPartner(phone, name).catch(() => null);
    const channel = opts.channelLabel === undefined ? " واتساب" : opts.channelLabel ? ` ${opts.channelLabel}` : "";
    const values: Record<string, unknown> = {
      name: `${brandLeadPrefix(opts.productLine || opts.brand)}${channel} — ${name || phone}`,
      contact_name: name || undefined,
      phone,
      type: "lead",
      description: opts.message ? `أول رسالة واتساب:\n${opts.message}` : undefined,
    };
    if (partnerId) values.partner_id = partnerId;
    if (team) values.team_id = team;
    if (userId) values.user_id = userId;
    if (WHATSAPP_SOURCE_ID) values.source_id = WHATSAPP_SOURCE_ID;

    await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX });
  } catch {
    // On failure, allow a later message to retry.
    const phone = String(opts.phone || "").replace(/\D/g, "");
    if (phone) ensuredPhones.delete(phone);
  }
}

// ---------------------------------------------------------------------------
// Unified customer + after-sales Help Desk (Odoo helpdesk_mgmt).
// ---------------------------------------------------------------------------

const HELPDESK_TEAM_ID = Number(process.env.ODOO_HELPDESK_TEAM_ID || 0) || null;
const HELPDESK_WA_CHANNEL_ID = Number(process.env.ODOO_HELPDESK_WA_CHANNEL_ID || 0) || null;
const HELPDESK_DEFAULT_USER_ID = Number(process.env.ODOO_HELPDESK_DEFAULT_USER_ID || 0) || null;

/**
 * One res.partner per customer phone — the single record that ties a customer's
 * sales leads AND support tickets together, so an agent instantly sees whether
 * this is a new or a returning customer and their whole history.
 */
export async function ensureOdooPartner(phone: string, name?: string | null): Promise<number | null> {
  const p = String(phone || "").replace(/\D/g, "");
  if (!p) return null;
  const found = (await odooExecute(
    "res.partner",
    "search",
    [["|", ["phone", "like", p], ["mobile", "like", p]]],
    { limit: 1 },
  )) as number[];
  if (Array.isArray(found) && found.length) return found[0];
  return (await odooExecute("res.partner", "create", [{ name: (name || "").trim() || p, phone: p, mobile: p }], { context: NO_MAIL_CTX })) as number;
}

/** List Odoo HR employees (for onboarding sync → system login accounts). */
export async function odooListEmployees(): Promise<Array<{ id: number; name: string; work_email: string | null; work_phone: string | null; department: string | null; job_title: string | null }>> {
  if (!isOdooConfigured()) return [];
  const rows = (await odooExecute(
    "hr.employee",
    "search_read",
    [[], ["name", "work_email", "work_phone", "department_id", "job_title"]],
    { limit: 5000 },
  )) as Array<{ id: number; name: string; work_email: string | false; work_phone: string | false; department_id: [number, string] | false; job_title: string | false }>;
  return (rows || []).map((r) => ({
    id: r.id,
    name: r.name,
    work_email: r.work_email || null,
    work_phone: r.work_phone || null,
    department: Array.isArray(r.department_id) ? r.department_id[1] : null,
    job_title: r.job_title || null,
  }));
}

/**
 * Set the customer's display name in Odoo for a phone: renames their partner and
 * every CRM lead on that number. Keeps the WhatsApp inbox and Odoo showing the
 * SAME name. Best-effort — never throws.
 */
export async function setOdooCustomerName(phone: string, name: string): Promise<void> {
  try {
    if (!isOdooConfigured()) return;
    const p = String(phone || "").replace(/\D/g, "");
    const clean = String(name || "").trim();
    if (!p || !clean) return;
    const partnerId = await ensureOdooPartner(p, clean).catch(() => null);
    if (partnerId) {
      await odooExecute("res.partner", "write", [[partnerId], { name: clean }], { context: NO_MAIL_CTX }).catch(() => {});
    }
    const leads = (await odooExecute("crm.lead", "search", [[["phone", "=", p]]], { limit: 50 })) as number[];
    if (Array.isArray(leads) && leads.length) {
      await odooExecute("crm.lead", "write", [leads, { contact_name: clean }], { context: NO_MAIL_CTX }).catch(() => {});
    }
  } catch {
    /* best-effort */
  }
}

/** Read the customer's name from Odoo for a phone (partner name, then lead contact
 *  name). Returns null when unknown or when it's just the bare number. */
export async function getOdooCustomerName(phone: string): Promise<string | null> {
  try {
    if (!isOdooConfigured()) return null;
    const p = String(phone || "").replace(/\D/g, "");
    if (!p) return null;
    const partners = (await odooExecute(
      "res.partner",
      "search_read",
      [["|", ["phone", "like", p], ["mobile", "like", p]], ["name"]],
      { limit: 1 },
    )) as Array<{ name?: string }>;
    const pn = String(partners?.[0]?.name || "").trim();
    if (pn && pn.replace(/\D/g, "") !== p && pn !== p) return pn;
    const leads = (await odooExecute(
      "crm.lead",
      "search_read",
      [[["phone", "=", p]], ["contact_name"]],
      { limit: 1, order: "id desc" },
    )) as Array<{ contact_name?: string }>;
    const ln = String(leads?.[0]?.contact_name || "").trim();
    return ln || null;
  } catch {
    return null;
  }
}

/**
 * A support WhatsApp message → an after-sales Help Desk ticket. Reuses the
 * customer's open ticket (appends the message to its chatter) instead of opening
 * a new one per message; links to the unified partner. Best-effort, never throws.
 */
export type SupportTicketResult = { created: boolean; number?: string; ticketId?: number };

export async function ensureOdooSupportTicket(opts: {
  phone: string;
  name?: string | null;
  message?: string | null;
}): Promise<SupportTicketResult> {
  try {
    if (!isOdooConfigured() || !HELPDESK_TEAM_ID) return { created: false };
    const p = String(opts.phone || "").replace(/\D/g, "");
    if (!p) return { created: false };
    const partnerId = await ensureOdooPartner(p, opts.name);
    const body = (opts.message || "").trim() || "(no text)";

    // Reuse an OPEN ticket for this customer (stage not marked closed).
    const open = (await odooExecute(
      "helpdesk.ticket",
      "search",
      [[["partner_id", "=", partnerId], ["stage_id.closed", "=", false]]],
      { limit: 1, order: "id desc" },
    )) as number[];
    if (Array.isArray(open) && open.length) {
      // Log as an internal note (mt_note) so the whole WhatsApp thread is recorded
      // on the ticket without Odoo trying to email the customer.
      await odooExecute("helpdesk.ticket", "message_post", [[open[0]]], {
        body: `📱 واتساب: ${body}`,
        message_type: "comment",
        subtype_xmlid: "mail.mt_note",
      });
      return { created: false, ticketId: open[0] };
    }

    const values: Record<string, unknown> = {
      name: `دعم واتساب — ${(opts.name || "").trim() || p}`,
      description: body,
      partner_id: partnerId || undefined,
      team_id: HELPDESK_TEAM_ID,
    };
    if (HELPDESK_WA_CHANNEL_ID) values.channel_id = HELPDESK_WA_CHANNEL_ID;
    if (HELPDESK_DEFAULT_USER_ID) values.user_id = HELPDESK_DEFAULT_USER_ID; // auto-assign
    const ticketId = (await odooExecute("helpdesk.ticket", "create", [values], { context: NO_MAIL_CTX })) as number;
    // Read back the human ticket number (e.g. "HT00160") for the auto-ack.
    let number: string | undefined;
    try {
      const rows = (await odooExecute("helpdesk.ticket", "read", [[ticketId], ["number"]])) as Array<{ number?: string }>;
      number = rows?.[0]?.number || undefined;
    } catch {
      /* number is a nice-to-have */
    }
    return { created: true, ticketId, number };
  } catch {
    /* best-effort — a Help Desk hiccup must never affect WhatsApp handling */
    return { created: false };
  }
}

/* -------------------------------------------------------------------------- */
/*  CSAT — satisfaction survey on ticket close (state kept on the ticket via   */
/*  manual x_csat_* fields, so no extra table is needed).                      */
/* -------------------------------------------------------------------------- */

type ClosedTicketForCsat = { id: number; number: string; phone: string };

/** Closed tickets that still need a satisfaction survey sent (recent only). */
export async function listClosedTicketsNeedingCsat(limit = 20): Promise<ClosedTicketForCsat[]> {
  try {
    if (!isOdooConfigured()) return [];
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    const ids = (await odooExecute(
      "helpdesk.ticket",
      "search",
      [[
        ["stage_id.closed", "=", true],
        ["write_date", ">=", since],
        ["partner_id", "!=", false],
        "|",
        ["x_csat_state", "=", false],
        ["x_csat_state", "=", ""],
      ]],
      { limit, order: "write_date desc" },
    )) as number[];
    if (!Array.isArray(ids) || !ids.length) return [];
    const rows = (await odooExecute("helpdesk.ticket", "read", [ids, ["number", "partner_id"]])) as Array<{
      id: number;
      number?: string;
      partner_id?: [number, string] | false;
    }>;
    const out: ClosedTicketForCsat[] = [];
    for (const r of rows) {
      const pid = Array.isArray(r.partner_id) ? r.partner_id[0] : null;
      if (!pid) continue;
      const partner = (await odooExecute("res.partner", "read", [[pid], ["phone", "mobile"]])) as Array<{
        phone?: string;
        mobile?: string;
      }>;
      const raw = partner?.[0]?.mobile || partner?.[0]?.phone || "";
      const phone = String(raw).replace(/\D/g, "");
      if (phone) out.push({ id: r.id, number: r.number || `#${r.id}`, phone });
    }
    return out;
  } catch {
    return [];
  }
}

/** Mark a ticket as having had its survey sent (so the scan won't resend). */
export async function markCsatSent(ticketId: number): Promise<void> {
  try {
    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    await odooExecute("helpdesk.ticket", "write", [[ticketId], { x_csat_state: "sent", x_csat_sent_at: now }]);
  } catch {
    /* best-effort */
  }
}

/**
 * The most recent ticket for this phone that is awaiting a rating (survey sent,
 * within the last 2 days). Used to interpret a lone "1-5" reply as a rating.
 */
export async function findPendingCsatTicketByPhone(phone: string): Promise<{ id: number; number: string } | null> {
  try {
    if (!isOdooConfigured()) return null;
    const p = String(phone || "").replace(/\D/g, "");
    if (!p) return null;
    const partner = (await odooExecute("res.partner", "search", [["|", ["phone", "like", p], ["mobile", "like", p]]], { limit: 1 })) as number[];
    if (!Array.isArray(partner) || !partner.length) return null;
    const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
    const ids = (await odooExecute(
      "helpdesk.ticket",
      "search",
      [[["partner_id", "=", partner[0]], ["x_csat_state", "=", "sent"], ["x_csat_sent_at", ">=", since]]],
      { limit: 1, order: "id desc" },
    )) as number[];
    if (!Array.isArray(ids) || !ids.length) return null;
    const rows = (await odooExecute("helpdesk.ticket", "read", [ids, ["number"]])) as Array<{ number?: string }>;
    return { id: ids[0], number: rows?.[0]?.number || `#${ids[0]}` };
  } catch {
    return null;
  }
}

/** Store the customer's rating on the ticket + log a note. */
export async function recordCsatRating(ticketId: number, rating: number): Promise<void> {
  try {
    const stars = "⭐".repeat(Math.max(1, Math.min(5, rating)));
    await odooExecute("helpdesk.ticket", "write", [[ticketId], { x_csat_state: "rated", x_csat_rating: rating }]);
    await odooExecute("helpdesk.ticket", "message_post", [[ticketId]], {
      body: `${stars} تقييم العميل للخدمة: ${rating}/5`,
      message_type: "comment",
      subtype_xmlid: "mail.mt_note",
    });
  } catch {
    /* best-effort */
  }
}

/**
 * Log a support call onto the customer's OPEN Help Desk ticket (as an internal
 * note), so the ticket carries the full history — WhatsApp + calls. Only logs
 * when the customer already has an open ticket (i.e. a real support case), so
 * unrelated (sales) calls are naturally skipped. Best-effort, never throws.
 */
export async function logOdooSupportCall(opts: {
  phone: string;
  direction?: string | null;
  durationSeconds?: number | null;
  agentName?: string | null;
}): Promise<void> {
  try {
    if (!isOdooConfigured()) return;
    const p = String(opts.phone || "").replace(/\D/g, "");
    if (!p) return;
    const partner = (await odooExecute("res.partner", "search", [["|", ["phone", "like", p], ["mobile", "like", p]]], { limit: 1 })) as number[];
    if (!Array.isArray(partner) || !partner.length) return;
    const open = (await odooExecute(
      "helpdesk.ticket",
      "search",
      [[["partner_id", "=", partner[0]], ["stage_id.closed", "=", false]]],
      { limit: 1, order: "id desc" },
    )) as number[];
    if (!Array.isArray(open) || !open.length) return;
    const inbound = String(opts.direction || "").toLowerCase() === "inbound";
    const secs = Math.max(0, Math.floor(Number(opts.durationSeconds || 0)));
    const dur = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    const who = opts.agentName ? ` — ${opts.agentName}` : "";
    await odooExecute("helpdesk.ticket", "message_post", [[open[0]]], {
      body: `📞 مكالمة ${inbound ? "واردة" : "صادرة"} (${dur})${who}`,
      message_type: "comment",
      subtype_xmlid: "mail.mt_note",
    });
  } catch {
    /* best-effort */
  }
}

// ---------------------------------------------------------------------------
// CRM data layer used by the former SuiteCRM routes (now backed by Odoo).
// ---------------------------------------------------------------------------

let wonStageId: number | null = null;
async function getWonStageId(): Promise<number | null> {
  if (wonStageId) return wonStageId;
  const ids = (await odooExecute("crm.stage", "search", [[["is_won", "=", true]]], { limit: 1 })) as number[];
  wonStageId = Array.isArray(ids) && ids.length ? ids[0] : null;
  return wonStageId;
}

function stripHtml(s: unknown): string {
  return String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export type OdooLeadRow = {
  id: number;
  name: string;
  phone: string;
  phoneMobile: string;
  phoneWork: string;
  phoneHome: string;
  phoneOther: string;
  city: string;
  status: string;
  description: string;
  notes: string;
};

/** Leads for a team (or all). Shaped like the old SuiteCRM /api/crm/leads. */
export async function odooLeadsForTeam(opts: { teamId?: number | null; all?: boolean; limit?: number }): Promise<OdooLeadRow[]> {
  const limit = Math.min(Math.max(opts.limit || 50, 1), 2000);
  const domain = opts.all || !opts.teamId ? [] : [["team_id", "=", opts.teamId]];
  const rows = (await odooExecute("crm.lead", "search_read", [domain], {
    fields: ["contact_name", "partner_name", "name", "phone", "mobile", "city", "stage_id", "description"],
    limit,
    order: "create_date desc",
  })) as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const name = String(r.contact_name || r.partner_name || r.name || "Lead");
    const phone = String(r.phone || r.mobile || "");
    const stage = Array.isArray(r.stage_id) ? String((r.stage_id as unknown[])[1] || "") : "";
    const desc = stripHtml(r.description);
    return {
      id: Number(r.id),
      name,
      phone,
      phoneMobile: phone,
      phoneWork: "",
      phoneHome: "",
      phoneOther: "",
      city: String(r.city || ""),
      status: stage || "New",
      description: desc,
      notes: desc,
    };
  });
}

/** Create a lead in Odoo (assigned to a team). Returns the new id. */
export async function createOdooLead(opts: {
  name: string;
  phone?: string | null;
  teamId?: number | null;
  source?: string | null;
  description?: string | null;
}): Promise<number> {
  const phone = String(opts.phone || "").replace(/\D/g, "");
  const values: Record<string, unknown> = {
    name: opts.name,
    contact_name: opts.name,
    phone: phone || undefined,
    type: "lead",
    description: opts.description || undefined,
  };
  if (opts.teamId) values.team_id = opts.teamId;
  const sid = Number(process.env.ODOO_WHATSAPP_SOURCE_ID || 0);
  if (sid) values.source_id = sid;
  return (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX })) as number;
}

const tagCache = new Map<string, number>();
async function ensureTagId(name: string): Promise<number | null> {
  if (tagCache.has(name)) return tagCache.get(name)!;
  const ids = (await odooExecute("crm.tag", "search", [[["name", "=", name]]], { limit: 1 })) as number[];
  const id = Array.isArray(ids) && ids.length ? ids[0] : ((await odooExecute("crm.tag", "create", [{ name }])) as number);
  if (id) tagCache.set(name, id);
  return id || null;
}

/** Record a won sale as an Odoo opportunity. Returns the new id. */
export async function createOdooWonOpportunity(opts: {
  amount: number;
  customerName?: string | null;
  phone?: string | null;
  teamId?: number | null;
  productName?: string | null;
  notes?: string | null;
  tag?: string | null;
}): Promise<number> {
  const phone = String(opts.phone || "").replace(/\D/g, "");
  const name = [opts.productName, opts.customerName || phone || "Sale"].filter(Boolean).join(" — ");
  const values: Record<string, unknown> = {
    name,
    contact_name: opts.customerName || undefined,
    phone: phone || undefined,
    type: "opportunity",
    expected_revenue: opts.amount,
    description: opts.notes || undefined,
  };
  if (opts.teamId) values.team_id = opts.teamId;
  if (opts.tag) {
    const tagId = await ensureTagId(opts.tag);
    if (tagId) values.tag_ids = [[6, 0, [tagId]]];
  }
  const won = await getWonStageId();
  if (won) {
    values.stage_id = won;
    values.probability = 100;
  }
  return (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX })) as number;
}

/** Won opportunities for reporting (optionally filtered by team or tag). */
export async function odooWonOpportunities(opts: { teamId?: number | null; tag?: string | null } = {}): Promise<
  Array<{ id: number; amount: number; name: string; team: string; salesperson: string }>
> {
  const won = await getWonStageId();
  const domain: unknown[] = [["type", "=", "opportunity"]];
  if (won) domain.push(["stage_id", "=", won]);
  if (opts.teamId) domain.push(["team_id", "=", opts.teamId]);
  if (opts.tag) domain.push(["tag_ids.name", "=", opts.tag]);
  const rows = (await odooExecute("crm.lead", "search_read", [domain], {
    fields: ["expected_revenue", "team_id", "user_id", "name"],
    limit: 5000,
  })) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    amount: Number(r.expected_revenue || 0),
    name: String(r.name || ""),
    team: Array.isArray(r.team_id) ? String((r.team_id as unknown[])[1] || "") : "",
    salesperson: Array.isArray(r.user_id) ? String((r.user_id as unknown[])[1] || "") : "",
  }));
}

/* -------------------------------------------------------------------------- */
/*  Moderation — Odoo-native WhatsApp sales (team + salesperson + real         */
/*  products → quotation → invoice). Replaces the old text-only won-opp.       */
/* -------------------------------------------------------------------------- */

/** The dedicated Moderation sales team (crm.team id 7). */
const MODERATION_TEAM_ID = Number(process.env.ODOO_MODERATION_TEAM_ID || 7);

/** Call-center sales teams — the call center sells the same product lines as
 *  moderation (Birdie=1, Melsya/Mismon/Iboria=6), the difference being it also
 *  places phone calls. Env-overridable (comma-separated crm.team ids). */
const CALL_CENTER_TEAM_IDS = String(process.env.ODOO_CALL_CENTER_TEAM_IDS || "1,6")
  .split(",")
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);

/** System sale-catalog id → Odoo product default_code, so a recorded sale
 *  links to the REAL product (for product-level reporting). */
const CATALOG_TO_ODOO_CODE: Record<string, string> = {
  birdie_mirror: "BRD-MIR2",
  birdie_eagle: "BRD-EAGLE",
  birdie_pro: "BRD-PRO",
  birdie_gps: "BRD-GPS",
  melsya_m5: "MLS-M5",
  melsya_m6: "MLS-M6",
  melsya_m6_gift: "MLS-M6",
};

const uidByEmailCache = new Map<string, number | null>();
/** Odoo res.users id for a login email (the moderator's salesperson record). */
export async function odooUserIdByEmail(email?: string | null): Promise<number | null> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return null;
  if (uidByEmailCache.has(e)) return uidByEmailCache.get(e)!;
  const ids = (await odooExecute("res.users", "search", [[["login", "=", e]]], { limit: 1 })) as number[];
  const id = Array.isArray(ids) && ids.length ? ids[0] : null;
  uidByEmailCache.set(e, id);
  return id;
}

/**
 * Ensure an Odoo internal user exists for this login email (any agent — support,
 * moderation, call-center). Creates a Sales-User if missing (no welcome email, so
 * it can't hang on the broken SMTP). Used so embedded-Odoo SSO can log the agent
 * in as themselves. Returns the Odoo user id, or null.
 */
export async function ensureOdooUserForEmail(opts: { name: string; email: string }): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const email = String(opts.email || "").trim().toLowerCase();
    if (!email) return null;
    const existing = await odooUserIdByEmail(email);
    if (existing) return existing;
    const salesGroup = (await odooExecute("ir.model.data", "check_object_reference", ["sales_team", "group_sale_salesman"])) as [string, number];
    const groupId = Array.isArray(salesGroup) ? salesGroup[1] : 14;
    const uid = (await odooExecute(
      "res.users",
      "create",
      [{ name: opts.name || email, login: email, email, notification_type: "inbox", groups_id: [[4, groupId]] }],
      { context: { ...NO_MAIL_CTX, no_reset_password: true } },
    )) as number;
    uidByEmailCache.set(email, uid);
    return uid;
  } catch {
    return null;
  }
}

/**
 * Ensure a moderator has an Odoo salesperson user, on the Moderation team. Used
 * when the manager onboards a new moderator — creates the res.users (Sales User)
 * if missing (no welcome email, so it can't hang on the broken SMTP) and adds
 * them to team 7. Returns the Odoo user id, or null.
 */
export async function ensureOdooModeratorUser(opts: { name: string; email: string }): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const email = String(opts.email || "").trim().toLowerCase();
    if (!email) return null;
    let uid = await odooUserIdByEmail(email);
    if (!uid) {
      const salesGroup = (await odooExecute("ir.model.data", "check_object_reference", ["sales_team", "group_sale_salesman"])) as [string, number];
      const groupId = Array.isArray(salesGroup) ? salesGroup[1] : 14;
      uid = (await odooExecute(
        "res.users",
        "create",
        [{ name: opts.name || email, login: email, email, sale_team_id: MODERATION_TEAM_ID, notification_type: "inbox", groups_id: [[4, groupId]] }],
        { context: { ...NO_MAIL_CTX, no_reset_password: true } },
      )) as number;
      uidByEmailCache.set(email, uid);
    }
    // Make sure they're a member of the Moderation team.
    try { await odooExecute("crm.team", "write", [[MODERATION_TEAM_ID], { member_ids: [[4, uid]] }], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
    return uid;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  SANAD — Egyptian charity (donations). Every number a Sanad agent calls      */
/*  becomes a CRM lead on the Sanad team, with a call-attempt counter and a     */
/*  per-call note, so the whole outreach + (later) donations live in Odoo.      */
/* -------------------------------------------------------------------------- */

/** The Sanad charity sales team (crm.team id 5). */
const SANAD_TEAM_ID = Number(process.env.ODOO_SANAD_TEAM_ID || 5);

/** Ensure a Sanad agent has an Odoo user, on the Sanad team. Mirrors the
 *  moderation onboarding — Sales-User group, no welcome email. */
export async function ensureSanadAgentUser(opts: { name: string; email: string }): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const email = String(opts.email || "").trim().toLowerCase();
    if (!email) return null;
    let uid = await odooUserIdByEmail(email);
    if (!uid) {
      const salesGroup = (await odooExecute("ir.model.data", "check_object_reference", ["sales_team", "group_sale_salesman"])) as [string, number];
      const groupId = Array.isArray(salesGroup) ? salesGroup[1] : 14;
      uid = (await odooExecute(
        "res.users",
        "create",
        [{ name: opts.name || email, login: email, email, sale_team_id: SANAD_TEAM_ID, notification_type: "inbox", groups_id: [[4, groupId]] }],
        { context: { ...NO_MAIL_CTX, no_reset_password: true } },
      )) as number;
      uidByEmailCache.set(email, uid);
    }
    try { await odooExecute("crm.team", "write", [[SANAD_TEAM_ID], { member_ids: [[4, uid]] }], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
    return uid;
  } catch {
    return null;
  }
}

// One-time (per process) creation of the manual crm.lead fields Sanad needs.
let sanadFieldsReady = false;
async function ensureSanadLeadFields(): Promise<void> {
  if (sanadFieldsReady) return;
  const want: Array<{ name: string; ttype: string; label: string }> = [
    { name: "x_call_count", ttype: "integer", label: "Call Attempts" },
    { name: "x_last_call_at", ttype: "datetime", label: "Last Call At" },
    { name: "x_donation_total", ttype: "float", label: "Donations Total (EGP)" },
  ];
  const modelIds = (await odooExecute("ir.model", "search", [[["model", "=", "crm.lead"]]], { limit: 1 })) as number[];
  const modelId = Array.isArray(modelIds) && modelIds.length ? modelIds[0] : null;
  if (!modelId) return;
  for (const f of want) {
    const existing = (await odooExecute("ir.model.fields", "search", [[["model", "=", "crm.lead"], ["name", "=", f.name]]], { limit: 1 })) as number[];
    if (Array.isArray(existing) && existing.length) continue;
    try {
      await odooExecute("ir.model.fields", "create", [{ name: f.name, model: "crm.lead", model_id: modelId, field_description: f.label, ttype: f.ttype, state: "manual" }]);
    } catch { /* another worker may have created it — ignore */ }
  }
  sanadFieldsReady = true;
}

/**
 * Register (or update) the Sanad lead for a called number. Idempotent per phone
 * on the Sanad team: first call CREATES the lead, later calls bump the attempt
 * counter and append a call note. Best-effort — never throws (a CRM hiccup must
 * not break the agent's call logging). Returns the lead id when known.
 */
// Serialize per-phone so two calls to the same number in quick succession don't
// race the search→create and make duplicate leads (the first call also lazily
// creates the agent user + custom fields, so it can be slow enough to race).
const sanadPhoneChain = new Map<string, Promise<unknown>>();

export function ensureSanadLeadForCall(opts: {
  phone: string;
  customerName?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  direction?: "in" | "out";
  disposition?: string | null;
  notes?: string | null;
}): Promise<number | null> {
  const key = String(opts.phone || "").replace(/\D/g, "");
  if (!key) return Promise.resolve(null);
  const prev = sanadPhoneChain.get(key) || Promise.resolve();
  const next = prev.then(() => sanadLeadForCallInner(opts)).catch(() => null);
  sanadPhoneChain.set(key, next.finally(() => { if (sanadPhoneChain.get(key) === next) sanadPhoneChain.delete(key); }));
  return next;
}

async function sanadLeadForCallInner(opts: {
  phone: string;
  customerName?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  direction?: "in" | "out";
  disposition?: string | null;
  notes?: string | null;
}): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const phone = String(opts.phone || "").replace(/\D/g, "");
    if (!phone) return null;
    await ensureSanadLeadFields();

    const userId = opts.agentEmail
      ? await ensureSanadAgentUser({ name: opts.agentName || opts.agentEmail, email: opts.agentEmail }).catch(() => null)
      : null;
    const nowOdoo = new Date().toISOString().slice(0, 19).replace("T", " ");
    const dirLabel = opts.direction === "in" ? "واردة" : "صادرة";
    const noteBody = `📞 مكالمة ${dirLabel}${opts.disposition ? ` — ${opts.disposition}` : ""}${opts.notes ? `\n${opts.notes}` : ""}`;

    // One lead per phone on the Sanad team.
    const found = (await odooExecute(
      "crm.lead",
      "search",
      [[["phone", "=", phone], ["team_id", "=", SANAD_TEAM_ID]]],
      { limit: 1, order: "id desc" },
    )) as number[];

    if (Array.isArray(found) && found.length) {
      const leadId = found[0];
      const rows = (await odooExecute("crm.lead", "read", [[leadId], ["x_call_count"]])) as Array<{ x_call_count?: number }>;
      const count = Number(rows?.[0]?.x_call_count || 0) + 1;
      const patch: Record<string, unknown> = { x_call_count: count, x_last_call_at: nowOdoo };
      if (userId) patch.user_id = userId;
      await odooExecute("crm.lead", "write", [[leadId], patch], { context: NO_MAIL_CTX });
      await odooExecute("crm.lead", "message_post", [[leadId]], { body: noteBody, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
      return leadId;
    }

    const name = (opts.customerName || "").trim();
    const partnerId = await ensureOdooPartner(phone, name).catch(() => null);
    const values: Record<string, unknown> = {
      name: `سند — ${name || phone}`,
      contact_name: name || undefined,
      phone,
      type: "lead",
      team_id: SANAD_TEAM_ID,
      x_call_count: 1,
      x_last_call_at: nowOdoo,
    };
    if (partnerId) values.partner_id = partnerId;
    if (userId) values.user_id = userId;
    const leadId = (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX })) as number;
    await odooExecute("crm.lead", "message_post", [[leadId]], { body: noteBody, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
    return leadId;
  } catch {
    return null;
  }
}

/* ------------------- Generic call → lead (all brands) --------------------- */

/** Arabic lead-name prefix per brand. */
function brandLeadPrefix(brand?: string | null): string {
  const b = String(brand || "").toLowerCase();
  if (b === "birdie") return "بيردي";
  if (b === "melsya") return "ميلسيا";
  if (b === "mismon") return "مس مون";
  if (b === "iboria") return "إيبوريا";
  if (b === "sanad") return "سند";
  return "عميل";
}

// Serialize per (team:phone) so two calls to the same number don't race the
// search→create and make duplicate leads.
const leadPhoneChain = new Map<string, Promise<unknown>>();

/**
 * Every number a call-center agent dials becomes a CRM lead on that agent's team,
 * attributed to the agent, with a call-attempt counter + per-call note. Sanad
 * keeps its dedicated path (donation fields); Birdie/Melsya use the generic one.
 * Best-effort — never throws (a CRM hiccup must not break call logging).
 */
export function ensureOdooLeadForCall(opts: {
  phone: string;
  customerName?: string | null;
  brand?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  direction?: "in" | "out";
  disposition?: string | null;
  notes?: string | null;
}): Promise<number | null> {
  const brand = String(opts.brand || "").toLowerCase();
  if (brand === "sanad") {
    return ensureSanadLeadForCall({
      phone: opts.phone,
      customerName: opts.customerName,
      agentEmail: opts.agentEmail,
      agentName: opts.agentName,
      direction: opts.direction,
      disposition: opts.disposition,
      notes: opts.notes,
    });
  }
  const team = teamForBrand(brand);
  const phone = String(opts.phone || "").replace(/\D/g, "");
  if (!phone || !team) return Promise.resolve(null);
  const key = `${team}:${phone}`;
  const prev = leadPhoneChain.get(key) || Promise.resolve();
  const next = prev.then(() => leadForCallInner({ ...opts, phone, team })).catch(() => null);
  leadPhoneChain.set(key, next.finally(() => { if (leadPhoneChain.get(key) === next) leadPhoneChain.delete(key); }));
  return next;
}

async function leadForCallInner(opts: {
  phone: string;
  team: number;
  customerName?: string | null;
  brand?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  direction?: "in" | "out";
  disposition?: string | null;
  notes?: string | null;
}): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const { phone, team } = opts;
    await ensureSanadLeadFields(); // x_call_count / x_last_call_at are model-wide once created

    const userId = opts.agentEmail
      ? await ensureOdooUserForEmail({ name: opts.agentName || opts.agentEmail, email: opts.agentEmail }).catch(() => null)
      : null;
    if (userId) {
      // Make sure the agent is a member of their team so the lead shows on their page.
      try { await odooExecute("crm.team", "write", [[team], { member_ids: [[4, userId]] }], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
    }

    const nowOdoo = new Date().toISOString().slice(0, 19).replace("T", " ");
    const dirLabel = opts.direction === "in" ? "واردة" : "صادرة";
    const noteBody = `📞 مكالمة ${dirLabel}${opts.disposition ? ` — ${opts.disposition}` : ""}${opts.notes ? `\n${opts.notes}` : ""}`;

    const found = (await odooExecute(
      "crm.lead",
      "search",
      [[["phone", "=", phone], ["team_id", "=", team]]],
      { limit: 1, order: "id desc" },
    )) as number[];

    if (Array.isArray(found) && found.length) {
      const leadId = found[0];
      const rows = (await odooExecute("crm.lead", "read", [[leadId], ["x_call_count"]])) as Array<{ x_call_count?: number }>;
      const count = Number(rows?.[0]?.x_call_count || 0) + 1;
      const patch: Record<string, unknown> = { x_call_count: count, x_last_call_at: nowOdoo };
      if (userId) patch.user_id = userId;
      await odooExecute("crm.lead", "write", [[leadId], patch], { context: NO_MAIL_CTX });
      await odooExecute("crm.lead", "message_post", [[leadId]], { body: noteBody, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
      return leadId;
    }

    const name = (opts.customerName || "").trim();
    const partnerId = await ensureOdooPartner(phone, name).catch(() => null);
    const values: Record<string, unknown> = {
      name: `${brandLeadPrefix(opts.brand)} — ${name || phone}`,
      contact_name: name || undefined,
      phone,
      type: "lead",
      team_id: team,
      x_call_count: 1,
      x_last_call_at: nowOdoo,
    };
    if (partnerId) values.partner_id = partnerId;
    if (userId) values.user_id = userId;
    const leadId = (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX })) as number;
    await odooExecute("crm.lead", "message_post", [[leadId]], { body: noteBody, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
    return leadId;
  } catch {
    return null;
  }
}

/* --------------------------- Sanad donations ------------------------------ */

// One-time (per process) setup of the Egyptian-charity donation model: a manual
// Odoo model `x_sanad_donation`, its fields, and a sequence for serial receipts.
let sanadDonationReady = false;
async function ensureSanadDonationModel(): Promise<void> {
  if (sanadDonationReady) return;

  // 1) Receipt-number sequence (SND/<year>/00001).
  const seq = (await odooExecute("ir.sequence", "search", [[["code", "=", "sanad.donation"]]], { limit: 1 })) as number[];
  if (!Array.isArray(seq) || !seq.length) {
    try {
      await odooExecute("ir.sequence", "create", [{ name: "Sanad Donation Receipt", code: "sanad.donation", prefix: "SND/%(year)s/", padding: 5 }]);
    } catch { /* another worker may have created it */ }
  }

  // 2) The manual model + user access.
  let modelIds = (await odooExecute("ir.model", "search", [[["model", "=", "x_sanad_donation"]]], { limit: 1 })) as number[];
  let modelId = Array.isArray(modelIds) && modelIds.length ? modelIds[0] : null;
  if (!modelId) {
    try {
      modelId = (await odooExecute("ir.model", "create", [{ name: "Sanad Donation", model: "x_sanad_donation", state: "manual" }])) as number;
      const grp = (await odooExecute("ir.model.data", "check_object_reference", ["base", "group_user"])) as [string, number];
      const groupId = Array.isArray(grp) ? grp[1] : null;
      if (groupId) {
        await odooExecute("ir.model.access", "create", [{ name: "x_sanad_donation.user", model_id: modelId, group_id: groupId, perm_read: true, perm_write: true, perm_create: true, perm_unlink: false }]);
      }
    } catch {
      modelIds = (await odooExecute("ir.model", "search", [[["model", "=", "x_sanad_donation"]]], { limit: 1 })) as number[];
      modelId = Array.isArray(modelIds) && modelIds.length ? modelIds[0] : null;
    }
  }
  if (!modelId) return;

  // 3) Fields (all x_-prefixed; selections kept as plain char to avoid
  //    selection-scaffolding — values validated in the API layer).
  const fields: Array<{ name: string; ttype: string; label: string; relation?: string }> = [
    { name: "x_name", ttype: "char", label: "Receipt No" },
    { name: "x_partner_id", ttype: "many2one", label: "Donor", relation: "res.partner" },
    { name: "x_lead_id", ttype: "many2one", label: "Lead", relation: "crm.lead" },
    { name: "x_amount", ttype: "float", label: "Amount (EGP)" },
    { name: "x_date", ttype: "datetime", label: "Date" },
    { name: "x_dtype", ttype: "char", label: "Donation Type" },
    { name: "x_case", ttype: "char", label: "Case / Project" },
    { name: "x_method", ttype: "char", label: "Payment Method" },
    { name: "x_agent_id", ttype: "many2one", label: "Agent", relation: "res.users" },
    { name: "x_status", ttype: "char", label: "Status" },
  ];
  for (const f of fields) {
    const existing = (await odooExecute("ir.model.fields", "search", [[["model", "=", "x_sanad_donation"], ["name", "=", f.name]]], { limit: 1 })) as number[];
    if (Array.isArray(existing) && existing.length) continue;
    try {
      const vals: Record<string, unknown> = { name: f.name, model: "x_sanad_donation", model_id: modelId, field_description: f.label, ttype: f.ttype, state: "manual" };
      if (f.relation) vals.relation = f.relation;
      await odooExecute("ir.model.fields", "create", [vals]);
    } catch { /* auto-created (e.g. x_name) or race — ignore */ }
  }
  sanadDonationReady = true;
}

/** One res.partner per donor — individual or organisation — carrying the id
 *  document (national id / commercial register) in `ref` and address in `street`. */
async function ensureDonorPartner(donor: { name?: string | null; phone?: string | null; isCompany?: boolean; idNumber?: string | null; address?: string | null }): Promise<number | null> {
  const phone = String(donor.phone || "").replace(/\D/g, "");
  const idNumber = String(donor.idNumber || "").trim();
  // Find by id document first (most precise), then by phone.
  if (idNumber) {
    const byId = (await odooExecute("res.partner", "search", [[["ref", "=", idNumber]]], { limit: 1 })) as number[];
    if (Array.isArray(byId) && byId.length) return byId[0];
  }
  if (phone) {
    const byPhone = (await odooExecute("res.partner", "search", [["|", ["phone", "like", phone], ["mobile", "like", phone]]], { limit: 1 })) as number[];
    if (Array.isArray(byPhone) && byPhone.length) return byPhone[0];
  }
  const vals: Record<string, unknown> = {
    name: String(donor.name || "").trim() || phone || "متبرع",
    is_company: Boolean(donor.isCompany),
  };
  if (phone) { vals.phone = phone; vals.mobile = phone; }
  if (idNumber) vals.ref = idNumber;
  if (donor.address) vals.street = String(donor.address).trim();
  return (await odooExecute("res.partner", "create", [vals], { context: NO_MAIL_CTX })) as number;
}

export type SanadDonationResult = { ok: boolean; receiptNo?: string; donationId?: number; leadId?: number; error?: string };

/**
 * Record a donation the charity-compliant way: a serial-numbered receipt on the
 * Sanad donation ledger, tied to the donor (individual or organisation) and to
 * the outreach lead (whose donation total + chatter are updated). Never throws.
 */
export async function recordSanadDonation(opts: {
  amount: number;
  donorName?: string | null;
  phone?: string | null;
  isCompany?: boolean;
  idNumber?: string | null;   // national id / commercial register
  address?: string | null;
  dtype?: string | null;      // zakat | sadaqa | general | case
  caseName?: string | null;
  method?: string | null;     // cash | instapay | vcash | fawry | bank
  status?: string | null;     // pledged | collected
  agentEmail?: string | null;
  agentName?: string | null;
  leadId?: number | null;
}): Promise<SanadDonationResult> {
  try {
    if (!isOdooConfigured()) return { ok: false, error: "Odoo not configured" };
    const amount = Number(opts.amount);
    if (!amount || amount <= 0) return { ok: false, error: "invalid amount" };
    await ensureSanadDonationModel();

    const partnerId = await ensureDonorPartner({
      name: opts.donorName, phone: opts.phone, isCompany: opts.isCompany, idNumber: opts.idNumber, address: opts.address,
    }).catch(() => null);

    // Link to the Sanad lead (by id, else by phone).
    let leadId = opts.leadId ?? null;
    if (!leadId && opts.phone) {
      const phone = String(opts.phone).replace(/\D/g, "");
      const found = (await odooExecute("crm.lead", "search", [[["phone", "=", phone], ["team_id", "=", SANAD_TEAM_ID]]], { limit: 1, order: "id desc" })) as number[];
      if (Array.isArray(found) && found.length) leadId = found[0];
    }

    const agentUid = opts.agentEmail
      ? await (opts.agentName ? ensureSanadAgentUser({ name: opts.agentName, email: opts.agentEmail }) : odooUserIdByEmail(opts.agentEmail)).catch(() => null)
      : null;

    const receiptNo = (await odooExecute("ir.sequence", "next_by_code", ["sanad.donation"])) as string;
    const nowOdoo = new Date().toISOString().slice(0, 19).replace("T", " ");
    const donationId = (await odooExecute("x_sanad_donation", "create", [{
      x_name: receiptNo || `SND-${Date.now()}`,
      x_partner_id: partnerId || false,
      x_lead_id: leadId || false,
      x_amount: amount,
      x_date: nowOdoo,
      x_dtype: String(opts.dtype || "general"),
      x_case: String(opts.caseName || "").trim() || false,
      x_method: String(opts.method || "cash"),
      x_agent_id: agentUid || false,
      x_status: String(opts.status || "collected"),
    }], { context: NO_MAIL_CTX })) as number;

    // Reflect the donation on the lead: bump total + a receipt note.
    if (leadId) {
      try {
        const rows = (await odooExecute("crm.lead", "read", [[leadId], ["x_donation_total"]])) as Array<{ x_donation_total?: number }>;
        const total = Number(rows?.[0]?.x_donation_total || 0) + amount;
        await odooExecute("crm.lead", "write", [[leadId], { x_donation_total: total }], { context: NO_MAIL_CTX });
        await odooExecute("crm.lead", "message_post", [[leadId]], {
          body: `💰 تبرع: ${amount.toLocaleString("en-US")} ج.م — إيصال ${receiptNo} — ${opts.dtype || "عام"}${opts.caseName ? ` (${opts.caseName})` : ""} — ${opts.method || "نقدي"}`,
          message_type: "comment", subtype_xmlid: "mail.mt_note",
        }).catch(() => {});
      } catch { /* lead update is best-effort */ }
    }

    return { ok: true, receiptNo, donationId, leadId: leadId || undefined };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "donation failed" };
  }
}

/**
 * A Sanad customer's WhatsApp message → their Sanad lead (team 5): create the
 * lead on first contact (dedup by phone, shares the per-phone chain with the call
 * hook so a call + a chat can't make two leads) and post the message onto the
 * lead's chatter, so the whole WhatsApp thread lives inside the lead. Best-effort.
 */
export function ensureSanadLeadForWhatsApp(opts: { phone: string; name?: string | null; message?: string | null }): Promise<number | null> {
  const key = String(opts.phone || "").replace(/\D/g, "");
  if (!key) return Promise.resolve(null);
  const prev = sanadPhoneChain.get(key) || Promise.resolve();
  const next = prev.then(() => sanadWhatsAppInner(opts)).catch(() => null);
  sanadPhoneChain.set(key, next.finally(() => { if (sanadPhoneChain.get(key) === next) sanadPhoneChain.delete(key); }));
  return next;
}

async function sanadWhatsAppInner(opts: { phone: string; name?: string | null; message?: string | null }): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const phone = String(opts.phone || "").replace(/\D/g, "");
    if (!phone) return null;
    await ensureSanadLeadFields();
    const note = String(opts.message || "").trim();
    const body = note ? `📱 واتساب: ${note}` : "📱 رسالة واتساب";

    const found = (await odooExecute("crm.lead", "search", [[["phone", "=", phone], ["team_id", "=", SANAD_TEAM_ID]]], { limit: 1, order: "id desc" })) as number[];
    if (Array.isArray(found) && found.length) {
      await odooExecute("crm.lead", "message_post", [[found[0]]], { body, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
      return found[0];
    }
    const name = String(opts.name || "").trim();
    const partnerId = await ensureOdooPartner(phone, name).catch(() => null);
    const values: Record<string, unknown> = { name: `سند — ${name || phone}`, contact_name: name || undefined, phone, type: "lead", team_id: SANAD_TEAM_ID, x_call_count: 0 };
    if (partnerId) values.partner_id = partnerId;
    const leadId = (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX })) as number;
    await odooExecute("crm.lead", "message_post", [[leadId]], { body, message_type: "comment", subtype_xmlid: "mail.mt_note" }).catch(() => {});
    return leadId;
  } catch {
    return null;
  }
}

const DONATION_TYPE_LABEL: Record<string, string> = {
  zakat: "زكاة", sadaqa: "صدقة", general: "تبرع عام", case: "حالة / مشروع",
};
const DONATION_METHOD_LABEL: Record<string, string> = {
  cash: "نقدي", instapay: "انستاباي", vcash: "فودافون كاش", fawry: "فوري", bank: "تحويل بنكي",
};

export type SanadDonationReport = {
  totals: { amount: number; count: number; currency: string };
  byType: { type: string; label: string; amount: number; count: number }[];
  byAgent: { name: string; amount: number; count: number }[];
  receipts: { receiptNo: string; donor: string; amount: number; type: string; method: string; date: string }[];
};

/**
 * Sanad donations report (for the charity's periodic ministry reporting): totals
 * + breakdown by donation type and by collecting agent + the full receipt list,
 * over an optional [from, to] date window. Amounts in EGP.
 */
export async function sanadDonationReport(opts?: { from?: string | null; to?: string | null }): Promise<SanadDonationReport> {
  const empty: SanadDonationReport = { totals: { amount: 0, count: 0, currency: "EGP" }, byType: [], byAgent: [], receipts: [] };
  try {
    if (!isOdooConfigured()) return empty;
    const domain: unknown[] = [];
    if (opts?.from) domain.push(["x_date", ">=", `${opts.from} 00:00:00`]);
    if (opts?.to) domain.push(["x_date", "<=", `${opts.to} 23:59:59`]);
    const rows = (await odooExecute("x_sanad_donation", "search_read", [domain], {
      fields: ["x_name", "x_amount", "x_dtype", "x_method", "x_date", "x_partner_id", "x_agent_id"],
      limit: 20000, order: "x_date desc",
    })) as Array<{ x_name?: string; x_amount?: number; x_dtype?: string; x_method?: string; x_date?: string; x_partner_id?: [number, string] | false; x_agent_id?: [number, string] | false }>;

    const byType = new Map<string, { type: string; label: string; amount: number; count: number }>();
    const byAgent = new Map<string, { name: string; amount: number; count: number }>();
    let total = 0;
    const receipts: SanadDonationReport["receipts"] = [];
    for (const r of rows) {
      const amt = Number(r.x_amount || 0);
      total += amt;
      const type = String(r.x_dtype || "general");
      const tl = byType.get(type) || { type, label: DONATION_TYPE_LABEL[type] || type, amount: 0, count: 0 };
      tl.amount += amt; tl.count += 1; byType.set(type, tl);
      const agent = Array.isArray(r.x_agent_id) ? r.x_agent_id[1] : "غير معيّن";
      const al = byAgent.get(agent) || { name: agent, amount: 0, count: 0 };
      al.amount += amt; al.count += 1; byAgent.set(agent, al);
      receipts.push({
        receiptNo: String(r.x_name || ""),
        donor: Array.isArray(r.x_partner_id) ? r.x_partner_id[1] : "",
        amount: amt,
        type: DONATION_TYPE_LABEL[type] || type,
        method: DONATION_METHOD_LABEL[String(r.x_method || "")] || String(r.x_method || ""),
        date: String(r.x_date || "").slice(0, 16),
      });
    }
    const sortAmt = <T extends { amount: number }>(a: T[]) => a.sort((x, y) => y.amount - x.amount);
    return {
      totals: { amount: Math.round(total), count: rows.length, currency: "EGP" },
      byType: sortAmt([...byType.values()]),
      byAgent: sortAmt([...byAgent.values()]),
      receipts,
    };
  } catch {
    return empty;
  }
}

let genericModProductId: number | null = null;
/** Resolve the Odoo product for a sale: by catalog id → default_code, else by
 *  name, else a shared generic "منتج مودريشن" so a line can always be made. */
async function resolveModerationProduct(catalogId?: string | null, productName?: string | null): Promise<number> {
  // Catalog ids ARE Odoo default_codes now; the legacy map is a fallback.
  const code = catalogId ? (CATALOG_TO_ODOO_CODE[catalogId] || catalogId) : null;
  if (code) {
    const byCode = (await odooExecute("product.product", "search", [[["default_code", "=", code]]], { limit: 1 })) as number[];
    if (Array.isArray(byCode) && byCode.length) return byCode[0];
  }
  const nm = String(productName || "").trim();
  if (nm) {
    const byName = (await odooExecute("product.product", "search", [[["name", "ilike", nm]]], { limit: 1 })) as number[];
    if (Array.isArray(byName) && byName.length) return byName[0];
  }
  if (genericModProductId) return genericModProductId;
  const existing = (await odooExecute("product.product", "search", [[["default_code", "=", "MOD-SALE"]]], { limit: 1 })) as number[];
  genericModProductId = Array.isArray(existing) && existing.length
    ? existing[0]
    : ((await odooExecute("product.product", "create", [{ name: "منتج مودريشن", default_code: "MOD-SALE", type: "service", invoice_policy: "order", sale_ok: true }])) as number);
  return genericModProductId;
}

/**
 * Create/ensure a Moderation OPPORTUNITY for a lead — a real crm.lead on the
 * Moderation team, assigned to the moderator (so pipeline + reports work).
 */
export async function createModerationOpportunity(opts: {
  phone: string;
  name?: string | null;
  moderatorEmail?: string | null;
  description?: string | null;
}): Promise<number | null> {
  try {
    if (!isOdooConfigured()) return null;
    const phone = String(opts.phone || "").replace(/\D/g, "");
    if (!phone) return null;
    const partnerId = await ensureOdooPartner(phone, opts.name);
    const uid = await odooUserIdByEmail(opts.moderatorEmail);
    // Dedup: reuse an open opportunity for this customer on the moderation team.
    const open = (await odooExecute("crm.lead", "search", [[["partner_id", "=", partnerId], ["team_id", "=", MODERATION_TEAM_ID], ["type", "=", "opportunity"]]], { limit: 1 })) as number[];
    if (Array.isArray(open) && open.length) return open[0];
    const values: Record<string, unknown> = {
      name: `مودريشن — ${(opts.name || "").trim() || phone}`,
      contact_name: opts.name || undefined,
      partner_id: partnerId || undefined,
      phone,
      type: "opportunity",
      team_id: MODERATION_TEAM_ID,
      description: opts.description || undefined,
    };
    if (uid) values.user_id = uid;
    const sid = Number(process.env.ODOO_WHATSAPP_SOURCE_ID || 0);
    if (sid) values.source_id = sid;
    return (await odooExecute("crm.lead", "create", [values], { context: NO_MAIL_CTX }, 25_000)) as number;
  } catch {
    return null;
  }
}

/**
 * When a customer is handed off from sales to Technical Support, close their open
 * Moderation opportunity (it's a support case now, not a sale). Best-effort.
 */
export async function archiveModerationOpportunity(phone: string): Promise<void> {
  try {
    if (!isOdooConfigured()) return;
    const p = String(phone || "").replace(/\D/g, "");
    if (!p) return;
    const partner = (await odooExecute("res.partner", "search", [["|", ["phone", "like", p], ["mobile", "like", p]]], { limit: 1 })) as number[];
    if (!Array.isArray(partner) || !partner.length) return;
    const opps = (await odooExecute("crm.lead", "search", [[["partner_id", "=", partner[0]], ["team_id", "=", MODERATION_TEAM_ID], ["type", "=", "opportunity"], ["stage_id.is_won", "=", false]]])) as number[];
    if (Array.isArray(opps) && opps.length) {
      await odooExecute("crm.lead", "write", [opps, { active: false }], { context: NO_MAIL_CTX });
    }
  } catch {
    /* best-effort */
  }
}

export type ModerationSaleResult = { saleOrderId: number; name: string; invoice?: string | null };

/**
 * Record a Moderation sale the Odoo-native way: a confirmed Sale Order (real
 * product, deal price) on the Moderation team + salesperson, linked to the
 * customer's opportunity (marked Won), with a DRAFT invoice ready for the
 * manager to post. Returns the sale order, or null on failure.
 */
export async function createModerationSale(opts: {
  phone?: string | null;
  customerName?: string | null;
  moderatorEmail?: string | null;
  productCatalogId?: string | null;
  productName?: string | null;
  amount: number;
  notes?: string | null;
}): Promise<ModerationSaleResult | null> {
  if (!isOdooConfigured()) return null;
  const amount = Number(opts.amount) || 0;
  if (amount <= 0) return null;
  const phone = String(opts.phone || "").replace(/\D/g, "");
  const partnerId = await ensureOdooPartner(phone, opts.customerName);
  if (!partnerId) return null;
  const uid = await odooUserIdByEmail(opts.moderatorEmail);
  const productId = await resolveModerationProduct(opts.productCatalogId, opts.productName);

  // Reuse an open opportunity for this customer on the moderation team, else make one.
  let oppId: number | null = null;
  const openOpp = (await odooExecute("crm.lead", "search", [[["partner_id", "=", partnerId], ["team_id", "=", MODERATION_TEAM_ID], ["type", "=", "opportunity"]]], { limit: 1, order: "id desc" })) as number[];
  if (Array.isArray(openOpp) && openOpp.length) oppId = openOpp[0];

  const soValues: Record<string, unknown> = {
    partner_id: partnerId,
    team_id: MODERATION_TEAM_ID,
    order_line: [[0, 0, { product_id: productId, product_uom_qty: 1, price_unit: amount, name: opts.productName || undefined }]],
  };
  if (uid) soValues.user_id = uid;
  if (oppId) soValues.opportunity_id = oppId;
  const soId = (await odooExecute("sale.order", "create", [soValues], { context: NO_MAIL_CTX }, 45_000)) as number;
  await odooExecute("sale.order", "action_confirm", [[soId]], {}, 45_000);

  // Move the opportunity to Won so the pipeline reflects the closed deal.
  if (oppId) {
    const won = await getWonStageId();
    const w: Record<string, unknown> = { expected_revenue: amount };
    if (won) w.stage_id = won;
    try { await odooExecute("crm.lead", "write", [[oppId], w], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
  }

  // Draft invoice ready for the manager (not posted — accounting stays deliberate).
  let invoice: string | null = null;
  try {
    const invCtx = { ...NO_MAIL_CTX, active_ids: [soId], active_model: "sale.order", active_id: soId };
    const wiz = (await odooExecute("sale.advance.payment.inv", "create", [{ advance_payment_method: "delivered" }], { context: invCtx }, 30_000)) as number;
    await odooExecute("sale.advance.payment.inv", "create_invoices", [[wiz]], { context: invCtx }, 45_000);
    const inv = (await odooExecute("account.move", "search_read", [[["invoice_origin", "!=", false]]], { fields: ["name"], limit: 1, order: "id desc" })) as Array<{ name?: string }>;
    invoice = inv?.[0]?.name || null;
  } catch { /* invoicing optional */ }

  const so = (await odooExecute("sale.order", "read", [[soId], ["name"]])) as Array<{ name?: string }>;
  return { saleOrderId: soId, name: so?.[0]?.name || `SO${soId}`, invoice };
}

/** Which crm.team a call-center product belongs to (Birdie=1, the rest of the
 *  lines — Melsya/Mismon/Iboria — ride Melsya=6). */
function teamForCallCenterProduct(catalogId?: string | null, productName?: string | null): number {
  const s = `${catalogId || ""} ${productName || ""}`.toUpperCase();
  if (/BRD|بيردي|BIRDIE/.test(s)) return teamForBrand("birdie") ?? 1;
  return teamForBrand("melsya") ?? 6;
}

/**
 * Record a CALL-CENTER product sale the Odoo-native way (like moderation): a
 * confirmed sale.order with a real product on the product's sales team +
 * salesperson + a draft invoice. This is what makes the manager dashboard's
 * product-line cards light up (they read confirmed sale orders on teams 1/6).
 */
export async function createCallCenterSale(opts: {
  phone?: string | null;
  customerName?: string | null;
  agentEmail?: string | null;
  agentName?: string | null;
  productCatalogId?: string | null;
  productName?: string | null;
  amount: number;
  notes?: string | null;
}): Promise<ModerationSaleResult | null> {
  if (!isOdooConfigured()) return null;
  const amount = Number(opts.amount) || 0;
  if (amount <= 0) return null;
  const phone = String(opts.phone || "").replace(/\D/g, "");
  const partnerId = await ensureOdooPartner(phone, opts.customerName);
  if (!partnerId) return null;
  const teamId = teamForCallCenterProduct(opts.productCatalogId, opts.productName);
  const uid = opts.agentEmail
    ? await (opts.agentName ? ensureOdooUserForEmail({ name: opts.agentName, email: opts.agentEmail }) : odooUserIdByEmail(opts.agentEmail)).catch(() => null)
    : null;
  const productId = await resolveModerationProduct(opts.productCatalogId, opts.productName);

  // Reuse an open opportunity for this customer on the product's team, else create.
  let oppId: number | null = null;
  const openOpp = (await odooExecute("crm.lead", "search", [[["partner_id", "=", partnerId], ["team_id", "=", teamId], ["type", "=", "opportunity"]]], { limit: 1, order: "id desc" })) as number[];
  if (Array.isArray(openOpp) && openOpp.length) oppId = openOpp[0];

  const soValues: Record<string, unknown> = {
    partner_id: partnerId,
    team_id: teamId,
    order_line: [[0, 0, { product_id: productId, product_uom_qty: 1, price_unit: amount, name: opts.productName || undefined }]],
  };
  if (uid) soValues.user_id = uid;
  if (oppId) soValues.opportunity_id = oppId;
  const soId = (await odooExecute("sale.order", "create", [soValues], { context: NO_MAIL_CTX }, 45_000)) as number;
  await odooExecute("sale.order", "action_confirm", [[soId]], {}, 45_000);

  if (oppId) {
    const won = await getWonStageId();
    const w: Record<string, unknown> = { expected_revenue: amount };
    if (won) w.stage_id = won;
    try { await odooExecute("crm.lead", "write", [[oppId], w], { context: NO_MAIL_CTX }); } catch { /* non-critical */ }
  }

  let invoice: string | null = null;
  try {
    const invCtx = { ...NO_MAIL_CTX, active_ids: [soId], active_model: "sale.order", active_id: soId };
    const wiz = (await odooExecute("sale.advance.payment.inv", "create", [{ advance_payment_method: "delivered" }], { context: invCtx }, 30_000)) as number;
    await odooExecute("sale.advance.payment.inv", "create_invoices", [[wiz]], { context: invCtx }, 45_000);
    const inv = (await odooExecute("account.move", "search_read", [[["invoice_origin", "!=", false]]], { fields: ["name"], limit: 1, order: "id desc" })) as Array<{ name?: string }>;
    invoice = inv?.[0]?.name || null;
  } catch { /* invoicing optional */ }

  const so = (await odooExecute("sale.order", "read", [[soId], ["name"]])) as Array<{ name?: string }>;
  return { saleOrderId: soId, name: so?.[0]?.name || `SO${soId}`, invoice };
}

function moderationPeriodSince(period: string): string | null {
  const now = new Date();
  if (period === "today") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 19).replace("T", " ");
  if (period === "month") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 19).replace("T", " ");
  return null; // all-time
}

export type ModerationReport = {
  totals: { amount: number; deals: number; currency: string };
  byModerator: { name: string; amount: number; deals: number }[];
  byProduct: { product: string; amount: number; deals: number }[];
  byBrand: { brand: string; amount: number; deals: number }[];
};

/**
 * Accurate moderation sales report from CONFIRMED sale orders on the Moderation
 * team, honouring the period filter (today/month/all). Untaxed sale value.
 */
export async function moderationSalesReport(period: "today" | "month" | "all" = "all"): Promise<ModerationReport> {
  return salesReportForTeams([MODERATION_TEAM_ID], period);
}

/**
 * Call-center sales report — same shape/engine as moderation, scoped to the
 * call-center product-line teams (Birdie + Melsya lines). `byModerator` here is
 * the selling AGENT, `byBrand` is the product line (بيردي/ميليسا/إيبوريا/ميس مون).
 */
export async function callCenterSalesReport(period: "today" | "month" | "all" = "all"): Promise<ModerationReport> {
  return salesReportForTeams(CALL_CENTER_TEAM_IDS, period);
}

/**
 * Generic confirmed-sale-order report for one or more crm.team ids, honouring the
 * period filter. Untaxed sale value, broken down by salesperson, product, and
 * product line (brand). Shared by the moderation and call-center dashboards.
 */
export async function salesReportForTeams(
  teamIds: number[],
  period: "today" | "month" | "all" = "all",
): Promise<ModerationReport> {
  const empty: ModerationReport = { totals: { amount: 0, deals: 0, currency: "SAR" }, byModerator: [], byProduct: [], byBrand: [] };
  if (!isOdooConfigured() || !teamIds.length) return empty;
  const since = moderationPeriodSince(period);
  const soDom: unknown[] = [["team_id", "in", teamIds], ["state", "in", ["sale", "done"]]];
  if (since) soDom.push(["date_order", ">=", since]);
  const orders = (await odooExecute("sale.order", "search_read", [soDom], { fields: ["amount_untaxed", "user_id"], limit: 10000 })) as Array<{ id: number; amount_untaxed?: number; user_id?: [number, string] | false }>;

  const byMod = new Map<string, { name: string; amount: number; deals: number }>();
  let totalAmount = 0;
  for (const o of orders) {
    const amt = Number(o.amount_untaxed || 0);
    totalAmount += amt;
    const nm = Array.isArray(o.user_id) ? o.user_id[1] : "غير معيّن";
    const e = byMod.get(nm) || { name: nm, amount: 0, deals: 0 };
    e.amount += amt; e.deals += 1; byMod.set(nm, e);
  }

  // Product + brand breakdown from the order lines.
  const soIds = orders.map((o) => o.id);
  const byProd = new Map<string, { product: string; amount: number; deals: number }>();
  const byBrand = new Map<string, { brand: string; amount: number; deals: number }>();
  if (soIds.length) {
    const lines = (await odooExecute("sale.order.line", "search_read", [[["order_id", "in", soIds], ["display_type", "=", false]]], { fields: ["product_id", "price_subtotal"], limit: 20000 })) as Array<{ product_id?: [number, string] | false; price_subtotal?: number }>;
    for (const l of lines) {
      const amt = Number(l.price_subtotal || 0);
      const label = Array.isArray(l.product_id) ? l.product_id[1] : "منتج";
      const product = label.replace(/^\[[^\]]+\]\s*/, "").split(" — ")[0].trim() || label;
      const p = byProd.get(product) || { product, amount: 0, deals: 0 };
      p.amount += amt; p.deals += 1; byProd.set(product, p);
      // Moderation sells four brands, each with versions: Birdie, Melsya, Iboria,
      // Mismon (Iboria/Mismon carry the MLS- code prefix, so match them first).
      const brand = /MISMON|ميس\s*مون/i.test(label) ? "ميس مون"
        : /IBORIA|ايبوريا|إيبوريا/i.test(label) ? "إيبوريا"
        : /\[MLS/i.test(label) ? "ميليسا"
        : /\[BRD/i.test(label) ? "بيردي"
        : "أخرى";
      const b = byBrand.get(brand) || { brand, amount: 0, deals: 0 };
      b.amount += amt; b.deals += 1; byBrand.set(brand, b);
    }
  }

  const sort = <T extends { amount: number }>(arr: T[]) => arr.sort((a, b) => b.amount - a.amount);
  return {
    totals: { amount: Math.round(totalAmount), deals: orders.length, currency: "SAR" },
    byModerator: sort([...byMod.values()]),
    byProduct: sort([...byProd.values()]),
    byBrand: sort([...byBrand.values()]),
  };
}

/* ------------------------------ targets & commissions --------------------- */

type TargetEntry = { target: number; rate: number };
type TargetsMap = Record<string, TargetEntry>;

/** Read the moderation targets/commission map (stored in x_moderation_target,
 *  a manual model the integration user can write — unlike system config params). */
export async function getModerationTargets(): Promise<TargetsMap> {
  try {
    const rows = (await odooExecute("x_moderation_target", "search_read", [[]], { fields: ["x_username", "x_target", "x_rate"], limit: 200 })) as Array<{ x_username?: string; x_target?: number; x_rate?: number }>;
    const map: TargetsMap = {};
    for (const r of rows) {
      const u = String(r.x_username || "").trim().toLowerCase();
      if (u) map[u] = { target: Number(r.x_target || 0), rate: Number(r.x_rate || 0) };
    }
    return map;
  } catch {
    return {};
  }
}

/** Upsert one moderator's monthly target + commission %. */
export async function setModerationTarget(username: string, target: number, rate: number): Promise<boolean> {
  try {
    const u = String(username || "").trim().toLowerCase();
    if (!u) return false;
    const existing = (await odooExecute("x_moderation_target", "search", [[["x_username", "=", u]]], { limit: 1 })) as number[];
    const vals = { x_username: u, x_target: target, x_rate: rate };
    if (Array.isArray(existing) && existing.length) await odooExecute("x_moderation_target", "write", [existing, vals]);
    else await odooExecute("x_moderation_target", "create", [vals]);
    return true;
  } catch {
    return false;
  }
}

export type ModeratorTargetRow = {
  username: string;
  name: string;
  target: number;
  rate: number;
  achieved: number;
  commission: number;
  attainmentPct: number | null;
};

/**
 * This-month target vs achieved (untaxed sales) + commission per moderator.
 * Achieved is summed from confirmed Moderation sale orders by salesperson.
 */
export async function moderationTargetsSummary(
  roster: Array<{ username: string; name: string; odooUid: number }>,
): Promise<ModeratorTargetRow[]> {
  const targets = await getModerationTargets();
  const since = moderationPeriodSince("month");
  const dom: unknown[] = [["team_id", "=", MODERATION_TEAM_ID], ["state", "in", ["sale", "done"]]];
  if (since) dom.push(["date_order", ">=", since]);
  const orders = (await odooExecute("sale.order", "search_read", [dom], { fields: ["amount_untaxed", "user_id"], limit: 10000 })) as Array<{ amount_untaxed?: number; user_id?: [number, string] | false }>;
  const byUid = new Map<number, number>();
  for (const o of orders) {
    const uid = Array.isArray(o.user_id) ? o.user_id[0] : 0;
    byUid.set(uid, (byUid.get(uid) || 0) + Number(o.amount_untaxed || 0));
  }
  return roster.map((m) => {
    const t = targets[m.username] || { target: 0, rate: 0 };
    const achieved = Math.round(byUid.get(m.odooUid) || 0);
    const commission = Math.round((achieved * (Number(t.rate) || 0)) / 100);
    const attainmentPct = t.target > 0 ? Math.round((achieved / t.target) * 100) : null;
    return { username: m.username, name: m.name, target: Number(t.target) || 0, rate: Number(t.rate) || 0, achieved, commission, attainmentPct };
  });
}

/**
 * Pick the least-loaded moderator (fewest OPEN opportunities on the Moderation
 * team) for round-robin lead distribution. Returns the Odoo user id, or null.
 */
export async function pickLeastLoadedModerator(candidateUids: number[]): Promise<number | null> {
  if (!isOdooConfigured() || !candidateUids.length) return null;
  let best: number | null = null;
  let bestCount = Infinity;
  for (const uid of candidateUids) {
    let count = 0;
    try {
      count = (await odooExecute("crm.lead", "search_count", [[["team_id", "=", MODERATION_TEAM_ID], ["user_id", "=", uid], ["type", "=", "opportunity"], ["stage_id.is_won", "=", false]]])) as number;
    } catch { count = 0; }
    if (count < bestCount) { bestCount = count; best = uid; }
  }
  return best;
}
