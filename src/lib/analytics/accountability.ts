import type { Txn } from "../types";
import { addDays, daysBetween, startOfWeek } from "../dates";
import { countsAsSpending, effectiveCategory, round2, spend, usd } from "../money";
import { spendingTxns } from "./spending";

/**
 * The week line: one number to stay under each Mon–Sun week.
 * Your own aim if you set one (it carries forward), otherwise what comes in each week,
 * otherwise your usual week. Over the line means the difference came out of savings.
 */

export type Aim = { weekStart: string; category: string | null; amount: number; planIf: string | null; planThen: string | null };

export type WeekLine = {
  label: "This week" | "Last week";
  start: string;
  end: string;
  spent: number;
  line: number;
  kind: "aim" | "income" | "usual" | "none";
  over: number;
  /** Day of the week the numbers run to (1 = Monday … 7 = Sunday). */
  day: number;
  sentence: string;
  /** Short version for a tile: "about $275 comes in". */
  sub: string;
};

/** About what comes in each week: income over the last 8 weeks, divided by 8, rounded to $5. */
export function weeklyIncome(txns: Txn[], today: string) {
  const since = addDays(today, -56);
  const total = -txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && t.date > since && t.date <= today).reduce((s, t) => s + t.amount, 0);
  return Math.round(total / 8 / 5) * 5;
}

/** Median of your last 8 full Mon–Sun weeks, rounded to $5. */
export function usualWeek(txns: Txn[], today: string) {
  const thisWeek = startOfWeek(today);
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const s = addDays(thisWeek, -7 * (i + 1));
    return spend(spendingTxns(txns, s, addDays(s, 6)));
  }).filter((w) => w > 0);
  if (!weeks.length) return 0;
  const sorted = [...weeks].sort((a, b) => a - b);
  const m = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return Math.max(5, Math.round(round2(m) / 5) * 5);
}

/** On Home and in the email a Monday reports last week (this week has barely started); Spending always shows the current week. */
export function weekLine(txns: Txn[], today: string, aim: Aim | null, mode: "home" | "current" = "current"): WeekLine {
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const last = mode === "home" && monday;
  const start = last ? addDays(startOfWeek(today), -7) : startOfWeek(today);
  const end = last ? addDays(start, 6) : today;
  const label = last ? "Last week" : "This week";
  const spent = spend(spendingTxns(txns, start, end));
  const income = weeklyIncome(txns, today);
  const usual = usualWeek(txns, today);
  const kind: WeekLine["kind"] = aim ? "aim" : income > 0 ? "income" : usual > 0 ? "usual" : "none";
  const line = kind === "aim" ? aim!.amount : kind === "income" ? income : kind === "usual" ? usual : 0;
  const over = round2(Math.max(0, spent - line));
  const $ = (n: number) => usd(n, { cents: false });
  const sentence =
    kind === "aim"
      ? over > 0
        ? `${label}: ${$(spent)}, ${$(over)} past your ${$(line)} aim. That's from savings.`
        : `${label}: ${$(spent)} of your ${$(line)} aim.`
      : kind === "income"
        ? over > 0
          ? `${label}: ${$(spent)}. That's ${$(over)} more than comes in, so it's from savings.`
          : `${label}: ${$(spent)}. About ${$(line)} comes in a week.`
        : kind === "usual"
          ? `${label}: ${$(spent)}, usually about ${$(line)}.`
          : `${label}: ${$(spent)}.`;
  const sub = kind === "aim" ? `of your ${$(line)} aim` : kind === "income" ? `about ${$(line)} comes in` : kind === "usual" ? `usually about ${$(line)}` : "";
  return { label, start, end, spent, line, kind, over, day: Math.min(7, daysBetween(start, end) + 1), sentence, sub };
}

/** The aim carries forward: the latest one set, until you change it. */
export function currentAim(aims: Aim[], today: string): Aim | null {
  const thisWeek = startOfWeek(today);
  return [...aims].filter((a) => a.weekStart <= thisWeek).sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0] ?? null;
}

/** New charges you haven't looked at: only ones that count as spending, from the last 2 weeks. */
export function toReview(txns: Txn[], today: string) {
  return txns.filter((t) => !t.reviewed && countsAsSpending(t) && t.amount !== 0 && t.date >= addDays(today, -14)).sort((a, b) => b.date.localeCompare(a.date));
}
