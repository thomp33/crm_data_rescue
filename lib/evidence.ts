import type { Changes } from "./data-api";

// Why a copy looks right or wrong, from three questions. All of it is counted
// in code, so it is the same with or without the AI.
export type Finding = { question: string; answer: string; ok: boolean };
export type Evidence = { findings: Finding[]; nights: number };

const WORDS: Record<string, string> = {
  FirstName: "name", LastName: "name", Email: "email", Phone: "phone number", Title: "job title", BillingStreet: "address",
};
// One detail in everyday words. The AI gets these too: given "BillingStreet", it
// repeated it to the sales manager whatever the prompt said.
export const plainName = (field: string) =>
  field === "FirstName" ? "first name" : field === "LastName" ? "last name" : (WORDS[field] ?? field);

export function fieldWords(fields: string[]) {
  const words = [...new Set(fields.map((f) => WORDS[f] ?? f))];
  return words.length > 2 ? "details" : words.join(" and ");
}

// The kinds of detail that were wiped. Whoever edited last: a rep's edit after the
// job puts the rep's name on the damage.
export function damaged(changes: Changes, object: "Contact" | "Account" = "Contact") {
  return changes.summary.filter((c) => c.changeType === "wiped" && c.object === object).flatMap((c) => c.fields);
}

// Records that lost something nobody asked for, last changed by something other than
// the job. Zero when there are only a few, because reps clear a detail now and then.
// The database has the same limit.
export function outsideTheJob({ run, summary }: Changes) {
  const records = summary.filter((c) => c.changedBy !== run.jobName && c.changeType === "wiped").reduce((sum, c) => sum + c.records - c.recordsWithARequest, 0);
  return records > 5 ? records : 0;
}

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

const isOne = ({ missing }: Changes) => (missing?.contacts ?? 0) + (missing?.accounts ?? 0) === 1;
// "40 contacts and 1 account", or nothing. Only those nobody asked for.
export function missingWords({ missing }: Changes) {
  if (!missing) return "";
  return [missing.contacts && n(missing.contacts, "contact"), missing.accounts && n(missing.accounts, "account")].filter(Boolean).join(" and ");
}

export function evidence(changes: Changes): Evidence | null {
  const { history, run, erasureRequests, summary } = changes;
  if (!history) return null;
  const mine = summary.filter((c) => c.changedBy === run.jobName);
  const wiped = summary.filter((c) => c.changeType === "wiped");
  const outside = outsideTheJob(changes);
  const total = wiped.reduce((sum, c) => sum + c.records, 0);
  const covered = wiped.reduce((sum, c) => sum + c.recordsWithARequest, 0);

  const gone = missingWords(changes);

  const missed = erasureRequests.length > 0 ? againstRequest(changes).missed : 0;

  const usual = (object: string, changeType: string, field: string) =>
    history.usual.find((u) => u.object === object && u.changeType === changeType && u.field === field);
  const unusual: string[] = [];
  for (const c of mine) {
    const did = (fields: string[]) => `${c.changeType === "wiped" ? "cleared" : "changed"} the ${fieldWords(fields)} of ${n(c.records, c.object.toLowerCase())}`;
    const isNew = c.fields.filter((f) => !usual(c.object, c.changeType, f));
    if (isNew.length > 0) unusual.push(`It ${did(isNew)}, which it never did before.`);
    else {
      const most = Math.max(...c.fields.map((f) => usual(c.object, c.changeType, f)!.most));
      if (c.records > most) unusual.push(`It ${did(c.fields)}. The most in one night was ${most}.`);
    }
  }
  if (outside) unusual.push(`${n(outside, "record")} lost details in changes made outside the job.`);
  if (gone) unusual.push(`${gone} ${isOne(changes) ? "is" : "are"} no longer in Salesforce.`);
  const habits = [...new Map(history.usual.map((u) => [`${u.object}${u.changeType}`, u])).values()]
    .map((u) => `${u.changeType === "wiped" ? "clears" : "changes"} the ${fieldWords(history.usual.filter((x) => x.object === u.object && x.changeType === u.changeType).map((x) => x.field))} of ${u.fewest} to ${u.most} ${u.object.toLowerCase()}s`)
    .join(" and ");

  const deals = changes.contactsWithOpenDeals ?? 0;
  const dealsGone = changes.missing?.withOpenDeals ?? 0;
  return {
    nights: history.nights,
    findings: [
      {
        question: "Did someone ask for it?",
        ok: !gone && (erasureRequests.length > 0 ? covered === total && missed === 0 : total === 0),
        answer: gone ? `No. Nobody asked for ${gone} to be deleted.` : erasureRequests.length === 0
          ? "No. There is no request on record for this job."
          : missed > 0
            ? `Not fully. ${missed} of the ${erasureRequests.length} people who asked were missed.`
            : covered === total
            ? `Yes. All ${total} are covered by a request.`
            : `Only partly. ${covered} of the ${total} wiped records are covered by a request.`,
      },
      {
        question: "Is it normal for this job?",
        ok: unusual.length === 0,
        answer: `${unusual.length === 0 ? "Yes." : `No. ${unusual.join(" ")}`} ${habits ? `It usually ${habits}.` : "There are no earlier nights of this job to compare with."}`,
      },
      {
        question: "Would it hurt the business, whoever asked?",
        ok: deals + dealsGone === 0,
        answer: dealsGone > 0 ? `Yes. ${n(dealsGone, "contact")} with an open deal ${dealsGone === 1 ? "is" : "are"} gone.` : deals === 0 ? "No contact with an open deal lost anything by mistake." : `Yes. ${n(deals, "contact")} with an open deal lost their ${fieldWords(damaged(changes))}.`,
      },
    ],
  };
}

// Reasons to hold that need no judgement, only counting. They win over the AI.
// Decision: added after the evals. The AI let through an erasure that had missed
// two of the six people, four times out of five. Small models are poor at noticing
// what is absent, and code never is.
// What is left for the AI is the ground between "usual" and "clearly wrong".
export function mustHold(changes: Changes): string | null {
  const { history, run, erasureRequests, summary } = changes;
  const mine = summary.filter((c) => c.changedBy === run.jobName);
  // The database has the same rule, so this can't be skipped by changing the app.
  const { missing } = changes;
  if (missing && (missing.accounts > 0 || missing.withOpenDeals > 0 || missing.contacts > 5)) {
    return `${missingWords(changes)} ${isOne(changes) ? "is" : "are"} no longer in Salesforce, and nobody asked for that.`;
  }
  const outside = outsideTheJob(changes);
  if (outside) return `${n(outside, "record")} lost details in changes made outside the job, and nobody asked for that.`;
  if (erasureRequests.length > 0) {
    const { beyond, missed } = againstRequest(changes);
    if (beyond > 0) return `The job changed ${n(beyond, "record")} that nobody asked for.`;
    if (missed > 0) return `${missed} of the ${erasureRequests.length} people who asked to be erased were missed.`;
    return null;
  }
  if (!history) return null;
  for (const c of mine) {
    const known = history.usual.filter((u) => u.object === c.object && u.changeType === c.changeType);
    if (c.fields.some((f) => !known.some((u) => u.field === f))) return "The job did something it has never done before, and nobody asked for it.";
    if (c.records > 2 * Math.max(...known.map((u) => u.most))) return "The job changed more than twice as many as on its busiest night, and nobody asked for it.";
  }
  return null;
}

// What the job did beyond the request, and who it missed.
export function againstRequest({ run, erasureRequests, summary, missing }: Changes) {
  const mine = summary.filter((c) => c.changedBy === run.jobName);
  // Added up over everyone who changed something: a rep may have edited the record since.
  const done = summary.filter((c) => c.object === "Contact" && c.changeType === "wiped").reduce((sum, c) => sum + c.recordsWithARequest, 0);
  return {
    beyond: mine.reduce((sum, c) => sum + c.records - c.recordsWithARequest, 0),
    missed: erasureRequests.length - done - (missing?.askedFor ?? 0), // Deleting someone erases them too.
  };
}
