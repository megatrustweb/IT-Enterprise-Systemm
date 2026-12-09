import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { loadMessageForAction, chatJidFor } from "@/lib/whatsapp-message-access";
import { findEvolutionMessageKey, editEvolutionText } from "@/lib/whatsapp-evolution";
import { getCloudNumberByKey } from "@/lib/whatsapp-cloud-numbers-db";
import { applyMessageEdit } from "@/lib/whatsapp-messages-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** WhatsApp lets a sender edit a message for 15 minutes. */
const EDIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_TEXT = 4096;

/**
 * POST /api/whatsapp/message/edit  { id, text }
 *
 * WhatsApp's own "Edit": the customer's copy changes and shows "Edited". Only the
 * agent who sent the message (recorded by manual-send as `sent_by`), only a text
 * message, only within 15 minutes, and only on an Evolution line — Meta's Cloud
 * API has no edit for messages a business sent. The stored message keeps the
 * text it was first sent with (see applyMessageEdit).
 */
export async function POST(req: NextRequest) {
  try {
    const session = readSession(req);
    const body = await req.json().catch(() => null);
    const text = String(body?.text ?? "").trim();
    if (!text) return NextResponse.json({ ok: false, error: "اكتب النص الجديد" }, { status: 400 });
    if (text.length > MAX_TEXT) {
      return NextResponse.json({ ok: false, error: "الرسالة أطول من المسموح" }, { status: 400 });
    }

    const access = await loadMessageForAction(session, body?.id);
    if (access.ok === false) {
      // The project is not in strict mode, so the union does not narrow on its own.
      const denied = access as { status: number; error: string };
      return NextResponse.json({ ok: false, error: denied.error }, { status: denied.status });
    }
    const m = access.message;
    const rp = m.raw_payload || {};

    if (String(m.direction || "").toLowerCase() === "inbound") {
      return NextResponse.json({ ok: false, error: "تقدر تعدّل رسايلك انت بس" }, { status: 403 });
    }
    if (String(rp.sent_by || "").toLowerCase() !== access.username) {
      return NextResponse.json(
        { ok: false, error: "تقدر تعدّل الرسايل اللي انت بعتها من السيستم بس" },
        { status: 403 },
      );
    }
    if (rp.media || rp.media_kind || rp.location) {
      return NextResponse.json({ ok: false, error: "التعديل للرسايل النصية بس" }, { status: 400 });
    }
    if (!m.wa_message_id || m.status === "failed") {
      return NextResponse.json({ ok: false, error: "الرسالة دي موصلتش، فمينفعش تتعدّل" }, { status: 409 });
    }
    const age = Date.now() - new Date(m.created_at).getTime();
    if (!(age >= 0 && age <= EDIT_WINDOW_MS)) {
      return NextResponse.json(
        { ok: false, error: "عدّت 15 دقيقة على الرسالة — واتساب مبيسمحش بتعديلها", code: "edit_window" },
        { status: 409 },
      );
    }
    if (String(m.body || "").trim() === text) {
      return NextResponse.json({ ok: true, unchanged: true, message: m });
    }

    const instance = String(rp.instance || "").trim().toLowerCase();
    if (!instance) {
      return NextResponse.json({ ok: false, error: "مش معروف الرسالة اتبعتت من أنهي خط" }, { status: 409 });
    }
    if (rp.provider === "cloud" || (await getCloudNumberByKey(instance).catch(() => null))) {
      return NextResponse.json(
        { ok: false, error: "أرقام Meta الرسمية مبتسمحش بتعديل الرسايل", code: "not_supported" },
        { status: 409 },
      );
    }

    const key =
      (await findEvolutionMessageKey(instance, m.wa_message_id).catch(() => null)) ||
      { remoteJid: chatJidFor(m), fromMe: true, id: m.wa_message_id };
    const sent = await editEvolutionText(instance, { ...key, fromMe: true }, text);
    if (!sent.ok) {
      return NextResponse.json(
        { ok: false, error: sent.error || "واتساب رفض التعديل" },
        { status: sent.status && sent.status >= 400 ? sent.status : 502 },
      );
    }

    const saved = await applyMessageEdit(m.wa_message_id, text, { by: access.username });
    return NextResponse.json({ ok: true, message: saved.data ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "edit failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
