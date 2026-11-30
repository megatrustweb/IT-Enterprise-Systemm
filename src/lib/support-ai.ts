import { supportDb, type SupportCase } from "@/lib/support-cases";
import { supportDashboard, periodRange, type Period } from "@/lib/support-reports";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { selectInChunks } from "@/lib/supabase-chunk";

/**
 * Claude's read of the support team for a period (manager-triggered): how many each
 * agent solved, the faults customers keep coming back with, a rating of the service,
 * and a KPI verdict per agent.
 *
 * The NUMBERS are ours (support_cases / events — see support-reports), handed to the
 * model as facts; Claude reads the conversations for what numbers cannot say (what
 * broke, how well it was handled). Counts in the stored report always come from our
 * data, never from the model. No phone number is ever sent: cases are "#id".
 *
 * Same call style as ai-analysis.ts: native Messages API via fetch, no temperature,
 * JSON-only contract in the prompt, defended by extractJson().
 */

const MODEL = process.env.SUPPORT_AI_MODEL?.trim() || "claude-sonnet-5-5";
const API_BASE = (process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com").replace(/\/+$/, "");
const MAX_CASES = 120;
const MAX_TRANSCRIPT_CHARS = 45_000;

export type AiAgentVerdict = {
  username: string;
  name: string;
  score: number; // 0-100
  solved: number;
  new_cases: number;
  first_response_avg_min: number | null;
  kpi_verdict: string;
  strengths: string[];
  improve: string[];
};
export type AiReport = {
  summary: string;
  service_rating: { score: number; label: string; strengths: string[]; weaknesses: string[] };
  recurring_issues: { issue: string; count: number; devices: string[]; examples: string[]; fix_suggestion: string }[];
  agents: AiAgentVerdict[];
  recommendations: string[];
};

function db() {
  const c = supportDb();
  if (!c) throw new Error("database not configured");
  return c;
}

function extractJson(text: string): string {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  return first >= 0 && last > first ? t.slice(first, last + 1) : t;
}
const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
const strs = (v: unknown, max = 6, len = 300) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, len)).filter(Boolean).slice(0, max) : []);

/** What Claude reads: our numbers + a compact transcript per case (no phone numbers). */
async function buildInput(period: Period, from?: string | null, to?: string | null) {
  const range = periodRange(period, from, to);
  const dash = await supportDashboard(period, from, to);
  const CASE_COLS = "id, customer_phone, customer_name, status, owner_username, owner_name, source, odoo_ticket, escalation_reason, opened_at, first_response_at, closed_at";
  const [opened, closed] = await Promise.all([
    db().from("support_cases").select(CASE_COLS).gte("opened_at", range.from).lt("opened_at", range.to).order("opened_at", { ascending: false }).limit(MAX_CASES),
    db().from("support_cases").select(CASE_COLS).gte("closed_at", range.from).lt("closed_at", range.to).order("closed_at", { ascending: false }).limit(MAX_CASES),
  ]);
  const byId = new Map<number, SupportCase>();
  for (const c of [...((opened.data || []) as SupportCase[]), ...((closed.data || []) as SupportCase[])]) byId.set(c.id, c);
  const cases = [...byId.values()].slice(0, MAX_CASES);

  // Devices from renewals, so recurring faults can be tied to a product.
  const phones = [...new Set(cases.map((c) => c.customer_phone))];
  const deviceOf = new Map<string, string>();
  if (phones.length) {
    const { data: ren } = await selectInChunks<{ customer_phone: string; device: string | null }>(phones, (chunk) =>
      db().from("support_renewals").select("customer_phone, device").in("customer_phone", chunk),
    );
    for (const r of ren) if (r.device) deviceOf.set(r.customer_phone, r.device);
  }
  const msgsByPhone = new Map<string, { direction: string; body: string; at: string }[]>();
  if (phones.length) {
    const { data: msgs } = await selectInChunks<{ customer_phone: string; direction: string; body: string | null; created_at: string; raw_payload: { instance?: string } | null }>(phones, (chunk) =>
      db()
        .from("whatsapp_messages")
        .select("customer_phone, direction, body, created_at, raw_payload")
        .in("customer_phone", chunk)
        .gte("created_at", new Date(Date.parse(range.from) - 3 * 86400000).toISOString())
        .lt("created_at", range.to)
        .order("created_at", { ascending: true })
        .limit(6000),
    );
    for (const m of msgs) {
      const inst = String(m.raw_payload?.instance || "");
      if (inst && inst !== SUPPORT_INSTANCE) continue;
      const body = String(m.body || "").replace(/\s+/g, " ").trim();
      if (!body || body.length < 2) continue;
      const list = msgsByPhone.get(m.customer_phone) || [];
      list.push({ direction: m.direction, body, at: m.created_at });
      msgsByPhone.set(m.customer_phone, list);
    }
  }

  const STATUS_AR: Record<string, string> = { in_progress: "قيد الحل", no_answer: "لم يرد", maintenance: "صيانة", escalated: "تصعيد للمدير", solved: "تم الحل" };
  let budget = MAX_TRANSCRIPT_CHARS;
  const blocks: string[] = [];
  for (const c of cases) {
    const msgs = (msgsByPhone.get(c.customer_phone) || []).slice(0, 10);
    const lines = msgs.map((m) => `${m.direction === "outbound" ? "الموظف" : "العميل"}: ${m.body.slice(0, 180)}`);
    const head =
      `[حالة #${c.id}] الحالة: ${STATUS_AR[c.status] || c.status} | الموظف: ${c.owner_name || "—"}` +
      `${c.source === "call_center" ? " | محوّلة من الكول سنتر" : ""}${c.odoo_ticket ? ` | صيانة ${c.odoo_ticket}` : ""}` +
      `${deviceOf.get(c.customer_phone) ? ` | الجهاز: ${deviceOf.get(c.customer_phone)}` : ""}` +
      `${c.escalation_reason ? ` | سبب التصعيد: ${c.escalation_reason}` : ""}` +
      `${c.first_response_at ? ` | أول رد بعد ${Math.round((Date.parse(c.first_response_at) - Date.parse(c.opened_at)) / 60000)} دقيقة` : " | لسه مفيش رد"}`;
    const block = [head, ...lines].join("\n");
    if (block.length > budget) break;
    budget -= block.length;
    blocks.push(block);
  }

  const agents = dash.agents.filter((a) => a.role !== "manager");
  const stats = {
    period: range.label,
    totals: dash.totals,
    agents: agents.map((a) => ({
      username: a.username, name: a.name, new_cases: a.new_cases, solved: a.solved, solve_rate: a.solve_rate,
      first_response_avg_min: a.first_response_avg_min, resolution_avg_min: a.resolution_avg_min,
      no_answer: a.no_answer, maintenance: a.maintenance, escalated: a.escalated,
      transfers_out: a.transfers_out, transfers_in: a.transfers_in, break_minutes: a.break_minutes,
    })),
  };
  return { range, stats, transcripts: blocks, casesAnalyzed: blocks.length };
}

function prompt(input: Awaited<ReturnType<typeof buildInput>>, lang: "ar" | "en") {
  const system =
    "أنت مدير جودة خبير في الدعم الفني لشركة بيردي (كاميرات داش كام وأجهزة GPS في السعودية). " +
    "بتحلل شغل فريق الدعم الفني على الواتساب لفترة محددة: الأرقام اللي هتوصلك حقائق من النظام، والمحادثات عينات حقيقية. " +
    "اكتب بالعربي المصري البسيط، مختصر وعملي. رُدّ بـJSON فقط بدون أي نص قبله أو بعده.";
  const user =
    `الفترة: ${input.range.label}\n\n` +
    `الأرقام (حقائق من النظام — متغيّرهاش):\n${JSON.stringify(input.stats)}\n\n` +
    `عينات المحادثات (${input.transcripts.length} حالة):\n<<<CASES\n${input.transcripts.join("\n\n")}\nCASES>>>\n\n` +
    "المطلوب JSON بالشكل ده بالظبط:\n" +
    "{\n" +
    '  "summary": "3-4 سطور: الصورة العامة للفترة",\n' +
    '  "service_rating": { "score": 0-100, "label": "ممتاز|جيد جداً|جيد|مقبول|ضعيف", "strengths": ["..."], "weaknesses": ["..."] },\n' +
    '  "recurring_issues": [ { "issue": "اسم العطل المتكرر", "count": عدد الحالات اللي فيها العطل ده من العينات, "devices": ["الأجهزة المرتبطة لو معروفة"], "examples": ["#رقم الحالة"], "fix_suggestion": "إزاي نقلل العطل ده أو نحله أسرع" } ],\n' +
    '  "agents": [ { "username": "m_...", "score": 0-100, "kpi_verdict": "سطر: تقييم KPI بتاعه", "strengths": ["..."], "improve": ["..."] } ],\n' +
    '  "recommendations": ["توصيات للمدير مرتبة بالأهمية"]\n' +
    "}\n" +
    "رتّب recurring_issues من الأكثر للأقل (أقصى 8). اعمل agents لكل موظف في الأرقام. " +
    "قيّم كل موظف من الأرقام (الحل، سرعة أول رد، لم يرد، التصعيد) ومن جودة ردوده في العينات." +
    (lang === "en" ? "\nWrite every text value in the JSON in clear, simple English (the manager reads the English screen)." : "");
  return { system, user };
}

/** Run Claude on a period and store the report. Manager-only at the route. */
export async function runSupportAnalysis(period: Period, from: string | null | undefined, to: string | null | undefined, by: { username: string; name: string | null }, lang: "ar" | "en" = "ar") {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY not set");
  const input = await buildInput(period, from, to);
  const { system, user } = prompt(input, lang);

  let result: AiReport | null = null;
  let modelUsed = MODEL;
  let error: string | null = null;
  try {
    const res = await fetch(`${API_BASE}/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(120_000),
    });
    const j = (await res.json()) as { model?: string; content?: { type?: string; text?: string }[]; error?: { message?: string } };
    if (!res.ok) throw new Error(j?.error?.message || `Anthropic error ${res.status}`);
    modelUsed = j.model || MODEL;
    const text = (j.content || []).filter((b) => b?.type === "text").map((b) => b.text || "").join("").trim();
    const raw = JSON.parse(extractJson(text)) as Record<string, unknown>;

    // Our numbers win: solved / new cases / first response come from the system.
    const statsBy = new Map(input.stats.agents.map((a) => [a.username, a]));
    const sr = (raw.service_rating || {}) as Record<string, unknown>;
    result = {
      summary: String(raw.summary || "").slice(0, 1500),
      service_rating: { score: clamp(sr.score), label: String(sr.label || "").slice(0, 40), strengths: strs(sr.strengths), weaknesses: strs(sr.weaknesses) },
      recurring_issues: (Array.isArray(raw.recurring_issues) ? raw.recurring_issues : []).slice(0, 8).map((x) => {
        const o = (x || {}) as Record<string, unknown>;
        return { issue: String(o.issue || "").slice(0, 160), count: Math.max(0, Math.round(Number(o.count) || 0)), devices: strs(o.devices, 6, 80), examples: strs(o.examples, 6, 40), fix_suggestion: String(o.fix_suggestion || "").slice(0, 400) };
      }),
      agents: input.stats.agents.map((a) => {
        const m = ((Array.isArray(raw.agents) ? raw.agents : []) as Record<string, unknown>[]).find((x) => String(x?.username || "").toLowerCase() === a.username) || {};
        const s = statsBy.get(a.username)!;
        return { username: a.username, name: a.name, score: clamp(m.score), solved: s.solved, new_cases: s.new_cases, first_response_avg_min: s.first_response_avg_min, kpi_verdict: String(m.kpi_verdict || "").slice(0, 300), strengths: strs(m.strengths), improve: strs(m.improve) };
      }),
      recommendations: strs(raw.recommendations, 8, 400),
    };
  } catch (e) {
    error = e instanceof Error ? e.message : "analysis failed";
  }

  const { data, error: insErr } = await db()
    .from("support_ai_reports")
    .insert({ period, range_from: input.range.from, range_to: input.range.to, label: lang === "en" ? input.range.label_en : input.range.label, created_by: by.username, created_by_name: by.name, model: modelUsed, cases_analyzed: input.casesAnalyzed, stats: input.stats, result, error })
    .select("id, period, label, range_from, range_to, created_by_name, model, cases_analyzed, stats, result, error, created_at")
    .maybeSingle();
  if (insErr) throw new Error(insErr.message);
  return data;
}

export async function listSupportReports(limit = 15) {
  const { data } = await db().from("support_ai_reports").select("id, period, label, created_by_name, model, cases_analyzed, error, created_at").order("created_at", { ascending: false }).limit(limit);
  return data || [];
}
export async function getSupportReport(id: number) {
  const { data } = await db().from("support_ai_reports").select("id, period, label, range_from, range_to, created_by_name, model, cases_analyzed, stats, result, error, created_at").eq("id", id).maybeSingle();
  return data;
}
