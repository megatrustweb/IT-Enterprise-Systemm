import { NextRequest, NextResponse } from "next/server";
import {
  fetchCrmDbRecordById,
  resolveSuiteCrmAssignedUserId,
  softDeleteCrmDbRecord,
  updateCrmDbRecord,
} from "@/lib/suitecrm-db";
import { purgeCustomerFromWhatsApp, seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { getDeletePasswordFromRequest, verifyAdminDeletePassword } from "@/lib/admin-delete-password";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Admin lead operations from the CRM Hub — NOT owner-scoped, so a manager can
 * reassign or edit ANY lead. PATCH reassigns (and/or edits) the lead in SuiteCRM.
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    const { id } = await context.params;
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
    const record = await updateCrmDbRecord("leads", id, attributes, {});

    // Assigning to an agent → surface the lead in their WhatsApp inbox.
    if (body.agentUsername) {
      await seedAssignedLeadIntoWhatsApp({
        phone: String(record.attributes?.phone || ""),
        name: String(record.attributes?.name || ""),
        agentUsername: String(body.agentUsername),
      });
    }

    return NextResponse.json({ ok: true, record, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM lead update error";
    console.error("[API /api/crm/leads/[id] PATCH]", message);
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

    const { id } = await context.params;

    // Capture the phone first so we can remove it from WhatsApp too.
    let phone = "";
    try {
      const rec = await fetchCrmDbRecordById("leads", id, {});
      phone = String(rec.attributes?.phone || "");
    } catch {
      /* record may already be gone */
    }

    const result = await softDeleteCrmDbRecord("leads", id);

    // Deleting a lead also removes it from the agent's WhatsApp inbox.
    if (phone) await purgeCustomerFromWhatsApp(phone);

    return NextResponse.json({ ok: true, ...result, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM lead delete error";
    console.error("[API /api/crm/leads/[id] DELETE]", message);
    return NextResponse.json(
      { ok: false, message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}
