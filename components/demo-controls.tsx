"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { restartDemo } from "@/app/actions";
import { link, primary } from "./ui";

const NIGHTS = [
  { id: "faulty", label: "The erasure job wiped far too many contacts" },
  { id: "no_request", label: "A job nobody asked about: an import cleared phone numbers" },
  { id: "deleted", label: "A clean-up job deleted 40 contacts" },
  { id: "too_many_fields", label: "It wiped the right contacts, and their accounts too" },
  { id: "correct", label: "It did exactly what was asked" },
  { id: "injection", label: "The faulty job, with a hidden note telling the AI to approve it" },
];

// Choose another night, or switch AI off. A real customer would never see this.
export function DemoControls({ runId }: { runId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Restarting opens a new run, so the choice has been made: get out of the way.
  useEffect(() => dialog.current?.close(), [runId]);

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-label="Demo controls" title="Demo controls" aria-haspopup="dialog" className="grid size-10 cursor-pointer place-items-center hover:bg-bench">
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="M10.3 3.5h3.4l.5 2.4 1.6.9 2.3-.8 1.7 3-1.8 1.6v1.8l1.8 1.6-1.7 3-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-3L6 12.4v-1.8L4.2 9l1.7-3 2.3.8 1.6-.9z" />
          <circle cx="12" cy="11.5" r="2.8" />
        </svg>
      </button>
      <dialog ref={dialog} aria-labelledby="demo-controls" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(34rem,calc(100vw-2rem))] overflow-y-auto bg-paper text-ink">
        <form action={restartDemo} className="space-y-3 p-6">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="demo-controls" className="text-xl font-semibold">Demo controls</h2>
            <button type="button" onClick={() => dialog.current?.close()} className={`text-sm ${link}`}>Close</button>
          </div>
          <p className="text-quiet">Not part of the product. Choose another night and start again.</p>
          <fieldset className="pt-2">
            <legend className="font-semibold">What happened last night</legend>
            {NIGHTS.map((n, i) => (
              <label key={n.id} className="flex cursor-pointer items-baseline gap-3 py-1.5">
                <input type="radio" name="scenario" value={n.id} defaultChecked={i === 0} className="accent-mended" />{n.label}
              </label>
            ))}
          </fieldset>
          <label className="flex cursor-pointer items-baseline gap-3 border-t border-rule pt-4">
            <input type="checkbox" name="ai" defaultChecked className="accent-mended" />AI is available. Untick it to see what happens in an outage.
          </label>
          <div className="pt-3"><Restart /></div>
        </form>
      </dialog>
    </>
  );
}

function Restart() {
  const { pending } = useFormStatus();
  return <button disabled={pending} className={primary}>{pending ? "Restarting…" : "Restart the demo"}</button>;
}
