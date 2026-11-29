import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Plaid access tokens are encrypted at rest with AES-256-GCM.
 * ENCRYPTION_KEY can be any long random string; it is hashed to 32 bytes.
 */
function key() {
  // ENCRYPTION_KEY wins if set; otherwise derive a separate key from APP_SECRET.
  const raw = process.env.ENCRYPTION_KEY || (process.env.APP_SECRET ? `enc:${process.env.APP_SECRET}` : "");
  if (raw.length < 16) throw new Error("APP_SECRET must be set (16+ chars).");
  return createHash("sha256").update(raw).digest();
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(payload: string): string {
  const [v, iv, tag, enc] = payload.split(".");
  if (v !== "v1") throw new Error("Unknown token format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(enc, "base64")), decipher.final()]).toString("utf8");
}
