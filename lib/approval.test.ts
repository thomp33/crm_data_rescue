import assert from "node:assert/strict";
import { test } from "node:test";
import { waitForDecision, type Decision } from "./approval";

// Behaves like a Workflow hook: each await takes the next answer, and one that
// arrives after it is closed is refused.
function approval(...answers: Decision[]) {
  let closed = false;
  return {
    send(d: Decision) { if (closed) throw new Error("Hook not found"); answers.push(d); },
    dispose() { closed = true; },
    then<A, B>(ok?: ((d: Decision) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
      const next = answers.shift();
      return (next ? Promise.resolve(next) : new Promise<Decision>(() => {})).then(ok, no);
    },
  };
}
const never = new Promise(() => {});
const restore: Decision = { action: "restore", by: "A", leaveOut: [] };
const intended: Decision = { action: "let-through", by: "B", note: "why" };
const unused = { keep: async () => assert.fail("not kept"), checkAgain: async () => assert.fail("not checked") };

test("a second decision is refused, not quietly ignored", async () => {
  const a = approval(restore);
  assert.equal(await waitForDecision(a, never, unused), restore);
  assert.throws(() => a.send(intended), /not found/);
});

test("nobody can decide after the time is up", async () => {
  const a = approval();
  assert.equal(await waitForDecision(a, Promise.resolve(), unused), null);
  assert.throws(() => a.send(restore), /not found/);
});

test("keeping it on hold isn't final: check again as often as needed, or decide", { timeout: 2000 }, async () => {
  const log: string[] = [];
  const back = [false, true];
  const on = { keep: async (by: string) => { log.push(`kept by ${by}`); }, checkAgain: async () => { log.push("checked"); return back.shift()!; } };
  const again: Decision = { action: "check-again", by: "A" };
  const a = approval({ action: "keep", by: "A" }, again, again);
  assert.equal(await waitForDecision(a, never, on), "recovered");
  assert.deepEqual(log, ["kept by A", "checked", "checked"]);
  assert.throws(() => a.send(restore), /not found/);
  assert.equal(await waitForDecision(approval({ action: "keep", by: "A" }, intended), never, on), intended);
});
