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
    throw new Error(`Call center API returned non-JSON (${response.status}): ${text.slice(0, 200)}`);
  }

  if (!response.ok || !payload || payload.ok === false) {
    const errorPayload = payload as ApiError | null;
    throw new Error(
      [errorPayload?.error, errorPayload?.hint].filter(Boolean).join(" — ") ||
        `Call center API failed with ${response.status}`,
    );
  }

  return payload as T & { ok: boolean };
}

export async function countManualCallsForDay(agentUsername: string, date: string) {
  const query = new URLSearchParams({
    agent_username: agentUsername,
    date,
    count_only: "true",
  });

  const response = await fetch(`/api/call-center/manual-calls?${query.toString()}`, {
    cache: "no-store",
  });

  const payload = await parseApiResponse<{ count: number }>(response);
  return payload.count;
}

export async function fetchManualCallLogs(params: {
  agentUsername: string;
  date?: string;
  search?: string;
}) {
  const query = new URLSearchParams({
    agent_username: params.agentUsername,
  });

  if (params.date) query.set("date", params.date);
  if (params.search) query.set("search", params.search);

  const response = await fetch(`/api/call-center/manual-calls?${query.toString()}`, {
    cache: "no-store",
  });

  const payload = await parseApiResponse<{ logs: CallCenterLogRow[] }>(response);
  return payload.logs;
}

export async function createManualCallLog(input: InsertCallCenterLogInput) {
  const response = await fetch("/api/call-center/manual-calls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  const payload = await parseApiResponse<{ log: CallCenterLogRow }>(response);
  return payload.log;
}

export async function patchManualCallLog(id: string, patch: UpdateCallCenterLogInput) {
  const response = await fetch(`/api/call-center/manual-calls/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });

  const payload = await parseApiResponse<{ log: CallCenterLogRow }>(response);
  return payload.log;
}

export async function findLatestManualCallByPhone(agentUsername: string, phoneNumber: string) {
  const logs = await fetchManualCallLogs({
    agentUsername,
    search: phoneNumber,
  });

  return logs.find((log) => log.phone_number === phoneNumber) ?? logs[0] ?? null;
}
