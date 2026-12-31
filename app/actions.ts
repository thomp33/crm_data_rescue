"use server";

import { redirect } from "next/navigation";
import { resumeHook, start } from "workflow/api";
import type { Decision } from "@/lib/approval";
import { DataApiError, getChanges, restoreRecords, undeleteForDemo } from "@/lib/data-api";
import { endSession, signedInUser, startSession } from "@/lib/session";
import { approvalToken, rescueWorkflow } from "@/workflows/rescue";

const SCENARIOS = ["faulty", "too_many_fields", "correct", "injection", "no_request", "deleted"];

// The demo account opens on a morning where the night's check has just run.
export async function openDemo() {
  await startSession();
  redirect(await startNight("faulty", true));
}

export async function signOut() {
  await endSession();
  redirect("/");
}

export async function restartDemo(form: FormData) {
  if (!(await signedInUser())) redirect("/sign-in");
  const scenario = String(form.get("scenario"));
  redirect(await startNight(SCENARIOS.includes(scenario) ? scenario : "faulty", form.get("ai") === "on"));
}

async function startNight(scenario: string, aiOn: boolean) {
  try {
    const run = await start(rescueWorkflow, [scenario, aiOn]);
    return `/app/${run.runId}`;
  } catch (error) {
    console.error("could not start", error instanceof Error ? error.name : "unknown");
    return "/app";
  }
}

type Result = { ok: true } | { error: string };

// Decision: the role is checked here, on the server, for every decision. The
// name on the record comes from the session, never from the browser.
async function decide(workflowRunId: string, decision: (by: string) => Decision): Promise<Result> {
  const user = await signedInUser();
  if (user?.role !== "sales-operations") return { error: "Only sales operations can decide this. Sign in again." };
  try {
    await resumeHook(approvalToken(String(workflowRunId)), decision(user.name));
    return { ok: true };
  } catch {
    return { error: "This was already decided, or the run has ended. Refresh to see where it is." };
  }
}

export async function approveRestore(workflowRunId: string, leaveOut: string[]): Promise<Result> {
  const ids = Array.isArray(leaveOut) ? leaveOut.filter((id) => typeof id === "string").slice(0, 500) : [];
  return decide(workflowRunId, (by) => ({ action: "restore", by, leaveOut: ids }));
}

export async function letThrough(workflowRunId: string, note: string): Promise<Result> {
  const reason = String(note).trim().slice(0, 500);
  if (!reason) return { error: "Say why this was intended, so there is a record." };
  return decide(workflowRunId, (by) => ({ action: "let-through", by, note: reason }));
}

// For deleted records: the administrator brings them back, then this looks again.
export async function keepOnHold(workflowRunId: string): Promise<Result> {
  return decide(workflowRunId, (by) => ({ action: "keep", by }));
}

export async function checkAgain(workflowRunId: string): Promise<Result> {
  return decide(workflowRunId, (by) => ({ action: "check-again", by }));
}

// Demo only: plays the administrator, in the simulated Salesforce.
export async function actAsAdministrator(dataRunId: string): Promise<Result> {
  if (!(await signedInUser())) return { error: "Sign in again." };
  try {
    await undeleteForDemo(String(dataRunId));
    return { ok: true };
  } catch {
    return { error: "The data service didn’t answer. Try again." };
  }
}

// A real attempt to break the rule, for the demo. It goes straight to the data
// API, past the screen and the workflow, and the database is what refuses it.
export async function tryToRestoreErasedPerson(dataRunId: string): Promise<{ refused: boolean; status: number; message: string; ms: number }> {
  const user = await signedInUser();
  if (!user) return { refused: true, status: 401, message: "Sign in first", ms: 0 };
  const started = Date.now();
  try {
    const { erasureRequests } = await getChanges(String(dataRunId));
    await restoreRecords({ runId: String(dataRunId), recordIds: erasureRequests.slice(0, 1), approvedBy: user.name });
    return { refused: false, status: 200, message: "The request was accepted", ms: Date.now() - started };
  } catch (error) {
    const known = error instanceof DataApiError;
    return { refused: known && error.status === 403, status: known ? error.status : 500, message: known ? error.message : "The data API didn't answer", ms: Date.now() - started };
  }
}
