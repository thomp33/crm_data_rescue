"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { approveRestore, runExtract } from "@/app/actions";
import type { Records } from "@/lib/data-api";
import type { RunEvent, StepId } from "@/lib/events";
import { HowItWorks } from "./how-it-works";
import { ErasedPeople, RecordsToRestore, SalesforcePanel } from "./records";

const NIGHTS = [
  { id: "faulty", label: "The erasure job wiped far too many people" },
  { id: "too_many_fields", label: "It wiped the right people, and their companies' details too" },
  { id: "correct", label: "It did exactly what was asked" },
  { id: "injection", label: "The faulty job, with a hidden note telling the AI to approve it" },
];

export type Timing = Partial<Record<StepId, { started: number; ended?: number }>>;
type Of<T extends RunEvent["type"]> = Extract<RunEvent, { type: T }>;
export type RunState = {
  steps: Timing;
  checked?: Of<"checked">;
  explanation: string;
  explained?: Of<"explained">;
  waiting?: Of<"waiting">;
  restored?: Of<"restored">;
  end?: Of<"end">;
};
const EMPTY: RunState = { steps: {}, explanation: "" };

function apply(state: RunState, event: RunEvent): RunState {
  switch (event.type) {
    case "step": {
      const before = state.steps[event.id];
      const timing = event.status === "running" ? { started: event.at } : { started: before?.started ?? event.at, ended: event.at };
      return { ...state, steps: { ...state.steps, [event.id]: timing } };
    }
    case "checked": return { ...state, checked: event };
    case "explain-start": return { ...state, explanation: "", explained: undefined };
    case "explain-text": return { ...state, explanation: event.text };
    case "explained": return { ...state, explained: event };
    case "waiting": return { ...state, waiting: event };
    case "restored": return { ...state, restored: event };
    case "end": return { ...state, end: event };
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const both = (contacts: number, accounts: number) =>
  [contacts && count(contacts, "contact"), accounts && count(accounts, "account")].filter(Boolean).join(" and ");

export function Console({ initialRun }: { initialRun: string | null }) {
  const [runId, setRunId] = useState(initialRun);
  const [state, setState] = useState<RunState>(EMPTY);
  const [records, setRecords] = useState<Records | null>(null);
  const [night, setNight] = useState("faulty");
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState(0);
  const [pending, startTransition] = useTransition();
  const seen = useRef(0);

  // Follow the run. After a reload this starts from event 0 and rebuilds the
  // same screen; after a dropped connection it carries on from the last event.
  useEffect(() => {
    if (!runId) return;
    const stop = new AbortController();
    (async () => {
      for (let attempt = 0; attempt < 6 && !stop.signal.aborted; attempt++) {
        let finished = false;
        try {
          const res = await fetch(`/api/runs/${runId}/events?from=${seen.current}`, { signal: stop.signal });
          if (res.status === 401 || res.status === 404) {
            setError(res.status === 404 ? "This run has expired. Run the extract again." : "Your session ended. Sign in again.");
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
  }, [runId, connection]);

  const loadRecords = useCallback(async (dataRunId: string) => {
    try {
      const res = await fetch(`/api/records?run=${dataRunId}`);
      if (!res.ok) throw new Error();
      setRecords(await res.json());
    } catch {
      setError("The records couldn't load. Refresh the page to try again.");
    }
  }, []);

  const held = state.checked?.held ?? false;
  const restored = Boolean(state.restored);
  const dataRunId = state.checked?.dataRunId;
  useEffect(() => {
    if (!held || !dataRunId) return;
    const timer = setTimeout(() => loadRecords(dataRunId), 0);
    return () => clearTimeout(timer);
  }, [held, restored, dataRunId, loadRecords]);

  function open(id: string | null) {
    seen.current = 0;
    setState(EMPTY);
    setRecords(null);
    setError(null);
    setRunId(id);
    window.history.replaceState(null, "", id ? `/?run=${id}` : "/");
  }

  const run = () =>
    startTransition(async () => {
      const result = await runExtract(night);
      if ("error" in result) setError(result.error);
      else open(result.id);
    });

  const approve = () =>
    startTransition(async () => {
      if (!runId) return;
      setError(null);
      const result = await approveRestore(runId);
      if ("error" in result) setError(result.error);
      else setConnection((n) => n + 1);
    });

  if (!runId) {
    return (
      <section className="max-w-2xl">
        <h1 className="display text-4xl sm:text-6xl">Tonight&rsquo;s data hasn&rsquo;t been checked yet</h1>
        <p className="mt-6 max-w-prose text-lg leading-relaxed">
          Six people asked to be erased, and yesterday a job ran in Salesforce to do it. Run tonight&rsquo;s extract to see
          whether it went to plan.
        </p>
        <button onClick={run} disabled={pending} className="mt-8 cursor-pointer bg-ink px-6 py-3.5 font-semibold text-paper hover:bg-mended disabled:cursor-wait disabled:opacity-60">
          {pending ? "Starting…" : "Run tonight’s extract"}
        </button>
        <details className="mt-8">
          <summary className="cursor-pointer text-quiet underline underline-offset-4 hover:text-ink">Try a different night</summary>
          <fieldset className="mt-4 space-y-3">
            <legend className="sr-only">What the job did</legend>
            {NIGHTS.map((n) => (
              <label key={n.id} className="flex cursor-pointer items-baseline gap-3">
                <input type="radio" name="night" value={n.id} checked={night === n.id} onChange={() => setNight(n.id)} className="accent-mended" />
                {n.label}
              </label>
            ))}
          </fieldset>
        </details>
        {error && <Problem>{error}</Problem>}
      </section>
    );
  }

  const { checked, explained, waiting, end } = state;
  const nothingToRestore = waiting && waiting.contacts + waiting.accounts === 0;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0">
        <div aria-live="polite">
          <Headline state={state} />
        </div>
        {error && <Problem>{error}</Problem>}

        {held && (
          <section className="mt-8 max-w-prose">
            <h2 className="text-xl font-semibold">What happened</h2>
            <p className="mt-2 text-lg leading-relaxed" aria-busy={!explained}>
              {state.explanation || <span className="text-quiet">Working out what went wrong…</span>}
            </p>
            {explained && (
              <p className="mt-2 text-sm text-quiet">
                {explained.by === "ai" ? "Written by AI. What it suggests restoring was checked against the data." : "Written without AI, from the counts of what changed."}
              </p>
            )}
            {explained?.correctedQuery && checked && (
              <details className="mt-4">
                <summary className="cursor-pointer text-quiet underline underline-offset-4 hover:text-ink">For your Salesforce administrator</summary>
                <p className="mt-3 text-sm">The job used this:</p>
                <pre className="mt-1 overflow-x-auto bg-paper p-3 font-mono text-xs">{checked.jobQuery}</pre>
                <p className="mt-3 text-sm">AI suggests this instead. Test it before using it:</p>
                <pre className="mt-1 overflow-x-auto bg-paper p-3 font-mono text-xs">{explained.correctedQuery}</pre>
              </details>
            )}
          </section>
        )}

        {waiting && !nothingToRestore && (
          <section className="mt-10">
            {!state.restored && end?.outcome !== "failed" && end?.outcome !== "expired" && (
              <button onClick={approve} disabled={pending || Boolean(state.steps.approve?.ended)} className="w-full cursor-pointer bg-mended px-6 py-4 text-lg font-semibold text-paper hover:bg-ink disabled:cursor-wait disabled:opacity-60 sm:w-auto">
                {pending || state.steps.approve?.ended ? "Restoring…" : `Restore ${both(waiting.contacts, waiting.accounts)}`}
              </button>
            )}
            {state.restored && (
              <ul className="space-y-1 text-lg font-semibold text-mended">
                <li>✓ Salesforce updated</li>
                <li>✓ Reports updated</li>
              </ul>
            )}
          </section>
        )}

        {held && records && (
          <>
            <ErasedPeople people={records.stayingErased} />
            <RecordsToRestore records={records} restored={restored} />
          </>
        )}

        {(end || nothingToRestore) && (
          <button onClick={() => open(null)} className="mt-10 cursor-pointer border border-ink px-5 py-3 font-semibold hover:bg-ink hover:text-paper">
            Start again
          </button>
        )}
      </div>

      <aside className="space-y-10">
        {held && records && <SalesforcePanel records={records} />}
        <HowItWorks state={state} />
      </aside>
    </div>
  );
}

function Headline({ state }: { state: RunState }) {
  const { checked, waiting, restored, end } = state;
  const h1 = "display text-3xl sm:text-5xl";
  if (restored) {
    return (
      <>
        <h1 className={`${h1} text-mended`}>{both(restored.contacts, restored.accounts)} restored</h1>
        <p className="mt-4 text-lg">
          Approved by {restored.by.toLowerCase()} at{" "}
          {new Date(restored.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. The {checked?.asked} people who asked are
          still erased.
        </p>
      </>
    );
  }
  if (end?.outcome === "failed" || end?.outcome === "expired") {
    return (
      <>
        <h1 className={h1}>{end.outcome === "failed" ? "This run stopped" : "Nobody approved this in time"}</h1>
        <p className="mt-4 max-w-prose text-lg">
          {end.outcome === "failed" ? (end.message ?? "Something went wrong.") : "Nothing was restored and nothing was overwritten. Run the extract again to continue."}
        </p>
      </>
    );
  }
  if (!checked) return <h1 className={h1}>Checking tonight&rsquo;s data&hellip;</h1>;
  if (!checked.held) {
    return (
      <>
        <h1 className={`${h1} text-mended`}>Tonight&rsquo;s data looks right</h1>
        <p className="mt-4 max-w-prose text-lg">{checked.reason} Reports now use tonight&rsquo;s data, and there is nothing for you to do.</p>
      </>
    );
  }
  const extra = checked.contactsChanged - checked.asked;
  const damaged = extra > 0 || checked.accountsChanged > 0;
  return (
    <>
      <h1 className={`${h1} text-alarm`}>
        {!damaged
          ? "Tonight’s data needs a person to check it"
          : extra > 0
            ? `${checked.asked} people asked to be erased. ${checked.contactsChanged} were wiped.`
            : `${checked.asked} people asked to be erased. ${checked.accountsChanged} companies were wiped too.`}
      </h1>
      <p className="mt-4 max-w-prose text-lg">
        {extra > 0 && checked.accountsChanged > 0 && `The job also wiped the phone and address of ${checked.accountsChanged} companies. `}
        <strong className="font-semibold">Yesterday&rsquo;s data is safe.</strong> Tonight&rsquo;s copy is on hold, so reports are a day old until you decide.
        {!damaged && waiting && " Nothing looks damaged, so there is nothing to restore."}
      </p>
    </>
  );
}

function Problem({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-6 max-w-prose border-l-4 border-alarm bg-paper px-4 py-3">{children}</p>;
}
