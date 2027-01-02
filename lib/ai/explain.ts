import { isStepCount, Output, tool, ToolLoopAgent, type LanguageModel } from "ai";
import { z } from "zod";
import type { Changes } from "../data-api";
import { damaged, fieldWords, missingWords, outsideTheJob } from "../evidence";
import { detectorFacts } from "./detect";
import { explainerPrompt } from "./explainer-prompt";
import { costOf, gatewayOptions, modelOf, models } from "./models";

const explanationSchema = z.object({
  explanation: z.string(),
  proposal: z.object({
    contactsToRestore: z.number().int(),
    accountsToRestore: z.number().int(),
    peopleWhoStayErased: z.number().int(),
  }),
  correctedQuery: z.string(),
});

export type Explanation = {
  text: string;
  correctedQuery: string | null;
  by: "ai" | "code";
  model: string;
  costUsd: number;
};

export function restoreCounts(changes: Changes) {
  return {
    contacts: changes.restorable.filter((r) => r.object === "Contact").length,
    accounts: changes.restorable.filter((r) => r.object === "Account").length,
    stayErased: changes.erasureRequests.length,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Used when the AI can't answer, or when its numbers don't match the data.
export function plainExplanation(changes: Changes): string {
  const { contacts, accounts, stayErased } = restoreCounts(changes);
  const gone = missingWords(changes);
  if (gone && contacts + accounts === 0) {
    return `${gone} were in the last good copy and are no longer in Salesforce. Nobody asked for them to be deleted. Your reports still have them, because last night's copy is on hold.`;
  }
  const outside = outsideTheJob(changes);
  if (outside && contacts + accounts > 0) {
    const total = contacts + accounts;
    return `${[contacts && plural(contacts, "contact"), accounts && plural(accounts, "account")].filter(Boolean).join(" and ")} lost their ${fieldWords([...damaged(changes), ...damaged(changes, "Account")])}, and nobody asked for that. ${outside === total ? "They" : `${outside} of them`} were last changed by something other than the job, so ask your administrator what else changed data yesterday. You can restore them to yesterday's values.${stayErased ? ` The ${stayErased} who asked will stay erased.` : ""}`;
  }
  if (stayErased === 0 && contacts + accounts > 0) {
    const fields = damaged(changes);
    const nights = changes.history?.nights ?? 0;
    const never = !changes.history?.usual.some((u) => u.changeType === "wiped" && fields.includes(u.field));
    return `Nobody asked for this change. Yesterday's job cleared the ${fieldWords(fields)} of ${[contacts && plural(contacts, "contact"), accounts && plural(accounts, "account")].filter(Boolean).join(" and ")}.${nights > 0 && never ? ` It has never done that in its last ${nights} nights.` : ""} You can restore them to yesterday's values.`;
  }
  if (contacts + accounts === 0) {
    return `Yesterday's job was meant to erase ${plural(stayErased, "person", "people")}. Nothing else looks damaged, so there is nothing to restore.`;
  }
  const extra = [contacts && plural(contacts, "other contact"), accounts && `the details of ${plural(accounts, "account")}`]
    .filter(Boolean)
    .join(" and ");
  return `Yesterday's job was meant to erase ${plural(stayErased, "person", "people")}. It also wiped ${extra}. You can restore them to yesterday's values. The ${stayErased} who asked will stay erased.`;
}

// "20 contacts and 0 accounts" is right but reads like a machine wrote it.
export const tidy = (text: string) =>
  text.replace(/ and (?:restoring )?0 (?:accounts|contacts)\b/g, "").replace(/\b0 (?:accounts|contacts) and (?:restoring )?(?=\d)/g, "");

// Decision: code writes the recommendation. In tests the AI once suggested "3 contacts
// and 40 accounts" when it was the other way round. It explains; it doesn't count.
export function whatToRestore(changes: Changes): string {
  const { contacts, accounts, stayErased } = restoreCounts(changes);
  const what = [contacts && plural(contacts, "contact"), accounts && plural(accounts, "account")].filter(Boolean).join(" and ");
  return `You can restore ${what} to yesterday's values.${stayErased ? ` The ${stayErased} who asked will stay erased.` : ""}`;
}

// If the AI adds its own recommendation anyway, that sentence is dropped.
export const whatHappened = (text: string) =>
  tidy(text).split(/(?<=[.!?;])\s+/).filter((s) => !/\brestor|\b(stay|remain)s? erased/i.test(s)).join(" ").trim().replace(/;$/, ".");

// What code can check in the AI's sentences. It can't catch everything, which is why
// a person sees the counts beside them and approves.
export function problemWith(story: string, changes: Changes): string | null {
  const { contacts, accounts, stayErased } = restoreCounts(changes);
  const numbers: string[] = story.match(/\d+/g) ?? [];
  // "46 contacts, 6 of whom asked" is as good as "40 contacts": code adds the 40 itself.
  const wiped = (object: string) => changes.summary.filter((c) => c.object === object && c.changeType === "wiped").map((c) => c.records);
  const says = (n: number, object: string) => n === 0 || [n, ...wiped(object)].some((x) => numbers.includes(String(x)));
  if (!says(contacts, "Contact") || !says(accounts, "Account")) return "it leaves out how much was damaged";
  const known = (object: string, more: number[]) => new Set([...more, ...changes.summary.filter((c) => c.object === object).flatMap((c) => [c.records, c.recordsWithARequest])]);
  const right = { contact: known("Contact", [contacts, stayErased, changes.contactsWithOpenDeals ?? 0]), account: known("Account", [accounts]) };
  for (const [, n, object] of story.matchAll(/(\d+) (?:other )?(contact|account)s?\b/gi)) {
    if (!right[object.toLowerCase() as "contact" | "account"].has(Number(n))) return "a number is wrong";
  }
  // The AI once said 15 contacts "will stay erased" on a night when nobody had asked.
  if (stayErased === 0 && /\beras/i.test(story)) return "it mentions erasure when nobody asked";
  if (/\b(UPSERT|SELECT|WHERE|SOQL)\b/.test(story)) return "it copies the query";
  return null;
}

// Decision: the agent can look but not touch. It has two read-only tools and no
// way to restore, so a wrong answer can mislead a person but never change data.
export async function explain(
  changes: Changes,
  onText: (textSoFar: string) => Promise<void> | void,
  model: LanguageModel | "off" = models.explainer.primary,
): Promise<Explanation> {
  const counts = restoreCounts(changes);
  const gone = missingWords(changes);
  // Decision: nothing here needs judgement. The contacts were there and now they
  // aren't, so code says it, with no call to pay for and nothing to get wrong.
  if (gone && counts.contacts + counts.accounts === 0) {
    return { text: plainExplanation(changes), correctedQuery: null, by: "code", model: "not needed", costUsd: 0 };
  }
  // The same goes for damage from outside the job: the AI is told about one job only,
  // and would blame that one.
  const alsoGone = gone ? ` Separately, ${gone} are no longer in Salesforce.` : "";
  if (outsideTheJob(changes)) {
    return { text: plainExplanation(changes) + alsoGone, correctedQuery: null, by: "code", model: "not needed", costUsd: 0 };
  }
  try {
    if (model === "off") throw new Error("AI switched off");
    const agent = new ToolLoopAgent({
      model,
      instructions: explainerPrompt,
      tools: {
        getChanges: tool({
          description: "What the job was asked to do, the query it used, what it changed, and how many contacts and accounts can be restored.",
          inputSchema: z.object({}),
          // Decision: say "accounts: 0" out loud. It was left out, next to a list of the
          // accounts the contacts belong to, and half the time the AI counted those instead.
          execute: async () => ({
            ...detectorFacts(changes),
            canBeRestored: { contacts: counts.contacts, accounts: counts.accounts },
          }),
        }),
        getErasureRequests: tool({
          description: "How many people asked to be erased. They must stay erased.",
          inputSchema: z.object({}),
          execute: async () => ({ peopleWhoAsked: counts.stayErased }),
        }),
      },
      output: Output.object({ schema: explanationSchema }),
      stopWhen: isStepCount(5),
      providerOptions: {
        ...gatewayOptions(models.explainer.fallbacks, "explainer"),
        openai: { reasoningEffort: "low" },
      },
    });

    const result = await agent.stream({ prompt: "Explain what happened to tonight's data.", timeout: 60_000 });
    let shown = "";
    for await (const partial of result.partialOutputStream) {
      const text = partial.explanation ?? "";
      // Send a few words at a time, not every letter.
      if (text.length - shown.length > 24) {
        shown = text;
        await onText(whatHappened(text));
      }
    }

    const answer = await result.output;
    const { proposal } = answer;
    const correct =
      proposal.contactsToRestore === counts.contacts &&
      proposal.accountsToRestore === counts.accounts &&
      proposal.peopleWhoStayErased === counts.stayErased;
    const steps = await result.steps;
    const costUsd = steps.reduce((sum, s) => sum + costOf(s.providerMetadata), 0);
    // Decision: the numbers are checked in code before anyone acts on them.
    if (!correct) {
      // Counts only, so this says which number was wrong without naming anyone.
      console.warn("explanation replaced: its numbers don't match the data", JSON.stringify({ ai: proposal, data: counts }));
      return { text: plainExplanation(changes) + alsoGone, correctedQuery: null, by: "code", model: "none", costUsd };
    }
    const story = whatHappened(answer.explanation);
    const problem = problemWith(story, changes);
    if (problem) {
      console.warn("explanation replaced:", problem);
      return { text: plainExplanation(changes) + alsoGone, correctedQuery: null, by: "code", model: "none", costUsd };
    }
    return {
      text: `${story} ${whatToRestore(changes)}${alsoGone}`,
      correctedQuery: answer.correctedQuery,
      by: "ai",
      model: modelOf(steps.at(-1)?.providerMetadata, (await result.response).modelId),
      costUsd,
    };
  } catch (error) {
    console.error("explanation failed", error instanceof Error ? error.name : "unknown");
    return { text: plainExplanation(changes) + alsoGone, correctedQuery: null, by: "code", model: "none", costUsd: 0 };
  }
}
