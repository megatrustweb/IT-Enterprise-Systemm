import { NextRequest, NextResponse } from "next/server";
import { createCrmDbRecord, resolveSuiteCrmAssignedUserId } from "@/lib/suitecrm-db";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ROWS = 2000;

/** Normalize an Excel header cell → lowercase, no spaces/underscores/punctuation. */
function normalizeHeader(header: string) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_\-./\\]+/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

type RawRow = Record<string, unknown>;

/** Map one raw Excel row (arbitrary Arabic/English headers) → SuiteCRM lead attributes. */
function mapLeadRow(row: RawRow): Record<string, unknown> | null {
  const norm: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined || value === null) continue;
    norm[normalizeHeader(key)] = String(value).trim();
  }

  const pick = (...aliases: string[]) => {
    for (const alias of aliases) {
      const v = norm[alias];
      if (v !== undefined && v !== "") return v;
    }
    return "";
  };

  let firstName = pick("firstname", "الاسمالاول", "الاسماول");
  let lastName = pick("lastname", "الاسمالاخير", "اللقب", "العائله");
  const fullName = pick("name", "fullname", "leadname", "الاسم", "اسم", "العميل", "اسمالعميل", "الاسمكامل");

  if (!firstName && !lastName && fullName) {
    const parts = fullName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      firstName = parts[0];
      lastName = parts.slice(1).join(" ");
    } else {
      lastName = fullName;
    }
  }

  const phoneMobile = pick(
    "phonemobile", "mobile", "phone", "رقم", "الرقم", "موبايل", "الموبايل",
    "تليفون", "التليفون", "الهاتف", "هاتف", "جوال", "الجوال", "whatsapp", "الواتساب", "واتساب",
  );
  const phoneWork = pick("phonework", "workphone", "تليفونالعمل", "هاتفالعمل");
  const city = pick("city", "primaryaddresscity", "المدينه", "مدينه", "العنوان", "المنطقه");
  const leadSource = pick("leadsource", "source", "المصدر", "مصدر");
  const status = pick("status", "الحاله", "حاله");
  const description = pick("description", "notes", "note", "ملاحظات", "ملاحظه", "تفاصيل", "التفاصيل");

  const hasIdentity = firstName || lastName || phoneMobile;
  if (!hasIdentity) return null;

  const attributes: Record<string, unknown> = {
    first_name: firstName,
    last_name: lastName || firstName || "Lead",
    status: status || "New",
    lead_source: leadSource || "Excel Import",
  };
  if (phoneMobile) attributes.phone_mobile = phoneMobile;
  if (phoneWork) attributes.phone_work = phoneWork;
  if (city) attributes.primary_address_city = city;
  if (description) attributes.description = description;

  return attributes;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const body = (await request.json()) as {
      rows?: RawRow[];
      agentUsername?: string | null;
      suiteCrmUserId?: string | null;
    };

    const agentUsername = String(
      body.agentUsername || request.headers.get("x-ops-username") || "",
    ).trim();
    const assignedUserId = resolveSuiteCrmAssignedUserId(
      agentUsername || "m_5000",
      body.suiteCrmUserId || request.headers.get("x-suitecrm-user-id"),
    );

    if (!assignedUserId) {
      return NextResponse.json(
        {
          ok: false,
          message: "لا يوجد أجنت مرتبط بـ SuiteCRM لتوزيع الليدز عليه. اختر أجنت مسؤول.",
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) {
      return NextResponse.json(
        { ok: false, message: "الملف لا يحتوي على أي صفوف.", durationMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (rows.length > MAX_ROWS) {
      return NextResponse.json(
        {
          ok: false,
          message: `الحد الأقصى ${MAX_ROWS} ليد في المرة الواحدة (الملف يحتوي على ${rows.length}).`,
          durationMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    let created = 0;
    let skipped = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (let index = 0; index < rows.length; index += 1) {
      const attributes = mapLeadRow(rows[index]);
      if (!attributes) {
        skipped += 1;
        continue;
      }
      try {
        const record = await createCrmDbRecord("leads", attributes, { assignedUserId });
        created += 1;
        // Surface each imported lead in the assigned agent's WhatsApp inbox.
        if (agentUsername) {
          await seedAssignedLeadIntoWhatsApp({
            phone: String(record.attributes?.phone || attributes.phone_mobile || ""),
            name: String(record.attributes?.name || ""),
            agentUsername,
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "insert failed";
        errors.push({ row: index + 2, message }); // +2: header row + 1-based
      }
    }

    return NextResponse.json({
      ok: true,
      created,
      skipped,
      failed: errors.length,
      total: rows.length,
      assignedUserId,
      errors: errors.slice(0, 20),
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM lead import error";
    console.error("[API /api/crm/leads/import POST]", message);

    return NextResponse.json(
      { ok: false, message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}
