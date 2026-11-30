import { NextResponse, type NextRequest } from "next/server";
import { hasSession, sameOrigin } from "@/lib/auth";
import { z } from "zod";
import { connectItem } from "@/lib/sync";
import { plaidErrorInfo } from "@/lib/plaid";

const Body = z.object({
  publicToken: z.string().min(1),
  institution: z.object({ id: z.string().optional(), name: z.string().optional() }).optional(),
});

export async function POST(request: NextRequest) {
  if (!(await hasSession())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "bad origin" }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const result = await connectItem(parsed.data.publicToken, parsed.data.institution);
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json({ error: plaidErrorInfo(e).message }, { status: 500 });
  }
}
