import type { Changes } from "./data-api";

// Why a copy looks right or wrong, from three questions. All of it is counted
// in code, so it is the same with or without the AI.
export type Finding = { question: string; answer: string; ok: boolean };
export type Evidence = { findings: Finding[]; nights: number };

const WORDS: Record<string, string> = {
  FirstName: "name", LastName: "name", Email: "email", Phone: "phone number", Title: "job title", BillingStreet: "address",
};
export function fieldWords(fields: string[]) {
  const words = [...new Set(fields.map((f) => WORDS[f] ?? f))];
  return words.length > 2 ? "details" : words.join(" and ");
}

// The kinds of contact detail the job wiped.
export function damaged(changes: Changes, object: "Contact" | "Account" = "Contact") {
  return changes.summary.filter((c) => c.changedBy === changes.run.jobName && c.changeType === "wiped" && c.object === object).flatMap((c) => c.fields);
}

const n = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function evidence(changes: Changes): Evidence | null {
  const { history, run, erasureRequests, summary } = changes;
  if (!history) return null;
  const mine = summary.filter((c) => c.changedBy === run.jobName);
  const wiped = mine.filter((c) => c.changeType === "wiped");
  const total = wiped.reduce((sum, c) => sum + c.records, 0);
  const covered = wiped.reduce((sum, c) => sum + c.recordsWithARequest, 0);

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
  const habits = [...new Map(history.usual.map((u) => [`${u.object}${u.changeType}`, u])).values()]
    .map((u) => `${u.changeType === "wiped" ? "clears" : "changes"} the ${fieldWords(history.usual.filter((x) => x.object === u.object && x.changeType === u.changeType).map((x) => x.field))} of ${u.fewest} to ${u.most} ${u.object.toLowerCase()}s`)
    .join(" and ");

  const deals = changes.contactsWithOpenDeals ?? 0;
  return {
    nights: history.nights,
    findings: [
      {
        question: "Did someone ask for it?",
        ok: erasureRequests.length > 0 ? covered === total : total === 0,
        answer: erasureRequests.length === 0
          ? "No. There is no request on record for this job."
          : covered === total
            ? `Yes. All ${total} are covered by a request.`
            : `Only partly. ${covered} of the ${total} records it wiped are covered by a request.`,
      },
      {
        question: "Is it normal for this job?",
        ok: unusual.length === 0,
        answer: `${unusual.length === 0 ? "Yes." : `No. ${unusual.join(" ")}`} It usually ${habits}.`,
      },
      {
        question: "Would it hurt the business, whoever asked?",
        ok: deals === 0,
        answer: deals === 0 ? "No contact with an open deal lost anything by mistake." : `Yes. ${n(deals, "contact")} with an open deal lost their ${fieldWords(damaged(changes))}.`,
      },
    ],
  };
}
