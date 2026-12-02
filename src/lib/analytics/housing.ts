import type { Txn } from "../types";
import { addDays, daysBetween, monthLabel } from "../dates";
import { isRoommateRent, round2 } from "../money";

/**
 * Rent and utilities: every payment to your landlord (by payee name), payments made another way
 * (typed in), and bills from your email. Shared bills count your share only.
 * A payment that matches a bill (its full amount or your share, allowing a card fee) pays it;
 * the portal's small fee goes with whatever it was charged with; the big monthly payment is rent.
 */

export type Bill = { id: number; name: string; amount: number; issuedOn: string; dueOn: string; split: number; autopay?: boolean };
export type Entry = { id: number; kind: string; name: string; amount: number; date: string };
export type HousingKind = "rent" | "utilities" | "other";
/** One payment: from the bank (txn) or typed in (entry). Negative amounts were paid back to you. */
/** label is what the tracker shows: your note or typed-in name, else "Rent", "Portal fee", "Utilities, <due> bill". */
export type HousingPayment = { key: string; date: string; name: string; label: string; amount: number; kind: HousingKind; bill?: Bill; entry?: Entry };
export type HousingMonth = { month: string; label: string; rent: number; utilities: number; other: number; total: number; payments: HousingPayment[] };
export type BillStatus = Bill & { paid: { date: string; amount: number } | null; share: number; daysLeft: number };

/** Rent portals; their charges and fees are always housing. */
const PORTALS = ["appfolio", "rentcafe", "bilt rent"];
// Metered utilities only: a flat internet fee is billed with rent, so a "rent, internet and fees" bill is rent.
const UTILITY_RE = /util|electric|water|sewer|trash|\bgas\b/i;
const isUtility = (name: string) => UTILITY_RE.test(name) && !/\brent\b/i.test(name);

/** Your landlord's payee words, from HOUSING_PAYEES (comma-separated). */
export function housingPayees(env = process.env.HOUSING_PAYEES) {
  return (env ?? "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
}

export function payeeMatcher(payees: string[]) {
  const esc = payees.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${esc.join("|")})`, "i");
  return (t: Pick<Txn, "merchant" | "name">) => re.test(`${t.merchant ?? ""} ${t.name}`);
}

const share = (b: Bill) => round2(b.amount / Math.max(1, b.split));
/** Within 2% under to 5% + $1 over (card fees). */
const near = (paid: number, owed: number) => paid >= owed * 0.98 && paid <= owed * 1.05 + 1;

/** A payment pays a bill when it's near the full amount or your share and lands near the bill's dates. */
function pays(p: { date: string; amount: number }, b: Bill) {
  return (near(p.amount, b.amount) || near(p.amount, share(b))) && p.date >= addDays(b.issuedOn, -10) && p.date <= addDays(b.dueOn, 60);
}

export function housing(txns: Txn[], bills: Bill[], today: string, payees = housingPayees(), entries: Entry[] = []) {
  const isPayee = payeeMatcher([...new Set([...payees, ...PORTALS])]);
  // Payments to the landlord, plus roommate Zelle/Venmo noted as rent or utilities (either direction).
  const fromBank = txns
    .filter((t) => !t.excluded && ((t.amount > 0 && isPayee(t)) || isRoommateRent(t)))
    .map((t) => ({ key: t.id, date: t.date, name: isRoommateRent(t) ? t.note! : (t.merchant ?? t.name), amount: t.amount, txn: t, entry: undefined as Entry | undefined }));
  const typedIn = entries.filter((e) => e.kind === "rent").map((e) => ({ key: `e${e.id}`, date: e.date, name: e.name, amount: e.amount, txn: undefined as Txn | undefined, entry: e }));
  const all = [...fromBank, ...typedIn].sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  const billFor = new Map<string, Bill>();
  const paidBy = new Map<number, { date: string; amount: number }>();
  for (const b of [...bills].sort((a, c) => a.dueOn.localeCompare(c.dueOn))) {
    const p = all.find((x) => x.amount > 0 && !billFor.has(x.key) && pays(x, b));
    if (p) {
      billFor.set(p.key, b);
      paidBy.set(b.id, { date: p.date, amount: p.amount });
    }
  }

  const utilityDays = new Set(all.filter((p) => isUtility(billFor.get(p.key)?.name ?? "")).map((p) => p.date));
  const noted = (p: (typeof all)[number]) => !!p.entry || (!!p.txn && isRoommateRent(p.txn));
  const kindOf = (p: (typeof all)[number]): HousingKind => {
    const bill = billFor.get(p.key);
    if (bill) return isUtility(bill.name) ? "utilities" : "rent";
    if (noted(p)) return isUtility(p.name) ? "utilities" : "rent";
    // The portal's own fee ($2.49) travels with the payment it was charged on.
    if (p.amount < 10 && /appfolio/i.test(p.name)) return utilityDays.has(p.date) ? "utilities" : "rent";
    return p.amount >= 300 ? "rent" : "other";
  };

  const byMonth = new Map<string, HousingMonth>();
  for (const p of all) {
    const key = p.date.slice(0, 7);
    const label = key.slice(0, 4) === today.slice(0, 4) ? monthLabel(`${key}-01`) : `${monthLabel(`${key}-01`)} ${key.slice(0, 4)}`;
    const m = byMonth.get(key) ?? { month: key, label, rent: 0, utilities: 0, other: 0, total: 0, payments: [] };
    const kind = kindOf(p);
    m[kind] = round2(m[kind] + p.amount);
    m.total = round2(m.total + p.amount);
    const bill = billFor.get(p.key);
    const shown = noted(p)
      ? p.name
      : kind === "utilities"
        ? bill
          ? `Utilities, ${bill.dueOn.slice(5).replace("-", "/")} bill`
          : "Utilities"
        : kind === "rent"
          ? p.amount < 10
            ? "Portal fee"
            : "Rent"
          : p.name;
    m.payments.push({ key: p.key, date: p.date, name: p.name, label: shown, amount: p.amount, kind, bill, entry: p.entry });
    byMonth.set(key, m);
  }
  const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));

  const statuses: BillStatus[] = [...bills]
    .sort((a, b) => b.dueOn.localeCompare(a.dueOn))
    .map((b) => ({ ...b, paid: paidBy.get(b.id) ?? null, share: share(b), daysLeft: daysBetween(today, b.dueOn) }));
  const unpaid = statuses.filter((b) => !b.paid);

  return {
    months,
    bills: statuses,
    unpaid,
    /** Your share of bills not paid yet. */
    owed: round2(unpaid.reduce((s, b) => s + b.share, 0)),
    paidTotal: round2(months.reduce((s, m) => s + m.total, 0)),
  };
}

export type Housing = ReturnType<typeof housing>;

/** The same tracker, cut to the months inside [from, to]. */
export function housingBetween(h: Housing, from: string, to: string) {
  const months = h.months.filter((m) => m.month >= from.slice(0, 7) && m.month <= to.slice(0, 7));
  return { ...h, months, paidTotal: round2(months.reduce((s, m) => s + m.total, 0)) };
}

/** Your lease's last day: LEASE_END if set, otherwise the July 31 that ends an August-to-July lease. */
export function leaseEnd(today: string, env = process.env.LEASE_END) {
  if (env && /^\d{4}-\d{2}-\d{2}$/.test(env)) return env;
  const y = Number(today.slice(0, 4));
  return `${Number(today.slice(5, 7)) >= 8 ? y + 1 : y}-07-31`;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/**
 * What the rest of the lease should cost you: the usual monthly rent payment (median of the last 3 months
 * with rent, so a one-time first month doesn't count), plus your share of utilities averaged over the months
 * they've been billed, for each month left, plus your share of bills already owed.
 */
export function leaseForecast(h: Housing, today: string, end = leaseEnd(today)) {
  const rentMonths = h.months.filter((m) => m.rent >= 300 && m.month < today.slice(0, 7)).slice(0, 3);
  const rentPerMonth = round2(median(rentMonths.map((m) => m.rent)));
  // Utilities: your share of every utility bill, spread over the months since the lease started (the first
  // month with rent), up to the month before the latest bill (bills arrive a month after the usage).
  const utilityBills = h.bills.filter((b) => isUtility(b.name));
  const start = [...h.months].reverse().find((m) => m.rent >= 300)?.month;
  const lastDue = utilityBills.map((b) => b.dueOn.slice(0, 7)).sort().at(-1);
  const monthsBilled = start && lastDue ? Math.max(1, monthsBetween(start, lastDue)) : 0;
  const utilitiesPerMonth = monthsBilled ? round2(utilityBills.reduce((s, b) => s + share(b), 0) / monthsBilled) : 0;
  // Months still to pay: from this month (or next, if this month's rent is in) to the lease's last month.
  const paidThisMonth = h.months.some((m) => m.month === today.slice(0, 7) && m.rent >= 300);
  const from = paidThisMonth ? nextMonth(today.slice(0, 7)) : today.slice(0, 7);
  const monthsLeft = Math.max(0, monthsBetween(from, end.slice(0, 7)) + 1);
  const owedNow = round2(h.unpaid.filter((b) => !b.autopay).reduce((s, b) => s + b.share, 0));
  const total = round2(monthsLeft * (rentPerMonth + utilitiesPerMonth) + owedNow);
  const paidSoFar = round2(h.months.filter((m) => start && m.month >= start).reduce((s, m) => s + m.total, 0));
  return { start, end, from, monthsLeft, rentPerMonth, utilitiesPerMonth, owedNow, total, paidSoFar, wholeLease: round2(paidSoFar + total) };
}

function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

function nextMonth(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
}
