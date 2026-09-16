import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { readSession, isReadOnlyMonitor } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/whatsapp/inbox/assign
 * Body: { phone, agentUsername|null, assignedBy?, customerName? }
 * Assign a conversation to a registered agent (owner), or unassign (null).
 * Ownership drives inbox isolation — the agent then sees it under "Mine".
 */
export async function POST(request: NextRequest) {
  try {
    if (isReadOnlyMonitor(readSession(request))) {
      return NextResponse.json({ ok: false, error: "read_only" }, { status: 403 });
    }
    const body = (await request.json()) as {
      phone?: string;
      agentUsername?: string | null;
      assignedBy?: string;
      customerName?: string;
    };

    const phone = normalizeWhatsAppPhone(String(body.phone || ""));
    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured" }, { status: 500 });
    }

    const nowIso = new Date().toISOString();

    // Unassign.
    if (!body.agentUsername) {
      const { error } = await supabase
        .from("customer_owners")
        .upsert(
          { customer_phone: phone, owner_username: null, owner_name: null, assigned_by: body.assignedBy ?? null, updated_at: nowIso },
          { onConflict: "customer_phone" },
        );
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
      return NextResponse.json({ ok: true, phone, owner: null });
    }

    // Assign to a registered agent — pull its display name + line.
    const username = String(body.agentUsername).trim().toLowerCase();
    const { data: agent } = await getAgentByUsername(username);
    if (!agent) {
      return NextResponse.json({ ok: false, error: `Agent "${username}" is not registered` }, { status: 404 });
    }

    const { data, error } = await supabase
      .from("customer_owners")
      .upsert(
        {
          customer_phone: phone,
          owner_username: agent.username,
          owner_name: agent.display_name,
          line_brand: agent.brand ?? null,
          customer_name: body.customerName ?? undefined,
          assigned_by: body.assignedBy ?? null,
          updated_at: nowIso,
        },
        { onConflict: "customer_phone" },
      )
      .select("customer_phone, owner_username, owner_name, line_brand")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });

    return NextResponse.json({ ok: true, phone, owner: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "assign failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
