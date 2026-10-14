import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { setSystemToken } from "@/lib/messenger-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { token } — admin-only: store a System User token for page access.
 *
 * The alternative to the Facebook login button, and the better one here: the
 * token belongs to the business rather than to a person. The token itself is
 * never echoed back — only the system user's name and which scopes it carries.
 */
export async function POST(request: NextRequest) {
  if (readSession(request)?.r !== "admin") {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { token?: string } | null;
  const token = String(body?.token || "").trim();
  if (!token) {
    return NextResponse.json({ ok: false, message: "token is required" }, { status: 400 });
  }
  try {
    const result = await setSystemToken(token);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "token rejected by Meta";
    return NextResponse.json({ ok: false, message }, { status: 400 });
  }
}
