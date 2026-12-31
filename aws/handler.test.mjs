// Runs the API against a real Postgres. Adds runs of its own, so use a local database.
//   DATABASE_URL=postgres://... npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { handler } from "./handler.mjs";

const sql = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
sql.on("error", () => {});
let run;
const call = async (method, path, body, id = run?.id) => {
  const queryStringParameters = method === "GET" ? { run: id } : null;
  const r = await handler({ httpMethod: method, path, queryStringParameters, body: body && JSON.stringify(body) });
  return { status: r.statusCode, text: r.body, ...JSON.parse(r.body) };
};
// Test queries read this run's rows only.
const mine = (q) => q.replace(/(?:sf|current|incoming)_(?:contacts|accounts)|erasure_requests/g, (t) => `(select * from rescue.${t} where run_id = '${run.id}')`);
const rows = async (q) => (await sql.query(mine(q))).rows;
const one = async (q) => (await rows(q))[0];
const reset = (scenario) => call("POST", "/reset", { scenario });
const hold = (runId) => call("POST", "/verdict", { runId, verdict: "suspicious", reason: "test" });
const wiped = (t) => one(`select count(*)::int n from ${t} t where last_name = 'REDACTED'`).then((r) => r.n);

beforeEach(async () => { run = (await reset("faulty")).run; });
test.after(() => sql.end());

test("changes: right counts and no personal data", async () => {
  const r = await call("GET", "/changes");
  assert.equal(r.restorable.filter((x) => x.object === "Contact").length, 40);
  assert.equal(r.restorable.filter((x) => x.object === "Account").length, 3);
  assert.equal(r.erasureRequests.length, 6);
  assert.deepEqual(r.totals, { contacts: 400, accounts: 60 });
  assert.deepEqual(r.summary.find((x) => x.changedBy === "GDPR erasure job" && x.object === "Contact"), {
    changedBy: "GDPR erasure job", object: "Contact", changeType: "wiped", records: 46, recordsWithARequest: 6,
    fields: ["Email", "FirstName", "LastName", "Phone"],
  });
  assert.ok(!r.text.includes("rep."), "no staff names");
  const people = (await rows("select first_name, last_name, email, phone from current_contacts"));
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
  const erased = (await rows("select email from current_contacts where id in (select contact_id from erasure_requests)"));
  for (const { email } of erased) assert.ok(!r.text.includes(email));
});

test("the full demo: hold, restore, and restore again changes nothing", async () => {
  assert.equal((await hold(run.id)).run.status, "held");
  assert.equal(await wiped("current_contacts"), 0, "good copy is untouched while held");
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  const before = (await rows("select id, first_name, last_name, email, phone, job_title from current_contacts order by id"));
  const first = await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "sales.ops" });
  assert.equal(first.status, 200);
  assert.equal(first.run.restoredIds.length, 43);
  for (const t of ["sf_contacts", "incoming_contacts", "current_contacts"]) assert.equal(await wiped(t), 6, t);
  assert.equal((await one("select count(*)::int n from sf_contacts c join erasure_requests e on e.contact_id = c.id where c.last_name = 'REDACTED' and c.email is null")).n, 6);
  assert.equal((await one("select count(*)::int n from sf_accounts where phone = 'REDACTED' or billing_street = 'REDACTED'")).n, 0);
  assert.equal((await one("select count(*)::int n from current_contacts where job_title like 'Senior %'")).n, 9, "reps' edits kept");
  assert.equal((await one("select count(*)::int n from (select * from sf_contacts a except select * from current_contacts b) x")).n, 0);
  const after = new Map((await rows("select id, first_name, last_name, email, phone, job_title from sf_contacts")).map((r) => [r.id, r]));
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

test("refuses undamaged records, extracts that aren't held, and unknown runs", async () => {
  const id = (await call("GET", "/changes")).restorable[0].id;
  const go = (runId, recordIds) => call("POST", "/restore", { runId, recordIds, approvedBy: "x" });
  assert.equal((await go(run.id, [id])).status, 409);
  await hold(run.id);
  assert.equal((await go(run.id, ["003DEMO00000001"])).status, 422);
  assert.equal((await go("00000000-0000-4000-8000-000000000000", [id])).status, 404);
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
  await sql.query("update rescue.sf_contacts set phone = '020 7946 0999' where run_id = $1 and id = $2", [run.id, id]);
  await call("POST", "/restore", { runId: run.id, recordIds: [id], approvedBy: "x" });
  assert.equal((await one(`select phone from current_contacts where id = '${id}'`)).phone, "020 7946 0999");
});

test("safety net: 'normal' is still held when one job changed too much", async () => {
  const r = await call("POST", "/verdict", { runId: run.id, verdict: "normal", reason: "fooled" });
  assert.equal(r.run.status, "held");
});

test("a correct job goes through, and a second verdict can't change the first", async () => {
  const c = run = (await reset("correct")).run;
  const r = await call("POST", "/verdict", { runId: c.id, verdict: "normal", reason: "ok", aiCostUsd: 0.0012 });
  assert.equal(r.run.status, "accepted");
  assert.equal(r.run.aiCostUsd, 0.0012);
  assert.equal(await wiped("current_contacts"), 6);
  assert.equal((await hold(c.id)).run.status, "accepted");
});

test("two people using the demo at once don't affect each other", async () => {
  const mineFirst = run;
  await hold(mineFirst.id);
  const ids = (await call("GET", "/changes")).restorable.map((x) => x.id);
  const theirs = (await reset("faulty")).run;
  await hold(theirs.id);
  assert.equal((await call("POST", "/restore", { runId: theirs.id, recordIds: ids, approvedBy: "them" })).status, 200);
  assert.equal((await call("GET", "/changes")).restorable.length, 43, "my run is untouched");
  assert.equal((await call("GET", "/changes", undefined, theirs.id)).restorable.length, 0);
  assert.equal((await call("POST", "/restore", { runId: mineFirst.id, recordIds: ids, approvedBy: "me" })).run.restoredIds.length, 43);
});

test("a person can let a held extract through, with a reason, once", async () => {
  const accept = (body) => call("POST", "/accept", { runId: run.id, approvedBy: "sales.ops", ...body });
  assert.equal((await accept({ note: "intended" })).status, 409, "only when held");
  await hold(run.id);
  assert.equal((await accept({})).status, 400, "a reason is required");
  const r = await accept({ note: "The account is closing" });
  assert.equal(r.run.status, "accepted");
  assert.equal(r.run.decisionNote, "The account is closing");
  assert.equal(await wiped("current_contacts"), 46);
  assert.deepEqual((await accept({ note: "again" })).run, r.run);
});

test("a job nobody asked about: its history shows what is unusual", async () => {
  run = (await reset("no_request")).run;
  const r = await call("GET", "/changes");
  assert.equal(r.erasureRequests.length, 0);
  assert.equal(r.restorable.length, 20);
  assert.equal(r.contactsWithOpenDeals, 15);
  assert.deepEqual(r.history, { nights: 28, usual: [{ object: "Contact", changeType: "edited", field: "Title", nights: 28, fewest: 14, most: 23 }] });
  assert.deepEqual(r.summary.filter((x) => x.changedBy === "Marketing list import").map((x) => [x.changeType, x.records, x.fields]),
    [["edited", 20, ["Title"]], ["wiped", 20, ["Phone"]]]);
  const { contacts } = await call("GET", "/records");
  assert.equal(new Set(contacts.map((c) => c.accountName)).size, 5);
});

test("it is held even if the AI says it is normal, and only the phone numbers come back", async () => {
  run = (await reset("no_request")).run;
  const v = await call("POST", "/verdict", { runId: run.id, verdict: "normal", reason: "20 is a usual number" });
  assert.equal(v.run.status, "held");
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  assert.equal((await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "sales.ops" })).status, 200);
  for (const t of ["sf_contacts", "current_contacts"]) {
    assert.deepEqual(await one(`select count(*) filter (where phone is null)::int blank, count(*) filter (where job_title like 'Lead %')::int titles from ${t} t`), { blank: 0, titles: 20 }, t);
  }
});

test("deleted contacts: seen, held even if the AI says it is normal, and kept in the reports", async () => {
  run = (await reset("deleted")).run;
  const r = await call("GET", "/changes");
  assert.deepEqual(r.missing, { contacts: 40, accounts: 0, withOpenDeals: 40, askedFor: 0 });
  assert.equal(r.restorable.length, 0);
  const v = await call("POST", "/verdict", { runId: run.id, verdict: "normal", reason: "nothing was edited" });
  assert.equal(v.run.status, "held");
  assert.equal((await one("select count(*)::int n from current_contacts t")).n, 400);
  const { missing } = await call("GET", "/records");
  assert.equal(missing.length, 40);
  assert.equal(missing.reduce((n, c) => n + c.openDealValue, 0), 720000);
  await call("POST", "/accept", { runId: run.id, approvedBy: "sales.ops", note: "The accounts were merged" });
  assert.equal((await one("select count(*)::int n from current_contacts t")).n, 360, "let through means they leave the reports too");
});

const del = (id) => Promise.all(["sf_contacts", "incoming_contacts"].map((t) => sql.query(`delete from rescue.${t} where run_id = $1 and id = $2`, [run.id, id])));
const normal = async () => (await call("POST", "/verdict", { runId: run.id, verdict: "normal", reason: "ok" })).run.status;
test("a few ordinary deletions pass, but not one with an open deal", async () => {
  run = (await reset("correct")).run;
  const quiet = await rows("select id from current_contacts where open_deal_value = 0 and id not in (select contact_id from erasure_requests) order by id limit 5");
  for (const { id } of quiet) await del(id);
  assert.equal(await normal(), "accepted");
  assert.equal((await one("select count(*)::int n from current_contacts t")).n, 395);
  run = (await reset("correct")).run;
  await del((await one("select id from current_contacts where open_deal_value > 0 order by id limit 1")).id);
  assert.equal(await normal(), "held");
});

test("someone who asked to be erased may be deleted instead of wiped", async () => {
  run = (await reset("correct")).run;
  await del((await one("select contact_id id from erasure_requests order by 1 limit 1")).id);
  assert.deepEqual((await call("GET", "/changes")).missing, { contacts: 0, accounts: 0, withOpenDeals: 0, askedFor: 1 });
  assert.equal(await normal(), "accepted");
});

test("wiped and deleted on the same night: the restore keeps the deleted ones in the reports", async () => {
  const gone = (await call("GET", "/changes")).restorable.find((x) => x.object === "Contact").id;
  await del(gone);
  await hold(run.id);
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  assert.equal(recordIds.length, 42);
  await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "x" });
  assert.notEqual((await one(`select last_name from current_contacts where id = '${gone}'`)).last_name, "REDACTED");
  assert.equal((await call("GET", "/records")).missing.length, 1);
});

// Changes a contact in Salesforce before the nightly copy, so in both.
const beforeTheCopy = async (set, by, where) => {
  for (const t of ["sf_contacts", "incoming_contacts"]) {
    await sql.query(`update rescue.${t} set ${set}, last_modified_by = $2, last_modified_at = now() where run_id = $1 and id in (${mine(where)})`, [run.id, by]);
  }
};

test("a rep's edit doesn't hide what the job wiped", async () => {
  const [edited, leftOut] = (await call("GET", "/changes")).restorable.filter((x) => x.object === "Contact").map((x) => x.id);
  await beforeTheCopy("job_title = 'Edited by a rep'", "rep.morgan", `select '${edited}' union select '${leftOut}'`);
  await hold(run.id);
  const good = await rows(`select id, email from current_contacts where id in ('${edited}', '${leftOut}') order by id`);
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  assert.equal(recordIds.length, 43);
  await call("POST", "/restore", { runId: run.id, recordIds: recordIds.filter((id) => id !== leftOut), approvedBy: "x" });
  assert.deepEqual(await rows(`select id, email from current_contacts where id in ('${edited}', '${leftOut}') order by id`), good, "the good copy is never lost");
  assert.deepEqual(await one(`select email, job_title from sf_contacts where id = '${edited}'`), { email: good.find((g) => g.id === edited).email, job_title: "Edited by a rep" });
});

test("damage from outside the job is held even if the AI says it is normal, and can be restored", async () => {
  run = (await reset("correct")).run;
  await beforeTheCopy("email = null, phone = null", "another.integration", "select id from current_contacts where open_deal_value > 0 order by id limit 40");
  assert.equal(await normal(), "held");
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  assert.equal(recordIds.length, 40);
  await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "x" });
  for (const t of ["sf_contacts", "current_contacts"]) assert.equal((await one(`select count(*)::int n from ${t} t where email is null`)).n, 6, t);
});

test("a few details cleared by reps are normal work", async () => {
  for (const [n, status] of [[5, "accepted"], [6, "held"]]) {
    run = (await reset("correct")).run;
    await beforeTheCopy("phone = null", "rep.silva", `select id from current_contacts where last_modified_by = 'data.import' and id not in (select contact_id from erasure_requests) order by id desc limit ${n}`);
    assert.equal(await normal(), status, `${n} cleared`);
  }
});

test("deleted contacts: keep the hold, check again, and accept only when they are back", async () => {
  run = (await reset("deleted")).run;
  const again = () => call("POST", "/recheck", { runId: run.id, approvedBy: "sales.ops" });
  assert.equal((await call("GET", "/changes")).canRecheck, true);
  assert.equal((await again()).status, 409, "only when held");
  await hold(run.id);
  const still = await again();
  assert.equal(still.run.status, "held");
  assert.deepEqual(still.missing, { contacts: 40, accounts: 0 });
  assert.equal((await one("select count(*)::int n from current_contacts t")).n, 400, "the reports keep them");
  // The administrator gets some back, then the rest.
  await sql.query("insert into rescue.sf_contacts select c.* from rescue.current_contacts c where run_id = $1 and id in (select record_id from rescue.missing_records where run_id = $1 order by 1 limit 10)", [run.id]);
  assert.deepEqual((await again()).missing, { contacts: 30, accounts: 0 });
  assert.equal((await call("POST", "/demo/undelete", { runId: run.id })).status, 200);
  const back = await again();
  assert.equal(back.run.status, "accepted");
  assert.equal(back.run.decidedBy, "sales.ops");
  for (const t of ["sf_contacts", "incoming_contacts", "current_contacts"]) assert.equal((await one(`select count(*)::int n from ${t} t`)).n, 400, t);
  assert.deepEqual((await again()).run, back.run, "twice changes nothing");
});

test("checking again never brings back someone who asked to be erased", async () => {
  run = (await reset("correct")).run;
  const { id } = await one("select contact_id id from erasure_requests order by 1 limit 1");
  await del(id);
  await hold(run.id);
  await sql.query("insert into rescue.sf_contacts select * from rescue.current_contacts where run_id = $1 and id = $2", [run.id, id]);
  assert.equal((await call("POST", "/recheck", { runId: run.id, approvedBy: "x" })).run.status, "accepted");
  assert.equal((await one(`select count(*)::int n from current_contacts where id = '${id}'`)).n, 0);
});

test("checking again never accepts a copy that is still damaged", async () => {
  await del((await call("GET", "/changes")).restorable.find((x) => x.object === "Contact").id);
  await hold(run.id);
  await call("POST", "/demo/undelete", { runId: run.id });
  const r = await call("POST", "/recheck", { runId: run.id, approvedBy: "x" });
  assert.deepEqual([r.run.status, r.missing], ["held", { contacts: 0, accounts: 0 }]);
  assert.equal(await wiped("current_contacts"), 0);
});

test("a new record reaches the reports", async () => {
  run = (await reset("correct")).run;
  await sql.query("insert into rescue.incoming_contacts select run_id, '003DEMO00000999', account_id, 'New', 'Person', 'new@x.example', phone, job_title, 0, last_modified_by, last_modified_at from rescue.incoming_contacts where run_id = $1 order by id limit 1", [run.id]);
  assert.equal(await normal(), "accepted");
  assert.equal((await one("select count(*)::int n from current_contacts where id = '003DEMO00000999'")).n, 1);
});

test("the counts to check a restore are read afresh", async () => {
  await hold(run.id);
  const reports = { contactsWiped: 0, accountsWiped: 0, stillErased: 0 };
  assert.deepEqual((await call("GET", "/records")).copies, { salesforce: { contactsWiped: 40, accountsWiped: 3, stillErased: 6 }, reports });
  const recordIds = (await call("GET", "/changes")).restorable.map((x) => x.id);
  await call("POST", "/restore", { runId: run.id, recordIds, approvedBy: "x" });
  const fixed = { contactsWiped: 0, accountsWiped: 0, stillErased: 6 };
  assert.deepEqual((await call("GET", "/records")).copies, { salesforce: fixed, reports: fixed });
});

test("bad input gives a clear 4xx", async () => {
  assert.equal((await call("GET", "/constructor")).status, 404);
  assert.equal((await call("GET", "/changes", undefined, "")).status, 400);
  assert.equal((await reset("nope")).status, 400);
  assert.equal((await call("POST", "/restore", {})).status, 400);
  assert.equal((await call("POST", "/restore", { runId: run.id, recordIds: ["x'; drop table runs"], approvedBy: "x" })).status, 400);
  assert.equal((await handler({ httpMethod: "POST", path: "/reset", body: "{" })).statusCode, 400);
});
