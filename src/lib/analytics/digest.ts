import type { Account, Txn } from "../types";
import { addDays, monthLabel, startOfMonth } from "../dates";
import { notCountedLine, effectiveCategory, round2, spend, usd } from "../money";
import { dailySeries, monthToDate, spendingTxns } from "./spending";
import type { WeekLine } from "./accountability";
import type { NextMove } from "./nextMove";

export type Balances = {
  cash: number;
  creditOwed: number;
  loans: number;
  investments: number;
  netWorth: number;
  /** Cash in accounts you haven't marked as put away. */
  notPutAway: number;
  /** That cash, minus what's held for rent and tuition, minus what's on cards. Only used to warn when cash is low. */
  spendable: number;
  setAside: number;
  /** Balances you marked as earning (HYSA, investments), plus balances you typed in, like a savings vault. */
  putAway: number;
  /** Savings accounts not earning interest: money sitting idle. */
  idle: number;
  /** Everything saved: earning plus idle. Checking isn't savings. */
  savings: number;
};

/** A savings-type account (savings, money market, CD), by the bank's subtype or the account name. */
export const isSavingsAccount = (a: Pick<Account, "subtype" | "name">) => /savings|money market|\bcd\b/i.test(`${a.subtype ?? ""} ${a.name}`);

export function balances(accounts: Account[], setAsideTotal = 0, extraCash = 0): Balances {
  let cash = extraCash, creditOwed = 0, loans = 0, investments = 0, putAway = extraCash, notPutAway = 0, idle = 0;
  for (const a of accounts) {
    if (a.hidden) continue;
    const bal = a.current ?? 0;
    if (a.growing) putAway += a.type === "depository" ? (a.available ?? bal) : bal;
    if (a.type === "depository") cash += a.available ?? bal;
    if (a.type === "depository" && !a.growing && isSavingsAccount(a)) idle += a.available ?? bal;
    if (a.type === "depository" && !a.growing) notPutAway += a.available ?? bal;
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
    notPutAway: round2(notPutAway),
    spendable: round2(notPutAway - setAsideTotal - Math.max(0, creditOwed)),
    setAside: round2(setAsideTotal),
    putAway: round2(putAway),
    idle: round2(idle),
    savings: round2(putAway + idle),
  };
}

/** The one savings sentence Home and the email share. */
export function savingsLine(b: Balances) {
  const $ = (n: number) => usd(n, { cents: false });
  if (b.savings <= 0) return null;
  return b.idle > 0 ? `Savings: ${$(b.savings)}, ${$(b.idle)} of it sitting idle.` : `Savings: ${$(b.savings)}, all of it earning.`;
}

export type DigestInput = {
  today: string;
  txns: Txn[];
  accounts: Account[];
  setAsideTotal?: number;
  extraCash?: number;
  lowBalance?: number;
  appUrl?: string;
  /** The week line (see accountability.ts), built in "home" mode. */
  week: WeekLine;
  /** The month line Home shows ("Dec so far: $961 out, ..."), built from outflow() by the caller. */
  monthLine?: string;
  /** The one thing worth doing next (see nextMove.ts). */
  move?: NextMove | null;
};

export type Digest = {
  subject: string;
  text: string;
  html: string;
  data: {
    yesterday: { date: string; total: number; usualPerDay: number };
    week: WeekLine;
    month: { label: string; spent: number; cameIn: number; done: boolean };
    balances: Balances;
    lowCash: boolean;
    hero: string;
  };
};

/** Your usual day: the median day over the last 30, never negative. Needs 2+ weeks of history. */
export function usualDay(txns: Txn[], y: string) {
  const earliest = txns.reduce((m, t) => (t.date < m ? t.date : m), y);
  if (earliest > addDays(y, -14)) return 0;
  return Math.max(0, median(dailyTotals(txns, addDays(y, -30), addDays(y, -1)).map((v) => Math.max(0, v))) ?? 0);
}

/** What came in for the month containing `ref` (paychecks and other income, not your own transfers). */
export function cameIn(txns: Txn[], from: string, to: string) {
  return round2(-txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && t.date >= from && t.date <= to).reduce((s, t) => s + t.amount, 0)) || 0;
}

/** The morning email and Home share every number and sentence here. */
export function buildDigest(input: DigestInput): Digest {
  const { today, txns, week } = input;
  const $ = (n: number) => usd(n, { cents: false });
  const y = addDays(today, -1);
  const yTotal = spend(spendingTxns(txns, y, y));
  const usualPerDay = usualDay(txns, y);
  // On the 1st, "this month" is empty, so report the month that just ended.
  const done = today.endsWith("-01");
  const monthRef = done ? y : today;
  const month = { label: monthLabel(monthRef), spent: monthToDate(txns, monthRef).spent, cameIn: cameIn(txns, startOfMonth(monthRef), monthRef), done };

  const bal = balances(input.accounts, input.setAsideTotal ?? 0, input.extraCash ?? 0);
  const lowCash = input.accounts.some((a) => a.type === "depository") && bal.spendable < (input.lowBalance ?? 100);
  const hero = heroSentence(yTotal, usualPerDay);
  const putAwayLine = savingsLine(bal);
  const monthName = done ? month.label : `${month.label} so far`;

  const subject = [`${$(yTotal)} yesterday`, `${$(week.spent)} ${week.label.toLowerCase()}`, bal.idle > 0 ? `${$(bal.idle)} idle` : `${$(month.spent)} in ${month.label}`].join(" · ");

  // Plain text: the same lines as Home, in the same order (also what the daily Claude summary reads).
  const lines: string[] = [hero, week.sentence];
  if (putAwayLine) lines.push(putAwayLine);
  if (input.move) lines.push("", `Your next move: ${input.move.text}${input.move.why ? ` ${input.move.why}` : ""}`);
  lines.push("", input.monthLine ?? `${monthName}: ${$(month.cameIn)} came in, ${$(month.spent)} went out.`);
  // Weekly check-in: asking about upcoming one-offs is what fixed underestimates in Howard et al. (2022).
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  if (monday) lines.push("", "Anything unusual this week? Add it as a trip.");
  lines.push("", notCountedLine());
  if (input.appUrl) lines.push(`Open pitwall: ${input.appUrl}`);

  const stats: [string, string, string][] = [
    [week.label, $(week.spent), week.sub],
    [monthName, $(month.spent), `${$(month.cameIn)} came in`],
  ];
  if (bal.savings > 0) stats.push(["Savings", $(bal.savings), bal.idle > 0 ? `${$(bal.idle)} sitting idle` : "all earning"]);

  return {
    subject,
    text: lines.join("\n"),
    html: toHtml({ hero, week: week.sentence, move: input.move ?? null, stats, monday, appUrl: input.appUrl }),
    data: { yesterday: { date: y, total: yTotal, usualPerDay }, week, month, balances: bal, lowCash, hero },
  };
}

/** The one sentence Home and the email both open with. */
export function heroSentence(total: number, usual: number): string {
  if (total <= 0) return "No spending yesterday.";
  const n = (x: number) => usd(x, { cents: false });
  if (usual <= 0) return `You spent ${n(total)} yesterday.`;
  const r = total / usual;
  return `You spent ${n(total)} yesterday, ${r > 1.25 ? "more than" : r < 0.75 ? "less than" : "about"} your usual ${n(usual)}.`;
}

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The email looks like the app: cream page, one ink-outlined card, the same sentences. */
function toHtml(x: { hero: string; week: string; move: NextMove | null; stats: [string, string, string][]; monday: boolean; appUrl?: string }) {
  const base = x.appUrl?.replace(/\/$/, "");
  const stat = ([l, v, sub]: [string, string, string]) =>
    `<td style="padding:10px 12px;border:2px solid #1b1b1b;border-radius:14px;background:#fff;vertical-align:top"><div style="font-size:12px;font-weight:700;color:#5f5a52">${esc(l)}</div><div style="font-size:22px;font-weight:800;margin-top:2px">${esc(v)}</div>${sub ? `<div style="font-size:12px;color:#5f5a52">${esc(sub)}</div>` : ""}</td>`;
  const move = x.move
    ? `<div style="background:#ffd84d;border:2px solid #1b1b1b;border-radius:14px;padding:10px 12px;margin:14px 0"><div style="font-size:12px;font-weight:700;color:#5f5a52">Your next move</div><div style="font-weight:800;font-size:16px">${esc(x.move.text)}</div>${x.move.why ? `<div style="font-size:13px">${esc(x.move.why)}</div>` : ""}</div>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#fff8ec;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1b">
<div style="max-width:560px;margin:0 auto;background:#fff;border:2px solid #1b1b1b;border-radius:18px;box-shadow:3px 3px 0 #1b1b1b;padding:20px 22px">
<div style="font-size:13px;font-weight:700;color:#5f5a52">pitwall</div>
<div style="font-size:22px;font-weight:800;line-height:1.25;margin:4px 0 6px">${esc(x.hero)}</div>
<div style="margin-bottom:4px">${esc(x.week)}</div>
${move}
<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:6px 0;margin:0 -6px"><tr>${x.stats.map(stat).join("")}</tr></table>
${x.monday ? `<div style="margin-top:16px">Anything unusual this week? Add it as a trip.</div>` : ""}
<div style="margin-top:16px;font-size:12px;color:#5f5a52">${esc(notCountedLine())}</div>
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
