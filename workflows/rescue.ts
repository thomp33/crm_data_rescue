import { createHook, FatalError, getStepMetadata, getWorkflowMetadata, getWritable, sleep } from "workflow";
import { detect } from "@/lib/ai/detect";
import { draftMessages, type MessageFacts } from "@/lib/ai/draft-messages";
import { explain, restoreCounts } from "@/lib/ai/explain";
import { acceptExtract, DataApiError, getChanges, recordVerdict, restoreRecords, startRun } from "@/lib/data-api";
import type { RunEvent, StepId } from "@/lib/events";

export type Decision =
  | { action: "restore"; by: string; leaveOut: string[] }
  | { action: "let-through"; by: string; note: string };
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

    const decision = await Promise.race([approval, sleep("1 day").then(() => null)]);
    if (!decision) {
      await finish({ type: "end", outcome: "expired" });
      return { outcome: "expired" as const };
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
    await draft({ asked: checked.asked, wiped, restored, leftOut: checked.recordIds.length - recordIds.length, ...explained }, aiOn);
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
  const { run } = await callApi(startRun(scenario));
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
  const count = (mine: boolean, object?: string) =>
    changes.summary
      .filter((c) => (c.changedBy === jobName) === mine && (!object || c.object === object))
      .reduce((n, c) => n + c.records, 0);

  await emit(step("check", "done"), {
    type: "checked",
    dataRunId: runId,
    verdict: detection.verdict,
    reason: detection.reason,
    held,
    asked: changes.erasureRequests.length,
    contactsChanged: count(true, "Contact"),
    accountsChanged: count(true, "Account"),
    staffEdits: count(false),
    jobName,
    jobQuery,
    canAccept: Boolean(changes.totals),
    model: detection.model,
    costUsd: detection.costUsd,
    ms,
  });
  if (held) await emit(step("hold", "running"), step("hold", "done"));

  const { contacts, accounts } = restoreCounts(changes);
  return { held, contacts, accounts, asked: changes.erasureRequests.length, recordIds: changes.restorable.map((r) => r.id) };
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
