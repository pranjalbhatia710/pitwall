import "server-only";
import { SafeError, safeMessage } from "./errors";
import { Configuration, CountryCode, PlaidApi, PlaidEnvironments, Products } from "plaid/legacy";

let client: PlaidApi | null = null;

/** Env values pasted from a dashboard often carry spaces, newlines or quotes. */
function clean(v: string | undefined) {
  return (v ?? "").trim().replace(/^["']|["']$/g, "").trim();
}

export function plaid(): PlaidApi {
  if (client) return client;
  const env = (clean(process.env.PLAID_ENV) || "sandbox") as keyof typeof PlaidEnvironments;
  const clientId = clean(process.env.PLAID_CLIENT_ID);
  const secret = clean(process.env.PLAID_SECRET);
  if (!clientId || !secret) throw new SafeError("PLAID_CLIENT_ID and PLAID_SECRET must be set.");
  if (!/^[a-f0-9]{24}$/i.test(clientId)) throw new SafeError("PLAID_CLIENT_ID doesn't look like a Plaid Client ID (24 letters/numbers). Re-paste it in Vercel.");
  if (!/^[a-f0-9]{30}$/i.test(secret)) throw new SafeError("PLAID_SECRET doesn't look like a Plaid secret (30 letters/numbers). Re-paste it in Vercel.");
  if (!(env in PlaidEnvironments)) throw new SafeError(`PLAID_ENV must be sandbox or production, not "${env}".`);
  client = new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments[env],
      baseOptions: { headers: { "PLAID-CLIENT-ID": clientId, "PLAID-SECRET": secret, "Plaid-Version": "2020-09-14" } },
    }),
  );
  return client;
}

/** Link token for connecting a new bank, or (with accessToken) for re-authenticating one ("update mode"). */
export async function createLinkToken(accessToken?: string) {
  const res = await plaid().linkTokenCreate({
    client_name: "pitwall",
    language: "en",
    country_codes: [CountryCode.Us],
    user: { client_user_id: "pitwall-owner" },
    ...(accessToken
      ? { access_token: accessToken }
      : { products: [Products.Transactions], transactions: { days_requested: 730 } }),
    ...(process.env.PLAID_REDIRECT_URI ? { redirect_uri: process.env.PLAID_REDIRECT_URI } : {}),
  });
  return res.data.link_token;
}

/** Never log a raw Plaid error: the axios config contains the secret. */
export function plaidErrorInfo(e: unknown): { code: string; message: string } {
  const data = (e as { response?: { data?: { error_code?: string; error_message?: string } } })?.response?.data;
  if (data?.error_code) return { code: data.error_code, message: data.error_message ?? data.error_code };
  // Anything else (a database error, say) can carry query params: log only its kind, show a generic line.
  if (!(e instanceof SafeError)) console.error("[pitwall] error:", e instanceof Error ? e.name : typeof e);
  return { code: "INTERNAL", message: safeMessage(e) };
}
