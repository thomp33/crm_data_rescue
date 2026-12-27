import { connection } from "next/server";
import { DataApiError, getChanges } from "@/lib/data-api";

// Temporary: confirms this deployment can reach the data API. Shows no values.
export async function GET() {
  await connection();
  const settings = { url: !!process.env.DATA_API_URL, key: !!process.env.DATA_API_KEY };
  const started = Date.now();
  try {
    const c = await getChanges();
    return Response.json({ settings, ok: true, status: c.run.status, restorable: c.restorable.length, ms: Date.now() - started });
  } catch (e) {
    return Response.json({ settings, ok: false, httpStatus: e instanceof DataApiError ? e.status : null });
  }
}
