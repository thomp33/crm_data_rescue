import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

// A one-click test user, so reviewers don't need an account. In production this
// is the company's own sign-in, and the role comes from there.
export const testUser = { name: "Sales operations manager", role: "sales-operations" };
const COOKIE = "session";

// The cookie is signed, so a visitor can't write their own. The signing key is
// derived from the API key to keep the demo to two settings.
function signature() {
  const secret = process.env.DATA_API_KEY;
  if (!secret) throw new Error("DATA_API_KEY must be set");
  return createHmac("sha256", secret).update(`session:${testUser.role}`).digest("base64url");
}

export async function signedInUser() {
  const value = (await cookies()).get(COOKIE)?.value;
  if (!value) return null;
  const given = Buffer.from(value);
  const expected = Buffer.from(signature());
  return given.length === expected.length && timingSafeEqual(given, expected) ? testUser : null;
}

export async function startSession() {
  (await cookies()).set(COOKIE, signature(), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}
