import { NextRequest, NextResponse } from "next/server";
import { setModerationTarget, moderationTargetsSummary } from "@/lib/odoo";
import { fetchModerators } from "@/lib/moderation";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Setting (and viewing) every moderator's monthly target + commission % is a
// management action. The middleware floor only proves a caller is signed in;
// before this gate any agent could set their own commission. Managers/admins only.
function managerForbidden() {
  return NextResponse.json(
    { ok: false, error: "forbidden", message: "الصفحة دي للإدارة بس." },
    { status: 403 },
  );
}

/** GET → this-month target vs achieved + commission per moderator. */
export async function GET(request: NextRequest) {
  if (!canManageCallCenter(readSession(request))) return managerForbidden();
  try {
    const rows = await moderationTargetsSummary(await fetchModerators());
    return NextResponse.json({ ok: true, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "targets failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** POST { username, target, rate } → set a moderator's monthly target + commission %. */
export async function POST(request: NextRequest) {
  if (!canManageCallCenter(readSession(request))) return managerForbidden();
  try {
    const body = (await request.json()) as { username?: string; target?: number | string; rate?: number | string };
    const username = String(body.username || "").trim().toLowerCase();
    const mods = await fetchModerators();
    if (!username || !mods.some((m) => m.username === username)) {
      return NextResponse.json({ ok: false, error: "invalid moderator" }, { status: 400 });
    }
    const target = Math.max(0, Number(String(body.target ?? "").replace(/[^\d.]/g, "")) || 0);
    const rate = Math.max(0, Math.min(100, Number(String(body.rate ?? "").replace(/[^\d.]/g, "")) || 0));
    await setModerationTarget(username, target, rate);
    const rows = await moderationTargetsSummary(await fetchModerators());
    return NextResponse.json({ ok: true, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "save failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
