import "server-only";
import { addDays, todayIn } from "./dates";
import { getAccounts, getBudgets, getSubscriptionOverrides, getTxns } from "./queries";
import { detectSubscriptions, flagChargedAfterCancel } from "./analytics/subscriptions";
import { buildDigest } from "./analytics/digest";

/** Everything the dashboard and the daily digest need, loaded once. */
export async function loadOverview() {
  const today = todayIn();
  const [txns, accounts, budgets, overrides] = await Promise.all([
    getTxns(addDays(today, -400)),
    getAccounts(),
    getBudgets(),
    getSubscriptionOverrides(),
  ]);
  const cancelledAt = new Map(overrides.filter((o) => o.status === "cancelled").map((o) => [o.merchantKey, o.updatedAt.toISOString().slice(0, 10)]));
  const subscriptions = flagChargedAfterCancel(detectSubscriptions(txns, today, overrides), cancelledAt);
  return { today, txns, accounts, budgets, subscriptions };
}

export async function makeDigest() {
  const o = await loadOverview();
  return buildDigest({
    ...o,
    hourlyWage: process.env.HOURLY_WAGE ? Number(process.env.HOURLY_WAGE) : undefined,
    lowBalance: process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100,
    appUrl: process.env.APP_URL,
  });
}
