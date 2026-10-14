import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { auditReveal, isVaultConfigured, phoneForCode } from "@/lib/phone-vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/vault/reveal  { code, reason? } -> { phone }
 *
 * The ONLY way back from a code to a number, and the one place the design's
 * promise can be broken — so it is admin-only, it refuses without a reason, and
 * every call is written to phone_vault_reveals before the number is returned. An
 * admin who reveals a thousand codes leaves a thousand rows behind.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });
  if (String(session.r || "").toLowerCase() !== "admin") {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  if (!isVaultConfigured()) {
    return NextResponse.json({ ok: false, error: "vault not configured" }, { status: 503 });
  }

  let body: { code?: string; reason?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }

  const code = String(body.code || "").trim();
  const reason = String(body.reason || "").trim();
  if (!code) return NextResponse.json({ ok: false, error: "code required" }, { status: 400 });
  if (reason.length < 8) {
    return NextResponse.json({ ok: false, error: "a reason of at least 8 characters is required" }, { status: 400 });
  }

  // Audit first: a reveal that fails to be recorded must not hand back a number.
  await auditReveal({
    code,
    username: String(session.u),
    reason,
    ip: req.headers.get("x-forwarded-for"),
  });

  const phone = await phoneForCode(code);
  if (!phone) return NextResponse.json({ ok: false, error: "unknown code" }, { status: 404 });
  return NextResponse.json({ ok: true, code: code.toUpperCase(), phone });
}
