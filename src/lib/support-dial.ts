/**
 * Dial normalization for the Birdie / KSA technical-support gateway.
 *
 * The support PBX's outbound gateway expects Saudi numbers as `00` + the
 * subscriber number (no country code, no local trunk zero). So every form the
 * agent might type or that arrives from WhatsApp collapses to the same target:
 *   0573625009    -> 00573625009   (drop the local trunk 0, add 00)
 *   966573625009  -> 00573625009   (drop the 966 country code, add 00)
 *   573625009     -> 00573625009   (bare subscriber, add 00)
 *   00573625009   -> 00573625009   (already gateway-formatted, untouched)
 */
export function normalizeSupportSaudiDial(raw: string | number | null | undefined): string {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits; // already prefixed for the gateway
  if (digits.startsWith("966")) digits = digits.slice(3);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return `00${digits}`;
}
