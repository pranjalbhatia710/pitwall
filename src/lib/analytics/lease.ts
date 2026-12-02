import { round2 } from "../money";
import { leaseForecast, type Housing } from "./housing";

/**
 * The whole-lease breakdown for the sticky note: your share of every line in the lease, plus utilities
 * (billed so far, then the forecast rate for the months left). Terms come from LEASE_TERMS (JSON) so
 * nothing about your lease lives in the code:
 * {"rent":1500,"internet":60,"split":2,"months":12,"monthly":[["Damage waiver",15]],
 *  "oneTime":[["Reconditioning fee",600,2],["Admin fee",250,1]],"autopayFee":2.5,"autopayCount":11}
 * monthly items are per person; oneTime items are [name, amount, how many people split it].
 */
export type LeaseTerms = {
  rent: number;
  internet?: number;
  split: number;
  months: number;
  monthly?: [string, number][];
  oneTime?: [string, number, number][];
  autopayFee?: number;
  autopayCount?: number;
};

export type LeaseRow = { label: string; how: string; amount: number; estimate?: boolean };

export function leaseTerms(env = process.env.LEASE_TERMS): LeaseTerms | null {
  if (!env) return null;
  try {
    const t = JSON.parse(env) as LeaseTerms;
    return Number.isFinite(t.rent) && t.split >= 1 && t.months >= 1 ? t : null;
  } catch {
    return null;
  }
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function leaseBreakdown(t: LeaseTerms, h: Housing, today: string) {
  const rows: LeaseRow[] = [];
  const per = (x: number) => (t.split > 1 ? `${money(x)} ÷ ${t.split} × ${t.months}` : `${money(x)} × ${t.months}`);
  rows.push({ label: "Rent", how: per(t.rent), amount: round2((t.rent / t.split) * t.months) });
  if (t.internet) rows.push({ label: "Internet", how: per(t.internet), amount: round2((t.internet / t.split) * t.months) });
  for (const [label, amount] of t.monthly ?? []) rows.push({ label, how: `${money(amount)} × ${t.months}`, amount: round2(amount * t.months) });
  for (const [label, amount, split] of t.oneTime ?? [])
    rows.push({ label: `${label} (one time)`, how: split > 1 ? `${money(amount)} ÷ ${split}` : money(amount), amount: round2(amount / Math.max(1, split)) });
  if (t.autopayFee && t.autopayCount) rows.push({ label: "Autopay fees", how: `${money(t.autopayFee)} × ${t.autopayCount}`, amount: round2(t.autopayFee * t.autopayCount) });

  const f = leaseForecast(h, today);
  const billed = round2(h.bills.filter((b) => /util|electric|water|sewer|trash|\bgas\b/i.test(b.name) && !/\brent\b/i.test(b.name)).reduce((s, b) => s + b.share, 0));
  const ahead = round2(f.utilitiesPerMonth * f.monthsLeft);
  if (billed || ahead)
    rows.push({
      label: "Utilities",
      how: `${money(Math.round(billed))} billed so far + about ${money(Math.round(f.utilitiesPerMonth))} × ${f.monthsLeft}`,
      amount: round2(billed + ahead),
      estimate: true,
    });
  const total = round2(rows.reduce((s, r) => s + r.amount, 0));
  return { rows, total, perMonth: round2(total / t.months), estimate: rows.some((r) => r.estimate) };
}
