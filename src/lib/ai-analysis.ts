/**
 * AI conversation-quality analysis (OpenAI). Feeds a WhatsApp lead conversation to an
 * LLM and gets back a structured verdict on the agent's performance: reply quality,
 * expected customer satisfaction, likelihood of closing a sale, and whether the agent
 * needs training. Arabic in/out (the conversations are Arabic).
 */

const OPENAI_MODEL = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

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

/** Analyze one conversation. Returns null on any failure (best-effort). */
export async function analyzeConversation(
  input: AnalyzeInput,
): Promise<{ ok: true; data: ConversationAnalysis; model: string } | { ok: false; error: string }> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return { ok: false, error: "OPENAI_API_KEY not set" };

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
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.2,
        max_tokens: 700,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      cache: "no-store",
    });
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    };
    if (!res.ok) return { ok: false, error: json?.error?.message || `OpenAI error ${res.status}` };
    const content = json.choices?.[0]?.message?.content || "";
    const parsed = JSON.parse(content) as Partial<ConversationAnalysis>;
    return {
      ok: true,
      model: OPENAI_MODEL,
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
