import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { checkCooldown, recordCallSuccess, COOLDOWN_DAYS } from "@/lib/call-cooldown-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/call-center/cooldown?phone=&brand=
 * Is this number under the "don't annoy the customer" 7-day cooldown?
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const phone = req.nextUrl.searchParams.get("phone") || "";
  const brand = (req.nextUrl.searchParams.get("brand") || "").toLowerCase();
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const status = await checkCooldown(brand, phone);
  return NextResponse.json({ ok: true, cooldownDays: COOLDOWN_DAYS, ...status });
}

/**
 * POST /api/call-center/cooldown  { phone, brand, answered, talkSeconds }
 * Called when a call ends; starts the cooldown only for a real conversation
 * (answered ≥ 50s) on a sales brand (Sanad is excluded inside the lib).
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as
    | { phone?: string; brand?: string; answered?: boolean; talkSeconds?: number }
    | null;
  const phone = String(body?.phone || "");
  const brand = String(body?.brand || "").toLowerCase();
  if (!phone || !brand) return NextResponse.json({ ok: false, error: "phone/brand required" }, { status: 400 });

  const answered = Boolean(body?.answered);
  const talkSeconds = Number(body?.talkSeconds || 0);
  if (!answered || talkSeconds < 50) return NextResponse.json({ ok: true, recorded: false });

  const uname = String(session.u).toLowerCase();
  const { data: agent } = await getAgentByUsername(uname);
  await recordCallSuccess({
    brand,
    phone,
    agentUsername: uname,
    agentName: agent?.display_name ?? session.n ?? null,
  });
  return NextResponse.json({ ok: true, recorded: true });
}
