import type { Trip, TripCost, Txn } from "../types";
import { countsAsSpending, effectiveCategory, label, round2 } from "../money";
import type { Entry, Housing } from "./housing";
import { group, itemName, paidToSchool, type Line } from "./semester";

/**
 * Everything that went out in a date range, in the three buckets used everywhere:
 * your school, rent and utilities, and everything else (travel, food, misc like Amazon and Zelles).
 * "Everything else" is exactly what the app calls spending, so it matches the Spending title.
 */
export type Outflow = {
  total: number;
  school: number;
  rent: number;
  other: number;
  travel: number;
  food: number;
  /** Once-a-year bills, kept out of misc. */
  yearly: number;
  misc: number;
  /** What's in misc: one line per category (biggest first), each opening to the places behind it. */
  miscByCategory: { category: string; total: number; places: Line[] }[];
};

const TRAVEL = new Set(["TRAVEL", "TRANSPORTATION"]);

export function outflow(
  x: { txns: Txn[]; housing: Housing; entries?: Entry[]; tripCosts?: TripCost[]; trips?: Trip[] },
  from: string,
  to: string,
): Outflow {
  const inRange = (d: string) => d >= from && d <= to;
  const school = paidToSchool(x.txns, x.entries ?? [], { key: "range", label: "", start: from, end: to }).total;
  const rent = round2(x.housing.months.flatMap((m) => m.payments).filter((p) => inRange(p.date)).reduce((s, p) => s + p.amount, 0));
  const counted = x.txns.filter((t) => inRange(t.date) && countsAsSpending(t));
  const sumOf = (ts: Txn[]) => round2(ts.reduce((s, t) => s + t.amount, 0));
  // Travel paid another way (trip costs, typed-in travel) only when the caller passes them (the Semester tab does).
  const travelElsewhere = round2(
    (x.tripCosts ?? []).filter((c) => inRange(c.date)).reduce((s, c) => s + c.amount, 0) +
      (x.entries ?? []).filter((e) => e.kind === "travel" && inRange(e.date)).reduce((s, e) => s + e.amount, 0),
  );
  const travel = round2(sumOf(counted.filter((t) => TRAVEL.has(effectiveCategory(t)))) + travelElsewhere);
  const food = sumOf(counted.filter((t) => effectiveCategory(t) === "FOOD_AND_DRINK"));
  const yearly = sumOf(counted.filter((t) => effectiveCategory(t) === "YEARLY"));
  const miscTxns = counted.filter((t) => !TRAVEL.has(effectiveCategory(t)) && !["FOOD_AND_DRINK", "YEARLY"].includes(effectiveCategory(t)));
  const misc = sumOf(miscTxns);
  const cats = new Map<string, Txn[]>();
  for (const t of miscTxns) cats.set(label(effectiveCategory(t)), [...(cats.get(label(effectiveCategory(t))) ?? []), t]);
  const miscByCategory = [...cats.entries()]
    .map(([category, ts]) => ({ category, total: sumOf(ts), places: group(ts.map((t) => ({ key: t.id, date: t.date, name: itemName(t), amount: t.amount }))) }))
    .filter((c) => Math.abs(c.total) >= 0.01)
    .sort((a, b) => b.total - a.total);
  const other = round2(travel + food + yearly + misc);
  return { total: round2(school + rent + other), school, rent, other, travel, food, yearly, misc, miscByCategory };
}
