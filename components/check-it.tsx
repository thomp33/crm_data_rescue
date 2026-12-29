"use client";

import { fieldWords } from "@/lib/evidence";
import { useRun } from "./run";
import { both, count, link, secondary } from "./ui";
import { isWiped } from "./value";

// Shows the repair in the data, instead of asking people to believe a tick.
// Decision: "Last night" comes from what the check recorded before the restore.
// "Now" is read from both copies on every request, after it.
export function CheckIt() {
  const { state, records, readAgain } = useRun();
  const { checked, restored } = state;
  if (!checked || !restored || !records?.copies || !records.readAt) return null;
  const { salesforce, reports } = records.copies;
  // The page still holds the reading it took before the restore. Showing that one, even
  // for a second, would say nothing was repaired. Found on the live site.
  if (![...records.contacts, ...records.accounts].some((r) => r.restored)) {
    return <section className="mt-12" aria-live="polite"><h2 className="text-xl font-semibold">Check it yourself</h2><p className="mt-1 text-quiet">Reading Salesforce and your reports again&hellip;</p></section>;
  }
  const people = records.contacts.filter((c) => c.restored);
  const wiped = { contacts: checked.contactsChanged - checked.asked, accounts: checked.accountsChanged };
  const same = people.filter(matches);
  const amount = (contacts: number, accounts: number) => both(contacts, accounts) || "None";
  const rows: [string, string, string, string][] = [
    ["Wiped by mistake", amount(wiped.contacts, wiped.accounts), amount(salesforce.contactsWiped, salesforce.accountsWiped), amount(reports.contactsWiped, reports.accountsWiped)],
    ...(checked.asked > 0 ? [["Erased on request", count(checked.asked, "contact"), count(salesforce.stillErased, "contact"), count(reports.stillErased, "contact")] as [string, string, string, string]] : []),
  ];
  const lost = fieldWords(checked.fieldsWiped);

  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">Check it yourself</h2>
      <p className="mt-1 text-quiet">Read from Salesforce and your reports at {new Date(records.readAt).toLocaleTimeString("en-GB")}. Salesforce is simulated here.</p>

      <div className="mt-4 text-sm sm:text-base">
        <table className="w-full border-t-2 border-ink text-left">
          <thead className="text-sm text-quiet">
            <tr><td className="py-2" /><th scope="col" className="py-2 pr-3 font-normal sm:pr-4">Salesforce last night</th><th scope="col" className="py-2 pr-3 font-normal sm:pr-4">Salesforce now</th><th scope="col" className="py-2 font-normal">Your reports now</th></tr>
          </thead>
          <tbody>
            {rows.map(([label, ...cells]) => (
              <tr key={label} className="border-t border-rule align-top">
                <th scope="row" className="py-2.5 pr-3 sm:pr-4 font-semibold">{label}</th>
                {cells.map((c, i) => <td key={i} className={`py-2.5 pr-3 sm:pr-4 ${label === "Wiped by mistake" ? (c === "None" ? "font-semibold text-mended" : "font-semibold text-alarm") : ""}`}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {restored.leftOut > 0 && <p className="mt-2 text-sm text-quiet">What is still wiped in Salesforce is what you left out: {count(restored.leftOut, "record")}. Your reports keep the good values.</p>}

      {people.length > 0 && (
        <>
          <p className="mt-6">{same.length === people.length
            ? <><strong className="font-semibold">All {people.length} restored contacts match</strong> in Salesforce and your reports.</>
            : <><strong className="font-semibold">{same.length} of {people.length} restored contacts match</strong> in Salesforce and your reports. The others may have been edited since.</>}
          </p>
          <ul className="mt-3 border-t border-rule">
            {people.slice(0, 3).map((c) => <Person key={c.id} contact={c} lost={lost} />)}
          </ul>
          {people.length > 3 && (
            <details>
              <summary className={`py-3 text-sm ${link}`}>Show the other {people.length - 3}</summary>
              <ul className="border-t border-rule">{people.slice(3).map((c) => <Person key={c.id} contact={c} lost={lost} />)}</ul>
            </details>
          )}
        </>
      )}
      <button type="button" onClick={readAgain} className={`mt-5 ${secondary}`}>Read the data again</button>
    </section>
  );
}

type Restored = NonNullable<ReturnType<typeof useRun>["records"]>["contacts"][number];
const matches = (c: Restored) => (["firstName", "lastName", "email", "phone"] as const).every((f) => !isWiped(c.salesforce[f]) && c.salesforce[f] === c.before[f]);

function Person({ contact, lost }: { contact: Restored; lost: string }) {
  const { salesforce: s, accountName } = contact;
  return (
    <li className="border-b border-rule py-3">
      <span className="font-semibold">{s.firstName} {s.lastName}</span>, {accountName}
      <span className="block [overflow-wrap:anywhere]">{s.email}, {s.phone}</span>
      <span className="block text-sm text-quiet">Last night: {lost} wiped. {matches(contact) ? "Now: the same in Salesforce and your reports." : "Now: Salesforce and your reports differ."}</span>
    </li>
  );
}
