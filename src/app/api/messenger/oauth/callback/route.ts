import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { exchangeMetaCode } from "@/lib/messenger-pages";
import { safeEqual } from "@/lib/safe-compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE = "/dashboard/admin/messenger";

/** GET — Facebook redirects here with ?code&state once the admin approves access. */
export async function GET(request: NextRequest) {
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`${PAGE}?${q}`, request.nextUrl.origin));
    res.cookies.delete({ name: "meta_oauth_state", path: "/api/messenger/oauth" });
    return res;
  };

  if (readSession(request)?.r !== "admin") return back("error=admin_only");

  const p = request.nextUrl.searchParams;
  // Facebook returns error_description on a denial, which says more than the code.
  if (p.get("error")) {
    const why = p.get("error_description") || p.get("error") || "denied";
    return back(`error=${encodeURIComponent(why)}`);
  }

  const state = p.get("state") || "";
  const expected = request.cookies.get("meta_oauth_state")?.value || "";
  if (!safeEqual(state, expected)) return back("error=bad_state");

  const code = p.get("code");
  if (!code) return back("error=no_code");

  try {
    await exchangeMetaCode(code);
    return back("connected=1");
  } catch (error) {
    const message = error instanceof Error ? error.message : "token exchange failed";
    console.warn("[Messenger OAuth] exchange failed:", message);
    return back(`error=${encodeURIComponent(message)}`);
  }
}
