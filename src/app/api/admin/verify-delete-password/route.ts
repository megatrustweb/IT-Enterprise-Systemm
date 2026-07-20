import { NextResponse } from "next/server";
import { verifyAdminDeletePassword } from "@/lib/admin-delete-password";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/verify-delete-password  { password }
 * Checks the admin delete password WITHOUT performing any deletion. Used by view-only
 * actions (e.g. hiding a conversation from the inbox) that still require the guard.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const ok = verifyAdminDeletePassword(body?.password);
  return NextResponse.json({ ok });
}
