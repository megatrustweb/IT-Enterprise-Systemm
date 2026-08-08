import { EmbedWaThread } from "@/components/embed-wa-thread";
import { verifyEmbedToken } from "@/lib/wa-embed-token";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Embeddable WhatsApp thread for the Odoo helpdesk ticket iframe. Authorised only
 * by the signed token in the query string (phone/exp/t) — no system login. The
 * token is validated here before anything renders; the client then uses the same
 * token for history, media and replies.
 */
export default async function EmbedWaThreadPage({
  searchParams,
}: {
  searchParams: Promise<{ phone?: string; exp?: string; t?: string }>;
}) {
  const { phone, exp, t } = await searchParams;
  const authedPhone = verifyEmbedToken(phone, exp, t);

  if (!authedPhone) {
    return (
      <div
        dir="rtl"
        style={{
          display: "flex",
          height: "100vh",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, sans-serif",
          color: "#64748b",
          fontWeight: 700,
          padding: 24,
          textAlign: "center",
        }}
      >
        الرابط غير صالح أو انتهت صلاحيته — أعد فتح التذكرة.
      </div>
    );
  }

  return (
    <div style={{ height: "100vh" }}>
      <EmbedWaThread auth={{ phone: authedPhone, exp: String(exp), t: String(t) }} />
    </div>
  );
}
