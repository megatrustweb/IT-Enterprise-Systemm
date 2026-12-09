import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/whatsapp/inbox/transfer/decision  { transferId, decision, decidedBy }
 * The original owner OR a manager approves/rejects. On approve, ownership moves.
 */
export async function POST(request: NextRequest) {
  try {
    // Identity comes from the signed session, NOT the request body — otherwise
    // anyone could approve any transfer by passing a decidedBy of their choosing.
    const session = readSession(request);
    if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

    const body = (await request.json()) as {
      transferId?: string;
      decision?: "approve" | "reject";
    };
    const transferId = String(body.transferId || "");
    const decision = body.decision;
    if (!transferId || (decision !== "approve" && decision !== "reject")) {
      return NextResponse.json({ ok: false, error: "transferId and decision are required" }, { status: 400 });
    }

    const supabase = admin();
    if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

    const { data: transfer } = await supabase
      .from("ownership_transfers")
      .select("*")
      .eq("id", transferId)
      .maybeSingle();

    if (!transfer) return NextResponse.json({ ok: false, error: "transfer not found" }, { status: 404 });
    if (transfer.status !== "pending") {
      return NextResponse.json({ ok: false, error: "transfer already decided" }, { status: 409 });
    }

    // Only the current owner losing the customer, or a call-center manager/admin,
    // may decide this transfer.
    const decidedBy = String(session.u).toLowerCase();
    const isOwner = decidedBy === String(transfer.from_username || "").toLowerCase();
    if (!isOwner && !canManageCallCenter(session)) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    const nowIso = new Date().toISOString();

    if (decision === "approve") {
      const { data: toAgent } = await getAgentByUsername(String(transfer.to_username));
      await supabase.from("customer_owners").upsert(
        {
          customer_phone: transfer.customer_phone,
          owner_username: transfer.to_username,
          owner_name: toAgent?.display_name ?? transfer.to_username,
          line_brand: toAgent?.brand ?? null,
          assigned_by: decidedBy,
          updated_at: nowIso,
        },
        { onConflict: "customer_phone" },
      );
    }

    await supabase
      .from("ownership_transfers")
      .update({ status: decision === "approve" ? "approved" : "rejected", decided_by: decidedBy, decided_at: nowIso })
      .eq("id", transferId);

    return NextResponse.json({ ok: true, decision, customer_phone: transfer.customer_phone, newOwner: decision === "approve" ? transfer.to_username : transfer.from_username });
  } catch (error) {
    const message = error instanceof Error ? error.message : "decision failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
