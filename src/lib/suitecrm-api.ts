type SuiteCrmTokenCache = {
  accessToken: string;
  expiresAt: number;
};

export type SuiteCrmOAuthErrorDetails = {
  endpoint: string;
  status: number;
  statusText: string;
  responseBody: string;
  responseBodyJson: unknown | null;
  responseHeaders: Record<string, string>;
  requestPayloadPreview: {
    grant_type: "client_credentials";
    client_id: string;
    client_secret_source: "process.env.SUITECRM_CLIENT_SECRET";
    client_secret_type: string;
    client_secret_length: number;
  };
};

export class SuiteCrmOAuthError extends Error {
  details: SuiteCrmOAuthErrorDetails;

  constructor(details: SuiteCrmOAuthErrorDetails) {
    super(
      `SuiteCRM OAuth failed: ${details.status} ${details.statusText} - ${details.responseBody || "[empty response body]"}`,
    );
    this.name = "SuiteCrmOAuthError";
    this.details = details;
  }
}

export type CrmModuleKey = "accounts" | "contacts" | "leads" | "opportunities";

export type CrmRecord = {
  id: string;
  module: CrmModuleKey;
  attributes: Record<string, unknown>;
  raw?: unknown;
};

const moduleNameMap: Record<CrmModuleKey, string> = {
  accounts: "Accounts",
  contacts: "Contacts",
  leads: "Leads",
  opportunities: "Opportunities",
};

let tokenCache: SuiteCrmTokenCache | null = null;

export function normalizeCrmModule(module: string): CrmModuleKey {
  const normalized = module.toLowerCase().trim();
  if (["accounts", "contacts", "leads", "opportunities"].includes(normalized)) {
    return normalized as CrmModuleKey;
  }

  throw new Error(`Unsupported CRM module: ${module}`);
}

function getSuiteCrmModuleName(module: CrmModuleKey) {
  return moduleNameMap[module];
}

function getDataArray(payload: unknown): unknown[] {
  if (!payload || typeof payload !== "object") return [];
  const record = payload as Record<string, unknown>;
  if (Array.isArray(record.data)) return record.data;
  if (Array.isArray(record.records)) return record.records;
  if (Array.isArray(record.items)) return record.items;
  if (record.data && typeof record.data === "object") return [record.data];
  return [];
}

export function normalizeSuiteCrmRecord(module: CrmModuleKey, item: unknown): CrmRecord {
  const record = (item || {}) as Record<string, unknown>;
  const attributes =
    record.attributes && typeof record.attributes === "object"
      ? (record.attributes as Record<string, unknown>)
      : record;

  return {
    id: String(record.id || attributes.id || crypto.randomUUID()),
    module,
    attributes,
    raw: item,
  };
}

export async function getSuiteCrmRestToken() {
  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt > now + 30_000) {
    return tokenCache.accessToken;
  }

  const suiteCrmBaseUrl =
    String(process.env.SUITECRM_BASE_URL || "http://5.9.246.221:8282")
      .trim()
      .replace(/\/$/, "");
  const clientId = String(process.env.SUITECRM_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.SUITECRM_CLIENT_SECRET || "").trim();

  if (!clientId || !clientSecret) {
    throw new Error(
      "Missing SUITECRM_CLIENT_ID or SUITECRM_CLIENT_SECRET environment variables.",
    );
  }

  const body = {
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  };
  const endpoint = `${suiteCrmBaseUrl}/Api/V8/token`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!response.ok) {
    const errorText = await response.text();
    let responseBodyJson: unknown | null = null;
    try {
      responseBodyJson = errorText ? JSON.parse(errorText) : null;
    } catch {
      responseBodyJson = null;
    }

    throw new SuiteCrmOAuthError({
      endpoint,
      status: response.status,
      statusText: response.statusText,
      responseBody: errorText,
      responseBodyJson,
      responseHeaders: Object.fromEntries(response.headers.entries()),
      requestPayloadPreview: {
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret_source: "process.env.SUITECRM_CLIENT_SECRET",
        client_secret_type: typeof clientSecret,
        client_secret_length: clientSecret.length,
      },
    });
  }

  const payload = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    token?: string;
  };
  const accessToken = payload.access_token || payload.token;

  if (!accessToken) {
    throw new Error("SuiteCRM OAuth response did not include an access token.");
  }

  tokenCache = {
    accessToken,
    expiresAt: now + Number(payload.expires_in || 3600) * 1000,
  };

  return accessToken;
}

export async function suiteCrmRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
) {
  const headers = new Headers(options.headers);
  headers.set("Accept", headers.get("Accept") || "application/json");

  if (!options.skipAuth) {
    const token = await getSuiteCrmRestToken();
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const suiteCrmBaseUrl =
    String(process.env.SUITECRM_BASE_URL || "http://5.9.246.221:8282")
      .trim()
      .replace(/\/$/, "");

  const response = await fetch(`${suiteCrmBaseUrl}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  const text = await response.text();
  const data = text ? (JSON.parse(text) as T) : (null as T);

  if (!response.ok) {
    throw new Error(
      `SuiteCRM request failed: ${response.status} ${response.statusText} ${text}`,
    );
  }

  return data;
}

export async function fetchCrmModule(module: CrmModuleKey) {
  const suiteModule = getSuiteCrmModuleName(module);
  const payload = await suiteCrmRequest<unknown>(`/Api/V8/module/${suiteModule}`, {
    method: "GET",
  });
  const records = getDataArray(payload).map((item) => normalizeSuiteCrmRecord(module, item));

  return {
    module,
    suiteModule,
    records,
    raw: payload,
    fetchedAt: new Date().toISOString(),
  };
}

export async function createCrmRecord(
  module: CrmModuleKey,
  attributes: Record<string, unknown>,
) {
  const suiteModule = getSuiteCrmModuleName(module);
  const payload = await suiteCrmRequest<unknown>(`/Api/V8/module/${suiteModule}`, {
    method: "POST",
    body: JSON.stringify({
      data: {
        type: suiteModule,
        attributes,
      },
    }),
  });

  return normalizeSuiteCrmRecord(module, getDataArray(payload)[0] || payload);
}

export async function updateCrmRecord(
  module: CrmModuleKey,
  id: string,
  attributes: Record<string, unknown>,
) {
  const suiteModule = getSuiteCrmModuleName(module);
  const payload = await suiteCrmRequest<unknown>(`/Api/V8/module/${suiteModule}/${id}`, {
    method: "PATCH",
    body: JSON.stringify({
      data: {
        type: suiteModule,
        id,
        attributes,
      },
    }),
  });

  return normalizeSuiteCrmRecord(module, getDataArray(payload)[0] || payload);
}
