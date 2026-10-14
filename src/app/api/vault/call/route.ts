import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { callByCode, isOriginateConfigured } from "@/lib/vault-originate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/vault/call  { code } -> { ok }
 *
 * Two rules make this safe to expose to an agent:
 *  - the extension dialled is read from the caller's OWN agent row, never from
 *    the request, so nobody can ring someone else's handset; and
 *  - the response carries no number, not even on failure.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });
  if (!isOriginateConfigured()) {
    return NextResponse.json({ ok: false, error: "calling is not configured" }, { status: 503 });
  }

  let body: { code?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }

  const code = String(body.code || "").trim();
  if (!code) return NextResponse.json({ ok: false, error: "code required" }, { status: 400 });

  const { data: agent } = await getAgentByUsername(String(session.u));
  const ext = agent?.sip_extension ? String(agent.sip_extension) : "";
  if (!ext) {
    return NextResponse.json({ ok: false, error: "no extension on your account" }, { status: 409 });
  }

  const result = await callByCode({ code, agentExtension: ext });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error || "call failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, code: code.toUpperCase() });
}
