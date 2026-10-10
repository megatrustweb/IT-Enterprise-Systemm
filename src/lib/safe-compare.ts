import { timingSafeEqual } from "crypto";

/**
 * Constant-time comparison for secrets: tokens, passwords, signatures.
 *
 * `===` stops at the first byte that differs, so how long it takes to say "no"
 * leaks how much of a guess was right. Repeated enough times over a network that
 * recovers the secret byte by byte. Every secret comparison in this codebase goes
 * through here.
 *
 * An empty `expected` returns false: a missing secret must never authorise anyone.
 */
export function safeEqual(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  const exp = String(expected ?? "");
  if (exp.length === 0) return false;

  const a = Buffer.from(String(provided ?? ""), "utf8");
  const b = Buffer.from(exp, "utf8");

  if (a.length !== b.length) {
    // Compare something of the same size anyway, so a wrong length costs the same
    // time as a wrong value and does not reveal the secret's length.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}
