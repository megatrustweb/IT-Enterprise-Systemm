import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { upsertQueueLeads } from "@/lib/agent-lead-queue-db";
import { ensureOdooLeadForWhatsApp } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_ROWS = 2000;

/** Extract {name, phone} from a spreadsheet row, tolerant of column order — the
 *  phone is the digit-heavy cell, the name is the first non-numeric cell. */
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
 * POST (multipart/form-data, field "file") — the agent uploads their OWN leads
 * from an Excel/CSV sheet. Each row is added to their dialing queue AND pushed to
 * their Odoo (a CRM lead on their team, attributed to them). Idempotent per number.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  const uname = String(session?.u || "").toLowerCase();
  if (!uname) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const { data: agent } = await getAgentByUsername(uname);
  const brand = agent?.brand ?? null;

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob)) {
      return NextResponse.json({ ok: false, error: "ارفع ملف إكسل (.xlsx) أو CSV" }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buf, { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return NextResponse.json({ ok: false, error: "الملف فارغ" }, { status: 400 });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });

    const seen = new Set<string>();
    const leads: { name: string; phone: string }[] = [];
    for (const r of rows) {
      if (leads.length >= MAX_ROWS) break;
      const parsed = parseRow(Array.isArray(r) ? r : [r]);
      if (!parsed) continue;
      if (seen.has(parsed.phone)) continue;
      seen.add(parsed.phone);
      leads.push(parsed);
    }
    if (!leads.length) {
      return NextResponse.json({ ok: false, error: "لم يتم العثور على أرقام صالحة في الملف" }, { status: 400 });
    }

    // 1) Add to the agent's dialing queue.
    const { inserted } = await upsertQueueLeads(uname, brand, leads);

    // 2) Mirror into their Odoo (best-effort, in the background — never blocks the
    //    upload response). One CRM lead per number, on their team, attributed.
    if (agent?.email) {
      void (async () => {
        for (const l of leads) {
          await ensureOdooLeadForWhatsApp({
            phone: l.phone,
            name: l.name || null,
            brand,
            agentEmail: agent.email,
            agentName: agent.display_name,
            channelLabel: "", // uploaded lead, not a WhatsApp chat
          }).catch(() => null);
        }
      })();
    }

    return NextResponse.json({ ok: true, total: leads.length, inserted });
  } catch (error) {
    const message = error instanceof Error ? error.message : "import failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
