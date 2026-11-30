import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { isBirdieProductName } from "@/data/birdie-products";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { supportDb, supportRoster, pickSupportAgent, logEvent, openCaseFor, CaseError, type Actor } from "@/lib/support-cases";

/**
 * Renewals control (MC-SUP-01 phase 2, tasks 26-30): every renewal customer on one
 * page, handed out by the manager, worked by the agents, and closed as Paid only with
 * a receipt/invoice number (recorded for the manager to review). "Needs support" drops the customer into the
 * support lifecycle (In Progress) with their history.
 */

export type RenewalStatus = "pending" | "contacted" | "no_answer" | "paid" | "declined";
export type Renewal = {
  id: number;
  customer_phone: string;
  customer_name: string | null;
  device: string | null;
  product: string | null;
  plan: string | null;
  renewal_due: string | null;
  amount: number | null;
  owner_username: string | null;
  owner_name: string | null;
  assigned_at: string | null;
  status: RenewalStatus;
  invoice_ref: string | null;
  paid_at: string | null;
  paid_by: string | null;
  support_case_id: number | null;
  notes: string | null;
  updated_at: string;
};
const COLS = "id, customer_phone, customer_name, device, product, plan, renewal_due, amount, owner_username, owner_name, assigned_at, status, invoice_ref, paid_at, paid_by, support_case_id, notes, updated_at";

function db() {
  const c = supportDb();
  if (!c) throw new Error("database not configured");
  return c;
}

export async function listRenewals(actor: Actor) {
  let q = db().from("support_renewals").select(COLS).order("renewal_due", { ascending: true, nullsFirst: false }).limit(5000);
  if (!actor.manager) q = q.eq("owner_username", actor.username);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data || []) as Renewal[];
}

type ImportRow = { phone?: unknown; name?: unknown; device?: unknown; product?: unknown; plan?: unknown; due?: unknown; amount?: unknown };

/** Map loosely-named spreadsheet columns (Arabic or English) onto our fields. */
export function normalizeImportRows(raw: Record<string, unknown>[]): ImportRow[] {
  const pick = (r: Record<string, unknown>, keys: RegExp) => {
    const k = Object.keys(r).find((x) => keys.test(x.trim()));
    return k ? r[k] : undefined;
  };
  return raw.map((r) => ({
    phone: pick(r, /^(phone|mobile|number|رقم|الرقم|الجوال|الموبايل|رقم الجوال|رقم العميل)/i),
    name: pick(r, /^(name|customer|الاسم|اسم العميل|العميل)/i),
    device: pick(r, /^(device|model|الجهاز|الموديل|نوع الجهاز|اسم الجهاز)/i),
    product: pick(r, /^(product|المنتج|الخدمة)/i),
    plan: pick(r, /^(plan|package|الباقة|الاشتراك|النوع)/i),
    due: pick(r, /^(due|renewal|date|تاريخ|موعد|تاريخ التجديد)/i),
    amount: pick(r, /^(amount|price|المبلغ|السعر|القيمة)/i),
  }));
}

function toDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // Excel serial date.
    return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  }
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export async function importRenewals(rows: ImportRow[], actor: Actor, batch: string) {
  if (!actor.manager) throw new CaseError("manager_only", "استيراد التجديدات للمدير بس.");
  const clean: Record<string, unknown>[] = [];
  const skipped: { row: number; why: string }[] = [];
  rows.forEach((r, i) => {
    const phone = normalizeWhatsAppPhone(String(r.phone ?? ""));
    if (!phone) return skipped.push({ row: i + 2, why: "رقم غير صحيح" });
    const amount = r.amount == null || r.amount === "" ? null : Number(String(r.amount).replace(/[^\d.]/g, ""));
    clean.push({
      customer_phone: phone,
      customer_name: r.name ? String(r.name).trim() : null,
      device: r.device ? String(r.device).trim() : null,
      product: r.product ? String(r.product).trim() : null,
      plan: r.plan ? String(r.plan).trim() : null,
      renewal_due: toDate(r.due),
      amount: Number.isFinite(amount as number) ? amount : null,
      import_batch: batch,
      updated_at: new Date().toISOString(),
    });
  });
  let imported = 0;
  for (let i = 0; i < clean.length; i += 300) {
    const { error, count } = await db().from("support_renewals").upsert(clean.slice(i, i + 300), { onConflict: "customer_phone,renewal_due", count: "exact", ignoreDuplicates: false });
    if (error) {
      // The unique index is on coalesce(renewal_due); fall back to plain inserts row by row.
      for (const row of clean.slice(i, i + 300)) {
        const { error: e2 } = await db().from("support_renewals").insert(row);
        if (!e2) imported++;
        else skipped.push({ row: -1, why: `${row.customer_phone}: موجود قبل كده` });
      }
    } else imported += count ?? clean.slice(i, i + 300).length;
  }
  return { imported, skipped };
}

/** Manager hands renewals out: to one agent, or spread over the team (by turn or by load). */
export async function assignRenewals(opts: { ids: number[]; to?: string | null; auto?: boolean }, actor: Actor) {
  if (!actor.manager) throw new CaseError("manager_only", "توزيع التجديدات للمدير بس.");
  const roster = (await supportRoster()).filter((a) => a.role !== "manager" && a.status !== "paused" && a.status !== "inactive");
  if (!roster.length) throw new CaseError("no_agents", "مفيش موظفين دعم متاحين.");
  const now = new Date().toISOString();
  let done = 0;
  if (opts.to) {
    const ag = roster.find((a) => a.username === opts.to!.toLowerCase());
    if (!ag) throw new CaseError("bad_agent", "الموظف ده مش في فريق الدعم.");
    const { error } = await db().from("support_renewals").update({ owner_username: ag.username, owner_name: ag.name, assigned_at: now, assigned_by: actor.username, updated_at: now }).in("id", opts.ids);
    if (error) throw new Error(error.message);
    done = opts.ids.length;
    for (const id of opts.ids) await logEvent({ renewal_id: id, customer_phone: "-", kind: "renewal_assigned", actor_username: actor.username, actor_name: actor.name, to_agent: ag.username, to_agent_name: ag.name });
    return { assigned: done };
  }
  // Auto: fewest open renewals first, so a fresh list evens the team out.
  const { data: load } = await db().from("support_renewals").select("owner_username").in("status", ["pending", "contacted", "no_answer"]).not("owner_username", "is", null);
  const count = new Map(roster.map((a) => [a.username, 0]));
  for (const r of load || []) { const u = String(r.owner_username).toLowerCase(); if (count.has(u)) count.set(u, count.get(u)! + 1); }
  for (const id of opts.ids) {
    const ag = roster.reduce((b, a) => (count.get(a.username)! < count.get(b.username)! ? a : b), roster[0]);
    await db().from("support_renewals").update({ owner_username: ag.username, owner_name: ag.name, assigned_at: now, assigned_by: actor.username, updated_at: now }).eq("id", id);
    count.set(ag.username, count.get(ag.username)! + 1);
    done++;
  }
  return { assigned: done };
}

/** The device a renewal is on — one of the store's products (data/birdie-products), or none. */
export async function setRenewalDevice(id: number, device: string | null, actor: Actor) {
  const { data: r } = await db().from("support_renewals").select("id, customer_phone, owner_username, device").eq("id", id).maybeSingle();
  if (!r) throw new CaseError("not_found", "التجديد ده مش موجود.");
  if (!actor.manager && String(r.owner_username || "").toLowerCase() !== actor.username) throw new CaseError("not_yours", "التجديد ده مع موظف تاني.");
  const value = device ? String(device).trim() : null;
  if (value && !isBirdieProductName(value)) throw new CaseError("bad_device", "اختار جهاز من قايمة منتجات بيردي.");
  await db().from("support_renewals").update({ device: value, updated_at: new Date().toISOString() }).eq("id", id);
  await logEvent({ renewal_id: id, customer_phone: r.customer_phone as string, kind: "renewal_device", actor_username: actor.username, actor_name: actor.name, reason: `${r.device || "—"} ← ${value || "—"}` });
  return { ok: true };
}

export async function renewalAction(id: number, action: RenewalStatus | "needs_support", actor: Actor, opts: { invoice?: string | null; note?: string | null } = {}) {
  const { data: r } = await db().from("support_renewals").select(COLS).eq("id", id).maybeSingle();
  if (!r) throw new CaseError("not_found", "التجديد ده مش موجود.");
  const ren = r as Renewal;
  if (!actor.manager && String(ren.owner_username || "").toLowerCase() !== actor.username) throw new CaseError("not_yours", "التجديد ده مع موظف تاني.");
  const now = new Date().toISOString();

  if (action === "paid") {
    // Recorded as typed for the manager's review (the renewals live in another Odoo).
    const ref = String(opts.invoice || "").trim().replace(/\s+/g, " ").slice(0, 60);
    if (ref.length < 2) throw new CaseError("invoice_required", "لازم تكتب رقم الإيصال / الفاتورة.");
    await db().from("support_renewals").update({ status: "paid", invoice_ref: ref, paid_at: now, paid_by: actor.username, notes: opts.note ?? ren.notes, updated_at: now }).eq("id", id);
    await logEvent({ renewal_id: id, customer_phone: ren.customer_phone, kind: "renewal_paid", actor_username: actor.username, actor_name: actor.name, from_status: ren.status, to_status: "paid", ref, reason: opts.note || null });
    return { ok: true };
  }

  if (action === "needs_support") {
    // Into the support lifecycle, In Progress, with the renewal linked for history.
    const open = await openCaseFor(ren.customer_phone);
    let caseId = open?.id ?? null;
    if (!open) {
      const ownerIsSupport = (await supportRoster()).find((a) => a.username === String(ren.owner_username || "").toLowerCase() && !a.on_break);
      const agent = ownerIsSupport || (await pickSupportAgent());
      const { data: c, error } = await db()
        .from("support_cases")
        .insert({ customer_phone: ren.customer_phone, customer_name: ren.customer_name, instance: SUPPORT_INSTANCE, status: "in_progress", owner_username: agent?.username ?? null, owner_name: agent?.name ?? null, source: "renewal", renewal_id: id, opened_at: now, status_changed_at: now })
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      caseId = c?.id ?? null;
      await logEvent({ case_id: caseId, renewal_id: id, customer_phone: ren.customer_phone, kind: "opened", to_status: "in_progress", to_agent: agent?.username ?? null, to_agent_name: agent?.name ?? null, actor_username: actor.username, actor_name: actor.name, reason: "محتاج دعم فني بعد الدفع/التجديد" });
    }
    await db().from("support_renewals").update({ support_case_id: caseId, updated_at: now }).eq("id", id);
    return { ok: true, caseId };
  }

  if (!["pending", "contacted", "no_answer", "declined"].includes(action)) throw new CaseError("bad_action", "إجراء غير معروف.");
  await db().from("support_renewals").update({ status: action, notes: opts.note ?? ren.notes, updated_at: now }).eq("id", id);
  await logEvent({ renewal_id: id, customer_phone: ren.customer_phone, kind: "renewal_status", actor_username: actor.username, actor_name: actor.name, from_status: ren.status, to_status: action, reason: opts.note || null });
  return { ok: true };
}
