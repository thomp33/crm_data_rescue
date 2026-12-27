// What a run tells the screen, in order. The workflow keeps these, so a page
// that reloads reads them again from the start and shows the same thing.
// No names or contact details: the values come from /api/records.
export type StepId = "extract" | "check" | "hold" | "explain" | "approve" | "salesforce" | "reports";

export type RunEvent =
  | { type: "step"; id: StepId; status: "running" | "done"; at: number }
  | {
      type: "checked";
      dataRunId: string;
      verdict: "normal" | "suspicious" | "unsure";
      reason: string;
      held: boolean;
      asked: number;
      contactsChanged: number;
      accountsChanged: number;
      jobQuery: string;
      model: string;
      costUsd: number;
      ms: number;
    }
  | { type: "explain-start" }
  | { type: "explain-text"; text: string }
  | { type: "explained"; correctedQuery: string | null; by: "ai" | "code"; model: string; costUsd: number; ms: number }
  | { type: "waiting"; contacts: number; accounts: number }
  | { type: "restored"; by: string; at: number; contacts: number; accounts: number }
  | { type: "end"; outcome: "accepted" | "restored" | "expired" | "failed"; message?: string };
