import type { Account, Txn } from "../types";
import { addDays } from "../dates";
import { effectiveCategory, round2, spend, usd } from "../money";
import { spendingTxns } from "./spending";

/**
 * The one thing worth doing next. Reporting numbers isn't useful on its own; a single,
 * concrete step is. Most urgent first, and only one at a time.
 */
export type NextMove = { text: string; why?: string; href?: string; cta?: string };

/** Money that can go toward the goal: cash in accounts not already growing, minus what's set aside, owed on cards, and a month of spending. */
export function movable(accounts: Account[], setAsideTotal: number, monthOfSpending: number) {
  const spot = accounts.filter((a) => !a.hidden && a.type === "depository" && !a.growing);
  const cash = spot.reduce((s, a) => s + (a.available ?? a.current ?? 0), 0);
  const owed = accounts.filter((a) => !a.hidden && a.type === "credit").reduce((s, a) => s + Math.max(0, a.current ?? 0), 0);
  const buffer = Math.max(500, Math.ceil(monthOfSpending / 100) * 100);
  const from = [...spot].sort((a, b) => (b.available ?? b.current ?? 0) - (a.available ?? a.current ?? 0))[0];
  const to = accounts.filter((a) => !a.hidden && a.type === "depository" && a.growing).sort((a, b) => (b.current ?? 0) - (a.current ?? 0))[0];
  return { amount: Math.max(0, round2(cash - setAsideTotal - owed - buffer)), buffer, from, to };
}

/** About what comes in each week, from income over the last 8 weeks. */
export function weeklyIncome(txns: Txn[], today: string) {
  const since = addDays(today, -56);
  const total = -txns.filter((t) => !t.internal && !t.excluded && effectiveCategory(t) === "INCOME" && t.amount < 0 && t.date > since && t.date <= today).reduce((s, t) => s + t.amount, 0);
  return Math.round(total / 8 / 5) * 5;
}

/** Banks often name accounts in capitals ("CHASE SAVINGS"); say it like a person would. */
function nice(name: string) {
  // Long all-caps words become Title Case; short ones (HYSA, IRA) are acronyms and stay.
  return name.replace(/\b[A-Z]{5,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
}

export function nextMove(x: {
  txns: Txn[];
  today: string;
  accounts: Account[];
  setAsideTotal: number;
  goal: number | null;
  putAway: number;
  bankErrors: string[];
  toReview: number;
  aimSet: boolean;
  aimState: "on" | "ahead" | "past" | null;
  plan: { planIf: string | null; planThen: string | null } | null;
}): NextMove | null {
  if (x.bankErrors.length) return { text: `Reconnect ${x.bankErrors.join(", ")}.`, why: "Its charges stopped syncing.", href: "/accounts", cta: "Fix it" };

  const month = spend(spendingTxns(x.txns, addDays(x.today, -30), x.today));
  if (x.goal && x.putAway < x.goal) {
    const m = movable(x.accounts, x.setAsideTotal, month);
    const step = Math.floor(Math.min(x.goal - x.putAway, m.amount) / 50) * 50;
    if (step >= 50 && m.from) {
      const done = step >= x.goal - x.putAway - 49;
      return {
        text: `Move ${usd(step, { cents: false })} from ${nice(m.from.name)} to ${m.to ? nice(m.to.name) : "a high-yield savings account"}.`,
        why: `${done ? `That hits your ${usd(x.goal, { cents: false })} goal` : `That's ${usd(x.putAway + step, { cents: false })} of your ${usd(x.goal, { cents: false })} goal`}, and still leaves rent, tuition and a month of spending (${usd(m.buffer, { cents: false })}) where they are.`,
        href: "/accounts",
        cta: "See goal",
      };
    }
  }

  if (x.toReview >= 3) return { text: `Look over ${x.toReview} new charges.`, why: "One tap each. Seeing them is most of the point.", href: "/transactions", cta: "Review" };

  const income = weeklyIncome(x.txns, x.today);
  if (!x.aimSet) {
    return {
      text: "Set this week's aim.",
      why: income > 0 ? `About ${usd(income, { cents: false })} a week is what comes in. Anything above that comes out of savings.` : "One number for the week, plus an if-then plan.",
      href: "/transactions#aim",
      cta: "Set aim",
    };
  }
  if (x.aimState === "past" || x.aimState === "ahead") {
    const plan = x.plan?.planIf && x.plan.planThen ? `Your plan: if ${x.plan.planIf}, then ${x.plan.planThen}.` : "Next time you're about to buy, wait 10 minutes first.";
    return { text: x.aimState === "past" ? "You're past this week's aim." : "Running ahead of this week's aim.", why: plan, href: "/transactions#aim", cta: "See aim" };
  }
  return null;
}
