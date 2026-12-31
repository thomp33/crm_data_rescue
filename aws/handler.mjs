// The data API: the only way into the customer's database.
// Runs on AWS Lambda behind API Gateway, which checks the API key first.
//
// Every run has its own copy of the data, so visitors can't affect each other.
//
//   GET  /changes?run=ID   what changed, with no personal data, so it is safe for the AI
//   GET  /records?run=ID   before and after values for the console, and fresh counts; never for the AI
//   POST /verdict          record the AI's verdict: hold the extract or let it through
//   POST /restore          restore approved records
//   POST /accept           let a held extract through, with a reason
//   POST /recheck          look again for deleted records, and accept once they are back
//   POST /demo/undelete    demo only: the administrator restores the deleted records
//   POST /reset            start a new run with fresh data
//
// Decision: the rules (who must stay erased, what can be restored) are in
// db/api.sql. This file only checks input and turns results into HTTP.
import pg from "pg";

let pool;
function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!pool) {
    // Each Lambda instance handles one request at a time, so one connection is enough.
    pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 5000,
    });
    // Without this, the database closing an idle connection would crash the function.
    pool.on("error", (e) => console.error("idle connection closed", e.code));
  }
  return pool;
}

class BadRequest extends Error {}
const STATUS = { DR404: 404, DR409: 409, DR403: 403, DR422: 422 };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const RECORD_ID = /^00[13]DEMO\d{8}$/;
const SCENARIOS = ["faulty", "too_many_fields", "correct", "injection", "no_request", "deleted"];

function check(ok, message) {
  if (!ok) throw new BadRequest(message);
}
const isText = (v, max) => typeof v === "string" && v.trim() !== "" && v.length <= max;

const publicRun = (r) => ({
  id: r.id,
  scenario: r.scenario,
  status: r.status,
  jobName: r.job_name,
  jobQuery: r.job_query,
  jobRanAt: r.job_ran_at,
  landedAt: r.landed_at,
  verdict: r.verdict,
  verdictReason: r.verdict_reason,
  decidedBy: r.decided_by,
  decidedAt: r.decided_at,
  decisionNote: r.decision_note,
  restoredIds: r.restored_ids,
  aiCostUsd: Number(r.ai_cost_usd),
});

async function findRun(id) {
  check(UUID.test(id), "run must be a run ID");
  const { rows } = await db().query("select * from rescue.runs where id = $1", [id]);
  if (!rows[0]) throw Object.assign(new Error("This run no longer exists"), { code: "DR404" });
  return publicRun(rows[0]);
}

const routes = {
  "GET /changes": async (_, query) => {
    const run = await findRun(query.run);
    const summary = await db().query(
      // Reps' names stay out: whoever isn't the job is just "staff".
      `select case when changed_by = $2 then changed_by else 'staff' end as "changedBy", object, change_type as "changeType",
              count(distinct record_id)::int as records,
              count(distinct record_id) filter (where erasure_requested)::int as "recordsWithARequest",
              array_agg(distinct field order by field) as fields
       from rescue.extract_changes where run_id = $1 group by 1, 2, 3 order by 1, 2, 3`, [run.id, run.jobName]);
    const erased = await db().query("select contact_id from rescue.erasure_requests where run_id = $1 order by 1", [run.id]);
    const restorable = await db().query(
      `select object, record_id as id, account_id as "accountId" from rescue.restorable_records where run_id = $1 order by 1, 2`, [run.id]);
    const totals = await db().query(
      `select (select count(*)::int from rescue.incoming_contacts where run_id = $1) as contacts,
              (select count(*)::int from rescue.incoming_accounts where run_id = $1) as accounts`, [run.id]);
    // What this job did on earlier nights, and how many people with open deals are affected.
    const nights = await db().query(
      "select count(distinct night)::int as n from rescue.job_history where run_id = $1 and job_name = $2", [run.id, run.jobName]);
    const usual = await db().query(
      `select object, change_type as "changeType", field, count(*)::int as nights,
              min(records)::int as fewest, max(records)::int as most
       from rescue.job_history where run_id = $1 and job_name = $2 group by 1, 2, 3 order by 1, 2, 3`, [run.id, run.jobName]);
    const deals = await db().query(
      `select count(*)::int as n from rescue.current_contacts
       where run_id = $1 and open_deal_value > 0 and id in (select record_id from rescue.restorable_records where run_id = $1)`, [run.id]);
    // Records that were in the good copy and are gone tonight.
    const missing = await db().query(
      `select count(*) filter (where object = 'Contact' and not erasure_requested)::int as contacts,
              count(*) filter (where object = 'Account')::int as accounts,
              count(*) filter (where open_deal_value > 0 and not erasure_requested)::int as "withOpenDeals",
              count(*) filter (where erasure_requested)::int as "askedFor"
       from rescue.missing_records where run_id = $1`, [run.id]);
    return {
      run,
      canRecheck: true, // So the app knows this version has /recheck.
      missing: missing.rows[0],
      totals: totals.rows[0],
      history: { nights: nights.rows[0].n, usual: usual.rows },
      contactsWithOpenDeals: deals.rows[0].n,
      erasureRequests: erased.rows.map((r) => r.contact_id),
      summary: summary.rows,
      restorable: restorable.rows,
    };
  },

  "GET /records": async (_, query) => {
    const run = await findRun(query.run);
    const params = [run.id, run.restoredIds];
    const contacts = await db().query(
      `select g.id, g.account_id as "accountId", a.name as "accountName", g.open_deal_value as "openDealValue",
              g.id = any ($2) as restored,
              jsonb_build_object('firstName', g.first_name, 'lastName', g.last_name, 'email', g.email, 'phone', g.phone) as before,
              jsonb_build_object('firstName', s.first_name, 'lastName', s.last_name, 'email', s.email, 'phone', s.phone) as salesforce
       from rescue.current_contacts g join rescue.sf_contacts s using (run_id, id)
       join rescue.current_accounts a on a.run_id = $1 and a.id = g.account_id
       where g.run_id = $1 and (g.id in (select record_id from rescue.restorable_records where run_id = $1) or g.id = any ($2))
       order by g.id`, params);
    const accounts = await db().query(
      `select g.id, g.name, g.id = any ($2) as restored,
              jsonb_build_object('phone', g.phone, 'billingStreet', g.billing_street) as before,
              jsonb_build_object('phone', s.phone, 'billingStreet', s.billing_street) as salesforce
       from rescue.current_accounts g join rescue.sf_accounts s using (run_id, id)
       where run_id = $1 and (g.id in (select record_id from rescue.restorable_records where run_id = $1) or g.id = any ($2))
       order by g.id`, params);
    // People who asked to be erased: IDs and company only, never their old values.
    const locked = await db().query(
      `select c.id, a.name as "accountName"
       from rescue.erasure_requests e
       join rescue.current_contacts c on c.run_id = e.run_id and c.id = e.contact_id
       join rescue.current_accounts a on a.run_id = e.run_id and a.id = c.account_id
       where e.run_id = $1 order by c.id`, [run.id]);
    // Deleted in Salesforce, and still in the good copy. Nobody who asked to be erased.
    const missing = await db().query(
      // "materialized" finds the missing ones first. Without it, on a run just created, this took 8 seconds.
      `with m as materialized (select * from rescue.missing_records where run_id = $1)
       select g.id, g.account_id as "accountId", a.name as "accountName", g.open_deal_value as "openDealValue",
              concat_ws(' ', g.first_name, g.last_name) as name
       from m
       join rescue.current_contacts g on g.run_id = m.run_id and g.id = m.record_id
       join rescue.current_accounts a on a.run_id = m.run_id and a.id = g.account_id
       where m.object = 'Contact' and not m.erasure_requested order by g.id`, [run.id]);
    // How many are wiped in each copy right now, counted afresh on every request. This is
    // what lets a person check a restore, instead of taking our word for it.
    const copies = await db().query(
      `with c as (
         select 'salesforce' as copy, id, last_name, email, phone from rescue.sf_contacts where run_id = $1
         union all select 'reports', id, last_name, email, phone from rescue.current_contacts where run_id = $1),
       a as (
         select 'salesforce' as copy, phone, billing_street from rescue.sf_accounts where run_id = $1
         union all select 'reports', phone, billing_street from rescue.current_accounts where run_id = $1),
       w as (
         select c.copy, c.id, exists (select 1 from rescue.erasure_requests e where e.run_id = $1 and e.contact_id = c.id) as asked
         from c where c.last_name = 'REDACTED' or c.email is null or c.phone is null or c.phone = 'REDACTED')
       select n.copy,
              (select count(*)::int from w where w.copy = n.copy and not asked) as "contactsWiped",
              (select count(*)::int from a where a.copy = n.copy and (phone is null or phone = 'REDACTED' or billing_street is null or billing_street = 'REDACTED')) as "accountsWiped",
              (select count(*)::int from w where w.copy = n.copy and asked) as "stillErased"
       from (values ('salesforce'), ('reports')) as n(copy)`, [run.id]);
    return {
      run, contacts: contacts.rows, accounts: accounts.rows, stayingErased: locked.rows, missing: missing.rows,
      copies: Object.fromEntries(copies.rows.map(({ copy, ...counts }) => [copy, counts])), readAt: new Date().toISOString(),
    };
  },

  "POST /verdict": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(["normal", "suspicious", "unsure"].includes(b.verdict), "verdict must be normal, suspicious or unsure");
    check(isText(b.reason, 1000), "reason is required, up to 1000 characters");
    const cost = b.aiCostUsd ?? 0;
    check(typeof cost === "number" && cost >= 0 && cost < 1000, "aiCostUsd must be a positive number");
    const { rows } = await db().query("select * from rescue.record_verdict($1, $2, $3, $4)", [b.runId, b.verdict, b.reason, cost]);
    return { run: publicRun(rows[0]) };
  },

  "POST /restore": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(Array.isArray(b.recordIds) && b.recordIds.length > 0 && b.recordIds.length <= 500
      && b.recordIds.every((id) => typeof id === "string" && RECORD_ID.test(id)), "recordIds must be a list of record IDs");
    check(isText(b.approvedBy, 100), "approvedBy is required");
    const { rows } = await db().query("select * from rescue.restore_records($1, $2, $3)", [b.runId, b.recordIds, b.approvedBy]);
    return { run: publicRun(rows[0]) };
  },

  "POST /accept": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(isText(b.approvedBy, 100), "approvedBy is required");
    check(isText(b.note, 500), "note is required, up to 500 characters");
    const { rows } = await db().query("select * from rescue.accept_extract($1, $2, $3)", [b.runId, b.approvedBy, b.note]);
    return { run: publicRun(rows[0]) };
  },

  "POST /recheck": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(isText(b.approvedBy, 100), "approvedBy is required");
    const { rows } = await db().query("select * from rescue.recheck_extract($1, $2)", [b.runId, b.approvedBy]);
    const missing = await db().query(
      `select count(*) filter (where object = 'Contact')::int as contacts, count(*) filter (where object = 'Account')::int as accounts
       from rescue.missing_records where run_id = $1 and not erasure_requested`, [b.runId]);
    return { run: publicRun(rows[0]), missing: missing.rows[0] };
  },

  "POST /demo/undelete": async (b) => {
    const run = await findRun(b.runId);
    await db().query("select rescue.demo_undelete($1)", [run.id]);
    return { run };
  },

  "POST /reset": async (b) => {
    const scenario = b.scenario ?? "faulty";
    check(SCENARIOS.includes(scenario), `scenario must be one of: ${SCENARIOS.join(", ")}`);
    const { rows } = await db().query("select rescue.start_run($1) as id", [scenario]);
    return { run: await findRun(rows[0].id) };
  },
};

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

export async function handler(event) {
  const name = `${event.httpMethod} ${event.path}`;
  const route = Object.hasOwn(routes, name) ? routes[name] : undefined;
  if (!route) return reply(404, { error: "Not found" });
  try {
    let body = {};
    if (event.body) {
      const text = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body;
      try { body = JSON.parse(text); } catch { throw new BadRequest("The body must be JSON"); }
      check(body && typeof body === "object" && !Array.isArray(body), "The body must be a JSON object");
    }
    return reply(200, await route(body, event.queryStringParameters ?? {}));
  } catch (e) {
    if (e instanceof BadRequest) return reply(400, { error: e.message });
    if (STATUS[e.code]) return reply(STATUS[e.code], { error: e.message });
    // Log the cause, but don't tell the caller: database errors can contain data.
    console.error(name, e.code ?? "", e.message);
    return reply(500, { error: "Something went wrong" });
  }
}
