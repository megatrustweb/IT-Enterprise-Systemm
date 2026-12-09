import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession, isReadOnlyMonitor, isAdmin } from "@/lib/session";

const run = promisify(execFile);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// WireGuard server on the office pfSense (see memory: megasystem-desktop-wireguard).
const SERVER_PUBLIC_KEY = "+UBiSRxSZXHS59HnS28nFgVKUsLRYD1Y5l8ZVCth4zw=";
const ENDPOINT = "41.38.197.223:51820"; // MikroTik forwards 51820 on the .223 line
const WG_IFACE = "tun_wg0";
const NET = "10.9.0"; // tunnel /24; .1 is the server, agents get .2..254
// Only the office subnets ride the tunnel (the PBX). Everything else stays direct.
const ALLOWED_IPS = "10.9.0.0/24, 10.10.2.0/24";

// SSH into pfSense (10.10.2.1, root) via a jump through the office PBX — public :22
// is unreachable behind the MikroTik, so we hop through the PBX reverse tunnel.
const PBX_JUMP =
  "ProxyCommand=ssh -i /root/.ssh/pbx_prov_key -p 12222 -o StrictHostKeyChecking=no -W %h:%p root@127.0.0.1";
const PF_SSH_ARGS = [
  "-o", PBX_JUMP,
  "-i", "/root/.ssh/pfsense_prov_key",
  "-o", "StrictHostKeyChecking=no",
  "-o", "ConnectTimeout=15",
  "admin@10.10.2.1",
];

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Run one command on pfSense. Returns ok=false with the stderr on failure. */
async function pf(cmd: string): Promise<{ ok: boolean; err: string }> {
  try {
    await run("ssh", [...PF_SSH_ARGS, cmd], { timeout: 25000 });
    return { ok: true, err: "" };
  } catch (e) {
    const err = e as { stderr?: string; message?: string };
    return { ok: false, err: err.stderr || err.message || "ssh failed" };
  }
}

/**
 * POST /api/vpn/provision  { publicKey }
 * The desktop app sends its freshly-generated WireGuard public key; we register it
 * as a peer on the office pfSense (idempotent — safe to call on every connect, which
 * also self-heals a pfSense reboot), keep a stable tunnel IP per agent, and hand back
 * the tunnel config. Session-scoped: an agent only ever provisions their own device.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ ok: false, error: "read-only" }, { status: 403 });
  }
  // The tunnel reaches the office/PBX subnet, so a VPN peer is not for every
  // signed-in employee — only staff who actually need office access: the admin,
  // IT staff, or anyone with a call-center identity (softphone users). A plain
  // employee with no team/role is refused.
  const hasCallCenterIdentity = Boolean(session.t) || Boolean(session.ar);
  if (!(isAdmin(session) || String(session.r || "").toLowerCase() === "it_staff" || hasCallCenterIdentity)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { publicKey?: string } | null;
  const pub = String(body?.publicKey || "").trim();
  // A WireGuard public key is 32 bytes base64 = 44 chars ending in "=". Validating
  // strictly also prevents any shell metacharacters reaching the pf() command.
  if (!/^[A-Za-z0-9+/]{43}=$/.test(pub)) {
    return NextResponse.json({ ok: false, error: "invalid public key" }, { status: 400 });
  }

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const username = String(session.u).toLowerCase();

  // Existing assignment for this agent (keep their IP stable across re-provisions).
  const { data: mine } = await supabase
    .from("vpn_peers")
    .select("public_key, tunnel_ip")
    .eq("username", username)
    .maybeSingle();

  let ip = (mine as { tunnel_ip?: string } | null)?.tunnel_ip || "";
  if (!ip) {
    const { data: all } = await supabase.from("vpn_peers").select("tunnel_ip");
    const used = new Set((all || []).map((r) => String((r as { tunnel_ip: string }).tunnel_ip)));
    let x = 2;
    while (x < 255 && used.has(`${NET}.${x}`)) x++;
    if (x >= 255) return NextResponse.json({ ok: false, error: "pool full" }, { status: 507 });
    ip = `${NET}.${x}`;
  }

  // If the agent's key changed (reinstall), drop the old peer first.
  const oldPub = (mine as { public_key?: string } | null)?.public_key;
  if (oldPub && oldPub !== pub) {
    await pf(`wg set ${WG_IFACE} peer ${oldPub} remove`);
  }

  // Register the peer (idempotent).
  const res = await pf(`wg set ${WG_IFACE} peer ${pub} allowed-ips ${ip}/32`);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: "provisioning failed", detail: res.err }, { status: 502 });
  }

  await supabase.from("vpn_peers").upsert(
    { username, public_key: pub, tunnel_ip: ip, updated_at: new Date().toISOString() },
    { onConflict: "username" },
  );

  return NextResponse.json({
    ok: true,
    config: {
      address: `${ip}/32`,
      serverPublicKey: SERVER_PUBLIC_KEY,
      endpoint: ENDPOINT,
      allowedIps: ALLOWED_IPS,
      persistentKeepalive: 15,
    },
  });
}
