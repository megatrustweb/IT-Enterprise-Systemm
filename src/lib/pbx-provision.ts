import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Auto-provisioning of PJSIP extensions on the office FreePBX (10.10.2.11).
 *
 * The cloud server cannot reach the office PBX directly, so a persistent
 * reverse SSH tunnel (systemd unit `pbx-reverse-tunnel` on the PBX) exposes the
 * PBX's SSH on 127.0.0.1:12222 here. We SSH in and run two helper scripts that
 * live on the PBX:
 *   /root/provision_and_verify.sh <ext> <nameB64> <secretB64> [templateExt]
 *   /root/ext_status.sh <ext>
 * The extension is cloned from a known-good WebRTC app extension (default 50)
 * so the Mega Chat softphone can register and call on it immediately.
 */

const PBX_SSH_HOST = process.env.PBX_SSH_HOST || "127.0.0.1";
const PBX_SSH_PORT = process.env.PBX_SSH_PORT || "12222";
const PBX_SSH_USER = process.env.PBX_SSH_USER || "root";
const PBX_SSH_KEY = process.env.PBX_SSH_KEY || "/root/.ssh/pbx_prov_key";
const PBX_TEMPLATE_EXT = process.env.PBX_TEMPLATE_EXT || "50";
const PBX_DEFAULT_SECRET = process.env.PBX_EXT_SECRET || "1234567890";

/** The fixed SIP secret every provisioned extension gets, per the ops standard. */
export const PBX_EXTENSION_SECRET = PBX_DEFAULT_SECRET;

export type PbxProvisionResult = {
  ok: boolean;
  ext: string;
  created?: boolean;
  tested?: boolean;
  media_encryption?: string;
  error?: string;
  raw?: string;
};

/** Toggle the whole feature off with PBX_PROVISION_ENABLED=0. Default: on. */
export function isPbxProvisioningEnabled(): boolean {
  return (process.env.PBX_PROVISION_ENABLED ?? "1") !== "0";
}

function sshArgs(remote: string[]): string[] {
  return [
    "-p", PBX_SSH_PORT,
    "-i", PBX_SSH_KEY,
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", "ConnectTimeout=15",
    "-o", "BatchMode=yes",
    `${PBX_SSH_USER}@${PBX_SSH_HOST}`,
    ...remote,
  ];
}

function lastJsonLine<T>(stdout: string): T | null {
  const line = stdout.trim().split("\n").filter(Boolean).pop() || "";
  try {
    return JSON.parse(line) as T;
  } catch {
    return null;
  }
}

/**
 * Create (or confirm) a WebRTC extension on the PBX and verify it registered in
 * Asterisk. Idempotent: an existing extension returns {ok:false, error:"exists"}
 * without touching anything. Never throws — always resolves with a result.
 */
export async function provisionPbxExtension(
  ext: string,
  name: string,
  secret: string = PBX_DEFAULT_SECRET,
): Promise<PbxProvisionResult> {
  const cleanExt = String(ext || "").replace(/\D/g, "");
  if (!cleanExt) return { ok: false, ext: "", error: "no_extension" };
  if (!isPbxProvisioningEnabled()) return { ok: false, ext: cleanExt, error: "disabled" };

  const nameB64 = Buffer.from(String(name || `Ext ${cleanExt}`), "utf8").toString("base64");
  const secretB64 = Buffer.from(String(secret || PBX_DEFAULT_SECRET), "utf8").toString("base64");

  try {
    const { stdout } = await execFileP(
      "ssh",
      sshArgs(["/root/provision_and_verify.sh", cleanExt, nameB64, secretB64, PBX_TEMPLATE_EXT]),
      { timeout: 90_000, maxBuffer: 1024 * 1024 },
    );
    const parsed = lastJsonLine<PbxProvisionResult>(stdout);
    if (parsed) return { ...parsed, ext: parsed.ext || cleanExt };
    return { ok: false, ext: cleanExt, error: "bad_response", raw: stdout.slice(0, 400) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "ssh_failed";
    return { ok: false, ext: cleanExt, error: message };
  }
}

/** Lowest FREE SIP extension on the PBX (prefers round tens), or null. Used to
 *  auto-fill a new agent's extension so the manager needn't hunt for a free one. */
export async function nextFreeExtension(): Promise<string | null> {
  try {
    const { stdout } = await execFileP("ssh", sshArgs(["/root/next_free_ext.sh"]), { timeout: 20_000 });
    const ext = stdout.trim().split("\n").filter(Boolean).pop() || "";
    return /^\d{2,6}$/.test(ext) ? ext : null;
  } catch {
    return null;
  }
}

/** Is the extension present on the PBX, and is a device currently registered? */
export async function pbxExtensionStatus(
  ext: string,
): Promise<{ ok: boolean; ext: string; exists?: boolean; online?: boolean; error?: string }> {
  const cleanExt = String(ext || "").replace(/\D/g, "");
  if (!cleanExt) return { ok: false, ext: "", error: "no_extension" };
  try {
    const { stdout } = await execFileP("ssh", sshArgs(["/root/ext_status.sh", cleanExt]), {
      timeout: 30_000,
    });
    const parsed = lastJsonLine<{ ok: boolean; ext: string; exists?: boolean; online?: boolean }>(stdout);
    return parsed ?? { ok: false, ext: cleanExt, error: "bad_response" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "ssh_failed";
    return { ok: false, ext: cleanExt, error: message };
  }
}
