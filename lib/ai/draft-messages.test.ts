import assert from "node:assert/strict";
import { test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { draftMessages } from "./draft-messages";

const facts = { asked: 6, wiped: { contacts: 2, accounts: 3 }, restored: { contacts: 1, accounts: 3 }, leftOut: 1, explanation: "x", correctedQuery: null };

test("messages are still written when AI is off or fails", async () => {
  const failing = new MockLanguageModelV4({ doGenerate: async () => { throw new Error("down"); } });
  for (const model of ["off", failing] as const) {
    const m = await draftMessages(facts, model);
    assert.equal(m.by, "code");
    assert.match(m.salesReps, /wiped the details of 2 contacts and 3 accounts .* restored 1 contact and 3 accounts/);
    assert.match(m.administrator, /also wiped 2 contacts and 3 accounts/);
    assert.doesNotMatch(m.administrator, /attached/);
  }
});
