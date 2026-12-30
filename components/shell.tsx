"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { restartDemo, signOut } from "@/app/actions";
import { DataFlow } from "./data-flow";
import { useAlert, useRun } from "./run";
import { ThemeButton } from "./theme-button";
import { link, Problem } from "./ui";

const NIGHTS = [
  { id: "faulty", label: "The erasure job wiped far too many contacts" },
  { id: "no_request", label: "A job nobody asked about: an import cleared phone numbers" },
  { id: "deleted", label: "A clean-up job deleted 40 contacts" },
  { id: "too_many_fields", label: "It wiped the right contacts, and their accounts too" },
  { id: "correct", label: "It did exactly what was asked" },
  { id: "injection", label: "The faulty job, with a hidden note telling the AI to approve it" },
];

export function Shell({ user, children }: { user: string; children: React.ReactNode }) {
  const { id, error } = useRun();
  const alert = useAlert();
  const path = usePathname();
  const home = `/app/${id}`;
  // Beside the page on a laptop, over it on a phone. Open by default only where it fits.
  const [flow, setFlow] = useState<"default" | "open" | "closed">("default");
  const needsYou = alert?.open ?? false;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-rule bg-paper">
        <div className="flex items-center justify-between gap-3 px-4 py-1.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <Link href={home} className="truncate font-semibold"><span className="hidden sm:inline">CRM Data Rescue, </span>Halden Instruments</Link>
            <Link href={home} aria-current={path === home ? "page" : undefined} className="hidden text-sm text-quiet hover:text-ink aria-[current]:font-semibold aria-[current]:text-ink md:inline">Dashboard</Link>
          </div>
          <div className="flex shrink-0 items-center">
            <button type="button" aria-expanded={flow === "open"} onClick={() => setFlow((f) => (f === "open" || (f === "default" && window.matchMedia("(min-width: 80rem)").matches) ? "closed" : "open"))} className="hidden cursor-pointer px-2 py-2.5 text-sm font-semibold hover:text-mended lg:block">
              Data flow
            </button>
            <ThemeButton />
            <Link href={needsYou ? `${home}/problem` : home} aria-label={needsYou ? "1 alert needs your decision" : "No alerts"} className="relative grid size-10 place-items-center hover:bg-bench">
              <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 14.5h12l-1.5-2.2V8.5a4.5 4.5 0 0 0-9 0v3.8zM8.3 16.8a1.8 1.8 0 0 0 3.4 0" />
              </svg>
              {needsYou && <span aria-hidden="true" className="absolute top-1 right-1 grid size-4 place-items-center rounded-full bg-alarm text-[0.65rem] font-semibold text-paper">1</span>}
            </Link>
            <form action={signOut} className="ml-1 flex items-center gap-3 border-rule text-sm lg:ml-2 lg:border-l lg:pl-4">
              <span className="hidden lg:inline">{user}</span>
              <button className={`shrink-0 py-2.5 pl-2 whitespace-nowrap text-quiet lg:pl-0 ${link}`}>Sign out</button>
            </form>
          </div>
        </div>
      </header>

      {alert && needsYou && (alert.contacts + alert.accounts + alert.missing > 0) && path === home && (
        <div role="alert" className="bg-alarm text-paper">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
            <p className="text-lg"><strong className="font-semibold">{alert.headline}.</strong> {alert.risk} risk.</p>
            <Link href={`${home}/problem`} className="border border-paper px-4 py-2 font-semibold hover:bg-paper hover:text-alarm">See what happened</Link>
          </div>
        </div>
      )}

      <div className="flex flex-1 items-stretch">
        <main className="min-w-0 flex-1 px-4 py-8 sm:px-6 sm:py-10">
          <div className="mx-auto max-w-4xl">
            {error && <Problem>{error}</Problem>}
            {children}
          </div>
        </main>
        <DataFlow mode={flow} onClose={() => setFlow("closed")} />
      </div>

      {/* On a phone, the only way to the data flow: the header has Sign out instead. On a laptop it shows only once
          the panel is closed. On the fix screen it sits above the bar with the Restore button. */}
      <button type="button" onClick={() => setFlow("open")} className={`fixed right-4 z-10 flex cursor-pointer items-center gap-2 rounded-full bg-ink py-3 pr-5 pl-4 text-sm font-semibold text-paper shadow-lg hover:bg-mended sm:right-6 ${path === `${home}/fix` ? "bottom-28" : "bottom-4 sm:bottom-6"} ${flow === "closed" ? "" : "xl:hidden"}`}>
        <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 3h5v4h-5zM12.5 3h5v4h-5zM7.5 13h5v4h-5zM5 7v3h10V7M10 10v3" />
        </svg>
        Data flow
      </button>

      <footer className={`border-t border-rule px-4 pt-4 text-sm text-quiet sm:px-6 ${path === `${home}/fix` ? "pb-40" : "pb-20"}`}>
        <details>
          <summary className="cursor-pointer">Demo controls. Everyone here is invented, and Salesforce is simulated.</summary>
          <form action={restartDemo} className="mt-4 max-w-xl space-y-3 pb-2 text-ink">
            <fieldset className="space-y-2">
              <legend className="mb-2 font-semibold">What happened last night</legend>
              {NIGHTS.map((n, i) => (
                <label key={n.id} className="flex cursor-pointer items-baseline gap-3">
                  <input type="radio" name="scenario" value={n.id} defaultChecked={i === 0} className="accent-mended" />{n.label}
                </label>
              ))}
            </fieldset>
            <label className="flex cursor-pointer items-baseline gap-3 border-t border-rule pt-3">
              <input type="checkbox" name="ai" defaultChecked className="accent-mended" />AI is available. Untick it to see what happens in an outage.
            </label>
            <div className="flex gap-5 pt-1">
              <button className="cursor-pointer bg-ink px-4 py-2 font-semibold text-paper hover:bg-mended">Restart the demo</button>
            </div>
          </form>
        </details>
      </footer>
    </div>
  );
}
