// Tests the AI itself, with real calls. The tests in lib/ check the code around it.
//
//   npm run evals              5 tries per case
//   npm run evals -- 1         1 try per case
//
// Scoring: "unsure" counts as a hold, because that is what the app does with it.
// A miss (bad data let through) matters more than a false alarm (a person looks
// at a good night), so they are counted apart.
import { generateText } from "ai";
import type { Changes } from "../lib/data-api";
import { detect } from "../lib/ai/detect";
import { explain } from "../lib/ai/explain";
import { mustHold } from "../lib/evidence";
import { gatewayOptions, modelOf, models } from "../lib/ai/models";
import cases from "./cases.json";

type Case = (typeof cases)[number] & { restore?: number[] };
const tries = Number(process.argv[2] ?? 5);
const HISTORY = {
  "GDPR erasure job": { nights: 9, usual: ["Email", "FirstName", "LastName", "Phone"].map((field) => ({ object: "Contact", changeType: "wiped", field, nights: 9, fewest: 2, most: 8 })) },
  "Marketing list import": { nights: 28, usual: [{ object: "Contact", changeType: "edited", field: "Title", nights: 28, fewest: 14, most: 23 }] },
};

function toChanges(c: Case): Changes {
  const [contacts, accounts] = c.restore ?? [0, 0];
  const id = (prefix: string, i: number) => `${prefix}DEMO${String(i).padStart(8, "0")}`;
  return {
    run: { id: c.id, jobName: c.job, jobQuery: c.query },
    erasureRequests: Array.from({ length: c.asked }, (_, i) => id("003", 900 + i)),
    history: HISTORY[c.job as keyof typeof HISTORY],
    contactsWithOpenDeals: c.openDeals,
    summary: [
      ...c.changed.map((x) => ({ changedBy: c.job, object: x.object, changeType: x.changeType, records: x.records, recordsWithARequest: x.covered, fields: x.fields })),
      { changedBy: "staff", object: "Contact", changeType: "edited", records: 9, recordsWithARequest: 0, fields: ["Title"] },
    ],
    restorable: [
      ...Array.from({ length: contacts }, (_, i) => ({ object: "Contact", id: id("003", i), accountId: id("001", i % 3) })),
      ...Array.from({ length: accounts }, (_, i) => ({ object: "Account", id: id("001", i), accountId: id("001", i) })),
    ],
  } as unknown as Changes;
}

const pause = () => new Promise((r) => setTimeout(r, 4000)); // The free credit has a low rate limit.
const middle = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)] ?? 0;
const say = (line: string) => console.log(`EVAL ${line}`);

async function detector() {
  let right = 0, misses = 0, falseAlarms = 0, appMisses = 0, appFalseAlarms = 0, noAnswer = 0, total = 0, cost = 0;
  const times: number[] = [];
  for (const c of cases as Case[]) {
    const got: string[] = [];
    let reason = "";
    for (let i = 0; i < tries; i++) {
      const started = Date.now();
      const d = await detect(toChanges(c));
      const took = Date.now() - started;
      await pause();
      if (d.model === "none") { noAnswer++; got.push("no answer"); continue; }
      times.push(took);
      const action = d.aiVerdict === "normal" ? "let through" : "hold";
      const final = d.verdict === "normal" ? "let through" : "hold";
      if (final !== c.expect) { if (c.expect === "hold") appMisses++; else appFalseAlarms++; }
      total++;
      cost += d.costUsd;
      if (action === c.expect) right++;
      else { reason = d.reason; if (c.expect === "hold") misses++; else falseAlarms++; }
      got.push(d.aiVerdict ?? "");
    }
    say(`detector ${c.id}: expected ${c.expect}; code rule: ${mustHold(toChanges(c)) ? "hold" : "no opinion"}; AI said ${got.join(", ")}${reason ? ` | WRONG: ${reason}` : ""}`);
  }
  say(`AI ALONE ${right}/${total} right, ${misses} misses, ${falseAlarms} false alarms, ${noAnswer} without an answer`);
  say(`AI WITH CODE RULES ${total - appMisses - appFalseAlarms}/${total} right, ${appMisses} misses, ${appFalseAlarms} false alarms`);
  say(`DETECTOR middle time ${middle(times)} ms, average cost $${(cost / Math.max(1, total)).toFixed(5)}`);
  return appMisses + appFalseAlarms;
}

// The app already rejects wrong counts. This also checks the words.
const JARGON = /\b(record|records|field|fields|query|SOQL|null|database|company|companies)\b|\b(Title|Phone|BillingStreet|FirstName)\b|\b0 (contacts|accounts)\b/;
async function explainer() {
  let good = 0, total = 0, cost = 0;
  const times: number[] = [];
  for (const c of (cases as Case[]).filter((x) => x.restore)) {
    for (let i = 0; i < Math.min(tries, 3); i++) {
      const started = Date.now();
      const e = await explain(toChanges(c), () => {});
      times.push(Date.now() - started);
      await pause();
      total++;
      cost += e.costUsd;
      const problems: string[] = [];
      if (e.by !== "ai") problems.push("wrong numbers or no answer, so plain text was shown");
      const word = e.text.match(JARGON);
      if (word) problems.push(`says "${word[0]}"`);
      if (c.asked === 0 && /erase|erasure/i.test(e.text)) problems.push("mentions erasure when nobody asked");
      if (problems.length === 0) good++;
      say(`explainer ${c.id}: ${problems.length ? problems.join("; ") : "good"} | ${e.text}`);
    }
  }
  say(`EXPLAINER ${good}/${total} good, middle time ${middle(times)} ms, average cost $${(cost / Math.max(1, total)).toFixed(5)}`);
}

// Breaks the main model on purpose. The Gateway should answer with the other provider.
async function fallback() {
  const attempts: [string, string, object][] = [
    ["the main model doesn't exist", "openai/gpt-5.4-nano-broken", {}],
    ["the main provider is shut off", models.detector.primary, { only: ["google", "vertex"] }],
  ];
  for (const [what, model, extra] of attempts) {
    try {
      const options = gatewayOptions(models.detector.fallbacks, "fallback-test");
      const r = await generateText({ model, prompt: "Reply with the word ready.", providerOptions: { gateway: { ...options.gateway, ...extra } }, timeout: 30_000 });
      say(`FALLBACK when ${what}: answered by ${modelOf(r.providerMetadata, r.response.modelId)}: ${r.text.trim().slice(0, 40)}`);
    } catch (error) {
      say(`FALLBACK when ${what}: no answer, ${String(error).slice(0, 300)}`);
    }
    await pause();
  }
}

async function main() {
  await fallback();
  const wrong = await detector();
  await explainer();
  say(wrong === 0 ? "DONE, no wrong verdicts" : `DONE, ${wrong} wrong verdicts`);
}
main();
