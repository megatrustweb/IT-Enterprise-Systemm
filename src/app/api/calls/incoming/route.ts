import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { notifyUser } from "@/lib/web-push-db";
import { safeEqual } from "@/lib/safe-compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/calls/incoming   { extension, caller?, token }
 *
 * The PBX calls this the moment a call starts RINGING an agent's extension. We
 * map the extension → agent → their Web Push subscription and fire a push, so the
 * agent's phone alerts even when Mega Chat is closed — exactly like a new-message
 * notification. Tapping it opens the app, which registers SIP and picks up.
 *
 * A SIP/WebRTC socket cannot stay open while the app is closed, so this push is
 * the wake signal. Secured by a shared token (CALL_WEBHOOK_TOKEN).
 */
async function handleIncoming(input: { extension: string; caller: string; token: string }) {
  try {
    const expected = process.env.CALL_WEBHOOK_TOKEN || "";
    if (!safeEqual(input.token, expected)) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const extension = String(input.extension || "").replace(/\D/g, "");
    const caller = String(input.caller || "").trim();
    if (!extension) return NextResponse.json({ ok: false, error: "extension required" }, { status: 400 });

    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return NextResponse.json({ ok: true, skipped: "no-supabase" });
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

    // Which agent owns this extension?
    const { data } = await supabase
      .from("call_center_agents")
      .select("username")
      .eq("sip_extension", extension)
      .maybeSingle();
    const username = (data as { username?: string } | null)?.username;
    if (!username) return NextResponse.json({ ok: true, skipped: "no-agent-for-extension", extension });

    const result = await notifyUser(username, {
      title: "📞 مكالمة واردة",
      body: caller ? `من ${caller}` : "رقم غير معروف",
      url: "/m",
      tag: "incoming-call",
      kind: "call",
    });

    return NextResponse.json({ ok: true, notified: username, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "incoming-call failed";
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}

/** POST (JSON body) — the preferred call. */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { extension?: string; caller?: string; token?: string } | null;
  const q = req.nextUrl.searchParams;
  return handleIncoming({
    extension: String(body?.extension ?? q.get("extension") ?? ""),
    caller: String(body?.caller ?? q.get("caller") ?? ""),
    token: String(body?.token ?? req.headers.get("x-call-token") ?? q.get("token") ?? ""),
  });
}

/** GET (query string) — easiest for a PBX dialplan CURL(). */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  return handleIncoming({
    extension: String(q.get("extension") ?? ""),
    caller: String(q.get("caller") ?? ""),
    token: String(q.get("token") ?? req.headers.get("x-call-token") ?? ""),
  });
}
