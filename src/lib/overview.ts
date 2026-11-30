import "server-only";
import { addDays, startOfWeek, todayIn } from "./dates";
import { getAccounts, getBudgets, getItems, getSetAsides, getSubscriptionOverrides, getTxns, getWeeklyAims } from "./queries";
import { markInternalTransfers, markRefunds } from "./money";
import { detectSubscriptions, flagChargedAfterCancel } from "./analytics/subscriptions";
import { balances, buildDigest } from "./analytics/digest";
import { nextMove } from "./analytics/nextMove";
import { aimStatus } from "./analytics/accountability";

/** Everything the dashboard and the daily digest need, loaded once. */
export async function loadOverview() {
  const today = todayIn();
  const [rawTxns, accounts, budgets, overrides, lines, items, aims] = await Promise.all([
    getTxns(addDays(today, -400)),
    getAccounts(),
    getBudgets(),
    getSubscriptionOverrides(),
    getSetAsides(),
    getItems(),
    getWeeklyAims(addDays(startOfWeek(today), -7)),
  ]);
  const txns = markRefunds(
    markInternalTransfers(rawTxns, {
      ownerName: process.env.OWNER_NAME,
      ownBanks: items.map((i) => i.institutionName ?? "").filter(Boolean),
    }),
  );
  const setAsides = lines.filter((l) => l.kind === "set_aside" || l.kind === "monthly");
  const goal = lines.find((l) => l.kind === "goal") ?? null;
  const extras = lines.filter((l) => l.kind === "extra");
  const cancelledAt = new Map(overrides.filter((o) => o.status === "cancelled").map((o) => [o.merchantKey, o.updatedAt.toISOString().slice(0, 10)]));
  const subscriptions = flagChargedAfterCancel(detectSubscriptions(txns, today, overrides), cancelledAt);
  const setAsideTotal = setAsides.reduce((s, x) => s + x.amount, 0);
  const extraCash = extras.reduce((s, x) => s + x.amount, 0);
  return { today, txns, accounts, budgets, subscriptions, setAsides, setAsideTotal, extras, extraCash, aims, goal };
}

export async function makeDigest() {
  const o = await loadOverview();
  const current = o.aims.find((a) => a.weekStart === startOfWeek(o.today));
  const aim = current ? aimStatus(o.txns, current, o.today) : null;
  const items = await getItems();
  const bal = balances(o.accounts, o.setAsideTotal, o.extraCash);
  const move = nextMove({
    txns: o.txns,
    today: o.today,
    accounts: o.accounts,
    setAsideTotal: o.setAsideTotal,
    goal: o.goal?.amount ?? null,
    putAway: bal.putAway,
    bankErrors: items.filter((i) => i.status !== "ok").map((i) => i.institutionName ?? "a bank"),
    toReview: o.txns.filter((t) => !t.reviewed && !t.internal && t.amount !== 0 && t.date >= addDays(o.today, -14)).length,
    aimSet: !!current,
    aimState: aim?.state ?? null,
    plan: current ? { planIf: current.planIf, planThen: current.planThen } : null,
  });
  return buildDigest({
    ...o,
    aim,
    move,
    goal: o.goal?.amount ?? null,
    hourlyWage: process.env.HOURLY_WAGE ? Number(process.env.HOURLY_WAGE) : undefined,
    lowBalance: process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100,
    appUrl: process.env.APP_URL,
  });
}

/** Transactions with internal transfers marked, for pages that don't need the full overview. */
export async function getMarkedTxns(since: string) {
  const [raw, items] = await Promise.all([getTxns(since), getItems()]);
  return markRefunds(
    markInternalTransfers(raw, {
      ownerName: process.env.OWNER_NAME,
      ownBanks: items.map((i) => i.institutionName ?? "").filter(Boolean),
    }),
  );
}
