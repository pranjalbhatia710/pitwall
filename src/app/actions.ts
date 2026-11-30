"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { SESSION_COOKIE, SESSION_DAYS, createSessionValue, passwordMatches } from "@/lib/session";
import { removeItem, syncAll } from "@/lib/sync";
import { makeDigest } from "@/lib/overview";
import { sendDigestEmail } from "@/lib/email";
import { SPENDING_CATEGORIES } from "@/lib/money";

const { budgets, subscriptionOverrides, trips, transactions, accounts, setAsides } = schema;

export async function login(_prev: string | null, form: FormData): Promise<string | null> {
  const pw = String(form.get("password") ?? "");
  if (!passwordMatches(pw)) return "Wrong password.";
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
  await syncAll();
  refresh();
}

export async function sendTestDigest(): Promise<string> {
  const d = await makeDigest();
  const r = await sendDigestEmail(d);
  return r.sent ? `Sent: "${d.subject}"` : `Not sent: ${r.reason}`;
}

export async function disconnectBank(form: FormData) {
  await removeItem(String(form.get("itemId")));
  refresh();
}

export async function toggleAccountHidden(form: FormData) {
  const id = String(form.get("accountId"));
  const hidden = form.get("hidden") === "true";
  await getDb().update(accounts).set({ hidden: !hidden }).where(eq(accounts.accountId, id));
  refresh();
}

export async function addSetAside(form: FormData) {
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  const amount = Number(form.get("amount"));
  const kind = form.get("kind") === "extra" ? "extra" : "set_aside";
  if (!name || !Number.isFinite(amount) || amount <= 0) return;
  await getDb().insert(setAsides).values({ name, amount, kind });
  refresh();
}

export async function removeSetAside(form: FormData) {
  await getDb().delete(setAsides).where(eq(setAsides.id, Number(form.get("id"))));
  refresh();
}

export async function saveBudget(form: FormData) {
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
  await getDb().delete(budgets).where(eq(budgets.category, String(form.get("category"))));
  refresh();
}

export async function setSubscriptionStatus(form: FormData) {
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
  const name = String(form.get("name") ?? "").trim() || "Trip";
  const startDate = String(form.get("startDate"));
  const endDate = String(form.get("endDate"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) return;
  const [t] = await getDb().insert(trips).values({ name, startDate, endDate }).returning({ id: trips.id });
  redirect(`/trips/${t.id}`);
}

export async function deleteTrip(form: FormData) {
  await getDb().delete(trips).where(eq(trips.id, Number(form.get("tripId"))));
  redirect("/trips");
}

export async function tagToTrip(form: FormData) {
  const tripId = form.get("tripId") ? Number(form.get("tripId")) : null;
  const ids = form.getAll("txnId").map(String);
  if (ids.length) await getDb().update(transactions).set({ tripId }).where(inArray(transactions.transactionId, ids));
  refresh();
}

export async function updateTransaction(form: FormData) {
  const id = String(form.get("txnId"));
  const override = String(form.get("category") ?? "");
  const excluded = form.get("excluded") === "on";
  await getDb()
    .update(transactions)
    .set({ categoryOverride: override || null, excluded })
    .where(eq(transactions.transactionId, id));
  refresh();
}
