import type { Txn } from "../types";
import { addDays, startOfWeek } from "../dates";
import { countsAsSpending, effectiveCategory, round2 } from "../money";
import { group, itemName, type Term } from "./semester";

/**
 * Food for a term: every food charge that counts as spending (dining dollars count under the school instead),
 * with friends' paybacks for food taken off. Week by week (Mon–Sun) and place by place.
 */
export function food(txns: Txn[], t: Term, today: string) {
  const end = today < t.end ? today : t.end;
  const list = txns.filter((x) => x.date >= t.start && x.date <= end && countsAsSpending(x) && effectiveCategory(x) === "FOOD_AND_DRINK");
  // A payback noted "Sam paid back: Sam's Club" counts against the place it paid for.
  const place = (x: Txn) => x.note?.match(/paid back:\s*(.+)$/i)?.[1]?.trim() ?? itemName(x);
  const raw = list.map((x) => ({ key: x.id, date: x.date, name: place(x), amount: x.amount }));
  // A payback lands in the week of the purchase it paid back (the latest one at that place in the 30 days before),
  // so a big shared shop doesn't show as one huge week and one negative week.
  const items = raw.map((i) => {
    if (i.amount >= 0) return i;
    const bought = raw
      .filter((p) => p.amount > 0 && p.name.toLowerCase() === i.name.toLowerCase() && p.date <= i.date && p.date >= addDays(i.date, -30))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    return bought ? { ...i, date: bought.date } : i;
  });
  const total = round2(items.reduce((s, i) => s + i.amount, 0));

  const weeks: { start: string; total: number; current: boolean }[] = [];
  for (let w = startOfWeek(t.start); w <= end; w = addDays(w, 7)) {
    const we = addDays(w, 6);
    weeks.push({ start: w, total: round2(items.filter((i) => i.date >= w && i.date <= we).reduce((s, i) => s + i.amount, 0)), current: today >= w && today <= we });
  }
  // Average over full weeks so far (not counting this week until it's done).
  const done = weeks.filter((w) => !w.current);
  const perWeek = done.length ? round2(done.reduce((s, w) => s + w.total, 0) / done.length) : total;
  return { total, perWeek, weeks: weeks.reverse(), places: group(items) };
}
