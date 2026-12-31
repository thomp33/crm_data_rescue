import type { Evidence } from "./evidence";

// What a run tells the screen, in order. The workflow keeps these, so a page
// that reloads reads them again from the start and shows the same thing.
// No names or contact details: the values come from /api/records.
export type StepId = "extract" | "check" | "hold" | "explain" | "approve" | "commit" | "messages";

export type RunEvent =
  | { type: "step"; id: StepId; status: "running" | "done"; at: number; attempt: number }
  | { type: "landed"; contacts: number | null; accounts: number | null }
  | {
      type: "checked";
      dataRunId: string;
      verdict: "normal" | "suspicious" | "unsure";
      reason: string;
      held: boolean;
      asked: number;
      contactsChanged: number;
      accountsChanged: number;
      staffEdits: number;
      missing?: { contacts: number; accounts: number };
      jobName: string;
      jobQuery: string;
      canAccept: boolean;
      canRecheck?: boolean;
      jobChanged: number;
      fieldsWiped: string[];
      evidence: Evidence | null;
      model: string;
      costUsd: number;
      ms: number;
    }
  | { type: "explain-start" }
  | { type: "explain-text"; text: string }
  | { type: "explained"; correctedQuery: string | null; by: "ai" | "code"; model: string; costUsd: number; ms: number }
  | { type: "waiting"; contacts: number; accounts: number }
  | { type: "kept"; by: string; at: number }
  | { type: "rechecked"; at: number; missing: { contacts: number; accounts: number } | null }
  | { type: "recovered"; by: string; at: number; contacts: number; accounts: number }
  | { type: "restored"; by: string; at: number; contacts: number; accounts: number; leftOut: number; ms: number }
  | { type: "let-through"; by: string; at: number; note: string }
  | { type: "messages"; salesReps: string; administrator: string; by: "ai" | "code"; model: string; costUsd: number }
  | { type: "end"; outcome: "accepted" | "restored" | "recovered" | "expired" | "failed"; message?: string };
