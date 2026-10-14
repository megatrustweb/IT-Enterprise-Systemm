import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/vault/sip-credentials -> { extension, password, websocket, domain }
 *
 * A browser softphone has to hold a SIP password; there is no way around that.
 * What we can control is who gets it. The extension is read from the CALLER'S OWN
 * agent row and the secret is looked up per-extension, so a session can only ever
 * obtain its own credential — unlike baking NEXT_PUBLIC_SIP_SECRET_* into the
 * bundle, where every visitor downloads every agent's password.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });

  const { data: agent } = await getAgentByUsername(String(session.u));
  const extension = agent?.sip_extension ? String(agent.sip_extension).replace(/\D/g, "") : "";
  if (!extension) {
    return NextResponse.json({ ok: false, error: "no extension on your account" }, { status: 409 });
  }

  const password = process.env[`SIP_SECRET_${extension}`]?.trim();
  if (!password) {
    return NextResponse.json(
      { ok: false, error: `no SIP secret configured for extension ${extension}` },
      { status: 503 },
    );
  }

  return NextResponse.json({
    ok: true,
    extension,
    password,
    websocket: process.env.SIP_WSS_URL?.trim() || "wss://wss.megatrust.live/ws",
    domain: process.env.SIP_DOMAIN?.trim() || "10.10.2.11",
    displayName: agent?.display_name || String(session.u),
  });
}
