import type { Account, Budget, Txn } from "../types";
import { addDays, dayOfMonth, daysInMonth, monthLabel, prettyDate, startOfMonth } from "../dates";
import { displayName, effectiveCategory, label, round2, spend, usd } from "../money";
import { budgetStatuses, dailySeries, monthToDate, spendingTxns } from "./spending";
import { upcomingRenewals, type Subscription } from "./subscriptions";

export type Balances = {
  cash: number;
  creditOwed: number;
  loans: number;
  investments: number;
  netWorth: number;
  /** Cash minus money set aside (tuition, rent) minus what's on cards. */
  spendable: number;
  setAside: number;
};

export function balances(accounts: Account[], setAsideTotal = 0, extraCash = 0): Balances {
  let cash = extraCash, creditOwed = 0, loans = 0, investments = 0;
  for (const a of accounts) {
    if (a.hidden) continue;
    const bal = a.current ?? 0;
    if (a.type === "depository") cash += a.available ?? bal;
    else if (a.type === "credit") creditOwed += bal;
    else if (a.type === "loan") loans += bal;
    else if (a.type === "investment") investments += bal;
  }
  return {
    cash: round2(cash),
    creditOwed: round2(creditOwed),
    loans: round2(loans),
    investments: round2(investments),
    netWorth: round2(cash + investments - creditOwed - loans),
    spendable: round2(cash - setAsideTotal - creditOwed),
    setAside: round2(setAsideTotal),
  };
}

export type DigestInput = {
  today: string;
  txns: Txn[];
  accounts: Account[];
  budgets: Budget[];
  subscriptions: Subscription[];
  setAsideTotal?: number;
  extraCash?: number;
  hourlyWage?: number;
  lowBalance?: number;
  appUrl?: string;
};

export type Digest = {
  subject: string;
  text: string;
  html: string;
  data: {
    yesterday: { date: string; total: number; count: number; usualPerDay: number; top: { name: string; amount: number }[] };
    week: { total: number; usual: number };
    month: ReturnType<typeof monthToDate> & { label: string; paceLow: number; paceHigh: number };
    online: { count: number; total: number; topMerchant: string | null; topCount: number };
    newSubscriptions: { name: string; yearly: number }[];
    budgets: ReturnType<typeof budgetStatuses>;
    renewals: { name: string; amount: number; date: string }[];
    priceHikes: { name: string; from: number; to: number }[];
    bigPurchases: { name: string; amount: number; date: string }[];
    balances: Balances;
    lowCash: boolean;
  };
};

export function buildDigest(input: DigestInput): Digest {
  const { today, txns } = input;
  const y = addDays(today, -1);
  const yTxns = spendingTxns(txns, y, y);
  const yTotal = spend(yTxns);
  // "Usual day" = median day over the last 30, clamped at 0, so refunds and friends paying you back
  // can't drag it negative and one big purchase can't inflate it. Needs 2+ weeks of history.
  const earliest = txns.reduce((m, t) => (t.date < m ? t.date : m), y);
  const haveHistory = earliest <= addDays(y, -14);
  const usualPerDay = haveHistory ? Math.max(0, median(dailyTotals(txns, addDays(y, -30), addDays(y, -1)).map((v) => Math.max(0, v))) ?? 0) : 0;
  const top = [...yTxns]
    .filter((t) => t.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
    .map((t) => ({ name: displayName(t), amount: t.amount }));

  // Last 7 days vs your usual week (median of the 8 weeks before), so the number always has a benchmark.
  const weekTotal = spend(spendingTxns(txns, addDays(y, -6), y));
  const pastWeeks = Array.from({ length: 8 }, (_, i) => spend(spendingTxns(txns, addDays(y, -13 - 7 * i), addDays(y, -7 - 7 * i))));
  const usualWeek = earliest <= addDays(y, -27) ? (median(pastWeeks.filter((w) => w > 0)) ?? 0) : 0;

  // On the 1st, "this month" is empty, so report the month that just ended.
  const monthRef = today.endsWith("-01") ? y : today;
  const mtd = monthToDate(txns, monthRef);
  // Pace as a range, not "money left": linear pace vs. a typical-day pace that ignores one-off big buys.
  const typicalDay = median(dailyTotals(txns, addDays(monthRef, -60), addDays(monthRef, -1))) ?? 0;
  const daysLeft = daysInMonth(monthRef) - dayOfMonth(monthRef);
  const typicalPace = round2(mtd.spent + typicalDay * daysLeft);
  const month = {
    ...mtd,
    label: monthLabel(monthRef),
    paceLow: Math.min(typicalPace, mtd.projected),
    paceHigh: Math.max(typicalPace, mtd.projected),
  };

  // Small online orders feel like nothing one at a time; roll them into one weekly number.
  // Subscriptions renew on their own, so they aren't "orders".
  const subNames = new Set(input.subscriptions.map((s) => s.name.toLowerCase()));
  const ORDER_CATEGORIES = new Set(["GENERAL_MERCHANDISE", "FOOD_AND_DRINK", "ENTERTAINMENT", "PERSONAL_CARE", "HOME_IMPROVEMENT", "OTHER"]);
  const onlineTxns = spendingTxns(txns, addDays(y, -6), y).filter(
    (t) => t.channel === "online" && t.amount > 0 && ORDER_CATEGORIES.has(effectiveCategory(t)) && !subNames.has(displayName(t).toLowerCase()),
  );
  const byMerchant = new Map<string, number>();
  for (const t of onlineTxns) byMerchant.set(displayName(t), (byMerchant.get(displayName(t)) ?? 0) + 1);
  const [topMerchant, topCount] = [...byMerchant.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const online = { count: onlineTxns.length, total: spend(onlineTxns), topMerchant, topCount };

  const newSubscriptions = input.subscriptions
    .filter((s) => s.status === "auto" && s.charges === 2 && s.lastDate >= addDays(today, -7))
    .map((s) => ({ name: s.name, yearly: s.yearlyCost }));
  const budgets = budgetStatuses(txns, input.budgets, monthRef).filter((b) => b.state !== "ok");

  const renewals = upcomingRenewals(input.subscriptions, today, 3).map((s) => ({ name: s.name, amount: s.lastAmount, date: s.nextDate }));
  const priceHikes = input.subscriptions
    .filter((s) => s.priceChange && s.priceChange.date >= addDays(today, -7))
    .map((s) => ({ name: s.name, from: s.priceChange!.from, to: s.priceChange!.to }));

  const bigThreshold = Math.max(100, usualPerDay * 3);
  const bigPurchases = spendingTxns(txns, addDays(today, -2), y)
    .filter((t) => t.amount >= bigThreshold)
    .map((t) => ({ name: displayName(t), amount: t.amount, date: t.date }));

  const bal = balances(input.accounts, input.setAsideTotal ?? 0, input.extraCash ?? 0);
  const lowCash = input.accounts.some((a) => a.type === "depository") && bal.spendable < (input.lowBalance ?? 100);

  const subject = `${usd(yTotal)} yesterday · ${usd(weekTotal, { cents: false })} this week · ${usd(month.spent, { cents: false })} in ${month.label}`;

  // ---- plain text (also what the daily Claude summary reads) ----
  const lines: string[] = [];
  const vsUsual =
    usualPerDay > 0
      ? yTotal > usualPerDay * 1.25
        ? ` (more than your usual ${usd(usualPerDay)}/day)`
        : yTotal < usualPerDay * 0.75
          ? ` (less than your usual ${usd(usualPerDay)}/day)`
          : ` (about your usual ${usd(usualPerDay)}/day)`
      : "";
  lines.push(`YESTERDAY (${prettyDate(y)}): ${usd(yTotal)} across ${yTxns.length} purchase${yTxns.length === 1 ? "" : "s"}${vsUsual}`);
  for (const t of top) lines.push(`  - ${t.name}: ${usd(t.amount)}`);
  // Opportunity-cost framing has weak evidence, so it is opt-in and only shown on big days.
  if (input.hourlyWage && yTotal > Math.max(50, usualPerDay * 2)) lines.push(`  That's about ${round2(yTotal / input.hourlyWage)} hours of work at ${usd(input.hourlyWage)}/hr.`);

  lines.push("");
  lines.push(`LAST 7 DAYS: ${usd(weekTotal)}` + (usualWeek > 0 ? ` vs your usual week of ${usd(usualWeek)}` : ""));
  if (online.count) {
    lines.push(
      `  ${online.count} online order${online.count === 1 ? "" : "s"}, ${usd(online.total)}` +
        (topMerchant && topCount > 1 ? ` (${topCount} from ${topMerchant})` : ""),
    );
  }

  lines.push("");
  const pace =
    Math.abs(month.paceHigh - month.paceLow) < 10
      ? usd(month.paceHigh, { cents: false })
      : `${usd(month.paceLow, { cents: false })}-${usd(month.paceHigh, { cents: false })}`;
  lines.push(
    `${month.label.toUpperCase()} SO FAR: ${usd(month.spent)}, on pace for ${pace}` +
      (month.lastMonthSoFar > 0 ? ` (last month at this point: ${usd(month.lastMonthSoFar)})` : ""),
  );

  if (budgets.length) {
    lines.push("");
    lines.push("BUDGETS TO WATCH:");
    for (const b of budgets) {
      lines.push(`  - ${label(b.category)}: ${usd(b.spent)} of ${usd(b.limit)} (${Math.round(b.pct * 100)}%)${b.state === "over" ? ", past the limit" : `, on pace for ${usd(b.projected)}`}`);
    }
  }
  if (bigPurchases.length) {
    lines.push("");
    lines.push("BIG PURCHASES:");
    for (const p of bigPurchases) lines.push(`  - ${p.name}: ${usd(p.amount)} on ${prettyDate(p.date)}`);
  }
  if (renewals.length || priceHikes.length || newSubscriptions.length) {
    lines.push("");
    lines.push("SUBSCRIPTIONS:");
    for (const n of newSubscriptions) lines.push(`  - New recurring charge: ${n.name} (${usd(n.yearly, { cents: false })}/yr)`);
    for (const r of renewals) lines.push(`  - ${r.name} renews ${prettyDate(r.date)} (${usd(r.amount)})`);
    for (const p of priceHikes) lines.push(`  - ${p.name} went up: ${usd(p.from)} -> ${usd(p.to)}`);
  }
  lines.push("");
  lines.push(
    `SPENDING MONEY: ${usd(bal.spendable)}${bal.creditOwed > 0 ? ` (after ${usd(bal.creditOwed)} on cards)` : ""}` +
      (lowCash ? `  LOW: under ${usd(input.lowBalance ?? 100)}` : ""),
  );
  // Weekly check-in: asking about upcoming one-offs is what fixed underestimates in Howard et al. (2022).
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1) {
    lines.push("");
    lines.push("MONDAY CHECK-IN: anything unusual coming up this week (trip, gift, event)? Add it as a trip in pitwall so it doesn't surprise you.");
  }
  if (input.appUrl) {
    lines.push("");
    lines.push(`Open pitwall: ${input.appUrl}`);
  }
  const text = lines.join("\n");

  return {
    subject,
    text,
    html: toHtml(subject, text),
    data: {
      yesterday: { date: y, total: yTotal, count: yTxns.length, usualPerDay, top },
      week: { total: weekTotal, usual: usualWeek },
      month,
      online,
      newSubscriptions,
      budgets,
      renewals,
      priceHikes,
      bigPurchases,
      balances: bal,
      lowCash,
    },
  };
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toHtml(subject: string, text: string) {
  const body = text
    .split("\n")
    .map((l) => {
      if (!l.trim()) return '<div style="height:10px"></div>';
      if (/^[A-Z][A-Z .]+[:(]/.test(l)) return `<div style="font-weight:600;margin-top:4px">${esc(l)}</div>`;
      return `<div style="color:#333">${esc(l)}</div>`;
    })
    .join("");
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f6f4;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e5e0;border-radius:10px;padding:20px 22px">
<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#888">pitwall · daily</div>
<div style="font-size:18px;font-weight:600;margin:4px 0 14px">${esc(subject)}</div>${body}</div></body></html>`;
}

export function monthStart(today: string) {
  return startOfMonth(today);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return round2(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

function dailyTotals(txns: Txn[], start: string, end: string) {
  return dailySeries(txns, start, end).map((d) => d.total);
}
