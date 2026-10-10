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
 * CRON_KEY is the variable to use. WA_EMBED_SECRET is accepted as well because the
 * crontab authenticated with it before this change and the two must not have to be
 * swapped in the same instant — but it is also the Odoo SSO signing secret, so it
 * should be removed here once the crontab uses CRON_KEY.
 */
export function isValidCronKey(request: Request): boolean {
  const provided = request.headers.get("x-cron-key") || "";
  if (!provided) return false;
  if (safeEqual(provided, (process.env.CRON_KEY || "").trim())) return true;
  return safeEqual(provided, (process.env.WA_EMBED_SECRET || "").trim());
}
