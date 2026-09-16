import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/push/subscribe — store this device's Web Push subscription against the
 * signed-in agent, so the server can wake it with a notification. Identity comes
 * from the session, never the body.
 */
export async function POST(request: NextRequest) {
  try {
    const session = readSession(request);
    if (!session?.u) return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });

    const body = (await request.json().catch(() => null)) as
      | { subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } }
      | null;
    const sub = body?.subscription;
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      return NextResponse.json({ ok: false, error: "invalid subscription" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

    const now = new Date().toISOString();
    // Upsert on endpoint: the same device re-subscribing just refreshes its owner.
    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        endpoint: sub.endpoint,
        username: String(session.u).toLowerCase(),
        team: session.t ? String(session.t) : null,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
        updated_at: now,
      },
      { onConflict: "endpoint" },
    );
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "subscribe error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** DELETE — remove a subscription (sign-out / disable notifications). */
export async function DELETE(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as { endpoint?: string } | null;
    const supabase = getSupabaseAdmin();
    if (!supabase || !body?.endpoint) return NextResponse.json({ ok: true });
    await supabase.from("push_subscriptions").delete().eq("endpoint", body.endpoint);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: true });
  }
}
