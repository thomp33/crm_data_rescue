import assert from "node:assert/strict";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { draftMessages } from "./draft-messages";

const facts = { asked: 6, job: "GDPR erasure job", lost: "details", nights: 28, wiped: { contacts: 2, accounts: 3 }, restored: { contacts: 1, accounts: 3 }, leftOut: 1, explanation: "x", correctedQuery: null };

test("messages are still written when AI is off or fails", async () => {
  const failing = new MockLanguageModelV4({ doGenerate: async () => { throw new Error("down"); } });
  for (const model of ["off", failing] as const) {
    const m = await draftMessages(facts, model);
    assert.equal(m.by, "code");
    assert.match(m.salesReps, /wiped the details of 2 contacts and 3 accounts .* restored 1 contact and 3 accounts/);
    assert.match(m.administrator, /also wiped 2 other contacts and the details of 3 accounts/);
    assert.doesNotMatch(m.administrator, /suggested query/);
  }
});

test("code writes the numbers, and a draft with one is replaced", async () => {
  const says = (text: string) => new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ administrator: text }) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
      warnings: [],
    }),
  });
  const good = await draftMessages(facts, says("Please limit the job to the people who asked."));
  assert.equal(good.by, "ai");
  assert.match(good.administrator, /^Yesterday's erasure job was meant to cover 6 contacts, but it also wiped 2 other contacts and the details of 3 accounts\. We have restored 1 contact and 3 accounts\. Please limit/);
  assert.equal((await draftMessages(facts, says("It wiped 46 contacts by mistake."))).by, "code");
  assert.equal((await draftMessages(facts, says("It wiped forty contacts by mistake."))).by, "code");
});

test("damage from outside the job isn't blamed on the job", async () => {
  const unused = new MockLanguageModelV4({ doGenerate: async () => { throw new Error("should not be called"); } });
  const m = await draftMessages({ ...facts, outside: 2 }, unused);
  assert.equal(m.model, "not needed");
  assert.match(m.administrator, /2 .*something other than the GDPR erasure job/);
  assert.doesNotMatch(m.salesReps, /data job/);
});
