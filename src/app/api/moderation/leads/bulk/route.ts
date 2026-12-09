import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { createModerationOpportunity } from "@/lib/odoo";
import { fetchModerators } from "@/lib/moderation";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ROWS = 1000;

/** Extract {name, phone} from a spreadsheet row (array of cells), tolerant of
 *  column order/extra columns: the phone is the digit-heavy cell. */
function parseRow(cells: unknown[]): { name: string; phone: string } | null {
  let phone = "";
  let name = "";
  for (const cell of cells) {
    const s = String(cell ?? "").trim();
    if (!s) continue;
    const digits = s.replace(/\D/g, "");
    if (!phone && digits.length >= 8 && digits.length <= 15) phone = digits;
    else if (!name && !/^\+?\d[\d\s()-]*$/.test(s)) name = s;
  }
  if (!phone) return null;
  return { name, phone };
}

/**
 * POST (multipart/form-data, field "file") — bulk-upload leads from an Excel/CSV
 * sheet. Each lead is distributed EQUALLY (round-robin) across the moderators,
 * seeded into their inbox, and logged as an Odoo opportunity on the Moderation
 * team assigned to them.
 */
export async function POST(request: NextRequest) {
  try {
    // Bulk-distributing leads across moderators is a manager/admin action, not
    // something any signed-in agent may trigger.
    if (!canManageCallCenter(readSession(request))) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof Blob)) {
      return NextResponse.json({ ok: false, error: "ارفع ملف إكسل (.xlsx) أو CSV" }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buf, { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return NextResponse.json({ ok: false, error: "الملف فارغ" }, { status: 400 });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });

    const mods = await fetchModerators();
    if (!mods.length) return NextResponse.json({ ok: false, error: "لا يوجد موديريتورون مؤهّلون للتوزيع" }, { status: 400 });

    const seen = new Set<string>();
    const leads: { name: string; phone: string }[] = [];
    for (const r of rows) {
      if (leads.length >= MAX_ROWS) break;
      const parsed = parseRow(Array.isArray(r) ? r : [r]);
      if (!parsed) continue;
      const phone = normalizeWhatsAppPhone(parsed.phone) || parsed.phone;
      if (seen.has(phone)) continue;
      seen.add(phone);
      leads.push({ name: parsed.name, phone });
    }

    if (!leads.length) {
      return NextResponse.json({ ok: false, error: "لم يتم العثور على أرقام صالحة في الملف" }, { status: 400 });
    }

    // EQUAL distribution: strict round-robin rotation across moderators.
    const distribution: Record<string, number> = {};
    let created = 0;
    for (let i = 0; i < leads.length; i++) {
      const mod = mods[i % mods.length];
      const { name, phone } = leads[i];
      try {
        await seedAssignedLeadIntoWhatsApp({ phone, name, agentUsername: mod.username });
        await createModerationOpportunity({ phone, name: name || phone, moderatorEmail: mod.email, description: "Bulk-uploaded lead (auto-distributed)" });
        created += 1;
        distribution[mod.name] = (distribution[mod.name] || 0) + 1;
      } catch {
        /* skip a bad row, keep going */
      }
    }

    return NextResponse.json({ ok: true, total: leads.length, created, distribution });
  } catch (error) {
    const message = error instanceof Error ? error.message : "bulk upload failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
