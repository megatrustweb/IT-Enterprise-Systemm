import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { readSession } from "@/lib/session";
import { metaAuthorizeUrl } from "@/lib/messenger-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — admin-only: send the admin to Facebook's consent screen for page access. */
export async function GET(request: NextRequest) {
  if (readSession(request)?.r !== "admin") {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const state = randomBytes(24).toString("hex");
  const url = metaAuthorizeUrl(state);
  if (!url) {
    return NextResponse.json(
      { ok: false, message: "META_APP_ID / WHATSAPP_CLOUD_APP_SECRET are not configured on the server" },
      { status: 500 },
    );
  }
  const res = NextResponse.redirect(url);
  // CSRF guard: the callback must come back with the same random state.
  res.cookies.set("meta_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    path: "/api/messenger/oauth",
    maxAge: 600,
  });
  return res;
}
