/**
 * Facebook Page / Instagram connection for MegaChat.
 *
 * This is the piece that answers "is the page actually linked?" — not by reading
 * settings screens, but by logging in and asking Graph which pages this app can
 * really reach. The WhatsApp system-user token already on the server cannot do
 * that: it holds whatsapp_business_* and public_profile only, so `/me/accounts`
 * comes back empty whether the page is linked or not.
 *
 * It reuses the SAME Meta app as WhatsApp Cloud (so the same app secret), because
 * Messenger is a separate product inside one app with its own webhook callback.
 * Nothing here touches the WhatsApp number, the WhatsApp webhook, or its token.
 *
 * State lives in a small JSON file in the app data dir, the same pattern as the
 * Snapchat form links and the Cloud numbers registry — no DB migration.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

const GRAPH = "https://graph.facebook.com";
const VERSION = process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v21.0";

/**
 * pages_show_list           — see which pages the person administers
 * pages_messaging           — send and receive Messenger messages
 * pages_manage_metadata     — subscribe this app to the page's webhooks
 * pages_read_engagement     — read the page's own profile fields
 * instagram_basic           — see the Instagram account attached to the page
 * instagram_manage_messages — receive and reply to Instagram DMs
 *
 * Standard Access covers all of these for people who administer the app, which is
 * enough to connect and test. Reaching real customers needs Advanced Access for
 * pages_messaging, which is an App Review step and not something this code can do.
 */
export const META_SCOPES = [
  "pages_show_list",
  "pages_messaging",
  "pages_manage_metadata",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_manage_messages",
].join(",");

export const META_REDIRECT_URI =
  process.env.MESSENGER_REDIRECT_URI?.trim() ||
  "https://system.appsanad.com/api/messenger/oauth/callback";

/** The webhook fields a page is subscribed to when it is linked. */
const PAGE_WEBHOOK_FIELDS = ["messages", "messaging_postbacks", "message_reads", "messaging_optins"];

export type MessengerPageLink = {
  page_id: string;
  page_name: string;
  brand: string;
  /** Never leaves the server. */
  page_token: string;
  instagram_id: string | null;
  instagram_username: string | null;
  subscribed_fields: string[];
  linked_at: string;
};

export type MessengerPageRow = {
  page_id: string;
  page_name: string;
  category: string | null;
  /** Whether this login can actually send as the page. */
  can_message: boolean;
  instagram_id: string | null;
  instagram_username: string | null;
  linked: Omit<MessengerPageLink, "page_token"> | null;
};

type MessengerState = {
  user_token?: string;
  user_name?: string;
  /** How the token was obtained, which decides whether it can expire. */
  token_kind?: "login" | "system_user";
  token_scopes?: string[];
  connected_at?: string;
  pages: Record<string, MessengerPageLink>;
};

/** Without these the page list stays empty and a page cannot be subscribed. */
const REQUIRED_SCOPES = ["pages_show_list", "pages_messaging", "pages_manage_metadata"];

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "messenger.json");

async function readState(): Promise<MessengerState> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8")) as Partial<MessengerState>;
    return { ...raw, pages: raw.pages || {} };
  } catch {
    return { pages: {} };
  }
}

async function writeState(state: MessengerState): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(state, null, 2), "utf8");
}

function appCreds(): { id: string; secret: string } | null {
  // One Meta app serves WhatsApp Cloud and Messenger, so the secret is shared.
  const id = process.env.META_APP_ID?.trim();
  const secret = process.env.WHATSAPP_CLOUD_APP_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

function publicLink({ page_token: _token, ...rest }: MessengerPageLink) {
  return rest;
}

async function graph<T>(
  pathname: string,
  params: Record<string, string>,
  init?: { method?: string },
): Promise<T> {
  const url = new URL(`${GRAPH}/${VERSION}${pathname}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { method: init?.method || "GET", cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; type?: string; code?: number };
  } & T;
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `Graph ${pathname} failed (${res.status})`);
  }
  return json;
}

/* ------------------------------- OAuth ------------------------------- */

export function metaAuthorizeUrl(state: string): string | null {
  const creds = appCreds();
  if (!creds) return null;
  const q = new URLSearchParams({
    client_id: creds.id,
    redirect_uri: META_REDIRECT_URI,
    response_type: "code",
    scope: META_SCOPES,
    state,
  });
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${q.toString()}`;
}

export async function exchangeMetaCode(code: string): Promise<void> {
  const creds = appCreds();
  if (!creds) throw new Error("META_APP_ID / WHATSAPP_CLOUD_APP_SECRET not configured");

  const short = await graph<{ access_token?: string }>("/oauth/access_token", {
    client_id: creds.id,
    client_secret: creds.secret,
    redirect_uri: META_REDIRECT_URI,
    code,
  });
  if (!short.access_token) throw new Error("Meta did not return an access token");

  // Short-lived tokens expire in about an hour. Trade it for the long-lived one so
  // the admin does not have to log in again every time the page list is opened.
  const long = await graph<{ access_token?: string }>("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: creds.id,
    client_secret: creds.secret,
    fb_exchange_token: short.access_token,
  });
  const token = long.access_token || short.access_token;

  const me = await graph<{ name?: string }>("/me", { fields: "id,name", access_token: token });

  const state = await readState();
  state.user_token = token;
  state.user_name = me.name || undefined;
  state.token_kind = "login";
  state.token_scopes = await grantedScopes(token).catch(() => undefined);
  state.connected_at = new Date().toISOString();
  await writeState(state);
}

async function grantedScopes(token: string): Promise<string[]> {
  const res = await graph<{ data?: { permission: string; status: string }[] }>("/me/permissions", {
    access_token: token,
  });
  return (res.data || []).filter((p) => p.status === "granted").map((p) => p.permission);
}

/**
 * Store a System User token instead of a personal login.
 *
 * This is the sturdier setup and it matches how WhatsApp is already wired here:
 * the token belongs to the business, not to a person, so it does not die when
 * someone leaves or changes their password. A system user token's permissions are
 * fixed when it is generated, which is why the WhatsApp one cannot be reused —
 * it was minted with whatsapp_business_* only and can never list pages.
 *
 * The token is validated before it is kept, and the granted scopes are stored so
 * the admin screen can say exactly which one is missing rather than just failing.
 */
export async function setSystemToken(token: string): Promise<{
  name: string | null;
  scopes: string[];
  missing: string[];
}> {
  const clean = token.trim();
  if (!clean) throw new Error("التوكن فاضى");

  const me = await graph<{ id?: string; name?: string }>("/me", {
    fields: "id,name",
    access_token: clean,
  });
  const scopes = await grantedScopes(clean).catch(() => [] as string[]);
  const missing = REQUIRED_SCOPES.filter((s) => !scopes.includes(s));

  const state = await readState();
  state.user_token = clean;
  state.user_name = me.name || null || undefined;
  state.token_kind = "system_user";
  state.token_scopes = scopes;
  state.connected_at = new Date().toISOString();
  await writeState(state);

  return { name: me.name || null, scopes, missing };
}

/* ------------------------------- Pages ------------------------------- */

export async function messengerStatus() {
  const state = await readState();
  const scopes = state.token_scopes || [];
  return {
    configured: Boolean(appCreds()),
    connected: Boolean(state.user_token),
    connected_as: state.user_name || null,
    connected_at: state.connected_at || null,
    token_kind: state.token_kind || null,
    token_scopes: scopes,
    // Named explicitly so the screen can say which permission is missing instead
    // of showing an empty page list with no reason.
    missing_scopes: state.user_token ? REQUIRED_SCOPES.filter((s) => !scopes.includes(s)) : [],
    redirect_uri: META_REDIRECT_URI,
    linked_pages: Object.values(state.pages).map(publicLink),
  };
}

/**
 * Every page this login administers, with the Instagram account attached to each.
 * An empty list from a successful call is itself the answer: the login can see no
 * pages, so whatever the Business settings screen shows, this app cannot reach them.
 */
export async function listMetaPages(): Promise<MessengerPageRow[]> {
  const state = await readState();
  if (!state.user_token) throw new Error("not connected");

  const res = await graph<{
    data?: {
      id: string;
      name: string;
      category?: string;
      tasks?: string[];
      instagram_business_account?: { id: string; username?: string };
    }[];
  }>("/me/accounts", {
    fields: "id,name,category,tasks,instagram_business_account{id,username}",
    limit: "100",
    access_token: state.user_token,
  });

  return (res.data || []).map((p) => ({
    page_id: p.id,
    page_name: p.name,
    category: p.category || null,
    // MESSAGING in tasks is what actually decides whether we may reply as the page.
    can_message: Array.isArray(p.tasks) ? p.tasks.includes("MESSAGING") : false,
    instagram_id: p.instagram_business_account?.id || null,
    instagram_username: p.instagram_business_account?.username || null,
    linked: state.pages[p.id] ? publicLink(state.pages[p.id]) : null,
  }));
}

/** The page's own token, which is what Messenger sends and subscribes with. */
async function pageToken(pageId: string, userToken: string): Promise<string> {
  const res = await graph<{ access_token?: string }>(`/${encodeURIComponent(pageId)}`, {
    fields: "access_token",
    access_token: userToken,
  });
  if (!res.access_token) throw new Error("this login cannot get a token for that page");
  return res.access_token;
}

/** Point the page's Messenger webhooks at this app and remember it against a brand. */
export async function linkMetaPage(input: {
  page_id: string;
  page_name: string;
  brand: string;
}): Promise<Omit<MessengerPageLink, "page_token">> {
  const state = await readState();
  if (!state.user_token) throw new Error("not connected");

  const token = await pageToken(input.page_id, state.user_token);

  const sub = await graph<{ success?: boolean }>(
    `/${encodeURIComponent(input.page_id)}/subscribed_apps`,
    { subscribed_fields: PAGE_WEBHOOK_FIELDS.join(","), access_token: token },
    { method: "POST" },
  );
  if (!sub.success) throw new Error("Meta did not confirm the page subscription");

  const page = await graph<{
    name?: string;
    instagram_business_account?: { id: string; username?: string };
  }>(`/${encodeURIComponent(input.page_id)}`, {
    fields: "name,instagram_business_account{id,username}",
    access_token: token,
  });

  const link: MessengerPageLink = {
    page_id: input.page_id,
    page_name: page.name || input.page_name,
    brand: input.brand,
    page_token: token,
    instagram_id: page.instagram_business_account?.id || null,
    instagram_username: page.instagram_business_account?.username || null,
    subscribed_fields: PAGE_WEBHOOK_FIELDS,
    linked_at: new Date().toISOString(),
  };

  const fresh = await readState();
  fresh.pages[input.page_id] = link;
  await writeState(fresh);
  return publicLink(link);
}

/** Stop this app receiving the page's messages and forget it. */
export async function unlinkMetaPage(pageId: string): Promise<void> {
  const state = await readState();
  const link = state.pages[pageId];
  if (!link) return;
  try {
    await graph(
      `/${encodeURIComponent(pageId)}/subscribed_apps`,
      { access_token: link.page_token },
      { method: "DELETE" },
    );
  } catch (error) {
    // The local record is removed either way: leaving it behind would show the page
    // as connected when we no longer intend to serve it. The subscription on Meta's
    // side can be removed from the app dashboard if this call failed.
    console.warn("[Messenger] unsubscribe failed for page", pageId, error);
  }
  const fresh = await readState();
  delete fresh.pages[pageId];
  await writeState(fresh);
}

/** The stored page token for a brand — used later by the send path. */
export async function pageTokenForBrand(brand: string): Promise<MessengerPageLink | null> {
  const state = await readState();
  const want = brand.toLowerCase();
  return Object.values(state.pages).find((p) => p.brand.toLowerCase() === want) || null;
}

/** The stored page token by page id — used by the inbound webhook. */
export async function pageById(pageId: string): Promise<MessengerPageLink | null> {
  const state = await readState();
  return state.pages[pageId] || null;
}
