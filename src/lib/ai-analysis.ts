/**
 * AI conversation-quality analysis (Claude / Anthropic). Feeds a WhatsApp lead
 * conversation to Claude and gets back a structured verdict on the agent's
 * performance: reply quality, expected customer satisfaction, likelihood of
 * closing a sale, and whether the agent needs training. Arabic in/out (the
 * conversations are Arabic).
 *
 * Switched from OpenAI to Claude on 2026-11-04. Same request shape kept simple:
 * the native Messages API, no SDK (the project installs neither), no temperature
 * (current Claude models reject a non-default value), and the JSON-only contract
 * lives in the prompt — defended on the way out by extractJson().
 */

const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-haiku-5-5";
const ANTHROPIC_VERSION = "2023-06-01";

export type ConversationAnalysis = {
  response_quality: number; // 0-100
  customer_satisfaction: number; // 0-100
  sales_likelihood: number; // 0-100
  needs_training: boolean;
  training_areas: string;
  summary: string;
  tips: string[];
};

export type AnalyzeInput = {
  messages: { direction: string; body: string | null; created_at?: string }[];
  agentName?: string | null;
  customerName?: string | null;
};

function buildTranscript(input: AnalyzeInput): string {
  return input.messages
    .filter((m) => String(m.body || "").trim())
    .map((m) => {
      const who = m.direction === "outbound" ? "الموظف" : "العميل";
      return `${who}: ${String(m.body).trim()}`;
    })
    .join("\n");
}

const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

/**
 * The model is told to return JSON only, but a stray sentence or a ```json fence
 * would break JSON.parse. Pull the object out before parsing rather than trust
 * the model to never add a word.
 */
function extractJson(text: string): string {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  return first >= 0 && last > first ? t.slice(first, last + 1) : t;
}

/** Analyze one conversation. Returns null on any failure (best-effort). */
export async function analyzeConversation(
  input: AnalyzeInput,
): Promise<{ ok: true; data: ConversationAnalysis; model: string } | { ok: false; error: string }> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return { ok: false, error: "ANTHROPIC_API_KEY not set" };

  const transcript = buildTranscript(input);
  if (!transcript || transcript.length < 10) return { ok: false, error: "conversation too short to analyze" };

  const system =
    "أنت خبير جودة خدمة عملاء ومبيعات محترف. مهمتك تحليل محادثة واتساب بين موظف مبيعات (الموظف) وعميل محتمل (العميل) بموضوعية، " +
    "وتقييم أداء الموظف. رُدّ بصيغة JSON فقط بدون أي نص إضافي.";

  const user =
    `اسم الموظف: ${input.agentName || "غير معروف"}\n` +
    `اسم العميل: ${input.customerName || "غير معروف"}\n\n` +
    `المحادثة:\n${transcript.slice(0, 6000)}\n\n` +
    "حلّل أداء الموظف وأرجِع JSON بالحقول التالية بالظبط:\n" +
    "{\n" +
    '  "response_quality": رقم 0-100 (جودة ردود الموظف: وضوح، سرعة، احترافية، معالجة اعتراضات),\n' +
    '  "customer_satisfaction": رقم 0-100 (نسبة رضا العميل المتوقعة من ردود الموظف),\n' +
    '  "sales_likelihood": رقم 0-100 (احتمال إتمام الموظف للبيع بأسلوبه ده),\n' +
    '  "needs_training": true أو false (هل الموظف محتاج تدريب؟),\n' +
    '  "training_areas": "نص عربي قصير بالمجالات اللي محتاج يتحسّن فيها، أو \\"لا يوجد\\"",\n' +
    '  "summary": "ملخص عربي قصير (سطرين) للمحادثة وتقييم الأداء",\n' +
    '  "tips": ["نصيحة عملية 1", "نصيحة 2", "نصيحة 3"] (نصايح عربية مختصرة لتحسين الأداء)\n' +
    "}";

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        // Headroom: Haiku's adaptive thinking shares this budget with the JSON,
        // so a terse 700 (the old OpenAI cap, no thinking) would truncate here.
        model: ANTHROPIC_MODEL,
        max_tokens: 2048,
        system,
        messages: [{ role: "user", content: user }],
      }),
      cache: "no-store",
    });
    const json = (await res.json()) as {
      content?: { type?: string; text?: string }[];
      error?: { message?: string };
    };
    if (!res.ok) return { ok: false, error: json?.error?.message || `Anthropic error ${res.status}` };
    // content is a list of blocks; keep the text ones (a model with thinking on
    // returns thinking blocks first — those carry no text field here).
    const content = (json.content || [])
      .filter((b) => b?.type === "text" && typeof b.text === "string")
      .map((b) => b.text as string)
      .join("")
      .trim();
    if (!content) return { ok: false, error: "empty response from model" };
    const parsed = JSON.parse(extractJson(content)) as Partial<ConversationAnalysis>;
    return {
      ok: true,
      model: ANTHROPIC_MODEL,
      data: {
        response_quality: clamp(parsed.response_quality),
        customer_satisfaction: clamp(parsed.customer_satisfaction),
        sales_likelihood: clamp(parsed.sales_likelihood),
        needs_training: Boolean(parsed.needs_training),
        training_areas: String(parsed.training_areas || "").slice(0, 500),
        summary: String(parsed.summary || "").slice(0, 800),
        tips: Array.isArray(parsed.tips) ? parsed.tips.map((t) => String(t)).slice(0, 6) : [],
      },
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "analysis failed" };
  }
}
