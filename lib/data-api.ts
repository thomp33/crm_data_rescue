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
  // Missing before version 6 of the API, which added /recheck.
  canRecheck?: boolean;
  // How much arrived. Missing on version 2 of the API, which also has no /accept.
  totals?: { contacts: number; accounts: number };
  // What this job did on earlier nights, in counts. Missing before version 4 of the API.
  history?: {
    nights: number;
    usual: { object: "Contact" | "Account"; changeType: "wiped" | "edited"; field: string; nights: number; fewest: number; most: number }[];
  };
  contactsWithOpenDeals?: number;
  // Gone since the last good copy. "askedFor" were deleted because they asked to be
  // erased; the rest nobody asked for. Missing before version 5 of the API.
  missing?: { contacts: number; accounts: number; withOpenDeals: number; askedFor: number };
  erasureRequests: string[];
  summary: ChangeSummary[];
  restorable: { object: "Contact" | "Account"; id: string; accountId: string }[];
};

type ContactValues = { firstName: string | null; lastName: string; email: string | null; phone: string | null };
type AccountValues = { phone: string | null; billingStreet: string | null };

// Personal data. For the signed-in person's screen, never for the AI.
export type Records = {
  contacts: { id: string; accountId: string; accountName?: string; openDealValue: number; restored: boolean; before: ContactValues; salesforce: ContactValues }[];
  accounts: { id: string; name: string; restored: boolean; before: AccountValues; salesforce: AccountValues }[];
  stayingErased: { id: string; accountName: string }[];
  // The rest is missing before version 5 of the API.
  missing?: { id: string; accountId: string; accountName: string; name: string; openDealValue: number }[];
  copies?: Record<"salesforce" | "reports", { contactsWiped: number; accountsWiped: number; stillErased: number }>;
  readAt?: string;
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
  // Our own API explains itself in "error". Anything else, such as a refusal from
  // API Gateway, is for the logs and not for the person on the screen.
  if (!res.ok) {
    if (!data.error) console.error("data API", path.split("?")[0], res.status, data.message ?? "");
    throw new DataApiError(res.status, data.error ?? "The data service didn't accept the request.");
  }
  return data as T;
}

export const getChanges = (runId: string) => call<Changes>(`/changes?run=${encodeURIComponent(runId)}`);
export const getRecords = (runId: string) => call<Records & { run: Run }>(`/records?run=${encodeURIComponent(runId)}`);
export const recordVerdict = (input: { runId: string; verdict: Verdict; reason: string; aiCostUsd: number }) =>
  call<{ run: Run }>("/verdict", input);
export const restoreRecords = (input: { runId: string; recordIds: string[]; approvedBy: string }) =>
  call<{ run: Run }>("/restore", input);
export const acceptExtract = (input: { runId: string; approvedBy: string; note: string }) =>
  call<{ run: Run }>("/accept", input);
export const recheckExtract = (input: { runId: string; approvedBy: string }) =>
  call<{ run: Run; missing: { contacts: number; accounts: number } }>("/recheck", input);
export const undeleteForDemo = (runId: string) => call<{ run: Run }>("/demo/undelete", { runId });
// Starts a new run with its own fresh copy of the demo data.
export const startRun = (scenario = "faulty") => call<{ run: Run }>("/reset", { scenario });
