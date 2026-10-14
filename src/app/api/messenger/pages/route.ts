import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { linkMetaPage, listMetaPages, messengerStatus, unlinkMetaPage } from "@/lib/messenger-pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BRANDS = new Set(["birdie", "melsya"]);

function adminOnly(request: NextRequest) {
  return readSession(request)?.r === "admin";
}

/** GET — admin-only: connection status plus every page this login can actually reach. */
export async function GET(request: NextRequest) {
  if (!adminOnly(request)) {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const status = await messengerStatus();
  if (!status.connected) return NextResponse.json({ ok: true, ...status, pages: [] });
  try {
    const pages = await listMetaPages();
    return NextResponse.json({ ok: true, ...status, pages });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load pages";
    return NextResponse.json({ ok: true, ...status, pages: [], pages_error: message });
  }
}

/** POST { page_id, page_name, brand } — admin-only: subscribe the page to this app. */
export async function POST(request: NextRequest) {
  if (!adminOnly(request)) {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    page_id?: string;
    page_name?: string;
    brand?: string;
  } | null;
  const brand = String(body?.brand || "").toLowerCase();
  if (!body?.page_id || !BRANDS.has(brand)) {
    return NextResponse.json(
      { ok: false, message: "page_id and a valid brand are required" },
      { status: 400 },
    );
  }
  try {
    const link = await linkMetaPage({
      page_id: body.page_id,
      page_name: String(body.page_name || body.page_id),
      brand,
    });
    return NextResponse.json({ ok: true, link });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to link page";
    return NextResponse.json({ ok: false, message }, { status: 502 });
  }
}

/** DELETE ?page_id= — admin-only: stop receiving that page's messages. */
export async function DELETE(request: NextRequest) {
  if (!adminOnly(request)) {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const pageId = request.nextUrl.searchParams.get("page_id");
  if (!pageId) {
    return NextResponse.json({ ok: false, message: "page_id is required" }, { status: 400 });
  }
  await unlinkMetaPage(pageId);
  return NextResponse.json({ ok: true });
}
