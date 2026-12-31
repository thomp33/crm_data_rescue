"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { tryToRestoreErasedPerson } from "@/app/actions";
import type { StepId } from "@/lib/events";
import { useRun, type RunState } from "./run";
import { both, count, duration, link } from "./ui";

type Refusal = ReturnType<typeof useRun>["refusal"];

// Which lines carry data during each step. "back" means against the drawn direction.
type Edge = "sf-aws" | "aws-db" | "aws-vercel" | "vercel-ai" | "vercel-you";
const TRAFFIC: Record<StepId, Partial<Record<Edge, "out" | "back">>> = {
  extract: { "sf-aws": "out", "aws-db": "out" },
  check: { "aws-db": "back", "aws-vercel": "out", "vercel-ai": "out" },
  hold: { "aws-vercel": "back", "aws-db": "out" },
  explain: { "vercel-ai": "out" },
  approve: { "vercel-you": "out" },
  commit: { "aws-vercel": "back", "sf-aws": "back", "aws-db": "out" },
  messages: { "vercel-ai": "out" },
};
const ORDER: StepId[] = ["extract", "check", "hold", "explain", "approve", "commit", "messages"];
const LINES: Record<Edge, [number, number, number, number]> = {
  "sf-aws": [75, 52, 75, 98],
  "aws-db": [75, 142, 75, 188],
  "aws-vercel": [140, 120, 190, 120],
  "vercel-ai": [255, 142, 255, 188],
  "vercel-you": [255, 98, 255, 52],
};
const BOXES: { x: number; y: number; name: string; note: string; edges: Edge[] }[] = [
  { x: 10, y: 8, name: "Salesforce", note: "simulated", edges: ["sf-aws"] },
  { x: 190, y: 8, name: "You", note: "approve", edges: ["vercel-you"] },
  { x: 10, y: 98, name: "Data API", note: "AWS Lambda", edges: ["sf-aws", "aws-db", "aws-vercel"] },
  { x: 190, y: 98, name: "Workflow", note: "Vercel", edges: ["aws-vercel", "vercel-ai", "vercel-you"] },
  { x: 10, y: 188, name: "Database", note: "Postgres", edges: ["aws-db"] },
  { x: 190, y: 188, name: "AI Gateway", note: "Vercel", edges: ["vercel-ai"] },
];

function current(state: RunState) {
  if (state.end) return undefined;
  return ORDER.findLast((id) => state.steps[id] && !state.steps[id].ended);
}

type Gate = { name: string; stops: string; state: "waiting" | "closed" | "open"; label: string };

// Three controls, each read from what the run recorded.
function gates(state: RunState, refusal: Refusal): Gate[] {
  const { checked, restored, letThrough, recovered, steps, end } = state;
  const decided = Boolean(restored || letThrough || recovered);
  const passed = decided || Boolean(checked && !checked.held);
  const hold: Gate = {
    name: "Hold", stops: "Stops bad data replacing the good copy",
    state: !checked ? "waiting" : passed ? "open" : "closed",
    label: !checked ? "Not checked yet" : passed ? "Open" : "Closed",
  };
  const approval: Gate = {
    name: "Approval", stops: "Stops any change without a person",
    state: decided ? "open" : steps.approve ? "closed" : "waiting",
    label: decided ? "Opened by a person" : end || (checked && !checked.held) ? "Not needed" : steps.approve ? "Closed, waiting for you" : "Not needed yet",
  };
  const asked = checked?.asked ?? 0;
  const lock: Gate = {
    name: "Erasure lock", stops: "Stops erased people ever coming back",
    state: asked > 0 ? "closed" : "waiting",
    label: !checked ? "Not checked yet" : asked === 0 ? "Nobody to protect tonight" : refusal ? `Refused your attempt. ${asked} locked` : `Always closed. ${asked} locked`,
  };
  return [hold, approval, lock];
}
const GATE_COLOR = { waiting: "var(--quiet)", closed: "var(--alarm)", open: "var(--mended)" };

function GateMark({ x, y, gate }: { x: number; y: number; gate: Gate }) {
  if (gate.state === "waiting") return null;
  // Closed: a bar across the line. Open: the bar turned out of the way.
  return (
    <g>
      <rect x={x - 13} y={y - 3} width="26" height="6" fill={GATE_COLOR[gate.state]} transform={gate.state === "open" ? `rotate(-70 ${x + 13} ${y})` : undefined} />
      <text x={x + 22} y={y + 4} fontSize="11.5" fontWeight="600" fill="var(--ink)">{gate.name}</text>
    </g>
  );
}

function Controls({ items }: { items: Gate[] }) {
  return (
    <ul className="mt-4 text-sm">
      {items.map((g) => (
        <li key={g.name} className="flex gap-3 border-t border-rule py-2">
          <span aria-hidden="true" className="mt-1 size-3 shrink-0" style={{ background: GATE_COLOR[g.state] }} />
          <span><span className="font-semibold">{g.name}.</span> {g.label}<span className="block text-quiet">{g.stops}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Diagram({ state, refusal }: { state: RunState; refusal: Refusal }) {
  const step = current(state);
  const traffic = step ? TRAFFIC[step] : {};
  const [hold, approval, lock] = gates(state, refusal);
  return (
    <svg viewBox="0 0 330 240" className="w-full" role="img" aria-label="Salesforce and the database connect to the data API on AWS. The data API connects to the workflow on Vercel, which connects to AI Gateway and to you.">
      {(Object.keys(LINES) as Edge[]).map((edge) => {
        const [x1, y1, x2, y2] = LINES[edge];
        const active = traffic[edge];
        return (
          <line key={edge} x1={x1} y1={y1} x2={x2} y2={y2} data-back={active === "back"} className={active ? "flow" : ""} strokeWidth={active ? 3.5 : 1.5} stroke={active ? "var(--mended)" : "var(--quiet)"} />
        );
      })}
      {BOXES.map((b) => {
        const active = b.edges.some((e) => traffic[e]);
        return (
          <g key={b.name}>
            <rect x={b.x} y={b.y} width="130" height="44" fill="var(--bench)" stroke={active ? "var(--mended)" : "var(--rule)"} strokeWidth={active ? 2.5 : 1} />
            <text x={b.x + 10} y={b.y + 19} fontSize="13" fontWeight="600" fill="var(--ink)">{b.name}</text>
            <text x={b.x + 10} y={b.y + 35} fontSize="11.5" fill="var(--quiet)">{b.note}</text>
          </g>
        );
      })}
      <GateMark x={75} y={165} gate={hold} />
      <GateMark x={255} y={75} gate={approval} />
      {lock.state === "closed" && (
        // The lock sits on the database, because that is what enforces it.
        <g transform="translate(116 198)">
          <path d="M4 9V6a5 5 0 0 1 10 0v3" fill="none" stroke="var(--alarm)" strokeWidth="2" />
          <rect x="1" y="9" width="16" height="13" fill="var(--alarm)" className={refusal ? "refused" : ""} />
        </g>
      )}
    </svg>
  );
}

// Every line comes from an event the workflow recorded. Nothing here is timed for show.
function log(state: RunState): { id: StepId; label: string; detail?: string }[] {
  const { landed, checked, explained, waiting, restored, letThrough, recovered, messages } = state;
  const ai = (model: string, usd: number) => (model === "not needed" ? "Counted in code. No AI needed" : model === "none" ? "AI unavailable, so plain rules were used" : `${model}, $${usd.toFixed(4)}`);
  const rows: Record<StepId, { label: string; detail?: string }> = {
    extract: { label: "Nightly copy arrives", detail: landed?.contacts != null ? `${count(landed.contacts, "contact")}, ${count(landed.accounts ?? 0, "account")}` : undefined },
    check: { label: "AI checks it against requests and past nights", detail: checked && ai(checked.model, checked.costUsd) },
    hold: { label: "Database holds the copy", detail: "The last good copy stays" },
    explain: { label: "AI explains what happened", detail: explained && ai(explained.model, explained.costUsd) },
    approve: { label: "Waits for a person", detail: waiting && !state.steps.approve?.ended ? "No computing used while waiting" : undefined },
    commit: { label: "Restores Salesforce, then the database", detail: restored && (restored.contacts + restored.accounts > 0 ? `${both(restored.contacts, restored.accounts)}, both or neither` : undefined) },
    messages: { label: "Drafts two messages", detail: messages && ai(messages.model, messages.costUsd) },
  };
  const shown = checked && !checked.held ? ORDER.slice(0, 2) : letThrough || recovered ? ORDER.slice(0, 5) : ORDER;
  return shown.map((id) => ({ id, ...rows[id] }));
}

function Steps({ state }: { state: RunState }) {
  const active = current(state);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [active]);
  return (
    <ol className="mt-2 text-sm">
      {log(state).map(({ id, label, detail }) => {
        const t = state.steps[id];
        return (
          <li key={id} className={`flex gap-3 border-t border-rule py-2 ${t ? "" : "text-quiet"}`}>
            <span aria-hidden="true" className="w-3 text-mended">{t?.ended ? "✓" : id === active ? "●" : ""}</span>
            <span className="min-w-0 flex-1">
              <span className={id === active ? "font-semibold" : ""}>{label}</span>
              <span className="sr-only">{t?.ended ? ", done" : id === active ? ", in progress" : ", not started"}</span>
              {t && detail && <span className="block text-quiet [overflow-wrap:anywhere]">{detail}</span>}
              {t && t.attempt > 1 && <span className="block text-alarm">Retried, attempt {t.attempt}</span>}
            </span>
            {t && <span className="text-quiet tabular-nums">{duration(Math.max(0, (t.ended ?? now) - t.started))}</span>}
          </li>
        );
      })}
    </ol>
  );
}

// Decision: an item is ticked only when this run has actually shown it.
function brief(state: RunState, refusal: Refusal) {
  const { landed, checked, explained, restored, letThrough, recovered, steps } = state;
  const aiChecked = Boolean(checked && checked.model !== "none");
  const cost = (checked?.costUsd ?? 0) + (explained?.costUsd ?? 0) + (state.messages?.costUsd ?? 0);
  const found = steps.check?.ended;
  const decided = restored ?? letThrough ?? recovered;
  return {
    asked: [
      { label: "Public link with a test user", done: true, note: "You opened it without an account" },
      { label: "Connects to an existing system", done: Boolean(landed), note: "A customer’s data API on AWS, in front of Postgres" },
      { label: "Clear about what stays", done: Boolean(landed), note: "Salesforce, the nightly extract, the database and reports" },
      { label: "AI does real work", done: aiChecked && explained?.by === "ai", note: "It judged the copy and explained the damage" },
      { label: "Three or more Vercel products", done: aiChecked && Boolean(steps.approve), note: "Workflows, AI SDK, AI Gateway, on Functions with Next.js" },
      { label: "A result you can measure", done: Boolean(decided), note: decided && found ? `Found to decided in ${duration(decided.at - found)}, AI cost $${cost.toFixed(4)}` : "Time to decide, and AI cost" },
      { label: "Public code with its full history", done: true, note: "github.com/thomp33/crm_data_rescue", href: "https://github.com/thomp33/crm_data_rescue" },
      { label: "Architecture document and rollout plan", done: false, note: "Sent separately, not shown by this demo" },
    ],
    beyond: [
      { label: "Spots a job nobody asked about", done: Boolean(checked?.held && checked.asked === 0), note: checked?.held && checked.asked === 0 ? checked.missing?.contacts ? "Nobody edited anything. The contacts were simply gone" : "No request to compare with. Its own history gave it away" : "Choose that night from the gear at the top" },
      { label: "A person decides, not the AI", done: Boolean(decided), note: "The workflow stops until you answer" },
      { label: "The rule holds even if the screen is bypassed", done: Boolean(refusal), note: refusal ? `Refused by the database in ${duration(refusal.ms)}` : checked?.asked === 0 ? "Nobody asked to be erased on this night" : "Use the button above" },
      { label: "Works when AI is down", done: checked?.model === "none", note: checked?.model === "none" ? "The copy was held without AI" : "Untick AI from the gear at the top" },
    ],
  };
}

function Checklist({ items }: { items: { label: string; done: boolean; note: string; href?: string }[] }) {
  return (
    <ul className="mt-2 text-sm">
      {items.map((i) => (
        <li key={i.label} className="flex gap-3 border-t border-rule py-2">
          <span aria-hidden="true" className={`mt-0.5 grid size-4 shrink-0 place-items-center border text-xs ${i.done ? "border-mended bg-mended text-paper" : "border-quiet"}`}>{i.done ? "✓" : ""}</span>
          <span className="min-w-0">
            {i.label}<span className="sr-only">{i.done ? ", shown" : ", not shown yet"}</span>
            <span className="block text-quiet [overflow-wrap:anywhere]">{i.href ? <a href={i.href} className={link}>{i.note}</a> : i.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function BreakTheRule() {
  const { state, refusal, setRefusal } = useRun();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState(false);
  const dataRunId = state.checked?.held ? state.checked.dataRunId : undefined;
  if (!dataRunId || state.checked?.asked === 0) return null;
  return (
    <div className="mt-4 text-sm">
      <button type="button" disabled={pending} onClick={() => start(async () => {
        const r = await tryToRestoreErasedPerson(dataRunId);
        if (r.refused) setRefusal(r);
        setProblem(!r.refused);
      })} className="w-full cursor-pointer border border-ink px-4 py-2.5 font-semibold hover:bg-ink hover:text-paper disabled:opacity-60">
        {pending ? "Trying…" : "Try to restore an erased person"}
      </button>
      <div aria-live="polite">
        {refusal && <p className="mt-3 border-l-4 border-mended bg-bench px-3 py-2"><strong className="font-semibold">Refused ({refusal.status}).</strong> {refusal.message}</p>}
        {problem && <p className="mt-3 border-l-4 border-alarm bg-bench px-3 py-2">The data API didn&rsquo;t answer as expected. Nothing was restored. Try again.</p>}
      </div>
    </div>
  );
}

function Content({ onClose }: { onClose: () => void }) {
  const { state, refusal } = useRun();
  const { asked, beyond } = brief(state, refusal);
  const done = asked.filter((i) => i.done).length;
  return (
    <div className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Live data flow</h2>
        <button type="button" onClick={onClose} className={`text-sm ${link}`}>Close</button>
      </div>
      <div className="mt-3"><Diagram state={state} refusal={refusal} /></div>
      <Controls items={gates(state, refusal)} />
      <h3 className="mt-5 font-semibold">What happened, step by step</h3>
      <Steps state={state} />
      <p className="mt-2 border-t border-rule pt-3 text-sm text-quiet">AI is given counts and the job&rsquo;s query. No names, emails or phone numbers.</p>
      <BreakTheRule />
      <h2 className="mt-8 text-lg font-semibold">What the brief asked for</h2>
      <p className="text-sm text-quiet">{done} of {asked.length} shown so far</p>
      <Checklist items={asked} />
      <h3 className="mt-6 font-semibold">Beyond the brief</h3>
      <Checklist items={beyond} />
    </div>
  );
}

export function DataFlow({ mode, onClose }: { mode: "default" | "open" | "closed"; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // On a small screen it is a dialog, so focus stays inside it and Escape closes it.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 80rem)");
    const sync = () => {
      const d = dialog.current;
      if (!d) return;
      if (mode === "open" && !wide.matches) { if (!d.open) d.showModal(); }
      else if (d.open) d.close();
    };
    sync();
    wide.addEventListener("change", sync);
    return () => wide.removeEventListener("change", sync);
  }, [mode]);

  return (
    <>
      {mode !== "closed" && (
        <aside aria-label="Live data flow" className="hidden w-[23rem] shrink-0 border-l border-rule bg-paper xl:block">
          <div className="sticky top-[3.3rem] max-h-[calc(100dvh-3.3rem)] overflow-y-auto"><Content onClose={onClose} /></div>
        </aside>
      )}
      <dialog ref={dialog} aria-label="Live data flow" onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-paper text-ink">
        {mode === "open" && <Content onClose={onClose} />}
      </dialog>
    </>
  );
}
