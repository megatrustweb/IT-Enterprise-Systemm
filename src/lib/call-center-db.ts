import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const EGYPT_CALLS_TABLE = "call_center_manual_calls";
export const BIRDIE_CALLS_TABLE = "call_center_birdie_ksa_calls";

export type CallCenterLogRow = {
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

export type InsertCallCenterLogInput = {
  agent_username: string;
  agent_display_name?: string | null;
  agent_extension?: string | null;
  phone_number: string;
  routed_number: string;
  status?: string;
  disposition?: string | null;
  notes?: string | null;
  duration_seconds?: number | null;
  started_at?: string;
  ended_at?: string | null;
};

export type UpdateCallCenterLogInput = Partial<{
  status: string;
  disposition: string | null;
  notes: string | null;
  duration_seconds: number | null;
  ended_at: string | null;
}>;

const ALLOWED_CALL_STATUSES = new Set(["Dialed", "Redial", "Completed", "Inbound"]);

export function validateCallCenterStatus(status: string | undefined | null) {
  const value = String(status ?? "Dialed").trim();
  if (!ALLOWED_CALL_STATUSES.has(value)) {
    return {
      valid: false as const,
      error: "status must be one of: Dialed, Redial, Completed, Inbound",
    };
  }
  return { valid: true as const, value };
}

/** Maps UI statuses to values allowed by call_center_manual_calls_status_check. */
export function normalizeCallCenterStatus(status: string | undefined | null) {
  const validated = validateCallCenterStatus(status);
  return validated.valid ? validated.value : "Dialed";
}

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function getCallCenterTable(table: string = EGYPT_CALLS_TABLE) {
  return table === BIRDIE_CALLS_TABLE ? BIRDIE_CALLS_TABLE : EGYPT_CALLS_TABLE;
}

export async function insertCallCenterLog(
  input: InsertCallCenterLogInput,
  table: string = EGYPT_CALLS_TABLE,
) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  return supabase
    .from(getCallCenterTable(table))
    .insert({
      agent_username: input.agent_username,
      agent_display_name: input.agent_display_name ?? null,
      agent_extension: input.agent_extension ?? null,
      phone_number: input.phone_number,
      routed_number: input.routed_number,
      status: normalizeCallCenterStatus(input.status),
      disposition: input.disposition ?? null,
      notes: input.notes ?? null,
      duration_seconds: input.duration_seconds ?? null,
      started_at: input.started_at ?? new Date().toISOString(),
      ended_at: input.ended_at ?? null,
    })
    .select("*")
    .single();
}

export async function updateCallCenterLog(
  id: string,
  patch: UpdateCallCenterLogInput,
  table: string = EGYPT_CALLS_TABLE,
  // When set, the update only touches a row that BELONGS to this agent. A manager
  // leaves it undefined (may edit any row); a plain agent passes their own username
  // so they can never edit a colleague's call log by guessing its id (BOLA).
  ownerUsername?: string,
) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const normalizedPatch = { ...patch };
  if (normalizedPatch.status !== undefined) {
    normalizedPatch.status = normalizeCallCenterStatus(normalizedPatch.status);
  }

  let q = supabase.from(getCallCenterTable(table)).update(normalizedPatch).eq("id", id);
  if (ownerUsername) q = q.eq("agent_username", ownerUsername);
  // maybeSingle: an id that isn't the caller's own matches 0 rows → data null, no
  // error (the route turns that into 403), instead of .single()'s PGRST116 throw.
  return q.select("*").maybeSingle();
}

export async function listCallCenterLogs(params: {
  agentUsername: string;
  dateStart?: string;
  dateEnd?: string;
  searchDigits?: string;
  limit?: number;
  table?: string;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  let query = supabase
    .from(getCallCenterTable(params.table))
    .select("*")
    .eq("agent_username", params.agentUsername)
    .order("started_at", { ascending: false });

  if (params.searchDigits) {
    query = query.ilike("phone_number", `%${params.searchDigits}%`).limit(params.limit ?? 100);
  } else if (params.dateStart && params.dateEnd) {
    query = query
      .gte("started_at", params.dateStart)
      .lt("started_at", params.dateEnd)
      .limit(params.limit ?? 100);
  } else {
    query = query.limit(params.limit ?? 100);
  }

  return query;
}

export async function countCallCenterLogsForDay(params: {
  agentUsername: string;
  dateStart: string;
  dateEnd: string;
  table?: string;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      count: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  return supabase
    .from(getCallCenterTable(params.table))
    .select("id", { count: "exact", head: true })
    .eq("agent_username", params.agentUsername)
    .gte("started_at", params.dateStart)
    .lt("started_at", params.dateEnd);
}

export async function findLatestCallCenterLogByPhone(params: {
  agentUsername: string;
  phoneNumber: string;
  table?: string;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  return supabase
    .from(getCallCenterTable(params.table))
    .select("*")
    .eq("agent_username", params.agentUsername)
    .eq("phone_number", params.phoneNumber)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
}
