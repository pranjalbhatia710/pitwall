import type { Account, Budget, Txn } from "../types";
import { addDays, dayOfMonth, daysInMonth, monthLabel, prettyDate, startOfMonth } from "../dates";
import { NOT_COUNTED_LINE, displayName, effectiveCategory, label, round2, spend, usd } from "../money";
import { budgetStatuses, dailySeries, monthToDate, spendingTxns } from "./spending";
import { upcomingRenewals, type Subscription } from "./subscriptions";
import type { AimStatus } from "./accountability";

export type Balances = {
  cash: number;
  creditOwed: number;
  loans: number;
  investments: number;
  netWorth: number;
  /** Cash minus money set aside (tuition, rent) minus what's on cards. */
  /** Cash not set aside and not owed on cards. Shown as room to put away, never as money to spend. */
  spendable: number;
  setAside: number;
  /** Balances you marked as growing (HYSA, investments), plus other money like a savings vault. */
  putAway: number;
};

export function balances(accounts: Account[], setAsideTotal = 0, extraCash = 0): Balances {
  let cash = extraCash, creditOwed = 0, loans = 0, investments = 0, putAway = extraCash;
  for (const a of accounts) {
    if (a.hidden) continue;
    const bal = a.current ?? 0;
    if (a.growing) putAway += a.type === "depository" ? (a.available ?? bal) : bal;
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
    // A card credit (you overpaid) isn't spendable cash, so only what you owe comes off.
    spendable: round2(cash - setAsideTotal - Math.max(0, creditOwed)),
    setAside: round2(setAsideTotal),
    putAway: round2(putAway),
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
  aim?: AimStatus | null;
  /** How much he wants to put away (HYSA, investments). */
  goal?: number | null;
  /** The one thing worth doing next (see nextMove.ts). */
  move?: { text: string; why?: string } | null;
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
    worth: WorthItem[];
    hero: string;
    /** This month: paychecks and other income in, spending out. */
    flow: { in: number; out: number };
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

  const renewals = upcomingRenewals(input.subscriptions, today, 7).map((s) => ({ name: s.name, amount: s.lastAmount, date: s.nextDate }));
  const priceHikes = input.subscriptions
    .filter((s) => s.priceChange && s.priceChange.date >= addDays(today, -7))
    .map((s) => ({ name: s.name, from: s.priceChange!.from, to: s.priceChange!.to }));

  const bigThreshold = Math.max(100, usualPerDay * 3);
  const bigPurchases = spendingTxns(txns, addDays(today, -2), y)
    .filter((t) => t.amount >= bigThreshold)
    .map((t) => ({ name: displayName(t), amount: t.amount, date: t.date }));

  const bal = balances(input.accounts, input.setAsideTotal ?? 0, input.extraCash ?? 0);
  const lowCash = input.accounts.some((a) => a.type === "depository") && bal.spendable < (input.lowBalance ?? 100);

  const monthDone = today.endsWith("-01");
  // On the 1st the month just ended; a budget can't be "past" anymore, so it isn't flagged.
  const worth = worthALook({ lowCash, lowBalance: input.lowBalance ?? 100, subscriptions: input.subscriptions, budgets: monthDone ? [] : budgets, priceHikes, newSubscriptions, bigPurchases, renewals, online });
  // What came in this month (paychecks and other income, not your own transfers) vs what went out.
  const flowIn = round2(-txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && t.date >= startOfMonth(monthRef) && t.date <= monthRef).reduce((s, t) => s + t.amount, 0));
  const flow = { in: flowIn, out: month.spent };
  const goal = input.goal ?? null;
  const goalLine = goal ? `Put away: ${usd(bal.putAway, { cents: false })} of ${usd(goal, { cents: false })}` : null;
  const hero = heroSentence(yTotal, usualPerDay);
  const pace =
    Math.abs(month.paceHigh - month.paceLow) < 10
      ? usd(month.paceHigh, { cents: false })
      : `${usd(month.paceLow, { cents: false })}–${usd(month.paceHigh, { cents: false })}`;
  const subject = `${usd(yTotal, { cents: false })} yesterday · ${usd(weekTotal, { cents: false })} last 7 days · ${usd(month.spent, { cents: false })} in ${month.label}`;

  // ---- plain text: the Home page in words (also what the daily Claude summary reads) ----
  const lines: string[] = [hero, ""];
  if (input.move) lines.push(`Your next move: ${input.move.text}${input.move.why ? ` ${input.move.why}` : ""}`, "");
  lines.push(`Last 7 days: ${usd(weekTotal, { cents: false })}` + (usualWeek > 0 ? ` (your usual: ${usd(usualWeek, { cents: false })})` : ""));
  lines.push(monthDone ? `${month.label}: ${usd(month.spent, { cents: false })}` : `${month.label} so far: ${usd(month.spent, { cents: false })}, on pace for ${pace}`);
  lines.push(`${month.label}: ${usd(flow.in, { cents: false })} came in, ${usd(flow.out, { cents: false })} went out`);
  if (goalLine) lines.push(goalLine);
  if (input.aim) {
    const a = input.aim;
    lines.push(`This week's aim: ${usd(a.spent, { cents: false })} of ${usd(a.aim.amount, { cents: false })}${a.aim.category ? ` on ${label(a.aim.category).toLowerCase()}` : ""}`);
  }
  // Opportunity-cost framing has weak evidence, so it is opt-in and only shown on big days.
  if (input.hourlyWage && yTotal > Math.max(50, usualPerDay * 2)) lines.push(`That's about ${round2(yTotal / input.hourlyWage)} hours of work at ${usd(input.hourlyWage)}/hr.`);
  if (worth.length) {
    lines.push("", "Worth a look:");
    for (const w of worth) lines.push(`- ${w.text}${w.amount ? ` ${w.amount}` : ""}`);
  }
  // Weekly check-in: asking about upcoming one-offs is what fixed underestimates in Howard et al. (2022).
  if (new Date(`${today}T12:00:00Z`).getUTCDay() === 1) lines.push("", "Anything unusual this week? Add it as a trip.");
  lines.push("", NOT_COUNTED_LINE);
  if (input.appUrl) lines.push(`Open pitwall: ${input.appUrl}`);
  const text = lines.join("\n");

  return {
    subject,
    text,
    html: toHtml({ hero, move: input.move ?? null, stats: [
      ["Last 7 days", usd(weekTotal, { cents: false }), usualWeek > 0 ? `your usual: ${usd(usualWeek, { cents: false })}` : ""],
      [monthDone ? month.label : `${month.label} so far`, usd(month.spent, { cents: false }), monthDone ? "" : `on pace for ${pace}`],
      goal
        ? ["Put away", usd(bal.putAway, { cents: false }), `of your ${usd(goal, { cents: false })} goal`]
        : ["Came in", usd(flow.in, { cents: false }), `${month.label}, vs ${usd(flow.out, { cents: false })} out`],
    ], worth, aim: input.aim ?? null, monday: new Date(`${today}T12:00:00Z`).getUTCDay() === 1, appUrl: input.appUrl }),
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
      worth,
      hero,
      flow,
    },
  };
}

/** The one sentence Home and the email both open with. Same 25% band everywhere. */
export function heroSentence(total: number, usual: number): string {
  if (total <= 0) return "No spending yesterday.";
  const n = (x: number) => usd(x, { cents: false });
  if (usual <= 0) return `You spent ${n(total)} yesterday.`;
  const r = total / usual;
  return `You spent ${n(total)} yesterday, ${r > 1.25 ? "more than" : r < 0.75 ? "less than" : "about"} your usual ${n(usual)}.`;
}

export type WorthItem = { key: string; text: string; amount?: string; href: string };

/** Up to four things that need you, most urgent first. Home and the email show the same list. */
export function worthALook(x: {
  lowCash: boolean;
  lowBalance: number;
  subscriptions: Subscription[];
  budgets: ReturnType<typeof budgetStatuses>;
  priceHikes: { name: string; from: number; to: number }[];
  newSubscriptions: { name: string; yearly: number }[];
  bigPurchases: { name: string; amount: number; date: string }[];
  renewals: { name: string; amount: number; date: string }[];
  online: { count: number; total: number };
}): WorthItem[] {
  const out: WorthItem[] = [];
  if (x.lowCash) out.push({ key: "low", text: `Cash after set-asides is under ${usd(x.lowBalance, { cents: false })}.`, href: "/accounts" });
  for (const s of x.subscriptions.filter((s) => s.chargedAfterCancel)) out.push({ key: `cancel-${s.key}`, text: `${s.name} charged you after you cancelled.`, amount: usd(s.lastAmount), href: "/subscriptions" });
  for (const b of x.budgets.filter((b) => b.state === "over")) out.push({ key: `budget-${b.category}`, text: `${label(b.category)} is past its ${usd(b.limit, { cents: false })} budget.`, href: "/budgets" });
  for (const p of x.priceHikes) out.push({ key: `hike-${p.name}`, text: `${p.name} went up: ${usd(p.from)} → ${usd(p.to)}.`, href: "/subscriptions" });
  for (const n of x.newSubscriptions) out.push({ key: `new-${n.name}`, text: `New recurring charge: ${n.name}, ${usd(n.yearly, { cents: false })}/yr.`, href: "/subscriptions" });
  for (const b of x.bigPurchases) out.push({ key: `big-${b.name}-${b.date}`, text: `${b.name}, ${prettyDate(b.date)}.`, amount: usd(b.amount, { cents: false }), href: `/transactions?q=${encodeURIComponent(b.name)}` });
  for (const r of x.renewals) out.push({ key: `renew-${r.name}`, text: `${r.name} renews ${prettyDate(r.date)}.`, amount: usd(r.amount), href: "/subscriptions" });
  if (x.online.count >= 2) out.push({ key: "online", text: `${x.online.count} online orders this week.`, amount: usd(x.online.total, { cents: false }), href: "/transactions" });
  return out.slice(0, 4);
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The email looks like the app: cream page, one ink-outlined card, sentence-case labels. */
function toHtml(x: { hero: string; move: { text: string; why?: string } | null; stats: [string, string, string][]; worth: WorthItem[]; aim: AimStatus | null; monday: boolean; appUrl?: string }) {
  const base = x.appUrl?.replace(/\/$/, "");
  const stat = ([l, v, sub]: [string, string, string]) =>
    `<td style="padding:10px 12px;border:2px solid #1b1b1b;border-radius:14px;background:#fff;vertical-align:top"><div style="font-size:12px;font-weight:700;color:#5f5a52">${esc(l)}</div><div style="font-size:22px;font-weight:800;margin-top:2px">${esc(v)}</div>${sub ? `<div style="font-size:12px;color:#5f5a52">${esc(sub)}</div>` : ""}</td>`;
  const worth = x.worth.length
    ? `<div style="font-weight:800;margin:18px 0 6px">Worth a look</div>` +
      x.worth.map((w) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px solid #ebe3d5"><span>${base ? `<a style="color:#1b1b1b" href="${esc(base + w.href)}">${esc(w.text)}</a>` : esc(w.text)}</span><b>${esc(w.amount ?? "")}</b></div>`).join("")
    : "";
  const aim = x.aim ? `<div style="margin-top:14px">This week&#39;s aim: <b>${esc(usd(x.aim.spent, { cents: false }))}</b> of ${esc(usd(x.aim.aim.amount, { cents: false }))}${x.aim.aim.category ? ` on ${esc(label(x.aim.aim.category).toLowerCase())}` : ""}.</div>` : "";
  return `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#fff8ec;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1b">
<div style="max-width:560px;margin:0 auto;background:#fff;border:2px solid #1b1b1b;border-radius:18px;box-shadow:3px 3px 0 #1b1b1b;padding:20px 22px">
<div style="font-size:13px;font-weight:700;color:#5f5a52">pitwall</div>
<div style="font-size:22px;font-weight:800;line-height:1.25;margin:4px 0 14px">${esc(x.hero)}</div>
${x.move ? `<div style="background:#ffd84d;border:2px solid #1b1b1b;border-radius:14px;padding:10px 12px;margin:0 0 14px"><div style="font-size:12px;font-weight:700;color:#5f5a52">Your next move</div><div style="font-weight:800;font-size:16px">${esc(x.move.text)}</div>${x.move.why ? `<div style="font-size:13px">${esc(x.move.why)}</div>` : ""}</div>` : ""}
<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:6px 0;margin:0 -6px"><tr>${x.stats.map(stat).join("")}</tr></table>
${aim}${worth}
${x.monday ? `<div style="margin-top:16px">Anything unusual this week? Add it as a trip.</div>` : ""}
<div style="margin-top:16px;font-size:12px;color:#5f5a52">${esc(NOT_COUNTED_LINE)}</div>
${base ? `<div style="margin-top:12px"><a href="${esc(base)}" style="display:inline-block;background:#ffd84d;border:2px solid #1b1b1b;border-radius:999px;padding:6px 14px;font-weight:700;color:#1b1b1b;text-decoration:none">Open pitwall</a></div>` : ""}
</div></body></html>`;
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
