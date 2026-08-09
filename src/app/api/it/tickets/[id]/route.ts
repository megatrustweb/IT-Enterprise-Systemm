import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionHasCap } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getServiceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    return null;
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    // Server-side authorization (was previously OPEN to anyone).
    const session = readSession(req);
    if (!(await sessionHasCap(session, "it.tickets.delete"))) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    const { id } = await context.params;
    const ticketId = Number(id);

    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid ticket id" }, { status: 400 });
    }

    const supabase = getServiceClient();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
        { status: 500 },
      );
    }

    const { error } = await supabase.from("it_tickets").delete().eq("id", ticketId);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, deletedId: ticketId });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to delete ticket";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
