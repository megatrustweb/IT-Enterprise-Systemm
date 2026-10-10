import { NextRequest, NextResponse } from "next/server";
import { ensureOdooModeratorUser } from "@/lib/odoo";
import { fetchModerators } from "@/lib/moderation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
