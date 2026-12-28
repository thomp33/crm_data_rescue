"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { approveRestore } from "@/app/actions";
import type { Records } from "@/lib/data-api";
import { byAccount, useAlert, useRun } from "./run";
import { both, count, link, primary, Problem, secondary } from "./ui";
import { isWiped, Value } from "./value";

export function FixScreen() {
  const { id, state, records, error } = useRun();
  const alert = useAlert();
  if (!records || !alert) {
    if (state.checked && !state.checked.held) return <Closed id={id} />;
    return error ? null : <h1 className="display text-4xl">Loading the records&hellip;</h1>;
  }
  if (!alert.open || records.contacts.length + records.accounts.length === 0) return <Closed id={id} />;
  return <Review records={records} />;
}

function Closed({ id }: { id: string }) {
  return (
    <>
      <h1 className="display text-4xl">There is nothing to restore here</h1>
      <Link href={`/app/${id}`} className={`mt-6 ${secondary}`}>Back to the dashboard</Link>
    </>
  );
}

function Review({ records }: { records: Records }) {
  const { id, state, follow, leftOut, setLeftOut } = useRun();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  const toggle = (ids: string[], include: boolean) => {
    const next = new Set(leftOut);
    for (const r of ids) if (include) next.delete(r); else next.add(r);
    setLeftOut(next);
  };
  const contacts = records.contacts.filter((c) => !leftOut.has(c.id)).length;
  const accounts = records.accounts.filter((a) => !leftOut.has(a.id)).length;
  const total = contacts + accounts;

  const approve = () => start(async () => {
    const result = await approveRestore(id, [...leftOut]);
    if ("error" in result) {
      dialog.current?.close();
      return setProblem(result.error);
    }
    follow();
    router.push(`/app/${id}/done`);
  });

  const box = (ids: string[], label: string) => {
    const included = ids.filter((r) => !leftOut.has(r)).length;
    return (
      <input type="checkbox" aria-label={label} checked={included === ids.length} ref={(el) => { if (el) el.indeterminate = included > 0 && included < ids.length; }} onChange={(e) => toggle(ids, e.target.checked)} className="mt-1 size-5 shrink-0 cursor-pointer accent-mended" />
    );
  };

  return (
    <>
      <h1 className="display text-4xl sm:text-5xl">Choose what to restore</h1>
      <p className="mt-3 max-w-prose text-lg">Everything wiped by mistake is selected. Untick anything you want to leave as it is.</p>

      {records.stayingErased.length > 0 && <section className="mt-6 bg-ink p-5 text-paper">
        <h2 className="text-lg font-semibold">{count(records.stayingErased.length, "contact")} asked to be erased and can&rsquo;t be restored</h2>
        <p className="mt-1">Not by you, and not by AI. The database refuses. {[...Map.groupBy(records.stayingErased, (p) => p.accountName)].map(([name, group]) => `${group.length} at ${name}`).join(", ")}.</p>
      </section>}

      <div className="mt-8 grid grid-cols-2 gap-x-5 pr-4 pl-12 text-sm text-quiet" aria-hidden="true"><span>Before</span><span>In Salesforce now</span></div>
      {byAccount(records).map(({ id: accountId, name: accountName, account: a, contacts: people }) => {
        const ids = [...(a ? [a.id] : []), ...people.map((c) => c.id)];
        return (
          <section key={accountId} aria-label={accountName} className="mt-2 mb-6 bg-paper">
            <div className="flex gap-3 border-b-2 border-ink p-4">
              {box(ids, `Everything at ${accountName}`)}
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{accountName}</h2>
                <p className="text-sm text-quiet">{both(people.length, a ? 1 : 0)}</p>
              </div>
            </div>
            <details open={people.length === 0 || undefined}>
              <summary className={`px-4 py-3 text-sm ${link}`}>Show each record</summary>
              <ul>
                {a && <Line control={box([a.id], `Account ${a.name}`)} title={<>Account details</>} before={`${a.before.billingStreet}, ${a.before.phone}`}
                  now={<><Value now={a.salesforce.billingStreet} before={a.before.billingStreet} /> <Value now={a.salesforce.phone} before={a.before.phone} /></>} />}
                {people.map((c) => {
                  const name = `${c.before.firstName} ${c.before.lastName}`;
                  return (
                    <Line key={c.id} control={box([c.id], name)} title={name} before={`${c.before.email}, ${c.before.phone}`}
                      now={<><Value now={isWiped(c.salesforce.lastName) ? null : name} before={name} /><span className="block text-sm"><Value now={c.salesforce.email} before={c.before.email} /> <Value now={c.salesforce.phone} before={c.before.phone} /></span></>} />
                  );
                })}
              </ul>
            </details>
          </section>
        );
      })}

      {problem && <Problem>{problem}</Problem>}
      <div className="sticky bottom-0 -mx-4 mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t-2 border-ink bg-bench px-4 py-4 sm:mx-0 sm:px-0">
        <button type="button" disabled={total === 0} onClick={() => dialog.current?.showModal()} className={primary}>
          {total === 0 ? "Select something to restore" : `Restore ${both(contacts, accounts)}`}
        </button>
        {leftOut.size > 0 && <p className="text-sm">{count(leftOut.size, "record")} left out</p>}
      </div>

      <dialog ref={dialog} aria-labelledby="confirm" className="m-auto w-[min(30rem,calc(100vw-2rem))] bg-paper p-6 text-ink">
        <h2 id="confirm" className="text-2xl font-semibold">Restore {both(contacts, accounts)}?</h2>
        <p className="mt-3">Salesforce is updated first, then your reports. It takes a few minutes. With this demo&rsquo;s small data set, it takes seconds.</p>
        {Boolean(state.checked?.asked) && <p className="mt-2">The {state.checked?.asked} who asked to be erased stay erased.</p>}
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button type="button" onClick={approve} disabled={pending} className={primary}>{pending ? "Restoring…" : "Restore"}</button>
          <button type="button" onClick={() => dialog.current?.close()} className={link}>Go back</button>
        </div>
      </dialog>
    </>
  );
}

function Line({ control, title, before, now }: { control: React.ReactNode; title: React.ReactNode; before: string | null; now: React.ReactNode }) {
  return (
    <li className="flex gap-3 border-t border-rule px-4 py-2.5">
      {control}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-5">
        <div className="min-w-0">{title}<span className="block text-sm text-quiet [overflow-wrap:anywhere]">{before}</span></div>
        <div className="min-w-0">{now}</div>
      </div>
    </li>
  );
}
