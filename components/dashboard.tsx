"use client";

import Link from "next/link";
import { useState } from "react";
import { sampleHistory, type Day } from "@/lib/sample-history";
import { useAlert, useRun, type RunState } from "./run";
import { both, clock, count, pounds, primary } from "./ui";

const DAY = 86_400_000;
const date = (at: number) => new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const RESULTS = { through: "Let through", restored: "Held, restored", intended: "Held, intended", recovered: "Held, recovered", waiting: "Held, needs you", checking: "Checking", stopped: "Stopped" };
type Row = Omit<Day, "result"> & { result: keyof typeof RESULTS };

function today(state: RunState): Row {
  const { checked, restored, letThrough, recovered, end, explanation } = state;
  const changed = checked ? checked.jobChanged + checked.staffEdits + (checked.missing?.contacts ?? 0) + (checked.missing?.accounts ?? 0) : 0;
  const result = restored ? "restored" : letThrough ? "intended" : recovered ? "recovered" : end?.outcome === "accepted" ? "through" : end ? "stopped" : checked?.held ? "waiting" : "checking";
  return { daysAgo: 0, changed, result, finding: explanation || checked?.reason || "The check is still running." };
}

export function Dashboard() {
  const { id, state, error } = useRun();
  const alert = useAlert();
  const { checked, landed, restored, letThrough, recovered, steps, end } = state;
  const damaged = alert ? alert.contacts + alert.accounts + alert.missing : 0;
  if (!checked && error) return null;

  const headline = !checked
    ? end ? "Last night’s check stopped" : "Checking last night’s copy…"
    : restored
      ? restored.contacts + restored.accounts > 0 ? `${both(restored.contacts, restored.accounts)} restored` : "Nothing was restored"
      : recovered ? `${both(recovered.contacts, recovered.accounts)} back in Salesforce`
      : letThrough || !checked.held ? "Last night’s data is in your reports"
        : end ? "Nobody decided in time" : damaged ? "Your reports are using the last good copy" : "Last night’s data needs a person to check it";
  const story = !checked
    ? end?.message ?? "This takes a few seconds."
    : restored ? "Salesforce and your reports match again."
      : recovered ? "Your reports kept them all along. Both match again."
      : letThrough ? "You confirmed the changes were intended."
        : !checked.held ? checked.reason
          : end ? "Nothing was restored and nothing was overwritten."
            : damaged ? "Last night’s copy is on hold until you decide. Nothing good has been overwritten." : "Nothing looks damaged. Confirm it was intended to let it through.";

  const figures: [string, string][] = checked ? [
    ...(landed?.contacts != null ? [["Records checked", (landed.contacts + (landed.accounts ?? 0)).toLocaleString("en-GB")] as [string, string]] : []),
    ["Changed by staff", String(checked.staffEdits)],
    ["Erasure requests", String(checked.asked)],
    ["Wiped", String(checked.contactsChanged + checked.accountsChanged)],
    ...(alert && alert.missing > 0 ? [["Gone from Salesforce", String(alert.missing)] as [string, string]] : []),
    ...(alert && alert.deals > 0 ? [["Open deals affected", pounds(alert.deals)] as [string, string]] : []),
  ] : [];

  const rows: Row[] = [today(state), ...sampleHistory];
  const start = steps.extract?.started ?? 0;
  return (
    <>
      <div aria-live="polite">
        <h1 className="display text-4xl sm:text-5xl">{headline}</h1>
        <p className="mt-3 max-w-prose text-lg">{story}</p>
      </div>
      {alert?.open && <Link href={`/app/${id}/problem`} className={`mt-6 ${primary}`}>See what happened</Link>}
      {(restored || letThrough || recovered) && <Link href={`/app/${id}/done`} className={`mt-6 ${primary}`}>See the record</Link>}

      {figures.length > 0 && (
        <dl className="mt-10 grid grid-cols-2 border-t-2 border-ink sm:grid-cols-3 lg:grid-cols-5">
          {figures.map(([label, value]) => (
            <div key={label} className="border-b border-rule py-3 pr-4">
              <dt className="text-sm text-quiet">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {checked && start > 0 && (
        <>
          <Changes rows={rows} start={start} />
          <History rows={rows} start={start} />
        </>
      )}
    </>
  );
}

function Changes({ rows, start }: { rows: Row[]; start: number }) {
  const days = rows.toReversed();
  const top = Math.ceil(Math.max(...days.map((d) => d.changed)) / 20) * 20;
  const [active, setActive] = useState<Row | null>(null);
  const label = (d: Row) => (d.daysAgo === 0 ? "Today" : date(start - d.daysAgo * DAY));
  const shown = active ?? days[days.length - 1];
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">Records changed each day</h2>
      <p className="mt-1 text-sm text-quiet">Last 30 days. Today is live. Earlier days are sample data.</p>
      <p className="mt-4 text-sm" aria-live="polite">
        <strong className="font-semibold">{label(shown)}: {count(shown.changed, "record")}.</strong> {RESULTS[shown.result]}
      </p>
      <div className="mt-2 flex gap-2">
        <div aria-hidden="true" className="flex h-40 w-7 flex-col justify-between text-right text-xs text-quiet tabular-nums"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
        <div className="relative h-40 min-w-0 flex-1 border-b border-quiet">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 border-t border-rule" />
          <div aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-rule" />
          <div className="absolute inset-0 flex" onMouseLeave={() => setActive(null)}>
            {days.map((d) => {
              const held = d.result !== "through" && d.result !== "checking";
              return (
                <div key={d.daysAgo} onMouseEnter={() => setActive(d)} onClick={() => setActive(d)} className="flex h-full min-w-0 flex-1 items-end justify-center px-px hover:bg-paper">
                  <div className={`w-full max-w-4 rounded-t ${held ? "bg-alarm" : "bg-bar"}`} style={{ height: `${(d.changed / top) * 100}%` }} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between pl-9 text-xs text-quiet"><span>{date(start - 29 * DAY)}</span><span>Today</span></div>
      <ul className="mt-3 flex gap-5 text-sm">
        <li className="flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-bar" />Let through</li>
        <li className="flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-alarm" />Held for a person</li>
      </ul>
    </section>
  );
}

function History({ rows, start }: { rows: Row[]; start: number }) {
  const [filter, setFilter] = useState<"held" | "all">("held");
  const shown = rows.filter((r) => filter === "all" || r.result !== "through");
  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-semibold">Previous checks</h2>
        <div role="group" aria-label="Which checks to show" className="flex text-sm">
          {([["held", "Held only"], ["all", "All 30 days"]] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className="cursor-pointer border border-ink px-3 py-1.5 aria-pressed:bg-ink aria-pressed:text-paper">{label}</button>
          ))}
        </div>
      </div>
      <ul className="mt-4 border-t-2 border-ink">
        {shown.map((r) => (
          <li key={r.daysAgo} className="border-b border-rule">
            <details>
              <summary className="grid cursor-pointer grid-cols-[1fr_auto] gap-x-4 py-3 hover:bg-paper sm:grid-cols-[10rem_1fr_10rem]">
                <span className="font-semibold">{r.daysAgo === 0 ? `Today, ${clock(start)}` : date(start - r.daysAgo * DAY)}</span>
                <span className="text-right tabular-nums sm:text-left">{count(r.changed, "record")} changed</span>
                <span className={r.result === "waiting" ? "font-semibold text-alarm" : "text-quiet"}>{RESULTS[r.result]}</span>
              </summary>
              <p className="max-w-prose pb-4">{r.finding}{r.daysAgo > 0 && <span className="text-quiet"> Sample data.</span>}</p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
