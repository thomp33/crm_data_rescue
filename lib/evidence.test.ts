import assert from "node:assert/strict";
import { test } from "node:test";
import type { Changes } from "./data-api";
import { evidence, mustHold } from "./evidence";

const night = (over: object) => ({
  run: { jobName: "job" }, erasureRequests: [], contactsWithOpenDeals: 0,
  history: { nights: 28, usual: [{ object: "Contact", changeType: "edited", field: "Title", nights: 28, fewest: 14, most: 23 }] },
  ...over,
}) as unknown as Changes;
const line = (changeType: string, records: number, fields: string[]) => ({ changedBy: "job", object: "Contact", changeType, records, recordsWithARequest: 0, fields });

test("a usual night raises nothing", () => {
  assert.ok(evidence(night({ summary: [line("edited", 20, ["Title"])] }))!.findings.every((f) => f.ok));
});

test("a usual number of an unusual change is still unusual", () => {
  const { findings } = evidence(night({ contactsWithOpenDeals: 15, summary: [line("edited", 20, ["Title"]), line("wiped", 20, ["Phone"])] }))!;
  assert.deepEqual(findings.map((f) => f.ok), [false, false, false]);
  assert.match(findings[1].answer, /cleared the phone number of 20 contacts, which it never did before\. It usually changes the job title of 14 to 23 contacts\./);
});

test("far more than usual is unusual too", () => {
  assert.match(evidence(night({ summary: [line("edited", 300, ["Title"])] }))!.findings[1].answer, /The most in one night was 23/);
});

test("code holds what only needs counting, and leaves the rest to the AI", () => {
  const erasure = (records: number, covered: number) => night({
    erasureRequests: ["1", "2", "3", "4", "5", "6"],
    summary: [{ ...line("wiped", records, ["Email"]), recordsWithARequest: covered }],
  });
  assert.equal(mustHold(erasure(6, 6)), null);
  assert.match(mustHold(erasure(46, 6))!, /40 records that nobody asked for/);
  assert.match(mustHold(erasure(4, 4))!, /2 of the 6 people who asked to be erased were missed/);
  assert.equal(mustHold(night({ summary: [line("edited", 20, ["Title"])] })), null);
  assert.equal(mustHold(night({ summary: [line("edited", 26, ["Title"])] })), null, "a little over is for the AI");
  assert.match(mustHold(night({ summary: [line("edited", 20, ["Email", "Title"])] }))!, /never done before/);
  assert.match(mustHold(night({ summary: [line("edited", 380, ["Title"])] }))!, /twice as many/);
});
