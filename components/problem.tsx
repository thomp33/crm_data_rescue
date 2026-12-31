"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { actAsAdministrator, checkAgain, keepOnHold, letThrough } from "@/app/actions";
import { byAccount, useAlert, useRun } from "./run";
import { both, clock, count, link, pounds, primary, Problem, secondary } from "./ui";
import { isWiped, Value } from "./value";

export function ProblemScreen() {
  const { id, state, error } = useRun();
  const alert = useAlert();
  const { checked, explained, end } = state;
  if (!checked) return error ? null : <h1 className="display text-4xl">Checking last night&rsquo;s copy&hellip;</h1>;
  if (!alert) return <Nothing id={id} title="There is no problem to look at" text={checked.reason} />;
  if (!alert.open) return <Nothing id={id} title={state.recovered ? "They are all back" : end?.outcome === "expired" ? "Nobody decided in time" : end?.outcome === "failed" ? "This check stopped" : "This has been decided"} text={end?.message ?? "The dashboard shows where things are now."} />;

  const damaged = alert.contacts + alert.accounts > 0;
  const harmed = damaged || alert.missing > 0;
  return (
    <>
      <h1 className={`display text-4xl sm:text-6xl ${harmed ? "text-alarm" : ""}`}>
        {harmed ? alert.headline : "Nothing looks damaged, but a person needs to check"}
      </h1>
      {harmed && (
        <p className="mt-4 text-lg">
          <strong className="font-semibold">{alert.risk} risk.</strong>{" "}
          {alert.deals > 0 ? `${pounds(alert.deals)} of open deals ${!damaged ? "have lost their contact" : alert.lost === "details" ? "have no contact details" : `are with contacts who have no ${alert.lost}`}.` : "Reps can’t see these details in Salesforce."}
        </p>
      )}

      <AtRisk />

      <section className="mt-8 max-w-prose" aria-live="polite">
        <h2 className="text-xl font-semibold">What happened</h2>
        <p className="mt-2 text-lg leading-relaxed" aria-busy={!explained}>
          {state.explanation || <span className="text-quiet">Working out what went wrong&hellip;</span>}
        </p>
        {explained && (
          <p className="mt-2 text-sm text-quiet">
            {explained.model === "not needed" ? "Counted in code. This needed no AI." : explained.by === "ai" ? "Written by AI from counts. The records to restore were found by the database." : "Written without AI, from the counts of what changed."}
          </p>
        )}
      </section>

      <Gone />
      <HowWeKnow />
      <AskedAndWiped asked={checked.asked} contacts={checked.contactsChanged} />
      <Example />

      {explained?.correctedQuery && (
        <details className="mt-8">
          <summary className={`text-quiet ${link}`}>For your Salesforce administrator</summary>
          <p className="mt-3 text-sm">The job used this:</p>
          <pre className="mt-1 overflow-x-auto bg-paper p-3 font-mono text-xs">{checked.jobQuery}</pre>
          <p className="mt-3 text-sm">AI suggests this instead. Test it before using it:</p>
          <pre className="mt-1 overflow-x-auto bg-paper p-3 font-mono text-xs">{explained.correctedQuery}</pre>
        </details>
      )}

      <Decide damaged={damaged} />
    </>
  );
}

function Nothing({ id, title, text }: { id: string; title: string; text: string }) {
  return (
    <>
      <h1 className="display text-4xl">{title}</h1>
      <p className="mt-3 max-w-prose text-lg">{text}</p>
      <Link href={`/app/${id}`} className={`mt-6 ${secondary}`}>Back to the dashboard</Link>
    </>
  );
}

// Three questions, answered by code from the database. This is what tells a bad
// night from a good one when nobody asked for anything.
function HowWeKnow() {
  const { state } = useRun();
  const evidence = state.checked?.evidence;
  if (!evidence) return null;
  return (
    <section className="mt-8 max-w-prose">
      <h2 className="text-xl font-semibold">How we know</h2>
      <dl className="mt-3 border-t-2 border-ink">
        {evidence.findings.map((f) => (
          <div key={f.question} className="grid grid-cols-[1.5rem_1fr] gap-x-3 border-b border-rule py-3">
            <span aria-hidden="true" className={`mt-0.5 grid size-6 place-items-center font-semibold text-paper ${f.ok ? "bg-mended" : "bg-alarm"}`}>{f.ok ? "✓" : "!"}</span>
            <div>
              <dt className="font-semibold">{f.question}</dt>
              <dd className="mt-0.5">{f.answer}</dd>
            </div>
          </div>
        ))}
      </dl>
      {evidence.nights > 0 && <p className="mt-2 text-sm text-quiet">Compared with the last {evidence.nights} nights this job ran. In this demo, those nights are sample data.</p>}
    </section>
  );
}

// One square per contact the job wiped: those who asked, then those who didn't.
function AskedAndWiped({ asked, contacts }: { asked: number; contacts: number }) {
  if (asked === 0 || contacts <= asked) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">{count(asked, "contact")} asked to be erased. {contacts} were wiped.</h2>
      <div aria-hidden="true" className="mt-3 flex max-w-xl flex-wrap gap-1">
        {Array.from({ length: contacts }, (_, i) => <span key={i} className={`size-5 ${i < asked ? "bg-ink" : "border-2 border-alarm"}`} />)}
      </div>
      <p className="mt-2 text-sm text-quiet">Solid: asked to be erased. Outlined: wiped by mistake.</p>
    </section>
  );
}

// Contacts that were deleted. They can't be put back from here yet, so say what to do.
function Gone() {
  const { records } = useRun();
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const missing = records?.missing ?? [];
  if (missing.length === 0) return null;
  const copy = () => navigator.clipboard.writeText(missing.map((m) => m.id).join("\n")).then(() => setCopied("yes"), () => setCopied("no"));
  return (
    <section className="mt-8 max-w-prose">
      <h2 className="text-xl font-semibold">How to get {missing.length === 1 ? "it" : "them"} back</h2>
      <p className="mt-2 text-lg">Ask your Salesforce administrator to restore {missing.length === 1 ? "this contact" : `these ${missing.length} contacts`} from the Recycle Bin. Salesforce usually keeps deleted records there for 15 days, so ask soon. This app can&rsquo;t restore deleted contacts yet.</p>
      <button type="button" onClick={copy} className={`mt-4 ${secondary}`}>{copied === "yes" ? "List copied" : copied === "no" ? "Copying didn’t work" : "Copy the list for your administrator"}</button>
      <details className="mt-4">
        <summary className={`text-quiet ${link}`}>Show who is missing</summary>
        <ul className="mt-2 border-t border-rule">
          {missing.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-x-4 border-b border-rule py-2"><span>{m.name}, {m.accountName}</span><span className="text-quiet tabular-nums">{m.openDealValue > 0 && pounds(m.openDealValue)}</span></li>)}
        </ul>
      </details>
    </section>
  );
}

function AtRisk() {
  const { records } = useRun();
  if (!records) return null;
  const rows = byAccount<{ accountId: string; accountName?: string; openDealValue: number }>({ accounts: records.accounts, contacts: [...records.contacts, ...(records.missing ?? [])] }).sort((a, b) => b.deals - a.deals);
  if (rows.length === 0) return null;
  return (
    <section className="mt-8 max-w-xl">
      <h2 className="text-xl font-semibold">At risk</h2>
      <table className="mt-3 w-full border-t-2 border-ink text-left">
        <thead className="text-sm text-quiet">
          <tr><th scope="col" className="py-2 font-normal">Account</th><th scope="col" className="py-2 pl-4 text-right font-normal">Contacts affected</th><th scope="col" className="py-2 pl-4 text-right font-normal">Open deals</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-rule">
              <th scope="row" className="py-2.5 pr-3 font-semibold">{r.name}</th>
              <td className="py-2.5 pl-4 text-right tabular-nums">{r.contacts.length}</td>
              <td className="py-2.5 pl-4 text-right tabular-nums">{pounds(r.deals)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Example() {
  const { records } = useRun();
  const contact = records?.contacts.find((c) => c.openDealValue > 0) ?? records?.contacts[0];
  if (!records || !contact) return null;
  const account = byAccount(records).find((a) => a.id === contact.accountId);
  const { before, salesforce: now } = contact;
  const name = `${before.firstName} ${before.lastName}`;
  return (
    <section className="mt-10 max-w-md">
      <h2 className="text-xl font-semibold">What a sales rep sees right now</h2>
      <dl className="mt-3 grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 border-t-4 border-ink bg-paper p-4">
        {account && <><dt className="text-quiet">Account</dt><dd>{account.name}</dd></>}
        <dt className="text-quiet">Contact</dt><dd><Value now={isWiped(now.lastName) ? null : name} before={name} /></dd>
        <dt className="text-quiet">Email</dt><dd><Value now={now.email} before={before.email} /></dd>
        <dt className="text-quiet">Phone</dt><dd><Value now={now.phone} before={before.phone} /></dd>
        {contact.openDealValue > 0 && <><dt className="text-quiet">Open deal</dt><dd>{pounds(contact.openDealValue)}</dd></>}
      </dl>
    </section>
  );
}

// Waiting for the administrator. Last night's copy is accepted only when a new look
// finds everything back, so asking too early does no harm.
function OnHold() {
  const { id, state, follow } = useRun();
  const [problem, setProblem] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [sentAfter, setSentAfter] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const { kept, rechecked, checked } = state;
  // The answer comes from the run, a moment after the click.
  const checking = pending || sentAfter === (rechecked?.at ?? 0);

  const check = () => start(async () => {
    const result = await checkAgain(id);
    if ("error" in result) return setProblem(result.error);
    setProblem(null);
    setSentAfter(rechecked?.at ?? 0);
    follow();
  });
  const act = () => start(async () => {
    const result = await actAsAdministrator(checked!.dataRunId);
    setProblem("error" in result ? result.error : null);
    setRestored(!("error" in result));
  });

  return (
    <div className="mb-8 max-w-prose">
      <h2 className="text-xl font-semibold">On hold while your administrator restores them</h2>
      <p className="mt-2">Kept by {kept!.by}, {clock(kept!.at)}. Your reports still use the last good copy. This check waits one day in total.</p>
      <p className="mt-2" aria-live="polite">
        {checking ? "" : rechecked && (rechecked.missing ? `Checked at ${clock(rechecked.at)}: ${both(rechecked.missing.contacts, rechecked.missing.accounts) || "nothing"} still missing.` : "Salesforce couldn’t be checked. Nothing has changed. Try again.")}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <button type="button" disabled={checking} onClick={check} className={primary}>{checking ? "Checking…" : "Check again"}</button>
        {restored
          ? <p className="text-sm text-quiet">Demo: the administrator has restored them.</p>
          : <button type="button" disabled={checking} onClick={act} className={link}>Demo: act as the administrator and restore them</button>}
      </div>
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
}

function Decide({ damaged }: { damaged: boolean }) {
  const { id, state, follow } = useRun();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = Boolean(state.waiting);
  const canAccept = state.checked?.canAccept ?? false;
  const { missing, canRecheck } = state.checked ?? {};
  // Nothing to restore from here, so the way forward is the administrator.
  const deleted = !damaged && Boolean(canRecheck) && (missing?.contacts ?? 0) + (missing?.accounts ?? 0) > 0;

  const keep = () => start(async () => {
    const result = await keepOnHold(id);
    setProblem("error" in result ? result.error : null);
    if (!("error" in result)) follow();
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const result = await letThrough(id, note);
      if ("error" in result) return setProblem(result.error);
      follow();
      router.push(`/app/${id}/done`);
    });
  };

  if (!ready) return <p className="mt-10 text-quiet">You can decide as soon as the explanation is ready.</p>;
  return (
    <section className="mt-10 border-t-2 border-ink pt-6">
      {deleted && state.kept && <OnHold />}
      <div className="flex flex-wrap gap-3">
        {damaged && <Link href={`/app/${id}/fix`} className={primary}>Review the fix</Link>}
        {deleted && !state.kept && <button type="button" disabled={pending} onClick={keep} className={primary}>{pending ? "Saving…" : "Keep on hold, I’ve asked my administrator"}</button>}
        {!asking && <button type="button" disabled={!canAccept} onClick={() => setAsking(true)} className={secondary}>This was intended</button>}
      </div>
      {!canAccept && <p className="mt-3 text-sm text-quiet">&ldquo;This was intended&rdquo; needs the next version of the data API.</p>}
      {asking && (
        <form onSubmit={submit} className="mt-6 max-w-prose">
          <label htmlFor="why" className="font-semibold">Why was this intended?</label>
          <p className="text-sm text-quiet">Last night&rsquo;s copy will replace the last good one, and these records can&rsquo;t be restored from here afterwards. Your reason is kept with the decision.</p>
          <textarea id="why" required maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="mt-2 w-full border border-quiet bg-paper p-3" />
          <div className="mt-3 flex flex-wrap gap-3">
            <button disabled={pending || !note.trim()} className={secondary}>{pending ? "Letting it through…" : "Let the changes through"}</button>
            <button type="button" onClick={() => setAsking(false)} className={link}>Go back</button>
          </div>
        </form>
      )}
      {problem && <Problem>{problem}</Problem>}
    </section>
  );
}
