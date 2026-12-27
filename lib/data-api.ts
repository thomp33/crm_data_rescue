// Client for the data API on AWS. Server only: the key must never reach the browser.
export type Run = {
  id: string;
  scenario: string;
  status: "landed" | "held" | "accepted" | "restored";
  jobName: string;
  jobQuery: string;
  jobRanAt: string;
  landedAt: string;
  verdict: "normal" | "suspicious" | "unsure" | null;
  verdictReason: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  restoredIds: string[];
  aiCostUsd: number;
};

export type ChangeSummary = {
  changedBy: string;
  object: "Contact" | "Account";
  changeType: "wiped" | "edited";
  records: number;
  recordsWithARequest: number;
  fields: string[];
};

// Holds no personal data, so all of it can be given to the AI.
export type Changes = {
  run: Run;
  erasureRequests: string[];
  summary: ChangeSummary[];
  restorable: { object: "Contact" | "Account"; id: string; accountId: string }[];
};

export type Verdict = NonNullable<Run["verdict"]>;

export class DataApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const { DATA_API_URL, DATA_API_KEY } = process.env;
  if (!DATA_API_URL || !DATA_API_KEY) throw new Error("DATA_API_URL and DATA_API_KEY must be set");
  const res = await fetch(DATA_API_URL.replace(/\/$/, "") + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-api-key": DATA_API_KEY, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new DataApiError(res.status, data.error ?? data.message ?? "The data API failed");
  return data as T;
}

export const getChanges = () => call<Changes>("/changes");
export const recordVerdict = (input: { runId: string; verdict: Verdict; reason: string; aiCostUsd: number }) =>
  call<{ run: Run }>("/verdict", input);
export const restoreRecords = (input: { runId: string; recordIds: string[]; approvedBy: string }) =>
  call<{ run: Run }>("/restore", input);
export const resetDemo = (scenario = "faulty") => call<{ run: Run }>("/reset", { scenario });
