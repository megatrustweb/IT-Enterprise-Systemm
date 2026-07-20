import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getServiceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) return null;

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") || 30), 100);

    const supabase = getServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured" },
        { status: 500 },
      );
    }

    const { data, error } = await supabase
      .from("admin_activity_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          hint: "Run supabase/admin_activity_notifications.sql in Supabase SQL editor",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, notifications: data ?? [] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load activity";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const actorUsername = String(body?.actor_username || "").toLowerCase().trim();

    if (actorUsername !== "m_2031") {
      return NextResponse.json({ ok: true, skipped: true });
    }

    if (!body?.action_type || !body?.entity_type || !body?.summary_ar || !body?.summary_en) {
      return NextResponse.json(
        { ok: false, error: "action_type, entity_type, summary_ar, and summary_en are required" },
        { status: 400 },
      );
    }

    const supabase = getServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured" },
        { status: 500 },
      );
    }

    const { data, error } = await supabase
      .from("admin_activity_notifications")
      .insert({
        actor_username: actorUsername,
        actor_display_name: body.actor_display_name ?? null,
        action_type: String(body.action_type),
        entity_type: String(body.entity_type),
        entity_label: body.entity_label ?? null,
        summary_ar: String(body.summary_ar),
        summary_en: String(body.summary_en),
        metadata: body.metadata ?? {},
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          hint: "Run supabase/admin_activity_notifications.sql in Supabase SQL editor",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, notification: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to save activity";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
