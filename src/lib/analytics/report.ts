import type { Txn } from "../types";
import { addDays, dayOfMonth, daysBetween, daysInMonth, inRange, prettyDate, startOfMonth } from "../dates";
import { countsAsSpending, displayName, effectiveCategory, label, round2, usd } from "../money";

export type Insight = { stat: string; text: string; href?: { cat?: string; q?: string } };

export type PeriodKey = "month" | "last" | "90";

export type Range = { key: PeriodKey; start: string; end: string; prevStart: string; prevEnd: string; label: string; prevLabel: string };

export function periodRange(key: PeriodKey, today: string): Range {
  if (key === "last") {
    const end = addDays(startOfMonth(today), -1);
    const start = startOfMonth(end);
    const prevEnd = addDays(start, -1);
    return { key, start, end, prevStart: startOfMonth(prevEnd), prevEnd, label: "last month", prevLabel: "the month before" };
  }
  if (key === "90") {
    const start = addDays(today, -89);
    return { key, start, end: today, prevStart: addDays(start, -90), prevEnd: addDays(start, -1), label: "in the last 90 days", prevLabel: "the 90 days before" };
  }
  const start = startOfMonth(today);
  const prevStart = startOfMonth(addDays(start, -1));
  const prevEnd = addDays(prevStart, Math.min(dayOfMonth(today), daysInMonth(prevStart)) - 1);
  return { key: "month", start, end: today, prevStart, prevEnd, label: "this month", prevLabel: "last month at this point" };
}

const EATING_OUT = new Set([
  "FOOD_AND_DRINK_RESTAURANT",
  "FOOD_AND_DRINK_FAST_FOOD",
  "FOOD_AND_DRINK_COFFEE",
  "FOOD_AND_DRINK_VENDING_MACHINES",
  "FOOD_AND_DRINK_OTHER_FOOD_AND_DRINK",
]);
const DELIVERY_RE = /doordash|uber ?eats|grubhub|postmates|seamless/i;

function isEatingOut(t: Txn) {
  if (effectiveCategory(t) !== "FOOD_AND_DRINK") return false;
  return EATING_OUT.has(t.categoryDetailed ?? "") || DELIVERY_RE.test(`${t.merchant ?? ""} ${t.name}`);
}
function isGroceries(t: Txn) {
  return effectiveCategory(t) === "FOOD_AND_DRINK" && t.categoryDetailed === "FOOD_AND_DRINK_GROCERIES";
}

const sum = (xs: Txn[]) => round2(xs.reduce((s, t) => s + t.amount, 0));

export type Report = {
  range: Range;
  total: number;
  prevTotal: number;
  count: number;
  categories: { category: string; total: number; prev: number; count: number }[];
  merchants: { name: string; total: number; count: number }[];
  insights: Insight[];
};

export function buildReport(txns: Txn[], range: Range): Report {
  const cur = txns.filter((t) => countsAsSpending(t) && inRange(t.date, range.start, range.end));
  const prev = txns.filter((t) => countsAsSpending(t) && inRange(t.date, range.prevStart, range.prevEnd));
  const total = sum(cur);
  const prevTotal = sum(prev);

  const catMap = new Map<string, { total: number; prev: number; count: number }>();
  for (const t of cur) {
    const c = catMap.get(effectiveCategory(t)) ?? { total: 0, prev: 0, count: 0 };
    c.total += t.amount;
    c.count += 1;
    catMap.set(effectiveCategory(t), c);
  }
  for (const t of prev) {
    const c = catMap.get(effectiveCategory(t)) ?? { total: 0, prev: 0, count: 0 };
    c.prev += t.amount;
    catMap.set(effectiveCategory(t), c);
  }
  const categories = [...catMap.entries()]
    .map(([category, v]) => ({ category, total: round2(v.total), prev: round2(v.prev), count: v.count }))
    .filter((c) => c.total > 0.004 || c.prev > 0.004)
    .sort((a, b) => b.total - a.total);

  const merchMap = new Map<string, { total: number; count: number }>();
  // Net of refunds: a flight bought and refunded isn't a top place.
  for (const t of cur) {
    const m = merchMap.get(displayName(t)) ?? { total: 0, count: 0 };
    m.total += t.amount;
    if (t.amount > 0 && !t.refunded) m.count += 1;
    merchMap.set(displayName(t), m);
  }
  const merchants = [...merchMap.entries()]
    .map(([name, v]) => ({ name, total: round2(v.total), count: v.count }))
    .filter((m) => m.total > 0.004 && m.count > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  // ---- insights, most specific to you first ----
  const insights: Insight[] = [];
  const days = daysBetween(range.start, range.end) + 1;

  // 1. What you kept from what came in.
  const income = -sum(txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && inRange(t.date, range.start, range.end)));
  if (income > 0) {
    const kept = income - total;
    insights.push({
      stat: kept >= 0 ? `${Math.round((kept / income) * 100)}% kept` : `${usd(-kept, { cents: false })} over`,
      text:
        kept >= 0
          ? `of your paychecks (${usd(income, { cents: false })} in, ${usd(total, { cents: false })} spent).`
          : `spent beyond your paychecks: ${usd(income, { cents: false })} in, ${usd(total, { cents: false })} out. Savings covered the rest.`,
    });
  }

  // 2. Payday effect over the last 90 days.
  const winStart = addDays(range.end, -89);
  const paydays = [...new Set(txns.filter((t) => effectiveCategory(t) === "INCOME" && t.amount <= -200 && inRange(t.date, winStart, range.end)).map((t) => t.date))];
  if (paydays.length >= 2) {
    const afterPay = new Set(paydays.flatMap((d) => [d, addDays(d, 1), addDays(d, 2)]));
    const daily = new Map<string, number>();
    for (const t of txns) if (countsAsSpending(t) && inRange(t.date, winStart, range.end)) daily.set(t.date, (daily.get(t.date) ?? 0) + t.amount);
    let aSum = 0, aN = 0, oSum = 0, oN = 0;
    for (let d = winStart; d <= range.end; d = addDays(d, 1)) {
      const v = daily.get(d) ?? 0;
      if (afterPay.has(d)) { aSum += v; aN++; } else { oSum += v; oN++; }
    }
    const a = aN ? aSum / aN : 0, o = oN ? oSum / oN : 0;
    if (o > 0 && a / o >= 1.5 && a - o >= 10) {
      insights.push({ stat: `${(a / o).toFixed(1)}×`, text: `more spent per day in the 3 days after a paycheck (${usd(a)} vs ${usd(o)} on other days).` });
    }
  }

  // 3. Your most repeated habit, priced per year.
  const HABIT_CATS = new Set(["FOOD_AND_DRINK", "ENTERTAINMENT", "GENERAL_MERCHANDISE", "TRANSPORTATION", "PERSONAL_CARE"]);
  const habit = [...merchMap.entries()]
    .filter(([name]) => cur.some((t) => displayName(t) === name && HABIT_CATS.has(effectiveCategory(t))))
    .sort((x, y) => y[1].count - x[1].count || y[1].total - x[1].total)[0];
  if (habit && habit[1].count >= 4) {
    const yearly = (habit[1].total / days) * 365;
    insights.push({
      stat: `${usd(yearly, { cents: false })}/yr`,
      text: `${habit[0]}: ${habit[1].count} times ${range.label} (${usd(habit[1].total)}). That's the yearly cost at this pace.`,
      href: { q: habit[0] },
    });
  }

  // 4. Eating out vs groceries.
  const out = cur.filter(isEatingOut);
  const groceries = sum(cur.filter(isGroceries));
  if (out.length >= 3) {
    const spent = sum(out);
    insights.push({
      stat: `${out.length} meals out`,
      text: `${usd(spent)} total, about ${usd(spent / out.length)} each.` + (groceries > 0 ? ` Groceries: ${usd(groceries)}.` : ` No groceries.`),
      href: { cat: "FOOD_AND_DRINK" },
    });
  }

  // 5. Biggest change vs the comparison period.
  const changes = categories
    .filter((c) => c.prev > 0 || c.total > 25)
    .map((c) => ({ ...c, delta: round2(c.total - c.prev) }))
    .sort((a, b) => b.delta - a.delta);
  const up = changes[0];
  if (up && up.delta >= 25 && prevTotal > 0) {
    insights.push({ stat: `+${usd(up.delta, { cents: false })}`, text: `on ${label(up.category).toLowerCase()} vs ${range.prevLabel} (${usd(up.prev)} → ${usd(up.total)}).`, href: { cat: up.category } });
  }

  // 6. Friends: what you paid out vs got back.
  const p2p = txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "P2P" && inRange(t.date, range.start, range.end));
  const paid = sum(p2p.filter((t) => t.amount > 0));
  const back = -sum(p2p.filter((t) => t.amount < 0));
  if (paid >= 20 && back >= 5) {
    insights.push({ stat: usd(paid - back, { cents: false }), text: `net to friends: you paid ${usd(paid)} and got ${usd(back)} back.`, href: { cat: "P2P" } });
  }

  // 7. Small purchases that add up.
  const small = cur.filter((t) => t.amount > 0 && t.amount < 15);
  if (small.length >= 8) insights.push({ stat: usd(sum(small), { cents: false }), text: `from ${small.length} purchases under $15.` });

  // 8. No-spend days (good news counts too).
  const spentDays = new Set(cur.filter((t) => t.amount > 0).map((t) => t.date));
  const noSpend = days - spentDays.size;
  if (noSpend >= 3) insights.push({ stat: `${noSpend} days`, text: `with no spending ${range.label}. Nice.` });

  // 9. Weekend share.
  const weekend = cur.filter((t) => {
    const d = new Date(`${t.date}T12:00:00Z`).getUTCDay();
    return d === 0 || d === 6;
  });
  if (total > 0 && sum(weekend) / total >= 0.45) insights.push({ stat: `${Math.round((sum(weekend) / total) * 100)}%`, text: `of your spending happened on weekends.` });

  const biggest = cur.filter((t) => !t.refunded).sort((a, b) => b.amount - a.amount)[0];
  if (biggest && biggest.amount >= 50) insights.push({ stat: usd(biggest.amount, { cents: false }), text: `biggest purchase: ${displayName(biggest)} on ${prettyDate(biggest.date)}.`, href: { q: displayName(biggest) } });

  return { range, total, prevTotal, count: cur.length, categories, merchants, insights: insights.slice(0, 6) };
}
