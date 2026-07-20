import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/whatsapp/inbox/transfer?status=pending&owner=<username>&all=1
 * List transfer requests — an owner sees requests for their customers, a
 * manager (all=1) sees everything.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const status = params.get("status") || "pending";
  const owner = String(params.get("owner") || "").trim().toLowerCase();
  const all = params.get("all") === "1";

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured", transfers: [] }, { status: 500 });

  let query = supabase
    .from("ownership_transfers")
    .select("*")
    .eq("status", status)
    .order("created_at", { ascending: false })
    .limit(100);

  if (!all && owner) query = query.eq("from_username", owner);

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message, transfers: [] }, { status: 500 });
  return NextResponse.json({ ok: true, transfers: data || [] });
}

/**
 * POST /api/whatsapp/inbox/transfer  { phone, toUsername, requestedBy, reason?, customerName? }
 * Request to take over a customer owned by another agent. If the customer has
 * no owner, it is assigned directly (no approval needed).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      phone?: string;
      toUsername?: string;
      requestedBy?: string;
      reason?: string;
      customerName?: string;
    };

    const phone = normalizeWhatsAppPhone(String(body.phone || ""));
    const toUsername = String(body.toUsername || "").trim().toLowerCase();
    if (!phone || !toUsername) {
      return NextResponse.json({ ok: false, error: "phone and toUsername are required" }, { status: 400 });
    }

    const { data: toAgent } = await getAgentByUsername(toUsername);
    if (!toAgent) return NextResponse.json({ ok: false, error: "requesting agent not registered" }, { status: 404 });

    const supabase = admin();
    if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

    const { data: current } = await supabase
      .from("customer_owners")
      .select("owner_username, owner_name")
      .eq("customer_phone", phone)
      .maybeSingle();

    const nowIso = new Date().toISOString();

    // No owner -> assign directly, no approval.
    if (!current?.owner_username) {
      await supabase.from("customer_owners").upsert(
        {
          customer_phone: phone,
          owner_username: toAgent.username,
          owner_name: toAgent.display_name,
          line_brand: toAgent.brand ?? null,
          customer_name: body.customerName ?? undefined,
          assigned_by: toAgent.username,
          updated_at: nowIso,
        },
        { onConflict: "customer_phone" },
      );
      return NextResponse.json({ ok: true, assignedDirectly: true, owner: toAgent.username });
    }

    // Already mine -> nothing to do.
    if (current.owner_username.toLowerCase() === toUsername) {
      return NextResponse.json({ ok: true, alreadyOwner: true });
    }

    // Owned by another -> create a pending transfer request.
    const { data: transfer, error } = await supabase
      .from("ownership_transfers")
      .insert({
        customer_phone: phone,
        customer_name: body.customerName ?? null,
        from_username: current.owner_username,
        to_username: toAgent.username,
        requested_by: body.requestedBy ?? toAgent.username,
        reason: body.reason ?? null,
        status: "pending",
      })
      .select("*")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
    return NextResponse.json({ ok: true, transfer, fromOwner: current.owner_name });
  } catch (error) {
    const message = error instanceof Error ? error.message : "transfer failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
