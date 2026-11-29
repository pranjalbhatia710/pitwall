import "server-only";
import { Resend } from "resend";
import type { Digest } from "./analytics/digest";

/** Sends the digest through Resend's free tier. Without a verified domain, DIGEST_TO must be your Resend sign-up email. */
export async function sendDigestEmail(d: Digest): Promise<{ sent: boolean; reason?: string }> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.DIGEST_TO;
  if (!key || !to) return { sent: false, reason: "RESEND_API_KEY or DIGEST_TO not set" };
  const resend = new Resend(key);
  const { error } = await resend.emails.send({
    from: process.env.DIGEST_FROM || "pitwall <onboarding@resend.dev>",
    to: to.split(",").map((s) => s.trim()),
    subject: d.subject,
    text: d.text,
    html: d.html,
  });
  if (error) return { sent: false, reason: error.message };
  return { sent: true };
}
