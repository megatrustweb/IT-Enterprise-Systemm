import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { ensureOdooUserForEmail } from "@/lib/odoo";
import { buildOdooSsoUrl, odooLangFor } from "@/lib/odoo-sso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/odoo/embed-url?path=/web#action=...
 * Returns a signed SSO URL that logs the CURRENT system user into the embedded
 * Odoo as themselves and lands on `path`. Falls back to the plain Odoo URL (a
 * normal login) when we can't resolve an Odoo account for them.
 */
export async function GET(req: NextRequest) {
  try {
    const path = req.nextUrl.searchParams.get("path") || "/web";
    const safePath = path.startsWith("/") ? path : "/web";
    // The page's language (?lang=ar|en): Odoo opens in the same one.
    const lang = odooLangFor(req.nextUrl.searchParams.get("lang"));

    const session = readSession(req);
    if (!session?.u) {
      return NextResponse.json({ ok: true, url: buildOdooSsoUrl(null, safePath) });
    }

    // Resolve the agent's login email (their Odoo login).
    let email: string | null = null;
    try {
      const { data: agent } = await getAgentByUsername(String(session.u));
      email = agent?.email ?? null;
    } catch {
      /* no agent row — fall through */
    }

    if (!email) {
      return NextResponse.json({ ok: true, url: buildOdooSsoUrl(null, safePath) });
    }

    // Make sure they have an Odoo user (create on first use), then sign the SSO.
    await ensureOdooUserForEmail({ name: session.n || email, email }).catch(() => null);

    return NextResponse.json({ ok: true, url: buildOdooSsoUrl(email, safePath, undefined, lang) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "embed-url failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
