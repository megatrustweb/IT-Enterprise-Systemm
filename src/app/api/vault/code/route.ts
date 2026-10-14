import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { codeForPhone, isVaultConfigured, lookupCode } from "@/lib/phone-vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/vault/code  { phone, prefix?, createIfMissing? } -> { code }
 *
 * One-way on purpose: it turns a number into a code and never the other way, so
 * even a stolen session on this route cannot read the customer database back.
 * The reverse lives in /api/vault/reveal behind the admin gate.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });
  if (!isVaultConfigured()) {
    return NextResponse.json({ ok: false, error: "vault not configured" }, { status: 503 });
  }

  let body: { phone?: string; prefix?: string; createIfMissing?: boolean };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }

  const phone = String(body.phone || "");
  if (!phone.replace(/\D/g, "")) {
    return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });
  }

  if (body.createIfMissing === false) {
    const code = await lookupCode(phone);
    return NextResponse.json({ ok: true, code });
  }

  const { code, error } = await codeForPhone(phone, { prefix: body.prefix });
  if (!code) return NextResponse.json({ ok: false, error: error || "vault failed" }, { status: 500 });
  return NextResponse.json({ ok: true, code });
}
