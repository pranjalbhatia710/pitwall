import "server-only";
import { addDays, monthLabel, todayIn } from "./dates";
import { getAccounts, getBills, getItems, getLedgerEntries, getSetAsides, getSubscriptionOverrides, getTrips, getTxns, getWeeklyAims } from "./queries";
import { markInternalTransfers, markRefunds, schoolName, usd } from "./money";
import { outflow } from "./analytics/outflow";
import { detectSubscriptions, flagChargedAfterCancel } from "./analytics/subscriptions";
import { balances, buildDigest } from "./analytics/digest";
import { nextMove, type NextMove } from "./analytics/nextMove";
import { currentAim, toReview, weekLine } from "./analytics/accountability";
import { detectTrips } from "./analytics/trips";
import { housing } from "./analytics/housing";

const lowBalance = () => (process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100);

/** Everything Home, Spending, Money and the daily email need, loaded once. */
export async function loadOverview() {
  const today = todayIn();
  const [rawTxns, accounts, overrides, lines, items, aims, bills, entries] = await Promise.all([
    getTxns(addDays(today, -400)),
    getAccounts(),
    getSubscriptionOverrides(),
    getSetAsides(),
    getItems(),
    getWeeklyAims(addDays(today, -400)),
    getBills(),
    getLedgerEntries(),
  ]);
  const txns = markRefunds(
    markInternalTransfers(rawTxns, {
      ownerName: process.env.OWNER_NAME,
      ownBanks: items.map((i) => i.institutionName ?? "").filter(Boolean),
    }),
  );
  const held = lines.filter((l) => l.kind === "set_aside" || l.kind === "monthly");
  const goal = lines.find((l) => l.kind === "goal") ?? null;
  const extras = lines.filter((l) => l.kind === "extra");
  const cancelledAt = new Map(overrides.filter((o) => o.status === "cancelled").map((o) => [o.merchantKey, o.updatedAt.toISOString().slice(0, 10)]));
  const subscriptions = flagChargedAfterCancel(detectSubscriptions(txns, today, overrides), cancelledAt);
  const heldTotal = held.reduce((s, x) => s + x.amount, 0);
  const extraCash = extras.reduce((s, x) => s + x.amount, 0);
  const aim = currentAim(aims, today);
  return { today, txns, accounts, items, subscriptions, held, heldTotal, extras, extraCash, aim, goal, entries, rent: housing(txns, bills, today, undefined, entries) };
}

export type Overview = Awaited<ReturnType<typeof loadOverview>>;

/** The one next move. Home and the email both call this, so they always agree. */
export async function loadNextMove(o: Overview): Promise<NextMove> {
  const saved = await getTrips();
  const bal = balances(o.accounts, o.heldTotal, o.extraCash);
  const week = weekLine(o.txns, o.today, o.aim, "current");
  const trip = detectTrips(o.txns.filter((t) => t.tripId === null), process.env.HOME_REGION || "IN").find(
    (t) => t.endDate >= addDays(o.today, -21) && !saved.some((s) => t.startDate <= s.endDate && t.endDate >= s.startDate),
  );
  return nextMove({
    txns: o.txns,
    today: o.today,
    accounts: o.accounts,
    heldTotal: o.heldTotal,
    bankErrors: o.items.filter((i) => i.status !== "ok").map((i) => i.institutionName ?? "a bank"),
    unpaidBills: o.rent.unpaid,
    lowCash: { low: o.accounts.some((a) => a.type === "depository") && bal.spendable < lowBalance(), amount: bal.spendable },
    subscriptions: o.subscriptions,
    toReview: toReview(o.txns, o.today).length,
    aimPast: week.over > 0 ? { over: week.over, planIf: o.aim?.planIf ?? null, planThen: o.aim?.planThen ?? null } : null,
    trip: trip ? { place: trip.regions[0] ?? "Trip", start: trip.startDate, end: trip.endDate } : null,
  });
}

/** Home and the email, built from the same pieces. */
export async function loadRecap(appUrl?: string) {
  const o = await loadOverview();
  const move = await loadNextMove(o);
  // Everything out this month (rent and school included), the same numbers as the Spending tab's card.
  const month = outflow({ txns: o.txns, housing: o.rent, entries: o.entries }, `${o.today.slice(0, 7)}-01`, o.today);
  const school = schoolName();
  const monthLine = `${monthLabel(o.today)} so far: ${usd(month.total, { cents: false })} out, ${usd(month.other, { cents: false })} of it outside rent and ${school === "school" ? "tuition" : school}.`;
  const digest = buildDigest({
    today: o.today,
    txns: o.txns,
    accounts: o.accounts,
    setAsideTotal: o.heldTotal,
    extraCash: o.extraCash,
    lowBalance: lowBalance(),
    week: weekLine(o.txns, o.today, o.aim, "home"),
    move: move.href || move.text !== "Nothing to do today." ? move : null,
    monthLine,
    appUrl,
  });
  return { o, move, digest, monthLine };
}

export async function makeDigest() {
  return (await loadRecap(process.env.APP_URL)).digest;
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
