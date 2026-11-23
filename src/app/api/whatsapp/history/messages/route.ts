import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";
import { readSession, canReadSupport } from "@/lib/session";
import { SUPPORT_TEAM, isSupportInstance, isSupportTeam } from "@/lib/whatsapp-support";
import { evolutionLine } from "@/lib/whatsapp-evolution-lines";
import {
  extractLidFromWaMessageId,
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function collectLinkedLids(
  supabase: SupabaseClient,
  phone: string,
  brand?: CallCenterBrand | null,
) {
  const normalized = normalizeWhatsAppPhone(phone);
  const digits = normalized.replace(/\D/g, "");
  const lids = new Set<string>();

  if (isWhatsAppLidPhone(normalized)) {
    lids.add(digits);
  }

  let outboundQuery = supabase
    .from("whatsapp_messages")
    .select("customer_phone, wa_message_id")
    .eq("direction", "outbound")
    .eq("customer_phone", normalized);
  if (brand) {
    // Most outbound messages were saved with NO brand tag at all (it's only
    // ever written when the sender explicitly passed one) — treating an
    // untagged row as "wrong brand" silently drops the majority of real
    // history, so an absent tag always matches too.
    outboundQuery = outboundQuery.or(`raw_payload->>brand.eq.${brand},raw_payload->>brand.is.null`);
  }
  const { data: outboundRows } = await outboundQuery;

  for (const row of outboundRows || []) {
    const lid = extractLidFromWaMessageId(row.wa_message_id);
    if (lid) lids.add(lid);
  }

  return { normalized, lids: [...lids] };
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const phone = url.searchParams.get("phone");
    // Pages back through history, oldest-of-the-loaded-batch at a time — the
    // phone app loads the newest 500 up front, same as here, then asks for the
    // next 500 older than whatever it already has instead of pulling the whole
    // (sometimes years-long) thread in one request.
    const beforeParam = url.searchParams.get("before");
    const before = beforeParam && !Number.isNaN(Date.parse(beforeParam)) ? beforeParam : null;
    // Reading a thread by phone bypasses the inbox list entirely, so the support
    // wall has to be re-applied here — otherwise anyone who knows a customer's
    // number could pull their support conversation straight out of this route.
    const session = readSession(req);
    const supportAllowed = canReadSupport(session);
    const supportScope = String(url.searchParams.get("scope") || "").toLowerCase() === SUPPORT_TEAM;
    const brand = url.searchParams.get("brand")
      ? normalizeCallCenterBrand(url.searchParams.get("brand"))
      : null;

    if (!phone) {
      return NextResponse.json(
        { ok: false, error: "phone is required" },
        { status: 400 },
      );
    }

    const supabase = getSupabaseAdmin();

    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing" },
        { status: 500 },
      );
    }

    const { normalized, lids } = await collectLinkedLids(supabase, phone, brand);
    const phoneFilters = new Set<string>([
      normalized,
      phone.replace(/\D/g, ""),
      ...lids,
    ]);

    const orFilter = [...phoneFilters]
      .filter(Boolean)
      .map((value) => `customer_phone.eq.${value}`)
      .join(",");

    if (!orFilter) {
      return NextResponse.json(
        { ok: false, error: "Invalid phone number" },
        { status: 400 },
      );
    }

    // Fetch the NEWEST 500 messages (descending), then reverse for display.
    // A busy WhatsApp group can hold thousands of messages; ordering ascending
    // and capping at 500 would return the OLDEST 500 and hide every recent one
    // (the thread would freeze months in the past). Descending keeps it live.
    let query = supabase
      .from("whatsapp_messages")
      .select(
        "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id, raw_payload",
      )
      .or(orFilter)
      .order("created_at", { ascending: false })
      .limit(500);
    if (before) {
      query = query.lt("created_at", before);
    }
    if (brand) {
      // Same reasoning as collectLinkedLids above: 83% of outbound messages
      // were saved with no brand tag at all, so excluding untagged rows here
      // was silently hiding most of a real thread whenever a caller passed
      // a brand (e.g. the new-message notifier, mounted on every dashboard
      // page for every agent).
      query = query.or(`raw_payload->>brand.eq.${brand},raw_payload->>brand.is.null`);
    }
    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    // Partition the thread by line. The support workspace asks for support only;
    // everyone else gets everything EXCEPT support.
    const instanceOf = (row: WhatsAppMessageRow) =>
      (row.raw_payload as { instance?: string } | null)?.instance ?? null;

    // A copy: `data` must stay newest-first for the reply-line lookup below, and
    // reverse() further down would otherwise flip it in place.
    let messages = [...((data || []) as WhatsAppMessageRow[])];
    if (supportScope && supportAllowed) {
      // A lead handed to Support (see /lib/support-handoff) keeps its ORIGINAL
      // line's instance on every message — sent before AND after the handoff.
      // Filtering to the dedicated support instance alone would hide the whole
      // thread for every handed-off customer, the one case support most needs
      // to read. Show the full thread when support now owns this customer;
      // otherwise keep to the dedicated line only, as before.
      const { data: ownerRow } = await supabase
        .from("customer_owners")
        .select("owner_username")
        .eq("customer_phone", normalized)
        .maybeSingle();
      const ownerUsername = String((ownerRow as { owner_username?: string } | null)?.owner_username || "");
      let ownedBySupport = false;
      if (ownerUsername) {
        const { data: ownerAgent } = await supabase
          .from("call_center_agents")
          .select("team")
          .eq("username", ownerUsername)
          .maybeSingle();
        ownedBySupport = isSupportTeam((ownerAgent as { team?: string } | null)?.team);
      }
      if (!ownedBySupport) {
        messages = messages.filter((m) => isSupportInstance(instanceOf(m)));
      }
    } else if (!supportAllowed) {
      // Hide the support conversation, but keep the replies a sales agent sent
      // through the support line themselves (manual-send marks them), so their
      // own message does not vanish from their thread on the next refresh.
      messages = messages.filter((m) => {
        if (!isSupportInstance(instanceOf(m))) return true;
        const p = m.raw_payload as { sales_reply?: boolean } | null;
        return m.direction === "outbound" && p?.sales_reply === true;
      });
    }

    // DB gave us newest-first; flip to chronological order for the thread UI.
    messages.reverse();

    // Which line the next reply will leave from, and whether that line has a
    // 24-hour limit. manual-send routes by the customer's newest inbound line, so
    // the composer's lock must follow the same line, not the thread on screen.
    // Support, the unrestricted Evolution lines (Mismon, Iboria) and a reply-only
    // line flagged `free_reply` (birdie_respond) have no 24h rule; Cloud numbers
    // (Meta) and the other reply-only lines do.
    //
    // This route is polled every few seconds, so the answer is read from the rows
    // already loaded (newest first) and only looked up separately when none of
    // them carries it. Paging and brand-filtered calls skip it. null means
    // "unknown" and the inbox keeps what it had — a failed lookup must never
    // re-lock a composer that was free.
    let replyLine: { instance: string | null; freeReply: boolean } | null = null;
    if (!before && !brand) {
      if (supportScope && supportAllowed) {
        replyLine = { instance: null, freeReply: true };
      } else {
        const INBOUND = ["inbound", "Inbound", "INBOUND", "incoming", "Incoming"];
        const rows = (data || []) as WhatsAppMessageRow[];
        const newest = rows.find(
          (r) => r.customer_phone === normalized && INBOUND.includes(String(r.direction)) && instanceOf(r),
        );
        let replyInstance: string | null | undefined = newest ? String(instanceOf(newest)) : undefined;
        if (replyInstance === undefined && rows.length < 500) {
          replyInstance = null; // the whole thread is loaded and no inbound names a line
        } else if (replyInstance === undefined) {
          const { data: last, error: lastError } = await supabase
            .from("whatsapp_messages")
            .select("raw_payload")
            .eq("customer_phone", normalized)
            .in("direction", INBOUND)
            .not("raw_payload->>instance", "is", null)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (!lastError) {
            replyInstance = (last as { raw_payload?: { instance?: string } } | null)?.raw_payload?.instance ?? null;
          }
        }
        if (replyInstance !== undefined) {
          const key = replyInstance ? replyInstance.trim().toLowerCase() : null;
          const line = evolutionLine(key);
          // The line's name only for callers who may read support: otherwise it
          // would tell anyone that this customer has written to Tech Support.
          replyLine = {
            instance: supportAllowed ? key : null,
            freeReply: isSupportInstance(key) || Boolean(line && (!line.replies_only || line.free_reply)),
          };
        }
      }
    }

    return NextResponse.json({
      ok: true,
      phone: normalized,
      messages,
      replyLine,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
