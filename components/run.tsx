"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Records } from "@/lib/data-api";
import { fieldWords } from "@/lib/evidence";
import type { RunEvent, StepId } from "@/lib/events";
import { both } from "./ui";

type Of<T extends RunEvent["type"]> = Extract<RunEvent, { type: T }>;
export type RunState = {
  steps: Partial<Record<StepId, { started: number; ended?: number; attempt: number }>>;
  landed?: Of<"landed">;
  checked?: Of<"checked">;
  explanation: string;
  explained?: Of<"explained">;
  waiting?: Of<"waiting">;
  restored?: Of<"restored">;
  letThrough?: Of<"let-through">;
  kept?: Of<"kept">;
  rechecked?: Of<"rechecked">;
  recovered?: Of<"recovered">;
  messages?: Of<"messages">;
  end?: Of<"end">;
};
const EMPTY: RunState = { steps: {}, explanation: "" };

function apply(state: RunState, event: RunEvent): RunState {
  switch (event.type) {
    case "step": {
      const before = state.steps[event.id];
      const timing = event.status === "running" ? { started: event.at } : { started: before?.started ?? event.at, ended: event.at };
      return { ...state, steps: { ...state.steps, [event.id]: { ...timing, attempt: event.attempt } } };
    }
    case "explain-start": return { ...state, explanation: "", explained: undefined };
    case "explain-text": return { ...state, explanation: event.text };
    case "let-through": return { ...state, letThrough: event };
    default: return { ...state, [event.type]: event };
  }
}

type RunValue = {
  id: string;
  state: RunState;
  records: Records | null;
  error: string | null;
  follow: () => void;
  readAgain: () => void;
  leftOut: Set<string>;
  setLeftOut: (ids: Set<string>) => void;
  refusal: { status: number; ms: number; message: string } | null;
  setRefusal: (r: RunValue["refusal"]) => void;
};
const RunContext = createContext<RunValue | null>(null);
export function useRun() {
  const value = useContext(RunContext);
  if (!value) throw new Error("useRun needs a RunProvider");
  return value;
}

// One run, shared by every screen and by the live data flow. Moving between
// screens doesn't reload it.
export function RunProvider({ id, children }: { id: string; children: React.ReactNode }) {
  const [state, setState] = useState<RunState>(EMPTY);
  const [records, setRecords] = useState<Records | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState(0);
  const [reads, setReads] = useState(0);
  const [leftOut, setLeftOut] = useState<Set<string>>(new Set());
  const [refusal, setRefusal] = useState<RunValue["refusal"]>(null);
  const seen = useRef(0);

  // Follow the run. After a reload this starts from event 0 and rebuilds the
  // same screen; after a dropped connection it carries on from the last event.
  useEffect(() => {
    const stop = new AbortController();
    (async () => {
      for (let attempt = 0; attempt < 6 && !stop.signal.aborted; attempt++) {
        let finished = false;
        try {
          const res = await fetch(`/api/runs/${id}/events?from=${seen.current}`, { signal: stop.signal });
          if (res.status === 401 || res.status === 404) {
            setError(res.status === 404 ? "This check has expired. Restart the demo from the gear at the top." : "Your session ended. Sign in again.");
            return;
          }
          if (!res.ok || !res.body) throw new Error("no stream");
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
          let rest = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (stop.signal.aborted) return;
            if (done) break;
            const lines = (rest + value).split("\n");
            rest = lines.pop() ?? "";
            const events = lines.map((line) => JSON.parse(line) as RunEvent);
            if (events.length === 0) continue;
            seen.current += events.length;
            attempt = 0;
            finished = ["waiting", "end"].includes(events[events.length - 1].type);
            setState((s) => events.reduce(apply, s));
          }
        } catch {
          if (stop.signal.aborted) return;
        }
        if (finished) return;
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
      if (!stop.signal.aborted) setError("The connection dropped. Refresh the page to carry on where you left off.");
    })();
    return () => stop.abort();
  }, [id, connection]);

  const held = state.checked?.held ?? false;
  const restored = Boolean(state.restored);
  const recheckedAt = state.rechecked?.at;
  const dataRunId = state.checked?.dataRunId;
  useEffect(() => {
    if (!held || !dataRunId) return;
    const stop = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/records?run=${dataRunId}`, { signal: stop.signal });
        if (!res.ok) throw new Error();
        setRecords(await res.json());
      } catch {
        if (!stop.signal.aborted) setError("The records couldn’t load. Refresh the page to try again.");
      }
    })();
    return () => stop.abort();
  }, [held, restored, recheckedAt, dataRunId, reads]);

  const follow = useCallback(() => setConnection((n) => n + 1), []);
  const readAgain = useCallback(() => setReads((n) => n + 1), []);
  return (
    <RunContext value={{ id, state, records, error, follow, readAgain, leftOut, setLeftOut, refusal, setRefusal }}>{children}</RunContext>
  );
}

// What the alert says: how many records, which type, and the risk.
// Decision: the risk level is a plain rule, not the AI's opinion, so it is the same
// every time. High: more than 25 records, or people with open deals who can no
// longer be emailed. Medium: anything else that was wiped or deleted.
export function useAlert() {
  const { state, records } = useRun();
  const { checked, waiting, steps, end } = state;
  if (!checked?.held) return null;
  const contacts = Math.max(0, checked.contactsChanged - checked.asked);
  const accounts = checked.accountsChanged;
  const missing = (checked.missing?.contacts ?? 0) + (checked.missing?.accounts ?? 0);
  const deals = [...(records?.contacts ?? []), ...(records?.missing ?? [])].reduce((n, c) => n + c.openDealValue, 0);
  const unreachable = deals > 0 && (missing > 0 || checked.fieldsWiped.includes("Email"));
  const risk = contacts + accounts + missing === 0 ? "Low" : unreachable || contacts + accounts + missing > 25 ? "High" : "Medium";
  const lost = contacts > 0 ? fieldWords(checked.fieldsWiped) : "details";
  const headline = contacts + accounts === 0 && missing > 0
    ? `${both(checked.missing!.contacts, checked.missing!.accounts)} ${missing === 1 ? "is" : "are"} gone from Salesforce`
    : lost === "details"
    ? `${both(contacts, accounts)} wiped by mistake`
    : `${both(contacts, accounts)} lost ${contacts === 1 ? "its" : "their"} ${lost}${contacts === 1 ? "" : "s"}`;
  return { contacts, accounts, missing, deals, risk, lost, headline, ready: Boolean(waiting), open: !steps.approve?.ended && !end };
}

// Records grouped by account. An account can be here because of its contacts,
// even when its own details are fine.
type Contact = { accountId: string; accountName?: string; openDealValue: number };
export function byAccount<C extends Contact>(records: { contacts: C[]; accounts: Records["accounts"] }) {
  const groups = new Map<string, { id: string; name: string; account?: Records["accounts"][number]; contacts: C[]; deals: number }>();
  for (const a of records.accounts) groups.set(a.id, { id: a.id, name: a.name, account: a, contacts: [], deals: 0 });
  for (const c of records.contacts) {
    const g = groups.get(c.accountId) ?? { id: c.accountId, name: c.accountName ?? c.accountId, contacts: [], deals: 0 };
    g.contacts.push(c);
    g.deals += c.openDealValue;
    groups.set(c.accountId, g);
  }
  return [...groups.values()];
}
