import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getDb, schema } from "@/lib/db";
import { syncAll } from "@/lib/sync";
import { makeDigest } from "@/lib/overview";
import { sendDigestEmail } from "@/lib/email";
import { todayIn } from "@/lib/dates";

export const maxDuration = 60;

/** Runs once a day (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const h = (v: string) => createHash("sha256").update(v).digest();
  if (!secret || secret.length < 16 || !timingSafeEqual(h(request.headers.get("authorization") ?? ""), h(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sync = await syncAll();
  const digest = await makeDigest();
  const today = todayIn();

  // At most one email per day, even if the cron is retried.
  const inserted = await getDb()
    .insert(schema.digestLog)
    .values({ day: today, subject: digest.subject })
    .onConflictDoNothing()
    .returning();
  const email = inserted.length ? await sendDigestEmail(digest) : { sent: false, reason: "already sent today" };

  return NextResponse.json({ ok: true, synced: sync.length, failed: sync.filter((s) => s.error).length, emailed: email.sent });
}
