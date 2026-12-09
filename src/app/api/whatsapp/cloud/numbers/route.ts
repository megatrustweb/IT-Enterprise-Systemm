import { NextRequest } from "next/server";
import { TeamError, teamRoute } from "@/lib/team-agents-server";
import {
  listCloudNumbers,
  upsertCloudNumber,
  deleteCloudNumber,
  setCloudNumberActive,
  getCloudNumberByKey,
  type CloudNumber,
} from "@/lib/whatsapp-cloud-numbers-db";
import { getCloudNumberInfo, isCloudConfigured } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Who may do what here (owner decision, 2026-11-20):
 * - The page opens for the same people as the Agents and Lines pages — the owner,
 *   Hoda (m_518) and Dr. Nessren — checked live against the database by teamRoute,
 *   not trusted off a 30-day cookie that says "manager".
 * - Hoda and Dr. Nessren see the numbers and may rename one (the label only).
 * - Adding a number, changing its ids / brand / country / token, stopping it and
 *   removing it are the owner's alone: one wrong click there stops a live line.
 */
const ownerOnly = () =>
  new TeamError(403, "owner_only", "الإجراء ده للأدمن بس", "Only the system owner can do this");

/** GET — list registered Cloud numbers, each with its live health from Meta. */
export async function GET(req: NextRequest) {
  return teamRoute(req, async (actor) => {
    const numbers = await listCloudNumbers();
    const configured = isCloudConfigured();

    // The per-number token never leaves the server. The screen only needs to know
    // whether one is set, so it reports a boolean and the secret stays here — a
    // manager session is not a reason to put a live Meta token in a browser, a
    // devtools tab or a screenshot.
    const strip = (n: Awaited<ReturnType<typeof listCloudNumbers>>[number]) => {
      const { access_token, ...rest } = n;
      return { ...rest, has_token: Boolean((access_token || "").trim()) };
    };

    const withInfo = configured
      ? await Promise.all(
          numbers.map(async (n) => {
            const info = await getCloudNumberInfo(n.phone_number_id).catch(() => null);
            return { ...strip(n), info };
          }),
        )
      : numbers.map((n) => ({ ...strip(n), info: null }));

    return { ok: true, configured, numbers: withInfo, canManage: actor.isOwner };
  });
}

/** POST — add or update a number, or toggle its active flag. */
export async function POST(req: NextRequest) {
  return teamRoute(
    req,
    async (actor, raw) => {
      const body = raw as Partial<CloudNumber> & { toggleKey?: string; active?: boolean };

      // Toggle active without re-sending the whole record.
      if (body.toggleKey) {
        if (!actor.isOwner) throw ownerOnly();
        await setCloudNumberActive(String(body.toggleKey), body.active !== false);
        return { ok: true };
      }

      if (!actor.isOwner) {
        // A rename of a number that already exists, and nothing else: every other
        // field is taken from the stored record, and the token is not touched.
        const key = String(body.key || "").trim();
        const existing = key ? await getCloudNumberByKey(key) : null;
        if (!existing) throw ownerOnly();
        const { access_token: _keepToken, ...stored } = existing;
        void _keepToken;
        const result = await upsertCloudNumber({ ...stored, label: String(body.label || "") });
        if (!result.ok) throw new TeamError(400, "save_failed", result.error || "فشل الحفظ", result.error || "Save failed");
        return { ok: true };
      }

      if (!body.phone_number_id || !body.country || !body.brand) {
        throw new TeamError(
          400,
          "missing_fields",
          "Phone Number ID والدولة والبراند مطلوبين",
          "phone_number_id, country, brand are required",
        );
      }
      const result = await upsertCloudNumber({
        key: body.key || "",
        phone_number_id: String(body.phone_number_id),
        waba_id: String(body.waba_id || ""),
        display_number: String(body.display_number || ""),
        country: body.country,
        brand: body.brand,
        label: String(body.label || ""),
        active: body.active !== false,
        // An EMPTY box means "leave it as it is", not "delete it". The edit form
        // cannot show the stored token (it never leaves the server), so it always
        // opens blank — forwarding that blank would wipe the token every time a
        // manager renamed a number.
        ...(typeof body.access_token === "string" && body.access_token.trim()
          ? { access_token: body.access_token.trim() }
          : {}),
      });
      if (!result.ok) throw new TeamError(400, "save_failed", result.error || "فشل الحفظ", result.error || "Save failed");
      return { ok: true };
    },
    { body: true },
  );
}

/** DELETE — remove a number by its key (owner only). */
export async function DELETE(req: NextRequest) {
  return teamRoute(req, async (actor) => {
    if (!actor.isOwner) throw ownerOnly();
    const key = req.nextUrl.searchParams.get("key");
    if (!key) throw new TeamError(400, "key_required", "لازم تحدد الرقم", "key required");
    await deleteCloudNumber(key);
    return { ok: true };
  });
}
