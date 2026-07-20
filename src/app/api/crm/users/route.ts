import { NextRequest, NextResponse } from "next/server";
import { createSuiteCrmUser, listSuiteCrmUsers } from "@/lib/suitecrm-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/crm/users — list SuiteCRM users (id + data). */
export async function GET() {
  const startedAt = Date.now();
  try {
    const users = await listSuiteCrmUsers();
    return NextResponse.json({ ok: true, users, count: users.length, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM users error";
    console.error("[API /api/crm/users GET]", message);
    return NextResponse.json({ ok: false, message, users: [] }, { status: 502 });
  }
}

/** POST /api/crm/users — create a new SuiteCRM user, returns the new id. */
export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = (await request.json()) as {
      userName?: string;
      firstName?: string;
      lastName?: string;
      status?: string;
      isAdmin?: boolean;
    };

    if (!String(body.userName || "").trim()) {
      return NextResponse.json(
        { ok: false, message: "اسم المستخدم مطلوب." },
        { status: 400 },
      );
    }

    const created = await createSuiteCrmUser({
      userName: String(body.userName || "").trim(),
      firstName: body.firstName,
      lastName: body.lastName,
      status: body.status,
      isAdmin: Boolean(body.isAdmin),
    });

    return NextResponse.json({ ok: true, ...created, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM user create error";
    console.error("[API /api/crm/users POST]", message);
    return NextResponse.json({ ok: false, message }, { status: 502 });
  }
}
