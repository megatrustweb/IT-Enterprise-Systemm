import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { analyzeConversation } from "@/lib/ai-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/ai/analyze-conversation?phone=…  → the STORED analysis (no OpenAI call, no
 * cost). Used to show an existing verdict when a chat opens.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });
  const raw = req.nextUrl.searchParams.get("phone") || "";
  const phone = normalizeWhatsAppPhone(raw) || raw.replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });
  const { data } = await supabase.from("conversation_ai_analysis").select("*").eq("customer_phone", phone).maybeSingle();
  return NextResponse.json({ ok: true, analysis: data ?? null });
}

/**
 * POST /api/ai/analyze-conversation  { phone }
 * Run the AI quality analysis on one lead conversation and store the verdict.
 * Auth: the campaign monitor (Toqa) or a call-center manager.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const body = (await req.json().catch(() => null)) as { phone?: string } | null;
  const phone = normalizeWhatsAppPhone(String(body?.phone || "")) || String(body?.phone || "").replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  // Owner + names for context.
  const { data: owner } = await supabase
    .from("customer_owners")
    .select("owner_username, owner_name, customer_name")
    .eq("customer_phone", phone)
    .maybeSingle();

  // The conversation thread (oldest first, cap to keep the prompt bounded).
  const { data: msgs } = await supabase
    .from("whatsapp_messages")
    .select("direction, body, created_at")
    .eq("customer_phone", phone)
    .order("created_at", { ascending: true })
    .limit(120);

  const messages = (msgs || []) as { direction: string; body: string | null; created_at: string }[];
  if (!messages.length) return NextResponse.json({ ok: false, error: "no_messages" }, { status: 404 });

  const result = await analyzeConversation({
    messages,
    agentName: (owner as { owner_name?: string } | null)?.owner_name ?? null,
    customerName: (owner as { customer_name?: string } | null)?.customer_name ?? null,
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: "error" in result ? result.error : "analysis failed" }, { status: 502 });
  }

  const row = {
    customer_phone: phone,
    owner_username: (owner as { owner_username?: string } | null)?.owner_username ?? null,
    response_quality: result.data.response_quality,
    customer_satisfaction: result.data.customer_satisfaction,
    sales_likelihood: result.data.sales_likelihood,
    needs_training: result.data.needs_training,
    training_areas: result.data.training_areas,
    summary: result.data.summary,
    tips: result.data.tips,
    message_count: messages.filter((m) => String(m.body || "").trim()).length,
    model: result.model,
    analyzed_at: new Date().toISOString(),
  };
  await supabase.from("conversation_ai_analysis").upsert(row, { onConflict: "customer_phone" });

  return NextResponse.json({ ok: true, analysis: row });
}
