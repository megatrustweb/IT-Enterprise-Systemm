import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ensureOdooModeratorUser } from "@/lib/odoo";
import { fetchModerators } from "@/lib/moderation";
import { normalizeAgentUsername } from "@/lib/agent-username";
import { readSession } from "@/lib/session";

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

/** This route's error shape ({ ok: false, error }), with each language on its own too. */
function refuse(status: number, reason: string, messageAr: string, messageEn: string) {
  return NextResponse.json(
    { ok: false, error: `${messageAr} / ${messageEn}`, reason, messageAr, messageEn },
    { status },
  );
}

/**
 * The same rule as POST /api/call-center/agents, which this route calls with the
 * caller's own cookie (and which checks it again there): the env owner, or someone
 * whose LIVE call_center_agents row is active and manager or supervisor. Checked
 * here first, so a refused caller reaches neither the agent create nor Odoo.
 * Returns the refusal, or null when the caller may go on. Keep the two in step.
 */
async function refuseUnlessAllowed(request: NextRequest): Promise<NextResponse | null> {
  const session = readSession(request);
  if (!session) return refuse(401, "not_signed_in", "لازم تسجّل دخول الأول.", "Please sign in first.");
  if (session.r === "admin") return null;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return refuse(500, "not_configured", "قاعدة البيانات مش متظبطة على السيرفر.", "Supabase is not configured on the server.");
  }
  const { data, error } = await supabase
    .from("call_center_agents")
    .select("role, status")
    .eq("username", normalizeAgentUsername(session.u))
    .maybeSingle();
  if (error) {
    return refuse(
      502,
      "permission_check_failed",
      "تعذّر التأكد من صلاحيتك دلوقتي. حاول تاني بعد شوية.",
      "Could not check your permission right now. Please try again shortly.",
    );
  }
  const row = data as { role?: string | null; status?: string | null } | null;
  const role = String(row?.role || "").toLowerCase();
  const status = String(row?.status || "").toLowerCase();
  if (!row || status !== "active" || (role !== "manager" && role !== "supervisor")) {
    return refuse(403, "not_allowed", "الصلاحية دي للمدير أو المشرف بحساب مفعّل بس.", "Only an active manager or supervisor can do this.");
  }
  return null;
}

/** GET → the current moderation agents (dynamic roster). */
export async function GET() {
  try {
    const moderators = await fetchModerators();
    return NextResponse.json({ ok: true, moderators });
  } catch (error) {
    const message = error instanceof Error ? error.message : "list failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/**
 * POST { full_name, email, brand } — onboard a new moderator (NO SIP extension).
 * Fully automated: creates the system login + agent on the moderation team, and
 * an Odoo salesperson on the Moderation sales team, so the new agent can receive
 * leads and have their sales attributed immediately.
 */
export async function POST(request: NextRequest) {
  try {
    const refused = await refuseUnlessAllowed(request);
    if (refused) return refused;

    const body = (await request.json()) as { full_name?: string; email?: string; brand?: string };
    const fullName = String(body.full_name || "").trim();
    const email = String(body.email || "").trim();
    const brand = String(body.brand || "birdie").trim().toLowerCase();
    if (!fullName) return NextResponse.json({ ok: false, error: "الاسم مطلوب" }, { status: 400 });
    if (!email) return NextResponse.json({ ok: false, error: "الإيميل مطلوب (Gmail لاشتقاق اسم المستخدم)" }, { status: 400 });

    // 1) System login + moderation agent (reuses the agent onboarding — no SIP).
    const origin = new URL(request.url).origin;
    const res = await fetch(`${origin}/api/call-center/agents`, {
      method: "POST",
      // Forward this request's session cookie. /api/* is deny-by-default now, so a
      // server-to-server call with no cookie would be refused with a 401 that looks
      // like a failure to create the moderator.
      headers: {
        "Content-Type": "application/json",
        cookie: request.headers.get("cookie") || "",
      },
      body: JSON.stringify({ full_name: fullName, email, brand, team: "moderation", role: "agent" }),
    });
    const created = await res.json();
    if (!res.ok || !created.ok) {
      return NextResponse.json({ ok: false, error: created.message || "فشل إنشاء الموديريتور" }, { status: 502 });
    }

    // 2) Odoo salesperson on the Moderation team (so leads/sales attribute to them).
    const odooUid = await ensureOdooModeratorUser({ name: created.displayName || fullName, email });

    return NextResponse.json({
      ok: true,
      username: created.credentials?.username,
      password: created.credentials?.password,
      displayName: created.displayName || fullName,
      odooUid,
      odooLinked: Boolean(odooUid),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
