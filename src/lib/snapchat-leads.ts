/**
 * Snapchat Lead Generation (Instant Form) ads → MegaChat leads.
 *
 * Snap has no API to list past submissions: leads are PUSHED to a per-form webhook
 * integration the moment a user submits the form. So the flow is:
 *   1) admin connects the Snap Business account once (OAuth, marketing-api scope);
 *      we keep the refresh token and mint 30-minute access tokens on demand,
 *   2) admin maps each lead form to a brand and we register our webhook on it
 *      (Snap returns a per-integration HMAC secret we keep to verify deliveries),
 *   3) each delivered lead is distributed exactly like a Click-to-WhatsApp lead:
 *      brand-scoped round-robin, a seeded inbox row, a "snapchat" source badge.
 *
 * State lives in a small JSON file in the app data dir (same pattern as the Cloud
 * numbers registry) — no DB migration.
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { autoDistributeInbound, captureLeadName, setSourcePlatform } from "@/lib/customer-owners-db";
import { insertWhatsAppMessage, upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";
import { listCloudNumbers, poolForBrand } from "@/lib/whatsapp-cloud-numbers-db";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";

const AUTH_BASE = "https://accounts.snapchat.com/login/oauth2";
const ADS_API = "https://adsapi.snapchat.com/v1";
export const SNAP_SCOPE = "snapchat-marketing-api";
export const SNAP_REDIRECT_URI =
  process.env.SNAPCHAT_REDIRECT_URI || "https://system.appsanad.com/api/snapchat/oauth/callback";
export const SNAP_WEBHOOK_URL =
  process.env.SNAPCHAT_WEBHOOK_URL || "https://system.appsanad.com/api/snapchat/webhook";

export type SnapFormLink = {
  form_id: string;
  form_name: string;
  ad_account_id: string;
  brand: string;
  integration_id: string;
  hmac_secret: string;
  linked_at: string;
};

export type SnapLeadLog = {
  lead_id: string;
  form_id: string;
  form_name: string;
  campaign_name: string | null;
  name: string | null;
  phone: string | null;
  brand: string | null;
  owner: string | null;
  status: "distributed" | "existing_owner" | "no_phone";
  received_at: string;
};

type SnapState = {
  refresh_token?: string;
  access_token?: string;
  access_expires_at?: number;
  connected_at?: string;
  forms: Record<string, SnapFormLink>;
  leads: SnapLeadLog[];
};

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "snapchat.json");
const MAX_LOG = 500;

async function readState(): Promise<SnapState> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8")) as Partial<SnapState>;
    return { ...raw, forms: raw.forms || {}, leads: Array.isArray(raw.leads) ? raw.leads : [] };
  } catch {
    return { forms: {}, leads: [] };
  }
}

async function writeState(state: SnapState): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(state, null, 2), "utf8");
}

function clientCreds(): { id: string; secret: string } | null {
  const id = process.env.SNAPCHAT_CLIENT_ID?.trim();
  const secret = process.env.SNAPCHAT_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

/* ------------------------------ OAuth ------------------------------ */

export function snapAuthorizeUrl(state: string): string | null {
  const creds = clientCreds();
  if (!creds) return null;
  const q = new URLSearchParams({
    client_id: creds.id,
    redirect_uri: SNAP_REDIRECT_URI,
    response_type: "code",
    scope: SNAP_SCOPE,
    state,
  });
  return `${AUTH_BASE}/authorize?${q.toString()}`;
}

async function tokenRequest(params: Record<string, string>) {
  const creds = clientCreds();
  if (!creds) throw new Error("SNAPCHAT_CLIENT_ID / SNAPCHAT_CLIENT_SECRET not configured");
  const res = await fetch(`${AUTH_BASE}/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...params, client_id: creds.id, client_secret: creds.secret }).toString(),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `token request failed (${res.status})`);
  }
  return json;
}

export async function exchangeSnapCode(code: string): Promise<void> {
  const tok = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: SNAP_REDIRECT_URI });
  const state = await readState();
  state.access_token = tok.access_token;
  state.access_expires_at = Date.now() + (Number(tok.expires_in || 1800) - 60) * 1000;
  if (tok.refresh_token) state.refresh_token = tok.refresh_token;
  state.connected_at = new Date().toISOString();
  await writeState(state);
}

async function accessToken(): Promise<string> {
  const state = await readState();
  if (state.access_token && (state.access_expires_at || 0) > Date.now()) return state.access_token;
  if (!state.refresh_token) throw new Error("Snapchat is not connected");
  const tok = await tokenRequest({ grant_type: "refresh_token", refresh_token: state.refresh_token });
  state.access_token = tok.access_token;
  state.access_expires_at = Date.now() + (Number(tok.expires_in || 1800) - 60) * 1000;
  if (tok.refresh_token) state.refresh_token = tok.refresh_token;
  await writeState(state);
  return tok.access_token as string;
}

async function snapApi<T>(pathAndQuery: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = await accessToken();
  const res = await fetch(`${ADS_API}${pathAndQuery}`, {
    method: init?.method || "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { request_status?: string; debug_message?: string; display_message?: string };
  if (!res.ok) {
    throw new Error(json.display_message || json.debug_message || `Snap API ${res.status} on ${pathAndQuery}`);
  }
  return json;
}

/* --------------------------- Forms / setup -------------------------- */

export type SnapFormRow = {
  form_id: string;
  form_name: string;
  ad_account_id: string;
  ad_account_name: string;
  linked: Omit<SnapFormLink, "hmac_secret"> | null;
};

export async function snapStatus() {
  const state = await readState();
  return {
    configured: Boolean(clientCreds()),
    connected: Boolean(state.refresh_token),
    connected_at: state.connected_at || null,
    // The per-form HMAC secret never leaves the server.
    linked_forms: Object.values(state.forms).map(({ hmac_secret: _secret, ...rest }) => rest),
    recent_leads: state.leads.slice(0, 50),
  };
}

/** Every lead form across every ad account the connected user can see. */
export async function listSnapForms(): Promise<SnapFormRow[]> {
  const state = await readState();
  const orgs = await snapApi<{
    organizations?: { organization?: { id: string; ad_accounts?: { id: string; name: string }[] } }[];
  }>("/me/organizations?with_ad_accounts=true");

  const rows: SnapFormRow[] = [];
  for (const o of orgs.organizations || []) {
    for (const acct of o.organization?.ad_accounts || []) {
      const forms = await snapApi<{
        lead_generation_forms?: { lead_generation_form?: { id: string; name: string } }[];
      }>(`/adaccounts/${encodeURIComponent(acct.id)}/lead_generation_forms`).catch(() => ({ lead_generation_forms: [] }));
      for (const f of forms.lead_generation_forms || []) {
        const form = f.lead_generation_form;
        if (!form?.id) continue;
        rows.push({
          form_id: form.id,
          form_name: form.name,
          ad_account_id: acct.id,
          ad_account_name: acct.name,
          linked: state.forms[form.id]
            ? (({ hmac_secret: _secret, ...rest }) => rest)(state.forms[form.id])
            : null,
        });
      }
    }
  }
  return rows;
}

/** Register our webhook on a form (or just re-map the brand if already linked). */
export async function linkSnapForm(input: {
  form_id: string;
  form_name: string;
  ad_account_id: string;
  brand: string;
}): Promise<Omit<SnapFormLink, "hmac_secret">> {
  const state = await readState();
  const existing = state.forms[input.form_id];
  if (existing) {
    existing.brand = input.brand;
    await writeState(state);
    const { hmac_secret: _secret, ...rest } = existing;
    return rest;
  }

  // Snap answers in snake_case, like the rest of the Ads API. This used to read
  // camelCase keys, so every field came back undefined and the call threw even
  // though Snap had already created the integration — leaving an integration on
  // Snap's side that we had no secret for, and a second attempt failing with
  // "existing integration for formId".
  const res = await snapApi<{
    webhook_integrations?: {
      sub_request_status?: string;
      sub_request_error?: string;
      webhook_integration?: {
        integration_id: string;
        hmac_secret: string;
        ad_account_id?: string;
        form_id?: string;
      };
    }[];
  }>("/lead_gen/integrations/public_webhook", {
    method: "POST",
    body: { webhook_integrations: [{ form_id: input.form_id, webhook_url: SNAP_WEBHOOK_URL }] },
  });
  const sub = res.webhook_integrations?.[0];
  const integ = sub?.webhook_integration;
  if (!integ?.hmac_secret) {
    throw new Error(sub?.sub_request_error || "Snap did not return a webhook integration for this form");
  }

  const link: SnapFormLink = {
    form_id: input.form_id,
    form_name: input.form_name,
    ad_account_id: integ.ad_account_id || input.ad_account_id,
    brand: input.brand,
    integration_id: integ.integration_id,
    hmac_secret: integ.hmac_secret,
    linked_at: new Date().toISOString(),
  };
  const fresh = await readState();
  fresh.forms[input.form_id] = link;
  await writeState(fresh);
  const { hmac_secret: _secret, ...rest } = link;
  return rest;
}

/* ------------------------------ Webhook ----------------------------- */

function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a.toLowerCase());
  const y = Buffer.from(b.toLowerCase());
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Snap signs HMAC-SHA256(secret, `${timestamp}.${body}`) as hex. The timestamp comes
 * in the `t` header; the Signature header may be a bare hex digest or a `t=…,v1=…`
 * pair, so both shapes are accepted.
 */
function signatureValid(raw: string, headers: Headers, secret: string): boolean {
  const sigHeader = headers.get("signature") || headers.get("x-snap-signature") || "";
  if (!sigHeader) return false;
  let ts = headers.get("t") || headers.get("x-snap-timestamp") || "";
  let sig = sigHeader.trim();
  if (sig.includes("=")) {
    const parts = Object.fromEntries(
      sig.split(",").map((p) => {
        const i = p.indexOf("=");
        return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
      }),
    );
    ts = parts.t || ts;
    sig = parts.v1 || parts.signature || "";
  }
  if (!ts || !sig) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${raw}`).digest("hex");
  return safeEqualHex(expected, sig);
}

type SnapLeadPayload = Record<string, string | undefined> & {
  lead_id?: string;
  form_id?: string;
  form_name?: string;
  campaign_name?: string;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
};

/** Label the custom form answers so the agent sees what the customer picked. */
function formAnswers(p: SnapLeadPayload): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) {
    if (!v) continue;
    if (/^(custom_field_\d+|email|city|state|postal_code|country|job_title|company_name|birthday|address.*)$/.test(k)) {
      out[k] = String(v);
    }
  }
  return out;
}

export async function handleSnapWebhook(
  raw: string,
  headers: Headers,
): Promise<{ status: number; result: string }> {
  let payload: SnapLeadPayload;
  try {
    payload = JSON.parse(raw) as SnapLeadPayload;
  } catch {
    return { status: 400, result: "bad json" };
  }

  const state = await readState();
  const link = payload.form_id ? state.forms[payload.form_id] : undefined;
  if (!link) {
    // 200, deliberately. Snap validates a webhook URL by POSTing a probe to it BEFORE
    // it will create the integration — and that probe carries no form we could know
    // yet, because the integration we are trying to create is what maps the form. A
    // 401 here failed that validation, so linking a form could never succeed: the
    // link call threw, nothing was stored, and the next probe was rejected the same
    // way. Answering 200 only tells Snap the endpoint is alive; nothing is stored,
    // and a real lead still has to clear the HMAC check below to be accepted.
    console.warn(`[Snap webhook] payload for unmapped form ${payload.form_id || "?"} — acknowledged, not stored`);
    return { status: 200, result: "ignored (unmapped form)" };
  }
  if (!signatureValid(raw, headers, link.hmac_secret)) {
    console.warn(`[Snap webhook] bad signature for form ${link.form_id}`);
    return { status: 401, result: "bad signature" };
  }

  const leadId = String(payload.lead_id || "");
  const name = [payload.first_name, payload.last_name].filter(Boolean).join(" ").trim() || null;
  const phone = normalizeWhatsAppPhone(String(payload.phone_number || ""));
  const log: SnapLeadLog = {
    lead_id: leadId,
    form_id: link.form_id,
    form_name: payload.form_name || link.form_name,
    campaign_name: payload.campaign_name || null,
    name,
    phone: phone || null,
    brand: link.brand,
    owner: null,
    status: "distributed",
    received_at: new Date().toISOString(),
  };

  // Snap retries deliveries — a lead we already handled is acknowledged, not re-run.
  if (leadId && state.leads.some((l) => l.lead_id === leadId)) {
    return { status: 200, result: "duplicate" };
  }

  if (!phone) {
    log.status = "no_phone";
  } else {
    // Same distribution as a Click-to-WhatsApp lead on this brand's Cloud number.
    const pool = poolForBrand(await listCloudNumbers(), link.brand);
    const number = pool[0] || null;
    const dist = await autoDistributeInbound(phone, {
      brand: link.brand,
      agentUsernames: number?.distribute_to,
    });
    log.owner = dist.owner;
    if (!dist.assigned) log.status = "existing_owner";

    const preview = `👻 ليد سناب شات${name ? `: ${name}` : ""} — ${log.form_name}`;

    // The lead itself is the customer's first contact — store it as an inbound
    // message, not just a conversation preview. Campaign analytics only counts a
    // customer once they have an inbound row (it measures reply time from it), so
    // without this the whole lead is invisible on the dashboard. wa_message_id
    // dedups Snap's delivery retries the same way the WhatsApp webhooks do.
    await insertWhatsAppMessage({
      customer_phone: phone,
      body: preview,
      direction: "inbound",
      status: "received",
      wa_message_id: leadId ? `snap:${leadId}` : null,
      created_at: log.received_at,
      brand: link.brand as unknown as CallCenterBrand,
      raw_payload: {
        source: "snapchat_lead_form",
        instance: number?.key || null,
        pushName: name || null,
        form_id: link.form_id,
        form_name: log.form_name,
      },
    });

    await upsertWhatsAppConversation({
      customer_phone: phone,
      last_message: preview,
      last_message_at: log.received_at,
      incrementUnread: true,
      instance: number?.key || null,
      direction: "inbound",
    });
    await setSourcePlatform(phone, "snapchat", {
      source: "snapchat_lead_form",
      lead_id: leadId,
      form_id: link.form_id,
      form_name: log.form_name,
      campaign_id: payload.campaign_id || null,
      campaign_name: payload.campaign_name || null,
      ad_squad_name: payload.ad_squad_name || null,
      ad_id: payload.ad_id || null,
      ad_name: payload.ad_name || null,
      answers: formAnswers(payload),
      submitted_at: payload.create_time ? new Date(Number(payload.create_time)).toISOString() : null,
    });
    await captureLeadName(phone, name);
    pushNewMessageAlert({ instance: number?.key || "", customerPhone: phone, pushName: name, body: preview });
  }

  const fresh = await readState();
  fresh.leads = [log, ...fresh.leads].slice(0, MAX_LOG);
  await writeState(fresh);
  return { status: 200, result: log.status };
}
