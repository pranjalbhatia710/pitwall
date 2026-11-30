import type { Txn } from "../types";
import { addDays, dayOfMonth, daysInMonth, inRange, startOfMonth } from "../dates";
import { countsAsSpending, effectiveCategory, round2, spend } from "../money";

export function spendingTxns(txns: Txn[], start: string, end: string): Txn[] {
  return txns.filter((t) => inRange(t.date, start, end) && countsAsSpending(t));
}

export function byCategory(txns: Txn[]): { category: string; total: number; count: number }[] {
  const map = new Map<string, { total: number; count: number }>();
  for (const t of txns) {
    if (!countsAsSpending(t)) continue;
    const c = effectiveCategory(t);
    const cur = map.get(c) ?? { total: 0, count: 0 };
    cur.total += t.amount;
    cur.count += 1;
    map.set(c, cur);
  }
  return [...map.entries()]
    .map(([category, v]) => ({ category, total: round2(v.total), count: v.count }))
    .filter((r) => r.total > 0.004)
    .sort((a, b) => b.total - a.total);
}

/** Spend per day (inclusive range), zero-filled. */
export function dailySeries(txns: Txn[], start: string, end: string): { date: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const t of spendingTxns(txns, start, end)) totals.set(t.date, (totals.get(t.date) ?? 0) + t.amount);
  const out: { date: string; total: number }[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push({ date: d, total: round2(totals.get(d) ?? 0) });
  return out;
}

export function monthToDate(txns: Txn[], today: string) {
  const start = startOfMonth(today);
  const spent = spend(spendingTxns(txns, start, today));
  const day = dayOfMonth(today);
  const projected = round2((spent / day) * daysInMonth(today));
  // Same point last month, for "are you ahead or behind" framing.
  const lastMonthStart = startOfMonth(addDays(start, -1));
  const lastMonthSamePoint = addDays(lastMonthStart, Math.min(day, daysInMonth(lastMonthStart)) - 1);
  const lastMonthSoFar = spend(spendingTxns(txns, lastMonthStart, lastMonthSamePoint));
  const lastMonthTotal = spend(spendingTxns(txns, lastMonthStart, addDays(start, -1)));
  return { start, spent, projected, lastMonthSoFar, lastMonthTotal };
}

