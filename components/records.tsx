import type { Records } from "@/lib/data-api";

const isWiped = (v: string | null) => v === null || v === "REDACTED";

// A value in Salesforce now. While it is wiped, a bar covers yesterday's value
// and a screen reader hears "wiped" instead.
function Value({ now, before, delay = 0 }: { now: string | null; before: string | null; delay?: number }) {
  const wiped = isWiped(now);
  return (
    <span className="value" data-wiped={wiped} style={{ "--delay": `${delay}ms` } as React.CSSProperties}>
      {wiped ? (
        <>
          <span className="sr-only">wiped</span>
          <span aria-hidden="true" className="select-none">{before}</span>
        </>
      ) : now}
    </span>
  );
}

export function ErasedPeople({ people }: { people: Records["stayingErased"] }) {
  const byCompany = Map.groupBy(people, (p) => p.accountName);
  return (
    <section className="mt-12 bg-ink p-5 text-paper sm:p-6">
      <h2 className="text-xl font-semibold">These {people.length} people asked to be erased, and they stay erased</h2>
      <p className="mt-1 text-paper/80">Nobody can restore them, including you. Their details aren&rsquo;t shown here either.</p>
      <ul className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
        {[...byCompany].map(([company, group]) => (
          <li key={company}>{group.length} at {company}</li>
        ))}
      </ul>
    </section>
  );
}

export function RecordsToRestore({ records, restored }: { records: Records; restored: boolean }) {
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">{restored ? "What you restored" : "What will be restored"}</h2>
      <p className="mt-1 max-w-prose text-quiet">
        {restored
          ? "Salesforce has these details again."
          : "Yesterday’s details on the left. On the right, what Salesforce shows now: a black bar means the detail was wiped."}
      </p>
      {records.accounts.map((account) => {
        const contacts = records.contacts.filter((c) => c.accountId === account.id);
        return (
          <section key={account.id} className="mt-6 bg-paper">
            <div className="grid gap-x-6 gap-y-1 border-b-2 border-ink p-4 sm:grid-cols-2">
              <div>
                <h3 className="font-semibold">{account.name}</h3>
                <p className="text-sm text-quiet">{account.before.billingStreet}, {account.before.phone}</p>
              </div>
              <p className="text-sm sm:self-end">
                <Value now={account.salesforce.billingStreet} before={account.before.billingStreet} />{" "}
                <Value now={account.salesforce.phone} before={account.before.phone} />
              </p>
            </div>
            {contacts.length > 0 && (
              <ul>
                {contacts.map((c, i) => (
                  <li key={c.id} className="grid grid-cols-2 gap-x-6 border-b border-rule px-4 py-2 last:border-0">
                    <span className="min-w-0">
                      {c.before.firstName} {c.before.lastName}
                      <span className="block text-sm text-quiet [overflow-wrap:anywhere]">{c.before.email}</span>
                    </span>
                    <span className="min-w-0">
                      <Value now={isWiped(c.salesforce.lastName) ? null : `${c.salesforce.firstName} ${c.salesforce.lastName}`} before={`${c.before.firstName} ${c.before.lastName}`} delay={i * 45} />
                      <span className="block text-sm"><Value now={c.salesforce.email} before={c.before.email} delay={i * 45 + 80} /></span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </section>
  );
}

// What a rep sees in Salesforce for one of the people wiped by mistake.
export function SalesforcePanel({ records }: { records: Records }) {
  const contact = records.contacts[0];
  const account = records.accounts.find((a) => a.id === contact?.accountId) ?? records.accounts[0];
  if (!account) return null;
  const rows: [string, string | null, string | null][] = contact
    ? [
        ["Name", isWiped(contact.salesforce.lastName) ? null : `${contact.salesforce.firstName} ${contact.salesforce.lastName}`, `${contact.before.firstName} ${contact.before.lastName}`],
        ["Email", contact.salesforce.email, contact.before.email],
        ["Phone", contact.salesforce.phone, contact.before.phone],
      ]
    : [
        ["Phone", account.salesforce.phone, account.before.phone],
        ["Address", account.salesforce.billingStreet, account.before.billingStreet],
      ];
  return (
    <section>
      <h2 className="font-semibold">Simulated Salesforce</h2>
      <p className="mt-1 text-sm text-quiet">What a sales rep sees right now.</p>
      <dl className="mt-3 space-y-3 border-t-4 border-ink bg-paper p-4">
        <div><dt className="text-sm text-quiet">Account</dt><dd>{account.name}</dd></div>
        {rows.map(([label, now, before], i) => (
          <div key={label}>
            <dt className="text-sm text-quiet">{label}</dt>
            <dd><Value now={now} before={before} delay={i * 120} /></dd>
          </div>
        ))}
        {contact && contact.openDealValue > 0 && (
          <div><dt className="text-sm text-quiet">Open deal</dt><dd>£{contact.openDealValue.toLocaleString("en-GB")}</dd></div>
        )}
      </dl>
    </section>
  );
}
