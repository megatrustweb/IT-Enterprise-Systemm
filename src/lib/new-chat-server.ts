import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession, isReadOnlyMonitor, type SessionPayload } from "@/lib/session";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { listCloudNumbers, type CloudNumber } from "@/lib/whatsapp-cloud-numbers-db";
import { evolutionLineKeys, evolutionLine } from "@/lib/whatsapp-evolution-lines";
import { listCloudTemplates, buildTemplateComponents, type CloudTemplate } from "@/lib/whatsapp-cloud";
import { resolveWhatsAppSend, sendWhatsAppTemplate, sendWhatsAppText, type SendTarget } from "@/lib/whatsapp-send";
import { checkSendAllowed } from "@/lib/whatsapp-rate-limit";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { setConversationNameIfEmpty } from "@/lib/whatsapp-messages-db";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

/**
 * "Start a conversation with a number that is not in my chats" — the phone app's search
 * (2026-11-24, owner's request).
 *
 *   GET  /api/whatsapp/new-chat?phone=…            who has this customer, and the lines I may use
 *   GET  /api/whatsapp/new-chat/templates?line=…   the approved templates of ONE official line
 *   POST /api/whatsapp/new-chat                    send the first message
 *
 * The rules, all decided here from the verified session (the app only shows them):
 *  - A customer who is with ANOTHER agent anywhere in the system is refused, with that
 *    agent's name: a first message from me would land in her chat, not in mine.
 *    Technical Support only gets the name as a note: it answers everyone's customers from
 *    its own line, and a support thread never moves the sales owner.
 *    A customer already with me opens my chat instead.
 *  - Lines: the official (Meta) numbers and the linked numbers the agent works on — the
 *    number's own agent list (distribute_to), or the brand's numbers when the list is empty.
 *    Support agents get the support line. Managers and the owner get every line.
 *  - An official number may only open with an approved template (Meta's rule); a linked
 *    number sends a normal message (it has no templates). A reply-only line never opens a
 *    conversation, and a line that is down is shown but not offered.
 *  - Linked numbers: at most NEW_CHATS_PER_DAY new conversations per agent per day, to keep
 *    a cold-messaging burst from getting a line banned.
 */

const NEW_CHATS_PER_DAY = 50;
const SUPPORT_LINE = "birdie_support_2";
const NO_STORE = { "Cache-Control": "no-store" };

/** Our own numbers, for the agent to see which line is which (not customer data). */
const LINE_INFO: Record<string, { label: string; number?: string }> = {
  birdie_sa: { label: "بيردي — الرقم الرسمي" },
  melsya_sa: { label: "مليسة — الرقم الرسمي" },
  birdie_respond: { label: "بيردي — رقم ريسبوند", number: "+966 59 549 0006" },
  melsya_2: { label: "مليسة", number: "+971 54 494 9408" },
  mismon: { label: "مس مون", number: "+971 58 671 3309" },
  iboria: { label: "إيبوريا", number: "+20 108 080 5821" },
  [SUPPORT_LINE]: { label: "بيردي — الدعم الفني" },
};

export type NewChatLine = {
  key: string;
  kind: "official" | "linked";
  brand: string;
  label: string;
  number: string | null;
  /** Official numbers open only with an approved template. */
  needs_template: boolean;
  available: boolean;
  /** Arabic, shown under a line that is not available. */
  reason?: string;
};

class NewChatError extends Error {
  constructor(public status: number, public messageAr: string, public extra: Record<string, unknown> = {}) {
    super(messageAr);
  }
}

let client: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new NewChatError(500, "السيرفر مش متظبط (Supabase)");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** The number as stored: digits, country code added for a local 05… / 01… / 5… / 1… form. */
export function cleanPhone(input: unknown): string {
  let d = normalizeWhatsAppPhone(String(input ?? "")) || String(input ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^5\d{8}$/.test(d)) d = `966${d}`;
  if (/^1[0125]\d{8}$/.test(d)) d = `20${d}`;
  return /^[1-9]\d{9,14}$/.test(d) ? d : "";
}

type Actor = {
  username: string;
  name: string;
  isManager: boolean;
  isSupport: boolean;
  brand: string;
};

async function actorFor(session: SessionPayload | null): Promise<Actor> {
  if (!session?.u) throw new NewChatError(401, "لازم تسجّل دخول الأول");
  if (isReadOnlyMonitor(session)) throw new NewChatError(403, "وضع المتابعة فقط — مينفعش تبدأ محادثات");
  const username = String(session.u).trim().toLowerCase();
  const r = String(session.r || "").toLowerCase();
  if (r === "admin") return { username, name: String(session.n || "Owner"), isManager: true, isSupport: false, brand: "" };
  const { data: agent } = await getAgentByUsername(username);
  if (!agent || String(agent.status || "active").toLowerCase() !== "active") {
    throw new NewChatError(403, "حسابك مش متسجل كإيجنت على الخطوط");
  }
  const role = String(agent.role || "").toLowerCase();
  return {
    username,
    name: String(agent.display_name || session.n || username),
    isManager: role === "manager" || role === "supervisor",
    isSupport: String(agent.team || "").toLowerCase() === "birdie_support",
    brand: String(agent.brand || "").toLowerCase(),
  };
}

function lineHealth(): Record<string, { health?: string }> {
  try {
    return JSON.parse(fs.readFileSync(path.join(process.cwd(), ".data", "line-health.json"), "utf8"));
  } catch {
    return {};
  }
}

const tplCache = new Map<string, { at: number; list: CloudTemplate[] }>();
async function approvedTemplates(wabaId: string): Promise<CloudTemplate[]> {
  const hit = tplCache.get(wabaId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const list = (await listCloudTemplates(wabaId).catch(() => [] as CloudTemplate[])).filter(
    (t) => String(t.status).toUpperCase() === "APPROVED",
  );
  tplCache.set(wabaId, { at: Date.now(), list });
  return list;
}

function mayUse(actor: Actor, list: string[] | undefined, brand: string): boolean {
  if (actor.isManager) return true;
  const named = (list || []).map((u) => String(u).toLowerCase());
  return named.length ? named.includes(actor.username) : Boolean(actor.brand) && actor.brand === brand;
}

async function linesFor(actor: Actor): Promise<{ lines: NewChatLine[]; official: Map<string, CloudNumber> }> {
  const lines: NewChatLine[] = [];
  const official = new Map<string, CloudNumber>();
  const health = lineHealth();

  if (!actor.isSupport || actor.isManager) {
    for (const n of await listCloudNumbers()) {
      if (!n.active || n.replies_only) continue;
      if (!mayUse(actor, n.distribute_to, String(n.brand))) continue;
      official.set(n.key, n);
      const templates = await approvedTemplates(n.waba_id);
      lines.push({
        key: n.key,
        kind: "official",
        brand: String(n.brand),
        label: LINE_INFO[n.key]?.label || n.label || n.key,
        number: n.display_number || null,
        needs_template: true,
        available: templates.length > 0,
        ...(templates.length ? {} : { reason: "مفيش قوالب معتمدة متاحة للرقم ده لسه" }),
      });
    }
    for (const key of evolutionLineKeys()) {
      const cfg = evolutionLine(key);
      if (!cfg || !mayUse(actor, cfg.distribute_to, cfg.brand)) continue;
      const down = health[key]?.health && health[key].health !== "ok";
      lines.push({
        key,
        kind: "linked",
        brand: cfg.brand,
        label: LINE_INFO[key]?.label || key,
        number: LINE_INFO[key]?.number || null,
        needs_template: false,
        available: !cfg.replies_only && !down,
        ...(cfg.replies_only
          ? { reason: "الرقم ده للرد بس — مينفعش يبدأ محادثة" }
          : down
            ? { reason: "الخط مفصول دلوقتي" }
            : {}),
      });
    }
  }
  if (actor.isSupport || actor.isManager) {
    const down = health[SUPPORT_LINE]?.health && health[SUPPORT_LINE].health !== "ok";
    lines.push({
      key: SUPPORT_LINE,
      kind: "linked",
      brand: "birdie_support",
      label: LINE_INFO[SUPPORT_LINE].label,
      number: null,
      needs_template: false,
      available: !down,
      ...(down ? { reason: "الخط مفصول دلوقتي" } : {}),
    });
  }
  // Usable lines first, official before linked.
  lines.sort((a, b) => Number(b.available) - Number(a.available) || (a.kind === b.kind ? 0 : a.kind === "official" ? -1 : 1));
  return { lines, official };
}

type Holder =
  | { state: "free" }
  | { state: "mine"; instance: string | null }
  // blocking: false for Technical Support, which answers everyone's customers from its own
  // line (a support thread never moves the sales owner) — it gets the name as a note only.
  | { state: "other"; owner_name: string; blocking: boolean };

/** Who has this customer, across the whole system. */
async function holderOf(phone: string, actor: Actor): Promise<Holder> {
  const { data, error } = await db()
    .from("customer_owners")
    .select("owner_username, owner_name")
    .eq("customer_phone", phone)
    .maybeSingle();
  if (error) throw new NewChatError(503, "مش قادر أتأكد من العميل دلوقتي — جرّب تاني");
  const owner = String((data as { owner_username?: string | null } | null)?.owner_username || "").toLowerCase();
  if (!owner) return { state: "free" };
  if (owner === actor.username) {
    const { data: conv } = await db()
      .from("whatsapp_conversations")
      .select("instance")
      .eq("customer_phone", phone)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return { state: "mine", instance: (conv as { instance?: string | null } | null)?.instance ?? null };
  }
  let name = String((data as { owner_name?: string | null }).owner_name || "").trim();
  if (!name) {
    const { data: agent } = await getAgentByUsername(owner);
    name = String(agent?.display_name || owner);
  }
  return { state: "other", owner_name: name, blocking: !actor.isSupport };
}

async function newChatsToday(username: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await db()
    .from("whatsapp_messages")
    .select("id", { count: "exact", head: true })
    .eq("direction", "outbound")
    .gte("created_at", since)
    .eq("raw_payload->>new_chat", "linked")
    .eq("raw_payload->>sent_by", username);
  return count || 0;
}

/* ---------------------------------------------------------------------------------------- */

export async function newChatCheck(req: NextRequest) {
  return guard(async () => {
    const actor = await actorFor(readSession(req));
    const phone = cleanPhone(req.nextUrl.searchParams.get("phone"));
    const { lines } = await linesFor(actor);
    if (!phone) return { ok: true, phone: "", valid: false, holder: null, lines };
    return { ok: true, phone, valid: true, holder: await holderOf(phone, actor), lines };
  });
}

export async function newChatTemplates(req: NextRequest) {
  return guard(async () => {
    const actor = await actorFor(readSession(req));
    const key = String(req.nextUrl.searchParams.get("line") || "").trim().toLowerCase();
    const { official } = await linesFor(actor);
    const n = official.get(key);
    if (!n) throw new NewChatError(403, "الرقم ده مش متاح لك");
    const list = await approvedTemplates(n.waba_id);
    return {
      ok: true,
      templates: list.map((t) => ({ name: t.name, language: t.language, varCount: t.varCount, bodyText: t.bodyText, category: t.category })),
    };
  });
}

export async function newChatSend(req: NextRequest) {
  return guard(async () => {
    const type = String(req.headers.get("content-type") || "").toLowerCase();
    if (!type.startsWith("application/json")) throw new NewChatError(415, "الطلب لازم يكون JSON");
    const session = readSession(req);
    const actor = await actorFor(session);
    const body = ((await req.json().catch(() => null)) || {}) as Record<string, unknown>;
    const phone = cleanPhone(body.phone);
    if (!phone) throw new NewChatError(400, "اكتب رقم صحيح بكود الدولة");
    const key = String(body.line || "").trim().toLowerCase();
    const { lines, official } = await linesFor(actor);
    const line = lines.find((l) => l.key === key);
    if (!line) throw new NewChatError(403, "الخط ده مش متاح لك");
    if (!line.available) throw new NewChatError(409, line.reason || "الخط ده مش متاح دلوقتي");

    const holder = await holderOf(phone, actor);
    if (holder.state === "other" && holder.blocking) {
      throw new NewChatError(409, `العميل ده مع ${holder.owner_name} — مينفعش تبدأ معاه محادثة`, { holder });
    }
    if (holder.state === "mine") {
      throw new NewChatError(409, "العميل ده عندك بالفعل — افتح المحادثة", { holder });
    }

    const customerName = String(body.customerName || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
    let target: SendTarget | null;
    let sent: { ok: boolean; wa_message_id: string | null; error?: string; status?: number };
    let shownBody: string;
    const rawPayload: Record<string, unknown> = { sent_by: actor.username, sent_by_name: actor.name };

    if (line.kind === "official") {
      const n = official.get(key)!;
      const tpl = (body.template || {}) as Record<string, unknown>;
      const name = String(tpl.name || "").trim();
      const chosen = (await approvedTemplates(n.waba_id)).find((t) => t.name === name && (!tpl.language || t.language === tpl.language));
      if (!chosen) throw new NewChatError(400, "اختار قالب معتمد");
      const vars = (Array.isArray(tpl.variables) ? tpl.variables : []).map((v) => String(v ?? "").slice(0, 200));
      while (vars.length < chosen.varCount) vars.push(customerName || "عميلنا العزيز");
      vars.length = chosen.varCount;
      target = { provider: "cloud", routeId: n.phone_number_id, numberKey: n.key };
      sent = await sendWhatsAppTemplate(target, phone, chosen.name, chosen.language, buildTemplateComponents(vars));
      shownBody = chosen.bodyText ? chosen.bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, i) => vars[Number(i) - 1] ?? "") : `📋 قالب: ${chosen.name}`;
      Object.assign(rawPayload, { instance: n.key, provider: "cloud", template: chosen.name, template_lang: chosen.language, new_chat: "official" });
    } else {
      const text = String(body.text || "").trim().slice(0, 4000);
      if (!text) throw new NewChatError(400, "اكتب الرسالة الأولى");
      if (!actor.isManager && (await newChatsToday(actor.username)) >= NEW_CHATS_PER_DAY) {
        throw new NewChatError(429, `وصلت للحد اليومي (${NEW_CHATS_PER_DAY} محادثة جديدة من الأرقام غير الرسمية) — ده لحماية الخطوط من الحظر`);
      }
      target = key === SUPPORT_LINE ? await resolveWhatsAppSend("birdie_support", phone) : { provider: "evolution", routeId: key, numberKey: key };
      if (!target) throw new NewChatError(503, "الخط مش متصل دلوقتي");
      const cfg = evolutionLine(key);
      if (key !== SUPPORT_LINE && !cfg?.unrestricted) {
        const rate = await checkSendAllowed(target.numberKey);
        if (!rate.allowed) throw new NewChatError(429, "الخط ده وصل لحده في الإرسال دلوقتي — جرّب بعد شوية");
      }
      sent = await sendWhatsAppText(target, phone, text);
      shownBody = text;
      Object.assign(rawPayload, { instance: target.numberKey, provider: target.provider, new_chat: "linked" });
    }

    if (!sent.ok) {
      const notOnWhatsApp = /exists|not.*whatsapp|131026/i.test(String(sent.error || ""));
      throw new NewChatError(502, notOnWhatsApp ? "الرقم ده مش عليه واتساب" : `الرسالة مطلعتش: ${sent.error || "خطأ من واتساب"}`);
    }

    await saveWhatsAppOutboundEvent({
      customer_phone: phone,
      body: shownBody,
      status: "sent",
      wa_message_id: sent.wa_message_id,
      conversation_id: null,
      lead_id: null,
      call_id: null,
      agent_id: actor.username,
      brand: null,
      raw_payload: rawPayload,
    });
    const caught = await autoCatchOwner(phone, actor.username, actor.name, target.numberKey);
    if (customerName) await setConversationNameIfEmpty(phone, target.numberKey, customerName).catch(() => null);
    console.log(`[new-chat] ${actor.username} -> ${line.kind} ${target.numberKey}`);

    return {
      ok: true,
      phone,
      line: target.numberKey,
      owner: caught.owner,
      conversation: { phone, instance: target.numberKey, customer_name: customerName || null },
    };
  });
}

async function guard(run: () => Promise<object>): Promise<NextResponse> {
  try {
    return NextResponse.json(await run(), { headers: NO_STORE });
  } catch (err) {
    if (err instanceof NewChatError) {
      return NextResponse.json({ ok: false, error: err.messageAr, ...err.extra }, { status: err.status, headers: NO_STORE });
    }
    console.error("[new-chat] unexpected:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ ok: false, error: "حصلت مشكلة في السيرفر — جرّب تاني" }, { status: 500, headers: NO_STORE });
  }
}
