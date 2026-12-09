import { NextRequest, NextResponse } from "next/server";
import {
  ALL_INSTANCES,
  createInstance,
  deleteInstance,
  setInstanceSettings,
  setInstanceWebhook,
} from "@/lib/whatsapp-evolution";
import { resetWarmup } from "@/lib/whatsapp-warmup";
import { readSession, isAdmin } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set(ALL_INSTANCES);

function webhookUrl(): string | null {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  return base ? `${base}/api/whatsapp/evolution/webhook` : null;
}

/**
 * POST /api/whatsapp/evolution/reset  { instance }
 * "Change number": fully disconnect the current WhatsApp number and prepare a
 * clean instance (fresh session + webhook + settings) ready to scan a NEW
 * number. Also resets the warm-up clock (new number ramps from day 1).
 */
export async function POST(request: NextRequest) {
  try {
    // Disconnecting a live WhatsApp number is an owner-only action — a signed-in
    // agent must not be able to tear down a brand's line.
    if (!isAdmin(readSession(request))) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    const body = (await request.json().catch(() => ({}))) as { instance?: string; brand?: string };
    const instance = String(body.instance || body.brand || "").trim().toLowerCase();
    if (!ALLOWED.has(instance)) {
      return NextResponse.json({ ok: false, error: "Invalid instance (use sanad/birdie/uae)" }, { status: 400 });
    }

    // 1) Tear down the old session, 2) recreate clean.
    await deleteInstance(instance);
    const created = await createInstance(instance);
    if (!created) {
      return NextResponse.json({ ok: false, error: "Failed to recreate instance" }, { status: 502 });
    }

    // 3) Re-wire webhook + settings, 4) restart warm-up for the new number.
    const hook = webhookUrl();
    if (hook) await setInstanceWebhook(instance, hook);
    await setInstanceSettings(instance);
    await resetWarmup(instance, new Date().toISOString());

    return NextResponse.json({
      ok: true,
      instance,
      message: "Instance reset — scan the QR with the new number.",
      webhookSet: Boolean(hook),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "reset failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
