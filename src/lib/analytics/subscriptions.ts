import type { SubscriptionOverride, Txn } from "../types";
import { addDays, addMonths, daysBetween } from "../dates";
import { countsAsSpending, displayName, effectiveCategory, round2 } from "../money";

export type Cadence = "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";

const CADENCES: { cadence: Cadence; min: number; max: number; days: number }[] = [
  { cadence: "weekly", min: 5, max: 9, days: 7 },
  { cadence: "biweekly", min: 12, max: 17, days: 14 },
  { cadence: "monthly", min: 26, max: 35, days: 30.44 },
  { cadence: "quarterly", min: 80, max: 100, days: 91.3 },
  { cadence: "yearly", min: 340, max: 390, days: 365.25 },
];

export type Subscription = {
  key: string;
  name: string;
  category: string;
  cadence: Cadence;
  charges: number;
  lastAmount: number;
  typicalAmount: number;
  lastDate: string;
  nextDate: string;
  monthlyCost: number;
  yearlyCost: number;
  active: boolean;
  priceChange: { from: number; to: number; date: string } | null;
  status: "auto" | "confirmed" | "cancelled";
  /** Charged again after you marked it cancelled. */
  chargedAfterCancel: boolean;
  logoUrl: string | null;
};

const NOISE = new Set([
  "pos", "debit", "credit", "purchase", "recurring", "payment", "card", "www", "com", "inc", "llc", "co",
  "the", "online", "ach", "web", "id", "ppd", "pmnt", "bill", "autopay", "sq", "tst",
]);

/** Turn "NETFLIX.COM 866-579 CA" and "Netflix" into the same key. */
export function merchantKey(t: Pick<Txn, "merchant" | "name">): string {
  const raw = (t.merchant || t.name).toLowerCase();
  const words = raw
    .replace(/[^a-z ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOISE.has(w));
  return words.slice(0, 3).join(" ") || raw.trim();
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function classify(intervals: number[]) {
  const med = median(intervals);
  const band = CADENCES.find((c) => med >= c.min && med <= c.max);
  if (!band) return null;
  const inBand = intervals.filter((i) => i >= band.min && i <= band.max).length;
  // Allow one skipped/late month in longer histories.
  if (inBand / intervals.length < 0.6) return null;
  return band;
}

export function detectSubscriptions(
  txns: Txn[],
  today: string,
  overrides: SubscriptionOverride[] = [],
): Subscription[] {
  const overrideMap = new Map(overrides.map((o) => [o.merchantKey, o.status]));
  const groups = new Map<string, Txn[]>();

  for (const t of txns) {
    if (t.excluded || t.pending || t.amount <= 0) continue;
    if (!countsAsSpending(t) || effectiveCategory(t) === "P2P") continue;
    const key = merchantKey(t);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }

  const out: Subscription[] = [];
  for (const [key, list] of groups) {
    const override = overrideMap.get(key);
    if (override === "ignored") continue;

    // One charge per day max (split shipments etc. are not subscriptions).
    const byDay = new Map<string, Txn>();
    for (const t of list.sort((a, b) => a.date.localeCompare(b.date))) {
      if (!byDay.has(t.date)) byDay.set(t.date, t);
    }
    const charges = [...byDay.values()];
    if (charges.length < 2) continue;

    const amounts = charges.map((c) => c.amount);
    const typical = median(amounts);
    const consistent = amounts.filter((a) => Math.abs(a - typical) / typical <= 0.25).length / amounts.length;
    if (consistent < 0.7) continue;

    const intervals = charges.slice(1).map((c, i) => daysBetween(charges[i].date, c.date));
    const band = classify(intervals);
    if (!band) continue;

    const category = effectiveCategory(charges[charges.length - 1]);
    // Two charges is thin evidence: require near-identical amounts and skip restaurants/groceries.
    if (charges.length === 2) {
      const nearlySame = Math.abs(amounts[0] - amounts[1]) / Math.max(amounts[0], amounts[1]) <= 0.02;
      if (!nearlySame || category === "FOOD_AND_DRINK" || amounts[1] < 1) continue;
      if (band.cadence === "weekly" || band.cadence === "biweekly") continue;
    }
    if (charges.length < 4 && (band.cadence === "weekly" || band.cadence === "biweekly") && category === "FOOD_AND_DRINK") {
      continue;
    }

    const last = charges[charges.length - 1];
    const prev = charges[charges.length - 2];
    const nextDate =
      band.cadence === "monthly"
        ? addMonths(last.date, 1)
        : band.cadence === "quarterly"
          ? addMonths(last.date, 3)
          : band.cadence === "yearly"
            ? addMonths(last.date, 12)
            : addDays(last.date, band.days);

    const sinceLast = daysBetween(last.date, today);
    const active = sinceLast <= band.days * 1.5 + 3;
    if (!active && override !== "confirmed" && override !== "cancelled") continue;

    const recent = charges.slice(-3).map((c) => c.amount);
    const increased = last.amount > prev.amount * 1.03 && last.amount - prev.amount >= 0.5;
    // After a price rise, the new price is what you'll keep paying.
    const recentTypical = increased ? last.amount : median(recent);
    const monthlyCost = round2(recentTypical * (30.44 / band.days));

    out.push({
      key,
      name: displayName(last),
      category,
      cadence: band.cadence,
      charges: charges.length,
      lastAmount: last.amount,
      typicalAmount: round2(typical),
      lastDate: last.date,
      nextDate,
      monthlyCost,
      yearlyCost: round2(monthlyCost * 12),
      active,
      priceChange: increased ? { from: prev.amount, to: last.amount, date: last.date } : null,
      status: override === "confirmed" ? "confirmed" : override === "cancelled" ? "cancelled" : "auto",
      chargedAfterCancel: false,
      logoUrl: last.logoUrl,
    });
  }

  return out.sort((a, b) => b.monthlyCost - a.monthlyCost);
}

/** Mark subscriptions that were cancelled but charged again after the cancel date. */
export function flagChargedAfterCancel(subs: Subscription[], cancelledAt: Map<string, string>): Subscription[] {
  return subs.map((s) => {
    const at = cancelledAt.get(s.key);
    return at && s.status === "cancelled" && s.lastDate > at ? { ...s, chargedAfterCancel: true } : s;
  });
}

export function upcomingRenewals(subs: Subscription[], today: string, withinDays = 3): Subscription[] {
  const until = addDays(today, withinDays);
  return subs
    .filter((s) => s.active && s.status !== "cancelled" && s.nextDate >= today && s.nextDate <= until)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}
