import { cookies } from "next/headers";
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
