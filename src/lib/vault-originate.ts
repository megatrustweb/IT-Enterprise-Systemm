/**
 * Placing a call to a customer the agent cannot see — Phase 3.
 *
 * The agent's browser sends a CODE. This module resolves it to a number on the
 * server, dials it, and returns nothing but success: the plaintext never crosses
 * back over the wire, never lands in a browser devtools panel, and never reaches
 * a log line.
 *
 * Deliberately standalone rather than an extension of lib/asterisk-ami.ts: that
 * module is wired to the other PBX (188.40.242.103) and sits on the live agents'
 * call path. Duplicating ~60 lines of AMI plumbing is cheaper than the risk of
 * editing something every agent depends on.
 *
 * Credentials come from the environment only. There is no fallback secret here
 * on purpose — a default password in source is a password in every clone of the
 * repository, and this module refuses to dial rather than ship one.
 */
import net from "node:net";
import { phoneForCode } from "@/lib/phone-vault";

type AmiConfig = { host: string; port: number; username: string; password: string; context: string };

function amiConfig(): AmiConfig | null {
  const username = process.env.FREEPBX_AMI_USERNAME?.trim();
  const password = process.env.FREEPBX_AMI_PASSWORD?.trim();
  if (!username || !password) return null;
  return {
    host: process.env.FREEPBX_AMI_HOST?.trim() || "10.10.2.11",
    port: Number(process.env.FREEPBX_AMI_PORT || 5038),
    username,
    password,
    context: process.env.FREEPBX_CLICK_TO_CALL_CONTEXT?.trim() || "from-internal",
  };
}

/** Dial prefix that selects the QN outbound route, if that route needs one. */
const OUT_PREFIX = (process.env.QN_OUTBOUND_PREFIX ?? "").replace(/[^\d*#]/g, "");

/**
 * The QN route expects an Egyptian number the way a handset dials it — 01xxxxxxxxx —
 * because the prefix is prepended to exactly that. A number stored internationally
 * (201xxxxxxxxx) would otherwise dial as 6201… and fail, which is invisible until
 * someone checks the gateway log. Anything that isn't recognisably Egyptian is left
 * untouched rather than guessed at.
 */
function toDialable(digits: string): string {
  if (/^0020\d{10}$/.test(digits)) return `0${digits.slice(4)}`;  // 0020 1xxxxxxxxx
  if (/^20\d{10}$/.test(digits)) return `0${digits.slice(2)}`;    // 201xxxxxxxxx
  if (/^1\d{9}$/.test(digits)) return `0${digits}`;               // 1xxxxxxxxx
  return digits;                                                  // already 01x…, or foreign
}

function serialize(action: Record<string, string | number>): string {
  return `${Object.entries(action)
    .filter(([, v]) => v !== "" && v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\r\n")}\r\n\r\n`;
}

function connect(cfg: AmiConfig, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: cfg.host, port: cfg.port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`AMI unreachable at ${cfg.host}:${cfg.port}`));
    }, timeoutMs);
    socket.once("connect", () => { clearTimeout(timer); resolve(socket); });
    socket.once("error", (err) => { clearTimeout(timer); reject(err); });
  });
}

function send(socket: net.Socket, action: Record<string, string | number>, timeoutMs: number): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let buf = "";
    const cleanup = () => { clearTimeout(timer); socket.off("data", onData); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("AMI timed out")); }, timeoutMs);
    const onData = (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      for (;;) {
        const end = buf.indexOf("\r\n\r\n");
        if (end === -1) return;
        const packet = buf.slice(0, end).split(/\r?\n/).reduce<Record<string, string>>((acc, line) => {
          const i = line.indexOf(":");
          if (i > 0) acc[line.slice(0, i).trim()] = line.slice(i + 1).trim();
          return acc;
        }, {});
        buf = buf.slice(end + 4);
        // The greeting banner carries no Response: header — keep reading.
        if (packet.Response) { cleanup(); resolve(packet); return; }
      }
    };
    socket.on("data", onData);
    socket.write(serialize(action));
  });
}

export type VaultCallResult = { ok: boolean; error?: string; response?: string };

export function isOriginateConfigured(): boolean {
  return amiConfig() !== null;
}

/**
 * Ring `agentExtension`, then connect it to the number behind `code`.
 *
 * The caller-ID shown on the agent's handset is the CODE, not the customer — so
 * the number stays hidden on the phone's screen and in its call history, which
 * is exactly where this kind of design usually leaks.
 */
export async function callByCode(opts: {
  code: string;
  agentExtension: string;
  agentTech?: string;
  timeoutMs?: number;
}): Promise<VaultCallResult> {
  const cfg = amiConfig();
  if (!cfg) return { ok: false, error: "AMI credentials are not configured" };

  const ext = String(opts.agentExtension || "").replace(/\D/g, "");
  const code = String(opts.code || "").trim().toUpperCase();
  if (!ext) return { ok: false, error: "agent extension missing" };
  if (!code) return { ok: false, error: "code required" };

  const phone = await phoneForCode(code);
  if (!phone) return { ok: false, error: "unknown code" };

  const dest = `${OUT_PREFIX}${toDialable(phone.replace(/\D/g, ""))}`;
  const tech = String(opts.agentTech || "PJSIP").replace(/[^\w-]/g, "");
  let socket: net.Socket | null = null;
  try {
    socket = await connect(cfg, 8000);
    const login = await send(socket, {
      Action: "Login", Username: cfg.username, Secret: cfg.password, Events: "off",
    }, 8000);
    if (login.Response !== "Success") return { ok: false, error: "AMI login rejected" };

    const res = await send(socket, {
      Action: "Originate",
      Channel: `${tech}/${ext}`,
      Context: cfg.context,
      Exten: dest,
      Priority: 1,
      CallerID: `${code} <${ext}>`,
      Timeout: opts.timeoutMs ?? 30_000,
      Async: "true",
      // The code, never the number: this variable reaches the CDR and CEL rows.
      Variable: `VAULT_CODE=${code}`,
    }, 10_000);

    socket.write(serialize({ Action: "Logoff" }));
    if (res.Response === "Success") return { ok: true, response: res.Response };
    return { ok: false, response: res.Response, error: res.Message || "originate rejected" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "originate failed" };
  } finally {
    socket?.end();
    socket?.destroy();
  }
}
