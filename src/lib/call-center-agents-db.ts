import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeAgentUsername } from "@/lib/agent-username";
import { SUPPORT_PAGE } from "@/lib/whatsapp-support";

export type AgentBrand = "sanad" | "birdie" | "melsya" | "uae";
export type AgentRegion = "egypt" | "ksa" | "uae";

/** The call-center workspace page for an agent's brand/product. */
export function callCenterPageForBrand(brand: AgentBrand | null | undefined): string {
  switch (brand) {
    case "birdie":
      return "/dashboard/call-center-ksa";
    case "melsya":
      return "/dashboard/call-center-melsya";
    case "uae":
      return "/dashboard/call-center-ksa"; // no dedicated UAE workspace yet
    case "sanad":
    default:
      return "/dashboard/call-center-egy";
  }
}
export type AgentRole = "agent" | "supervisor" | "manager";
export type AgentStatus = "active" | "paused";
/** Which department a user belongs to. Moderation sells the same products over chat
 * (no calls) using the same WhatsApp numbers, but is tracked separately.
 * birdie_support answers technical support on its own dedicated Saudi number and
 * is walled off from both — see @/lib/whatsapp-support. */
export type AgentTeam = "call_center" | "moderation" | "birdie_support";

export type CallCenterAgentRecord = {
  username: string;
  display_name: string;
  email: string | null;
  employee_id: string | null;
  region: AgentRegion | null;
  brand: AgentBrand | null;
  /** Product lines this agent handles (birdie/melsya/mismon/iboria). An agent can
   *  sell more than one; `brand` still drives region/routing. */
  products: string[];
  team: AgentTeam;
  sip_extension: string | null;
  suitecrm_user_id: string | null;
  suitecrm_aliases: string[];
  role: AgentRole;
  allowed_paths: string[];
  status: AgentStatus;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
};

const AGENT_COLUMNS =
  "username, display_name, email, employee_id, region, brand, products, team, sip_extension, suitecrm_user_id, suitecrm_aliases, role, allowed_paths, status, notes, created_at, updated_at";

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Default dashboard paths granted to a call-center agent by role + brand + team. */
export function defaultAllowedPathsForRole(
  role: AgentRole,
  brand?: AgentBrand | null,
  team?: AgentTeam | null,
): string[] {
  // Technical support is chat-only and sees ONLY its own line, so it gets the
  // support page and nothing else — notably not the shared MegaChat inbox, which
  // would put other products' conversations in front of them.
  if (team === "birdie_support") {
    return [SUPPORT_PAGE];
  }
  // Moderation is chat-only (no calling): their workspace is the Moderation page.
  if (team === "moderation") {
    if (role === "manager") {
      return ["/dashboard/moderation", "/dashboard/crm/omnichannel-inbox"];
    }
    return ["/dashboard/moderation"];
  }
  const agentPaths = [
    "/dashboard/agent-desk",
    callCenterPageForBrand(brand), // the agent's own product page (Sanad/Birdie/Melsya)
    "/dashboard/agent-crm", // their own embedded Odoo (SSO) — leads/opportunities
    "/dashboard/crm/omnichannel-inbox",
  ];
  if (role === "manager") {
    return [
      "/dashboard/call-center",
      "/dashboard/agent-desk",
      "/dashboard/crm",
      "/dashboard/crm/manage",
      "/dashboard/crm/call-center-sim",
      "/dashboard/crm/call-center-egy-users",
      "/dashboard/crm/call-center-ksa-users",
      "/dashboard/crm/omnichannel-inbox",
      "/dashboard/crm/call-center-agents",
      "/dashboard/crm/campaigns",
      "/dashboard/crm/whatsapp-numbers",
    ];
  }
  if (role === "supervisor") {
    return [...agentPaths, "/dashboard/call-center"];
  }
  return agentPaths;
}

function normalizeRecord(row: Record<string, unknown>): CallCenterAgentRecord {
  return {
    username: String(row.username || ""),
    display_name: String(row.display_name || ""),
    email: (row.email as string) ?? null,
    employee_id: (row.employee_id as string) ?? null,
    region: (row.region as AgentRegion) ?? null,
    brand: (row.brand as AgentBrand) ?? null,
    products: Array.isArray(row.products) ? (row.products as string[]) : [],
    team: (row.team as AgentTeam) ?? "call_center",
    sip_extension: (row.sip_extension as string) ?? null,
    suitecrm_user_id: (row.suitecrm_user_id as string) ?? null,
    suitecrm_aliases: Array.isArray(row.suitecrm_aliases) ? (row.suitecrm_aliases as string[]) : [],
    role: (row.role as AgentRole) ?? "agent",
    allowed_paths: Array.isArray(row.allowed_paths) ? (row.allowed_paths as string[]) : [],
    status: (row.status as AgentStatus) ?? "active",
    notes: (row.notes as string) ?? null,
    created_at: row.created_at as string | undefined,
    updated_at: row.updated_at as string | undefined,
  };
}

export async function listAgents(params?: {
  brand?: AgentBrand | null;
  team?: AgentTeam | null;
  activeOnly?: boolean;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  let query = supabase.from("call_center_agents").select(AGENT_COLUMNS).order("display_name");
  if (params?.brand) query = query.eq("brand", params.brand);
  if (params?.team) query = query.eq("team", params.team);
  if (params?.activeOnly) query = query.eq("status", "active");

  const { data, error } = await query;
  if (error) return { data: null, error };
  return { data: (data || []).map(normalizeRecord), error: null };
}

export async function getAgentByUsername(username: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  const { data, error } = await supabase
    .from("call_center_agents")
    .select(AGENT_COLUMNS)
    .eq("username", normalizeAgentUsername(username))
    .maybeSingle();

  if (error) return { data: null, error };
  return { data: data ? normalizeRecord(data) : null, error: null };
}

export type UpsertAgentInput = {
  username: string;
  display_name: string;
  email?: string | null;
  employee_id?: string | null;
  region?: AgentRegion | null;
  brand?: AgentBrand | null;
  products?: string[];
  team?: AgentTeam | null;
  sip_extension?: string | null;
  suitecrm_user_id?: string | null;
  suitecrm_aliases?: string[];
  role?: AgentRole;
  allowed_paths?: string[];
  status?: AgentStatus;
  notes?: string | null;
};

export async function upsertAgent(input: UpsertAgentInput) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  const username = normalizeAgentUsername(input.username);
  if (!username) return { data: null, error: { message: "username is required" } };

  const role: AgentRole = input.role ?? "agent";
  const row = {
    username,
    display_name: input.display_name?.trim() || username,
    email: input.email ?? null,
    employee_id: input.employee_id ?? null,
    region: input.region ?? null,
    brand: input.brand ?? null,
    products: input.products ?? [],
    team: input.team ?? "call_center",
    sip_extension: input.sip_extension?.trim() || null,
    suitecrm_user_id: input.suitecrm_user_id ?? null,
    suitecrm_aliases: input.suitecrm_aliases ?? [],
    role,
    allowed_paths:
      input.allowed_paths ?? defaultAllowedPathsForRole(role, input.brand ?? null, input.team ?? "call_center"),
    status: input.status ?? "active",
    notes: input.notes ?? null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("call_center_agents")
    .upsert(row, { onConflict: "username" })
    .select(AGENT_COLUMNS)
    .single();

  if (error) return { data: null, error };
  return { data: normalizeRecord(data), error: null };
}

/** Region backing each product line (Melsya rides on the KSA/Saudi backend). */
export const BRAND_TO_REGION: Record<AgentBrand, AgentRegion> = {
  sanad: "egypt",
  birdie: "ksa",
  melsya: "ksa",
  uae: "uae",
};

/**
 * Move an agent to a different product line. Updates brand + region and re-grants the
 * default paths for the new brand (so the agent is routed to the correct workspace —
 * which is what makes the outbound WhatsApp number and call dialing follow the line).
 * Managers keep their manager paths.
 */
export async function updateAgentBrand(username: string, brand: AgentBrand) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  const u = normalizeAgentUsername(username);
  if (!u) return { data: null, error: { message: "username is required" } };

  const { data: current } = await getAgentByUsername(u);
  const role: AgentRole = current?.role ?? "agent";

  const { data, error } = await supabase
    .from("call_center_agents")
    .update({
      brand,
      region: BRAND_TO_REGION[brand],
      allowed_paths: defaultAllowedPathsForRole(role, brand),
      updated_at: new Date().toISOString(),
    })
    .eq("username", u)
    .select(AGENT_COLUMNS)
    .single();

  if (error) return { data: null, error };
  return { data: normalizeRecord(data), error: null };
}

/** Pause or re-activate an agent (call-center manager control). */
export async function updateAgentStatus(username: string, status: AgentStatus) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  const u = normalizeAgentUsername(username);
  if (!u) return { data: null, error: { message: "username is required" } };
  if (status !== "active" && status !== "paused") {
    return { data: null, error: { message: "status must be active or paused" } };
  }

  const { data, error } = await supabase
    .from("call_center_agents")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("username", u)
    .select(AGENT_COLUMNS)
    .single();

  if (error) return { data: null, error };
  return { data: normalizeRecord(data), error: null };
}

/**
 * Admin User Management — patch an agent's access fields (permissions/role/team/
 * brand/status/name/extension). Only the provided fields are changed.
 */
export async function updateAgentAccess(
  username: string,
  fields: {
    allowed_paths?: string[];
    role?: AgentRole;
    team?: AgentTeam;
    brand?: AgentBrand | null;
    status?: AgentStatus;
    display_name?: string;
    sip_extension?: string | null;
  },
) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };
  const u = normalizeAgentUsername(username);
  if (!u) return { data: null, error: { message: "username is required" } };

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (Array.isArray(fields.allowed_paths)) patch.allowed_paths = fields.allowed_paths;
  if (fields.role) patch.role = fields.role;
  if (fields.team) patch.team = fields.team;
  if (fields.brand !== undefined) patch.brand = fields.brand;
  if (fields.status) patch.status = fields.status;
  if (typeof fields.display_name === "string") patch.display_name = fields.display_name.trim() || u;
  if (fields.sip_extension !== undefined) patch.sip_extension = fields.sip_extension?.trim() || null;

  const { data, error } = await supabase
    .from("call_center_agents")
    .update(patch)
    .eq("username", u)
    .select(AGENT_COLUMNS)
    .single();
  if (error) return { data: null, error };
  return { data: normalizeRecord(data), error: null };
}

/** Targeted update of an agent's SuiteCRM user id (used from the agents manager UI). */
export async function updateAgentSuiteCrmId(username: string, suitecrmUserId: string | null) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };

  const u = normalizeAgentUsername(username);
  if (!u) return { data: null, error: { message: "username is required" } };

  const { data, error } = await supabase
    .from("call_center_agents")
    .update({
      suitecrm_user_id: String(suitecrmUserId || "").trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq("username", u)
    .select(AGENT_COLUMNS)
    .single();

  if (error) return { data: null, error };
  return { data: normalizeRecord(data), error: null };
}
