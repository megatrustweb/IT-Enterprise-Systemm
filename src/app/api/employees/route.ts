import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/employees — a lightweight name directory for pickers/autocomplete.
 * Returns just what a combobox needs (id, name, username, primary email), never
 * passwords. Any authenticated user may read it (the HR dashboard already shows
 * the same names to logged-in staff). Optional `?q=` filters by name server-side.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  let query = supabase
    .from("employees")
    .select("id, full_name, username, emails")
    .order("full_name", { ascending: true })
    .limit(2000);
  if (q) query = query.ilike("full_name", `%${q}%`);

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message, employees: [] }, { status: 502 });

  const employees = (data || []).map((e) => {
    const emails = Array.isArray((e as { emails?: unknown }).emails)
      ? ((e as { emails: Array<{ value?: string }> }).emails)
      : [];
    return {
      id: (e as { id: number | string }).id,
      full_name: String((e as { full_name?: string }).full_name || "").trim(),
      username: (e as { username?: string | null }).username || null,
      email: emails.find((x) => x?.value)?.value || null,
    };
  }).filter((e) => e.full_name);

  return NextResponse.json({ ok: true, employees, count: employees.length });
}
