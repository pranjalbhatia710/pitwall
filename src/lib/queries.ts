import "server-only";
import { asc, desc, eq, gte } from "drizzle-orm";
import { getDb, schema } from "./db";
import type { Account, SetAside, SubscriptionOverride, Trip, TripCost, Txn } from "./types";
import type { Aim } from "./analytics/accountability";
import type { Bill, Entry } from "./analytics/housing";

const { transactions, accounts, plaidItems, trips, subscriptionOverrides, setAsides, tripCosts, weeklyAims, bills, ledgerEntries } = schema;

export async function getTxns(sinceDate: string): Promise<Txn[]> {
  const rows = await getDb()
    .select()
    .from(transactions)
    .where(gte(transactions.date, sinceDate))
    .orderBy(desc(transactions.date));
  return rows.map((r) => ({
    id: r.transactionId,
    accountId: r.accountId,
    amount: r.amount,
    date: r.date,
    name: r.name,
    merchant: r.merchantName,
    category: r.category,
    categoryDetailed: r.categoryDetailed,
    categoryOverride: r.categoryOverride,
    pending: r.pending,
    region: r.region,
    city: r.city,
    channel: r.channel,
    excluded: r.excluded,
    tripId: r.tripId,
    logoUrl: r.logoUrl,
    note: r.note,
    reviewed: r.reviewed,
  }));
}

export async function getAccounts(): Promise<Account[]> {
  const rows = await getDb()
    .select({ a: accounts, institution: plaidItems.institutionName })
    .from(accounts)
    .leftJoin(plaidItems, eq(accounts.itemId, plaidItems.itemId))
    .orderBy(asc(accounts.type), asc(accounts.name));
  return rows.map(({ a, institution }) => ({
    id: a.accountId,
    name: a.name,
    mask: a.mask,
    type: a.type,
    subtype: a.subtype,
    current: a.current,
    available: a.available,
    creditLimit: a.creditLimit,
    institution,
    hidden: a.hidden,
    growing: a.growing,
  }));
}

export async function getItems() {
  return getDb().select({
    itemId: plaidItems.itemId,
    institutionName: plaidItems.institutionName,
    status: plaidItems.status,
    error: plaidItems.error,
    lastSyncedAt: plaidItems.lastSyncedAt,
    createdAt: plaidItems.createdAt,
  }).from(plaidItems).orderBy(asc(plaidItems.createdAt));
}

export async function getTrips(): Promise<Trip[]> {
  return getDb().select({ id: trips.id, name: trips.name, startDate: trips.startDate, endDate: trips.endDate }).from(trips).orderBy(desc(trips.startDate));
}

export async function getTrip(id: number): Promise<Trip | null> {
  const [t] = await getDb().select({ id: trips.id, name: trips.name, startDate: trips.startDate, endDate: trips.endDate }).from(trips).where(eq(trips.id, id));
  return t ?? null;
}

export async function getSubscriptionOverrides(): Promise<(SubscriptionOverride & { updatedAt: Date })[]> {
  const rows = await getDb().select().from(subscriptionOverrides);
  return rows.map((r) => ({ merchantKey: r.merchantKey, status: r.status as SubscriptionOverride["status"], updatedAt: r.updatedAt }));
}

export async function getSetAsides(): Promise<SetAside[]> {
  const rows = await getDb().select().from(setAsides).orderBy(asc(setAsides.id));
  return rows.map((r) => ({ id: r.id, kind: r.kind === "extra" || r.kind === "monthly" || r.kind === "goal" ? r.kind : "set_aside", name: r.name, amount: r.amount }));
}

export async function getBills(): Promise<Bill[]> {
  const rows = await getDb().select().from(bills).orderBy(asc(bills.dueOn));
  return rows.map((r) => ({ id: r.id, name: r.name, amount: r.amount, issuedOn: r.issuedOn, dueOn: r.dueOn, split: r.split, autopay: r.autopay, covers: r.covers }));
}

export async function getLedgerEntries(): Promise<Entry[]> {
  const rows = await getDb().select().from(ledgerEntries).orderBy(asc(ledgerEntries.date));
  return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, amount: r.amount, date: r.date }));
}

export async function getTripCosts(tripId: number): Promise<TripCost[]> {
  const rows = await getDb().select().from(tripCosts).where(eq(tripCosts.tripId, tripId)).orderBy(asc(tripCosts.date));
  return rows.map((r) => ({ id: r.id, tripId: r.tripId, name: r.name, amount: r.amount, date: r.date }));
}

export async function getAllTripCosts(): Promise<TripCost[]> {
  const rows = await getDb().select().from(tripCosts).orderBy(asc(tripCosts.date));
  return rows.map((r) => ({ id: r.id, tripId: r.tripId, name: r.name, amount: r.amount, date: r.date }));
}

export async function getWeeklyAims(since: string): Promise<Aim[]> {
  const rows = await getDb().select().from(weeklyAims).where(gte(weeklyAims.weekStart, since)).orderBy(asc(weeklyAims.weekStart));
  return rows.map((r) => ({ weekStart: r.weekStart, category: r.category, amount: r.amount, planIf: r.planIf, planThen: r.planThen }));
}
