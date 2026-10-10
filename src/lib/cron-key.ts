import { safeEqual } from "@/lib/safe-compare";

/**
 * The server's own cron jobs call a few API routes over 127.0.0.1:3000 — the
 * campaign tick every minute, the Evolution monitor every minute, the CSAT scan
 * every ten. They have no browser and no session, so they authenticate with an
 * x-cron-key header.
 *
 * The loopback address proves nothing here: nginx proxies every public request to
 * 127.0.0.1:3000 as well, so the whole internet arrives from the same address. The
 * key is the only real evidence.
 *
 * CRON_KEY is the only accepted value. The crontab briefly sent WA_EMBED_SECRET
 * instead — that was accepted for one deploy so the app and the crontab did not
 * have to change in the same instant, and it is gone now: WA_EMBED_SECRET is the
 * Odoo SSO signing secret, and a secret that opens two unrelated doors is one
 * leak away from both.
 */
export function isValidCronKey(request: Request): boolean {
  const provided = request.headers.get("x-cron-key") || "";
  if (!provided) return false;
  return safeEqual(provided, (process.env.CRON_KEY || "").trim());
}
