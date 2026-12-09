import { NextRequest, NextResponse } from "next/server";
import { ALL_INSTANCES } from "@/lib/whatsapp-evolution";
import { readSession, isAdmin } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set(ALL_INSTANCES);

function evo() {
  const base = (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  return { base, key };
}

async function evoFetch(path: string, init?: RequestInit) {
  const { base, key } = evo();
  if (!base || !key) return { ok: false, status: 500, json: null as Record<string, unknown> | null };
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json: json as Record<string, unknown> | null };
}

function instanceOf(v: string | null) {
  const s = String(v || "").trim().toLowerCase();
  return ALLOWED.has(s) ? s : null;
}

/** GET /api/whatsapp/evolution/proxy?instance=sanad — current proxy config. */
export async function GET(request: NextRequest) {
  const instance = instanceOf(request.nextUrl.searchParams.get("instance"));
  if (!instance) return NextResponse.json({ ok: false, error: "invalid instance" }, { status: 400 });

  const res = await evoFetch(`/proxy/find/${instance}`);
  const p = (res.json as { enabled?: boolean; host?: string; port?: string; protocol?: string; username?: string } | null) || null;
  return NextResponse.json({
    ok: true,
    instance,
    enabled: Boolean(p?.enabled),
    host: p?.host ?? null,
    port: p?.port ?? null,
    protocol: p?.protocol ?? null,
    username: p?.username ?? null,
  });
}

/**
 * POST /api/whatsapp/evolution/proxy  { instance, enabled, host, port, protocol, username, password }
 * Attach a STATIC proxy (ideally EG residential/mobile) to a number's instance.
 */
export async function POST(request: NextRequest) {
  try {
    // Re-routing a number's traffic through a proxy is an owner-only action.
    if (!isAdmin(readSession(request))) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }

    const body = (await request.json()) as {
      instance?: string;
      enabled?: boolean;
      host?: string;
      port?: string | number;
      protocol?: string;
      username?: string;
      password?: string;
    };
    const instance = instanceOf(body.instance ?? null);
    if (!instance) return NextResponse.json({ ok: false, error: "invalid instance" }, { status: 400 });

    const enabled = body.enabled !== false;
    if (enabled && (!body.host || !body.port)) {
      return NextResponse.json({ ok: false, error: "host and port are required" }, { status: 400 });
    }

    const res = await evoFetch(`/proxy/set/${instance}`, {
      method: "POST",
      body: JSON.stringify({
        enabled,
        host: String(body.host || ""),
        port: String(body.port || ""),
        protocol: String(body.protocol || "http"),
        username: String(body.username || ""),
        password: String(body.password || ""),
      }),
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: (res.json?.message as string) || (res.json?.error as string) || "proxy set failed" },
        { status: res.status || 502 },
      );
    }

    // Reconnect so the socket re-establishes through the proxy.
    await evoFetch(`/instance/restart/${instance}`, { method: "POST" }).catch(() => null);

    return NextResponse.json({ ok: true, instance, enabled, note: "Proxy saved. The number reconnects through it." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "proxy failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
