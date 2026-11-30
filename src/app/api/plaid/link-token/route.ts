import { NextResponse, type NextRequest } from "next/server";
import { hasSession, sameOrigin } from "@/lib/auth";
import { createLinkToken, plaidErrorInfo } from "@/lib/plaid";
import { accessTokenFor } from "@/lib/sync";
import { assertCanEncrypt } from "@/lib/crypto";

/** POST {} → new bank. POST { itemId } → reconnect an existing bank (update mode). */
export async function POST(request: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "bad origin" }, { status: 403 });
  try {
    // Fail before Plaid opens, so a bank login is never wasted on a misconfigured app.
    assertCanEncrypt();
    const raw = (await request.json().catch(() => ({}))) as { itemId?: unknown };
    const body = { itemId: typeof raw.itemId === "string" ? raw.itemId.slice(0, 100) : undefined };
    const accessToken = body.itemId ? await accessTokenFor(body.itemId) : null;
    if (body.itemId && !accessToken) return NextResponse.json({ error: "unknown bank" }, { status: 404 });
    const linkToken = await createLinkToken(accessToken ?? undefined);
    return NextResponse.json({ linkToken });
  } catch (e) {
    return NextResponse.json({ error: plaidErrorInfo(e).message }, { status: 500 });
  }
}
