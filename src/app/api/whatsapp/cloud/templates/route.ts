import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { listCloudNumbers } from "@/lib/whatsapp-cloud-numbers-db";
import { listCloudTemplates, isCloudConfigured, type CloudTemplate } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isManager(req: NextRequest): boolean {
  const s = readSession(req);
  if (!s) return false;
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  return r === "admin" || r === "manager" || ar === "manager" || ar === "supervisor";
}

/**
 * GET /api/whatsapp/cloud/templates
 * Approved message templates across every WABA we have a number on. Only APPROVED
 * ones can actually be sent, so those are surfaced first. `?all=1` includes
 * pending/rejected too (for the review view).
 */
export async function GET(req: NextRequest) {
  // Any signed-in agent may list APPROVED templates (they need them to open a chat
  // with a new number). Only managers may also see pending/rejected via ?all=1.
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });
  if (!isCloudConfigured()) return NextResponse.json({ ok: true, configured: false, templates: [] });

  const numbers = await listCloudNumbers();
  const wabaIds = Array.from(new Set(numbers.map((n) => n.waba_id).filter(Boolean)));
  const includeAll = req.nextUrl.searchParams.get("all") === "1" && isManager(req);

  const lists = await Promise.all(wabaIds.map((id) => listCloudTemplates(id).catch(() => [] as CloudTemplate[])));
  // Dedupe by name+language (the same template can appear under sibling WABAs).
  const seen = new Set<string>();
  const merged: CloudTemplate[] = [];
  for (const tpl of lists.flat()) {
    const key = `${tpl.name}::${tpl.language}`;
    if (seen.has(key)) continue;
    if (!includeAll && tpl.status.toUpperCase() !== "APPROVED") continue;
    seen.add(key);
    merged.push(tpl);
  }
  merged.sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json({ ok: true, configured: true, templates: merged });
}
