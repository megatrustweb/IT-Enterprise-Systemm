import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, signSession, sessionCookieOptions } from "@/lib/session";
import { hitRateLimit, isRateLimited, clearRateLimit, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Matches the CHECK inside change_employee_password, so the two cannot drift. */
const MIN_LENGTH = 6;

/** Five wrong current-passwords in fifteen minutes is someone guessing. */
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const KEY = "pwchange:";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/account/password  { current, next }
 *
 * An employee changes their OWN password. The username comes from the signed
 * session and is never read from the request — otherwise anyone signed in could
 * change anyone else's password by typing their name.
 *
 * The work happens inside change_employee_password (SECURITY DEFINER), so this
 * route never hashes anything and the new password lives in the app only for the
 * length of one request. That function also clears the legacy plaintext column
 * for the account, which closes the second login door one employee at a time.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const me = String(session.u).toLowerCase();
  const gate = isRateLimited(KEY + me, MAX_ATTEMPTS);
  if (!gate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: "too_many_attempts",
        message: "محاولات كثيرة. برجاء المحاولة بعد قليل.",
        retryAfter: gate.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(gate.retryAfter) } },
    );
  }

  const body = (await req.json().catch(() => null)) as
    | { current?: string; next?: string }
    | null;

  const current = String(body?.current ?? "");
  const next = String(body?.next ?? "");

  if (!current || !next) {
    return NextResponse.json(
      { ok: false, error: "missing", message: "اكتب الباسورد الحالى والجديد." },
      { status: 400 },
    );
  }
  if (next.length < MIN_LENGTH) {
    return NextResponse.json(
      { ok: false, error: "too_short", message: `الباسورد الجديد لازم يكون ${MIN_LENGTH} حروف على الأقل.` },
      { status: 400 },
    );
  }

  const supabase = admin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });
  }

  const { data, error } = await supabase.rpc("change_employee_password", {
    p_username: me,
    p_current: current,
    p_new: next,
  });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const row = Array.isArray(data) && data.length ? (data[0] as { ok?: boolean; reason?: string }) : null;

  if (!row?.ok) {
    // Count a wrong CURRENT password against the limiter; a too-short or repeated
    // new password is a typo by someone who already proved who they are, not a guess.
    if (row?.reason === "wrong_current") {
      hitRateLimit(KEY + me, MAX_ATTEMPTS, WINDOW_MS);
    }
    const message =
      row?.reason === "wrong_current"
        ? "الباسورد الحالى غلط."
        : row?.reason === "same_as_current"
          ? "الباسورد الجديد لازم يكون مختلف عن الحالى."
          : row?.reason === "too_short"
            ? `الباسورد الجديد لازم يكون ${MIN_LENGTH} حروف على الأقل.`
            : "تعذّر تغيير الباسورد.";
    return NextResponse.json({ ok: false, error: row?.reason || "failed", message }, { status: 400 });
  }

  clearRateLimit(KEY + me);

  // Immediately retire this account's OTHER sessions (owner's decision, 6 Dec). A
  // self-service password change now stamps sessions_valid_after = now() — the same
  // column the manager flow and middleware already use — so every cookie issued
  // before this instant stops working within the middleware's 60s cache. A forgotten
  // or shared login therefore dies the moment its password changes, instead of
  // lingering until the manager next opens their team page. Best-effort: this must
  // never fail a password change that already succeeded, and only agents carry the
  // column (a pure-employee admin simply keeps their other sessions until expiry).
  const { error: signoutErr } = await supabase
    .from("call_center_agents")
    .update({ sessions_valid_after: new Date().toISOString() })
    .eq("username", me);
  if (signoutErr) {
    console.warn(`[account/password] other sessions of ${me} not retired: ${signoutErr.message}`);
  }

  // The device at this keyboard keeps working: the person just proved they know the
  // old password, so signing THEM out would only bounce them to /login to type the
  // new one. Re-issue this one cookie with a fresh issued-at (just past the stamp
  // above), carrying the same identity — so only the OTHER sessions fall.
  const res = NextResponse.json({ ok: true, message: "تم تغيير الباسورد بنجاح." });
  const fresh = signSession({
    u: session.u,
    n: session.n,
    r: session.r,
    t: session.t,
    b: session.b,
    ar: session.ar,
  });
  if (fresh) {
    res.cookies.set({ ...sessionCookieOptions(req.nextUrl.protocol === "https:"), value: fresh });
  }
  return res;
}
