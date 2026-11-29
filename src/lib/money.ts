import type { Txn } from "./types";

export const CATEGORY_LABELS: Record<string, string> = {
  FOOD_AND_DRINK: "Food & drink",
  GENERAL_MERCHANDISE: "Shopping",
  TRANSPORTATION: "Transport",
  TRAVEL: "Travel",
  ENTERTAINMENT: "Entertainment",
  PERSONAL_CARE: "Personal care",
  GENERAL_SERVICES: "Services",
  HOME_IMPROVEMENT: "Home",
  MEDICAL: "Medical",
  RENT_AND_UTILITIES: "Rent & utilities",
  GOVERNMENT_AND_NON_PROFIT: "Gov & donations",
  BANK_FEES: "Bank fees",
  LOAN_PAYMENTS: "Loan payments",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  INCOME: "Income",
  P2P: "Venmo / Zelle",
  OTHER: "Other",
};

/** Categories a person can budget for (shown in pickers). */
export const SPENDING_CATEGORIES = [
  "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE",
  "TRANSPORTATION",
  "TRAVEL",
  "ENTERTAINMENT",
  "PERSONAL_CARE",
  "GENERAL_SERVICES",
  "HOME_IMPROVEMENT",
  "MEDICAL",
  "RENT_AND_UTILITIES",
  "GOVERNMENT_AND_NON_PROFIT",
  "BANK_FEES",
  "P2P",
  "OTHER",
];

/** Money moving between your own accounts, card payments, and paychecks are not "spending". */
const NOT_SPENDING = new Set(["TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS", "INCOME"]);

const P2P_RE = /\b(venmo|zelle|cash ?app|paypal \*?[a-z]+ ?[a-z]*|apple cash)\b/i;
const OWN_TRANSFER_RE = /\b(cash ?out|cashout|instant transfer|standard transfer|transfer to|transfer from|withdrawal)\b/i;

export function label(category: string | null | undefined): string {
  if (!category) return "Other";
  return CATEGORY_LABELS[category] ?? category.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

/** Payments to/from friends (Venmo, Zelle…). Paying a friend back is real spending; being paid back offsets it. */
export function isP2P(t: Pick<Txn, "name" | "merchant" | "category">): boolean {
  const text = `${t.merchant ?? ""} ${t.name}`;
  if (!P2P_RE.test(text)) return false;
  if (OWN_TRANSFER_RE.test(text)) return false;
  return t.category === "TRANSFER_OUT" || t.category === "TRANSFER_IN" || t.category === null || t.category === "GENERAL_SERVICES";
}

export function effectiveCategory(t: Txn): string {
  if (t.categoryOverride) return t.categoryOverride;
  if (isP2P(t)) return "P2P";
  return t.category ?? "OTHER";
}

/** Does this transaction count toward spending totals? Refunds (negative) count and reduce the total. */
export function countsAsSpending(t: Txn): boolean {
  if (t.excluded) return false;
  return !NOT_SPENDING.has(effectiveCategory(t));
}

export function spend(txns: Txn[]): number {
  return round2(txns.filter(countsAsSpending).reduce((s, t) => s + t.amount, 0));
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function usd(n: number, opts: { cents?: boolean } = {}): string {
  const cents = opts.cents ?? Math.abs(n) < 100;
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}

export function displayName(t: Pick<Txn, "merchant" | "name">): string {
  return t.merchant || t.name;
}
