import { NextRequest, NextResponse } from "next/server";
import { getEvolutionWebhookUrl, ALL_INSTANCES } from "@/lib/whatsapp-evolution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function evoConfig() {
  const base = (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  return { base, key };
}

// Every number across every pool (sanad, sanad_2, sanad_3, birdie, birdie_2, ...).
const ALLOWED_INSTANCES = new Set(ALL_INSTANCES);

function resolveInstance(param: string | null) {
  const value = String(param || "").trim().toLowerCase();
  return ALLOWED_INSTANCES.has(value) ? value : null;
}

async function evoFetch(path: string, init?: RequestInit) {
  const { base, key } = evoConfig();
  if (!base || !key) return { ok: false, status: 500, json: { error: "Evolution API env not configured" } };
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json };
}

/**
 * GET /api/whatsapp/evolution/qr?instance=sanad
 * Returns live connection state + QR (when not connected).
 */
export async function GET(request: NextRequest) {
  const instance = resolveInstance(request.nextUrl.searchParams.get("instance"));
  if (!instance) {
    return NextResponse.json({ ok: false, error: "Invalid instance (use sanad/birdie/uae)" }, { status: 400 });
  }

  // Optional phone number -> return an 8-char pairing code instead of a QR.
  const number = String(request.nextUrl.searchParams.get("number") || "").replace(/\D/g, "");

  try {
    const stateRes = await evoFetch(`/instance/connectionState/${instance}`);
    const rawState = stateRes.json?.instance?.state as string | undefined;

    // Instance record (connectionStatus is more reliable than connectionState).
    const info = await evoFetch(`/instance/fetchInstances?instanceName=${instance}`);
    const list = Array.isArray(info.json)
      ? (info.json as Array<{ connectionStatus?: string; ownerJid?: string }>)
      : [];
    const recordStatus = list[0]?.connectionStatus ?? null;

    // Instance does not exist yet.
    if (!rawState && !recordStatus && (stateRes.status === 404 || stateRes.status >= 400)) {
      return NextResponse.json({ ok: true, instance, exists: false, connected: false, state: "missing" });
    }

    // Trust either source reporting "open".
    const connected = rawState === "open" || recordStatus === "open";
    let qr: string | null = null;
    let pairingCode: string | null = null;
    let ownerJid: string | null = list[0]?.ownerJid ?? null;

    if (!connected) {
      // With a number -> pairing code; without -> QR image.
      const conn = number
        ? await evoFetch(`/instance/connect/${instance}?number=${number}`)
        : await evoFetch(`/instance/connect/${instance}`);
      qr = (conn.json?.base64 as string) || null;
      pairingCode = (conn.json?.pairingCode as string) || null;
    }

    return NextResponse.json({
      ok: true,
      instance,
      exists: true,
      connected,
      state: connected ? "open" : rawState || recordStatus || "unknown",
      qr,
      pairingCode,
      ownerJid,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evolution request failed";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}

/**
 * POST /api/whatsapp/evolution/qr  { instance }
 * Creates the instance if it does not exist (so a new number can be added from the UI).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { instance?: string };
    const instance = resolveInstance(body.instance ?? null);
    if (!instance) {
      return NextResponse.json({ ok: false, error: "Invalid instance (use sanad/birdie/uae)" }, { status: 400 });
    }

    const created = await evoFetch("/instance/create", {
      method: "POST",
      body: JSON.stringify({ instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true }),
    });

    // 403/409 = already exists — that is fine, just connect.
    if (!created.ok && created.status !== 403 && created.status !== 409) {
      const alreadyExists = JSON.stringify(created.json || "").toLowerCase().includes("already");
      if (!alreadyExists) {
        return NextResponse.json(
          { ok: false, error: created.json?.message || created.json?.error || "Failed to create instance" },
          { status: created.status || 502 },
        );
      }
    }

    // Always (re)register the inbound webhook so customer replies reach the app.
    await evoFetch(`/webhook/set/${instance}`, {
      method: "POST",
      body: JSON.stringify({
        webhook: {
          enabled: true,
          url: getEvolutionWebhookUrl(),
          webhookByEvents: false,
          webhookBase64: false,
          events: ["MESSAGES_UPSERT"],
        },
      }),
    }).catch(() => null);

    return NextResponse.json({ ok: true, instance, created: created.ok });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evolution create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
