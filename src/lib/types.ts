/** Plain data shapes shared by the analytics code, the UI and the tests. */

export type Txn = {
  id: string;
  accountId: string;
  /** Plaid convention: > 0 money out, < 0 money in. */
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  name: string;
  merchant: string | null;
  /** Plaid personal_finance_category.primary, e.g. FOOD_AND_DRINK */
  category: string | null;
  categoryDetailed: string | null;
  categoryOverride: string | null;
  pending: boolean;
  region: string | null;
  city: string | null;
  channel: string | null;
  excluded: boolean;
  tripId: number | null;
  logoUrl: string | null;
  /** Set by markInternalTransfers: money moving between your own accounts. */
  internal?: boolean;
};

export type Account = {
  id: string;
  name: string;
  mask: string | null;
  type: string;
  subtype: string | null;
  current: number | null;
  available: number | null;
  creditLimit: number | null;
  institution: string | null;
  hidden: boolean;
};

export type SetAside = { id: number; kind: "set_aside" | "extra"; name: string; amount: number };

export type Budget = { category: string; monthlyLimit: number };

export type Trip = { id: number; name: string; startDate: string; endDate: string };

export type SubscriptionOverride = { merchantKey: string; status: "ignored" | "cancelled" | "confirmed" };
