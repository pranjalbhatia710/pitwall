import "server-only";
import { Configuration, CountryCode, PlaidApi, PlaidEnvironments, Products } from "plaid/legacy";

let client: PlaidApi | null = null;

export function plaid(): PlaidApi {
  if (client) return client;
  const env = (process.env.PLAID_ENV || "sandbox") as keyof typeof PlaidEnvironments;
  const clientId = process.env.PLAID_CLIENT_ID;
  const secret = process.env.PLAID_SECRET;
  if (!clientId || !secret) throw new Error("PLAID_CLIENT_ID and PLAID_SECRET must be set.");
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
  return { code: "UNKNOWN", message: e instanceof Error ? e.message : String(e) };
}
