import { NextRequest, NextResponse } from "next/server";
import {
  fetchCrmDbRecordById,
  normalizeCrmModule,
  resolveSuiteCrmAssignedUserId,
  softDeleteCrmDbRecord,
  updateCrmDbRecord,
} from "@/lib/suitecrm-db";
import { purgeCustomerFromWhatsApp, seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { getDeletePasswordFromRequest, verifyAdminDeletePassword } from "@/lib/admin-delete-password";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    module: string;
    id: string;
  }>;
};

/**
 * Admin CRM-hub record operations (any module) — NOT owner-scoped, so a manager
 * can reassign, edit (e.g. status), or delete ANY record.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    const { module: moduleParam, id } = await context.params;
    const module = normalizeCrmModule(moduleParam);
    const body = (await request.json()) as {
      agentUsername?: string | null;
      attributes?: Record<string, unknown>;
    };

    const attributes: Record<string, unknown> = { ...(body.attributes || {}) };

    if (body.agentUsername) {
      const newAssigned = resolveSuiteCrmAssignedUserId(body.agentUsername, null);
      if (!newAssigned) {
        return NextResponse.json(
          {
            ok: false,
            message: "هذا اليوزر غير مرتبط بـ SuiteCRM، لا يمكن التعيين له.",
            durationMs: Date.now() - startedAt,
          },
          { status: 400 },
        );
      }
      attributes.assigned_user_id = newAssigned;
    }

    // Empty options => update by id only (admin, no owner scoping).
    const record = await updateCrmDbRecord(module, id, attributes, {});

    // Assigning a lead to an agent → also surface it in the agent's WhatsApp inbox.
    if (module === "leads" && body.agentUsername) {
      await seedAssignedLeadIntoWhatsApp({
        phone: String(record.attributes?.phone || ""),
        name: String(record.attributes?.name || ""),
        agentUsername: String(body.agentUsername),
      });
    }

    return NextResponse.json({ ok: true, record, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM update error";
    console.error("[API /api/crm/[module]/[id] PATCH]", message);
    return NextResponse.json(
      { ok: false, message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    // Deleting anything requires the admin delete password.
    if (!verifyAdminDeletePassword(getDeletePasswordFromRequest(_request))) {
      return NextResponse.json(
        { ok: false, error: "DELETE_PASSWORD_REQUIRED", message: "باسورد المسح غير صحيح." },
        { status: 403 },
      );
    }

    const { module: moduleParam, id } = await context.params;
    const module = normalizeCrmModule(moduleParam);

    // For leads, capture the phone first to also remove it from WhatsApp.
    let phone = "";
    if (module === "leads") {
      try {
        const rec = await fetchCrmDbRecordById("leads", id, {});
        phone = String(rec.attributes?.phone || "");
      } catch {
        /* record may already be gone */
      }
    }

    const result = await softDeleteCrmDbRecord(module, id);

    if (module === "leads" && phone) await purgeCustomerFromWhatsApp(phone);

    return NextResponse.json({ ok: true, ...result, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM delete error";
    console.error("[API /api/crm/[module]/[id] DELETE]", message);
    return NextResponse.json(
      { ok: false, message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}
