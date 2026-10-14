import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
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

  // The session cookie stays valid on purpose: the person at the keyboard just
  // proved they know the old password, and signing them out of the device they
  // are holding only sends them back to the login screen to type the new one.
  return NextResponse.json({ ok: true, message: "تم تغيير الباسورد بنجاح." });
}
