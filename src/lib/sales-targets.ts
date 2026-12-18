import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionPayload } from "@/lib/session";
import { canManageCallCenter, isAdmin } from "@/lib/session";

/**
 * Birdie Sales Target Tracker — shared helpers.
 *
 * Data model lives in `supabase/sales_target_tracker.sql`:
 *   agent_sales · agent_sales_targets · sales_commission_tiers.
 *
 * Every number the agent counter and the management page show is derived here
 * from those tables; the "month" is the single partition key that makes the
 * monthly reset automatic (each month counts only its own rows).
 */

export type CommissionTier = {
  id: number;
  brand: string;
  min_sales: number;
  max_sales: number | null;
  rate_per_sale: number;
  active: boolean;
  sort: number;
};

export type AgentSummary = {
  agentUsername: string;
  displayName: string;
  month: string;
  target: number;
  confirmed: number;
  pending: number;
  commission: number;
  currency: string;
};

/** Service-role client — the ONLY way the app touches these RLS-locked tables. */
export function salesAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 'YYYY-MM' for the current month. Pass a Date for a specific month. */
export function saleMonth(d: Date = new Date()): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/** Accept a client-supplied month only if it is a real 'YYYY-MM', else current. */
export function normalizeMonth(input: unknown): string {
  const s = String(input ?? "").trim();
  return /^\d{4}-\d{2}$/.test(s) ? s : saleMonth();
}

/**
 * Commission for a number of CONFIRMED sales, by tier.
 * Each confirmed sale's 1-based rank earns the rate of the tier whose
 * [min_sales, max_sales] range contains it; max_sales null = open-ended.
 */
export function computeCommission(confirmed: number, tiers: CommissionTier[]): number {
  if (!confirmed || confirmed < 0) return 0;
  const sorted = tiers
    .filter((t) => t.active !== false)
    .sort((a, b) => a.min_sales - b.min_sales);
  let total = 0;
  for (const t of sorted) {
    const lo = Number(t.min_sales);
    const hi = t.max_sales == null ? Infinity : Number(t.max_sales);
    if (confirmed < lo) continue;
    const countInTier = Math.min(confirmed, hi) - lo + 1;
    if (countInTier > 0) total += countInTier * Number(t.rate_per_sale);
  }
  return Math.round(total);
}

export const BIRDIE_SALES_MANAGE_PATH = "/dashboard/birdie-sales-targets";

/**
 * May this session manage the Birdie sales targets page + its APIs?
 * Hoda (m_518) and Dr. Nessren run it; the system admin and a call-center
 * manager also qualify. Identity is the signed session only.
 */
export function canManageBirdieSales(session: SessionPayload | null): boolean {
  if (!session?.u) return false;
  if (isAdmin(session) || canManageCallCenter(session)) return true;
  const u = String(session.u).toLowerCase();
  return u === "m_518" || u === "dr.nessren" || u === "m_7003" || u === "reem.youssif";
}

/** Is this session a Birdie sales agent (so the counter applies to them)? */
export function isBirdieSalesSession(session: SessionPayload | null): boolean {
  if (!session?.u) return false;
  return String(session.b || "").toLowerCase() === "birdie";
}
