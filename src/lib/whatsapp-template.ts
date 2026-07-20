/**
 * Message variation for campaigns. Two mechanisms:
 *   1. Variables:  {{name}} , {{first_name}}  → filled per contact.
 *   2. Spintax:    {مرحباً|أهلاً|السلام عليكم}  → one variant picked randomly.
 * Sending identical literal text to many people is a strong spam/bot signal;
 * spintax makes each message unique.
 */

export type TemplateVars = Record<string, string | number | null | undefined>;

const VAR_RE = /\{\{\s*([\w.]+)\s*\}\}/g;
const SPIN_RE = /\{([^{}]*)\}/;

/** Fill {{variables}} then resolve {a|b|c} spintax into one unique message. */
export function renderTemplate(template: string, vars: TemplateVars = {}): string {
  // 1) variables (double braces) — unknown ones become empty.
  let out = String(template || "").replace(VAR_RE, (_, key: string) => {
    const value = vars[key];
    return value === null || value === undefined ? "" : String(value);
  });

  // 2) spintax (single braces) — resolve innermost groups first, repeatedly.
  let guard = 0;
  while (SPIN_RE.test(out) && guard < 500) {
    out = out.replace(SPIN_RE, (_, body: string) => {
      const options = String(body).split("|");
      return options[Math.floor(Math.random() * options.length)] ?? "";
    });
    guard += 1;
  }

  return out.replace(/\s{3,}/g, " ").trim();
}

/** Exact number of unique variants a spintax template can produce. */
export function countVariations(template: string): number {
  function count(t: string, depth: number): number {
    if (depth > 5000) return 1;
    const m = t.match(SPIN_RE);
    if (!m || m.index === undefined) return 1;
    const options = m[1].split("|");
    let total = 0;
    for (const opt of options) {
      const replaced = t.slice(0, m.index) + opt + t.slice(m.index + m[0].length);
      total += count(replaced, depth + 1);
      if (total > 1_000_000) return total; // cap runaway
    }
    return total;
  }
  return count(String(template || ""), 0);
}

/** Generate a few sample renders for previewing a template in the UI. */
export function previewVariations(template: string, vars: TemplateVars, n = 5): string[] {
  const samples: string[] = [];
  for (let i = 0; i < n; i += 1) samples.push(renderTemplate(template, vars));
  return samples;
}
