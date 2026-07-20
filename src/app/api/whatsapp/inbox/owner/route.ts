import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** GET /api/whatsapp/inbox/owner?phone= — who owns this customer (for the banner). */
export async function GET(request: NextRequest) {
  const phone = normalizeWhatsAppPhone(String(request.nextUrl.searchParams.get("phone") || ""));
  if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const { data } = await supabase
    .from("customer_owners")
    .select("owner_username, owner_name, customer_name, line_brand")
    .eq("customer_phone", phone)
    .maybeSingle();

  return NextResponse.json({
    ok: true,
    phone,
    owner_username: data?.owner_username ?? null,
    owner_name: data?.owner_name ?? null,
    customer_name: data?.customer_name ?? null,
  });
}
