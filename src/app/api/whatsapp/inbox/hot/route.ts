import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter, isReadOnlyMonitor } from "@/lib/session";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/whatsapp/inbox/hot  { phone, hot: boolean }
 * Flag/unflag a customer as a HOT LEAD → the inbox pins them to the top. The
 * owning agent may flag their own customers; a manager may flag any.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (isReadOnlyMonitor(session)) return NextResponse.json({ ok: false, error: "read_only" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { phone?: string; hot?: boolean } | null;
  const phone = normalizeWhatsAppPhone(String(body?.phone || "")) || String(body?.phone || "").replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });
  const hot = Boolean(body?.hot);

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const me = String(session.u).toLowerCase();
  const isManager = canManageCallCenter(session);

  // The row must exist (a conversation the agent owns). Only the owner or a manager
  // may change the flag — an agent can't pin a customer that isn't theirs.
  const { data: row } = await supabase
    .from("customer_owners")
    .select("owner_username")
    .eq("customer_phone", phone)
    .maybeSingle();

  if (!row) return NextResponse.json({ ok: false, error: "not_owned" }, { status: 404 });
  if (!isManager && String((row as { owner_username?: string }).owner_username || "").toLowerCase() !== me) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const { error } = await supabase
    .from("customer_owners")
    .update({ hot_lead: hot })
    .eq("customer_phone", phone);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, phone, hot });
}
