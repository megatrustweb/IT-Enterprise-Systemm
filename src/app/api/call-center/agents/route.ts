import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_AGENT_PASSWORD,
  deriveUsernameFromEmail,
  normalizeAgentUsername,
} from "@/lib/agent-username";
import {
  defaultAllowedPathsForRole,
  listAgents,
  updateAgentAccess,
  updateAgentBrand,
  updateAgentStatus,
  updateAgentSuiteCrmId,
  upsertAgent,
  type AgentBrand,
  type AgentRegion,
  type AgentRole,
  type AgentTeam,
  type AgentStatus,
} from "@/lib/call-center-agents-db";
import { readSession } from "@/lib/session";
import { SUPPORT_DEPARTMENT_PATTERN } from "@/lib/whatsapp-support";
import {
  isPbxProvisioningEnabled,
  provisionPbxExtension,
  PBX_EXTENSION_SECRET,
  type PbxProvisionResult,
} from "@/lib/pbx-provision";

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

const BRAND_TO_REGION: Record<AgentBrand, AgentRegion> = {
  sanad: "egypt",
  birdie: "ksa",
  melsya: "ksa", // Melsya piggybacks on the Birdie/KSA backend for now
  uae: "uae",
};

/**
 * This route's error shape ({ ok: false, message }) plus a stable code and each
 * language on its own. `message` carries both languages because the old pages print
 * it as it is.
 */
function refuse(status: number, code: string, messageAr: string, messageEn: string) {
  return NextResponse.json(
    { ok: false, error: code, message: `${messageAr} / ${messageEn}`, messageAr, messageEn },
    { status },
  );
}

type AgentWriter = { ok: true; owner: boolean } | { ok: false; response: NextResponse };

/**
 * Who may create agents (POST) or move one to another line (the brand-only PATCH).
 *
 * Neither used to read the session, so any signed-in session — an agent, even a
 * read-only monitor — could mint a manager login, overwrite an existing agent's row
 * (demote a manager, re-activate a suspended agent) or bind any extension.
 *
 * The env owner (r === "admin") keeps the old behaviour. Anyone else must be, on
 * their LIVE call_center_agents row, active and a manager or supervisor. The row is
 * read with the service-role key on every call; the cookie's role claim is frozen at
 * sign-in for 30 days and is never trusted here.
 *
 * The moderation forwarder (app/api/moderation/agents) applies the same rule before
 * it calls POST here with the caller's cookie; keep the two in step.
 */
async function authorizeAgentWriter(request: NextRequest): Promise<AgentWriter> {
  const session = readSession(request);
  if (!session) {
    return {
      ok: false,
      response: refuse(401, "not_signed_in", "لازم تسجّل دخول الأول.", "Please sign in first."),
    };
  }
  if (session.r === "admin") return { ok: true, owner: true };

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      ok: false,
      response: refuse(500, "not_configured", "قاعدة البيانات مش متظبطة على السيرفر.", "Supabase is not configured on the server."),
    };
  }
  const { data, error } = await supabase
    .from("call_center_agents")
    .select("role, status")
    .eq("username", normalizeAgentUsername(session.u))
    .maybeSingle();
  if (error) {
    return {
      ok: false,
      response: refuse(
        502,
        "permission_check_failed",
        "تعذّر التأكد من صلاحيتك دلوقتي. حاول تاني بعد شوية.",
        "Could not check your permission right now. Please try again shortly.",
      ),
    };
  }
  const row = data as { role?: string | null; status?: string | null } | null;
  const role = String(row?.role || "").toLowerCase();
  const status = String(row?.status || "").toLowerCase();
  if (!row || status !== "active" || (role !== "manager" && role !== "supervisor")) {
    return {
      ok: false,
      response: refuse(
        403,
        "not_allowed",
        "الصلاحية دي للمدير أو المشرف بحساب مفعّل بس.",
        "Only an active manager or supervisor can do this.",
      ),
    };
  }
  return { ok: true, owner: false };
}

/** GET /api/call-center/agents — list agents (optionally ?brand= & ?activeOnly=1). */
export async function GET(request: NextRequest) {
  try {
    const brand = request.nextUrl.searchParams.get("brand") as AgentBrand | null;
    const team = request.nextUrl.searchParams.get("team") as AgentTeam | null;
    const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "1";
    const { data, error } = await listAgents({ brand: brand || null, team: team || null, activeOnly });
    if (error) {
      return NextResponse.json({ ok: false, message: error.message, agents: [] }, { status: 502 });
    }
    return NextResponse.json({ ok: true, agents: data, count: data?.length ?? 0 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ ok: false, message, agents: [] }, { status: 500 });
  }
}

/** PATCH /api/call-center/agents — update an existing agent's SuiteCRM user id. */
export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      username?: string;
      suitecrm_user_id?: string | null;
      brand?: AgentBrand;
      // Admin User-Management fields (admin-only):
      status?: AgentStatus;
      allowed_paths?: string[];
      role?: AgentRole;
      team?: AgentTeam;
      display_name?: string;
      sip_extension?: string | null;
      password?: string;
    };
    const username = normalizeAgentUsername(body.username || "");
    if (!username) {
      return NextResponse.json({ ok: false, message: "username is required" }, { status: 400 });
    }

    // Admin User-Management: changing access (status/permissions/role/team/name/ext)
    // or resetting the password is restricted to the system owner (admin session).
    const wantsPassword = typeof body.password === "string" && body.password.trim().length > 0;
    const wantsAccessChange =
      body.status !== undefined ||
      body.allowed_paths !== undefined ||
      body.role !== undefined ||
      body.team !== undefined ||
      body.display_name !== undefined ||
      body.sip_extension !== undefined;
    if (wantsAccessChange || wantsPassword) {
      const session = readSession(request);
      if (session?.r !== "admin") {
        return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
      }

      // Password reset (employees table).
      if (wantsPassword) {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          return NextResponse.json({ ok: false, message: "Supabase not configured" }, { status: 500 });
        }
        const { error: pwErr } = await supabase
          .from("employees")
          .update({ password: String(body.password).trim() })
          .eq("username", username);
        if (pwErr) {
          return NextResponse.json({ ok: false, message: `Password reset failed: ${pwErr.message}` }, { status: 502 });
        }
        if (!wantsAccessChange) {
          return NextResponse.json({ ok: true, passwordUpdated: true });
        }
      }
      // A quick status-only flip has its own helper; otherwise patch all given fields.
      const onlyStatus =
        body.status !== undefined &&
        body.allowed_paths === undefined &&
        body.role === undefined &&
        body.team === undefined &&
        body.display_name === undefined &&
        body.sip_extension === undefined &&
        body.brand === undefined;
      const { data, error } = onlyStatus
        ? await updateAgentStatus(username, body.status as AgentStatus)
        : await updateAgentAccess(username, {
            status: body.status,
            allowed_paths: body.allowed_paths,
            role: body.role,
            team: body.team,
            brand: body.brand,
            display_name: body.display_name,
            sip_extension: body.sip_extension,
          });
      if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 502 });
      return NextResponse.json({ ok: true, agent: data });
    }

    // Move the agent to a different product line (brand). This also updates region +
    // allowed paths so their WhatsApp number and call routing follow the new line.
    if (body.brand) {
      // The owner, or a live active manager/supervisor (see authorizeAgentWriter) —
      // who may not move a manager or a monitor account.
      const writer = await authorizeAgentWriter(request);
      if (writer.ok === false) return writer.response;
      if (writer.owner === false) {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          return refuse(500, "not_configured", "قاعدة البيانات مش متظبطة على السيرفر.", "Supabase is not configured on the server.");
        }
        const { data: target, error: targetError } = await supabase
          .from("call_center_agents")
          .select("role, team")
          .eq("username", username)
          .maybeSingle();
        if (targetError) {
          return refuse(
            502,
            "agent_check_failed",
            "تعذّر التأكد من الأيجنت دلوقتي. حاول تاني بعد شوية.",
            "Could not check the agent right now. Please try again shortly.",
          );
        }
        const targetRow = target as { role?: string | null; team?: string | null } | null;
        if (
          String(targetRow?.role || "").toLowerCase() === "manager" ||
          String(targetRow?.team || "").toLowerCase() === "campaign_monitor"
        ) {
          return refuse(
            403,
            "protected_agent",
            "مينفعش تغيّر خط حساب مدير أو حساب مونيتور.",
            "You cannot change the line of a manager or monitor account.",
          );
        }
      }

      const valid: AgentBrand[] = ["sanad", "birdie", "melsya", "uae"];
      if (!valid.includes(body.brand)) {
        return NextResponse.json({ ok: false, message: "invalid brand" }, { status: 400 });
      }
      const { data, error } = await updateAgentBrand(username, body.brand);
      if (error) {
        return NextResponse.json({ ok: false, message: error.message }, { status: 502 });
      }
      return NextResponse.json({ ok: true, agent: data });
    }

    const { data, error } = await updateAgentSuiteCrmId(username, body.suitecrm_user_id ?? null);
    if (error) {
      return NextResponse.json({ ok: false, message: error.message }, { status: 502 });
    }
    return NextResponse.json({ ok: true, agent: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}

/**
 * POST /api/call-center/agents — fully automated agent onboarding.
 * Body: { full_name, email, brand, region?, sip_extension, role?, department_id?, suitecrm_user_id? }
 * - username is derived from the Gmail (megatrust<digits> -> m_<digits>).
 * - login (employees row) is created/reused with the fixed default password.
 * - the agent is registered in call_center_agents so it appears in the inbox.
 * Returns the credentials to hand over.
 *
 * Who: the env owner as before; otherwise a live active manager or supervisor (see
 * authorizeAgentWriter), who creates role "agent" only and only for a username that
 * has no agent row yet (409 otherwise; this never overwrites an existing agent).
 */
export async function POST(request: NextRequest) {
  try {
    const writer = await authorizeAgentWriter(request);
    if (writer.ok === false) return writer.response;
    const owner = writer.owner;

    const body = (await request.json()) as {
      full_name?: string;
      email?: string;
      username?: string;
      brand?: AgentBrand;
      products?: string[];
      region?: AgentRegion;
      team?: AgentTeam;
      sip_extension?: string;
      role?: AgentRole;
      department_id?: number | string | null;
      suitecrm_user_id?: string | null;
      notes?: string | null;
      password?: string;
      allowed_paths?: string[];
    };

    const fullName = String(body.full_name || "").trim();
    const customPassword = String(body.password || "").trim();
    const email = String(body.email || "").trim();
    const brand = body.brand;
    let team: AgentTeam =
      body.team === "moderation" || body.team === "birdie_support" ? body.team : "call_center";
    const region = body.region || (brand ? BRAND_TO_REGION[brand] : undefined);
    const sipExtension = String(body.sip_extension || "").trim();
    // A manager or supervisor creates agents only, whatever the body asks for.
    const role: AgentRole = owner ? body.role || "agent" : "agent";

    if (!fullName) {
      return NextResponse.json({ ok: false, message: "full_name is required" }, { status: 400 });
    }

    const derivedUsername =
      normalizeAgentUsername(body.username) || deriveUsernameFromEmail(email);

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
        { status: 500 },
      );
    }

    // The department decides the team: "Moderation" -> moderation, "Birdie
    // Technical Support" -> birdie_support (which also grants the support inbox
    // and nothing else, via defaultAllowedPathsForRole).
    if (body.department_id) {
      const { data: dept } = await supabase
        .from("departments")
        .select("name")
        .eq("id", Number(body.department_id))
        .maybeSingle();
      const deptName = String(dept?.name || "");
      if (dept && SUPPORT_DEPARTMENT_PATTERN.test(deptName)) {
        team = "birdie_support";
      } else if (dept && /moderation|موديريشن/i.test(deptName)) {
        team = "moderation";
      }
    }

    // ------------------------------------------------------------------
    // 1) Resolve the employee (DEDUP): reuse an existing employee if one
    //    matches by explicit username, derived username, or email —
    //    otherwise create a brand-new employee. Never create a duplicate.
    // ------------------------------------------------------------------
    type EmployeeRow = {
      id: number | string;
      username: string | null;
      full_name: string | null;
      emails: Array<{ type?: string; value?: string }> | null;
    };

    async function findEmployee(): Promise<EmployeeRow | null> {
      const explicit = normalizeAgentUsername(body.username);
      const candidates = [explicit, derivedUsername].filter(Boolean);
      for (const candidate of candidates) {
        const { data } = await supabase!
          .from("employees")
          .select("id, username, full_name, emails")
          .eq("username", candidate)
          .maybeSingle();
        if (data) return data as EmployeeRow;
      }
      // Match by email inside the emails jsonb array.
      if (email) {
        const { data } = await supabase!
          .from("employees")
          .select("id, username, full_name, emails")
          .contains("emails", [{ value: email }])
          .maybeSingle();
        if (data) return data as EmployeeRow;
      }
      return null;
    }

    const existingEmployee = await findEmployee();

    // A manager or supervisor may only add a NEW agent. The upsert below would
    // otherwise overwrite the existing row: demote a manager, re-activate a
    // suspended agent, reset their pages. Checked before anything is written.
    if (!owner) {
      const target = existingEmployee
        ? normalizeAgentUsername(existingEmployee.username) || derivedUsername
        : derivedUsername;
      // No username at all: the code below answers 400 without writing anything.
      if (target) {
        const { data: taken, error: takenError } = await supabase
          .from("call_center_agents")
          .select("username")
          .eq("username", target)
          .maybeSingle();
        if (takenError) {
          return refuse(
            502,
            "agent_check_failed",
            "تعذّر التأكد من الأيجنت دلوقتي. حاول تاني بعد شوية.",
            "Could not check the agent right now. Please try again shortly.",
          );
        }
        if (taken) {
          return refuse(
            409,
            "agent_exists",
            `المستخدم ${target} متسجّل كأيجنت بالفعل، ومينفعش يتعمل تاني من هنا.`,
            `${target} is already registered as an agent and cannot be created again from here.`,
          );
        }
      }
    }

    let loginCreated = false;
    let loginSkippedReason: string | null = null;
    let resolvedUsername = derivedUsername;
    let displayName = fullName;
    let employeeId: string | null = null;

    if (existingEmployee) {
      // Reuse the registered employee — use its username & registered name.
      resolvedUsername = normalizeAgentUsername(existingEmployee.username) || derivedUsername;
      displayName = String(existingEmployee.full_name || fullName).trim() || fullName;
      employeeId = String(existingEmployee.id);

      // Make sure the Gmail is stored on the employee record (no duplicate).
      const currentEmails = Array.isArray(existingEmployee.emails) ? existingEmployee.emails : [];
      const alreadyHasEmail =
        !email || currentEmails.some((row) => String(row?.value || "").toLowerCase() === email.toLowerCase());
      if (email && !alreadyHasEmail) {
        await supabase
          .from("employees")
          .update({ emails: [...currentEmails, { type: "company", value: email }] })
          .eq("id", existingEmployee.id);
      }
    } else {
      // New employee -> needs a derivable username + a department.
      if (!resolvedUsername) {
        return NextResponse.json(
          { ok: false, message: "Could not derive a username. Provide a Gmail like megatrust1234@gmail.com or an explicit username." },
          { status: 400 },
        );
      }
      let departmentId =
        body.department_id === undefined || body.department_id === null || body.department_id === ""
          ? null
          : Number(body.department_id);

      // Register the new person in the HR directory (employees) even when no
      // department was picked — this is what "type a new name -> save it into
      // HR" needs. When possible we attach the matching Support/Moderation
      // department (by name) so the HR list stays tidy; otherwise the row is
      // created with a null department.
      if (departmentId === null && (team === "birdie_support" || team === "moderation")) {
        const namePattern = team === "birdie_support" ? SUPPORT_DEPARTMENT_PATTERN : /moderation|موديريشن/i;
        const { data: depts } = await supabase.from("departments").select("id, name").limit(300);
        const match = (depts || []).find((d) => namePattern.test(String((d as { name?: string }).name || "")));
        if (match) departmentId = Number((match as { id: number | string }).id);
      }

      const jobTitle =
        team === "birdie_support"
          ? role === "manager"
            ? "Technical Support Manager"
            : "Technical Support Agent"
          : team === "moderation"
            ? role === "manager"
              ? "Moderation Manager"
              : "Moderation Agent"
            : role === "manager"
              ? "Call Center Manager"
              : "Call Center Agent";

      const { data: inserted, error: insertError } = await supabase
        .from("employees")
        .insert({
          full_name: fullName,
          job_title: jobTitle,
          department_id: departmentId,
          emails: email ? [{ type: "company", value: email }] : [],
          phones: [],
          whatsapps: [],
          username: resolvedUsername,
          password: customPassword || DEFAULT_AGENT_PASSWORD,
        })
        .select("id")
        .single();

      if (insertError) {
        // Don't fail the whole onboarding if HR insert is rejected (e.g. a
        // NOT NULL department constraint) — the agent record is still created.
        loginSkippedReason = `HR employee row was not created: ${insertError.message}`;
      } else {
        loginCreated = true;
        employeeId = inserted?.id ? String(inserted.id) : null;
      }
    }

    if (!resolvedUsername) {
      return NextResponse.json(
        { ok: false, message: "Could not resolve a username for this agent." },
        { status: 400 },
      );
    }

    // ------------------------------------------------------------------
    // 2) Register the agent so it is wired everywhere and shows in the inbox.
    // ------------------------------------------------------------------
    const { data: agent, error: agentError } = await upsertAgent({
      username: resolvedUsername,
      display_name: displayName,
      email: email || null,
      employee_id: employeeId,
      region: region ?? null,
      brand: brand ?? null,
      products: Array.isArray(body.products) ? body.products.filter(Boolean).map(String) : [],
      team,
      sip_extension: sipExtension || null,
      suitecrm_user_id: body.suitecrm_user_id ?? null,
      role,
      allowed_paths:
        Array.isArray(body.allowed_paths) && body.allowed_paths.length
          ? body.allowed_paths.filter(Boolean).map(String)
          : defaultAllowedPathsForRole(role, brand ?? null, team),
      notes: body.notes ?? null,
    });

    if (agentError) {
      return NextResponse.json(
        { ok: false, message: `Failed to register agent: ${agentError.message}` },
        { status: 502 },
      );
    }

    // ------------------------------------------------------------------
    // 3) Auto-provision the SIP extension on the office FreePBX (no human
    //    step): create a WebRTC PJSIP extension with the standard secret,
    //    reload, and verify — so the agent can call the moment they log in.
    //    Non-fatal: the agent is created regardless; we just report status.
    // ------------------------------------------------------------------
    let pbx: PbxProvisionResult | null = null;
    if (sipExtension && isPbxProvisioningEnabled()) {
      pbx = await provisionPbxExtension(sipExtension, displayName, PBX_EXTENSION_SECRET);
    }

    return NextResponse.json({
      ok: true,
      agent,
      pbx,
      credentials: {
        username: resolvedUsername,
        password: existingEmployee ? "(unchanged)" : customPassword || DEFAULT_AGENT_PASSWORD,
        sip_extension: sipExtension || null,
        sip_secret: sipExtension ? PBX_EXTENSION_SECRET : null,
      },
      displayName,
      loginCreated,
      loginReused: Boolean(existingEmployee),
      matchedExistingEmployee: existingEmployee
        ? { username: resolvedUsername, full_name: displayName }
        : null,
      loginSkippedReason,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[API /api/call-center/agents POST]", message);
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}

/**
 * DELETE /api/call-center/agents  { username }  (admin-only)
 * Permanently removes the user: the agent record (access) and the login (employees).
 */
export async function DELETE(request: NextRequest) {
  try {
    const session = readSession(request);
    if (session?.r !== "admin") {
      return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
    }
    const body = (await request.json().catch(() => null)) as { username?: string } | null;
    const username = normalizeAgentUsername(body?.username || "");
    if (!username) {
      return NextResponse.json({ ok: false, message: "username is required" }, { status: 400 });
    }
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ ok: false, message: "Supabase not configured" }, { status: 500 });
    }

    // Remove the agent record first (this alone revokes all access).
    const { error: agentErr } = await supabase.from("call_center_agents").delete().eq("username", username);
    if (agentErr) {
      return NextResponse.json({ ok: false, message: `Failed to delete agent: ${agentErr.message}` }, { status: 502 });
    }
    // Best-effort: also remove the login. If a FK constraint blocks it, the agent
    // record is already gone (no access), so report partial success instead of failing.
    const { error: empErr } = await supabase.from("employees").delete().eq("username", username);
    return NextResponse.json({
      ok: true,
      deleted: username,
      loginRemoved: !empErr,
      loginNote: empErr ? `login row kept: ${empErr.message}` : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
