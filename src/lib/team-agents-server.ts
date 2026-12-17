/**
 * Server side of the manager's Agents page (components/team-agents-manager.tsx,
 * routes under app/api/call-center/team/**). Contract: lib/team-agents-types.ts.
 *
 * Scope, by the owner's decision (2026-11-19, "هى بتدير كلو"): the call-center manager
 * manages EVERY team — call_center, moderation, birdie_support and the campaign_monitor
 * accounts — each by its own rules (capsFor):
 *  - call_center and moderation agents receive leads from the per-line lists, so they
 *    can be put on and taken off lines;
 *  - birdie_support is routed by team (least-loaded), never by a line list, so its
 *    agents never sit on one;
 *  - the campaign monitors, the Odoo-only account and the test accounts get password and
 *    suspend/activate only; moving a row into or out of campaign_monitor is the owner's;
 *  - manager rows and the supervisor role are the owner's; the manager role is never
 *    granted here; and the caller never edits or suspends their own account.
 *
 * Everything takes effect on the live system at once:
 *  - "receives leads from" is the line's distribute_to list in .data (the routing
 *    itself), edited through the atomic writers in the two line libs;
 *  - suspend pauses the account FIRST (no new lead arrives mid-move), signs it out,
 *    removes its push registrations, then moves the customers in chunks that only
 *    touch rows the agent still owns, so a repeated request finishes a broken one;
 *  - a password or access change signs the agent out of every open session
 *    (call_center_agents.sessions_valid_after, enforced by middleware.ts).
 *
 * Safety rules: service-role client on the server only; never DELETE an agent or
 * employee row; never change customer_owners.line_brand; never write the shared
 * default password (the employees.password column DEFAULT is that literal, so a new
 * login is inserted with a random temp and immediately moved to a bcrypt hash by
 * change_employee_password); never return or log tokens, SIP secrets, password
 * hashes or the new password (it is returned to the manager once, in the response).
 */
import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomInt } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { readSession } from "@/lib/session";
import { DEFAULT_AGENT_PASSWORD, deriveUsernameFromEmail, normalizeAgentUsername } from "@/lib/agent-username";
import { IN_CHUNK, selectAllPages } from "@/lib/supabase-chunk";
import { listCloudNumbers, setCloudLineAgent } from "@/lib/whatsapp-cloud-numbers-db";
import { evolutionLine, evolutionLineKeys, setEvolutionLineAgent } from "@/lib/whatsapp-evolution-lines";
import { isSupportInstance, SUPPORT_DEFAULT_AGENT, SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { isPbxProvisioningEnabled, pbxExtensionStatus, provisionPbxExtension, PBX_EXTENSION_SECRET } from "@/lib/pbx-provision";
import { isOdooConfigured, odooUserIdByEmail } from "@/lib/odoo";
import type {
  ActivatePlan,
  ActivateResponse,
  AgentCaps,
  AgentRole,
  AgentStats,
  CreateAgentResponse,
  LineInfo,
  PageOption,
  PrimaryBrand,
  SetLineResponse,
  SetPasswordResponse,
  SuspendMode,
  SuspendPlan,
  SuspendPlanRow,
  SuspendResponse,
  TeamAgent,
  TeamKey,
  TeamListResponse,
  UpdateAgentResponse,
  WriteWarnings,
} from "@/lib/team-agents-types";

// ---------------------------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------------------------

/** Teams whose agents routing picks from a line's list (autoDistributeInbound). */
const LINE_TEAMS: ReadonlySet<string> = new Set(["call_center", "moderation"]);
/** Teams whose agents may receive a suspended agent's customers. */
const RECEIVER_TEAMS: ReadonlySet<string> = new Set(["call_center", "moderation", "birdie_support"]);
/** Teams a new agent can be created in here (monitor accounts come from the owner's own tools). */
const CREATE_TEAMS: ReadonlySet<string> = new Set(["call_center", "moderation", "birdie_support"]);
const MONITOR_TEAM = "campaign_monitor";
/** Never receive leads (customer-owners-db DISTRIBUTION_EXCLUDED); shown, protected. */
const TEST_ACCOUNTS: ReadonlySet<string> = new Set(["m_7001", "m_7002", "m_7003"]);
/** Isolated by brand NULL; must never be put on a line or given a brand/team/pages. */
const ODOO_ONLY_ACCOUNTS: ReadonlySet<string> = new Set(["m_10001001"]);
/**
 * Asmaa Ahmed (2026-11-24): the customer-archive page only. Brand NULL, so no lead pool
 * picks her; kept off this page, off every line and out of the redistribution pool.
 */
const ARCHIVE_ONLY_ACCOUNTS: ReadonlySet<string> = new Set(["asmaa.ahmed"]);
/**
 * Usernames a new agent can never be created under: they carry privileges hard-coded
 * in the app, which the new person would silently inherit.
 */
const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  ...TEST_ACCOUNTS,
  ...ODOO_ONLY_ACCOUNTS,
  ...ARCHIVE_ONLY_ACCOUNTS,
  // lib/it-user-pages.ts itUserProfiles: IT pages and IT SIP extensions
  "m_2030",
  "m_2031",
  "m_3002",
  // components/dashboard-shell.tsx callCenterCrmManagerUsernames: the manager page set
  "m_518",
  "m_7003",
  // the login page / shell SIP override map and fixed page lists, and middleware.ts's
  // campaigns exception
  "m_4085",
  "m_5000",
  "m_4058",
  "m_748",
  "m_44077",
]);
/**
 * Who, besides the owner, may use this page at all: the call-center manager login the app
 * itself hard-codes for the manager pages (components/dashboard-shell.tsx
 * callCenterCrmManagerUsernames; its m_7003 has no agent row and is a test login), and only
 * while that login's live row still says manager / call_center / active. The row alone proves
 * nothing: the legacy POST /api/call-center/agents never checks who is asking and upserts any
 * username with any role (and the anon key can write the table), so "role = manager" is
 * something any signed-in person can give themselves. A second call-center manager is one
 * more name here.
 */
// dr.nessren: Dr. Nessren, given exactly Hoda's page and powers by the owner on 2026-11-19.
// reem.youssif: Reem Youssif (Business Development Manager), same powers as Nessren (2026-12-17).
const TEAM_MANAGER_USERNAMES: ReadonlySet<string> = new Set(["m_518", "dr.nessren", "reem.youssif"]);
/** Only birdie and melsya lines are auto-distributed, so only they can carry a list. */
const SALES_BRANDS: ReadonlySet<string> = new Set(["birdie", "melsya"]);

const USERNAME_RE = /^[a-z0-9_.@-]{1,64}$/;
const LINE_KEY_RE = /^[a-z0-9_.-]{1,64}$/;
const BATCH_ID_RE = /^susp-\d{14}-[a-z0-9_.@-]{1,64}$/;
const CACHE_TTL_MS = 15_000;
/** A sign-out stamp later than now + this is ignored until the clock reaches it (as middleware.ts). */
const SIGNOUT_FUTURE_SKEW_MS = 2_000;
/** A re-run of a broken suspension (agent already paused) continues its OPEN batch for this long, so
 *  "activate + bring them back" restores the whole suspension and not only the second half. */
const BATCH_CONTINUE_MS = 24 * 60 * 60_000;
/** The middleware's paused list is cached up to 60 s; push registrations made meanwhile are removed again. */
const PUSH_RESWEEP_MS = 65_000;
const ODOO_CHECK_TIMEOUT_MS = 4_000;
/** One customer_owners chunk update is tried this many times (it is idempotent). */
const CHUNK_ATTEMPTS = 3;
const NO_STORE = { "Cache-Control": "no-store" };

/** Every suspend / activate EXECUTION runs alone (dry runs don't wait for it). */
const MOVES_LOCK = "team:moves";
/** Changes that must not leave a line, or the support team, with nobody to route to. */
const LINES_LOCK = "team:lines";

const TEAM_AR: Record<string, string> = {
  call_center: "الكول سنتر",
  moderation: "الموديريشن",
  birdie_support: "الدعم",
  campaign_monitor: "المتابعة",
};
const ROLE_AR: Record<string, string> = { agent: "إيجنت", supervisor: "سوبرفايزر", manager: "مدير" };
const BRAND_AR: Record<string, string> = { birdie: "بيردي", sanad: "سند", melsya: "ميلسيا" };

/** The pages a manager can grant. No umbrella prefixes: allowed_paths are prefix-matched. */
export const TEAM_PAGES: PageOption[] = [
  { path: "/dashboard/agent-desk", labelAr: "ميجا شات للإيجنت", labelEn: "MegaChat agent desk", teams: ["call_center", "moderation"] },
  { path: "/dashboard/call-center-ksa", labelAr: "كول سنتر السعودية", labelEn: "Call center KSA", teams: ["call_center"] },
  { path: "/dashboard/call-center-egy", labelAr: "كول سنتر مصر", labelEn: "Call center Egypt", teams: ["call_center"] },
  {
    path: "/dashboard/crm/omnichannel-inbox",
    labelAr: "صندوق المحادثات",
    labelEn: "Conversations inbox",
    teams: ["call_center", "moderation", "campaign_monitor"],
  },
  { path: "/dashboard/crm/campaigns", labelAr: "الحملات", labelEn: "Campaigns", teams: ["call_center", "campaign_monitor"] },
  { path: "/dashboard/moderation", labelAr: "الموديريشن", labelEn: "Moderation", teams: ["moderation"] },
  { path: "/dashboard/birdie-support", labelAr: "الدعم الفني", labelEn: "Technical support", teams: ["birdie_support"] },
  { path: "/dashboard/odoo-workspace", labelAr: "أودو", labelEn: "Odoo", teams: ["call_center"] },
];

function presetPaths(team: TeamKey, brand: PrimaryBrand | null): string[] {
  if (team === "moderation") return ["/dashboard/moderation"];
  if (team === "birdie_support") return ["/dashboard/birdie-support"];
  if (team === "campaign_monitor") return ["/dashboard/crm/omnichannel-inbox"];
  if (brand === "sanad") return ["/dashboard/agent-desk", "/dashboard/call-center-egy", "/dashboard/crm/omnichannel-inbox"];
  if (brand === "birdie" || brand === "melsya") {
    return ["/dashboard/agent-desk", "/dashboard/call-center-ksa", "/dashboard/crm/omnichannel-inbox"];
  }
  return ["/dashboard/agent-desk", "/dashboard/crm/omnichannel-inbox"];
}

function regionForBrand(brand: PrimaryBrand | null): "ksa" | "egypt" | null {
  if (brand === "sanad") return "egypt";
  if (brand === "birdie" || brand === "melsya") return "ksa";
  return null;
}

/** Departments a login is filed under, looked up by name (never by a hard-coded id). */
const TEAM_DEPARTMENT: Record<string, string> = {
  call_center: "call center",
  moderation: "moderation",
  birdie_support: "birdie technical support",
};

/** Never "Manager": that word in employees.job_title makes the session r=manager. */
function jobTitleFor(team: TeamKey, role: AgentRole): string {
  const level = role === "supervisor" ? "Supervisor" : "Agent";
  if (team === "moderation") return `Moderation ${level}`;
  if (team === "birdie_support") return `Technical Support ${level}`;
  return `Call Center ${level}`;
}

const LINE_TEXT: Record<string, { ar: string; en: string; noteAr?: string; noteEn?: string }> = {
  birdie_sa: {
    ar: "بيردي السعودية",
    en: "Birdie KSA",
    noteAr: "ليدز سناب شات بتمشي على نفس القايمة",
    noteEn: "Snapchat leads follow the same list",
  },
  melsya_sa: { ar: "ميلسيا السعودية", en: "Melsya KSA" },
  melsya_2: { ar: "ميلسيا 2", en: "Melsya 2" },
  mismon: { ar: "مس مون", en: "Mismon" },
  iboria: { ar: "إيبوريا", en: "Iboria" },
  birdie_respond: { ar: "بيردي ريسبوند", en: "Birdie respond" },
};
const LINE_ORDER = ["birdie_sa", "melsya_sa", "melsya_2", "mismon", "iboria", "birdie_respond"];

// ---------------------------------------------------------------------------------------------
// Errors, client, small helpers
// ---------------------------------------------------------------------------------------------

export class TeamError extends Error {
  readonly status: number;
  readonly code: string;
  readonly messageAr: string;
  readonly messageEn: string;
  readonly extra?: Record<string, unknown>;
  constructor(status: number, code: string, messageAr: string, messageEn: string, extra?: Record<string, unknown>) {
    super(code);
    this.status = status;
    this.code = code;
    this.messageAr = messageAr;
    this.messageEn = messageEn;
    this.extra = extra;
  }
}

function apiError(status: number, code: string, messageAr: string, messageEn: string, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { ...(extra || {}), ok: false, error: code, messageAr, messageEn },
    { status, headers: NO_STORE },
  );
}

const bad = (code: string, ar: string, en: string, extra?: Record<string, unknown>) => new TeamError(400, code, ar, en, extra);

function serviceDb(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function db(): SupabaseClient {
  const client = serviceDb();
  if (!client) throw new TeamError(500, "not_configured", "السيرفر مش متظبط (Supabase)", "The server is not configured (Supabase)");
  return client;
}

const lower = (value: unknown) => String(value ?? "").trim().toLowerCase();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const readFailed = () =>
  new TeamError(502, "read_failed", "مش قادر أقرا البيانات دلوقتي — جرّب تاني", "Could not read the data right now — try again");

async function pagedOrThrow<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const { data, error } = await selectAllPages<T>(run);
  if (error) {
    console.warn("[team-agents] paged read failed:", error.message);
    throw readFailed();
  }
  return data;
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Per-key in-process lock on globalThis (one pm2 process; two module copies share it). Not re-entrant. */
const AGENT_LOCKS = Symbol.for("megamatrix.teamAgents.locks");
function withAgentLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as Record<symbol, Map<string, Promise<void>> | undefined>;
  const locks = g[AGENT_LOCKS] || (g[AGENT_LOCKS] = new Map<string, Promise<void>>());
  const previous = locks.get(key) || Promise.resolve();
  const result = previous.then(run, run);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return result;
}

/** Phones for one `.in()` filter: at most IN_CHUNK, and short enough for the proxy's URL limit. */
function chunkPhones<T extends { customer_phone: string }>(rows: readonly T[]): T[][] {
  const out: T[][] = [];
  let current: T[] = [];
  let chars = 0;
  for (const row of rows) {
    const len = encodeURIComponent(row.customer_phone).length + 1;
    if (current.length && (current.length >= IN_CHUNK || chars + len > 1_800)) {
      out.push(current);
      current = [];
      chars = 0;
    }
    current.push(row);
    chars += len;
  }
  if (current.length) out.push(current);
  return out;
}

/** A value `.in()` cannot quote safely is left where it is (and counted), never sent. */
const safePhone = (phone: string) => Boolean(phone) && !/["\\]/.test(phone) && phone.length <= 64;

function batchStamp(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

/**
 * The stable code of every warning (WriteWarnings.warningCodes): the screen keys on these,
 * never on the wording, so a code is never renamed or reused for another meaning.
 */
type WarningCode =
  // create
  | "department_not_found" // the team's department was not found: the new login has none
  | "odoo_login_exists" // (owner) an Odoo account with this email already exists
  | "odoo_unchecked" // Odoo did not answer: whether the email has an Odoo account is unknown
  | "line_add_failed" // the new agent could not be put on one of the chosen lines
  | "moderation_needs_odoo_user" // moderation leads handed out through Odoo need an Odoo user
  // create and update: the PBX (pbx.error carries the PBX's own reason)
  | "pbx_not_created" // the extension was not created on the PBX; it stays on the agent
  | "pbx_exists_extension_cleared" // (create) it appeared on the PBX meanwhile: saved without an extension
  | "pbx_exists_clear_failed" // (create) ... and it could not be taken off the agent
  | "pbx_exists_extension_reverted" // (update) it appeared on the PBX meanwhile: the previous one is back
  | "pbx_exists_revert_failed" // (update) ... and the previous one could not be put back
  | "pbx_unchecked" // (update, owner) the PBX could not be asked: the extension is saved as it is
  // update
  | "rename_refresh_failed" // some customers still show the old name: save again with the same name
  | "support_fallback_moved_out" // the account support cases fall back to left the support team
  | "book_crosses_support_wall" // (owner) the agent's customers crossed the support wall with them
  | "line_remove_failed" // after a team change the agent is still on a line
  | "push_retag_failed" // the agent's devices still carry the old team's alerts
  | "stats_read_failed" // saved, but the agent's numbers could not be read
  // suspend (execution)
  | "batch_file_not_saved" // each customer's original source could not be kept for a later restore
  | "late_customers_unassigned" // customers reached the agent mid-suspension and nobody could take them
  | "late_sweep_failed" // could not check for customers who reached the agent mid-move
  | "transfer_log_incomplete" // some moved customers have no transfer-log row
  // activate (execution)
  | "batch_close_not_recorded" // the end of the suspension could not be recorded
  // the suspend plan (plan.warningsAr/En): SuspendPlan has no codes field, so these stay on the server
  | "receivers_needed"
  | "target_needed"
  | "batch_continues"
  | "only_agent_on_line"
  | "last_support_agent"
  | "receivers_other_team"
  | "receivers_cross_support_wall"
  | "receivers_other_brand"
  | "hot_leads_stay"
  | "hot_leads_to_target"
  | "hot_leads_spread"
  | "loans_return_to_paused"
  | "loans_repointed"
  | "customers_stay_unseen"
  | "call_queue_kept"
  | "malformed_phones_kept";

/** Non-fatal notes a successful write carries back to the screen, each with its code (same order). */
type Warnings = { ar: string[]; en: string[]; codes: WarningCode[] };
const newWarnings = (): Warnings => ({ ar: [], en: [], codes: [] });
function warn(box: Warnings, code: WarningCode, ar: string, en: string): void {
  if (box.ar.includes(ar)) return;
  box.codes.push(code);
  box.ar.push(ar);
  box.en.push(en);
}
const warningsOut = (box: Warnings): WriteWarnings =>
  box.ar.length ? { warningsAr: [...box.ar], warningsEn: [...box.en], warningCodes: [...box.codes] } : {};

// ---------------------------------------------------------------------------------------------
// Who may use the page
// ---------------------------------------------------------------------------------------------

export type TeamActor = {
  username: string;
  displayName: string;
  isOwner: boolean;
  /** A non-owner whose own login still opens through the plaintext column (or has no hash). */
  mustChangeOwnPassword?: boolean;
  /** That check could not be answered right now: writes wait until it can. */
  ownPasswordUnknown?: boolean;
};

/**
 * The gate on EVERY route: the owner, or a login named in TEAM_MANAGER_USERNAMES whose live
 * row is manager / call_center / active — never cookie claims (canManageCallCenter trusts a
 * 30-day cookie and would admit the support manager). For that manager it also decides the
 * own-password rule (D2): writes wait while the shared default or a plaintext column still
 * opens the login, and the first request after the door closes signs every older session out.
 */
export async function requireTeamManager(
  request: NextRequest,
): Promise<{ ok: true; actor: TeamActor } | { ok: false; response: NextResponse }> {
  const session = readSession(request);
  if (!session?.u) {
    return { ok: false, response: apiError(401, "unauthorized", "لازم تسجّل دخول الأول", "Please sign in first") };
  }
  const username = lower(session.u);
  if (lower(session.r) === "admin") {
    return { ok: true, actor: { username, displayName: String(session.n || "Owner"), isOwner: true } };
  }
  const forbidden = () => ({
    ok: false as const,
    response: apiError(403, "forbidden", "الصفحة دي لمدير الكول سنتر بس", "This page is for the call-center manager only"),
  });
  if (!USERNAME_RE.test(username) || !TEAM_MANAGER_USERNAMES.has(username)) return forbidden();
  const client = serviceDb();
  if (!client) {
    return { ok: false, response: apiError(500, "not_configured", "السيرفر مش متظبط (Supabase)", "The server is not configured (Supabase)") };
  }
  const [roleRes, signoutRes, ownRes, defaultRes] = await Promise.all([
    client.from("call_center_agents").select("username, display_name, role, team, status").eq("username", username).maybeSingle(),
    // Separate query: before the migration this column does not exist and the query fails;
    // that must never block the manager (the middleware enforces sign-out too).
    client.from("call_center_agents").select("sessions_valid_after").eq("username", username).maybeSingle(),
    // Is the actor's own plaintext login door closed? Only the id comes back: the password
    // value itself is never read here.
    client.from("employees").select("id").eq("username", username).is("password", null).not("password_hash", "is", null).limit(1),
    // Does the shared default still open this login through EITHER door? A hash of it counts
    // too (a new password that IS the default, or default -> X -> default). The login check
    // itself, server-side: a plain SELECT with no side effects; the value is never logged or
    // returned, and only the row count is looked at.
    client.rpc("verify_employee_login", { p_username: username, p_password: DEFAULT_AGENT_PASSWORD }),
  ]);
  if (roleRes.error) {
    return {
      ok: false,
      response: apiError(503, "auth_unavailable", "مش قادر أتأكد من صلاحيتك دلوقتي — جرّب تاني", "Could not verify your access right now — try again"),
    };
  }
  const row = roleRes.data as { display_name?: string | null; role?: string | null; team?: string | null; status?: string | null } | null;
  if (!row || lower(row.role) !== "manager" || lower(row.team) !== "call_center" || lower(row.status) !== "active") {
    return forbidden();
  }
  if (!signoutRes.error) {
    const after = Date.parse(String((signoutRes.data as { sessions_valid_after?: string | null } | null)?.sessions_valid_after || ""));
    if (
      Number.isFinite(after) &&
      after <= Date.now() + SIGNOUT_FUTURE_SKEW_MS &&
      typeof session.iat === "number" &&
      session.iat < Math.floor(after / 1000)
    ) {
      return {
        ok: false,
        response: apiError(401, "session_revoked", "اتعمل تسجيل خروج للحساب ده. سجّل دخول تاني.", "This account was signed out. Please sign in again."),
      };
    }
  }
  const ownKnown = !ownRes.error && !defaultRes.error;
  if (!ownKnown) console.warn(`[team-agents] own-password check for ${username} failed: ${(ownRes.error || defaultRes.error)?.message}`);
  const opensWithDefault =
    !defaultRes.error && (Array.isArray(defaultRes.data) ? defaultRes.data.length > 0 : Boolean(defaultRes.data));
  const ownClosed = ownKnown && Array.isArray(ownRes.data) && ownRes.data.length > 0 && !opensWithDefault;
  const mustChange = ownKnown && !ownClosed;
  const openSeen = openDoorSeen();
  if (mustChange) openSeen.set(username, Date.now());
  let ownUnknown = !ownKnown;

  // The door is closed now — but a cookie opened while it was open (perhaps by whoever knows
  // the shared default) would keep working: /api/account/password leaves every session valid.
  // So the first request after the own change signs this login out everywhere: when no
  // sign-out was ever recorded for it, or the last one is older than the last time this
  // process saw the door open. The person who changed it signs in again with the new password.
  if (ownClosed && !signoutRes.error) {
    const stamp = Date.parse(String((signoutRes.data as { sessions_valid_after?: string | null } | null)?.sessions_valid_after || ""));
    const openAt = openSeen.get(username);
    if (!Number.isFinite(stamp) || (openAt !== undefined && stamp < openAt)) {
      const { data: stamped, error: stampErr } = await client
        .from("call_center_agents")
        .update({ sessions_valid_after: new Date().toISOString() })
        .eq("username", username)
        .select("username");
      if (!stampErr && Array.isArray(stamped) && stamped.length === 1) {
        openSeen.delete(username);
        return {
          ok: false,
          response: apiError(
            401,
            "session_revoked",
            "عشان أمان الصفحة دي قفلنا كل الجلسات القديمة لحسابك (اللي اتفتحت قبل ما الباسورد يتغير) — سجّل دخول تاني بالباسورد الحالي",
            "For this page's safety, every older session of your account (opened before the password changed) was closed — sign in again with your current password",
          ),
        };
      }
      console.warn(`[team-agents] old sessions of ${username} not closed: ${stampErr?.message || "no row"}`);
      ownUnknown = true; // writes wait until the old sessions can be closed
    }
  }
  return {
    ok: true,
    actor: {
      username,
      displayName: String(row.display_name || username),
      isOwner: false,
      mustChangeOwnPassword: mustChange,
      ownPasswordUnknown: ownUnknown,
    },
  };
}

/** When this process last saw each manager's own login door open (in memory: a restart forgets it). */
const OPEN_DOOR_KEY = Symbol.for("megamatrix.teamAgents.openDoorSeen");
function openDoorSeen(): Map<string, number> {
  const g = globalThis as unknown as Record<symbol, Map<string, number> | undefined>;
  return g[OPEN_DOOR_KEY] || (g[OPEN_DOOR_KEY] = new Map<string, number>());
}

/**
 * Writes are JSON from the page itself. A cross-site form or `fetch` can only send a
 * "simple" content type without a preflight, and the browser says where a request came
 * from in Sec-Fetch-Site (odoo.appsanad.com and sb.appsanad.com are same-SITE with the
 * app, so SameSite=Lax cookies alone do not stop them).
 */
function refuseForeignWrite(request: NextRequest): NextResponse | null {
  const type = lower(request.headers.get("content-type"));
  if (!type.startsWith("application/json")) {
    return apiError(415, "bad_content_type", "الطلب لازم يكون JSON", "The request must be JSON");
  }
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && lower(site) !== "same-origin") {
    return apiError(
      403,
      "bad_origin",
      "الطلب ده مش جاي من صفحة السيستم نفسها — اتمنع",
      "This request did not come from the system's own page — refused",
    );
  }
  return null;
}

/**
 * Route wrapper: the write-origin check, the gate, the JSON body, the own-password rule for
 * writes, and errors that always carry Arabic + English. `allowDryRun` (suspend, activate):
 * a body with dryRun:true writes nothing, so it passes the own-password rule.
 */
export async function teamRoute(
  request: NextRequest,
  run: (actor: TeamActor, body: Record<string, unknown>) => Promise<object>,
  opts?: { body?: boolean; allowDryRun?: boolean },
): Promise<NextResponse> {
  try {
    const method = String(request.method || "GET").toUpperCase();
    const isWrite = method !== "GET" && method !== "HEAD";
    if (isWrite) {
      const refused = refuseForeignWrite(request);
      if (refused) return refused;
    }
    const auth = await requireTeamManager(request);
    if ("response" in auth) return auth.response;
    let body: Record<string, unknown> = {};
    if (opts?.body) {
      const parsed: unknown = await request.json().catch(() => null);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw bad("bad_request", "الطلب مش مفهوم", "The request body is not valid JSON");
      }
      body = parsed as Record<string, unknown>;
    }
    if (isWrite && !auth.actor.isOwner && !(opts?.allowDryRun === true && body.dryRun === true)) {
      if (auth.actor.ownPasswordUnknown) {
        return apiError(503, "auth_unavailable", "مش قادر أتأكد من حسابك دلوقتي — جرّب تاني", "Could not verify your own account right now — try again");
      }
      if (auth.actor.mustChangeOwnPassword) {
        return apiError(
          403,
          "own_password_required",
          "لازم تغيّر الباسورد بتاعك الأول — حسابك لسه بيفتح بالباسورد القديم. بعدها تقدر تعدّل",
          "Change your own password first — your login still opens with the old password. Then you can make changes",
        );
      }
    }
    const result = await run(auth.actor, body);
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof TeamError) return apiError(err.status, err.code, err.messageAr, err.messageEn, err.extra);
    console.error("[team-agents] unexpected error:", err instanceof Error ? err.message : String(err));
    return apiError(500, "server_error", "حصلت مشكلة في السيرفر — جرّب تاني", "Server error — please try again");
  }
}

// ---------------------------------------------------------------------------------------------
// Agent rows
// ---------------------------------------------------------------------------------------------

type AgentRow = {
  username: string;
  display_name: string | null;
  email: string | null;
  employee_id: string | null;
  team: string | null;
  role: string | null;
  brand: string | null;
  region: string | null;
  status: string | null;
  sip_extension: string | null;
  allowed_paths: unknown;
  created_at: string | null;
  updated_at: string | null;
};
const AGENT_COLUMNS =
  "username, display_name, email, employee_id, team, role, brand, region, status, sip_extension, allowed_paths, created_at, updated_at";

function normalizeRow(row: Record<string, unknown>): AgentRow {
  const text = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    username: lower(row.username),
    display_name: text(row.display_name),
    email: text(row.email),
    employee_id: text(row.employee_id),
    team: text(row.team),
    role: text(row.role),
    brand: text(row.brand),
    region: text(row.region),
    status: text(row.status),
    sip_extension: text(row.sip_extension),
    allowed_paths: row.allowed_paths,
    created_at: text(row.created_at),
    updated_at: text(row.updated_at),
  };
}

/** Every agent row, every team (31 today). */
async function loadAgents(client: SupabaseClient): Promise<AgentRow[]> {
  const { data, error } = await client.from("call_center_agents").select(AGENT_COLUMNS).order("display_name", { ascending: true }).limit(1000);
  if (error) {
    throw new TeamError(502, "agents_unavailable", "مش قادر أقرا الإيجنتس دلوقتي — جرّب تاني", "Could not read the agents right now — try again");
  }
  return ((data || []) as Record<string, unknown>[]).map(normalizeRow).filter((a) => USERNAME_RE.test(a.username));
}

function findAgentOrThrow(all: AgentRow[], username: string): AgentRow {
  const agent = all.find((a) => a.username === username);
  if (!agent) throw new TeamError(404, "agent_not_found", `مفيش إيجنت باسم ${username}`, `No agent named ${username}`);
  return agent;
}

const nameOf = (a: AgentRow) => String(a.display_name || a.username);
const isActive = (a: AgentRow) => lower(a.status) === "active";
const pathsOf = (a: AgentRow) => (Array.isArray(a.allowed_paths) ? (a.allowed_paths as unknown[]).map(String) : []);
/** Who routing (autoDistributeInbound) can actually pick from a line's list. */
const isRoutable = (a: AgentRow) =>
  isActive(a) && lower(a.role) !== "manager" && LINE_TEAMS.has(lower(a.team)) && !TEST_ACCOUNTS.has(a.username) && !ARCHIVE_ONLY_ACCOUNTS.has(a.username);
/** Who nextSupportAgent (lib/customer-owners-db.ts) can hand a support case to: the support team, not a manager, not paused. */
const isSupportRoutable = (a: AgentRow) => lower(a.team) === SUPPORT_TEAM && lower(a.role) !== "manager" && isActive(a);
const isSupportSide = (team: unknown) => lower(team) === SUPPORT_TEAM;

/**
 * Where new support cases go once nobody on the support team can take them:
 * nextSupportAgent falls back to SUPPORT_DEFAULT_AGENT without checking its status or team.
 * `after` describes that account once the change being made has happened.
 */
function supportFallbackText(all: AgentRow[], changing: string, after: "paused" | "moved"): [string, string] {
  const u = SUPPORT_DEFAULT_AGENT;
  const row = all.find((a) => a.username === u);
  const whoAr = row ? `${nameOf(row)} (${u})` : u;
  if (u === changing) {
    return after === "paused"
      ? [`${whoAr} نفسه وهو موقوف`, `${u} itself, while suspended`]
      : [`${whoAr} نفسه وهو مش في فريق الدعم`, `${u} itself, outside the support team`];
  }
  if (!row) return [`${u} (الحساب ده مش موجود)`, `${u} (no such account)`];
  if (!isActive(row)) return [`${whoAr} وهو موقوف`, `${u}, who is suspended`];
  if (!isSupportSide(row.team)) return [`${whoAr} وهو مش في فريق الدعم`, `${u}, who is not on the support team`];
  return [whoAr, u];
}

/** The agent is the last one support routing can still pick (a line's guard, for the support team). */
function isLastSupportAgent(all: AgentRow[], username: string): boolean {
  const me = all.find((a) => a.username === username);
  return Boolean(me && isSupportRoutable(me) && !all.some((a) => a.username !== username && isSupportRoutable(a)));
}

function asTeam(v: unknown): TeamKey {
  const t = lower(v);
  return t === "moderation" || t === "birdie_support" || t === "campaign_monitor" ? t : "call_center";
}
function asRole(v: unknown): AgentRole {
  const r = lower(v);
  return r === "supervisor" || r === "manager" ? r : "agent";
}
function asBrand(v: unknown): PrimaryBrand | null {
  const b = lower(v);
  return b === "birdie" || b === "sanad" || b === "melsya" ? b : null;
}
function asRegion(v: unknown): TeamAgent["region"] {
  const r = lower(v);
  return r === "ksa" || r === "egypt" || r === "uae" ? r : null;
}

// ---------------------------------------------------------------------------------------------
// What the caller may do to each agent (shown as caps, enforced again on every write)
// ---------------------------------------------------------------------------------------------

function specialOf(actor: TeamActor, agent: AgentRow): TeamAgent["special"] {
  const u = agent.username;
  if (u === actor.username) return "self";
  if (ODOO_ONLY_ACCOUNTS.has(u)) return "odoo_only";
  if (TEST_ACCOUNTS.has(u)) return "test";
  if (lower(agent.team) === MONITOR_TEAM) return "monitor";
  return undefined;
}

function capsFor(actor: TeamActor, agent: AgentRow): { caps: AgentCaps; special?: TeamAgent["special"] } {
  const team = lower(agent.team);
  const role = lower(agent.role);
  const special = specialOf(actor, agent);
  const make = (lines: boolean, access: boolean, suspend: boolean, password: boolean, reason?: [string, string]) => ({
    caps: { lines, access, suspend, password, ...(reason ? { reasonAr: reason[0], reasonEn: reason[1] } : {}) },
    special,
  });
  if (special === "self") {
    return make(false, false, false, false, [
      "ده حسابك — الباسورد بتاعك بيتغير من صفحة الحساب",
      "This is your own account — change your password on the Account page",
    ]);
  }
  if (role === "manager" && !actor.isOwner) {
    return make(false, false, false, false, ["حسابات المديرين بيعدلها صاحب السيستم بس", "Only the system owner can change a manager account"]);
  }
  if (special === "odoo_only") {
    return make(false, false, true, true, ["حساب أودو بس — مسموح تغيير الباسورد والإيقاف بس", "Odoo-only account — password and suspend only"]);
  }
  if (special === "test") {
    return make(false, false, true, true, [
      "حساب تجربة — مش بيستقبل ليدز، مسموح الباسورد والإيقاف بس",
      "Test account — never gets leads; password and suspend only",
    ]);
  }
  if (special === "monitor") {
    return actor.isOwner
      ? make(false, true, true, true, ["حساب متابعة — مش بيستقبل ليدز", "Monitor account — receives no leads"])
      : make(false, false, true, true, ["حساب متابعة — مسموح الباسورد والإيقاف بس", "Monitor account — password and suspend only"]);
  }
  if (role === "manager") {
    return make(false, true, true, true, ["المديرين مش بيستقبلوا ليدز", "Managers don't receive leads"]);
  }
  if (team === "birdie_support") {
    return make(false, true, true, true, ["الدعم بيتوزع تلقائي على فريق الدعم", "Support is routed automatically across the support team"]);
  }
  if (!LINE_TEAMS.has(team)) {
    return make(false, true, true, true, ["الفريق ده مش بيستقبل ليدز من الخطوط", "This team does not receive line leads"]);
  }
  return make(true, true, true, true);
}

function requireCap(actor: TeamActor, agent: AgentRow, cap: "lines" | "access" | "suspend" | "password"): void {
  const { caps } = capsFor(actor, agent);
  if (!caps[cap]) {
    throw new TeamError(
      403,
      "not_allowed",
      caps.reasonAr || "مش مسموح بالتغيير ده",
      caps.reasonEn || "This change is not allowed",
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Lines: the per-line distribute_to lists in .data (the real "receives leads from")
// ---------------------------------------------------------------------------------------------

type CatalogLine = LineInfo & { members: string[] };

function describeLine(key: string, source: "cloud" | "evolution", brand: string, members: string[], rawLabel: unknown): CatalogLine {
  const text = LINE_TEXT[key];
  const fallback = String(rawLabel || "").trim() || key;
  const line: CatalogLine = {
    key,
    source,
    brand,
    labelAr: text?.ar || fallback,
    labelEn: text?.en || fallback,
    editable: members.length > 0,
    members,
  };
  if (!line.editable) {
    const brandAr = BRAND_AR[brand] || brand;
    line.noteAr = `بيتوزع تلقائي على كل إيجنتس ${brandAr} الشغالين`;
    line.noteEn = `Goes automatically to every active ${brand} agent`;
  } else if (text?.noteAr) {
    line.noteAr = text.noteAr;
    line.noteEn = text.noteEn;
  }
  return line;
}

/** Read fresh from the files (Cloud is never cached; Evolution at most 5 s, dropped on our writes). */
async function readLineCatalog(): Promise<CatalogLine[]> {
  const lines: CatalogLine[] = [];
  const seen = new Set<string>();
  const add = (line: CatalogLine) => {
    if (seen.has(line.key)) {
      console.warn(`[team-agents] line key ${line.key} is configured twice; the first one is used`);
      return;
    }
    seen.add(line.key);
    lines.push(line);
  };

  let cloud: Awaited<ReturnType<typeof listCloudNumbers>> = [];
  try {
    cloud = await listCloudNumbers();
  } catch {
    cloud = [];
  }
  for (const n of cloud) {
    // Only the routing fields are read; the entry also holds an access token.
    const key = lower(n?.key);
    const brand = lower(n?.brand);
    if (!key || !LINE_KEY_RE.test(key) || n?.active === false || !SALES_BRANDS.has(brand) || isSupportInstance(key)) continue;
    const members = Array.isArray(n.distribute_to) ? n.distribute_to.map(lower).filter(Boolean) : [];
    add(describeLine(key, "cloud", brand, members, n.label));
  }

  for (const k of evolutionLineKeys()) {
    const line = evolutionLine(k);
    if (!line) continue;
    const key = lower(line.key);
    const brand = lower(line.brand);
    if (!key || !LINE_KEY_RE.test(key) || !SALES_BRANDS.has(brand) || isSupportInstance(key)) continue;
    add(describeLine(key, "evolution", brand, (line.distribute_to || []).map(lower).filter(Boolean), null));
  }

  const rank = (key: string) => {
    const i = LINE_ORDER.indexOf(key);
    return i < 0 ? LINE_ORDER.length : i;
  };
  return lines.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
}

/** What the browser sees of a line: never the roster of other teams, never anything else in the file. */
const publicLines = (catalog: CatalogLine[]): LineInfo[] =>
  catalog.map((l) => {
    const info: LineInfo = { key: l.key, source: l.source, brand: l.brand, labelAr: l.labelAr, labelEn: l.labelEn, editable: l.editable };
    if (l.noteAr) info.noteAr = l.noteAr;
    if (l.noteEn) info.noteEn = l.noteEn;
    return info;
  });

const agentLines = (catalog: CatalogLine[], username: string) =>
  catalog.filter((l) => l.editable && l.members.includes(username)).map((l) => l.key);

/**
 * Lines on which this agent is the LAST member routing can still pick (active, not a
 * manager, call center or moderation, not a test account): without them, the line's new
 * leads would go to nobody. A line that already has nobody routable is not "left" by them.
 */
function linesOnlyRoutedBy(catalog: CatalogLine[], all: AgentRow[], username: string): CatalogLine[] {
  const byName = new Map(all.map((a) => [a.username, a] as const));
  const me = byName.get(username);
  if (!me || !isRoutable(me)) return [];
  return catalog.filter(
    (l) =>
      l.editable &&
      l.members.includes(username) &&
      !l.members.some((m) => {
        if (m === username) return false;
        const other = byName.get(m);
        return Boolean(other && isRoutable(other));
      }),
  );
}

function lastActiveMemberError(lines: CatalogLine[]): TeamError {
  const ar = lines.map((l) => l.labelAr).join("، ");
  const en = lines.map((l) => l.labelEn).join(", ");
  return new TeamError(
    409,
    "last_active_member",
    `ده آخر إيجنت شغال على ${lines.length > 1 ? "خطوط" : "خط"} ${ar} — لو اتشال الليدز الجديدة هناك مش هتروح لحد. ضيف حد شغال الأول.`,
    `This is the last active agent on ${en} — without them new leads there would go to nobody. Add an active agent first.`,
    { lines: lines.map((l) => l.key) },
  );
}

/** D15 for the support team (routed by team, not by a list): its last pickable agent stays. */
function lastSupportAgentError(all: AgentRow[], username: string): TeamError {
  const [ar, en] = supportFallbackText(all, username, "moved");
  return new TeamError(
    409,
    "last_active_member",
    `ده آخر إيجنت شغال في الدعم — لو اتنقل، حالات الدعم الجديدة والتحويلات من المبيعات هتروح لـ ${ar}. فعّل أو ضيف إيجنت دعم تاني الأول.`,
    `This is the last active support agent — without them new support cases and sales hand-offs would go to ${en}. Activate or add another support agent first.`,
    { team: SUPPORT_TEAM, field: "team" },
  );
}

type LineWrite =
  | { ok: true; changed: boolean; list: string[] }
  | { ok: false; error: string; message: string };

async function writeLine(line: CatalogLine, username: string, on: boolean): Promise<LineWrite> {
  return line.source === "cloud" ? setCloudLineAgent(line.key, username, on) : setEvolutionLineAgent(line.key, username, on);
}

function lineWriteError(line: CatalogLine, result: Extract<LineWrite, { ok: false }>): TeamError {
  console.warn(`[team-agents] line ${line.key}: ${result.error} — ${result.message}`);
  switch (result.error) {
    case "last_member":
      return new TeamError(
        409,
        "last_member",
        `ده آخر إيجنت على خط ${line.labelAr} — لو اتشال الخط هيتوزع على البراند كله. ضيف حد تاني الأول.`,
        `This is the last agent on ${line.labelEn}; removing them would send the line to the whole brand. Add someone else first.`,
      );
    case "empty_list":
      return bad("line_not_editable", `خط ${line.labelAr} بيتوزع على البراند كله ومش بيتعدل من هنا`, `${line.labelEn} routes to the whole brand and is not edited here`);
    case "changed_on_disk":
      return new TeamError(409, "changed_on_disk", "ملف الخطوط اتغير في نفس اللحظة — جرّب تاني", "The line file changed at the same moment — try again");
    default:
      return new TeamError(500, "line_write_failed", `مقدرتش أعدّل خط ${line.labelAr} — ماحصلش أي تغيير`, `Could not change ${line.labelEn}; nothing was changed`);
  }
}

// ---------------------------------------------------------------------------------------------
// Stats (books reach ~2,900 rows: counts and paged reads, never one capped select)
// ---------------------------------------------------------------------------------------------

const EMPTY_STATS: AgentStats = { owned: 0, hot: 0, onLoan: 0, new7d: 0, unreadCustomers: 0 };

async function countOwned(client: SupabaseClient, usernames: string[]): Promise<Record<string, number>> {
  const names = usernames.filter((u) => USERNAME_RE.test(u));
  const counts = await mapLimit(names, 6, async (u) => {
    const { count, error } = await client
      .from("customer_owners")
      .select("customer_phone", { count: "exact", head: true })
      .eq("owner_username", u);
    if (error) throw readFailed();
    return count ?? 0;
  });
  const out: Record<string, number> = {};
  names.forEach((u, i) => {
    out[u] = counts[i];
  });
  return out;
}

/** Customers on loan to support whose hand-back goes to this agent (previous_owner_username). */
async function countLoans(client: SupabaseClient, username: string): Promise<number> {
  const { count, error } = await client
    .from("customer_owners")
    .select("customer_phone", { count: "exact", head: true })
    .eq("previous_owner_username", username);
  if (error) throw readFailed();
  return count ?? 0;
}

async function statsFor(client: SupabaseClient, usernames: string[]): Promise<Record<string, AgentStats>> {
  const names = Array.from(new Set(usernames.filter((u) => USERNAME_RE.test(u))));
  const out: Record<string, AgentStats> = {};
  for (const u of names) out[u] = { ...EMPTY_STATS };
  if (!names.length) return out;
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const [owned, hot, loans, fresh, unread] = await Promise.all([
    countOwned(client, names),
    pagedOrThrow<{ owner_username: string | null }>((from, to) =>
      client
        .from("customer_owners")
        .select("owner_username")
        .in("owner_username", names)
        .eq("hot_lead", true)
        .order("customer_phone", { ascending: true })
        .range(from, to),
    ),
    pagedOrThrow<{ previous_owner_username: string | null }>((from, to) =>
      client
        .from("customer_owners")
        .select("previous_owner_username")
        .in("previous_owner_username", names)
        .order("customer_phone", { ascending: true })
        .range(from, to),
    ),
    pagedOrThrow<{ owner_username: string | null }>((from, to) =>
      client
        .from("customer_owners")
        .select("owner_username")
        .in("owner_username", names)
        .eq("assigned_by", "auto-distribute")
        .gt("first_contact_at", since)
        .order("customer_phone", { ascending: true })
        .range(from, to),
    ),
    pagedOrThrow<{ owner_username: string | null; customer_phone: string }>((from, to) =>
      client
        .from("whatsapp_inbox_rows")
        .select("customer_phone, owner_username")
        .in("owner_username", names)
        .gt("unread_count", 0)
        .eq("is_group", false)
        .order("customer_phone", { ascending: true })
        .order("instance", { ascending: true, nullsFirst: true })
        .range(from, to),
    ),
  ]);

  for (const u of names) out[u].owned = owned[u] ?? 0;
  for (const r of hot) {
    const u = lower(r.owner_username);
    if (out[u]) out[u].hot += 1;
  }
  for (const r of loans) {
    const u = lower(r.previous_owner_username);
    if (out[u]) out[u].onLoan += 1;
  }
  for (const r of fresh) {
    const u = lower(r.owner_username);
    if (out[u]) out[u].new7d += 1;
  }
  const unreadPhones = new Map<string, Set<string>>();
  for (const r of unread) {
    const u = lower(r.owner_username);
    if (!out[u]) continue;
    if (!unreadPhones.has(u)) unreadPhones.set(u, new Set());
    unreadPhones.get(u)!.add(String(r.customer_phone));
  }
  unreadPhones.forEach((phones, u) => {
    out[u].unreadCustomers = phones.size;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The list (cached 15 s per process, dropped after every write)
// ---------------------------------------------------------------------------------------------

/** openRestore: who has an open batch to give back (from the batch files, read with the list, cached with it). */
type TeamSnapshot = { at: number; agents: AgentRow[]; stats: Record<string, AgentStats>; openRestore: Set<string> };
type CacheBox = { snap: TeamSnapshot | null; gen: number; inflight: Promise<TeamSnapshot> | null; inflightGen: number };
const CACHE_KEY = Symbol.for("megamatrix.teamAgents.cache");

function cacheBox(): CacheBox {
  const g = globalThis as unknown as Record<symbol, CacheBox | undefined>;
  return g[CACHE_KEY] || (g[CACHE_KEY] = { snap: null, gen: 0, inflight: null, inflightGen: -1 });
}

export function dropTeamCache(): void {
  const box = cacheBox();
  box.snap = null;
  box.inflight = null;
  box.gen += 1;
}

async function teamSnapshot(client: SupabaseClient): Promise<TeamSnapshot> {
  const box = cacheBox();
  if (box.snap && Date.now() - box.snap.at < CACHE_TTL_MS) return box.snap;
  if (box.inflight && box.inflightGen === box.gen) return box.inflight;
  const gen = box.gen;
  const load = (async () => {
    const agents = await loadAgents(client);
    const [stats, openRestore] = await Promise.all([statsFor(client, agents.map((a) => a.username)), openRestoreFor(agents)]);
    const snap: TeamSnapshot = { at: Date.now(), agents, stats, openRestore };
    // A write that happened while this was loading must not be hidden behind stale data.
    if (box.gen === gen) box.snap = snap;
    return snap;
  })();
  box.inflight = load;
  box.inflightGen = gen;
  try {
    return await load;
  } finally {
    if (box.inflight === load) box.inflight = null;
  }
}

function toTeamAgent(row: AgentRow, stats: AgentStats, lines: string[], actor: TeamActor, openRestore: boolean): TeamAgent {
  const { caps, special } = capsFor(actor, row);
  const agent: TeamAgent = {
    username: row.username,
    displayName: nameOf(row),
    email: row.email || null,
    team: asTeam(row.team),
    role: asRole(row.role),
    brand: asBrand(row.brand),
    region: asRegion(row.region),
    status: isActive(row) ? "active" : "paused",
    sipExtension: row.sip_extension ? String(row.sip_extension) : null,
    allowedPaths: pathsOf(row),
    lines,
    stats,
    caps,
    openRestore,
    createdAt: String(row.created_at || ""),
    updatedAt: row.updated_at || null,
  };
  if (special) agent.special = special;
  return agent;
}

/** Test and Odoo-only logins the owner does not want on this page (2026-11-20): left out of the list and its counts. */
const HIDDEN_FROM_PAGE: ReadonlySet<string> = new Set([...TEST_ACCOUNTS, ...ODOO_ONLY_ACCOUNTS, ...ARCHIVE_ONLY_ACCOUNTS]);

export async function listTeam(actor: TeamActor): Promise<TeamListResponse> {
  const client = db();
  const [snap, catalog] = await Promise.all([teamSnapshot(client), readLineCatalog()]);
  const agents = snap.agents.filter((row) => !HIDDEN_FROM_PAGE.has(row.username)).map((row) =>
    toTeamAgent(row, snap.stats[row.username] || { ...EMPTY_STATS }, agentLines(catalog, row.username), actor, snap.openRestore.has(row.username)),
  );
  const active = agents.filter((a) => a.status === "active").length;
  return {
    ok: true,
    actor: {
      username: actor.username,
      displayName: actor.displayName,
      isOwner: actor.isOwner,
      mustChangeOwnPassword: actor.mustChangeOwnPassword === true,
    },
    lines: publicLines(catalog),
    pages: TEAM_PAGES,
    agents,
    totals: {
      agents: agents.length,
      active,
      paused: agents.length - active,
      customersWithPaused: agents.filter((a) => a.status !== "active").reduce((sum, a) => sum + a.stats.owned, 0),
    },
    generatedAt: new Date(snap.at).toISOString(),
  };
}

/** One agent as the list shows it (the screen puts a write's answer in place of the list row, openRestore included). */
async function freshAgent(client: SupabaseClient, row: AgentRow, actor: TeamActor): Promise<TeamAgent> {
  const [stats, catalog, open] = await Promise.all([statsFor(client, [row.username]), readLineCatalog(), openRestoreFor([row])]);
  return toTeamAgent(row, stats[row.username] || { ...EMPTY_STATS }, agentLines(catalog, row.username), actor, open.has(row.username));
}

/** After a committed write: a failed stats read must not turn a saved change into an error. */
async function agentForResponse(client: SupabaseClient, row: AgentRow, actor: TeamActor, box: Warnings): Promise<TeamAgent> {
  try {
    return await freshAgent(client, row, actor);
  } catch (err) {
    console.warn(`[team-agents] stats for ${row.username} not read after a write: ${err instanceof Error ? err.message : String(err)}`);
    warn(box, "stats_read_failed", "اتحفظ، بس مقدرتش أقرا أرقامه دلوقتي — اعمل تحديث للصفحة", "Saved, but their numbers could not be read right now — refresh the page");
    let lines: string[] = [];
    try {
      lines = agentLines(await readLineCatalog(), row.username);
    } catch {
      lines = [];
    }
    return toTeamAgent(row, { ...EMPTY_STATS }, lines, actor, (await openRestoreFor([row])).has(row.username));
  }
}

// ---------------------------------------------------------------------------------------------
// Sessions, audit, push
// ---------------------------------------------------------------------------------------------

/** Every cookie issued before now stops working (middleware.ts, within its 60 s cache). */
async function signOutAgent(client: SupabaseClient, username: string): Promise<boolean> {
  // The Node clock, like the cookie's iat. A separate statement, so a missing column
  // (migration not applied yet) fails only this and nothing else.
  const { data, error } = await client
    .from("call_center_agents")
    .update({ sessions_valid_after: new Date().toISOString() })
    .eq("username", username)
    .select("username");
  if (error) {
    console.warn(`[team-agents] sign-out of ${username} not recorded: ${error.message}`);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** An audit failure never fails the action (it says whether it was written). Never put a password or a phone list here. */
async function audit(
  client: SupabaseClient,
  actor: TeamActor,
  action: "create" | "update" | "lines" | "suspend" | "activate" | "password",
  agent: { username: string; displayName: string },
  summaryAr: string,
  summaryEn: string,
  metadata: Record<string, unknown>,
): Promise<boolean> {
  try {
    const { error } = await client.from("admin_activity_notifications").insert({
      actor_username: actor.username,
      actor_display_name: actor.displayName,
      action_type: `agent_${action}`,
      entity_type: "agent",
      entity_label: agent.username,
      summary_ar: summaryAr,
      summary_en: summaryEn,
      metadata: { ...metadata, agent: agent.username, agentName: agent.displayName },
    });
    if (error) {
      console.warn(`[team-agents] audit (${action}) not written: ${error.message}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[team-agents] audit (${action}) threw: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** Customer previews must stop reaching a suspended person's devices. */
async function removePushRegistrations(client: SupabaseClient, username: string): Promise<number> {
  let removed = 0;
  for (const table of ["native_push_tokens", "push_subscriptions"]) {
    const { count, error } = await client.from(table).delete({ count: "exact" }).eq("username", username);
    if (error) console.warn(`[team-agents] ${table} for ${username} not removed: ${error.message}`);
    else removed += count ?? 0;
  }
  return removed;
}

/**
 * Within the middleware's 60 s cache a suspended person's open app can still register
 * its device again (the push routes are not changed by this feature). So the
 * registrations are removed once more a little later — unless the agent was activated
 * again meanwhile. In-process timer: a restart in those 65 s skips it.
 */
function schedulePushResweep(username: string): void {
  const timer = setTimeout(() => {
    void (async () => {
      const client = serviceDb();
      if (!client) return;
      try {
        const { data, error } = await client.from("call_center_agents").select("status").eq("username", username).maybeSingle();
        if (error || !data) return;
        if (lower((data as { status?: string | null }).status) === "active") return;
        const removed = await removePushRegistrations(client, username);
        if (removed) console.warn(`[team-agents] ${removed} push registration(s) of suspended ${username} came back and were removed again`);
      } catch {
        /* best effort */
      }
    })();
  }, PUSH_RESWEEP_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
}

/**
 * A push registration keeps the team of the session that made it, and support-line messages
 * (customer name + the first words) go to every registration with team birdie_support
 * (lib/whatsapp-push-alert.ts). After a team change the agent's registrations follow them —
 * no route is touched, only these rows (the desktop never registers again by itself).
 */
async function retagPushRegistrations(client: SupabaseClient, username: string, team: string): Promise<boolean> {
  let ok = true;
  for (const table of ["native_push_tokens", "push_subscriptions"]) {
    const { error } = await client.from(table).update({ team }).eq("username", username);
    if (error) {
      console.warn(`[team-agents] ${table} of ${username} not moved to ${team}: ${error.message}`);
      ok = false;
    }
  }
  return ok;
}

/**
 * An app still holding the old cookie can register again with the OLD team until the
 * sign-out reaches it (the middleware's 60 s cache), so the tags are set once more a little
 * later — only while the agent is still on that team. In-process timer: a restart skips it.
 */
function schedulePushRetag(username: string, team: string): void {
  const timer = setTimeout(() => {
    void (async () => {
      const client = serviceDb();
      if (!client) return;
      try {
        const { data, error } = await client.from("call_center_agents").select("team").eq("username", username).maybeSingle();
        if (error || !data || lower((data as { team?: string | null }).team) !== team) return;
        await retagPushRegistrations(client, username, team);
      } catch {
        /* best effort */
      }
    })();
  }, PUSH_RESWEEP_MS);
  (timer as unknown as { unref?: () => void }).unref?.();
}

// ---------------------------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------------------------

const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"; // no 0 O o 1 l I

export function generatePassword(length = 12): string {
  for (;;) {
    let out = "";
    for (let i = 0; i < length; i += 1) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
    if (/[0-9]/.test(out) && /[a-z]/.test(out) && /[A-Z]/.test(out)) return out;
  }
}

/** Unguessable, used for milliseconds and then replaced by the chosen password's hash. */
const tempSecret = () => randomBytes(24).toString("base64url");

function parseNewPassword(value: unknown): string {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) return generatePassword(12);
  if (typeof value !== "string") throw bad("invalid_password", "الباسورد لازم يكون نص", "The password must be text", { field: "password" });
  if (value !== value.trim()) {
    throw bad("invalid_password", "الباسورد مايبدأش ولا يخلصش بمسافة", "The password must not start or end with a space", { field: "password" });
  }
  if (value.length < 8) throw bad("password_too_short", "الباسورد لازم يكون 8 حروف على الأقل", "The password must be at least 8 characters", { field: "password" });
  if (Buffer.byteLength(value, "utf8") > 72) throw bad("password_too_long", "الباسورد طويل زيادة", "The password is too long", { field: "password" });
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw bad("invalid_password", "الباسورد فيه حروف مش مسموحة", "The password contains characters that are not allowed", { field: "password" });
  }
  if (value.toLowerCase() === DEFAULT_AGENT_PASSWORD.toLowerCase()) {
    throw bad("password_shared_default", "ده الباسورد العام القديم — اختار باسورد تاني", "That is the old shared default password — choose another", { field: "password" });
  }
  return value;
}

/**
 * Set a login's password the only safe way the database offers: put a random temp in the
 * plaintext column, then let change_employee_password (service role only) verify it and write
 * password_hash = crypt(new) with password = NULL — which also closes the plaintext door.
 *
 * If that does not answer "changed", the plaintext column gets back exactly what it held
 * before (read here, server-side only, never logged or returned) — but only while our temp is
 * still in it, so a change that went through with its answer lost is never undone. A
 * transport error is retried once.
 */
async function setEmployeePassword(
  client: SupabaseClient,
  username: string,
  chosen: string,
  opts: { employeeId?: number | string; tempAlreadySet?: string },
): Promise<void> {
  const failed = (detail: string) => {
    console.warn(`[team-agents] password for ${username} not set: ${detail}`);
    return new TeamError(502, "password_failed", "مقدرتش أغيّر الباسورد — جرّب تاني", "Could not set the password — try again");
  };
  let temp = opts.tempAlreadySet;
  let rowId: number | string | undefined = opts.employeeId;
  let previous: string | null = temp ?? null;
  if (!temp) {
    const pick = client.from("employees").select("id, password");
    const { data: rows, error: readErr } =
      rowId !== undefined ? await pick.eq("id", rowId).limit(2) : await pick.eq("username", username).limit(2);
    if (readErr) throw failed(readErr.message);
    const list = (rows || []) as Array<{ id: number | string; password: string | null }>;
    if (list.length === 0) throw new TeamError(404, "no_login", "مفيش حساب دخول للإيجنت ده", "This agent has no login account");
    if (list.length > 1) throw failed(`${list.length} login rows matched`);
    rowId = list[0].id;
    previous = typeof list[0].password === "string" ? list[0].password : null;
    temp = tempSecret();
    const { data, error } = await client.from("employees").update({ password: temp }).eq("id", rowId).select("id");
    if (error) throw failed(error.message);
    if (!Array.isArray(data) || data.length !== 1) throw failed("the login row did not take the temp");
  }

  let detail = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error } = await client.rpc("change_employee_password", { p_username: username, p_current: temp, p_new: chosen });
    if (error) {
      detail = error.message; // transport / PostgREST: worth one more try
      continue;
    }
    const answer = (Array.isArray(data) ? data[0] : data) as { ok?: boolean; reason?: string } | null;
    if (answer?.ok && answer.reason === "changed") return;
    detail = `reason=${answer?.reason || "none"}`; // a real answer: no retry
    break;
  }

  // Put back what the column held before — only if our temp is still there.
  let restore = client.from("employees").update({ password: previous }).eq("password", temp as string);
  restore = rowId !== undefined ? restore.eq("id", rowId) : restore.eq("username", username);
  const { data: restored, error: restoreErr } = await restore.select("id");
  if (restoreErr) throw failed(`${detail}; the previous value could not be put back (${restoreErr.message})`);
  if (Array.isArray(restored) && restored.length === 0) {
    // The temp is gone: an attempt whose answer was lost most likely went through. Confirm it
    // the way login does, instead of guessing.
    const { data: verified, error: verifyErr } = await client.rpc("verify_employee_login", { p_username: username, p_password: chosen });
    if (!verifyErr && (Array.isArray(verified) ? verified.length > 0 : Boolean(verified))) return;
    throw failed(`${detail}; the login changed in between`);
  }
  throw failed(detail);
}

// ---------------------------------------------------------------------------------------------
// Input parsing
// ---------------------------------------------------------------------------------------------

function parseUsername(value: unknown, field = "username"): string {
  const u = normalizeAgentUsername(typeof value === "string" ? value : "");
  if (!u || !USERNAME_RE.test(u)) throw bad("invalid_username", "اسم المستخدم مش صحيح", "Invalid username", { field });
  return u;
}

function parseName(value: unknown): string {
  const name = String(value ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80 || /[\u0000-\u001f\u007f<>]/.test(name)) {
    throw bad("invalid_name", "اكتب اسم صحيح (من 2 لـ 80 حرف)", "Enter a valid name (2 to 80 characters)", { field: "displayName" });
  }
  return name;
}

function parseBrand(value: unknown): PrimaryBrand | null {
  if (value === null || value === "") return null;
  const b = lower(value);
  if (b === "birdie" || b === "sanad" || b === "melsya") return b;
  throw bad("invalid_brand", "البراند مش صحيح", "Invalid brand", { field: "brand" });
}

/**
 * Role rules: "manager" is never granted from this page (manager rows are the owner's, and
 * the role is given elsewhere); "supervisor" is the owner's to give, because the inbox,
 * WhatsApp history and Cloud-number routes treat a supervisor like a manager (see-all,
 * add/delete numbers). Sending the agent's current role back unchanged is not a grant.
 */
function parseRole(value: unknown, actor: TeamActor, current?: AgentRole): AgentRole {
  const r = lower(value);
  if (r !== "agent" && r !== "supervisor" && r !== "manager") throw bad("invalid_role", "الدور مش صحيح", "Invalid role", { field: "role" });
  if (current && r === current) return r;
  if (r === "manager") {
    throw new TeamError(403, "manager_not_here", "دور المدير مش بيتدي من الصفحة دي", "The manager role is not granted from this page", { field: "role" });
  }
  if (r === "supervisor" && !actor.isOwner) {
    throw new TeamError(
      403,
      "supervisor_owner_only",
      "دور السوبرفايزر بيديه صاحب السيستم بس — بيفتح محادثات كل العملاء وأرقام الواتساب كلاود",
      "Only the system owner can make someone a supervisor — it opens every customer's chats and the Cloud WhatsApp numbers",
      { field: "role" },
    );
  }
  return r;
}

/** Create: call center, moderation or support (monitor accounts come from the owner's own tools). */
function parseCreateTeam(value: unknown): TeamKey {
  if (value === undefined || value === null || value === "") return "call_center";
  const t = lower(value);
  if (t === MONITOR_TEAM) {
    throw new TeamError(403, "monitor_not_here", "حسابات المتابعة بتتعمل من أدوات صاحب السيستم مش من هنا", "Monitor accounts are created from the owner's own tools, not here", { field: "team" });
  }
  if (t !== "call_center" && t !== "moderation" && t !== "birdie_support") throw bad("invalid_team", "الفريق مش صحيح", "Invalid team", { field: "team" });
  if (!CREATE_TEAMS.has(t)) throw bad("invalid_team", "الفريق مش صحيح", "Invalid team", { field: "team" });
  return t;
}

/** Team change: any team; into or out of campaign_monitor is the owner's. Unchanged is not a change. */
function parseTeam(value: unknown, actor: TeamActor, current: TeamKey): TeamKey {
  const t = lower(value);
  if (t !== "call_center" && t !== "moderation" && t !== "birdie_support" && t !== "campaign_monitor") {
    throw bad("invalid_team", "الفريق مش صحيح", "Invalid team", { field: "team" });
  }
  if (t === current) return t;
  if ((t === MONITOR_TEAM || current === MONITOR_TEAM) && !actor.isOwner) {
    throw new TeamError(403, "team_owner_only", "النقل من وإلى حسابات المتابعة بيعمله صاحب السيستم بس", "Only the system owner moves an account into or out of the monitor team", { field: "team" });
  }
  return t;
}

/** Catalog pages only — plus pages the agent ALREADY has (same team), so sending the current list back unchanged never fails. */
function parsePaths(value: unknown, team: TeamKey, actor: TeamActor, current: readonly string[] = []): string[] {
  if (!Array.isArray(value)) throw bad("invalid_pages", "الصفحات مش صحيحة", "Invalid pages", { field: "allowedPaths" });
  const out: string[] = [];
  for (const v of value) {
    const p = typeof v === "string" ? v.trim() : "";
    if (p && current.includes(p)) {
      if (!out.includes(p)) out.push(p);
      continue;
    }
    const page = TEAM_PAGES.find((x) => x.path === p);
    if (!page) throw bad("invalid_page", "صفحة مش من القايمة المسموحة", "A page that is not in the allowed list", { page: p.slice(0, 80), field: "allowedPaths" });
    if (!actor.isOwner && !page.teams.includes(team)) {
      throw bad("page_not_for_team", `صفحة "${page.labelAr}" مش لفريق ${TEAM_AR[team] || team}`, `"${page.labelEn}" is not a page for this team`, { field: "allowedPaths" });
    }
    if (!out.includes(p)) out.push(p);
  }
  if (!out.length) throw bad("no_pages", "اختار صفحة واحدة على الأقل", "Choose at least one page", { field: "allowedPaths" });
  return out;
}

function parseSip(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  if (!/^\d{1,10}$/.test(s)) throw bad("invalid_extension", "التحويلة لازم تكون أرقام بس", "The extension must be digits only", { field: "sipExtension" });
  return s;
}

function parseLineKeys(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw bad("invalid_lines", "الخطوط مش صحيحة", "Invalid lines", { field: "lines" });
  const out: string[] = [];
  for (const v of value) {
    const k = lower(v);
    if (!LINE_KEY_RE.test(k)) throw bad("invalid_line", "خط مش صحيح", "Invalid line", { field: "lines" });
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

function parseEmail(value: unknown, actor: TeamActor): string {
  const email = lower(value);
  if (!email || email.length > 120 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) {
    throw bad("invalid_email", "اكتب إيميل صحيح", "Enter a valid email", { field: "email" });
  }
  // The agent's email is its Odoo SSO identity, and the SSO trusts any login: a manager
  // may only use the company's own Gmail pattern. The owner may use any address.
  if (!actor.isOwner && !/^megatrust[._-]?\d+@gmail\.com$/.test(email)) {
    throw bad("email_not_company", "الإيميل لازم يكون جيميل الشركة، زي megatrust1234@gmail.com", "Use the company Gmail, e.g. megatrust1234@gmail.com", { field: "email" });
  }
  return email;
}

// ---------------------------------------------------------------------------------------------
// PBX and Odoo checks (read-only)
// ---------------------------------------------------------------------------------------------

type Presence = "exists" | "absent" | "unknown";

/** Is the extension already on the PBX? The read-only status script; never throws. */
async function pbxPresence(ext: string): Promise<Presence> {
  try {
    const status = await pbxExtensionStatus(ext);
    if (status && status.ok === true && typeof status.exists === "boolean") return status.exists ? "exists" : "absent";
    return "unknown";
  } catch {
    return "unknown";
  }
}

function pbxErrorCode(error: string | undefined): string {
  const e = String(error || "");
  if (["exists", "disabled", "no_extension", "bad_response"].includes(e)) return e;
  if (/timed?\s*out|ETIMEDOUT|SIGTERM|killed/i.test(e)) return "timeout";
  // The raw ssh error carries the command line (with the base64 secret): never pass it on.
  return "ssh_failed";
}

/** The PBX result as a sentence (the codes themselves never reach a person). */
function pbxProblem(code: string, ext: string): [string, string] {
  switch (code) {
    case "exists":
      return [`التحويلة ${ext} موجودة على السنترال من قبل`, `Extension ${ext} already exists on the PBX`];
    case "timeout":
      return [`السنترال ماردّش في الوقت على التحويلة ${ext} — اتأكد منها مع IT`, `The PBX did not answer in time for extension ${ext} — check it with IT`];
    case "disabled":
      return [`إنشاء التحويلات على السنترال مقفول دلوقتي — التحويلة ${ext} ماتعملتش`, `Creating extensions on the PBX is switched off — extension ${ext} was not created`];
    case "bad_response":
      return [`السنترال رد برد مش مفهوم على التحويلة ${ext} — اتأكد منها مع IT`, `The PBX gave an unexpected answer for extension ${ext} — check it with IT`];
    default:
      return [`ماقدرناش نوصل للسنترال — التحويلة ${ext} ماتعملتش`, `Could not reach the PBX — extension ${ext} was not created`];
  }
}

async function provision(ext: string, name: string): Promise<{ created: boolean; code?: string }> {
  if (!isPbxProvisioningEnabled()) return { created: false, code: "disabled" };
  // Exactly the legacy POST's provisioning call; the shared secret never leaves the server.
  const result = await provisionPbxExtension(ext, name, PBX_EXTENSION_SECRET);
  if (result.ok === true && result.created !== false) return { created: true };
  return { created: false, code: result.ok === true ? "exists" : pbxErrorCode(result.error) };
}

/** Does Odoo already have a user with this login? Short timeout: Odoo's API key has been gone since 11 Nov. */
async function odooLoginPresence(email: string): Promise<Presence> {
  if (!isOdooConfigured()) return "unknown";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const id = await Promise.race([
      odooUserIdByEmail(email),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("odoo_timeout")), ODOO_CHECK_TIMEOUT_MS);
      }),
    ]);
    return id ? "exists" : "absent";
  } catch {
    return "unknown";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------------------------

type EmployeeRow = {
  id: number | string;
  username: string | null;
  full_name: string | null;
  email: string | null;
  emails: unknown;
  job_title: string | null;
  department_id: number | string | null;
};

async function loadDepartments(client: SupabaseClient): Promise<Array<{ id: number; name: string }>> {
  const { data, error } = await client.from("departments").select("id, name").limit(500);
  if (error) {
    console.warn(`[team-agents] departments not readable: ${error.message}`);
    return [];
  }
  return ((data || []) as Array<{ id: number | string; name: string | null }>).map((d) => ({ id: Number(d.id), name: String(d.name || "") }));
}

/** Every address a login is known by: employees.email plus emails[].value, lowercased. */
function employeeEmails(e: EmployeeRow): string[] {
  const out = new Set<string>();
  if (e.email) out.add(lower(e.email));
  if (Array.isArray(e.emails)) {
    for (const x of e.emails) {
      const v = typeof x === "string" ? x : x && typeof x === "object" ? (x as { value?: unknown }).value : null;
      if (v) out.add(lower(v));
    }
  }
  out.delete("");
  return Array.from(out);
}

/**
 * Which existing login (if any) the new agent is. The derived m_<digits> name proves
 * nothing on its own (the HR page makes m_1234_2, onboard-sync makes m_<Odoo id>), so a
 * login is reused only when it is the same PERSON: its email or one of its emails is the
 * entered one; and only when it is a plain login of the chosen team's department (no
 * department: owner only) without a manager title — reusing hands its password over.
 */
async function resolveLogin(
  client: SupabaseClient,
  actor: TeamActor,
  p: { username: string; email: string; team: TeamKey },
): Promise<{ reuse: EmployeeRow | null; departmentId: number | null }> {
  const [employees, departments] = await Promise.all([
    pagedOrThrow<EmployeeRow>((from, to) =>
      client
        .from("employees")
        .select("id, username, full_name, email, emails, job_title, department_id")
        .order("id", { ascending: true })
        .range(from, to),
    ),
    loadDepartments(client),
  ]);
  const dept = departments.find((d) => lower(d.name) === TEAM_DEPARTMENT[p.team]) || null;
  if (!dept) console.warn(`[team-agents] department "${TEAM_DEPARTMENT[p.team]}" not found`);
  const who = (e: EmployeeRow) => String(e.full_name || e.username || `#${e.id}`).slice(0, 80);

  const byUsername = employees.filter((e) => lower(e.username) === p.username);
  if (byUsername.length > 1) {
    throw new TeamError(409, "login_ambiguous", "فيه أكتر من حساب دخول بنفس الاسم — كلّم الدعم الفني", "More than one login has this username — contact IT");
  }
  let reuse: EmployeeRow | null = null;
  if (byUsername.length === 1) {
    const emp = byUsername[0];
    if (!employeeEmails(emp).includes(p.email)) {
      throw new TeamError(
        409,
        "username_taken",
        `اسم الدخول ${p.username} متسجل لموظف تاني (${who(emp)}) بإيميل مختلف — لازم يتظبط من صفحة الموظفين الأول`,
        `The login ${p.username} belongs to another employee (${who(emp)}) with a different email — fix it on the Employees page first`,
        { field: "email" },
      );
    }
    reuse = emp;
  }
  const others = employees.filter((e) => e !== reuse && employeeEmails(e).includes(p.email));
  if (others.length) {
    throw new TeamError(
      409,
      "email_in_use",
      `الإيميل ده متسجل لموظف تاني: ${who(others[0])}`,
      `This email already belongs to another employee: ${who(others[0])}`,
      { field: "email" },
    );
  }
  if (reuse) {
    const title = lower(reuse.job_title);
    const managerTitle = title.includes("manager") || title.includes("مدير");
    const noDept = reuse.department_id === null || reuse.department_id === undefined || String(reuse.department_id) === "";
    const sameDept = !noDept && dept !== null && Number(reuse.department_id) === dept.id;
    if (managerTitle || (!noDept && !sameDept)) {
      throw new TeamError(
        403,
        "login_other_department",
        actor.isOwner
          ? "الحساب ده تبع قسم تاني أو مسماه مدير — عدّل القسم أو المسمى من صفحة الموظفين الأول"
          : "الإيميل ده تبع موظف في قسم تاني أو مدير — إضافته محتاجة صاحب السيستم",
        actor.isOwner
          ? "This login belongs to another department or carries a manager title — change it on the Employees page first"
          : "This email belongs to an employee of another department or a manager — the system owner must add them",
        { field: "email" },
      );
    }
    if (noDept && !actor.isOwner) {
      throw new TeamError(403, "login_no_department", "الحساب ده مالوش قسم — إضافته محتاجة صاحب السيستم", "This login has no department — the system owner must add them", { field: "email" });
    }
  }
  return { reuse, departmentId: dept ? dept.id : null };
}

export async function createAgent(actor: TeamActor, body: Record<string, unknown>): Promise<CreateAgentResponse> {
  const fullName = parseName(body.fullName);
  const email = parseEmail(body.email, actor);
  const username = normalizeAgentUsername(deriveUsernameFromEmail(email));
  if (!username || !USERNAME_RE.test(username)) {
    throw bad(
      "no_username",
      "مش قادر أطلّع اسم المستخدم من الإيميل ده — استخدم جيميل زي megatrust1234@gmail.com",
      "Cannot derive a username from this email — use a Gmail like megatrust1234@gmail.com",
      { field: "email" },
    );
  }
  const team = parseCreateTeam(body.team);
  const role = parseRole(body.role ?? "agent", actor);
  const brand = body.brand === undefined ? null : parseBrand(body.brand);
  const allowedPaths = body.allowedPaths === undefined || body.allowedPaths === null ? presetPaths(team, brand) : parsePaths(body.allowedPaths, team, actor);
  const sip = parseSip(body.sipExtension);
  const wantPbx = body.createPbxExtension === true;
  const password = parseNewPassword(body.password);
  const lineKeys = parseLineKeys(body.lines);

  // One create per username at a time: a double submit must not hand out a password that
  // the second request then replaces.
  return withAgentLock(`create:${username}`, () =>
    createLocked(actor, { fullName, email, username, team, role, brand, allowedPaths, sip, wantPbx, password, lineKeys }),
  );
}

async function createLocked(
  actor: TeamActor,
  p: {
    fullName: string;
    email: string;
    username: string;
    team: TeamKey;
    role: AgentRole;
    brand: PrimaryBrand | null;
    allowedPaths: string[];
    sip: string | null;
    wantPbx: boolean;
    password: string;
    lineKeys: string[];
  },
): Promise<CreateAgentResponse> {
  const { fullName, email, username, team, role, brand, allowedPaths, sip, wantPbx, password } = p;
  const box = newWarnings();
  const client = db();
  const [all, catalog] = await Promise.all([loadAgents(client), readLineCatalog()]);
  const lines = p.lineKeys.map((k) => {
    const line = catalog.find((l) => l.key === k);
    if (!line || !line.editable) throw bad("line_not_editable", "خط مش متاح للتعديل", "A line that cannot be edited here", { line: k, field: "lines" });
    return line;
  });
  if (lines.length && !LINE_TEAMS.has(team)) {
    throw bad("team_no_lines", "الفريق ده مش بيستقبل ليدز من الخطوط — الدعم بيتوزع تلقائي", "This team does not receive line leads — support is routed automatically", { field: "lines" });
  }
  // Never upsert over an existing agent: the legacy POST does, and silently re-activates suspended agents.
  if (all.some((a) => a.username === username)) {
    throw new TeamError(409, "agent_exists", `فيه إيجنت بالاسم ده بالفعل (${username})`, `An agent with this username already exists (${username})`, { field: "email" });
  }
  if (RESERVED_USERNAMES.has(username)) {
    throw new TeamError(409, "reserved_username", `اسم المستخدم ${username} محجوز`, `The username ${username} is reserved`, { field: "email" });
  }
  const sameEmail = all.find((a) => lower(a.email) === email);
  if (sameEmail) {
    throw new TeamError(409, "email_in_use", `الإيميل ده متسجل للإيجنت ${nameOf(sameEmail)} (${sameEmail.username})`, `This email already belongs to agent ${sameEmail.username}`, { field: "email" });
  }
  if (sip && all.some((a) => String(a.sip_extension || "").trim() === sip)) {
    throw new TeamError(409, "extension_in_use", `التحويلة ${sip} مع إيجنت تاني`, `Extension ${sip} belongs to another agent`, { field: "sipExtension" });
  }

  const { reuse, departmentId } = await resolveLogin(client, actor, { username, email, team });
  if (!reuse && departmentId === null) {
    warn(box, "department_not_found", `مالقيتش قسم «${TEAM_DEPARTMENT[team]}» — حساب الدخول اتعمل من غير قسم`, `Department "${TEAM_DEPARTMENT[team]}" was not found — the login has no department`);
  }

  // Odoo: the agent's email is the login the Odoo SSO opens. A new login must not take over
  // someone else's Odoo account (a reused login is the same person, by email).
  let odoo: Presence | "skipped" = "skipped";
  if (!reuse) {
    odoo = await odooLoginPresence(email);
    if (odoo === "exists" && !actor.isOwner) {
      throw new TeamError(409, "odoo_login_exists", "فيه حساب أودو بالإيميل ده لشخص تاني — إضافته محتاجة صاحب السيستم", "An Odoo account with this email already exists — the system owner must add this agent", { field: "email" });
    }
    if (odoo === "exists") {
      warn(box, "odoo_login_exists", "فيه حساب أودو بالإيميل ده من قبل — الإيجنت هيدخل عليه من صفحة أودو", "An Odoo account with this email already exists — the agent will open it from the Odoo page");
    } else if (odoo === "unknown") {
      warn(box, "odoo_unchecked", "مقدرتش أتأكد من حساب أودو بالإيميل ده (أودو مش بيرد) — اتأكد إنه مش لحد تاني", "Could not check the Odoo account for this email (Odoo is not answering) — make sure it is not someone else's");
    }
  }

  // PBX: a manager may only give an extension the PBX does not have yet (binding an existing
  // one that sits on no agent row hands its secret over, via my-sip): checked read-only first.
  // Not "could not check" either, as in PATCH: the login works as soon as its password is set,
  // long before provisioning answers, and my-sip would hand that extension's secret over meanwhile.
  if (sip && !actor.isOwner) {
    const pbxBefore = await pbxPresence(sip);
    if (pbxBefore === "exists") {
      throw new TeamError(403, "extension_on_pbx", `التحويلة ${sip} موجودة على السنترال ومش مع أي إيجنت — ربطها محتاج صاحب السيستم`, `Extension ${sip} already exists on the PBX and is on no agent — only the system owner can bind it`, { field: "sipExtension" });
    }
    if (pbxBefore !== "absent") {
      throw new TeamError(503, "pbx_unreachable", `مش قادر أتأكد من التحويلة ${sip} على السنترال دلوقتي — جرّب تاني، أو سيبها فاضية وضيفها بعدين`, `Could not check extension ${sip} on the PBX right now — try again, or leave it empty and add it later`, { field: "sipExtension" });
    }
  }

  // ---- writes ----
  let employeeRowId: number | string;
  let temp: string | undefined;
  if (reuse) {
    employeeRowId = reuse.id;
  } else {
    temp = tempSecret();
    const { data: inserted, error: insErr } = await client
      .from("employees")
      .insert({
        full_name: fullName,
        email,
        emails: [{ type: "company", value: email }],
        phones: [],
        whatsapps: [],
        username,
        department_id: departmentId,
        job_title: jobTitleFor(team, role),
        // Explicit, so the column DEFAULT (the shared plaintext) is never used.
        password: temp,
      })
      .select("id")
      .single();
    if (insErr || !inserted) {
      console.warn(`[team-agents] login for ${username} not created: ${insErr?.message || "no row"}`);
      throw new TeamError(insErr?.code === "23505" ? 409 : 502, "login_failed", "مقدرتش أعمل حساب الدخول — جرّب تاني", "Could not create the login — try again");
    }
    employeeRowId = (inserted as { id: number | string }).id;
  }

  const { data: agentRow, error: agentErr } = await client
    .from("call_center_agents")
    .insert({
      username,
      display_name: fullName,
      email,
      employee_id: String(employeeRowId),
      team,
      role,
      brand,
      region: regionForBrand(brand),
      allowed_paths: allowedPaths,
      status: "active",
      sip_extension: sip,
      products: [],
    })
    .select(AGENT_COLUMNS)
    .single();
  if (agentErr || !agentRow) {
    console.warn(`[team-agents] agent row for ${username} not created: ${agentErr?.message || "no row"}`);
    if (agentErr?.code === "23505") {
      throw new TeamError(409, "agent_exists", `فيه إيجنت بالاسم ده بالفعل (${username})`, `An agent with this username already exists (${username})`, { field: "email" });
    }
    throw new TeamError(
      502,
      "agent_failed",
      reuse ? "الإيجنت ماتسجلش ومفيش حاجة اتغيرت — جرّب تاني" : "حساب الدخول اتعمل بس الإيجنت ماتسجلش — جرّب تاني (هيستخدم نفس الحساب)",
      reuse ? "The agent was not registered and nothing changed — try again" : "The login was created but the agent was not registered — try again (it will reuse the login)",
    );
  }
  let row = normalizeRow(agentRow as Record<string, unknown>);

  // The password only now that the agent exists: a failed or doubled request never leaves a
  // login with a password nobody was shown.
  try {
    await setEmployeePassword(client, username, password, reuse ? { employeeId: employeeRowId } : { employeeId: employeeRowId, tempAlreadySet: temp });
  } catch (err) {
    dropTeamCache();
    await audit(client, actor, "create", { username, displayName: fullName }, `${actor.displayName} ضاف إيجنت جديد: ${fullName} (${username}) — من غير باسورد`, `${actor.displayName} created agent ${fullName} (${username}) — password not set`, { team, role, brand, reusedEmployee: Boolean(reuse), passwordSet: false });
    if (err instanceof TeamError && err.code === "no_login") throw err;
    throw new TeamError(
      502,
      "created_password_failed",
      `الإيجنت ${username} اتعمل بس الباسورد ماتحطش — اعمله باسورد جديد من «تغيير الباسورد»`,
      `Agent ${username} was created but the password was not set — give them a new one with "Change password"`,
      { username },
    );
  }
  // A reused login may have open sessions under its old password.
  if (reuse) await signOutAgent(client, username);

  const added: string[] = [];
  for (const line of lines) {
    const result = await writeLine(line, username, true);
    if (result.ok === true) {
      if (result.changed) added.push(line.key);
    } else {
      console.warn(`[team-agents] new agent ${username} not added to ${line.key}: ${result.error}`);
      warn(box, "line_add_failed", `مقدرتش أضيفه على خط ${line.labelAr} — ضيفه من الجدول`, `Could not add them to ${line.labelEn} — add them from the table`);
    }
  }

  let pbx: CreateAgentResponse["pbx"] = { attempted: false, created: false, extension: sip };
  if (wantPbx && sip) {
    const result = await provision(sip, fullName);
    pbx = result.created
      ? { attempted: true, created: true, extension: sip }
      : { attempted: result.code !== "disabled", created: false, extension: sip, error: result.code };
    if (!result.created) {
      const [ar, en] = pbxProblem(result.code || "ssh_failed", sip);
      // A manager's extension is kept only when the PBX confirmed it is new (it was checked
      // absent above): one that appeared there in between is not bound to this agent.
      if (!actor.isOwner && result.code === "exists") {
        const { data: cleared, error: clearErr } = await client
          .from("call_center_agents")
          .update({ sip_extension: null, updated_at: new Date().toISOString() })
          .eq("username", username)
          .eq("sip_extension", sip)
          .select(AGENT_COLUMNS);
        if (!clearErr && Array.isArray(cleared) && cleared.length === 1) {
          row = normalizeRow(cleared[0] as Record<string, unknown>);
          pbx = { ...pbx, extension: null };
          warn(box, "pbx_exists_extension_cleared", `${ar} — اتحفظ من غير تحويلة`, `${en} — saved without an extension`);
        } else {
          console.warn(`[team-agents] extension ${sip} of ${username} could not be cleared: ${clearErr?.message || "no row"}`);
          warn(box, "pbx_exists_clear_failed", `${ar} — وماقدرتش أشيلها من الإيجنت، شيلها من «تعديل الصلاحيات»`, `${en} — and it could not be taken off the agent; remove it in "Edit access"`);
        }
      } else {
        warn(box, "pbx_not_created", ar, en);
      }
    }
  }

  if (team === "moderation") {
    warn(box, "moderation_needs_odoo_user", "ليدز الموديريشن اللي بتتوزع من أودو محتاجة حساب أودو بنفس الإيميل", "Moderation leads handed out through Odoo need an Odoo user with this email");
  }

  dropTeamCache();
  await audit(
    client,
    actor,
    "create",
    { username, displayName: fullName },
    `${actor.displayName} ضاف إيجنت جديد: ${fullName} (${username}) — ${TEAM_AR[team]}، ${ROLE_AR[role]}${brand ? `، ${BRAND_AR[brand]}` : ""}`,
    `${actor.displayName} created agent ${fullName} (${username}) — ${team}, ${role}${brand ? `, ${brand}` : ""}`,
    {
      team,
      role,
      brand,
      allowedPaths,
      sipExtension: row.sip_extension,
      lines: added,
      reusedEmployee: Boolean(reuse),
      odoo,
      pbx: { attempted: pbx.attempted, created: pbx.created, error: pbx.error ?? null },
    },
  );

  const [fresh, open] = await Promise.all([readLineCatalog(), openRestoreFor([row])]);
  const agent = toTeamAgent(row, { ...EMPTY_STATS }, agentLines(fresh, username), actor, open.has(username));
  return {
    ok: true,
    agent,
    credentials: { username, password },
    pbx,
    reusedEmployee: Boolean(reuse),
    ...warningsOut(box),
  };
}

// ---------------------------------------------------------------------------------------------
// Update access
// ---------------------------------------------------------------------------------------------

/**
 * The inbox badge reads customer_owners.owner_name (and the support hand-back shows
 * previous_owner_name); nothing else keeps them in sync. Idempotent: only rows whose copy
 * differs are touched (IS DISTINCT FROM, as two filters), so sending the same name again
 * repairs whatever an earlier attempt missed.
 */
async function refreshOwnerNames(client: SupabaseClient, username: string, name: string): Promise<{ ok: boolean; rows: number }> {
  const results = await Promise.all([
    client.from("customer_owners").update({ owner_name: name }, { count: "exact" }).eq("owner_username", username).neq("owner_name", name),
    client.from("customer_owners").update({ owner_name: name }, { count: "exact" }).eq("owner_username", username).is("owner_name", null),
    client.from("customer_owners").update({ previous_owner_name: name }, { count: "exact" }).eq("previous_owner_username", username).neq("previous_owner_name", name),
    client.from("customer_owners").update({ previous_owner_name: name }, { count: "exact" }).eq("previous_owner_username", username).is("previous_owner_name", null),
  ]);
  const failed = results.find((r) => r.error);
  if (failed) console.warn(`[team-agents] owner_name refresh for ${username} incomplete: ${failed.error?.message}`);
  return { ok: !failed, rows: (results[0].count ?? 0) + (results[1].count ?? 0) };
}

export async function updateAgent(actor: TeamActor, body: Record<string, unknown>): Promise<UpdateAgentResponse> {
  const username = parseUsername(body.username);
  const client = db();
  const all = await loadAgents(client);
  const agent = findAgentOrThrow(all, username);
  requireCap(actor, agent, "access");
  const box = newWarnings();

  const patch: Record<string, unknown> = {};
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  let claimsChanged = false;

  let nameSent: string | null = null;
  if (body.displayName !== undefined) {
    nameSent = parseName(body.displayName);
    if (nameSent !== nameOf(agent)) {
      patch.display_name = nameSent;
      changes.displayName = { from: nameOf(agent), to: nameSent };
    }
  }

  const currentTeam = asTeam(agent.team);
  let team = currentTeam;
  if (body.team !== undefined && body.team !== null) {
    const next = parseTeam(body.team, actor, currentTeam);
    if (next !== currentTeam) {
      patch.team = next;
      changes.team = { from: currentTeam, to: next };
      team = next;
      claimsChanged = true;
    }
  }

  if (body.role !== undefined && body.role !== null) {
    const current = asRole(agent.role);
    const next = parseRole(body.role, actor, current);
    if (next !== current) {
      patch.role = next;
      changes.role = { from: current, to: next };
      claimsChanged = true;
    }
  }

  let brand = asBrand(agent.brand);
  if (body.brand !== undefined) {
    const next = parseBrand(body.brand);
    if (next !== brand || lower(agent.brand) !== lower(next)) {
      patch.brand = next;
      patch.region = regionForBrand(next);
      changes.brand = { from: agent.brand, to: next };
      brand = next;
      claimsChanged = true;
    }
  }

  const currentPaths = pathsOf(agent);
  if (body.allowedPaths !== undefined && body.allowedPaths !== null) {
    // After a team change only the new team's pages are accepted (current ones are no free pass).
    const next = parsePaths(body.allowedPaths, team, actor, patch.team !== undefined ? [] : currentPaths);
    if (next.join("\n") !== currentPaths.join("\n")) {
      patch.allowed_paths = next;
      changes.allowedPaths = { from: currentPaths, to: next };
      claimsChanged = true;
    }
  } else if (patch.team !== undefined) {
    const next = presetPaths(team, brand);
    patch.allowed_paths = next;
    changes.allowedPaths = { from: currentPaths, to: next };
    claimsChanged = true;
  }

  const currentSip = agent.sip_extension ? String(agent.sip_extension).trim() : null;
  let provisionSip: string | null = null;
  if (body.sipExtension !== undefined) {
    const next = parseSip(body.sipExtension);
    if (next !== currentSip) {
      if (next && all.some((a) => a.username !== username && String(a.sip_extension || "").trim() === next)) {
        throw new TeamError(409, "extension_in_use", `التحويلة ${next} مع إيجنت تاني`, `Extension ${next} belongs to another agent`, { field: "sipExtension" });
      }
      if (next) {
        const presence = await pbxPresence(next);
        if (!actor.isOwner && presence === "exists") {
          throw new TeamError(403, "extension_on_pbx", `التحويلة ${next} موجودة على السنترال ومش مع أي إيجنت — ربطها محتاج صاحب السيستم`, `Extension ${next} already exists on the PBX and is on no agent — only the system owner can bind it`, { field: "sipExtension" });
        }
        if (!actor.isOwner && presence === "unknown") {
          throw new TeamError(503, "pbx_unreachable", `مش قادر أتأكد من التحويلة ${next} على السنترال دلوقتي — جرّب تاني`, `Could not check extension ${next} on the PBX right now — try again`, { field: "sipExtension" });
        }
        if (presence === "absent") provisionSip = next;
        else if (presence === "unknown") {
          warn(box, "pbx_unchecked", `مقدرتش أتأكد من التحويلة ${next} على السنترال — اتحفظت زي ما هي`, `Could not check extension ${next} on the PBX — saved as it is`);
        }
      }
      patch.sip_extension = next;
      changes.sipExtension = { from: currentSip, to: next };
    }
  }

  if (!Object.keys(patch).length) {
    // Nothing on the row changes; the same name sent again still repairs the customers' copies.
    if (nameSent) {
      const refresh = await refreshOwnerNames(client, username, nameOf(agent));
      if (!refresh.ok) {
        warn(box, "rename_refresh_failed", "اسمه على بعض العملاء لسه القديم — احفظ تاني بنفس الاسم يكمّل", "Their old name still shows on some customers — save again with the same name to finish");
      } else if (refresh.rows) {
        dropTeamCache();
      }
    }
    return { ok: true, agent: await agentForResponse(client, agent, actor, box), signedOut: false, ...warningsOut(box) };
  }

  // D15 first (re-checked under the lock below): a team routing never picks from must not take
  // a line's last routable agent with it. The support team has no line list, but the same rule:
  // its last pickable agent does not leave it (nextSupportAgent would fall back to an account
  // nobody watches).
  const leavingLines = patch.team !== undefined && !LINE_TEAMS.has(team);
  const leavingSupport = patch.team !== undefined && isSupportSide(currentTeam) && !isSupportSide(team);
  if (leavingLines) {
    const blocked = linesOnlyRoutedBy(await readLineCatalog(), all, username);
    if (blocked.length) throw lastActiveMemberError(blocked);
  }
  if (leavingSupport && isLastSupportAgent(all, username)) throw lastSupportAgentError(all, username);
  if (leavingSupport && username === SUPPORT_DEFAULT_AGENT) {
    warn(
      box,
      "support_fallback_moved_out",
      "ده الحساب اللي حالات الدعم بتروحله لو فريق الدعم فضي — لو ده حصل هتروحله وهو مش في الدعم",
      "This is the account support cases fall back to when the support team is empty — if that happens they will reach it outside support",
    );
  }

  // Across the support wall the agent's customers would cross with them: the inbox hides
  // everything a support-team member owns from every other view (the manager's too) and shows
  // only its Birdie-line rows in the support queue. So a sales book would vanish, and support
  // cases would leave the support queue. A manager moves the customers first.
  let crossing: { owned: number; onLoan: number } | null = null;
  if (patch.team !== undefined && isSupportSide(currentTeam) !== isSupportSide(team)) {
    const [ownedMap, loanCount] = await Promise.all([countOwned(client, [username]), countLoans(client, username)]);
    const ownedCount = ownedMap[username] ?? 0;
    if (ownedCount + loanCount > 0) {
      crossing = { owned: ownedCount, onLoan: loanCount };
      const toSupport = isSupportSide(team);
      const bookAr = `معاه ${ownedCount} عميل${loanCount ? ` و${loanCount} محوّلين للدعم` : ""}`;
      const bookEn = `They have ${ownedCount} customers${loanCount ? ` and ${loanCount} on loan to support` : ""}`;
      const whyAr = toSupport
        ? "لو اتنقل للدعم هيختفوا من صناديق المبيعات وصندوق المدير، واللي على خطوط ميلسيا مش هيظهروا لحد"
        : "لو اتنقل من الدعم حالات الدعم دي هتخرج من صندوق الدعم";
      const whyEn = toSupport
        ? "moved into support, they would vanish from the sales inboxes and the manager's, and the Melsya-line ones from every view"
        : "moved out of support, these support cases would leave the support queue";
      if (!actor.isOwner) {
        throw new TeamError(
          409,
          "book_not_empty",
          `${bookAr} — ${whyAr}. انقلهم الأول (وقّفه ووزّعهم أو انقلهم لإيجنت، وفعّله من غير ما ترجّعهم)، وبعدين غيّر فريقه.`,
          `${bookEn} — ${whyEn}. Move them first (suspend and spread or move them, then activate without giving them back), then change the team.`,
          { field: "team", owned: ownedCount, onLoan: loanCount },
        );
      }
      warn(box, "book_crosses_support_wall", `${bookAr} — ${whyAr}`, `${bookEn} — ${whyEn}`);
    }
  }

  // A team routing never picks from must not stay on any list. Both guards again, under the
  // lines lock and on fresh rows, so two changes at once cannot both pass.
  const guarded = leavingLines || leavingSupport;
  const commit = async (): Promise<{ row: AgentRow; removed: string[] }> => {
    if (guarded) {
      const [fresh, catalog] = await Promise.all([loadAgents(client), leavingLines ? readLineCatalog() : Promise.resolve([] as CatalogLine[])]);
      const blocked = leavingLines ? linesOnlyRoutedBy(catalog, fresh, username) : [];
      if (blocked.length) throw lastActiveMemberError(blocked);
      if (leavingSupport && isLastSupportAgent(fresh, username)) throw lastSupportAgentError(fresh, username);
    }
    // Explicit columns only; status is never touched here.
    const { data: updated, error } = await client
      .from("call_center_agents")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("username", username)
      .select(AGENT_COLUMNS)
      .single();
    if (error || !updated) {
      console.warn(`[team-agents] update of ${username} failed: ${error?.message || "no row"}`);
      throw new TeamError(502, "update_failed", "مقدرتش أحفظ التعديل — جرّب تاني", "Could not save the change — try again");
    }
    const saved = normalizeRow(updated as Record<string, unknown>);
    const removed: string[] = [];
    if (leavingLines) {
      for (const line of await readLineCatalog()) {
        if (!line.editable || !line.members.includes(username)) continue;
        const result = await writeLine(line, username, false);
        if (result.ok === true) {
          if (result.changed) removed.push(line.key);
        } else {
          console.warn(`[team-agents] ${username} left on ${line.key} after team change: ${result.error}`);
          warn(box, "line_remove_failed", `لسه على خط ${line.labelAr} — شيله من هناك`, `Still on ${line.labelEn} — take them off there`);
        }
      }
    }
    return { row: saved, removed };
  };
  const committed = guarded ? await withAgentLock(LINES_LOCK, commit) : await commit();
  let row = committed.row;

  // The devices follow the agent to the new team (support-line alerts go by team).
  let pushRetagged: boolean | null = null;
  if (patch.team !== undefined) {
    const nextTeam = lower(row.team) || String(patch.team);
    pushRetagged = await retagPushRegistrations(client, username, nextTeam);
    if (!pushRetagged) {
      warn(
        box,
        "push_retag_failed",
        "مقدرتش أنقل إشعارات أجهزته للفريق الجديد — ممكن تفضل توصله إشعارات فريقه القديم",
        "Their devices' notifications could not be moved to the new team — they may keep getting the old team's alerts",
      );
    }
    schedulePushRetag(username, nextTeam);
  }

  let renamedRows: number | null = null;
  if (nameSent) {
    const refresh = await refreshOwnerNames(client, username, nameOf(row));
    renamedRows = refresh.rows;
    if (!refresh.ok) {
      warn(box, "rename_refresh_failed", "الاسم اتغير، بس اسمه على بعض العملاء لسه القديم — احفظ تاني بنفس الاسم يكمّل", "The name changed, but the old one still shows on some customers — save again with the same name to finish");
    }
  }

  // A new extension the PBX did not have is created there, so the softphone can register.
  let pbx: UpdateAgentResponse["pbx"];
  if (provisionSip) {
    const result = await provision(provisionSip, nameOf(row));
    pbx = result.created
      ? { attempted: true, created: true, extension: provisionSip }
      : { attempted: result.code !== "disabled", created: false, extension: provisionSip, error: result.code };
    if (!result.created) {
      const [ar, en] = pbxProblem(result.code || "ssh_failed", provisionSip);
      if (result.code === "exists" && !actor.isOwner) {
        // It appeared on the PBX in between: not this agent's to take. Put the old one back.
        const { data: reverted, error: revertErr } = await client
          .from("call_center_agents")
          .update({ sip_extension: currentSip, updated_at: new Date().toISOString() })
          .eq("username", username)
          .eq("sip_extension", provisionSip)
          .select(AGENT_COLUMNS);
        if (!revertErr && Array.isArray(reverted) && reverted.length === 1) {
          row = normalizeRow(reverted[0] as Record<string, unknown>);
          pbx = { ...pbx, extension: currentSip };
          warn(box, "pbx_exists_extension_reverted", `${ar} — رجّعت التحويلة القديمة`, `${en} — the previous extension was put back`);
        } else {
          warn(box, "pbx_exists_revert_failed", `${ar} — وماقدرتش أرجّع القديمة، راجع التحويلة`, `${en} — and the previous one could not be put back; check the extension`);
        }
      } else {
        warn(box, "pbx_not_created", `${ar} — التحويلة اتحفظت للإيجنت`, `${en} — the extension is saved on the agent`);
      }
    }
  }

  const signedOut = claimsChanged ? await signOutAgent(client, username) : false;
  dropTeamCache();
  await audit(
    client,
    actor,
    "update",
    { username, displayName: nameOf(row) },
    `${actor.displayName} عدّل صلاحيات ${nameOf(row)} (${username})${signedOut ? " — اتطلّع من الجلسات المفتوحة" : ""}`,
    `${actor.displayName} changed the access of ${nameOf(row)} (${username})${signedOut ? " — signed out of open sessions" : ""}`,
    {
      changes,
      signedOut,
      renamedRows,
      removedFromLines: committed.removed,
      pbx: pbx ? { created: pbx.created, error: pbx.error ?? null } : null,
      ...(crossing ? { crossedSupportWall: crossing } : {}),
      ...(pushRetagged !== null ? { pushRetagged } : {}),
    },
  );
  return {
    ok: true,
    agent: await agentForResponse(client, row, actor, box),
    signedOut,
    ...(pbx ? { pbx } : {}),
    ...warningsOut(box),
  };
}

// ---------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------

export async function setAgentLine(actor: TeamActor, body: Record<string, unknown>): Promise<SetLineResponse> {
  const username = parseUsername(body.username);
  const key = lower(body.line);
  if (!LINE_KEY_RE.test(key)) throw bad("invalid_line", "خط مش صحيح", "Invalid line", { field: "line" });
  if (typeof body.on !== "boolean") throw bad("invalid_on", "لازم تحدد تضيف ولا تشيل", "Say whether to add or remove", { field: "on" });
  const on = body.on;
  const client = db();

  // Serialised: two chip-offs at once must not each see the other as "still routable".
  return withAgentLock(LINES_LOCK, async () => {
    const all = await loadAgents(client);
    const agent = findAgentOrThrow(all, username);
    // Putting someone ON a line needs caps.lines. Taking them OFF is an access change: it
    // needs caps.access only, so someone a line must not carry (a support agent still on a
    // list) can be taken off. The last-routable-member guard below applies either way.
    requireCap(actor, agent, on ? "lines" : "access");

    const catalog = await readLineCatalog();
    const line = catalog.find((l) => l.key === key);
    if (!line || !line.editable) throw bad("line_not_editable", "الخط ده مش متاح للتعديل", "This line cannot be edited here", { field: "line" });
    if (!on && linesOnlyRoutedBy([line], all, username).length) throw lastActiveMemberError([line]);

    const result = await writeLine(line, username, on);
    if (result.ok === false) throw lineWriteError(line, result);
    if (result.changed) {
      dropTeamCache();
      await audit(
        client,
        actor,
        "lines",
        { username, displayName: nameOf(agent) },
        on
          ? `${actor.displayName} ضاف ${nameOf(agent)} (${username}) على خط ${line.labelAr}`
          : `${actor.displayName} شال ${nameOf(agent)} (${username}) من خط ${line.labelAr}`,
        on
          ? `${actor.displayName} put ${nameOf(agent)} (${username}) on ${line.labelEn}`
          : `${actor.displayName} took ${nameOf(agent)} (${username}) off ${line.labelEn}`,
        { line: line.key, source: line.source, on, listSize: result.list.length },
      );
    }
    return { ok: true as const, username, lines: agentLines(await readLineCatalog(), username) };
  });
}

// ---------------------------------------------------------------------------------------------
// Password
// ---------------------------------------------------------------------------------------------

export async function setAgentPassword(actor: TeamActor, body: Record<string, unknown>): Promise<SetPasswordResponse> {
  const username = parseUsername(body.username);
  const password = parseNewPassword(body.password);
  const client = db();
  const agent = findAgentOrThrow(await loadAgents(client), username);
  requireCap(actor, agent, "password");
  await setEmployeePassword(client, username, password, {});
  const signedOut = await signOutAgent(client, username);
  await audit(
    client,
    actor,
    "password",
    { username, displayName: nameOf(agent) },
    `${actor.displayName} غيّر باسورد ${nameOf(agent)} (${username})${signedOut ? " واتطلّع من كل الجلسات المفتوحة" : ""}`,
    `${actor.displayName} changed the password of ${nameOf(agent)} (${username})${signedOut ? " and signed them out everywhere" : ""}`,
    { signedOut },
  );
  return { ok: true, username, password, signedOut };
}

// ---------------------------------------------------------------------------------------------
// Suspension batches: the transfer log, the markers, and the per-batch file
// ---------------------------------------------------------------------------------------------

/**
 * When a suspension batch started, from its id `susp-<UTC yyyymmddHHMMss>-<username>` —
 * or null when the id is not EXACTLY one of this agent's (ownership_transfers.reason is free
 * text any session can write through the transfer-request route), or claims a future time.
 */
function batchTimeMs(batchId: string, username: string): number | null {
  const m = /^susp-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-(.+)$/.exec(batchId);
  if (!m || m[7] !== username) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const at = Date.UTC(y, mo - 1, d, h, mi, s);
  const back = new Date(at);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo - 1 ||
    back.getUTCDate() !== d ||
    back.getUTCHours() !== h ||
    back.getUTCMinutes() !== mi ||
    back.getUTCSeconds() !== s
  ) {
    return null;
  }
  if (at > Date.now() + 60_000) return null;
  return at;
}

/**
 * The per-batch file in .data/backups/suspend-batches: each moved customer's assigned_by from
 * BEFORE the batch (ownership_transfers has no column for it, and no new DDL is wanted), so
 * restore can put it back; each support hand-back that was re-pointed (phone -> the receiver it
 * now points at), so restore can point it back; the agent's team when the batch started;
 * whether some transfer rows may be missing; and when the batch was closed by an activation.
 * Holds customer phones: mode 0600, never logged or returned.
 */
type LedgerFile = {
  v: 1;
  batchId: string;
  username: string;
  createdAt: string;
  createdBy: string;
  mode: string;
  closedAt: string | null;
  closedBy: string | null;
  closedHow: string | null;
  logFailures: number;
  phones: Array<[string, string | null]>;
  loans?: Array<[string, string]>;
  team?: string | null;
};
type Ledger = Omit<LedgerFile, "phones" | "loans" | "team"> & {
  phones: Map<string, string | null>;
  loans: Map<string, string>;
  team: string | null;
};

const ledgerDir = () => path.join(process.cwd(), ".data", "backups", "suspend-batches");

function newLedger(batchId: string, username: string, actor: TeamActor, mode: string, nowIso: string, team: string | null): Ledger {
  return {
    v: 1,
    batchId,
    username,
    createdAt: nowIso,
    createdBy: actor.username,
    mode,
    closedAt: null,
    closedBy: null,
    closedHow: null,
    logFailures: 0,
    phones: new Map(),
    loans: new Map(),
    team,
  };
}

/** One batch file, only when it names this batch AND this agent (anything else is not one of its batches). */
async function readLedger(batchId: string, username: string): Promise<Ledger | null> {
  if (!BATCH_ID_RE.test(batchId)) return null;
  try {
    const raw = JSON.parse(await fs.readFile(path.join(ledgerDir(), `${batchId}.json`), "utf8")) as Partial<LedgerFile> | null;
    if (!raw || raw.batchId !== batchId || raw.username !== username) return null;
    const phones = new Map<string, string | null>();
    for (const pair of Array.isArray(raw.phones) ? raw.phones : []) {
      if (Array.isArray(pair) && typeof pair[0] === "string") phones.set(pair[0], typeof pair[1] === "string" ? pair[1] : null);
    }
    const loans = new Map<string, string>();
    for (const pair of Array.isArray(raw.loans) ? raw.loans : []) {
      if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string") loans.set(pair[0], lower(pair[1]));
    }
    return {
      v: 1,
      batchId,
      username: String(raw.username || ""),
      createdAt: String(raw.createdAt || ""),
      createdBy: String(raw.createdBy || ""),
      mode: String(raw.mode || ""),
      closedAt: raw.closedAt ? String(raw.closedAt) : null,
      closedBy: raw.closedBy ? String(raw.closedBy) : null,
      closedHow: raw.closedHow ? String(raw.closedHow) : null,
      logFailures: Number(raw.logFailures) > 0 ? Number(raw.logFailures) : 0,
      phones,
      loans,
      team: typeof raw.team === "string" && raw.team ? lower(raw.team) : null,
    };
  } catch {
    return null;
  }
}

/** `susp-<14 digits>-<this username>` exactly: the username escaped, so "." or "_" match only themselves. */
function batchIdPattern(username: string): RegExp {
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("^susp-\\d{14}-" + escaped + "$");
}

/** The batch ids that have a file, from one read of the folder; a missing or unreadable folder has none. */
async function batchFileIds(): Promise<string[]> {
  let names: string[];
  try {
    names = await fs.readdir(ledgerDir());
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith(".json"))
    .map((n) => n.slice(0, -".json".length))
    .filter((id) => BATCH_ID_RE.test(id));
}

/**
 * This agent's newest batch that has a VALID file: the id is exactly one of its batch ids with a
 * real, non-future stamp, and the file parses and names that batch and this agent. Batch files
 * are written only by this code, so a valid one is trusted as a source on its own — it is the
 * only trace of a batch that changed nothing an owner query can see (e.g. one that only
 * re-pointed support hand-backs). Only the newest candidates are read, until one validates.
 */
async function newestBatchFile(ids: readonly string[], username: string): Promise<{ batchId: string; at: number; ledger: Ledger } | null> {
  const pattern = batchIdPattern(username);
  const mine: Array<{ batchId: string; at: number }> = [];
  for (const id of ids) {
    if (!pattern.test(id)) continue;
    const at = batchTimeMs(id, username);
    if (at !== null) mine.push({ batchId: id, at });
  }
  mine.sort((a, b) => b.at - a.at);
  for (const c of mine) {
    const ledger = await readLedger(c.batchId, username);
    if (ledger) return { batchId: c.batchId, at: c.at, ledger };
  }
  return null;
}

/**
 * TeamAgent.openRestore, from the batch files alone (the folder is read once per list build and
 * the answer is cached with the list; no database query): the agent's newest valid batch file is
 * still OPEN (no activation closed it) and records customers or support hand-backs that
 * "activate + give back" could return — not across the support wall since, where activationPlan
 * gives nothing back. It cannot see a close recorded only in the activation's audit row, a newer
 * batch whose file was never written, or customers that changed hands since: the activate dry
 * run has the exact numbers. A missing or unreadable folder means false for everyone.
 */
async function openRestoreFor(agents: readonly AgentRow[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = await batchFileIds();
  if (!ids.length) return out;
  for (const agent of agents) {
    try {
      const file = await newestBatchFile(ids, agent.username);
      if (file && ledgerCanGiveBack(file.ledger, agent)) out.add(agent.username);
    } catch {
      /* a hint only: it never fails the list (false for this agent) */
    }
  }
  return out;
}

function ledgerCanGiveBack(ledger: Ledger, agent: AgentRow): boolean {
  if (ledger.closedAt) return false;
  if (ledger.team && isSupportSide(ledger.team) !== isSupportSide(agent.team)) return false;
  if (Array.from(ledger.phones.keys()).some((phone) => safePhone(phone))) return true;
  return Array.from(ledger.loans.entries()).some(
    ([phone, receiver]) => safePhone(phone) && USERNAME_RE.test(receiver) && receiver !== agent.username,
  );
}

/** Atomic (temp + rename). Only suspend/activate executions write it, and they run one at a time. */
async function writeLedger(ledger: Ledger): Promise<boolean> {
  if (!BATCH_ID_RE.test(ledger.batchId)) return false;
  const dir = ledgerDir();
  const file = path.join(dir, `${ledger.batchId}.json`);
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const out: LedgerFile = { ...ledger, phones: Array.from(ledger.phones.entries()), loans: Array.from(ledger.loans.entries()) };
    await fs.writeFile(tmp, JSON.stringify(out), { encoding: "utf8", mode: 0o600 });
    await fs.rename(tmp, file);
    return true;
  } catch (err) {
    await fs.unlink(tmp).catch(() => undefined);
    const code = (err as NodeJS.ErrnoException | null)?.code;
    console.warn(`[team-agents] batch file ${ledger.batchId} not written: ${code || (err instanceof Error ? err.message : String(err))}`);
    return false;
  }
}

/**
 * A new batch id `susp-<UTC yyyymmddHHMMss>-<username>`. The id has whole seconds, so a
 * second suspension of the same agent within the same second (suspend, activate, suspend)
 * would reuse a closed batch's id: an id that already has a batch file is skipped.
 */
async function newBatchId(username: string): Promise<string> {
  for (let bump = 0; bump < 10; bump += 1) {
    const id = `susp-${batchStamp(bump * 1000)}-${username}`;
    try {
      await fs.access(path.join(ledgerDir(), `${id}.json`));
    } catch {
      return id;
    }
  }
  return `susp-${batchStamp(10_000)}-${username}`;
}

type OpenBatch = { batchId: string; at: number; ledger: Ledger | null; logFailures: number };

/** Closed = an activation ended it: in the batch file, or in the activation's audit row. */
async function isBatchClosed(client: SupabaseClient, username: string, batchId: string, ledger: Ledger | null): Promise<boolean> {
  if (ledger?.closedAt) return true;
  const { data, error } = await client
    .from("admin_activity_notifications")
    .select("id")
    .eq("entity_type", "agent")
    .eq("action_type", "agent_activate")
    .eq("entity_label", username)
    .eq("metadata->>closedBatch", batchId)
    .limit(1);
  if (error) throw readFailed();
  return Array.isArray(data) && data.length > 0;
}

/** Did a run of this batch fail to write some transfer rows? Then restore may not demand one per phone. */
async function batchLogFailures(client: SupabaseClient, username: string, batchId: string, ledger: Ledger | null): Promise<number> {
  if (ledger && ledger.logFailures > 0) return ledger.logFailures;
  const { data, error } = await client
    .from("admin_activity_notifications")
    .select("metadata")
    .eq("entity_type", "agent")
    .eq("action_type", "agent_suspend")
    .eq("entity_label", username)
    .eq("metadata->>batchId", batchId)
    .limit(50);
  if (error) return 0;
  let n = 0;
  for (const r of (data || []) as Array<{ metadata?: Record<string, unknown> | null }>) {
    const v = Number(r.metadata?.logFailures || 0);
    if (Number.isFinite(v) && v > 0) n += v;
  }
  return n;
}

/**
 * The newest suspension batch of this agent that is still OPEN (not ended by an activation),
 * or null. Three sources, the newest valid batch wins (and is then checked for a close): the
 * transfer log (only approved rows this code's shape — requested_by = decided_by — with a
 * reason that is exactly one of this agent's batch ids), the batch markers left on the
 * customers (exactly `suspend:<one of its ids>`), and the batch files this code writes (the
 * name exactly one of its ids and the file naming this agent; see newestBatchFile) — the only
 * trace of a batch that moved no owned customer, e.g. one that only re-pointed hand-backs.
 */
async function lastSuspendBatch(client: SupabaseClient, username: string): Promise<OpenBatch | null> {
  const [logRes, markRes, fileIds] = await Promise.all([
    client
      .from("ownership_transfers")
      .select("reason, status, requested_by, decided_by")
      .eq("from_username", username)
      .eq("status", "approved")
      .like("reason", "susp-%")
      .order("created_at", { ascending: false })
      .limit(200),
    // "_" in a username is a LIKE wildcard: every hit is checked exactly below.
    client
      .from("customer_owners")
      .select("assigned_by")
      .like("assigned_by", `suspend:susp-%-${username}`)
      .order("assigned_by", { ascending: false })
      .limit(50),
    batchFileIds(),
  ]);
  if (logRes.error || markRes.error) throw readFailed();
  let best: { batchId: string; at: number } | null = null;
  const consider = (batchId: string) => {
    const at = batchTimeMs(batchId, username);
    if (at === null) return;
    if (!best || at > best.at) best = { batchId, at };
  };
  for (const r of (logRes.data || []) as Array<{ reason?: string | null; status?: string | null; requested_by?: string | null; decided_by?: string | null }>) {
    const by = String(r.requested_by || "");
    if (lower(r.status) !== "approved" || !by || by !== String(r.decided_by || "")) continue;
    consider(String(r.reason || ""));
  }
  for (const m of (markRes.data || []) as Array<{ assigned_by?: string | null }>) {
    const v = String(m.assigned_by || "");
    if (v.startsWith("suspend:")) consider(v.slice("suspend:".length));
  }
  const file = await newestBatchFile(fileIds, username);
  if (file) consider(file.batchId);
  const found = best as { batchId: string; at: number } | null;
  if (!found) return null;
  const ledger = file && file.batchId === found.batchId ? file.ledger : await readLedger(found.batchId, username);
  if (await isBatchClosed(client, username, found.batchId, ledger)) return null;
  return { batchId: found.batchId, at: found.at, ledger, logFailures: await batchLogFailures(client, username, found.batchId, ledger) };
}

/** What each receiver already got in this batch (still carrying its marker). */
async function movedInBatch(client: SupabaseClient, batchId: string): Promise<Map<string, { total: number; hot: number }>> {
  const rows = await pagedOrThrow<{ owner_username: string | null; hot_lead: boolean | null; customer_phone: string }>((from, to) =>
    client
      .from("customer_owners")
      .select("customer_phone, owner_username, hot_lead")
      .eq("assigned_by", `suspend:${batchId}`)
      .order("customer_phone", { ascending: true })
      .range(from, to),
  );
  const out = new Map<string, { total: number; hot: number }>();
  for (const r of rows) {
    const u = lower(r.owner_username);
    if (!u) continue;
    const cur = out.get(u) || { total: 0, hot: 0 };
    cur.total += 1;
    if (r.hot_lead) cur.hot += 1;
    out.set(u, cur);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Suspend / move customers
// ---------------------------------------------------------------------------------------------

type BookRow = {
  customer_phone: string;
  customer_name: string | null;
  hot_lead: boolean;
  updated_at: string | null;
  assigned_by: string | null;
  activity: number;
};

/** What the agent owns now (paged past 1,000), ordered by updated_at only. */
async function loadOwnedRows(client: SupabaseClient, username: string): Promise<BookRow[]> {
  const rows = await pagedOrThrow<{ customer_phone: string; customer_name: string | null; hot_lead: boolean | null; updated_at: string | null; assigned_by: string | null }>(
    (from, to) =>
      client
        .from("customer_owners")
        .select("customer_phone, customer_name, hot_lead, updated_at, assigned_by")
        .eq("owner_username", username)
        .order("customer_phone", { ascending: true })
        .range(from, to),
  );
  return rows.map((r) => ({
    customer_phone: String(r.customer_phone),
    customer_name: r.customer_name ?? null,
    hot_lead: Boolean(r.hot_lead),
    updated_at: r.updated_at ?? null,
    assigned_by: typeof r.assigned_by === "string" ? r.assigned_by : null,
    activity: Date.parse(String(r.updated_at || "")) || 0,
  }));
}

/** The agent's whole book, with each customer's latest message time. */
async function loadBook(client: SupabaseClient, username: string): Promise<BookRow[]> {
  const rows = await loadOwnedRows(client, username);
  const latest = new Map<string, number>();
  const { data: conv, error } = await selectAllPages<{ customer_phone: string; last_message_at: string | null }>((from, to) =>
    client
      .from("whatsapp_inbox_rows")
      .select("customer_phone, last_message_at")
      .eq("owner_username", username)
      .order("customer_phone", { ascending: true })
      .order("instance", { ascending: true, nullsFirst: true })
      .range(from, to),
  );
  // Ordering only: when this read fails the book is still complete, ordered by updated_at.
  if (!error) {
    for (const c of conv) {
      const t = Date.parse(String(c.last_message_at || ""));
      const phone = String(c.customer_phone);
      if (Number.isFinite(t) && t > (latest.get(phone) ?? -Infinity)) latest.set(phone, t);
    }
  }
  return rows.map((r) => ({ ...r, activity: latest.get(r.customer_phone) ?? r.activity }));
}

/** Hot leads first, then the most recent activity: dealt in this order, each receiver gets a fair mix. */
const sortBook = (rows: BookRow[]) =>
  [...rows].sort(
    (a, b) => Number(b.hot_lead) - Number(a.hot_lead) || b.activity - a.activity || a.customer_phone.localeCompare(b.customer_phone),
  );

/** Who may receive customers: active, not a manager, not a special account, on a team that works customers. */
function receiverPool(all: AgentRow[], target: AgentRow): AgentRow[] {
  return all.filter((a) => {
    const role = lower(a.role);
    return (
      a.username !== target.username &&
      isActive(a) &&
      (role === "agent" || role === "supervisor") &&
      RECEIVER_TEAMS.has(lower(a.team)) &&
      !TEST_ACCOUNTS.has(a.username) &&
      !ODOO_ONLY_ACCOUNTS.has(a.username) &&
      !ARCHIVE_ONLY_ACCOUNTS.has(a.username)
    );
  });
}

type Slot = { receiver: AgentRow; total: number; hot: number; book: number; rows: BookRow[] };

/**
 * Deal the rows (already in book order) one by one to whoever has the fewest so far — hot
 * leads by fewest hot leads — counting what each receiver already got in this batch, ties to
 * the smaller current book. For a fresh run this is exactly the round-robin over receivers
 * by book size (counts differ by at most one, hot leads shared evenly); for a re-run after a
 * partial failure it tops everyone up to an equal share of the whole batch.
 */
function dealRows(rows: BookRow[], receivers: AgentRow[], already: Map<string, { total: number; hot: number }>, books: Record<string, number>): Slot[] {
  const slots: Slot[] = receivers.map((r) => ({
    receiver: r,
    total: already.get(r.username)?.total ?? 0,
    hot: already.get(r.username)?.hot ?? 0,
    book: books[r.username] ?? 0,
    rows: [],
  }));
  if (!slots.length) return slots;
  const better = (a: Slot, b: Slot, hot: boolean) => {
    if (hot && a.hot !== b.hot) return a.hot < b.hot;
    if (a.total !== b.total) return a.total < b.total;
    if (a.book !== b.book) return a.book < b.book;
    return a.receiver.username < b.receiver.username;
  };
  for (const row of rows) {
    let pick = slots[0];
    for (const s of slots) if (better(s, pick, row.hot_lead)) pick = s;
    pick.rows.push(row);
    pick.total += 1;
    if (row.hot_lead) pick.hot += 1;
  }
  return slots;
}

function shareRows<T>(rows: readonly T[], receivers: number): T[][] {
  const buckets: T[][] = Array.from({ length: receivers }, () => []);
  rows.forEach((row, i) => buckets[i % receivers].push(row));
  return buckets;
}

/**
 * Move one chunk of customers to `to`, only rows still owned by `fromOwner` (and, for a
 * restore, still carrying `requireAssignedBy`) — so it is idempotent and is retried. After a
 * failed attempt, rows that landed with their answer lost are counted too.
 */
async function updateOwners(
  client: SupabaseClient,
  p: { phones: string[]; fromOwner: string; requireAssignedBy?: string; to: AgentRow; assignedBy: string | null; nowIso: string },
): Promise<{ ok: true; phones: string[] } | { ok: false; message: string }> {
  let lastError = "";
  let unsure = false;
  for (let attempt = 0; attempt < CHUNK_ATTEMPTS; attempt += 1) {
    if (attempt) await sleep(250 * attempt);
    let q = client
      .from("customer_owners")
      .update({ owner_username: p.to.username, owner_name: nameOf(p.to), assigned_by: p.assignedBy, updated_at: p.nowIso })
      .eq("owner_username", p.fromOwner);
    if (p.requireAssignedBy !== undefined) q = q.eq("assigned_by", p.requireAssignedBy);
    const { data, error } = await q.in("customer_phone", p.phones).select("customer_phone");
    if (error) {
      lastError = error.message;
      unsure = true;
      continue;
    }
    const moved = new Set(((data || []) as Array<{ customer_phone: string }>).map((r) => String(r.customer_phone)));
    if (unsure && moved.size < p.phones.length) {
      let check = client.from("customer_owners").select("customer_phone").in("customer_phone", p.phones).eq("owner_username", p.to.username);
      check = p.assignedBy === null ? check.is("assigned_by", null) : check.eq("assigned_by", p.assignedBy);
      const { data: landed, error: checkErr } = await check;
      if (!checkErr) for (const r of (landed || []) as Array<{ customer_phone: string }>) moved.add(String(r.customer_phone));
    }
    return { ok: true, phones: Array.from(moved) };
  }
  return { ok: false, message: lastError };
}

/** One approved ownership_transfers row per moved phone; returns how many could not be written. */
async function logTransfers(
  client: SupabaseClient,
  p: { phones: string[]; names: Map<string, string | null>; from: string; to: string; actor: string; reason: string; nowIso: string },
): Promise<number> {
  const log = p.phones.map((phone) => ({
    customer_phone: phone,
    customer_name: p.names.get(phone) ?? null,
    from_username: p.from,
    to_username: p.to,
    requested_by: p.actor,
    status: "approved",
    reason: p.reason,
    decided_by: p.actor,
    decided_at: p.nowIso,
  }));
  let { error } = await client.from("ownership_transfers").insert(log);
  if (error) ({ error } = await client.from("ownership_transfers").insert(log));
  if (error) {
    console.warn(`[team-agents] transfer log (${p.reason}) incomplete: ${error.message}`);
    return log.length;
  }
  return 0;
}

type SuspendResult = SuspendResponse;

export async function suspendAgent(actor: TeamActor, body: Record<string, unknown>): Promise<SuspendResult> {
  const username = parseUsername(body.username);
  const modeRaw = lower(body.mode);
  if (modeRaw !== "keep" && modeRaw !== "spread" && modeRaw !== "move") {
    throw bad("invalid_mode", "اختار طريقة التعامل مع العملاء", "Choose what happens to the customers", { field: "mode" });
  }
  const req = {
    username,
    mode: modeRaw as SuspendMode,
    dryRun: body.dryRun === true,
    moveOnly: body.moveOnly === true,
    recipients: body.recipients,
    target: body.target,
  };
  const client = db();
  if (req.dryRun) return suspendRun(actor, client, req);
  // One execution at a time, everything (the agents included) read after taking the lock:
  // two suspensions must never move customers onto an agent the other one is pausing.
  return withAgentLock(MOVES_LOCK, () => suspendRun(actor, client, req));
}

async function suspendRun(
  actor: TeamActor,
  client: SupabaseClient,
  req: { username: string; mode: SuspendMode; dryRun: boolean; moveOnly: boolean; recipients: unknown; target: unknown },
): Promise<SuspendResult> {
  const { username, mode, dryRun, moveOnly } = req;
  const box = newWarnings();
  const all = await loadAgents(client);
  const agent = findAgentOrThrow(all, username);
  requireCap(actor, agent, "suspend");
  const alreadyPaused = !isActive(agent);
  if (moveOnly && !alreadyPaused) {
    throw new TeamError(409, "not_paused", "الإيجنت ده لسه شغال — نقل العملاء بس للموقوفين", "This agent is still active — moving customers only is for suspended agents");
  }
  if (moveOnly && mode === "keep") throw bad("nothing_to_do", "اختار توزيع أو نقل", "Choose spread or move", { field: "mode" });

  const pool = receiverPool(all, agent);
  const targetTeam = lower(agent.team);
  const targetBrand = asBrand(agent.brand);
  const defaults = pool.filter((a) => lower(a.team) === targetTeam && (!agent.brand || lower(a.brand) === lower(agent.brand)));
  const notReceiverAr = "لازم يكون إيجنت شغال في الكول سنتر أو الموديريشن أو الدعم، مش مدير ولا حساب خاص";
  const notReceiverEn = "must be an active call-center, moderation or support agent — not a manager or a special account";

  let receivers: AgentRow[] = [];
  if (mode === "spread") {
    if (Array.isArray(req.recipients)) {
      const names = Array.from(new Set(req.recipients.map((r) => parseUsername(r, "recipients"))));
      if (!names.length) throw bad("no_recipients", "اختار إيجنت واحد على الأقل", "Choose at least one agent", { field: "recipients" });
      receivers = names.map((n) => {
        const r = pool.find((a) => a.username === n);
        if (!r) throw bad("invalid_recipient", `${n} مينفعش يستلم عملاء (${notReceiverAr})`, `${n} cannot receive customers (${notReceiverEn})`, { recipient: n, field: "recipients" });
        return r;
      });
    } else {
      receivers = defaults;
    }
  } else if (mode === "move") {
    // A review before anyone is picked just lists who could receive them.
    const noTargetYet = dryRun && (req.target === undefined || req.target === null || req.target === "");
    if (!noTargetYet) {
      const t = parseUsername(req.target, "target");
      const r = pool.find((a) => a.username === t);
      if (!r) throw bad("invalid_target", `${t} مينفعش يستلم العملاء (${notReceiverAr})`, `${t} cannot receive the customers (${notReceiverEn})`, { target: t, field: "target" });
      receivers = [r];
    }
  }

  const [ownedNow, book, loans, queueRes, catalog] = await Promise.all([
    countOwned(client, pool.map((a) => a.username)),
    loadBook(client, username),
    pagedOrThrow<{ customer_phone: string }>((from, to) =>
      client.from("customer_owners").select("customer_phone").eq("previous_owner_username", username).order("customer_phone", { ascending: true }).range(from, to),
    ),
    client.from("agent_lead_queue").select("id", { count: "exact", head: true }).eq("agent_username", username),
    readLineCatalog(),
  ]);

  // A re-run for an agent who is already paused continues their OPEN batch from the last
  // 24 h, so "activate + bring them back" later restores the whole suspension.
  let continuing: OpenBatch | null = null;
  if (mode !== "keep" && alreadyPaused) {
    const last = await lastSuspendBatch(client, username);
    if (last && Date.now() - last.at < BATCH_CONTINUE_MS) continuing = last;
  }
  const already =
    continuing && mode === "spread" && receivers.length ? await movedInBatch(client, continuing.batchId) : new Map<string, { total: number; hot: number }>();

  const movable = book.filter((r) => safePhone(r.customer_phone));
  const skipped = book.length - movable.length;
  const ordered = sortBook(movable);
  const loanRows = loans.map((l) => ({ customer_phone: String(l.customer_phone) })).filter((l) => safePhone(l.customer_phone));
  const sortedReceivers = [...receivers].sort(
    (a, b) => (ownedNow[a.username] ?? 0) - (ownedNow[b.username] ?? 0) || a.username.localeCompare(b.username),
  );
  const noReceivers = mode !== "keep" && (ordered.length > 0 || loanRows.length > 0) && !sortedReceivers.length;
  if (noReceivers && !dryRun) {
    throw new TeamError(
      409,
      "no_receivers",
      "مفيش إيجنتس شغالين في نفس الفريق والبراند يستلموا — اختار إيجنتس بنفسك أو انقلهم لإيجنت واحد",
      "No active teammates of the same team and brand can receive them — pick agents yourself or move them to one agent",
    );
  }
  const slots = mode === "keep" ? [] : dealRows(ordered, sortedReceivers, already, ownedNow);
  const loanBuckets = mode === "keep" || !sortedReceivers.length ? [] : shareRows(loanRows, sortedReceivers.length);
  const hotTotal = book.filter((r) => r.hot_lead).length;

  const perRecipient: SuspendPlanRow[] = slots.map((s) => ({
    username: s.receiver.username,
    displayName: nameOf(s.receiver),
    count: s.rows.length,
    hot: s.rows.filter((x) => x.hot_lead).length,
    currentOwned: ownedNow[s.receiver.username] ?? 0,
  }));

  if (noReceivers) {
    warn(
      box,
      mode === "move" ? "target_needed" : "receivers_needed",
      mode === "move" ? "اختار الإيجنت اللي هيستلم العملاء" : "مفيش زمايل شغالين من نفس الفريق والبراند — اختار المستلمين من القايمة",
      mode === "move" ? "Choose the agent who receives the customers" : "No active teammates of the same team and brand — pick receivers from the list",
    );
  }
  if (continuing) {
    const before = Array.from(already.values()).reduce((sum, v) => sum + v.total, 0);
    warn(
      box,
      "batch_continues",
      `ده تكملة لنقل بدأ قبل كده لنفس الإيجنت${before ? ` (اتنقل فيه ${before} عميل)` : ""} — الباقي بيكمّل بحيث كل واحد ياخد نفس العدد`,
      `This continues an earlier move for the same agent${before ? ` (${before} customers moved then)` : ""} — the rest is dealt so everyone ends up with the same number`,
    );
  }
  if (!alreadyPaused) {
    // Lines where they are the only one routing can still pick: new leads there would wait unassigned.
    const orphaned = linesOnlyRoutedBy(catalog, all, username);
    if (orphaned.length) {
      warn(
        box,
        "only_agent_on_line",
        `هو الوحيد الشغال على خط ${orphaned.map((l) => l.labelAr).join("، ")} — الليدز الجديدة هناك هتستنى من غير إيجنت لحد ما تضيف حد`,
        `They are the only active agent on ${orphaned.map((l) => l.labelEn).join(", ")} — new leads there will wait unassigned until someone is added`,
      );
    }
    // The support team's last pickable agent: new support cases then fall back to one fixed account.
    if (isLastSupportAgent(all, username)) {
      const [ar, en] = supportFallbackText(all, username, "paused");
      warn(
        box,
        "last_support_agent",
        `مفيش حد تاني شغال في الدعم — بعد الإيقاف، حالات الدعم الجديدة والتحويلات من المبيعات هتروح لـ ${ar}. فعّل أو ضيف إيجنت دعم تاني`,
        `Nobody else is active on support — after the suspension, new support cases and sales hand-offs go to ${en}. Activate or add another support agent`,
      );
    }
  }
  if (mode !== "keep") {
    const otherTeam = sortedReceivers.filter((r) => lower(r.team) !== targetTeam);
    if (otherTeam.length) {
      warn(
        box,
        "receivers_other_team",
        `فيه ${otherTeam.length} من المستلمين من فريق تاني (${otherTeam.map((r) => `${nameOf(r)} — ${TEAM_AR[lower(r.team)] || r.team}`).join("، ")})`,
        `${otherTeam.length} of the receivers are on another team: ${otherTeam.map((r) => `${r.username} (${r.team})`).join(", ")}`,
      );
    }
    // What crossing the support wall does to those customers in the inbox.
    const acrossWall = sortedReceivers.filter((r) => isSupportSide(r.team) !== isSupportSide(targetTeam));
    if (acrossWall.length) {
      warn(
        box,
        "receivers_cross_support_wall",
        isSupportSide(targetTeam)
          ? `حالات الدعم اللي هتروح لـ ${acrossWall.map(nameOf).join("، ")} هتخرج من صندوق الدعم وتبقى مع المبيعات`
          : `العملاء اللي هيروحوا للدعم (${acrossWall.map(nameOf).join("، ")}) هيختفوا من صناديق المبيعات وصندوق المدير، واللي منهم على خطوط ميلسيا مش هيظهروا لحد خالص`,
        isSupportSide(targetTeam)
          ? `Support cases going to ${acrossWall.map((r) => r.username).join(", ")} leave the support queue and stay with sales`
          : `Customers going to support (${acrossWall.map((r) => r.username).join(", ")}) vanish from the sales inboxes and the manager's; the Melsya-line ones from every view`,
      );
    }
    if (targetBrand) {
      const other = sortedReceivers.filter((r) => asBrand(r.brand) !== targetBrand);
      if (other.length) {
        warn(
          box,
          "receivers_other_brand",
          `فيه ${other.length} من المستلمين براندهم مش ${BRAND_AR[targetBrand]}: ${other.map(nameOf).join("، ")}`,
          `${other.length} of the receivers are not on ${targetBrand}: ${other.map((r) => r.username).join(", ")}`,
        );
      }
    }
  }
  if (hotTotal) {
    warn(
      box,
      mode === "keep" ? "hot_leads_stay" : mode === "move" ? "hot_leads_to_target" : "hot_leads_spread",
      mode === "keep"
        ? `معاه ${hotTotal} عميل مهم 🔥 هيفضلوا مع إيجنت موقوف`
        : mode === "move"
          ? `معاه ${hotTotal} عميل مهم 🔥 — هيروحوا كلهم للإيجنت اللي اخترته`
          : `معاه ${hotTotal} عميل مهم 🔥 — هيتوزعوا بالتساوي`,
      mode === "keep"
        ? `${hotTotal} hot leads will stay with a suspended agent`
        : mode === "move"
          ? `${hotTotal} hot leads — all go to the chosen agent`
          : `${hotTotal} hot leads — shared out evenly`,
    );
  }
  if (loanRows.length) {
    warn(
      box,
      mode === "keep" ? "loans_return_to_paused" : "loans_repointed",
      mode === "keep"
        ? `${loanRows.length} عميل محوّلين للدعم دلوقتي — لما الدعم يرجّعهم هيرجعوا له وهو موقوف`
        : `${loanRows.length} عميل محوّلين للدعم دلوقتي — لما الدعم يرجّعهم هيروحوا للإيجنتس الجداد بدل منه`,
      mode === "keep"
        ? `${loanRows.length} customers are with support now; when support hands them back they return to this suspended agent`
        : `${loanRows.length} customers are with support now; when handed back they go to the new agents instead`,
    );
  }
  if (mode === "keep") {
    warn(box, "customers_stay_unseen", "العملاء هيفضلوا باسمه ومحدش هيشوف رسايلهم الجديدة غير المدير", "The customers stay in their name and nobody but the manager will see their new messages");
  }
  const queued = queueRes.error ? 0 : queueRes.count ?? 0;
  if (queued) warn(box, "call_queue_kept", `قايمة الاتصال بتاعته (${queued} رقم) هتفضل زي ما هي`, `Their own call queue (${queued} numbers) stays as it is`);
  if (skipped) warn(box, "malformed_phones_kept", `${skipped} عميل رقمهم مش مظبوط هيفضلوا معاه`, `${skipped} customers with a malformed phone stay with them`);

  const plan: SuspendPlan = {
    username,
    displayName: nameOf(agent),
    mode,
    alreadyPaused,
    total: book.length,
    hot: hotTotal,
    onLoan: loans.length,
    perRecipient,
    eligible: [...pool]
      .sort(
        (a, b) =>
          Number(defaults.indexOf(b) >= 0) - Number(defaults.indexOf(a) >= 0) ||
          (ownedNow[a.username] ?? 0) - (ownedNow[b.username] ?? 0) ||
          a.username.localeCompare(b.username),
      )
      .map((a) => ({ username: a.username, displayName: nameOf(a), currentOwned: ownedNow[a.username] ?? 0, team: asTeam(a.team), brand: asBrand(a.brand) })),
    warningsAr: [...box.ar],
    warningsEn: [...box.en],
  };
  if (dryRun) return { ok: true as const, dryRun: true as const, plan };

  // ---- Execute. Order matters. ----
  const nowIso = new Date().toISOString();
  const runBox = newWarnings();
  let signedOut = false;
  if (!alreadyPaused) {
    // 1) Pause FIRST, so no new lead lands on them while the book moves.
    const { error } = await client
      .from("call_center_agents")
      .update({ status: "paused", updated_at: nowIso })
      .eq("username", username)
      .eq("status", "active")
      .select("username");
    if (error) {
      console.warn(`[team-agents] pause of ${username} failed: ${error.message}`);
      throw new TeamError(502, "pause_failed", "مقدرتش أوقف الحساب — ماحصلش أي تغيير", "Could not suspend the account — nothing was changed");
    }
    signedOut = await signOutAgent(client, username);
  }
  // 2) Customer previews stop reaching their devices — now, at the end, and once more later.
  let pushRemoved = await removePushRegistrations(client, username);
  const finishPush = async () => {
    pushRemoved += await removePushRegistrations(client, username);
    schedulePushResweep(username);
  };

  const summary = (moved: number, extra = "") => {
    const who = `${nameOf(agent)} (${username})`;
    const first = sortedReceivers[0];
    const whereAr = mode === "move" && first ? `${moved} عميل اتنقلوا لـ ${nameOf(first)}` : `${moved} عميل اتوزعوا على ${sortedReceivers.length} إيجنت`;
    const whereEn = mode === "move" && first ? `${moved} customers moved to ${first.username}` : `${moved} customers spread over ${sortedReceivers.length} agents`;
    if (mode === "keep") {
      return alreadyPaused
        ? { ar: `${actor.displayName} راجع حساب ${who} الموقوف — العملاء فضلوا معاه`, en: `${actor.displayName} reviewed suspended ${who} — customers kept` }
        : { ar: `${actor.displayName} وقف حساب ${who} — العملاء فضلوا معاه`, en: `${actor.displayName} suspended ${who} — customers kept` };
    }
    return alreadyPaused
      ? { ar: `${actor.displayName} نقل عملاء ${who} الموقوف — ${whereAr}${extra}`, en: `${actor.displayName} moved the customers of suspended ${who} — ${whereEn}${extra}` }
      : { ar: `${actor.displayName} وقف حساب ${who} — ${whereAr}${extra}`, en: `${actor.displayName} suspended ${who} — ${whereEn}${extra}` };
  };

  // 3) keep: stop here.
  if (mode === "keep") {
    await finishPush();
    dropTeamCache();
    const s = summary(0);
    await audit(client, actor, "suspend", { username, displayName: nameOf(agent) }, s.ar, s.en, {
      mode,
      alreadyPaused,
      total: book.length,
      hot: hotTotal,
      onLoan: loans.length,
      pushRemoved,
      signedOut,
    });
    return { ok: true as const, dryRun: false as const, batchId: "", plan, moved: 0, pushRemoved, signedOut, ...warningsOut(runBox) };
  }

  // The batch file first: each customer's assigned_by from before this batch, so restore can
  // put it back, and where each support hand-back is about to point, so restore can point it
  // back. Without it the move still runs; restore then marks them 'restore:<batch>' and leaves
  // the hand-backs with the receivers.
  const batchId = continuing ? continuing.batchId : await newBatchId(username);
  const ledger =
    continuing?.ledger ?? (await readLedger(batchId, username)) ?? newLedger(batchId, username, actor, mode, nowIso, lower(agent.team) || null);
  if (!ledger.team) ledger.team = lower(agent.team) || null;
  for (const r of movable) if (!ledger.phones.has(r.customer_phone)) ledger.phones.set(r.customer_phone, r.assigned_by);
  sortedReceivers.forEach((receiver, i) => {
    for (const l of loanBuckets[i] || []) ledger.loans.set(l.customer_phone, receiver.username);
  });
  // Only when something moves (an empty book leaves no file; late arrivals write it below).
  if ((movable.length || loanRows.length) && !(await writeLedger(ledger))) {
    warn(
      runBox,
      "batch_file_not_saved",
      "مقدرتش أحفظ نسخة من مصدر كل عميل — لو رجّعتهم بعدين هيتعلّموا «restore» بدل المصدر الأصلي، واللي محوّلين للدعم هيفضلوا راجعين للمستلمين",
      "Could not keep a copy of each customer's original source — if they are brought back later they will be tagged 'restore' instead, and hand-backs from support stay with the receivers",
    );
  }

  // 4) spread / move, in chunks that only take rows the agent still owns (re-runs continue),
  //    one chunk per receiver per round, so a failure leaves at most one chunk of skew.
  const marker = `suspend:${batchId}`;
  let moved = 0;
  let lateMoved = 0;
  let loansRepointed = 0;
  let logFailures = 0;
  const movedTo: Record<string, number> = {};

  const partial = async (what: string) => {
    ledger.logFailures += logFailures;
    await writeLedger(ledger);
    await finishPush();
    dropTeamCache();
    const s = summary(moved, " (وقف في النص)");
    await audit(client, actor, "suspend", { username, displayName: nameOf(agent) }, s.ar, s.en, {
      mode,
      batchId,
      partial: true,
      moved,
      lateMoved,
      movedTo,
      loansRepointed,
      logFailures,
      pushRemoved,
      signedOut,
    });
    return new TeamError(
      500,
      "partial",
      `اتنقل ${moved} عميل بس وحصلت مشكلة (${what}) — اضغط تاني يكمّل الباقي`,
      `Moved ${moved} customers, then a write failed (${what}) — run it again to finish the rest`,
      { batchId, moved, pushRemoved },
    );
  };

  const moveSlots = async (list: Slot[]): Promise<number> => {
    const chunked = list.map((s) => ({ receiver: s.receiver, chunks: chunkPhones(s.rows) }));
    const rounds = chunked.reduce((max, c) => Math.max(max, c.chunks.length), 0);
    let count = 0;
    for (let round = 0; round < rounds; round += 1) {
      for (const { receiver, chunks } of chunked) {
        const chunk = chunks[round];
        if (!chunk) continue;
        const res = await updateOwners(client, { phones: chunk.map((r) => r.customer_phone), fromOwner: username, to: receiver, assignedBy: marker, nowIso });
        if (res.ok === false) {
          console.warn(`[team-agents] move ${username} -> ${receiver.username} failed: ${res.message}`);
          // Part of this chunk may have moved with its answer lost, so without a transfer row:
          // the batch remembers that, and restore then accepts its markers alone.
          logFailures += chunk.length;
          throw await partial("move");
        }
        count += res.phones.length;
        moved += res.phones.length;
        movedTo[receiver.username] = (movedTo[receiver.username] || 0) + res.phones.length;
        if (!res.phones.length) continue;
        logFailures += await logTransfers(client, {
          phones: res.phones,
          names: new Map(chunk.map((r) => [r.customer_phone, r.customer_name] as const)),
          from: username,
          to: receiver.username,
          actor: actor.username,
          reason: batchId,
          nowIso,
        });
      }
    }
    return count;
  };

  await moveSlots(slots);

  // 5) Customers on loan to support: the hand-back must not land on a suspended agent.
  for (let i = 0; i < sortedReceivers.length; i += 1) {
    const receiver = sortedReceivers[i];
    for (const chunk of chunkPhones(loanBuckets[i] || [])) {
      const { data, error } = await client
        .from("customer_owners")
        .update({ previous_owner_username: receiver.username, previous_owner_name: nameOf(receiver) })
        .eq("previous_owner_username", username)
        .in("customer_phone", chunk.map((r) => r.customer_phone))
        .select("customer_phone");
      if (error) {
        console.warn(`[team-agents] loan re-point ${username} -> ${receiver.username} failed: ${error.message}`);
        throw await partial("support hand-back");
      }
      loansRepointed += (data || []).length;
    }
  }

  // 6) Customers that reached them while the book was being read (before the pause took
  //    effect) are not in the plan: sweep what they still own, dealt to the smallest totals.
  const planned = new Set(book.map((r) => r.customer_phone));
  try {
    for (let pass = 0; pass < 2; pass += 1) {
      const now = await loadOwnedRows(client, username);
      const late = sortBook(now.filter((r) => !planned.has(r.customer_phone) && safePhone(r.customer_phone)));
      if (!late.length) break;
      for (const r of late) {
        planned.add(r.customer_phone);
        if (!ledger.phones.has(r.customer_phone)) ledger.phones.set(r.customer_phone, r.assigned_by);
      }
      await writeLedger(ledger);
      if (!sortedReceivers.length) {
        warn(
          runBox,
          "late_customers_unassigned",
          `وصله ${late.length} عميل جديد وهو بيتوقف ومفيش حد يستلمهم — انقلهم من «نقل العملاء»`,
          `${late.length} new customers reached them during the suspension and nobody can receive them — move them with “Move customers”`,
        );
        break;
      }
      const running = new Map(slots.map((s) => [s.receiver.username, { total: s.total, hot: s.hot }] as const));
      const lateSlots = dealRows(late, sortedReceivers, running, ownedNow);
      for (const ls of lateSlots) {
        const main = slots.find((s) => s.receiver.username === ls.receiver.username);
        if (main) {
          main.total = ls.total;
          main.hot = ls.hot;
        }
      }
      lateMoved += await moveSlots(lateSlots);
    }
  } catch (err) {
    if (err instanceof TeamError && err.code === "partial") throw err;
    console.warn(`[team-agents] late sweep for ${username} skipped: ${err instanceof Error ? err.message : String(err)}`);
    warn(runBox, "late_sweep_failed", "مقدرتش أراجع لو وصله عملاء جداد وهو بيتنقل — افتح «نقل العملاء» تاني بعد شوية", "Could not check for customers who reached them during the move — open “Move customers” again in a while");
  }

  // 7) agent_lead_queue and the line lists stay: paused agents are skipped by routing,
  //    and activation restores routing as it was.
  await finishPush();
  if (logFailures) {
    ledger.logFailures += logFailures;
    await writeLedger(ledger);
    warn(runBox, "transfer_log_incomplete", `${logFailures} عميل اتنقلوا بس سجل النقل بتاعهم ماتكتبش`, `${logFailures} customers moved, but their transfer log was not written`);
  }
  dropTeamCache();
  const s = summary(moved);
  await audit(client, actor, "suspend", { username, displayName: nameOf(agent) }, s.ar, s.en, {
    mode,
    batchId,
    team: targetTeam,
    continued: Boolean(continuing),
    alreadyPaused,
    total: book.length,
    moved,
    lateMoved,
    movedTo,
    hot: hotTotal,
    loansRepointed,
    logFailures,
    skipped,
    pushRemoved,
    signedOut,
  });
  return {
    ok: true as const,
    dryRun: false as const,
    batchId,
    plan,
    moved,
    pushRemoved,
    signedOut,
    loansRepointed,
    ...(skipped ? { skipped } : {}),
    ...(lateMoved ? { lateMoved } : {}),
    ...(logFailures ? { logFailures } : {}),
    ...warningsOut(runBox),
  };
}

// ---------------------------------------------------------------------------------------------
// Activate (optionally bring back what the last suspension moved)
// ---------------------------------------------------------------------------------------------

type LoanBack = { customer_phone: string; receiver: string };

async function activationPlan(
  client: SupabaseClient,
  agent: AgentRow,
): Promise<{ plan: ActivatePlan; restorable: Array<{ customer_phone: string; owner: string }>; loans: LoanBack[]; last: OpenBatch | null }> {
  const plan: ActivatePlan = { username: agent.username, displayName: nameOf(agent), batchId: null, movedThen: 0, canRestore: 0, changedSince: 0 };
  const last = await lastSuspendBatch(client, agent.username);
  if (!last) return { plan, restorable: [], loans: [], last: null };
  plan.batchId = last.batchId;

  // Hand-backs from support that the suspension re-pointed and that still point at the same
  // receiver (the batch file says which receiver each one went to).
  const loanEntries = last.ledger ? Array.from(last.ledger.loans.entries()).filter(([p, r]) => safePhone(p) && USERNAME_RE.test(r) && r !== agent.username) : [];
  const pointingNow = new Map<string, string>();
  for (const chunk of chunkPhones(loanEntries.map(([customer_phone]) => ({ customer_phone })))) {
    const { data, error } = await client
      .from("customer_owners")
      .select("customer_phone, previous_owner_username")
      .in("customer_phone", chunk.map((c) => c.customer_phone));
    if (error) throw readFailed();
    for (const r of (data || []) as Array<{ customer_phone: string; previous_owner_username: string | null }>) {
      pointingNow.set(String(r.customer_phone), lower(r.previous_owner_username));
    }
  }
  let loans: LoanBack[] = loanEntries.filter(([p, r]) => pointingNow.get(p) === r).map(([customer_phone, receiver]) => ({ customer_phone, receiver }));
  plan.loansRestorable = loans.length;

  // The agent moved across the support wall since the suspension: giving the customers back
  // would carry the old book across it (see updateAgent). They stay where they are.
  const crossed = Boolean(last.ledger?.team) && isSupportSide(last.ledger?.team) !== isSupportSide(agent.team);
  if (crossed) {
    plan.restoreNoteAr = isSupportSide(agent.team)
      ? "اتنقل للدعم بعد ما اتوقف — عملاءه القدام بيفضلوا مع إيجنتس المبيعات اللي استلموهم"
      : "اتنقل من الدعم بعد ما اتوقف — حالات الدعم بتفضل مع فريق الدعم اللي استلمها";
    plan.restoreNoteEn = isSupportSide(agent.team)
      ? "They moved into support after the suspension — their old customers stay with the sales agents who received them"
      : "They moved out of support after the suspension — the support cases stay with the support agents who received them";
    loans = [];
    plan.loansRestorable = 0;
  }

  const [transfers, marked] = await Promise.all([
    pagedOrThrow<{ customer_phone: string; to_username: string | null; status: string | null; requested_by: string | null; decided_by: string | null }>((from, to) =>
      client
        .from("ownership_transfers")
        .select("customer_phone, to_username, status, requested_by, decided_by")
        .eq("reason", last.batchId)
        .eq("from_username", agent.username)
        .eq("status", "approved")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    pagedOrThrow<{ customer_phone: string; owner_username: string | null }>((from, to) =>
      client
        .from("customer_owners")
        .select("customer_phone, owner_username")
        .eq("assigned_by", `suspend:${last.batchId}`)
        .order("customer_phone", { ascending: true })
        .range(from, to),
    ),
  ]);
  const movedTo = new Map<string, string>();
  for (const t of transfers) {
    const by = String(t.requested_by || "");
    if (lower(t.status) !== "approved" || !by || by !== String(t.decided_by || "")) continue;
    movedTo.set(String(t.customer_phone), lower(t.to_username));
  }
  // Untouched since: still carrying this batch's marker, still with the agent it went to —
  // and logged as moved FROM this agent in this batch (unless that log is known to be short).
  const strict = last.logFailures === 0;
  const candidates = marked
    .map((r) => ({ customer_phone: String(r.customer_phone), owner: lower(r.owner_username) }))
    .filter((r) => r.owner && r.owner !== agent.username && USERNAME_RE.test(r.owner) && safePhone(r.customer_phone));
  const restorable = crossed
    ? []
    : candidates.filter((r) => {
        const to = movedTo.get(r.customer_phone);
        return to === r.owner || (!strict && to === undefined);
      });
  const movedPhones = new Set<string>(movedTo.keys());
  if (!strict) for (const r of candidates) movedPhones.add(r.customer_phone);
  plan.movedThen = movedPhones.size;
  plan.canRestore = restorable.length;
  plan.changedSince = Math.max(0, plan.movedThen - restorable.length);
  return { plan, restorable, loans, last };
}

export async function activateAgent(actor: TeamActor, body: Record<string, unknown>): Promise<ActivateResponse> {
  const username = parseUsername(body.username);
  const req = { username, restore: body.restore === true, dryRun: body.dryRun === true };
  const client = db();
  if (req.dryRun) return activateRun(actor, client, req);
  return withAgentLock(MOVES_LOCK, () => activateRun(actor, client, req));
}

async function activateRun(actor: TeamActor, client: SupabaseClient, req: { username: string; restore: boolean; dryRun: boolean }): Promise<ActivateResponse> {
  const { username, restore, dryRun } = req;
  const agent = findAgentOrThrow(await loadAgents(client), username);
  requireCap(actor, agent, "suspend");
  const { plan, restorable, loans, last } = await activationPlan(client, agent);
  if (dryRun) return { ok: true as const, dryRun: true as const, plan };

  const box = newWarnings();
  const nowIso = new Date().toISOString();
  const wasPaused = !isActive(agent);
  if (wasPaused) {
    const { error } = await client.from("call_center_agents").update({ status: "active", updated_at: nowIso }).eq("username", username).select("username");
    if (error) {
      console.warn(`[team-agents] activation of ${username} failed: ${error.message}`);
      throw new TeamError(502, "activate_failed", "مقدرتش أفعّل الحساب — جرّب تاني", "Could not activate the account — try again");
    }
  }

  let restored = 0;
  let loansRestored = 0;
  const batchId = plan.batchId;
  // A restore that stops part-way keeps the batch open, so sending the same request again finishes the rest.
  const stopped = async (what: string, whatEn: string): Promise<TeamError> => {
    dropTeamCache();
    await audit(
      client,
      actor,
      "activate",
      { username, displayName: nameOf(agent) },
      `${actor.displayName} فعّل ${nameOf(agent)} (${username}) — رجّع ${restored} عميل ووقف في النص`,
      `${actor.displayName} activated ${nameOf(agent)} (${username}) — restored ${restored} customers, then stopped`,
      { batchId, restored, loansRestored, partial: true },
    );
    return new TeamError(
      500,
      "partial",
      `الحساب اتفعّل ورجع ${restored} عميل بس، ووقف عند ${what} — اضغط تاني يكمّل الباقي`,
      `The account is active and ${restored} customers came back, then it stopped at ${whatEn} — run it again to finish`,
      { batchId, restored, loansRestored },
    );
  };
  if (restore && last && batchId && restorable.length) {
    const marker = `suspend:${batchId}`;
    // Each customer goes back with the assigned_by it had before the batch (the batch file),
    // or 'restore:<batch>' when that is not known.
    const groups = new Map<string, { owner: string; assignedBy: string | null; rows: Array<{ customer_phone: string }> }>();
    for (const r of restorable) {
      const known = last.ledger?.phones.has(r.customer_phone) === true;
      const assignedBy = known ? (last.ledger!.phones.get(r.customer_phone) ?? null) : `restore:${batchId}`;
      const key = `${r.owner}\u0000${assignedBy === null ? "\u0001" : assignedBy}`;
      if (!groups.has(key)) groups.set(key, { owner: r.owner, assignedBy, rows: [] });
      groups.get(key)!.rows.push({ customer_phone: r.customer_phone });
    }
    for (const g of Array.from(groups.values())) {
      for (const chunk of chunkPhones(g.rows)) {
        const res = await updateOwners(client, {
          phones: chunk.map((r) => r.customer_phone),
          fromOwner: g.owner,
          requireAssignedBy: marker,
          to: agent,
          assignedBy: g.assignedBy,
          nowIso,
        });
        if (res.ok === false) {
          console.warn(`[team-agents] restore ${g.owner} -> ${username} failed: ${res.message}`);
          throw await stopped("رجوع العملاء", "giving the customers back");
        }
        restored += res.phones.length;
        if (!res.phones.length) continue;
        const log = res.phones.map((p) => ({
          customer_phone: p,
          from_username: g.owner,
          to_username: username,
          requested_by: actor.username,
          status: "approved",
          reason: `restore:${batchId}`,
          decided_by: actor.username,
          decided_at: nowIso,
        }));
        const { error: logError } = await client.from("ownership_transfers").insert(log);
        if (logError) console.warn(`[team-agents] restore log for ${batchId} incomplete: ${logError.message}`);
      }
    }
  }

  // Customers on loan to support: their hand-back points at the agent again — only where it
  // still points at the receiver the suspension gave it to (untouched since), so a re-run is safe.
  if (restore && last && batchId && loans.length) {
    const byReceiver = new Map<string, Array<{ customer_phone: string }>>();
    for (const l of loans) {
      if (!byReceiver.has(l.receiver)) byReceiver.set(l.receiver, []);
      byReceiver.get(l.receiver)!.push({ customer_phone: l.customer_phone });
    }
    for (const [receiver, rows] of Array.from(byReceiver.entries())) {
      for (const chunk of chunkPhones(rows)) {
        const { data, error } = await client
          .from("customer_owners")
          .update({ previous_owner_username: username, previous_owner_name: nameOf(agent) })
          .eq("previous_owner_username", receiver)
          .in("customer_phone", chunk.map((r) => r.customer_phone))
          .select("customer_phone");
        if (error) {
          console.warn(`[team-agents] hand-back restore ${receiver} -> ${username} failed: ${error.message}`);
          throw await stopped("العملاء المحوّلين للدعم", "the customers on loan to support");
        }
        loansRestored += (data || []).length;
      }
    }
  }

  // Every activation ends the open batch (with or without restore): it is never offered or
  // continued again — in the batch file and in the activation's audit row.
  let ledgerClosed = false;
  if (last && batchId) {
    const ledger = last.ledger ?? newLedger(batchId, username, actor, "unknown", nowIso, lower(agent.team) || null);
    ledger.closedAt = nowIso;
    ledger.closedBy = actor.username;
    ledger.closedHow = restore ? "restore" : "activate";
    ledgerClosed = await writeLedger(ledger);
  }
  dropTeamCache();
  let audited = false;
  if (wasPaused || restored || loansRestored || last) {
    audited = await audit(
      client,
      actor,
      "activate",
      { username, displayName: nameOf(agent) },
      `${actor.displayName} فعّل ${nameOf(agent)} (${username})${restored ? ` ورجّعله ${restored} عميل` : ""}${loansRestored ? ` و${loansRestored} محوّلين للدعم` : ""}`,
      `${actor.displayName} activated ${nameOf(agent)} (${username})${restored ? ` and gave back ${restored} customers` : ""}${loansRestored ? ` and ${loansRestored} support hand-backs` : ""}`,
      {
        batchId,
        ...(last && batchId ? { closedBatch: batchId } : {}),
        wasPaused,
        restoreRequested: restore,
        restored,
        loansRestored,
        canRestore: plan.canRestore,
        loansRestorable: plan.loansRestorable ?? 0,
        movedThen: plan.movedThen,
        ...(plan.restoreNoteEn ? { restoreBlocked: "support_wall" } : {}),
      },
    );
  }
  if (last && batchId && !ledgerClosed && !audited) {
    warn(
      box,
      "batch_close_not_recorded",
      "الحساب اتفعّل، بس مقدرتش أسجّل إن الإيقاف ده خلص — ممكن يتعرض «رجّعله عملاءه» تاني لنفس الإيقاف",
      "The account is active, but the end of this suspension could not be recorded — “give back the customers” may be offered again for it",
    );
  }
  return { ok: true as const, dryRun: false as const, plan, restored, ...(loansRestored ? { loansRestored } : {}), ...warningsOut(box) };
}
