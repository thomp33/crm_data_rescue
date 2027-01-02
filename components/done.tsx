"use client";

import Link from "next/link";
import { useState } from "react";
import { restartDemo } from "@/app/actions";
import { CheckIt } from "./check-it";
import { useRun } from "./run";
import { both, clock, count, duration, link, secondary } from "./ui";

export function DoneScreen() {
  const { id, state, error } = useRun();
  const { restored, letThrough, recovered, checked, steps, end, messages, explained } = state;
  if (end?.outcome === "failed" && !restored) {
    return (
      <>
        <h1 className="display text-4xl">This didn’t go through</h1>
        <p className="mt-3 max-w-prose text-lg">{end.message ?? "Something went wrong."} Nothing was changed in Salesforce or your reports. To try again, restart the demo from the gear at the top.</p>
        <Link href={`/app/${id}`} className={`mt-6 ${secondary}`}>Back to the dashboard</Link>
      </>
    );
  }
  const decided = restored ?? letThrough ?? recovered;
  if (!checked || !decided) {
    if (error) return null;
    return steps.approve?.ended || !steps.approve
      ? <h1 className="display text-4xl" aria-live="polite">{steps.approve?.ended ? "Restoring…" : "Loading…"}</h1>
      : <><h1 className="display text-4xl">This still needs your decision</h1><Link href={`/app/${id}/problem`} className={`mt-6 ${secondary}`}>See what happened</Link></>;
  }

  const facts: [string, string][] = [
    ["Decided by", `${decided.by}, ${clock(decided.at)}`],
    ...(steps.check?.ended ? [["From found to decided", duration(decided.at - steps.check.ended)] as [string, string]] : []),
    ...(letThrough ? [["Reason", letThrough.note] as [string, string]] : []),
    ...(restored?.leftOut ? [["Left out", count(restored.leftOut, "record")] as [string, string]] : []),
    ...(restored && checked.asked > 0 ? [["Still erased", `${checked.asked} who asked`] as [string, string]] : []),
    ["Job", checked.jobName],
  ];
  return (
    <>
      <div aria-live="polite">
        <h1 className="display text-4xl text-mended sm:text-6xl">{restored ? `${both(restored.contacts, restored.accounts)} restored` : recovered ? `${both(recovered.contacts, recovered.accounts)} back` : "Changes let through"}</h1>
        <ul className="mt-5 space-y-1 text-lg">
          {restored && <li>✓ Salesforce updated</li>}
          {recovered && <li>✓ Back in Salesforce, restored by your administrator</li>}
          <li>✓ {recovered ? "Reports never lost them, and now use last night’s copy" : "Reports updated"}</li>
        </ul>
      </div>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Record of this decision</h2>
        <dl className="mt-3 border-t-2 border-ink">
          {facts.map(([k, v]) => <div key={k} className="grid gap-x-4 border-b border-rule py-2.5 sm:grid-cols-[13rem_1fr]"><dt className="text-quiet">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
        </dl>
      </section>

      {restored && restored.contacts + restored.accounts > 0 && <CheckIt />}

      {restored && (
        <section className="mt-12" aria-live="polite">
          <h2 className="text-xl font-semibold">Tell the people who need to know</h2>
          <p className="mt-1 text-quiet">{messages ? `${messages.by === "ai" ? "Code filled in the facts and the numbers. In the second, AI wrote what to correct" : "Both are filled in from the facts, without AI"}. Nothing has been sent: copy each one, check it and send it yourself.` : end ? "" : "Drafting two messages…"}</p>
          {messages && (
            <div className="mt-5 grid gap-6 md:grid-cols-2">
              <Message to="Sales reps" text={messages.salesReps} />
              <Message to="Salesforce administrator" text={messages.administrator + (explained?.correctedQuery ? `\n\nSuggested query (not tested):\n${explained.correctedQuery}` : "")} />
            </div>
          )}
        </section>
      )}
      <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Link href={`/app/${id}`} className={secondary}>Back to the dashboard</Link>
        {checked.asked > 0 && (
          <form action={restartDemo}>
            <input type="hidden" name="scenario" value="no_request" />
            <input type="hidden" name="ai" value="on" />
            <button className={link}>Demo: see a night when nobody asked for anything</button>
          </form>
        )}
      </div>
    </>
  );
}

function Message({ to, text }: { to: string; text: string }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }
  return (
    <article className="flex flex-col bg-paper p-5">
      <h3 className="font-semibold">To: {to}</h3>
      <p className="mt-2 flex-1 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
      <button type="button" onClick={copy} className={`mt-4 self-start font-semibold ${link}`}>{copied === "yes" ? "Copied" : copied === "no" ? "Select the text to copy it" : "Copy message"}</button>
    </article>
  );
}
