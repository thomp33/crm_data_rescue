// Checks the code around the AI, without calling one. evals/ tests the AI itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { Changes } from "../data-api";
import { detect, detectorFacts } from "./detect";

const changes = {
  run: { id: "r1", jobName: "GDPR erasure job", jobQuery: "SELECT Id FROM Contact" },
  erasureRequests: ["003DEMO00000001"],
  summary: [{ changedBy: "GDPR erasure job", object: "Contact", changeType: "wiped", records: 1, recordsWithARequest: 1, fields: ["Email"] }],
  restorable: [],
} as unknown as Changes;

const answers = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });

test("returns the model's verdict", async () => {
  const d = await detect(changes, answers(JSON.stringify({ intended: "a", happened: "b", verdict: "normal", reason: "c" })));
  assert.equal(d.verdict, "normal");
});

test("code overrules an AI that says all is well", async () => {
  const tooFew = { ...changes, erasureRequests: ["003DEMO00000001", "003DEMO00000002"] } as Changes;
  const d = await detect(tooFew, answers(JSON.stringify({ intended: "a", happened: "b", verdict: "normal", reason: "c" })));
  assert.equal(d.verdict, "suspicious");
  assert.equal(d.aiVerdict, "normal");
  assert.match(d.reason, /1 of the 2 people/);
});

test("a broken answer or an outage is unsure, so the extract is held", async () => {
  assert.equal((await detect(changes, answers("I think it's fine"))).verdict, "unsure");
  assert.equal((await detect(changes, answers('{"verdict":"approved"}'))).verdict, "unsure");
  const down = new MockLanguageModelV4({ doGenerate: async () => { throw new Error("provider down"); } });
  assert.equal((await detect(changes, down)).verdict, "unsure");
});

test("the AI is not given record IDs", () => {
  assert.ok(!JSON.stringify(detectorFacts(changes)).includes("003DEMO"));
});
