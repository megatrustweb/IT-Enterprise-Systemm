import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type ContactRow = { type?: string; value?: string };

function firstEmail(emails: unknown): string | null {
  const list = Array.isArray(emails) ? (emails as ContactRow[]) : [];
  return list.find((x) => x?.value)?.value || null;
}

/** Columns a client may set on create/update — nothing else is written. */
const WRITABLE_COLUMNS = new Set([
  "employee_code",
  "full_name",
  "job_title",
  "department_id",
  "emails",
  "phones",
  "whatsapps",
  "username",
  "access_permissions",
  "avatar_url",
]);

function pickWritable(input: Record<string, unknown> | null | undefined) {
  const out: Record<string, unknown> = {};
  if (!input) return out;
  for (const [k, v] of Object.entries(input)) {
    if (WRITABLE_COLUMNS.has(k)) out[k] = v;
  }
  return out;
}

function isCodeConflict(message: string) {
  return message.toLowerCase().includes("employee_code");
}
function isUsernameConflict(message: string) {
  const m = message.toLowerCase();
  return m.includes("username") || (m.includes("duplicate") && m.includes("unique"));
}

/**
 * GET /api/employees — server-side employee reads (service role). The browser no
 * longer touches the employees table with the public anon key. Any authenticated
 * session may read; writes go through POST below.
 *
 * resource (default "directory"):
 *   directory          → id, full_name, username, email, job_title  (pickers, support list)
 *   full               → full management rows (employees admin page)
 *   profile&id=        → one employee's full profile (profile page, shell identity)
 *   keys               → { codes:[], usernames:[] }  (uniqueness pre-check)
 *   search&q=          → name OR username ilike, limit 6  (agent onboarding typeahead)
 *   email-match&email= → exact email inside emails jsonb → one row or null
 *   legacy-tickets&employee_id= → the legacy `tickets` table (≠ it_tickets); [] if absent
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const params = req.nextUrl.searchParams;
  const resource = (params.get("resource") || "directory").trim();

  try {
    if (resource === "profile") {
      const id = params.get("id");
      if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
      const { data, error } = await supabase
        .from("employees")
        .select(
          "id, employee_code, full_name, job_title, avatar_url, emails, phones, whatsapps, department_id, username, access_permissions",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      return NextResponse.json({ ok: true, employee: data ?? null });
    }

    if (resource === "legacy-tickets") {
      const employeeId = params.get("employee_id");
      if (!employeeId) return NextResponse.json({ ok: true, tickets: [] });
      // The legacy `tickets` table is distinct from it_tickets and does not exist
      // in every environment. A missing table or a denied read degrades to an empty
      // list, matching the profile page's fallback — it is never a hard error.
      const { data, error } = await supabase
        .from("tickets")
        .select("id, created_at, title, status, employee_id")
        .eq("employee_id", employeeId)
        .order("created_at", { ascending: false });
      if (error) return NextResponse.json({ ok: true, tickets: [] });
      return NextResponse.json({ ok: true, tickets: data || [] });
    }

    if (resource === "keys") {
      const excludeRaw = params.get("exclude");
      const excludeId = excludeRaw ? Number(excludeRaw) : null;
      const { data, error } = await supabase
        .from("employees")
        .select("id, employee_code, username");
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      const codes: string[] = [];
      const usernames: string[] = [];
      for (const row of data || []) {
        if (excludeId && Number((row as { id?: number }).id) === excludeId) continue;
        const code = String((row as { employee_code?: string }).employee_code || "").trim();
        if (code) codes.push(code.toLowerCase());
        const u = String((row as { username?: string }).username || "").trim().toLowerCase();
        if (u) usernames.push(u);
      }
      return NextResponse.json({ ok: true, codes, usernames });
    }

    if (resource === "search") {
      const q = (params.get("q") || "").trim();
      if (q.length < 2) return NextResponse.json({ ok: true, employees: [] });
      // Escape PostgREST OR-filter metacharacters in the user term.
      const safe = q.replace(/[(),*]/g, " ");
      const { data, error } = await supabase
        .from("employees")
        .select("id, full_name, username, emails")
        .or(`full_name.ilike.%${safe}%,username.ilike.%${safe}%`)
        .limit(6);
      if (error) return NextResponse.json({ ok: false, error: error.message, employees: [] }, { status: 502 });
      return NextResponse.json({ ok: true, employees: data || [] });
    }

    if (resource === "email-match") {
      const email = (params.get("email") || "").trim().toLowerCase();
      if (!email) return NextResponse.json({ ok: true, employee: null });
      // The emails column is a jsonb array of { type, value }. jsonb containment
      // through PostgREST is brittle to serialize, so match in JS over the rows
      // that have any email — correctness over a micro-optimisation.
      const { data, error } = await supabase
        .from("employees")
        .select("id, full_name, username, emails")
        .not("emails", "is", null);
      if (error) return NextResponse.json({ ok: false, error: error.message, employee: null }, { status: 502 });
      const match = (data || []).find((row) => {
        const list = Array.isArray((row as { emails?: unknown }).emails)
          ? ((row as { emails: ContactRow[] }).emails)
          : [];
        return list.some((e) => String(e?.value || "").trim().toLowerCase() === email);
      });
      return NextResponse.json({ ok: true, employee: match ?? null });
    }

    if (resource === "full") {
      const { data, error } = await supabase
        .from("employees")
        .select(
          "id, employee_code, full_name, job_title, department_id, emails, phones, whatsapps, username",
        )
        .order("id", { ascending: true });
      if (error) return NextResponse.json({ ok: false, error: error.message, employees: [] }, { status: 502 });
      return NextResponse.json({ ok: true, employees: data || [] });
    }

    // default: directory
    const q = (params.get("q") || "").trim();
    let query = supabase
      .from("employees")
      .select("id, full_name, job_title, username, emails")
      .order("full_name", { ascending: true })
      .limit(2000);
    if (q) query = query.ilike("full_name", `%${q}%`);
    const { data, error } = await query;
    if (error) return NextResponse.json({ ok: false, error: error.message, employees: [] }, { status: 502 });
    const employees = (data || [])
      .map((e) => ({
        id: (e as { id: number | string }).id,
        full_name: String((e as { full_name?: string }).full_name || "").trim(),
        job_title: (e as { job_title?: string | null }).job_title ?? null,
        username: (e as { username?: string | null }).username || null,
        email: firstEmail((e as { emails?: unknown }).emails),
      }))
      .filter((e) => e.full_name);
    return NextResponse.json({ ok: true, employees, count: employees.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "read failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/employees — create / update / delete, all server-side.
 * Passwords are hashed with bcrypt in the database (set_employee_password RPC);
 * the plaintext password never lands in a column and is never read back.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  // Create / update / delete an employee — and set a password — is admin/IT (or a
  // user explicitly granted the employees page). Without this gate any signed-in
  // agent could delete staff or reset ANY account's password (set_employee_password).
  if (!(await sessionCanAccessPage(session, "/dashboard/employees"))) {
    return NextResponse.json(
      { ok: false, error: "forbidden", message: "إدارة الموظفين للأدمن/IT بس." },
      { status: 403 },
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const body = (await req.json().catch(() => null)) as {
    action?: string;
    id?: number;
    employee?: Record<string, unknown>;
    patch?: Record<string, unknown>;
    rows?: Array<Record<string, unknown>>;
    password?: string;
  } | null;

  const action = body?.action || "";

  try {
    if (action === "create") {
      const fields = pickWritable(body?.employee);
      if (!fields.full_name || !fields.department_id) {
        return NextResponse.json({ ok: false, error: "full_name and department_id are required" }, { status: 400 });
      }
      let username = String((body?.employee as { username?: string })?.username || fields.username || "").trim();
      const password = String(body?.password || "");
      let lastMessage = "";
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const { data, error } = await supabase
          .from("employees")
          .insert({ ...fields, username, password: null })
          .select("id")
          .single();
        if (!error && data) {
          const newId = (data as { id: number }).id;
          if (password) {
            const { error: pwErr } = await supabase.rpc("set_employee_password", {
              p_id: newId,
              p_password: password,
            });
            if (pwErr) return NextResponse.json({ ok: false, error: pwErr.message }, { status: 502 });
          }
          return NextResponse.json({ ok: true, id: newId, username });
        }
        lastMessage = error?.message || "insert failed";
        if (isCodeConflict(lastMessage)) {
          return NextResponse.json({ ok: false, error: lastMessage, conflict: "employee_code" }, { status: 409 });
        }
        if (isUsernameConflict(lastMessage)) {
          username = `${username}_${Math.floor(1000 + Math.random() * 9000)}`;
          continue;
        }
        return NextResponse.json({ ok: false, error: lastMessage }, { status: 502 });
      }
      return NextResponse.json({ ok: false, error: lastMessage || "could not assign a unique username" }, { status: 409 });
    }

    if (action === "bulk-create") {
      const rows = Array.isArray(body?.rows) ? body!.rows : [];
      if (!rows.length) return NextResponse.json({ ok: false, error: "no rows" }, { status: 400 });
      const toInsert = rows.map((r) => ({ ...pickWritable(r), username: String(r.username || "").trim(), password: null }));
      const { data, error } = await supabase.from("employees").insert(toInsert).select("id");
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      const ids = (data || []).map((d) => (d as { id: number }).id);
      // Hash each supplied password.
      for (let i = 0; i < ids.length; i += 1) {
        const pw = String(rows[i]?.password || "");
        if (pw) {
          await supabase.rpc("set_employee_password", { p_id: ids[i], p_password: pw });
        }
      }
      return NextResponse.json({ ok: true, count: ids.length });
    }

    if (action === "update") {
      const id = body?.id;
      if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
      const patch = pickWritable(body?.patch);
      if (Object.keys(patch).length) {
        const { error } = await supabase.from("employees").update(patch).eq("id", id);
        if (error) {
          const conflict = isCodeConflict(error.message)
            ? "employee_code"
            : isUsernameConflict(error.message)
              ? "username"
              : undefined;
          return NextResponse.json({ ok: false, error: error.message, conflict }, { status: conflict ? 409 : 502 });
        }
      }
      const password = String(body?.password || "");
      if (password) {
        const { error: pwErr } = await supabase.rpc("set_employee_password", { p_id: id, p_password: password });
        if (pwErr) return NextResponse.json({ ok: false, error: pwErr.message }, { status: 502 });
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "delete") {
      const id = body?.id;
      if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
      const { error } = await supabase.from("employees").delete().eq("id", id);
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "write failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
