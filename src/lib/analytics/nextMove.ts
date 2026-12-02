import type { Account, Txn } from "../types";
import { addDays, dateRange } from "../dates";
import { round2, spend, usd } from "../money";
import { spendingTxns } from "./spending";
import type { Subscription } from "./subscriptions";
import type { BillStatus } from "./housing";

/**
 * The one thing worth doing next. Home and the morning email show the same one.
 * Most urgent first, one at a time; when nothing needs you, it says so.
 */
export type NextMove = { text: string; why?: string; href?: string; cta?: string };

/** Banks often name accounts in capitals ("ONLINE SAVINGS"); long all-caps words become Title Case, acronyms (HYSA) stay. */
export function nice(name: string) {
  return name.replace(/\b[A-Z]{5,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
}

/**
 * What's ready to move toward the goal, shown as a sum so the next move and the Money page agree:
 * cash not yet put away − held for rent and tuition − on cards − a month of spending.
 */
export function movable(accounts: Account[], heldTotal: number, monthOfSpending: number) {
  const spot = accounts.filter((a) => !a.hidden && a.type === "depository" && !a.growing);
  const notPutAway = round2(spot.reduce((s, a) => s + (a.available ?? a.current ?? 0), 0));
  const owed = round2(accounts.filter((a) => !a.hidden && a.type === "credit").reduce((s, a) => s + Math.max(0, a.current ?? 0), 0));
  const buffer = Math.max(500, Math.ceil(monthOfSpending / 100) * 100);
  const from = [...spot].sort((a, b) => (b.available ?? b.current ?? 0) - (a.available ?? a.current ?? 0))[0];
  const to = accounts.filter((a) => !a.hidden && a.type === "depository" && a.growing).sort((a, b) => (b.current ?? 0) - (a.current ?? 0))[0];
  return { notPutAway, held: round2(heldTotal), owed, buffer, amount: Math.max(0, round2(notPutAway - heldTotal - owed - buffer)), from, to };
}

/** The move toward the goal, in $50 steps: what's ready, but never more than the goal still needs. */
export function goalStep(goal: number, putAway: number, ready: number) {
  return Math.max(0, Math.floor(Math.min(goal - putAway, ready) / 50) * 50);
}

export function monthOfSpending(txns: Txn[], today: string) {
  return spend(spendingTxns(txns, addDays(today, -30), today));
}

export function nextMove(x: {
  txns: Txn[];
  today: string;
  accounts: Account[];
  heldTotal: number;
  goal: number | null;
  putAway: number;
  bankErrors: string[];
  /** Bills from email with no matching payment yet. */
  unpaidBills?: BillStatus[];
  lowCash: { low: boolean; amount: number };
  subscriptions: Subscription[];
  toReview: number;
  aimPast: { over: number; planIf: string | null; planThen: string | null } | null;
  trip: { place: string; start: string; end: string } | null;
}): NextMove {
  const $ = (n: number) => usd(n, { cents: false });
  if (x.bankErrors.length) return { text: `Reconnect ${x.bankErrors.join(", ")}.`, why: "Its charges stopped syncing.", href: "/accounts", cta: "Fix it" };

  // A bill that's late or due within 3 days (autopay bills only once they're 5 days late).
  // pitwall never pays it; it just makes sure you see it.
  const bill = (x.unpaidBills ?? []).filter((b) => (b.autopay ? b.daysLeft <= -5 : b.daysLeft <= 3)).sort((a, b) => a.daysLeft - b.daysLeft)[0];
  if (bill) {
    const when = bill.daysLeft < 0 ? `It's ${-bill.daysLeft} day${bill.daysLeft === -1 ? "" : "s"} late.` : bill.daysLeft === 0 ? "It's due today." : `Due in ${bill.daysLeft} day${bill.daysLeft === 1 ? "" : "s"}.`;
    return {
      text: `Pay the ${bill.name.toLowerCase()}: ${usd(bill.amount, { cents: true })}.`,
      why: bill.split > 1 ? `${when} Your share is ${usd(bill.share, { cents: true })}.` : when,
      href: "/semester#rent",
      cta: "See rent",
    };
  }

  if (x.lowCash.low) {
    const a = x.lowCash.amount;
    return {
      text: a > 0 ? `Cash is low: ${$(a)} after rent, tuition and cards.` : `Cash is short: rent, tuition and cards need ${$(-a)} more than you have.`,
      why: "Hold off on anything big until the next paycheck.",
      href: "/accounts",
      cta: "See the math",
    };
  }

  if (x.goal && x.putAway < x.goal) {
    const m = movable(x.accounts, x.heldTotal, monthOfSpending(x.txns, x.today));
    const step = goalStep(x.goal, x.putAway, m.amount);
    if (step >= 50 && m.from) {
      const done = step >= x.goal - x.putAway - 49;
      return {
        text: `Move ${$(step)} from ${nice(m.from.name)} to ${m.to ? nice(m.to.name) : "a high-yield savings account"}.`,
        why: `${done ? `That hits your ${$(x.goal)} goal` : `That's ${$(x.putAway + step)} of your ${$(x.goal)} goal`}, and still leaves rent, tuition and a month of spending (${$(m.buffer)}) where they are.`,
        href: "/accounts",
        cta: "See the math",
      };
    }
  }

  const cancelled = x.subscriptions.find((s) => s.chargedAfterCancel);
  if (cancelled) return { text: `${cancelled.name} charged you after you cancelled.`, why: "Worth a call or a dispute.", href: "/subscriptions", cta: "See subscriptions" };
  const hike = x.subscriptions.find((s) => s.priceChange && s.priceChange.date >= addDays(x.today, -14));
  if (hike?.priceChange) return { text: `${hike.name} went up: ${usd(hike.priceChange.from)} → ${usd(hike.priceChange.to)}.`, why: "Keep it, or cancel before it renews.", href: "/subscriptions", cta: "See subscriptions" };

  if (x.toReview >= 3) return { text: `Look over ${x.toReview} new charges.`, why: "One tap each. Seeing them is most of the point.", href: "/transactions", cta: "Review" };

  if (x.aimPast) {
    const plan = x.aimPast.planIf && x.aimPast.planThen ? `Your plan: if ${x.aimPast.planIf}, then ${x.aimPast.planThen}.` : "Next time you're about to buy, wait 10 minutes first.";
    return { text: `You're ${$(x.aimPast.over)} past your line this week.`, why: `That part comes from savings. ${plan}`, href: "/transactions#week", cta: "See the week" };
  }

  if (x.trip) {
    return {
      text: `Looks like a trip: ${x.trip.place}, ${dateRange(x.trip.start, x.trip.end)}. Save it?`,
      why: "Then you'll see what it cost.",
      href: `/trips?start=${x.trip.start}&end=${x.trip.end}&name=${encodeURIComponent(x.trip.place)}#add`,
      cta: "Save trip",
    };
  }

  return { text: "Nothing to do today." };
}
