import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { acquireLock, releaseLock, locksEnabled } from "@/lib/whatsapp-locks-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/lock  { phone, instance, action: "acquire" | "heartbeat" | "release" }
 *
 * Identity is taken from the signed session, never the body — otherwise one agent
 * could hold a conversation under another's name. "acquire" and "heartbeat" are the
 * same atomic call: it refreshes the hold if you have it, or reports who does.
 */
export async function POST(request: NextRequest) {
  try {
    // Feature off: pretend the caller always holds the lock, so no client ever
    // shows "locked by someone else" and nothing blocks.
    if (!locksEnabled()) {
      return NextResponse.json({ ok: true, held: true, lockedBy: null, lockedByName: null, lockedByOther: false });
    }

    const session = readSession(request);
    if (!session?.u) {
      return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });
    }

    const body = (await request.json().catch(() => null)) as
      | { phone?: string; instance?: string; action?: string }
      | null;

    const phone = normalizeWhatsAppPhone(String(body?.phone || "")) || String(body?.phone || "").replace(/\D/g, "");
    const instance = String(body?.instance || "").trim().toLowerCase();
    const action = String(body?.action || "acquire").toLowerCase();
    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

    const user = String(session.u).toLowerCase();
    const name = String(session.n || session.u);

    if (action === "release") {
      await releaseLock(phone, instance, user);
      return NextResponse.json({ ok: true, released: true });
    }

    const state = await acquireLock(phone, instance, user, name);
    return NextResponse.json({
      ok: true,
      held: state.held,
      lockedBy: state.lockedBy,
      lockedByName: state.lockedByName,
      // Convenience flag for the UI: someone ELSE is on it.
      lockedByOther: !state.held,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "lock error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
