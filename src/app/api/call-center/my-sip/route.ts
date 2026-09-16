import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// SIP infra constants shared with the web client (inbound-call-receiver.tsx).
// jssip/WebRTC registers to the WSS gateway (Cloudflare tunnel — reachable anywhere,
// office or home); the domain is only the SIP realm. Overridable via env.
const SIP_WSS = process.env.SIP_WSS_URL || "wss://wss.megatrust.live/ws";
const SIP_DOMAIN = process.env.SIP_DOMAIN || "10.10.2.11";
// Per-extension secrets: most plain-SIP exts share "1234567890"; a few differ.
const SIP_SECRET_SPECIAL: Record<string, string> = { "102": "WebRTC@Password2026" };
function secretForExtension(ext: string): string {
  return (
    process.env[`SIP_SECRET_${ext}`] ||
    process.env[`NEXT_PUBLIC_SIP_SECRET_${ext}`] ||
    SIP_SECRET_SPECIAL[ext] ||
    "1234567890"
  );
}

/**
 * GET /api/call-center/my-sip
 * Returns the signed-in agent's own SIP credentials so the Mega Chat mobile app can
 * register a softphone. Read-only, session-scoped — an agent only ever gets their
 * own extension/secret. Keeping the secret server-side keeps the app in sync with
 * the PBX (and supports extensions whose password isn't the shared default).
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const { data } = await supabase
    .from("call_center_agents")
    .select("sip_extension")
    .eq("username", String(session.u).toLowerCase())
    .maybeSingle();

  const extension = (data as { sip_extension?: string | null } | null)?.sip_extension || null;
  return NextResponse.json({
    ok: true,
    extension,
    secret: extension ? secretForExtension(String(extension)) : null,
    domain: SIP_DOMAIN,
    wss: SIP_WSS,
  });
}
