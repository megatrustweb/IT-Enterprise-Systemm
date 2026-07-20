import type { CallCenterLogRow, InsertCallCenterLogInput, UpdateCallCenterLogInput } from "@/lib/call-center-db";

type ApiError = {
  ok: false;
  error: string;
  hint?: string;
};

async function parseApiResponse<T>(response: Response): Promise<T & { ok: boolean }> {
  const text = await response.text();
  let payload: (T & { ok: boolean }) | ApiError | null = null;

  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Birdie call API returned non-JSON (${response.status}): ${text.slice(0, 200)}`);
  }

  if (!response.ok || !payload || payload.ok === false) {
    const errorPayload = payload as ApiError | null;
    throw new Error(
      [errorPayload?.error, errorPayload?.hint].filter(Boolean).join(" — ") ||
        `Birdie call API failed with ${response.status}`,
    );
  }

  return payload as T & { ok: boolean };
}

export async function countBirdieCallsForDay(agentUsername: string, date: string) {
  const query = new URLSearchParams({
    agent_username: agentUsername,
    date,
    count_only: "true",
  });

  const response = await fetch(`/api/call-center/birdie-calls?${query.toString()}`, {
    cache: "no-store",
  });

  const payload = await parseApiResponse<{ count: number }>(response);
  return payload.count;
}

export async function fetchBirdieCallLogs(params: {
  agentUsername: string;
  date?: string;
  search?: string;
}) {
  const query = new URLSearchParams({
    agent_username: params.agentUsername,
  });

  if (params.date) query.set("date", params.date);
  if (params.search) query.set("search", params.search);

  const response = await fetch(`/api/call-center/birdie-calls?${query.toString()}`, {
    cache: "no-store",
  });

  const payload = await parseApiResponse<{ logs: CallCenterLogRow[] }>(response);
  return payload.logs;
}

export async function createBirdieCallLog(input: InsertCallCenterLogInput) {
  const response = await fetch("/api/call-center/birdie-calls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  const payload = await parseApiResponse<{ log: CallCenterLogRow }>(response);
  return payload.log;
}

export async function patchBirdieCallLog(id: string, patch: UpdateCallCenterLogInput) {
  const response = await fetch(`/api/call-center/birdie-calls/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });

  const payload = await parseApiResponse<{ log: CallCenterLogRow }>(response);
  return payload.log;
}

export async function findLatestBirdieCallByPhone(agentUsername: string, phoneNumber: string) {
  const logs = await fetchBirdieCallLogs({
    agentUsername,
    search: phoneNumber,
  });

  return logs.find((log) => log.phone_number === phoneNumber) ?? logs[0] ?? null;
}
