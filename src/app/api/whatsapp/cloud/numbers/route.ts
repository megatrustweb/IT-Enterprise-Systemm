import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import {
  listCloudNumbers,
  upsertCloudNumber,
  deleteCloudNumber,
  setCloudNumberActive,
  type CloudNumber,
} from "@/lib/whatsapp-cloud-numbers-db";
import { getCloudNumberInfo, isCloudConfigured } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isManager(req: NextRequest): boolean {
  const s = readSession(req);
  if (!s) return false;
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  return r === "admin" || r === "manager" || ar === "manager" || ar === "supervisor";
}

/** GET — list registered Cloud numbers, each with its live health from Meta. */
export async function GET(req: NextRequest) {
  if (!isManager(req)) return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403 });
  const numbers = await listCloudNumbers();
  const configured = isCloudConfigured();

  const withInfo = configured
    ? await Promise.all(
        numbers.map(async (n) => {
          const info = await getCloudNumberInfo(n.phone_number_id).catch(() => null);
          return { ...n, info };
        }),
      )
    : numbers.map((n) => ({ ...n, info: null }));

  return NextResponse.json({ ok: true, configured, numbers: withInfo });
}

/** POST — add or update a number, or toggle its active flag. */
export async function POST(req: NextRequest) {
  if (!isManager(req)) return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as (Partial<CloudNumber> & { toggleKey?: string; active?: boolean }) | null;
  if (!body) return NextResponse.json({ ok: false, error: "no body" }, { status: 400 });

  // Toggle active without re-sending the whole record.
  if (body.toggleKey) {
    await setCloudNumberActive(body.toggleKey, body.active !== false);
    return NextResponse.json({ ok: true });
  }

  if (!body.phone_number_id || !body.country || !body.brand) {
    return NextResponse.json({ ok: false, error: "phone_number_id, country, brand are required" }, { status: 400 });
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
  });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}

/** DELETE — remove a number by its key. */
export async function DELETE(req: NextRequest) {
  if (!isManager(req)) return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403 });
  const key = req.nextUrl.searchParams.get("key");
  if (!key) return NextResponse.json({ ok: false, error: "key required" }, { status: 400 });
  await deleteCloudNumber(key);
  return NextResponse.json({ ok: true });
}
