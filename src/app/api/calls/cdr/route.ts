import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { safeEqual } from "@/lib/safe-compare";
import { ODOO_PHONE_EXTENSIONS } from "@/lib/birdie-odoo-agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/calls/cdr  { token, rows: [{uniqueid, calldate, src, dst, duration, billsec, disposition, recordingfile}] }
 *
 * The office-PBX CDR sync posts batches of raw call records. We resolve which
 * AGENT the call belongs to (src is the agent's ext on outbound, dst on inbound),
 * drop non-agent internal calls, and upsert into cc_cdr (dedup by uniqueid) — so
 * the manager metrics reflect REAL calls, not just app-logged ones.
 */
type RawCdr = { uniqueid?: string; calldate?: string; src?: string; dst?: string; duration?: number | string; billsec?: number | string; disposition?: string; recordingfile?: string };

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: string; rows?: RawCdr[] } | null;
  const token = String(body?.token ?? req.headers.get("x-call-token") ?? "");
  const expected = process.env.CALL_WEBHOOK_TOKEN || "";
  if (!safeEqual(token, expected)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: true, skipped: "no-supabase" });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const rows = Array.isArray(body?.rows) ? body!.rows! : [];
  if (!rows.length) return NextResponse.json({ ok: true, inserted: 0 });

  // Extension -> username map (agents only).
  const { data: agents } = await supabase
    .from("call_center_agents")
    .select("username, sip_extension")
    .not("sip_extension", "is", null);
  const extToUser = new Map<string, string>();
  for (const a of (agents || []) as Array<{ username: string; sip_extension: string }>) {
    if (a.sip_extension) extToUser.set(String(a.sip_extension), a.username);
  }
  // The Birdie agents' Odoo-phone extensions (10001005..13): their calls count for them too.
  for (const [ext, username] of Object.entries(ODOO_PHONE_EXTENSIONS)) {
    if (!extToUser.has(ext)) extToUser.set(ext, username);
  }

  const clean = (v: unknown) => String(v ?? "").trim();
  const out: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    const uniqueid = clean(r.uniqueid);
    if (!uniqueid) continue;
    const src = clean(r.src);
    const dst = clean(r.dst);
    let ext = "", direction = "", customer = "";
    if (extToUser.has(src)) { ext = src; direction = "out"; customer = dst; }
    else if (extToUser.has(dst)) { ext = dst; direction = "in"; customer = src; }
    else continue; // not an agent call

    const disposition = clean(r.disposition) || "UNKNOWN";
    // Inbound trunk/queue calls carry no real caller id (e.g. "iax_user") — store
    // only a genuine phone number, else null.
    const custClean = /^\+?\d{4,}$/.test(customer) ? customer : "";
    out.push({
      uniqueid,
      calldate: r.calldate ? new Date(String(r.calldate).replace(" ", "T") + "Z").toISOString() : null,
      agent_extension: ext,
      agent_username: extToUser.get(ext) ?? null,
      direction,
      customer_number: custClean || null,
      duration: Number(r.duration || 0),
      billsec: Number(r.billsec || 0),
      disposition,
      answered: disposition === "ANSWERED",
      recordingfile: clean(r.recordingfile) || null,
    });
  }

  if (!out.length) return NextResponse.json({ ok: true, inserted: 0, received: rows.length });
  const { error } = await supabase.from("cc_cdr").upsert(out, { onConflict: "uniqueid", ignoreDuplicates: true });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, upserted: out.length, received: rows.length });
}
