import type { Txn } from "../types";
import { addDays, daysBetween, monthLabel } from "../dates";
import { round2 } from "../money";

/**
 * Rent and utilities: every payment to your landlord (by payee name), plus bills from your email.
 * A bank payment that matches a bill's amount (allowing a card fee) pays that bill and counts as utilities;
 * the portal's small fee goes with whatever it was charged with; the big monthly payment is rent.
 */

export type Bill = { id: number; name: string; amount: number; issuedOn: string; dueOn: string; split: number };
export type HousingKind = "rent" | "utilities" | "other";
export type HousingPayment = { txn: Txn; kind: HousingKind; bill?: Bill };
export type HousingMonth = { month: string; label: string; rent: number; utilities: number; other: number; total: number; payments: HousingPayment[] };
export type BillStatus = Bill & { paid: Txn | null; share: number; daysLeft: number };

/** Rent portals; their charges and fees are always housing. */
const PORTALS = ["appfolio", "rentcafe", "bilt rent"];

/** Your landlord's payee words, from HOUSING_PAYEES (comma-separated). */
export function housingPayees(env = process.env.HOUSING_PAYEES) {
  return (env ?? "").split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
}

export function payeeMatcher(payees: string[]) {
  const esc = payees.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`\\b(${esc.join("|")})`, "i");
  return (t: Pick<Txn, "merchant" | "name">) => re.test(`${t.merchant ?? ""} ${t.name}`);
}

/** A payment pays a bill when it's within 2% under to 5% + $1 over (card fees) and lands near the bill's dates. */
function pays(t: Txn, b: Bill) {
  return t.amount >= b.amount * 0.98 && t.amount <= b.amount * 1.05 + 1 && t.date >= addDays(b.issuedOn, -3) && t.date <= addDays(b.dueOn, 60);
}

export function housing(txns: Txn[], bills: Bill[], today: string, payees = housingPayees()) {
  const isPayee = payeeMatcher([...new Set([...payees, ...PORTALS])]);
  const payments = txns.filter((t) => t.amount > 0 && !t.excluded && isPayee(t)).sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  const billFor = new Map<string, Bill>();
  const paidBy = new Map<number, Txn>();
  for (const b of [...bills].sort((a, c) => a.issuedOn.localeCompare(c.issuedOn))) {
    const t = payments.find((p) => !billFor.has(p.id) && pays(p, b));
    if (t) {
      billFor.set(t.id, b);
      paidBy.set(b.id, t);
    }
  }

  const utilityDays = new Set(payments.filter((p) => billFor.has(p.id)).map((p) => p.date));
  const kindOf = (t: Txn): HousingKind => {
    if (billFor.has(t.id)) return "utilities";
    // The portal's own fee ($2.49) travels with the payment it was charged on.
    if (t.amount < 10 && /appfolio/i.test(`${t.merchant ?? ""} ${t.name}`)) return utilityDays.has(t.date) ? "utilities" : "rent";
    return t.amount >= 300 ? "rent" : "other";
  };

  const byMonth = new Map<string, HousingMonth>();
  for (const t of payments) {
    const key = t.date.slice(0, 7);
    const label = key.slice(0, 4) === today.slice(0, 4) ? monthLabel(`${key}-01`) : `${monthLabel(`${key}-01`)} ${key.slice(0, 4)}`;
    const m = byMonth.get(key) ?? { month: key, label, rent: 0, utilities: 0, other: 0, total: 0, payments: [] };
    const kind = kindOf(t);
    m[kind] = round2(m[kind] + t.amount);
    m.total = round2(m.total + t.amount);
    m.payments.push({ txn: t, kind, bill: billFor.get(t.id) });
    byMonth.set(key, m);
  }
  const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));

  const statuses: BillStatus[] = [...bills]
    .sort((a, b) => b.dueOn.localeCompare(a.dueOn))
    .map((b) => ({ ...b, paid: paidBy.get(b.id) ?? null, share: round2(b.amount / Math.max(1, b.split)), daysLeft: daysBetween(today, b.dueOn) }));

  return {
    months,
    bills: statuses,
    unpaid: statuses.filter((b) => !b.paid),
    paidTotal: round2(months.reduce((s, m) => s + m.total, 0)),
  };
}
