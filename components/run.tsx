"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Records } from "@/lib/data-api";
import type { RunEvent, StepId } from "@/lib/events";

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
            setError(res.status === 404 ? "This check has expired. Restart the demo from the bottom of the page." : "Your session ended. Sign in again.");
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
  }, [held, restored, dataRunId]);

  const follow = useCallback(() => setConnection((n) => n + 1), []);
  return (
    <RunContext value={{ id, state, records, error, follow, leftOut, setLeftOut, refusal, setRefusal }}>{children}</RunContext>
  );
}

// What the alert says: how many records, which type, and the risk.
// Decision: the risk level is a plain rule, not the AI's opinion, so it is the same every time.
export function useAlert() {
  const { state, records } = useRun();
  const { checked, waiting, steps, end } = state;
  if (!checked?.held) return null;
  const contacts = Math.max(0, checked.contactsChanged - checked.asked);
  const accounts = checked.accountsChanged;
  const deals = records?.contacts.reduce((n, c) => n + c.openDealValue, 0) ?? 0;
  const risk = contacts + accounts === 0 ? "Low" : deals > 0 || contacts + accounts > 25 ? "High" : "Medium";
  return { contacts, accounts, deals, risk, ready: Boolean(waiting), open: !steps.approve?.ended && !end };
}
