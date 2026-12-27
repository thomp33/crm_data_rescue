"use client";

import { useEffect, useState } from "react";
import type { StepId } from "@/lib/events";
import type { RunState } from "./console";

const STEPS: [StepId, string][] = [
  ["extract", "Tonight’s data arrives"],
  ["check", "AI checks it against what was asked"],
  ["hold", "Hold it, and keep yesterday’s data"],
  ["explain", "AI explains what happened"],
  ["approve", "Wait for a person"],
  ["salesforce", "Restore Salesforce"],
  ["reports", "Update reports"],
];

function duration(ms: number) {
  if (ms < 1000) return "under 1s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function HowItWorks({ state }: { state: RunState }) {
  const { steps, checked, explained, end } = state;
  const running = STEPS.some(([id]) => steps[id] && !steps[id].ended) && !end;
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);

  const shown = checked && !checked.held ? STEPS.slice(0, 2) : STEPS;
  const cost = (checked?.costUsd ?? 0) + (explained?.costUsd ?? 0);
  return (
    <section>
      <h2 className="font-semibold">How it works</h2>
      <ol className="mt-3">
        {shown.map(([id, label]) => {
          const t = steps[id];
          const active = t && !t.ended && !end;
          return (
            <li key={id} className={`flex items-baseline gap-3 border-t border-rule py-2 text-sm ${t ? "" : "text-quiet"}`}>
              <span aria-hidden="true" className={`w-3 ${t?.ended ? "text-mended" : ""}`}>{t?.ended ? "✓" : active ? <span className="inline-block size-2.5 animate-pulse bg-alarm motion-reduce:animate-none" /> : ""}</span>
              <span className={`flex-1 ${active ? "font-semibold" : ""}`}>{label}<span className="sr-only">{t?.ended ? ", done" : active ? ", in progress" : ", not started"}</span></span>
              {t && (t.ended || active) && <span className="tabular-nums text-quiet">{duration(Math.max(0, (t.ended ?? now) - t.started))}</span>}
            </li>
          );
        })}
      </ol>
      {checked && (
        <dl className="mt-4 space-y-2 border-t border-ink pt-3 text-sm">
          <Row label="Check" value={checked.model === "none" ? "AI unavailable, so held" : checked.model} />
          {explained && <Row label="Explanation" value={explained.by === "code" ? "Written by code" : explained.model} />}
          <Row label="AI cost for this run" value={`$${cost.toFixed(4)}`} />
        </dl>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-quiet">{label}</dt>
      <dd className="text-right [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}
