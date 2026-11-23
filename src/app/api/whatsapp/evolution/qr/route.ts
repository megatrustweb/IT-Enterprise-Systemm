import { NextRequest, NextResponse } from "next/server";
import { getEvolutionWebhookUrl, ALL_INSTANCES } from "@/lib/whatsapp-evolution";
import { readSession } from "@/lib/session";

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

/**
 * Who may do what here (owner decision, 2026-11-20):
 * - Any signed-in user may ask whether a line is connected. The support page's
 *   "is the support line linked" badge needs exactly that and nothing more.
 * - Only the system owner gets a QR or a pairing code, or may create a line. A QR
 *   or a code links whatever phone scans it to the company's line, so it must never
 *   reach an agent's browser; Hoda and Dr. Nessren re-link from the Lines page,
 *   which has its own checks.
 */
function isOwner(request: NextRequest): boolean {
  return String(readSession(request)?.r || "").toLowerCase() === "admin";
}

const NO_STORE = { "Cache-Control": "no-store" };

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
 * Returns live connection state. The owner also gets the QR (or, with ?number=, an
 * 8-character pairing code) when the line is not connected; everyone else gets the
 * state only, and nothing is asked of Evolution beyond reading it.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: NO_STORE });
  }
  const owner = isOwner(request);
  const instance = resolveInstance(request.nextUrl.searchParams.get("instance"));
  if (!instance) {
    return NextResponse.json({ ok: false, error: "Invalid instance (use sanad/birdie/uae)" }, { status: 400, headers: NO_STORE });
  }

  // Optional phone number -> return an 8-char pairing code instead of a QR (owner only).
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
      return NextResponse.json({ ok: true, instance, exists: false, connected: false, state: "missing" }, { headers: NO_STORE });
    }

    // Trust either source reporting "open".
    const connected = rawState === "open" || recordStatus === "open";
    const state = connected ? "open" : rawState || recordStatus || "unknown";

    if (!owner) {
      return NextResponse.json({ ok: true, instance, exists: true, connected, state }, { headers: NO_STORE });
    }

    let qr: string | null = null;
    let pairingCode: string | null = null;
    const ownerJid: string | null = list[0]?.ownerJid ?? null;

    if (!connected) {
      // With a number -> pairing code; without -> QR image.
      const conn = number
        ? await evoFetch(`/instance/connect/${instance}?number=${number}`)
        : await evoFetch(`/instance/connect/${instance}`);
      qr = (conn.json?.base64 as string) || null;
      pairingCode = (conn.json?.pairingCode as string) || null;
    }

    return NextResponse.json(
      { ok: true, instance, exists: true, connected, state, qr, pairingCode, ownerJid },
      { headers: NO_STORE },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evolution request failed";
    return NextResponse.json({ ok: false, error: message }, { status: 502, headers: NO_STORE });
  }
}

/**
 * POST /api/whatsapp/evolution/qr  { instance }
 * Creates the instance if it does not exist (so a new number can be added). Owner only,
 * and only as JSON from the system's own page.
 */
export async function POST(request: NextRequest) {
  if (!isOwner(request)) {
    return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403, headers: NO_STORE });
  }
  const type = String(request.headers.get("content-type") || "").toLowerCase();
  const site = request.headers.get("sec-fetch-site");
  if (!type.startsWith("application/json") || (site !== null && site.toLowerCase() !== "same-origin")) {
    return NextResponse.json({ ok: false, error: "bad request origin" }, { status: 403, headers: NO_STORE });
  }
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
          // MESSAGES_UPDATE carries delivery/read receipts; without it a line's
          // replies stay at "sent" forever in the inbox.
          events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE"],
          // The webhook route refuses a post without this, so registering the
          // URL without the header would connect a number that can never
          // deliver — working in the UI and silent in the inbox.
          headers: { "x-evolution-token": process.env.EVOLUTION_WEBHOOK_TOKEN || "" },
        },
      }),
    }).catch(() => null);

    return NextResponse.json({ ok: true, instance, created: created.ok });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evolution create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
