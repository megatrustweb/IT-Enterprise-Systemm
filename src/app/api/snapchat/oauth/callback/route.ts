import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { exchangeSnapCode } from "@/lib/snapchat-leads";
import { safeEqual } from "@/lib/safe-compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = "/dashboard/admin/snapchat";

/** GET — Snap redirects here with ?code&state after the admin approves access. */
export async function GET(request: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`${PAGE}?${q}`, request.nextUrl.origin));
    res.cookies.delete({ name: "snap_oauth_state", path: "/api/snapchat/oauth" });
    return res;
  };

  if (readSession(request)?.r !== "admin") return back("error=admin_only");

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return back(`error=${encodeURIComponent(p.get("error") || "denied")}`);

  const state = p.get("state") || "";
  const expected = request.cookies.get("snap_oauth_state")?.value || "";
  if (!safeEqual(state, expected)) return back("error=bad_state");

  const code = p.get("code");
  if (!code) return back("error=no_code");

  try {
    await exchangeSnapCode(code);
    return back("connected=1");
  } catch (error) {
    const message = error instanceof Error ? error.message : "token exchange failed";
    console.warn("[Snap OAuth] exchange failed:", message);
    return back(`error=${encodeURIComponent(message)}`);
  }
}
