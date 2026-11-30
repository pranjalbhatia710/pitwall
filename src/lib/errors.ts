/** An error whose message is safe to show on screen (setup hints, not internals). */
export class SafeError extends Error {
  readonly safe = true;
}

/** Turn any error into something safe to store or show. Database errors can contain query params, so they never leak. */
export function safeMessage(e: unknown): string {
  if (e instanceof SafeError) return e.message;
  if (e instanceof Error && (e as Error & { safe?: boolean }).safe) return e.message;
  return "Something went wrong. Check the server logs.";
}
