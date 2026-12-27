// Runs the API against a real Postgres. Resets the demo data, so never point it at a live demo.
//   DATABASE_URL=postgres://... npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { handler } from "./handler.mjs";

const sql = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
sql.on("error", () => {});
const call = async (method, path, body) => {
  const r = await handler({ httpMethod: method, path, body: body && JSON.stringify(body) });
  return { status: r.statusCode, text: r.body, ...JSON.parse(r.body) };
};
const one = async (q) => (await sql.query(q)).rows[0];
const reset = (scenario) => call("POST", "/reset", { scenario });
const hold = (runId) => call("POST", "/verdict", { runId, verdict: "suspicious", reason: "test" });
const wiped = (t) => one(`select count(*)::int n from ${t} where last_name = 'REDACTED'`).then((r) => r.n);

let run;
beforeEach(async () => { run = (await reset("faulty")).run; });
test.after(() => sql.end());

test("changes: right counts and no personal data", async () => {
  const r = await call("GET", "/changes");
  assert.equal(r.restorable.filter((x) => x.object === "Contact").length, 40);
  assert.equal(r.restorable.filter((x) => x.object === "Account").length, 3);
  assert.equal(r.erasureRequests.length, 6);
  assert.deepEqual(r.summary.find((x) => x.changedBy === "GDPR erasure job" && x.object === "Contact"), {
    changedBy: "GDPR erasure job", object: "Contact", changeType: "wiped", records: 46, recordsWithARequest: 6,
    fields: ["Email", "FirstName", "LastName", "Phone"],
  });
  assert.ok(!r.text.includes("rep."), "no staff names");
  const people = (await sql.query("select first_name, last_name, email, phone from current_contacts")).rows;
  for (const p of people) for (const v of Object.values(p)) assert.ok(!r.text.includes(`"${v}"`) && !r.text.includes(p.email));
});

test("records: values to compare, but none for the people who asked to be erased", async () => {
  const r = await call("GET", "/records");
  assert.equal(r.contacts.length, 40);
  assert.equal(r.accounts.length, 3);
  assert.equal(r.stayingErased.length, 6);
  assert.equal(r.contacts[0].salesforce.lastName, "REDACTED");
  assert.notEqual(r.contacts[0].before.lastName, "REDACTED");
  assert.equal(r.contacts.reduce((n, c) => n + c.openDealValue, 0), 720000);
  const erased = (await sql.query("select email from current_contacts where id in (select contact_id from erasure_requests)")).rows;
  for (const { email } of erased) assert.ok(!r.text.includes(email));
});

test("the full demo: hold, restore, and restore again changes nothing", async () => {
  assert.equal((await hold(run.id)).run.status, "held");
  assert.equal(await wiped("current_contacts"), 0, "good copy is untouched while held");
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  const before = (await sql.query("select id, first_name, last_name, email, phone, job_title from current_contacts order by id")).rows;
  const first = await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "sales.ops" });
  assert.equal(first.status, 200);
  assert.equal(first.run.restoredIds.length, 43);
  for (const t of ["sf_contacts", "incoming_contacts", "current_contacts"]) assert.equal(await wiped(t), 6, t);
  assert.equal((await one("select count(*)::int n from sf_contacts c join erasure_requests e on e.contact_id = c.id where c.last_name = 'REDACTED' and c.email is null")).n, 6);
  assert.equal((await one("select count(*)::int n from sf_accounts where phone = 'REDACTED' or billing_street = 'REDACTED'")).n, 0);
  assert.equal((await one("select count(*)::int n from current_contacts where job_title like 'Senior %'")).n, 9, "reps' edits kept");
  assert.equal((await one("select count(*)::int n from (select * from sf_contacts except select * from current_contacts) x")).n, 0);
  const after = new Map((await sql.query("select id, first_name, last_name, email, phone, job_title from sf_contacts")).rows.map((r) => [r.id, r]));
  for (const b of before) if (recordIds.includes(b.id)) assert.deepEqual(after.get(b.id), b);
  const again = await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "someone.else" });
  assert.deepEqual(again.run, first.run);
  assert.equal((await call("GET", "/records")).contacts.filter((c) => c.restored).length, 40);
});

test("refuses anyone who asked to be erased, and restores nobody else in that request", async () => {
  await hold(run.id);
  const c = await call("GET", "/changes");
  const r = await call("POST", "/restore", { runId: run.id, recordIds: [c.restorable[5].id, c.erasureRequests[0]], approvedBy: "x" });
  assert.equal(r.status, 403);
  assert.equal(await wiped("sf_contacts"), 46);
});

test("refuses undamaged records, extracts that aren't held, and old runs", async () => {
  const id = (await call("GET", "/changes")).restorable[0].id;
  const go = (runId, recordIds) => call("POST", "/restore", { runId, recordIds, approvedBy: "x" });
  assert.equal((await go(run.id, [id])).status, 409);
  await hold(run.id);
  assert.equal((await go(run.id, ["003DEMO00000001"])).status, 422);
  await reset("faulty");
  assert.equal((await go(run.id, [id])).status, 404);
});

test("a partial restore keeps the good copy of the rest, which can follow later", async () => {
  await hold(run.id);
  const ids = (await call("GET", "/changes")).restorable.map((x) => x.id);
  await call("POST", "/restore", { runId: run.id, recordIds: ids.slice(0, 10), approvedBy: "x" });
  assert.equal(await wiped("current_contacts"), 6);
  assert.equal((await call("GET", "/changes")).restorable.length, 33);
  const r = await call("POST", "/restore", { runId: run.id, recordIds: ids, approvedBy: "x" });
  assert.equal(r.run.restoredIds.length, 43);
  assert.equal(await wiped("sf_contacts"), 6);
});

test("an edit a rep made after the extract is kept", async () => {
  await hold(run.id);
  const id = (await call("GET", "/changes")).restorable.find((x) => x.object === "Contact").id;
  await sql.query("update sf_contacts set phone = '020 7946 0999' where id = $1", [id]);
  await call("POST", "/restore", { runId: run.id, recordIds: [id], approvedBy: "x" });
  assert.equal((await one(`select phone from current_contacts where id = '${id}'`)).phone, "020 7946 0999");
});

test("safety net: 'normal' is still held when one job changed too much", async () => {
  const r = await call("POST", "/verdict", { runId: run.id, verdict: "normal", reason: "fooled" });
  assert.equal(r.run.status, "held");
});

test("a correct job goes through, and a second verdict can't change the first", async () => {
  const c = (await reset("correct")).run;
  const r = await call("POST", "/verdict", { runId: c.id, verdict: "normal", reason: "ok", aiCostUsd: 0.0012 });
  assert.equal(r.run.status, "accepted");
  assert.equal(r.run.aiCostUsd, 0.0012);
  assert.equal(await wiped("current_contacts"), 6);
  assert.equal((await hold(c.id)).run.status, "accepted");
});

test("bad input gives a clear 4xx", async () => {
  assert.equal((await call("GET", "/constructor")).status, 404);
  assert.equal((await reset("nope")).status, 400);
  assert.equal((await call("POST", "/restore", {})).status, 400);
  assert.equal((await call("POST", "/restore", { runId: run.id, recordIds: ["x'; drop table runs"], approvedBy: "x" })).status, 400);
  assert.equal((await handler({ httpMethod: "POST", path: "/reset", body: "{" })).statusCode, 400);
});
