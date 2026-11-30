import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { supportGuard, supportFail } from "@/lib/support-api";
import { listRenewals, importRenewals, assignRenewals, renewalAction, setRenewalDevice, normalizeImportRows, type RenewalStatus } from "@/lib/support-renewals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/support/renewals — the manager sees every renewal, an agent sees theirs. */
export async function GET(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    return NextResponse.json({ ok: true, manager: g.actor.manager, renewals: await listRenewals(g.actor) });
  } catch (err) {
    return supportFail(err);
  }
}

/**
 * POST /api/support/renewals
 *   { op: "import", fileBase64, filename }            manager — Excel/CSV of renewal customers
 *   { op: "assign", ids: number[], to? , auto? }      manager — to one agent, or spread by load
 *   { op: "action", id, action, invoice?, note? }     contacted | no_answer | declined | pending | paid | needs_support
 */
export async function POST(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.op === "import") {
      const raw = Buffer.from(String(b.fileBase64 || ""), "base64");
      if (!raw.length) return NextResponse.json({ ok: false, error: "الملف فاضي", error_en: "The file is empty" });
      const wb = XLSX.read(raw, { type: "buffer", cellDates: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const batch = `${String(b.filename || "import").slice(0, 60)} ${new Date().toISOString().slice(0, 16)}`;
      return NextResponse.json({ ok: true, ...(await importRenewals(normalizeImportRows(rows), g.actor, batch)) });
    }
    if (b.op === "assign") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isFinite);
      if (!ids.length) return NextResponse.json({ ok: false, error: "اختار عملاء الأول", error_en: "Select customers first" });
      return NextResponse.json({ ok: true, ...(await assignRenewals({ ids, to: (b.to as string) || null, auto: Boolean(b.auto) }, g.actor)) });
    }
    if (b.op === "device") {
      return NextResponse.json(await setRenewalDevice(Number(b.id), (b.device as string) || null, g.actor));
    }
    if (b.op === "action") {
      return NextResponse.json(await renewalAction(Number(b.id), b.action as RenewalStatus | "needs_support", g.actor, { invoice: (b.invoice as string) || null, note: (b.note as string) || null }));
    }
    return NextResponse.json({ ok: false, error: "طلب غير معروف", error_en: "Unknown request" }, { status: 400 });
  } catch (err) {
    return supportFail(err);
  }
}
