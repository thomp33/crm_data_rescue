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
    assert.match(m.administrator, /also wiped 2 contacts and 3 accounts/);
    assert.doesNotMatch(m.administrator, /suggested query/);
  }
});

test("a draft with a number that isn't in the facts is replaced", async () => {
  const says = (text: string) => new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ salesReps: text, administrator: "Please check the job." }) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
      warnings: [],
    }),
  });
  assert.equal((await draftMessages(facts, says("2 contacts were wiped by mistake."))).by, "ai");
  assert.equal((await draftMessages(facts, says("8 contacts were wiped by mistake."))).by, "code");
});
