// The data API: the only way into the customer's database.
// Runs on AWS Lambda behind API Gateway, which checks the API key first.
//
//   GET  /changes   what changed, with no personal data, so it is safe for the AI
//   GET  /records   before and after values for the console; never for the AI
//   POST /verdict   record the AI's verdict: hold the extract or let it through
//   POST /restore   restore approved records
//   POST /reset     put the demo back to the start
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
const SCENARIOS = ["faulty", "too_many_fields", "correct", "injection"];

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
  restoredIds: r.restored_ids,
  aiCostUsd: Number(r.ai_cost_usd),
});

async function latestRun() {
  const { rows } = await db().query("select * from runs order by landed_at desc limit 1");
  if (!rows[0]) throw Object.assign(new Error("There is no run yet"), { code: "DR404" });
  return publicRun(rows[0]);
}

const routes = {
  "GET /changes": async () => {
    const run = await latestRun();
    const summary = await db().query(
      // Reps' names stay out: whoever isn't the job is just "staff".
      `select case when changed_by = $1 then changed_by else 'staff' end as "changedBy", object, change_type as "changeType",
              count(distinct record_id)::int as records,
              count(distinct record_id) filter (where erasure_requested)::int as "recordsWithARequest",
              array_agg(distinct field order by field) as fields
       from extract_changes group by 1, 2, 3 order by 1, 2, 3`, [run.jobName]);
    const erased = await db().query("select contact_id from erasure_requests order by 1");
    const restorable = await db().query(
      `select object, record_id as id, account_id as "accountId" from restorable_records order by 1, 2`);
    return {
      run,
      erasureRequests: erased.rows.map((r) => r.contact_id),
      summary: summary.rows,
      restorable: restorable.rows,
    };
  },

  "GET /records": async () => {
    const run = await latestRun();
    const params = [run.restoredIds];
    const contacts = await db().query(
      `select g.id, g.account_id as "accountId", g.open_deal_value as "openDealValue",
              g.id = any ($1) as restored,
              jsonb_build_object('firstName', g.first_name, 'lastName', g.last_name, 'email', g.email, 'phone', g.phone) as before,
              jsonb_build_object('firstName', s.first_name, 'lastName', s.last_name, 'email', s.email, 'phone', s.phone) as salesforce
       from current_contacts g join sf_contacts s using (id)
       where (g.id in (select record_id from restorable_records) or g.id = any ($1))
       order by g.id`, params);
    const accounts = await db().query(
      `select g.id, g.name, g.id = any ($1) as restored,
              jsonb_build_object('phone', g.phone, 'billingStreet', g.billing_street) as before,
              jsonb_build_object('phone', s.phone, 'billingStreet', s.billing_street) as salesforce
       from current_accounts g join sf_accounts s using (id)
       where g.id in (select record_id from restorable_records) or g.id = any ($1)
       order by g.id`, params);
    // People who asked to be erased: IDs and company only, never their old values.
    const locked = await db().query(
      `select c.id, a.name as "accountName"
       from erasure_requests e join current_contacts c on c.id = e.contact_id
       join current_accounts a on a.id = c.account_id order by c.id`);
    return { run, contacts: contacts.rows, accounts: accounts.rows, stayingErased: locked.rows };
  },

  "POST /verdict": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(["normal", "suspicious", "unsure"].includes(b.verdict), "verdict must be normal, suspicious or unsure");
    check(isText(b.reason, 1000), "reason is required, up to 1000 characters");
    const cost = b.aiCostUsd ?? 0;
    check(typeof cost === "number" && cost >= 0 && cost < 1000, "aiCostUsd must be a positive number");
    const { rows } = await db().query("select * from record_verdict($1, $2, $3, $4)", [b.runId, b.verdict, b.reason, cost]);
    return { run: publicRun(rows[0]) };
  },

  "POST /restore": async (b) => {
    check(UUID.test(b.runId), "runId must be a run ID");
    check(Array.isArray(b.recordIds) && b.recordIds.length > 0 && b.recordIds.length <= 500
      && b.recordIds.every((id) => typeof id === "string" && RECORD_ID.test(id)), "recordIds must be a list of record IDs");
    check(isText(b.approvedBy, 100), "approvedBy is required");
    const { rows } = await db().query("select * from restore_records($1, $2, $3)", [b.runId, b.recordIds, b.approvedBy]);
    return { run: publicRun(rows[0]) };
  },

  "POST /reset": async (b) => {
    const scenario = b.scenario ?? "faulty";
    check(SCENARIOS.includes(scenario), `scenario must be one of: ${SCENARIOS.join(", ")}`);
    await db().query("select reset_demo($1)", [scenario]);
    return { run: await latestRun() };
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
    return reply(200, await route(body));
  } catch (e) {
    if (e instanceof BadRequest) return reply(400, { error: e.message });
    if (STATUS[e.code]) return reply(STATUS[e.code], { error: e.message });
    // Log the cause, but don't tell the caller: database errors can contain data.
    console.error(name, e.code ?? "", e.message);
    return reply(500, { error: "Something went wrong" });
  }
}
