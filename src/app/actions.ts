"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { and, count, eq, gt, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { SESSION_COOKIE, SESSION_DAYS, createSessionValue, passwordMatches } from "@/lib/session";
import { removeItem, syncAll } from "@/lib/sync";
import { makeDigest } from "@/lib/overview";
import { sendDigestEmail } from "@/lib/email";
import { SPENDING_CATEGORIES } from "@/lib/money";
import { requireSession } from "@/lib/auth";

const { budgets, subscriptionOverrides, trips, transactions, accounts, setAsides, tripCosts, loginAttempts } = schema;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function login(_prev: string | null, form: FormData): Promise<string | null> {
  const pw = String(form.get("password") ?? "").slice(0, 200);
  const db = getDb();
  const since = new Date(Date.now() - 15 * 60_000);
  const [{ n }] = await db.select({ n: count() }).from(loginAttempts).where(gt(loginAttempts.at, since));
  if (n >= 5) return "Too many wrong tries. Wait 15 minutes.";
  if (!passwordMatches(pw)) {
    await db.insert(loginAttempts).values({});
    await new Promise((r) => setTimeout(r, 800));
    return "Wrong password.";
  }
  await db.delete(loginAttempts);
  (await cookies()).set(SESSION_COOKIE, createSessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

export async function syncNow() {
  await requireSession();
  await syncAll();
  refresh();
}

export async function sendTestDigest(): Promise<string> {
  await requireSession();
  const d = await makeDigest();
  const r = await sendDigestEmail(d);
  return r.sent ? `Sent: "${d.subject}"` : `Not sent: ${r.reason}`;
}

export async function disconnectBank(form: FormData) {
  await requireSession();
  await removeItem(String(form.get("itemId")));
  refresh();
}

export async function toggleAccountHidden(form: FormData) {
  await requireSession();
  const id = String(form.get("accountId"));
  const hidden = form.get("hidden") === "true";
  await getDb().update(accounts).set({ hidden: !hidden }).where(eq(accounts.accountId, id));
  refresh();
}

export async function addSetAside(form: FormData) {
  await requireSession();
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  const amount = Number(form.get("amount"));
  const k = String(form.get("kind"));
  const kind = k === "extra" || k === "monthly" ? k : "set_aside";
  if (!name || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) return;
  await getDb().insert(setAsides).values({ name, amount, kind });
  refresh();
}

export async function removeSetAside(form: FormData) {
  await requireSession();
  await getDb().delete(setAsides).where(eq(setAsides.id, Number(form.get("id"))));
  refresh();
}

export async function saveBudget(form: FormData) {
  await requireSession();
  const category = String(form.get("category"));
  const limit = Number(form.get("limit"));
  if (!SPENDING_CATEGORIES.includes(category) || !Number.isFinite(limit) || limit <= 0) return;
  await getDb()
    .insert(budgets)
    .values({ category, monthlyLimit: limit })
    .onConflictDoUpdate({ target: budgets.category, set: { monthlyLimit: limit } });
  refresh();
}

export async function deleteBudget(form: FormData) {
  await requireSession();
  await getDb().delete(budgets).where(eq(budgets.category, String(form.get("category"))));
  refresh();
}

export async function setSubscriptionStatus(form: FormData) {
  await requireSession();
  const merchantKey = String(form.get("key"));
  const status = String(form.get("status"));
  const db = getDb();
  if (status === "auto") {
    await db.delete(subscriptionOverrides).where(eq(subscriptionOverrides.merchantKey, merchantKey));
  } else if (["ignored", "cancelled", "confirmed"].includes(status)) {
    await db
      .insert(subscriptionOverrides)
      .values({ merchantKey, status, updatedAt: new Date() })
      .onConflictDoUpdate({ target: subscriptionOverrides.merchantKey, set: { status, updatedAt: new Date() } });
  }
  refresh();
}

export async function createTrip(form: FormData) {
  await requireSession();
  const name = String(form.get("name") ?? "").trim() || "Trip";
  const startDate = String(form.get("startDate"));
  const endDate = String(form.get("endDate"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) return;
  const [t] = await getDb().insert(trips).values({ name, startDate, endDate }).returning({ id: trips.id });
  redirect(`/trips/${t.id}`);
}

export async function deleteTrip(form: FormData) {
  await requireSession();
  await getDb().delete(trips).where(eq(trips.id, Number(form.get("tripId"))));
  redirect("/trips");
}

export async function tagToTrip(form: FormData) {
  await requireSession();
  const tripId = form.get("tripId") ? Number(form.get("tripId")) : null;
  const ids = form.getAll("txnId").map(String);
  if (ids.length) await getDb().update(transactions).set({ tripId }).where(inArray(transactions.transactionId, ids));
  refresh();
}

export async function updateTransaction(form: FormData) {
  await requireSession();
  const id = String(form.get("txnId"));
  const override = String(form.get("category") ?? "");
  const excluded = form.get("excluded") === "on";
  await getDb()
    .update(transactions)
    .set({ categoryOverride: override || null, excluded })
    .where(eq(transactions.transactionId, id));
  refresh();
}

export async function setSetAsideKind(form: FormData) {
  await requireSession();
  const kind = form.get("kind") === "monthly" ? "monthly" : "set_aside";
  await getDb().update(setAsides).set({ kind }).where(eq(setAsides.id, Number(form.get("id"))));
  refresh();
}

export async function updateTrip(form: FormData) {
  await requireSession();
  const id = Number(form.get("tripId"));
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || "Trip";
  const startDate = String(form.get("startDate"));
  const endDate = String(form.get("endDate"));
  if (!DATE.test(startDate) || !DATE.test(endDate) || endDate < startDate) return;
  await getDb().update(trips).set({ name, startDate, endDate }).where(eq(trips.id, id));
  refresh();
}

export async function addTripCost(form: FormData) {
  await requireSession();
  const tripId = Number(form.get("tripId"));
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  const amount = Number(form.get("amount"));
  const date = String(form.get("date"));
  if (!name || !DATE.test(date) || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return;
  await getDb().insert(tripCosts).values({ tripId, name, amount, date });
  refresh();
}

export async function removeTripCost(form: FormData) {
  await requireSession();
  await getDb()
    .delete(tripCosts)
    .where(and(eq(tripCosts.id, Number(form.get("id"))), eq(tripCosts.tripId, Number(form.get("tripId")))));
  refresh();
}
