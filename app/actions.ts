"use server";

import { redirect } from "next/navigation";
import { resumeHook, start } from "workflow/api";
import { endSession, signedInUser, startSession } from "@/lib/session";
import { approvalToken, rescueWorkflow } from "@/workflows/rescue";

const SCENARIOS = ["faulty", "too_many_fields", "correct", "injection"];

export async function signIn() {
  await startSession();
  redirect("/");
}

export async function signOut() {
  await endSession();
  redirect("/");
}

export async function runExtract(scenario: string): Promise<{ id: string } | { error: string }> {
  if (!(await signedInUser())) return { error: "Sign in to run the extract." };
  if (!SCENARIOS.includes(scenario)) return { error: "Choose one of the listed nights." };
  try {
    const run = await start(rescueWorkflow, [scenario]);
    return { id: run.runId };
  } catch (error) {
    console.error("could not start", error instanceof Error ? error.name : "unknown");
    return { error: "The extract couldn't start. Try again in a moment." };
  }
}

// Decision: the role is checked here, on the server, for every approval. The
// name on the record comes from the session, never from the browser.
export async function approveRestore(workflowRunId: string): Promise<{ ok: true } | { error: string }> {
  const user = await signedInUser();
  if (user?.role !== "sales-operations") return { error: "Only sales operations can restore data." };
  try {
    await resumeHook(approvalToken(String(workflowRunId)), { approvedBy: user.name });
    return { ok: true };
  } catch {
    return { error: "This restore was already approved, or the run has ended. Refresh to see where it is." };
  }
}
