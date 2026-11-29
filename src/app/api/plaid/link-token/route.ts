import { NextResponse, type NextRequest } from "next/server";
import { createLinkToken, plaidErrorInfo } from "@/lib/plaid";
import { accessTokenFor } from "@/lib/sync";

/** POST {} → new bank. POST { itemId } → reconnect an existing bank (update mode). */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { itemId?: string };
    const accessToken = body.itemId ? await accessTokenFor(body.itemId) : null;
    if (body.itemId && !accessToken) return NextResponse.json({ error: "unknown bank" }, { status: 404 });
    const linkToken = await createLinkToken(accessToken ?? undefined);
    return NextResponse.json({ linkToken });
  } catch (e) {
    return NextResponse.json({ error: plaidErrorInfo(e).message }, { status: 500 });
  }
}
