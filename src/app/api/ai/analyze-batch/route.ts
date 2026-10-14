import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { analyzeConversation } from "@/lib/ai-analysis";
import { campaignPoolUsernames } from "@/lib/campaign-pool";
import { selectAllPages } from "@/lib/supabase-chunk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/ai/analyze-batch  { limit? }
 * Analyze the most-recent conversations that HAVE agent replies but no AI analysis yet
 * (up to `limit`, default 6). Lets the dashboard fill in with a click instead of the
 * monitor opening every chat. Monitor/manager only.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const body = (await req.json().catch(() => null)) as { limit?: number } | null;
  const limit = Math.min(Math.max(Number(body?.limit) || 6, 1), 12);

  // Candidates: recent conversations that have agent replies (outbound), newest first.
  const { data: recent } = await supabase
    .from("whatsapp_messages")
    .select("customer_phone, created_at")
    .eq("direction", "outbound")
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(400);

  // Already-analyzed phones.
  const { data: done } = await supabase.from("conversation_ai_analysis").select("customer_phone");
  const analyzed = new Set((done || []).map((d) => normalizeWhatsAppPhone(String((d as { customer_phone: string }).customer_phone || ""))));

  // ONLY campaign-pool leads (sales birdie/melsya + moderation) — never Support etc.
  const pool = await campaignPoolUsernames(supabase);
  const poolArr = Array.from(pool);
  const poolPhones = new Set<string>();
  for (let i = 0; i < poolArr.length; i += 100) {
    const chunk = poolArr.slice(i, i + 100);
    // Paged: chunking the OWNERS does not cap the ROWS, and this pool owns well over
    // the 1,000 a plain select returns. A short list here quietly shrinks the set of
    // leads the batch will analyse.
    const { data } = await selectAllPages<{ customer_phone: string }>((from, to) =>
      supabase.from("customer_owners").select("customer_phone").in("owner_username", chunk).range(from, to),
    );
    for (const o of (data || []) as { customer_phone: string }[]) poolPhones.add(normalizeWhatsAppPhone(String(o.customer_phone || "")));
  }

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const r of (recent || []) as { customer_phone: string }[]) {
    const phone = normalizeWhatsAppPhone(String(r.customer_phone || ""));
    if (!phone || seen.has(phone) || analyzed.has(phone) || !poolPhones.has(phone)) continue;
    seen.add(phone);
    candidates.push(phone);
    if (candidates.length >= limit) break;
  }

  let analyzedCount = 0;
  for (const phone of candidates) {
    const { data: owner } = await supabase
      .from("customer_owners")
      .select("owner_username, owner_name, customer_name")
      .eq("customer_phone", phone)
      .maybeSingle();
    const { data: msgs } = await supabase
      .from("whatsapp_messages")
      .select("direction, body, created_at")
      .eq("customer_phone", phone)
      .order("created_at", { ascending: true })
      .limit(120);
    const messages = (msgs || []) as { direction: string; body: string | null; created_at: string }[];
    if (!messages.length) continue;
    const result = await analyzeConversation({
      messages,
      agentName: (owner as { owner_name?: string } | null)?.owner_name ?? null,
      customerName: (owner as { customer_name?: string } | null)?.customer_name ?? null,
    });
    if (!result.ok) continue;
    await supabase.from("conversation_ai_analysis").upsert(
      {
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
      },
      { onConflict: "customer_phone" },
    );
    analyzedCount++;
  }

  return NextResponse.json({ ok: true, analyzed: analyzedCount, candidates: candidates.length });
}
