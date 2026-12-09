/**
 * Numbers that may write to us but must never become anybody's lead.
 *
 * Facebook's confirmation-code sender reached the new line, was distributed to
 * an agent like any customer, and sat on his list as a lead he could never close
 * — he had been handed a robot. Banks, couriers, OTP senders and the platforms'
 * own service numbers all do the same thing, and every one of them takes a turn
 * in the rotation that a real customer should have had.
 *
 * The rule is about distribution, not visibility: the message is still stored
 * and still shown, because sometimes a verification code is exactly what
 * somebody needs to go and read. It simply never becomes a lead.
 *
 * Deliberately NOT a list of numbers to maintain by hand. A list like that is
 * out of date the day after it is written, and nobody remembers to add to it.
 * These are shape tests, and each one is here because something real matched it.
 */

/**
 * Country codes we actually sell in. Everything else is a service sender.
 *
 * Started as GCC + Egypt only, which silently dropped real Arabic-speaking
 * customers writing in from the rest of the Arab world (a Yemeni asking
 * "مرحبًا! هل يمكنني الحصول على مزيد من المعلومات حول هذا؟" was never
 * distributed — it just sat on nobody's list, indistinguishable from the
 * leads that never arrived). Widened to the whole Arab League: our ads run
 * in Arabic and reach the whole region, not just the original launch markets.
 */
const MARKET_PREFIXES = [
  "20", "966", "971", "965", "968", "973", "974", // original: Egypt, Saudi, UAE, Kuwait, Oman, Bahrain, Qatar
  "967", "962", "961", "964", "963", "970", // Yemen, Jordan, Lebanon, Iraq, Syria, Palestine
  "249", "252", "253", "222", // Sudan, Somalia, Djibouti, Mauritania
  "212", "213", "216", "218", "269", // Morocco, Algeria, Tunisia, Libya, Comoros
];

/** Senders that identify themselves in the text rather than by number. */
const SERVICE_TEXT = [
  "confirmation code",
  "verification code",
  "security code",
  "is your whatsapp code",
  "رمز التحقق",
  "كود التحقق",
  "رمز الدخول",
  "لا تشارك هذا الرمز",
  "do not share this code",
];

/**
 * Phrases only an automated sender writes. Any one of them is enough on its own.
 *
 * The words above are not: a customer writing "ما وصلني كود التحقق" ("the
 * verification code never arrived") uses them too, and was being refused as a
 * robot (2026-11-19). So a message carrying the words must ALSO carry a code (four
 * to eight digits, possibly grouped as 123-456) or one of these phrases.
 */
const AUTOMATED_ONLY = [
  "do not share",
  "don't share",
  "لا تشارك",
  "is your whatsapp code",
  "is your verification code",
  "is your confirmation code",
  "رمز التحقق الخاص بك",
];
const CODE = /(^|\D)(\d[ -]?){3,7}\d(\D|$)/;

/** Eastern-Arabic and Persian digits as ASCII, so a code written ١٢٣٤٥٦ still counts. */
function asciiDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Arabic script anywhere in the message. */
const ARABIC = /[؀-ۿ]/;

/**
 * The Arabic labels both webhooks write IN PLACE of a message that has no text
 * (a captionless photo, a PDF, a voice note, a reaction...). They say nothing
 * about the sender's language, so they are removed before the Arabic test: a
 * courier abroad sending "[ملف] invoice.pdf" is not an Arabic speaker.
 */
const MEDIA_LABELS =
  /\[(?:صورة|فيديو|رسالة صوتية|ملف|ملصق|استيكر|تفاعل|جهة اتصال|جهات اتصال|استطلاع|موقع|رد تفاعلي)\]|^تفاعل: /g;

export type NotACustomer = { reason: string } | null;

/**
 * Why this sender should not become a lead, or null when it is a real customer.
 *
 * The reason is returned rather than a bare boolean so the webhook can log WHY
 * a message was not distributed. "It just didn't appear" is the failure mode
 * that costs a day of looking.
 */
export function notACustomer(phone: unknown, body?: unknown): NotACustomer {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return { reason: "no number" };

  const text = String(body ?? "").toLowerCase();
  if (SERVICE_TEXT.some((marker) => text.includes(marker))) {
    const automated = AUTOMATED_ONLY.some((phrase) => text.includes(phrase)) || CODE.test(asciiDigits(text));
    if (automated) return { reason: "sends verification codes" };
  }

  // A @lid is 13-15 digits and is not a phone number at all; it is handled
  // elsewhere and must not be judged by these rules.
  if (digits.length >= 14) return null;

  // Short codes: no real customer has a number this short.
  if (digits.length <= 7) return { reason: "short code" };

  // Outside the markets we sell in. Written as a positive list on purpose —
  // naming the countries we serve ages far better than guessing at the ones we
  // do not.
  //
  // Except someone who writes ARABIC (2026-11-19). In practice that is an expat
  // living in the Gulf, answering our Arabic ads with the SIM they brought from
  // home: two Black Friday ad replies from +92 and +221 sat on nobody's list,
  // and nothing told a manager they existed. Service senders abroad write in
  // English, and a code sender writing Arabic is still caught by the test above.
  if (!MARKET_PREFIXES.some((p) => digits.startsWith(p))) {
    if (ARABIC.test(text.replace(MEDIA_LABELS, ""))) return null;
    return { reason: "outside our markets (+" + digits.slice(0, 3) + ")" };
  }

  return null;
}
