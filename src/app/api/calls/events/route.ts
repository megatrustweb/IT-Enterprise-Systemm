import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { safeEqual } from "@/lib/safe-compare";
import { ODOO_PHONE_EXTENSIONS } from "@/lib/birdie-odoo-agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/calls/events  { token, snapshot: [{extension, peer, direction, state, startedAt?}] }
 *
 * The office-PBX live listener posts the CURRENT set of active calls every few
 * seconds (a full snapshot, not deltas). We replace `cc_live_calls` with it, so
 * the table always reflects who is on a call right now. Secured by the shared
 * CALL_WEBHOOK_TOKEN (same token as /api/calls/incoming).
 */
type SnapItem = { extension?: string; peer?: string; direction?: string; state?: string; startedAt?: number | string };

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: string; snapshot?: SnapItem[] } | null;
  const token = String(body?.token ?? req.headers.get("x-call-token") ?? req.nextUrl.searchParams.get("token") ?? "");
  const expected = process.env.CALL_WEBHOOK_TOKEN || "";
  if (!safeEqual(token, expected)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: true, skipped: "no-supabase" });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const snapshot = Array.isArray(body?.snapshot) ? body!.snapshot! : [];
  const byExt = new Map<string, SnapItem>();
  for (const s of snapshot) {
    const ext = String(s.extension || "").replace(/\D/g, "");
    if (ext) byExt.set(ext, s);
  }
  const extensions = [...byExt.keys()];

  // Resolve extension -> agent (one query).
  const agentByExt = new Map<string, { username: string; name: string }>();
  if (extensions.length) {
    const { data: agents } = await supabase
      .from("call_center_agents")
      .select("username, display_name, sip_extension")
      .in("sip_extension", extensions);
    for (const a of (agents || []) as Array<{ username: string; display_name: string; sip_extension: string }>) {
      agentByExt.set(String(a.sip_extension), { username: a.username, name: a.display_name });
    }
    // The Birdie agents' Odoo-phone extensions (10001005..13) are not in sip_extension.
    const odooExts = extensions.filter((e) => ODOO_PHONE_EXTENSIONS[e] && !agentByExt.has(e));
    if (odooExts.length) {
      const { data: odooAgents } = await supabase
        .from("call_center_agents")
        .select("username, display_name")
        .in("username", odooExts.map((e) => ODOO_PHONE_EXTENSIONS[e]));
      const nameOf = new Map((odooAgents || []).map((a: { username: string; display_name: string }) => [a.username, a.display_name]));
      for (const e of odooExts) {
        const username = ODOO_PHONE_EXTENSIONS[e];
        agentByExt.set(e, { username, name: String(nameOf.get(username) || username) });
      }
    }
  }

  const nowIso = new Date().toISOString();
  const rows = extensions.map((ext) => {
    const s = byExt.get(ext)!;
    const agent = agentByExt.get(ext);
    const startedAt = s.startedAt
      ? new Date(typeof s.startedAt === "number" ? s.startedAt * 1000 : s.startedAt).toISOString()
      : nowIso;
    return {
      extension: ext,
      agent_username: agent?.username ?? null,
      agent_name: agent?.name ?? null,
      peer: String(s.peer || "") || null,
      direction: s.direction === "in" ? "in" : "out",
      state: s.state === "ring" ? "ring" : "up",
      started_at: startedAt,
      updated_at: nowIso,
    };
  });

  // Upsert the active calls, then drop rows for extensions no longer on a call.
  if (rows.length) {
    await supabase.from("cc_live_calls").upsert(rows, { onConflict: "extension" });
    await supabase.from("cc_live_calls").delete().not("extension", "in", `(${extensions.join(",")})`);
  } else {
    // No active calls — clear the board.
    await supabase.from("cc_live_calls").delete().neq("extension", "___none___");
  }

  return NextResponse.json({ ok: true, active: rows.length });
}
