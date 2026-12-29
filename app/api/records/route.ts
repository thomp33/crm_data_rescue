import { getRecords } from "@/lib/data-api";
import { signedInUser } from "@/lib/session";

// Before and after values, for the signed-in person's screen only. The AI never sees these.
export async function GET(request: Request) {
  if (!(await signedInUser())) return Response.json({ error: "Sign in first" }, { status: 401 });
  try {
    const { contacts, accounts, stayingErased, missing, copies, readAt } = await getRecords(new URL(request.url).searchParams.get("run") ?? "");
    return Response.json({ contacts, accounts, stayingErased, missing, copies, readAt }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "The records couldn't load. Try again." }, { status: 502 });
  }
}
