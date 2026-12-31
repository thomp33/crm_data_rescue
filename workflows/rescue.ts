import { createHook, FatalError, getStepMetadata, getWorkflowMetadata, getWritable, sleep } from "workflow";
import { detect } from "@/lib/ai/detect";
import { draftMessages, type MessageFacts } from "@/lib/ai/draft-messages";
import { explain, restoreCounts } from "@/lib/ai/explain";
import { waitForDecision, type Decision } from "@/lib/approval";
import { acceptExtract, DataApiError, getChanges, recheckExtract, recordVerdict, restoreRecords, startRun } from "@/lib/data-api";
import { damaged, evidence, fieldWords, outsideTheJob } from "@/lib/evidence";
import type { RunEvent, StepId } from "@/lib/events";

export const approvalToken = (workflowRunId: string) => `approval:${workflowRunId}`;

// Check the extract, hold it if it looks wrong, explain, wait for a person, then act.
//
// Decision: this is a Workflow, not one long request, because of the wait. The
// person may answer in a minute or tomorrow. The run uses no compute while it
// waits, survives a crash, and stays on the release where it started.
export async function rescueWorkflow(scenario: string, aiOn: boolean) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  try {
    const runId = await landExtract(scenario);
    const checked = await checkAndHold(runId, aiOn);
    if (!checked.held) {
      await finish({ type: "end", outcome: "accepted" });
      return { outcome: "accepted" as const };
    }

    // The approval belongs to the workflow. The AI has no way to skip it.
    const approval = createHook<Decision>({ token: approvalToken(workflowRunId) });
    const explained = await explainChanges(runId, aiOn);
    await waitForPerson(checked.contacts, checked.accounts);

    const decision = await waitForDecision(approval, sleep("1 day"), {
      keep: (by) => keepOnHold(by, checked),
      checkAgain: (by) => checkAgain(runId, by, checked),
    });
    if (!decision) {
      await finish({ type: "end", outcome: "expired" });
      return { outcome: "expired" as const };
    }
    if (decision === "recovered") {
      await finish({ type: "end", outcome: "recovered" });
      return { outcome: "recovered" as const };
    }
    if (decision.action === "let-through") {
      await letThrough(runId, decision.by, decision.note);
      await finish({ type: "end", outcome: "accepted" });
      return { outcome: "accepted" as const };
    }

    // The person can leave records out, but never add one the check didn't find.
    const leaveOut = new Set(decision.leaveOut);
    const recordIds = checked.recordIds.filter((id) => !leaveOut.has(id));
    const restored = await restore(runId, recordIds, decision.by, checked.recordIds.length - recordIds.length);
    const wiped = { contacts: checked.contacts, accounts: checked.accounts };
    await draft({ asked: checked.asked, job: checked.jobName, lost: checked.lost, nights: checked.nights, wiped, restored, leftOut: checked.recordIds.length - recordIds.length, outside: checked.outside, ...explained }, aiOn);
    await finish({ type: "end", outcome: "restored" });
    return { outcome: "restored" as const };
  } catch (error) {
    await finish({ type: "end", outcome: "failed", message: error instanceof Error ? error.message : undefined });
    return { outcome: "failed" as const };
  }
}

// --- Steps. Each one is retried on its own, so each is safe to run twice. ---

async function emit(...events: RunEvent[]) {
  const writer = getWritable<RunEvent>().getWriter();
  try {
    for (const event of events) await writer.write(event);
  } finally {
    writer.releaseLock();
  }
}
const step = (id: StepId, status: "running" | "done"): RunEvent => ({
  type: "step", id, status, at: Date.now(), attempt: getStepMetadata().attempt,
});

// A 4xx won't get better by trying again, so stop. Anything else is retried.
async function callApi<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof DataApiError && error.status === 404) {
      throw new FatalError("This run's data has been cleared. Start again from the demo bar.");
    }
    if (error instanceof DataApiError && error.status < 500 && error.status !== 429) {
      throw new FatalError(error.message);
    }
    throw error;
  }
}

// Stands in for the customer's nightly extract landing.
async function landExtract(scenario: string) {
  "use step";
  await emit(step("extract", "running"));
  const { run } = await callApi(startRun(scenario)).catch((error) => {
    // The night and the API are released separately, so this can happen for a while.
    if (scenario === "deleted" && error instanceof FatalError) throw new FatalError("This night needs version 5 of the data API.");
    throw error;
  });
  await emit(step("extract", "done"));
  return run.id;
}

async function checkAndHold(runId: string, aiOn: boolean) {
  "use step";
  await emit(step("check", "running"));
  const changes = await callApi(getChanges(runId));
  await emit({ type: "landed", contacts: changes.totals?.contacts ?? null, accounts: changes.totals?.accounts ?? null });
  const started = Date.now();
  const detection = await detect(changes, aiOn ? undefined : "off");
  const ms = Date.now() - started;

  // The database decides whether to hold, using the verdict and its own safety net.
  const { run } = await callApi(
    recordVerdict({ runId, verdict: detection.verdict, reason: detection.reason, aiCostUsd: detection.costUsd }),
  );
  const held = run.status !== "accepted";
  const { jobName, jobQuery } = changes.run;
  const mine = changes.summary.filter((c) => c.changedBy === jobName);
  const { contacts, accounts } = restoreCounts(changes);
  // Wiped on request, whoever edited the record last. The rest of what was wiped is damage.
  const covered = changes.summary.filter((c) => c.object === "Contact" && c.changeType === "wiped").reduce((n, c) => n + c.recordsWithARequest, 0);
  // A record that was both edited and wiped counts once.
  const touched = (object: string) => Math.max(0, ...mine.filter((c) => c.object === object).map((c) => c.records));
  const found = evidence(changes);

  await emit(step("check", "done"), {
    type: "checked",
    dataRunId: runId,
    verdict: detection.verdict,
    reason: detection.reason,
    held,
    asked: changes.erasureRequests.length,
    contactsChanged: contacts + covered,
    accountsChanged: accounts,
    jobChanged: touched("Contact") + touched("Account"),
    fieldsWiped: damaged(changes),
    evidence: found,
    missing: changes.missing && { contacts: changes.missing.contacts, accounts: changes.missing.accounts },
    staffEdits: changes.summary.filter((c) => c.changedBy !== jobName).reduce((n, c) => n + c.records, 0),
    jobName,
    jobQuery,
    canAccept: Boolean(changes.totals),
    canRecheck: Boolean(changes.canRecheck),
    model: detection.model,
    costUsd: detection.costUsd,
    ms,
  });
  if (held) await emit(step("hold", "running"), step("hold", "done"));

  const lost = fieldWords(contacts > 0 ? damaged(changes) : damaged(changes, "Account"));
  return { held, jobName, lost, nights: found?.nights ?? 0, outside: outsideTheJob(changes), missing: { contacts: changes.missing?.contacts ?? 0, accounts: changes.missing?.accounts ?? 0 }, contacts, accounts, asked: changes.erasureRequests.length, recordIds: changes.restorable.map((r) => r.id) };
}

async function explainChanges(runId: string, aiOn: boolean) {
  "use step";
  await emit(step("explain", "running"), { type: "explain-start" });
  const changes = await callApi(getChanges(runId));
  const started = Date.now();
  const result = await explain(changes, (text) => emit({ type: "explain-text", text }), aiOn ? undefined : "off");
  await emit(
    { type: "explain-text", text: result.text },
    { type: "explained", correctedQuery: result.correctedQuery, by: result.by, model: result.model, costUsd: result.costUsd, ms: Date.now() - started },
    step("explain", "done"),
  );
  return { explanation: result.text, correctedQuery: result.correctedQuery };
}

async function waitForPerson(contacts: number, accounts: number) {
  "use step";
  await emit(step("approve", "running"), { type: "waiting", contacts, accounts });
}

type Held = { contacts: number; accounts: number; missing: { contacts: number; accounts: number } };
const waiting = ({ contacts, accounts }: Held): RunEvent => ({ type: "waiting", contacts, accounts });

async function keepOnHold(by: string, held: Held) {
  "use step";
  await emit({ type: "kept", by, at: Date.now() }, waiting(held));
}

// True once everything deleted is back and the copy has been accepted.
async function checkAgain(runId: string, by: string, held: Held) {
  "use step";
  let found;
  try {
    found = await recheckExtract({ runId, approvedBy: by });
  } catch (error) {
    // Looking again is safe to repeat, so a failure must not end the hold.
    console.error("check again failed", error instanceof Error ? error.name : "unknown");
    await emit({ type: "rechecked", at: Date.now(), missing: null }, waiting(held));
    return false;
  }
  if (found.run.status === "accepted") {
    await emit(step("approve", "done"), { type: "recovered", by, at: Date.now(), ...held.missing });
    return true;
  }
  await emit({ type: "rechecked", at: Date.now(), missing: found.missing }, waiting(held));
  return false;
}

async function restore(runId: string, recordIds: string[], by: string, leftOut: number) {
  "use step";
  await emit(step("approve", "done"), step("commit", "running"));
  const started = Date.now();
  // One call updates Salesforce (simulated) first, then the database. Both or neither.
  if (recordIds.length > 0) await callApi(restoreRecords({ runId, recordIds, approvedBy: by }));
  const contacts = recordIds.filter((id) => id.startsWith("003")).length;
  const result = { contacts, accounts: recordIds.length - contacts };
  await emit(step("commit", "done"), { type: "restored", by, at: Date.now(), ms: Date.now() - started, leftOut, ...result });
  return result;
}

async function letThrough(runId: string, by: string, note: string) {
  "use step";
  await emit(step("approve", "done"));
  await callApi(acceptExtract({ runId, approvedBy: by, note }));
  await emit({ type: "let-through", by, at: Date.now(), note });
}

async function draft(facts: MessageFacts, aiOn: boolean) {
  "use step";
  await emit(step("messages", "running"));
  const messages = await draftMessages(facts, aiOn ? undefined : "off");
  await emit({ type: "messages", ...messages }, step("messages", "done"));
}

async function finish(event: RunEvent) {
  "use step";
  await emit(event);
  await getWritable<RunEvent>().close();
}
