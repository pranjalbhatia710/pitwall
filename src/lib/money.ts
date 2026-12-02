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
  // Rent itself is never counted, so what shows up here is phone, internet, power.
  RENT_AND_UTILITIES: "Bills & utilities",
  GOVERNMENT_AND_NON_PROFIT: "Gov & donations",
  BANK_FEES: "Bank fees",
  LOAN_PAYMENTS: "Loan payments",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  INCOME: "Income",
  P2P: "Venmo / Zelle",
  /** Paid for school but not to it (e.g. the required student health plan): counts with tuition, not spending. */
  SCHOOL: "School costs",
  /** A once-a-year bill (a yearly phone plan): spending, but kept apart from misc. */
  YEARLY: "Yearly bills",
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

let housingRe: RegExp | null = null;
function isHousingPayee(t: Pick<Txn, "merchant" | "name">) {
  const words = (process.env.HOUSING_PAYEES ?? "").split(",").map((w) => w.trim()).filter(Boolean);
  if (!words.length) return false;
  housingRe ??= new RegExp(`\\b(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "i");
  return housingRe.test(`${t.merchant ?? ""} ${t.name}`);
}

/** Your school's short name (SCHOOL_NAME), or "school" when it isn't set. */
export function schoolName(env = process.env.SCHOOL_NAME) {
  return env?.trim() || "school";
}

let schoolRe: { name: string; re: RegExp } | null = null;
/**
 * A charge paid to your school (tuition, fees, its dining and parking). Matched on the merchant when the bank
 * names one, so a cafe with the school in its address line doesn't count.
 */
export function isSchoolCharge(t: Pick<Txn, "merchant" | "name" | "categoryDetailed"> & { categoryOverride?: string | null }, name = schoolName()): boolean {
  if (t.categoryOverride === "SCHOOL") return true;
  if (t.categoryOverride) return false;
  if (t.categoryDetailed === "GENERAL_SERVICES_EDUCATION") return true;
  if (name === "school") return false;
  if (schoolRe?.name !== name) {
    schoolRe = { name, re: new RegExp(`\\b(${[name, "bursar"].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i") };
  }
  const re = schoolRe.re;
  return t.merchant ? re.test(t.merchant) || (/\b(universit|college|campus)/i.test(t.merchant) && re.test(t.name)) : re.test(t.name);
}

/** A Zelle/Venmo whose note says it was rent or utilities ("Paid Sam for utilities", "Sam paid back: rent"). */
export function isRoommateRent(t: Pick<Txn, "name" | "merchant" | "category" | "note">): boolean {
  return !!t.note && /\b(rent|utilit)/i.test(t.note) && isP2P(t);
}

/** Rent and tuition are paid from money set aside for them: bills, not spending. */
const FIXED_DETAILED = new Set(["RENT_AND_UTILITIES_RENT", "GENERAL_SERVICES_EDUCATION"]);
// Tuition, plus the fees rent-payment portals charge on top of rent.
const TUITION_RE = /\b(tuition|bursar|appfolio|rentcafe|rent cafe|bilt rent)\b/i;

export function isRentOrTuition(t: Pick<Txn, "name" | "merchant" | "categoryDetailed" | "categoryOverride">): boolean {
  if (t.categoryOverride) return false;
  return FIXED_DETAILED.has(t.categoryDetailed ?? "") || TUITION_RE.test(`${t.merchant ?? ""} ${t.name}`);
}

/**
 * Why a charge isn't counted as spent, in the words the app uses everywhere. null means it counts.
 * Refunds (negative amounts) count and reduce the total.
 */
export function whyNotCounted(t: Txn): string | null {
  if (t.excluded) return "you hid it";
  if (t.internal) return "your own transfer";
  // Anything paid to your landlord (HOUSING_PAYEES) is rent or utilities, whatever the bank calls it.
  if (!t.categoryOverride && t.amount > 0 && isHousingPayee(t)) return "rent";
  // A roommate Zelle/Venmo noted as rent or utilities is your share of rent, not spending.
  if (isRoommateRent(t)) return "rent";
  // Anything paid to your school is tracked on the Semester tab, not as spending.
  if (t.amount > 0 && isSchoolCharge(t)) return schoolName() === "school" ? "tuition" : `paid to ${schoolName()}`;
  if (isRentOrTuition(t)) {
    const isTuition = t.categoryDetailed === "GENERAL_SERVICES_EDUCATION" || /\b(tuition|bursar)\b/i.test(`${t.merchant ?? ""} ${t.name}`);
    return isTuition ? "tuition" : "rent";
  }
  const c = effectiveCategory(t);
  if (c === "TRANSFER_IN" || c === "TRANSFER_OUT") return "your own transfer";
  if (c === "LOAN_PAYMENTS") return /rent|apartment|apts|management|property/i.test(`${t.merchant ?? ""} ${t.name}`) ? "rent" : "card or loan payment";
  if (c === "INCOME") return t.amount < 0 ? "money in" : "income";
  return null;
}

export function countsAsSpending(t: Txn): boolean {
  return whyNotCounted(t) === null;
}

/** The one sentence that says what "spent" leaves out. Same words on every page and in the email. */
export function notCountedLine() {
  const school = schoolName();
  return `Not counted: rent, utilities, ${school === "school" ? "tuition" : school}, moves between your accounts.`;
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

const TRANSFER_WORDS = /\b(transfer|xfer|tfr|deposit from|withdrawal to|to savings|from savings|to checking|from checking)\b/i;

/**
 * Money moving between your own accounts isn't spending. Two signals:
 * 1. Matching pair: the same amount leaves one connected account and arrives in another within 4 days.
 * 2. A payment to yourself (OWNER_NAME), or a transfer that names one of your own banks.
 */
export function markRefunds(txns: Txn[]): Txn[] {
  // A refund is money back from the same place for the same amount, within 120 days of the purchase.
  const out = txns.map((t) => ({ ...t }));
  const used = new Set<string>();
  // Friends paying you back is not a refund (and "Zelle" is one name for many people), so P2P is skipped.
  const refunds = out.filter((t) => t.amount < 0 && !t.internal && !isP2P(t)).sort((a, b) => a.date.localeCompare(b.date));
  for (const r of refunds) {
    const name = displayName(r).toLowerCase();
    const match = out
      .filter((t) => !used.has(t.id) && t.amount > 0 && !isP2P(t) && Math.abs(t.amount + r.amount) < 0.01 && displayName(t).toLowerCase() === name && t.date <= r.date && daysApart(t.date, r.date) <= 120)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (match) {
      used.add(match.id);
      match.refunded = true;
      r.refunded = true;
    }
  }
  return out;
}

export function markInternalTransfers(txns: Txn[], opts: { ownerName?: string; ownBanks?: string[] } = {}): Txn[] {
  const out = txns.map((t) => ({ ...t, internal: false }));
  const owner = opts.ownerName?.trim().toLowerCase();
  const banks = (opts.ownBanks ?? []).map((b) => b.toLowerCase().replace(/\s*\(.*\)\s*/g, "").trim()).filter((b) => b.length >= 4);

  for (const t of out) {
    const text = `${t.merchant ?? ""} ${t.name}`.toLowerCase();
    if (owner && owner.length >= 5 && text.includes(owner)) t.internal = true;
    else if (TRANSFER_WORDS.test(text) && banks.some((b) => text.includes(b))) t.internal = true;
  }

  const byAmount = new Map<string, Txn[]>();
  for (const t of out) {
    if (t.internal || t.pending) continue;
    const k = Math.abs(t.amount).toFixed(2);
    if (!byAmount.has(k)) byAmount.set(k, []);
    byAmount.get(k)!.push(t);
  }
  for (const group of byAmount.values()) {
    const outs = group.filter((t) => t.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    const ins = group.filter((t) => t.amount < 0).sort((a, b) => a.date.localeCompare(b.date));
    for (const o of outs) {
      const cat = o.category ?? "";
      // Only plausible transfers: not card purchases at merchants.
      if (!(cat.startsWith("TRANSFER") || isP2P(o) || TRANSFER_WORDS.test(`${o.merchant ?? ""} ${o.name}`) || cat === "" || cat === "OTHER")) continue;
      const match = ins.find((i) => !i.internal && i.accountId !== o.accountId && Math.abs(daysApart(o.date, i.date)) <= 4);
      if (match) {
        o.internal = true;
        match.internal = true;
      }
    }
  }
  return out;
}

function daysApart(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
