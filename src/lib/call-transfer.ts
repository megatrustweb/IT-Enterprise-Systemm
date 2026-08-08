import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Blind-transfer the customer leg of an agent's live call to the Technical
 * Support ring group on the office FreePBX (over the reverse SSH tunnel, same
 * path as pbx-provision). The customer stays on the line and starts ringing
 * support; the agent's leg drops. Never throws.
 */
const PBX_SSH_HOST = process.env.PBX_SSH_HOST || "127.0.0.1";
const PBX_SSH_PORT = process.env.PBX_SSH_PORT || "12222";
const PBX_SSH_USER = process.env.PBX_SSH_USER || "root";
const PBX_SSH_KEY = process.env.PBX_SSH_KEY || "/root/.ssh/pbx_prov_key";
const SUPPORT_RING_GROUP = process.env.SUPPORT_RING_GROUP || "9999";

export type TransferResult = { ok: boolean; error?: string; target?: string; customer_channel?: string; agent_channel?: string };

export async function transferCallToSupport(extension: string, target: string = SUPPORT_RING_GROUP): Promise<TransferResult> {
  const ext = String(extension || "").replace(/\D/g, "");
  const tgt = String(target || SUPPORT_RING_GROUP).replace(/\D/g, "") || "9999";
  if (!ext) return { ok: false, error: "no_extension" };
  try {
    const { stdout } = await execFileP(
      "ssh",
      [
        "-p", PBX_SSH_PORT, "-i", PBX_SSH_KEY,
        "-o", "StrictHostKeyChecking=accept-new", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
        `${PBX_SSH_USER}@${PBX_SSH_HOST}`,
        `/root/transfer_to_support.sh ${ext} ${tgt}`,
      ],
      { timeout: 20_000 },
    );
    const line = stdout.trim().split("\n").filter(Boolean).pop() || "{}";
    try { return JSON.parse(line) as TransferResult; } catch { return { ok: false, error: "bad_response" }; }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "ssh_failed" };
  }
}
