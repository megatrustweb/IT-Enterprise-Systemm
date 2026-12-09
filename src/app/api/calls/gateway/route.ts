import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { safeEqual } from "@/lib/safe-compare";
import { readSession } from "@/lib/session";
import {
  normaliseGatewayRow,
  type RawGatewayRow,
} from "@/lib/gateway-calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/calls/gateway   { token, rows: [...] }
 *
 * The analog gateway's own call log. /api/calls/cdr already takes the PBX's
 * CDR, but it answers a different question: it keeps only calls it can tie to
 * an agent extension and drops everything else, because it feeds the manager's
 * per-agent metrics. This one keeps every row, because the question here is
 * what went through the line — including the calls no agent ever touched.
 *
 * It also carries what only the gateway knows: which physical port the call
 * used. The PBX sees a trunk and nothing below it, so if Port4 dies every
 * inbound call stops and nothing in the PBX's own data would say why.
 *
 * Authenticated with CALL_WEBHOOK_TOKEN, the same shared secret the PBX
 * already uses — the sender is a cron on the PBX, not a browser.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { token?: string; rows?: RawGatewayRow[]; device?: string; source?: string }
    | null;

  const token = String(body?.token ?? req.headers.get("x-call-token") ?? "");
  const expected = process.env.CALL_WEBHOOK_TOKEN || "";
  if (!expected || !safeEqual(token, expected)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const rows = Array.isArray(body?.rows) ? body!.rows! : [];
  if (!rows.length) return NextResponse.json({ ok: true, received: 0, stored: 0 });

  const device = String(body?.device || "ta410").trim().slice(0, 40) || "ta410";
  const source = body?.source === "history" ? "history" : "live";

  const clean: ReturnType<typeof normaliseGatewayRow>[] = [];
  let skipped = 0;
  for (const r of rows) {
    const row = normaliseGatewayRow(r, device, source);
    if (row) clean.push(row);
    else skipped += 1;
  }
  if (!clean.length) {
    return NextResponse.json({ ok: true, received: rows.length, stored: 0, skipped });
  }

  // The device has no call id, so the fingerprint is what makes a re-send safe:
  // the same call sent twice collapses onto the same row instead of doubling the
  // log. ignoreDuplicates keeps the first copy, which is the one with the
  // original source label.
  const { error } = await supabase
    .from("gateway_calls")
    .upsert(clean, { onConflict: "fingerprint", ignoreDuplicates: true });

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, received: rows.length, stored: clean.length, skipped });
}

/**
 * GET /api/calls/gateway — the log itself, for the page.
 *
 * Search, filters and paging all happen in the database: the log is small today
 * but it only grows, and a page that pulls everything and filters in the browser
 * stops working exactly when the data becomes worth searching.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const p = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(p.get("limit") ?? 200), 1), 2000);
  const offset = Math.max(Number(p.get("offset") ?? 0), 0);

  let q = supabase
    .from("gateway_calls")
    .select(
      "started_at,src,dst,direction,port,duration,billsec,disposition,device,extension,rang,answered",
      { count: "exact" },
    )
    .order("started_at", { ascending: false })
    .range(offset, offset + limit - 1);

  const search = (p.get("search") || "").replace(/\D/g, "");
  if (search) q = q.or(`src.ilike.%${search}%,dst.ilike.%${search}%`);

  const direction = p.get("direction");
  if (direction === "inbound" || direction === "outbound") q = q.eq("direction", direction);

  const port = (p.get("port") || "").trim();
  if (port) q = q.eq("port", port);

  // One or more extensions, comma separated. A call belongs to an extension if
  // that extension DIALLED it, ANSWERED it, or was RUNG by it — the last one
  // matters most: over eight days in October thirty-four inbound calls rang
  // both agents, nobody picked up, and filtering on the answerer alone showed
  // an empty page. A missed call is the manager's business precisely because
  // it was missed.
  const ext = (p.get("extension") || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^\d{2,8}$/.test(x));
  if (ext.length) {
    // `rang` is a comma-joined list, so each extension is matched as a word to
    // keep 120 from also matching 1203 or 10120.
    // The patterns themselves contain commas, which is what PostgREST splits an
    // or() on — unquoted they would each be read as several broken clauses and
    // the filter would quietly return the wrong set. Quoting keeps them whole.
    const clauses = ext.flatMap((e) => [
      `extension.eq.${e}`,
      `rang.eq.${e}`,
      `rang.like."${e},%"`,
      `rang.like."%,${e}"`,
      `rang.like."%,${e},%"`,
    ]);
    q = q.or(clauses.join(","));
  }

  const result = (p.get("result") || "").trim().toUpperCase();
  if (result) q = q.eq("disposition", result);

  const from = (p.get("from") || "").trim();
  if (from) q = q.gte("started_at", `${from}T00:00:00Z`);
  const to = (p.get("to") || "").trim();
  if (to) q = q.lte("started_at", `${to}T23:59:59Z`);

  const { data, error, count } = await q;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, total: count ?? 0, rows: data ?? [] });
}
