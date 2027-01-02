// Checks what code does with the AI's answer, without calling one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { Changes } from "../data-api";
import { explain, problemWith, tidy, whatHappened } from "./explain";

const changes = {
  run: { id: "r1", jobName: "job", jobQuery: "SELECT Id FROM Contact" },
  erasureRequests: ["003DEMO00000001"],
  summary: [],
  restorable: [
    { object: "Contact", id: "003DEMO00000002", accountId: "001DEMO00000001" },
    { object: "Account", id: "001DEMO00000001", accountId: "001DEMO00000001" },
  ],
} as unknown as Changes;

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const answers = (contacts: number, explanation = "It also wiped 1 contact and 1 account.", stayErased = 1) =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "1" },
          { type: "text-delta", id: "1", delta: JSON.stringify({
            explanation,
            proposal: { contactsToRestore: contacts, accountsToRestore: 1, peopleWhoStayErased: stayErased },
            correctedQuery: "SELECT Id FROM Contact WHERE Id IN :requested",
          }) },
          { type: "text-end", id: "1" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ],
      }),
    }),
  });

test("shows the AI's explanation when its numbers match the data", async () => {
  const result = await explain(changes, () => {}, answers(1));
  assert.equal(result.by, "ai");
  assert.equal(result.text, "It also wiped 1 contact and 1 account. You can restore 1 contact and 1 account to yesterday's values. The 1 who asked will stay erased.");
});

test("replaces it when the numbers are wrong, or the AI is down", async () => {
  const wrong = await explain(changes, () => {}, answers(7));
  assert.equal(wrong.by, "code");
  assert.match(wrong.text, /1 other contact and the details of 1 account/);
  const down = new MockLanguageModelV4({ doStream: async () => { throw new Error("down"); } });
  assert.equal((await explain(changes, () => {}, down)).by, "code");
});

test("replaces it when it talks about erased people and nobody asked", async () => {
  const nobodyAsked = { ...changes, erasureRequests: [] };
  const wrong = await explain(nobodyAsked, () => {}, answers(1, "It wiped 1 contact and 1 account, and erased their history.", 0));
  assert.equal(wrong.by, "code");
  assert.doesNotMatch(wrong.text, /eras/i);
  assert.equal((await explain(nobodyAsked, () => {}, answers(1, "Phones were cleared for 1 contact and 1 account.", 0))).by, "ai");
});

test("replaces it when it stops before saying how much was damaged", async () => {
  const cutShort = await explain(changes, () => {}, answers(1, "Nobody asked for this change."));
  assert.equal(cutShort.by, "code");
});

test("the AI is told plainly that no accounts need restoring", async () => {
  // Left out, it counted the accounts the contacts belong to, and its answer was refused.
  const seen: string[] = [];
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      seen.push(JSON.stringify(prompt));
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "tool-call", toolCallId: "1", toolName: "getChanges", input: "{}" },
            { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
          ],
        }),
      };
    },
  });
  await explain({ ...changes, erasureRequests: [], restorable: changes.restorable.slice(0, 1) }, () => {}, model);
  assert.match(seen.at(-1) ?? "", /"canBeRestored":\{"contacts":1,"accounts":0\}/);
});

test("the AI's own recommendation is dropped, so a swapped number can't reach the reader", () => {
  assert.equal(whatHappened("It wiped 46 contacts and 3 accounts. I suggest restoring 3 contacts and 40 accounts. The 6 people who asked stay erased."), "It wiped 46 contacts and 3 accounts.");
  assert.equal(whatHappened("It wiped 20 contacts; I suggest restoring 20 contacts."), "It wiped 20 contacts.");
});

test("a number that belongs to something else is refused", () => {
  assert.equal(problemWith("It wiped 1 contact and 1 account.", changes), null);
  assert.equal(problemWith("It wiped 1 contact, and 7 accounts. That is 1 account.", changes), "a number is wrong");
});

test("zeros are left out of the sentence, and real numbers are kept", () => {
  assert.equal(tidy("I suggest restoring 20 contacts and 0 accounts."), "I suggest restoring 20 contacts.");
  assert.equal(tidy("I suggest restoring 0 contacts and restoring 3 accounts; the 6 stay."), "I suggest restoring 3 accounts; the 6 stay.");
  assert.equal(tidy("restoring 40 contacts and 3 accounts, 10 accounts and 20 contacts"), "restoring 40 contacts and 3 accounts, 10 accounts and 20 contacts");
});

test("deleted contacts are explained by code, without calling the AI", async () => {
  const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("should not be called"); } });
  const e = await explain({ ...changes, erasureRequests: [], restorable: [], missing: { contacts: 40, accounts: 0, withOpenDeals: 40, askedFor: 0 } }, () => {}, model);
  assert.equal(e.model, "not needed");
  assert.match(e.text, /^40 contacts were in the last good copy/);
});

test("damage from outside the job isn't blamed on the job, and code says so", async () => {
  const model = new MockLanguageModelV4({ doStream: async () => { throw new Error("should not be called"); } });
  const e = await explain({
    ...changes,
    summary: [{ changedBy: "staff", object: "Contact", changeType: "wiped", records: 40, recordsWithARequest: 0, fields: ["Email"] }],
    restorable: Array.from({ length: 40 }, (_, i) => ({ object: "Contact", id: `c${i}`, accountId: "a" })),
  } as unknown as Changes, () => {}, model);
  assert.equal(e.model, "not needed");
  assert.match(e.text, /40 .*something other than the job/);
  assert.doesNotMatch(e.text, /job (also )?(wiped|cleared)/);
});
