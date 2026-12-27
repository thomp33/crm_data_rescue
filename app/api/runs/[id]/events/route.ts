import { getRun } from "workflow/api";
import type { RunEvent } from "@/lib/events";
import { signedInUser } from "@/lib/session";

// Sends a run's events as they happen, one JSON object per line.
// ?from=12 continues after the 12 events the page already has.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await signedInUser())) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { id } = await params;
  const from = Math.max(0, Number(new URL(request.url).searchParams.get("from")) || 0);

  const run = getRun(id);
  if (!/^wrun_\w+$/.test(id) || !(await run.exists)) return Response.json({ error: "Run not found" }, { status: 404 });

  const events = run.getReadable<RunEvent>({ startIndex: from });
  const last = await events.getTailIndex();
  let index = from - 1;
  const encoder = new TextEncoder();
  return new Response(
    events.pipeThrough(
      new TransformStream<RunEvent, Uint8Array>({
        transform(event, controller) {
          index += 1;
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          // Nothing more comes until a person approves, which can take days. Close the
          // connection so no function sits open; the page reconnects after approval.
          if (event.type === "end" || (event.type === "waiting" && index >= last)) controller.terminate();
        },
      }),
    ),
    { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } },
  );
}
