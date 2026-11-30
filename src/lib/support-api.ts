import { NextResponse, type NextRequest } from "next/server";
import { readSession, canReadSupport, type SessionPayload } from "@/lib/session";
import { actorFrom, CaseError, type Actor } from "@/lib/support-cases";

/** Every /api/support/* route: a support-team member (or the admin); `manager` narrows it. */
export function supportGuard(
  request: NextRequest,
  opts: { manager?: boolean } = {},
): { res: NextResponse | null; session: SessionPayload; actor: Actor } {
  const session = readSession(request);
  const denied = (status: number, error: string) => ({
    res: NextResponse.json({ ok: false, error, error_en: status === 403 ? "Manager only" : "Not allowed" }, { status }),
    session: session as SessionPayload,
    actor: { username: "", name: null, manager: false, admin: false } as Actor,
  });
  if (!session || !canReadSupport(session)) return denied(401, "unauthorized");
  const actor = actorFrom(session);
  if (opts.manager && !actor.manager) return denied(403, "للمدير بس");
  return { res: null, session, actor };
}

/** A refused action is a 200 with ok:false + an Arabic message the UI shows as-is. */
export function supportFail(err: unknown) {
  if (err instanceof CaseError) return NextResponse.json({ ok: false, code: err.code, error: err.message, error_en: err.en }, { status: 200 });
  const message = err instanceof Error ? err.message : "error";
  console.error("[support api]", message);
  return NextResponse.json({ ok: false, error: "حصلت مشكلة — جرّب تاني.", error_en: "Something went wrong — try again." }, { status: 500 });
}
