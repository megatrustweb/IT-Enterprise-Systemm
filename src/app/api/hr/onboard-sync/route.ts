import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";
import { odooListEmployees } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const DEFAULT_PASSWORD = "megatrust2026";

/**
 * POST /api/hr/onboard-sync
 * Onboarding bridge: every Odoo HR employee who has no system login yet gets one
 * created — auto username (m_<odoo id>) + default password + department mapping —
 * so a newly-HIRED person (from Recruitment → Create Employee) can sign in.
 * Idempotent: existing accounts (matched by email) are skipped.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  const isAdmin = String(session?.r || "").toLowerCase() === "admin" || canManageCallCenter(session);
  if (!session?.u || !isAdmin) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const employees = await odooListEmployees().catch(() => []);
  if (!employees.length) return NextResponse.json({ ok: true, created: 0, skipped: 0, note: "no Odoo employees" });

  // Existing system accounts (by email + username) and departments (by name).
  const { data: existing } = await supabase.from("employees").select("email, username");
  const emails = new Set((existing || []).map((e) => String((e as { email?: string }).email || "").trim().toLowerCase()).filter(Boolean));
  const usernames = new Set((existing || []).map((e) => String((e as { username?: string }).username || "").trim().toLowerCase()).filter(Boolean));

  const { data: depts } = await supabase.from("departments").select("id, name");
  const deptByName = new Map<string, number>();
  for (const d of depts || []) deptByName.set(String((d as { name: string }).name || "").trim().toLowerCase(), (d as { id: number }).id);

  let created = 0;
  let skipped = 0;
  const newAccounts: Array<{ name: string; username: string }> = [];

  for (const e of employees) {
    const email = String(e.work_email || "").trim().toLowerCase();
    // Need an email to key the account; skip anonymous/incomplete records and the
    // Odoo default/demo employees (example.com).
    if (!email || email.endsWith("@example.com")) { skipped += 1; continue; }
    if (emails.has(email)) { skipped += 1; continue; }

    // Unique username: m_<odooId>, then suffix if taken.
    let username = `m_${e.id}`;
    let n = 1;
    while (usernames.has(username.toLowerCase())) { n += 1; username = `m_${e.id}_${n}`; }
    usernames.add(username.toLowerCase());
    emails.add(email);

    // Ensure the department exists in our table (create by name if new).
    let departmentId: number | null = null;
    if (e.department) {
      const key = e.department.trim().toLowerCase();
      if (deptByName.has(key)) departmentId = deptByName.get(key)!;
      else {
        const { data: dNew } = await supabase.from("departments").insert({ name: e.department.trim() }).select("id").single();
        if (dNew) { departmentId = (dNew as { id: number }).id; deptByName.set(key, departmentId); }
      }
    }

    const { error } = await supabase.from("employees").insert({
      full_name: e.name,
      email,
      phone: e.work_phone || null,
      job_title: e.job_title || null,
      department_id: departmentId,
      username,
      password: DEFAULT_PASSWORD,
      employee_code: username,
    });
    if (error) { skipped += 1; continue; }
    created += 1;
    newAccounts.push({ name: e.name, username });
  }

  return NextResponse.json({ ok: true, created, skipped, defaultPassword: DEFAULT_PASSWORD, newAccounts: newAccounts.slice(0, 50) });
}
