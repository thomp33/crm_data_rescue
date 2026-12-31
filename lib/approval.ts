// What a person can answer while the copy is on hold.
export type Decision =
  | { action: "restore"; by: string; leaveOut: string[] }
  | { action: "let-through"; by: string; note: string }
  | { action: "keep"; by: string }
  | { action: "check-again"; by: string };

type Approval = PromiseLike<Decision> & { dispose: () => void };
type Final = Extract<Decision, { action: "restore" | "let-through" }>;

// Decision: the approval closes as soon as a final decision arrives. Left open, a second
// person was told "done" while the restore ran, and their decision was never read.
export async function waitForDecision(
  approval: Approval,
  deadline: Promise<unknown>,
  on: { keep: (by: string) => Promise<void>; checkAgain: (by: string) => Promise<boolean> },
): Promise<Final | "recovered" | null> {
  for (;;) {
    const decision = await Promise.race([approval, deadline.then(() => null)]);
    if (decision?.action === "keep") {
      await on.keep(decision.by);
    } else if (decision?.action === "check-again") {
      if (!(await on.checkAgain(decision.by))) continue;
      approval.dispose();
      return "recovered";
    } else {
      approval.dispose();
      return decision;
    }
  }
}
