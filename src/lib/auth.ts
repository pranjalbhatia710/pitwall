import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, isValidSession } from "./session";

/**
 * Server actions and route handlers are public HTTP endpoints: they can be called on any path,
 * including /login, which the proxy lets through. So every one of them checks the session itself.
 */
export async function requireSession() {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isValidSession(value)) throw new Error("Not signed in.");
}

export async function hasSession() {
  return isValidSession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** Pages check too, so a proxy mistake can never expose data on its own. */
export async function requirePageSession() {
  if (!(await hasSession())) redirect("/login");
}

/** JSON endpoints only accept requests from this site, as JSON. */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const type = request.headers.get("content-type") ?? "";
  return !!origin && !!host && new URL(origin).host === host && type.startsWith("application/json");
}
