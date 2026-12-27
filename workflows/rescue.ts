import { createHook, FatalError, getWorkflowMetadata, getWritable, sleep } from "workflow";
import { detect } from "@/lib/ai/detect";
import { explain, restoreCounts } from "@/lib/ai/explain";
import { DataApiError, getChanges, recordVerdict, resetDemo, restoreRecords } from "@/lib/data-api";
import type { RunEvent, StepId } from "@/lib/events";

export type Approval = { approvedBy: string };
export const approvalToken = (workflowRunId: string) => `approval:${workflowRunId}`;

// Check the extract, hold it if it looks wrong, explain, wait for a person, restore.
//
// Decision: this is a Workflow, not one long request, because of the wait. The
// person may answer in a minute or tomorrow. The run uses no compute while it
// waits, survives a crash, and stays on the release where it started.
export async function rescueWorkflow(scenario: string) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  try {
    const runId = await landExtract(scenario);
    const { held, recordIds, contacts, accounts } = await checkAndHold(runId);
    if (!held) {
      await finish({ type: "end", outcome: "accepted" });
      return { outcome: "accepted" as const };
    }

    // The approval belongs to the workflow. The AI has no way to skip it.
    const approval = createHook<Approval>({ token: approvalToken(workflowRunId) });
    await explainChanges(runId);
    await waitForPerson(contacts, accounts);

    const answer = await Promise.race([approval, sleep("1 day").then(() => null)]);
    if (!answer) {
      await finish({ type: "end", outcome: "expired" });
      return { outcome: "expired" as const };
    }

    await restore(runId, recordIds, answer.approvedBy, contacts, accounts);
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
const step = (id: StepId, status: "running" | "done"): RunEvent => ({ type: "step", id, status, at: Date.now() });

// A 4xx won't get better by trying again, so stop. Anything else is retried.
async function callApi<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof DataApiError && error.status === 404) {
      throw new FatalError("Someone else restarted the demo, so this run is out of date. Start again.");
    }
    if (error instanceof DataApiError && error.status < 500 && error.status !== 429) {
      throw new FatalError(error.message);
    }
    throw error;
  }
}

async function currentChanges(runId: string) {
  const changes = await callApi(getChanges());
  if (changes.run.id !== runId) {
    throw new FatalError("Someone else restarted the demo, so this run is out of date. Start again.");
  }
  return changes;
}

// Stands in for the customer's nightly extract landing.
async function landExtract(scenario: string) {
  "use step";
  await emit(step("extract", "running"));
  const { run } = await callApi(resetDemo(scenario));
  await emit(step("extract", "done"));
  return run.id;
}

async function checkAndHold(runId: string) {
  "use step";
  await emit(step("check", "running"));
  const changes = await currentChanges(runId);
  const started = Date.now();
  const detection = await detect(changes);
  const ms = Date.now() - started;

  // The database decides whether to hold, using the verdict and its own safety net.
  const { run } = await callApi(
    recordVerdict({ runId, verdict: detection.verdict, reason: detection.reason, aiCostUsd: detection.costUsd }),
  );
  const held = run.status !== "accepted";
  const byJob = (object: string) =>
    Math.max(0, ...changes.summary.filter((c) => c.changedBy === changes.run.jobName && c.object === object).map((c) => c.records));

  await emit(step("check", "done"), {
    type: "checked",
    verdict: detection.verdict,
    reason: detection.reason,
    held,
    asked: changes.erasureRequests.length,
    contactsChanged: byJob("Contact"),
    accountsChanged: byJob("Account"),
    jobQuery: changes.run.jobQuery,
    model: detection.model,
    costUsd: detection.costUsd,
    ms,
  });
  if (held) await emit(step("hold", "running"), step("hold", "done"));

  const { contacts, accounts } = restoreCounts(changes);
  return { held, contacts, accounts, recordIds: changes.restorable.map((r) => r.id) };
}

async function explainChanges(runId: string) {
  "use step";
  await emit(step("explain", "running"), { type: "explain-start" });
  const changes = await currentChanges(runId);
  const started = Date.now();
  const result = await explain(changes, (text) => emit({ type: "explain-text", text }));
  await emit(
    { type: "explain-text", text: result.text },
    { type: "explained", correctedQuery: result.correctedQuery, by: result.by, model: result.model, costUsd: result.costUsd, ms: Date.now() - started },
    step("explain", "done"),
  );
}

async function waitForPerson(contacts: number, accounts: number) {
  "use step";
  await emit(step("approve", "running"), { type: "waiting", contacts, accounts });
}

async function restore(runId: string, recordIds: string[], approvedBy: string, contacts: number, accounts: number) {
  "use step";
  await emit(step("approve", "done"), step("salesforce", "running"));
  // One call updates Salesforce (simulated) first, then the database. Both or neither.
  await callApi(restoreRecords({ runId, recordIds, approvedBy }));
  await emit(
    step("salesforce", "done"),
    step("reports", "running"),
    step("reports", "done"),
    { type: "restored", by: approvedBy, at: Date.now(), contacts, accounts },
  );
}

async function finish(event: RunEvent) {
  "use step";
  await emit(event);
  await getWritable<RunEvent>().close();
}
