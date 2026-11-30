import type { Txn } from "../types";
import { addDays, daysBetween, startOfWeek } from "../dates";
import { effectiveCategory, round2, spend } from "../money";
import { spendingTxns } from "./spending";

/**
 * Two small accountability tools, both forgiving by design (docs/why.md):
 * - week dots: how many of the last 7 days were at or under your usual. Never "streak lost".
 * - this week's aim: one self-set limit plus an optional if-then plan.
 */

export type DayMark = { date: string; total: number; under: boolean };

/** Same "about your usual" band as the Home sentence: at or under usual × 1.25 counts. */
export function weekDots(days: { date: string; total: number }[], usual: number): DayMark[] {
  if (usual <= 0) return [];
  return days.map((d) => ({ date: d.date, total: d.total, under: d.total <= usual * 1.25 }));
}

/** Consecutive days under, ending with the last mark (yesterday). */
export function runLength(marks: DayMark[]): number {
  let n = 0;
  for (let i = marks.length - 1; i >= 0 && marks[i].under; i--) n++;
  return n;
}

export type Aim = { weekStart: string; category: string | null; amount: number; planIf: string | null; planThen: string | null };
export type AimStatus = { aim: Aim; spent: number; pct: number; dayOfWeek: number; state: "on" | "ahead" | "past" };

function scoped(txns: Txn[], category: string | null) {
  return category ? txns.filter((t) => effectiveCategory(t) === category) : txns;
}

/** dayOfWeek: 1 on Monday … 7 on Sunday (or 7 for a finished week). */
export function aimStatus(txns: Txn[], aim: Aim, today: string): AimStatus {
  const weekEnd = addDays(aim.weekStart, 6);
  const end = today < weekEnd ? today : weekEnd;
  const spent = spend(scoped(spendingTxns(txns, aim.weekStart, end), aim.category));
  const dayOfWeek = Math.min(7, daysBetween(aim.weekStart, end) + 1);
  // A cushion of 15% of the whole aim, so one lunch on Monday isn't "ahead of pace".
  const expected = (aim.amount * dayOfWeek) / 7;
  const state = spent > aim.amount ? "past" : spent > expected + aim.amount * 0.15 ? "ahead" : "on";
  return { aim, spent, pct: aim.amount > 0 ? Math.min(1, spent / aim.amount) : 0, dayOfWeek, state };
}

/** A starting point: the median of your last 8 full Mon–Sun weeks, rounded to $5. */
export function suggestAim(txns: Txn[], today: string, category: string | null): number {
  const thisWeek = startOfWeek(today);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const s = addDays(thisWeek, -7 * (i + 1));
    return spend(scoped(spendingTxns(txns, s, addDays(s, 6)), category));
  }).filter((w) => w > 0);
  if (!weeks.length) return 0;
  const sorted = [...weeks].sort((a, b) => a - b);
  const m = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return Math.max(5, Math.round(round2(m) / 5) * 5);
}
