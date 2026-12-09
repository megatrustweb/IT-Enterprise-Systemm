import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { signSession, readSession, sessionCookieOptions, SESSION_COOKIE, isSessionConfigured } from "@/lib/session";
import { safeEqual } from "@/lib/safe-compare";
import { hitRateLimit, isRateLimited, clearRateLimit, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** The system owner account. Kept in env so it is not shipped in the browser bundle. */
function adminCredentials() {
  return {
    email: (process.env.ADMIN_LOGIN_EMAIL || "").trim().toLowerCase(),
    password: process.env.ADMIN_LOGIN_PASSWORD || "",
  };
}

/**
 * POST /api/auth/session  { username, password }
 * Verifies credentials SERVER-SIDE and issues the signed httpOnly session cookie.
 * This is what privacy-critical APIs (the Birdie Tech Support inbox) trust — never
 * a query parameter.
 */
export async function POST(request: NextRequest) {
  try {
    if (!isSessionConfigured()) {
      return NextResponse.json(
        { ok: false, error: "SESSION_SECRET is not configured on the server" },
        { status: 500 },
      );
    }

    // Brute-force floor. There was none: passwords could be tried as fast as the
    // network allowed, which makes any short or reused staff password a few minutes
    // of work. Counted on FAILURE only (see below), so a working user never meets it.
    const ip = clientIp(request);
    const ipGate = isRateLimited(LOGIN_IP_KEY + ip, MAX_FAILURES_PER_IP);
    if (!ipGate.allowed) return tooMany(ipGate.retryAfter);

    const body = (await request.json().catch(() => null)) as
      | { username?: string; password?: string }
      | null;

    const username = String(body?.username || "").trim();
    const password = String(body?.password || "");
    if (!username || !password) {
      return NextResponse.json({ ok: false, error: "username and password are required" }, { status: 400 });
    }

    const normalized = username.toLowerCase();
    const accountGate = isRateLimited(LOGIN_USER_KEY + normalized, MAX_FAILURES_PER_ACCOUNT);
    if (!accountGate.allowed) return tooMany(accountGate.retryAfter);

    const admin = adminCredentials();

    // 1) System owner. Constant-time compare, and an unset ADMIN_LOGIN_PASSWORD
    // authorises nobody (safeEqual refuses an empty expected value) — otherwise a
    // missing env var would let anyone who knows the admin email straight in.
    if (admin.email && normalized === admin.email && safeEqual(password, admin.password)) {
      clearRateLimit(LOGIN_IP_KEY + ip);
      clearRateLimit(LOGIN_USER_KEY + normalized);
      const token = signSession({ u: normalized, n: "MegaMatrix Admin", r: "admin" });
      return issue(request, token, { username: normalized, role: "admin", team: null });
    }

    // 2) Employee login (employees table).
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ ok: false, error: "Supabase is not configured" }, { status: 500 });
    }

    // Verify SERVER-SIDE against the bcrypt hash (with a plaintext fallback during
    // the migration). The password is never compared in the browser anymore.
    const { data: rows } = await supabase.rpc("verify_employee_login", {
      p_username: normalized,
      p_password: password,
    });
    const employee = Array.isArray(rows) && rows.length ? (rows[0] as { id: number; username: string; full_name: string; job_title: string }) : null;

    if (!employee) {
      // Count the failure against both the address and the account, then answer the
      // same way whether or not the username exists.
      hitRateLimit(LOGIN_IP_KEY + ip, MAX_FAILURES_PER_IP, FAILURE_WINDOW_MS);
      hitRateLimit(LOGIN_USER_KEY + normalized, MAX_FAILURES_PER_ACCOUNT, FAILURE_WINDOW_MS);
      return NextResponse.json({ ok: false, error: "Invalid credentials" }, { status: 401 });
    }

    // Correct credentials — forget the earlier failures so a colleague sharing the
    // office IP is not locked out by someone else's typos.
    clearRateLimit(LOGIN_IP_KEY + ip);
    clearRateLimit(LOGIN_USER_KEY + normalized);

    // 3) Enrich with the agent record (team drives inbox visibility). The extra
    // columns (allowed_paths, sip_extension, suitecrm_user_id) are returned to the
    // login page so it no longer reads call_center_agents with the public anon key.
    const { data: agent } = await supabase
      .from("call_center_agents")
      .select("team, brand, role, status, allowed_paths, sip_extension, suitecrm_user_id")
      .eq("username", normalized)
      .maybeSingle();

    // Suspended / inactive agents cannot sign in anywhere (web OR mobile app) — this
    // is what makes admin "Suspend" a real block, not just removal from lead routing.
    const agentStatus = String((agent as { status?: string } | null)?.status || "active").toLowerCase();
    if (agent && (agentStatus === "paused" || agentStatus === "inactive")) {
      return NextResponse.json(
        { ok: false, error: "account_suspended", message: "الحساب موقوف. برجاء التواصل مع الإدارة." },
        { status: 403 },
      );
    }

    const title = String(employee.job_title || "").toLowerCase();
    const role = title.includes("manager") || title.includes("مدير") ? "manager" : "employee";

    // Department name (server-side) so the login page no longer reads the
    // employees→departments embed with the public anon key.
    let departmentName: string | null = null;
    const { data: empRow } = await supabase
      .from("employees")
      .select("department_id, departments(id, name)")
      .eq("username", normalized)
      .maybeSingle();
    if (empRow) {
      const dep = Array.isArray((empRow as { departments?: unknown }).departments)
        ? (empRow as { departments: Array<{ name?: string }> }).departments[0]
        : ((empRow as { departments?: { name?: string } }).departments ?? null);
      departmentName = dep?.name ?? null;
    }

    const token = signSession({
      u: normalized,
      n: String(employee.full_name || username),
      r: role,
      t: agent?.team ? String(agent.team) : undefined,
      b: agent?.brand ? String(agent.brand) : undefined,
      ar: agent?.role ? String(agent.role) : undefined,
    });

    const agentRow = agent as {
      brand?: string | null;
      role?: string | null;
      allowed_paths?: unknown;
      sip_extension?: string | number | null;
      suitecrm_user_id?: string | number | null;
    } | null;

    return issue(request, token, {
      username: normalized,
      role,
      team: agent?.team ? String(agent.team) : null,
      employeeId: employee.id,
      fullName: String(employee.full_name || username),
      jobTitle: String(employee.job_title || ""),
      departmentName,
      allowedPaths: Array.isArray(agentRow?.allowed_paths)
        ? (agentRow!.allowed_paths as unknown[]).map((p) => String(p))
        : [],
      brand: agentRow?.brand ? String(agentRow.brand) : null,
      agentRole: agentRow?.role ? String(agentRow.role) : null,
      sipExtension: agentRow?.sip_extension ? String(agentRow.sip_extension) : null,
      suitecrmUserId: agentRow?.suitecrm_user_id ? String(agentRow.suitecrm_user_id) : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "session error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** 15 minutes, 10 tries per account, 30 per address (username spraying). */
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_ACCOUNT = 10;
const MAX_FAILURES_PER_IP = 30;
const LOGIN_USER_KEY = "login:user:";
const LOGIN_IP_KEY = "login:ip:";

function tooMany(retryAfter: number) {
  return NextResponse.json(
    {
      ok: false,
      error: "too_many_attempts",
      message: "محاولات كثيرة. برجاء المحاولة بعد قليل.",
      retryAfter,
    },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}

function issue(
  request: NextRequest,
  token: string | null,
  info: {
    username: string;
    role: string;
    team: string | null;
    employeeId?: number;
    fullName?: string;
    jobTitle?: string;
    departmentName?: string | null;
    allowedPaths?: string[];
    brand?: string | null;
    agentRole?: string | null;
    sipExtension?: string | null;
    suitecrmUserId?: string | null;
  },
) {
  if (!token) {
    return NextResponse.json({ ok: false, error: "Could not sign session" }, { status: 500 });
  }
  const secure = request.nextUrl.protocol === "https:";
  const res = NextResponse.json({ ok: true, ...info });
  res.cookies.set({ ...sessionCookieOptions(secure), value: token });
  return res;
}

/** GET — who am I, according to the server? Used by the UI to confirm the session. */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ ok: true, authenticated: false });

  // The avatar is read live rather than carried in the cookie: a picture changed
  // today should not wait for a 30-day token to expire before it is seen.
  let avatarUrl: string | null = null;
  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data } = await supabase
      .from("employees")
      .select("avatar_url")
      .eq("username", String(session.u).toLowerCase())
      .maybeSingle();
    avatarUrl = (data as { avatar_url?: string | null } | null)?.avatar_url ?? null;
  }

  return NextResponse.json({
    ok: true,
    authenticated: true,
    username: session.u,
    avatarUrl,
    displayName: session.n ?? null,
    role: session.r ?? null,
    team: session.t ?? null,
    brand: session.b ?? null,
    agentRole: session.ar ?? null,
    expiresAt: new Date(session.exp * 1000).toISOString(),
  });
}

/** DELETE — sign out. */
export async function DELETE(request: NextRequest) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    ...sessionCookieOptions(request.nextUrl.protocol === "https:"),
    name: SESSION_COOKIE,
    value: "",
    maxAge: 0,
  });
  return res;
}
