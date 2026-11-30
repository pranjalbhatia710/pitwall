import { createHmac, timingSafeEqual } from "node:crypto";

/** Single-user password session. Cookie value: "<expiresAtMs>.<hmac>". */
export const SESSION_COOKIE = "pitwall_session";
export const SESSION_DAYS = 30;

function secret() {
  const own = (process.env.SESSION_SECRET || "").trim();
  if (own.length >= 32) return own;
  const app = (process.env.APP_SECRET || "").trim();
  if (app.length < 32) throw new Error("APP_SECRET is too short. Set it to a long random string (run: openssl rand -base64 32), then redeploy.");
  return `session:${app}`;
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function createSessionValue(now = Date.now()) {
  const expires = String(now + SESSION_DAYS * 86_400_000);
  return `${expires}.${sign(expires)}`;
}

export function isValidSession(value: string | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const [expires, mac] = value.split(".");
  if (!expires || !mac) return false;
  const expected = Buffer.from(sign(expires));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(expires) > now;
}

export function passwordMatches(input: string): boolean {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return false;
  const a = createHmac("sha256", "pw").update(input).digest();
  const b = createHmac("sha256", "pw").update(pw).digest();
  return timingSafeEqual(a, b);
}
