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
  /** Your own words for the charge (from you, or from reading your receipts). */
  note?: string | null;
  reviewed?: boolean;
  /** Set by markInternalTransfers: money moving between your own accounts. */
  internal?: boolean;
  /** Set by markRefunds: a purchase that was later refunded in full (or that refund). */
  refunded?: boolean;
};

/** A trip cost your banks never saw (paid by someone else, another card, cash). */
export type TripCost = { id: number; tripId: number; name: string; amount: number; date: string };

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
  /** Marked as put away to grow (HYSA, investments). */
  growing?: boolean;
};

/** set_aside: one-time (tuition). monthly: kept aside every month (rent). extra: money banks don't report. goal: how much to put away. */
export type SetAside = { id: number; kind: "set_aside" | "monthly" | "extra" | "goal"; name: string; amount: number };

export type Budget = { category: string; monthlyLimit: number };

export type Trip = { id: number; name: string; startDate: string; endDate: string };

export type SubscriptionOverride = { merchantKey: string; status: "ignored" | "cancelled" | "confirmed" };
