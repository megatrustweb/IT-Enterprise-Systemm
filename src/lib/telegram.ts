/**
 * Telegram alerts to the owner (MC-SUP-01: "the line disconnected" must reach a
 * phone within a minute, not only the in-app bell).
 *
 * TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID in .env; TELEGRAM_API_BASE only for the local
 * copy (its fake Bot API). Unset = silently off. Never throws: an alert path must
 * never break the monitor that called it.
 */
export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export async function sendTelegram(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return false;
  const base = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.warn("[telegram] alert not sent:", err instanceof Error ? err.message : err);
    return false;
  }
}
