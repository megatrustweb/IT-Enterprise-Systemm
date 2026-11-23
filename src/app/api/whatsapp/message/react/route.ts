import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { loadMessageForAction, chatJidFor } from "@/lib/whatsapp-message-access";
import { findEvolutionMessageKey, sendEvolutionReaction } from "@/lib/whatsapp-evolution";
import { sendCloudReaction } from "@/lib/whatsapp-cloud";
import { getCloudNumberByKey } from "@/lib/whatsapp-cloud-numbers-db";
import { setAgentReaction } from "@/lib/whatsapp-messages-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Built at runtime: the project targets ES2017, where a literal \p{} is refused.
const PICTOGRAPHIC = new RegExp("\\p{Extended_Pictographic}", "u");

/** One emoji (with its skin tone / joiners), or "" to take the reaction back. */
function cleanEmoji(value: unknown): string | null {
  const e = String(value ?? "").trim();
  if (!e) return "";
  if (e.length > 16 || /[A-Za-z0-9\s]/.test(e) || !PICTOGRAPHIC.test(e)) return null;
  return e;
}

/**
 * POST /api/whatsapp/message/react  { id, emoji }
 *
 * WhatsApp's reaction: the emoji goes to the customer on the line the message is
 * on (Evolution or Meta's Cloud API), then is pinned on the message here as ours,
 * beside the customer's own. The same emoji again, or "", takes it back.
 */
export async function POST(req: NextRequest) {
  try {
    const session = readSession(req);
    const body = await req.json().catch(() => null);
    const emoji = cleanEmoji(body?.emoji);
    if (emoji === null) return NextResponse.json({ ok: false, error: "ريأكشن غير صالح" }, { status: 400 });

    const access = await loadMessageForAction(session, body?.id);
    if (access.ok === false) {
      // The project is not in strict mode, so the union does not narrow on its own.
      const denied = access as { status: number; error: string };
      return NextResponse.json({ ok: false, error: denied.error }, { status: denied.status });
    }
    const m = access.message;
    const rp = m.raw_payload || {};

    if (!m.wa_message_id || m.status === "failed") {
      return NextResponse.json({ ok: false, error: "مينفعش تعمل ريأكشن على رسالة موصلتش" }, { status: 409 });
    }
    const instance = String(rp.instance || "").trim().toLowerCase();
    if (!instance) {
      return NextResponse.json({ ok: false, error: "مش معروف الرسالة دي على أنهي خط" }, { status: 409 });
    }
    const outbound = String(m.direction || "").toLowerCase() !== "inbound";

    const cloud = await getCloudNumberByKey(instance).catch(() => null);
    let sent: { ok: boolean; error?: string; status?: number };
    if (cloud?.phone_number_id) {
      sent = await sendCloudReaction(cloud.phone_number_id, m.customer_phone, m.wa_message_id, emoji);
    } else {
      const key =
        (await findEvolutionMessageKey(instance, m.wa_message_id).catch(() => null)) ||
        { remoteJid: chatJidFor(m), fromMe: outbound, id: m.wa_message_id };
      sent = await sendEvolutionReaction(instance, key, emoji);
    }
    if (!sent.ok) {
      return NextResponse.json(
        { ok: false, error: sent.error || "واتساب رفض الريأكشن" },
        { status: sent.status && sent.status >= 400 ? sent.status : 502 },
      );
    }

    await setAgentReaction(m.wa_message_id, emoji, access.username);
    return NextResponse.json({ ok: true, emoji });
  } catch (error) {
    const message = error instanceof Error ? error.message : "reaction failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
