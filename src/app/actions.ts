"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { createHmac } from "node:crypto";
import { and, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { SESSION_COOKIE, SESSION_DAYS, createSessionValue, passwordMatches } from "@/lib/session";
import { removeItem, syncAll } from "@/lib/sync";
import { makeDigest } from "@/lib/overview";
import { sendDigestEmail } from "@/lib/email";
import { CATEGORY_LABELS } from "@/lib/money";
const CATEGORY_KEYS = new Set(Object.keys(CATEGORY_LABELS));
import { requireSession } from "@/lib/auth";
import { startOfWeek, todayIn } from "@/lib/dates";

const { subscriptionOverrides, trips, transactions, accounts, setAsides, tripCosts, loginAttempts, weeklyAims, bills, ledgerEntries } = schema;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE = { test: (d: string) => DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d) };
/** Form ids must be positive integers. */
function idOf(form: FormData, key: string): number | null {
  const n = Number(form.get(key));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function login(_prev: string | null, form: FormData): Promise<string | null> {
  const pw = String(form.get("password") ?? "").slice(0, 200);
  const db = getDb();
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const ipHash = createHmac("sha256", "pitwall-login").update(ip).digest("hex").slice(0, 32);
  const since = new Date(Date.now() - 15 * 60_000);
  // Record the try first, then count: parallel guesses can't all slip under the limit.
  const [{ id }] = await db.insert(loginAttempts).values({ ipHash }).returning({ id: loginAttempts.id });
  const [{ mine, all }] = await db
    .select({
      mine: sql<number>`count(*) filter (where ${loginAttempts.ipHash} = ${ipHash})::int`,
      all: sql<number>`count(*)::int`,
    })
    .from(loginAttempts)
    .where(gt(loginAttempts.at, since));
  if (mine > 5 || all > 100) {
    await db.delete(loginAttempts).where(eq(loginAttempts.id, id));
    return "Too many tries. Wait 15 minutes.";
  }
  if (!passwordMatches(pw)) {
    await new Promise((r) => setTimeout(r, 800));
    return "Wrong password.";
  }
  await db.delete(loginAttempts).where(or(eq(loginAttempts.ipHash, ipHash), lt(loginAttempts.at, new Date(Date.now() - 86_400_000))));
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
  const itemId = String(form.get("itemId") ?? "").slice(0, 100);
  if (!itemId) return;
  await removeItem(itemId);
  refresh();
}

export async function toggleAccountHidden(form: FormData) {
  await requireSession();
  const id = String(form.get("accountId") ?? "").slice(0, 100);
  if (!id) return;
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
  const id = idOf(form, "id");
  if (!id) return;
  await getDb().delete(setAsides).where(eq(setAsides.id, id));
  refresh();
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A bill from email (e.g. the utility invoice), so the tracker knows it's owed before it's paid. */
export async function addBill(form: FormData) {
  await requireSession();
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || "Utility bill";
  const amount = Number(form.get("amount"));
  const dueOn = String(form.get("dueOn") ?? "");
  const issuedRaw = String(form.get("issuedOn") ?? "");
  const split = Math.min(8, Math.max(1, Math.round(Number(form.get("split")) || 1)));
  const autopay = form.get("autopay") === "on";
  const covers = Math.min(6, Math.max(1, Math.round(Number(form.get("covers")) || 1)));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000 || !ISO_DAY.test(dueOn)) return;
  const issuedOn = ISO_DAY.test(issuedRaw) && issuedRaw <= dueOn ? issuedRaw : dueOn;
  await getDb().insert(bills).values({ name, amount, issuedOn, dueOn, split, autopay, covers });
  refresh();
}

export async function removeBill(form: FormData) {
  await requireSession();
  const id = idOf(form, "id");
  if (!id) return;
  await getDb().delete(bills).where(eq(bills.id, id));
  refresh();
}

const ENTRY_KINDS = new Set(["rent", "school", "travel", "earned"]);

/** Money the bank doesn't show (Semester tab). A minus amount is money paid back to you. */
export async function addLedgerEntry(form: FormData) {
  await requireSession();
  const kind = String(form.get("kind") ?? "");
  const name = String(form.get("name") ?? "").trim().slice(0, 60);
  const amount = Number(form.get("amount"));
  const date = String(form.get("date") ?? "");
  if (!ENTRY_KINDS.has(kind) || !name || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000 || !ISO_DAY.test(date)) return;
  await getDb().insert(ledgerEntries).values({ kind, name, amount, date });
  refresh();
}

export async function removeLedgerEntry(form: FormData) {
  await requireSession();
  const id = idOf(form, "id");
  if (!id) return;
  await getDb().delete(ledgerEntries).where(eq(ledgerEntries.id, id));
  refresh();
}

export async function setSubscriptionStatus(form: FormData) {
  await requireSession();
  const merchantKey = String(form.get("key") ?? "").slice(0, 200);
  if (!merchantKey) return;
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
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || "Trip";
  const startDate = String(form.get("startDate"));
  const endDate = String(form.get("endDate"));
  if (!DATE.test(startDate) || !DATE.test(endDate) || endDate < startDate) return;
  const [t] = await getDb().insert(trips).values({ name, startDate, endDate }).returning({ id: trips.id });
  redirect(`/trips/${t.id}`);
}

export async function deleteTrip(form: FormData) {
  await requireSession();
  const id = idOf(form, "tripId");
  if (!id) return;
  await getDb().delete(trips).where(eq(trips.id, id));
  redirect("/trips");
}

export async function tagToTrip(form: FormData) {
  await requireSession();
  const tripId = form.get("tripId") ? idOf(form, "tripId") : null;
  if (form.get("tripId") && !tripId) return;
  const ids = form.getAll("txnId").map(String).filter((x) => x.length <= 100).slice(0, 500);
  if (ids.length) await getDb().update(transactions).set({ tripId }).where(inArray(transactions.transactionId, ids));
  refresh();
}

export async function updateTransaction(form: FormData) {
  await requireSession();
  const id = String(form.get("txnId") ?? "").slice(0, 100);
  if (!id) return;
  const override = String(form.get("category") ?? "");
  const excluded = form.get("excluded") === "on";
  const note = String(form.get("note") ?? "").trim().slice(0, 80) || null;
  if (override && !CATEGORY_KEYS.has(override)) return;
  await getDb()
    .update(transactions)
    .set({ categoryOverride: override || null, excluded, note })
    .where(eq(transactions.transactionId, id));
  refresh();
}

export async function setSetAsideKind(form: FormData) {
  await requireSession();
  const kind = form.get("kind") === "monthly" ? "monthly" : "set_aside";
  const id = idOf(form, "id");
  if (!id) return;
  await getDb().update(setAsides).set({ kind }).where(eq(setAsides.id, id));
  refresh();
}

export async function updateTrip(form: FormData) {
  await requireSession();
  const id = idOf(form, "tripId");
  if (!id) return;
  const name = String(form.get("name") ?? "").trim().slice(0, 60) || "Trip";
  const startDate = String(form.get("startDate"));
  const endDate = String(form.get("endDate"));
  if (!DATE.test(startDate) || !DATE.test(endDate) || endDate < startDate) return;
  await getDb().update(trips).set({ name, startDate, endDate }).where(eq(trips.id, id));
  refresh();
}

export async function addTripCost(form: FormData) {
  await requireSession();
  const tripId = idOf(form, "tripId");
  if (!tripId) return;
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
    .where(and(eq(tripCosts.id, idOf(form, "id") ?? -1), eq(tripCosts.tripId, idOf(form, "tripId") ?? -1)));
  refresh();
}

export async function saveWeeklyAim(form: FormData) {
  await requireSession();
  const weekStart = startOfWeek(todayIn());
  // One line for the whole week (no per-category aims); it carries forward until changed.
  const category = null;
  const amount = Number(form.get("amount"));
  if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) return;
  const planIf = String(form.get("planIf") ?? "").trim().slice(0, 80) || null;
  const planThen = String(form.get("planThen") ?? "").trim().slice(0, 80) || null;
  const row = { category, amount, planIf: planIf && planThen ? planIf : null, planThen: planIf && planThen ? planThen : null };
  await getDb().insert(weeklyAims).values({ weekStart, ...row }).onConflictDoUpdate({ target: weeklyAims.weekStart, set: row });
  refresh();
}

/** Back to "what comes in" as the line. Aims carry forward, so every saved one goes. */
export async function clearWeeklyAim() {
  await requireSession();
  await getDb().delete(weeklyAims);
  refresh();
}

export async function toggleAccountGrowing(form: FormData) {
  await requireSession();
  const id = String(form.get("accountId") ?? "").slice(0, 100);
  if (!id) return;
  await getDb().update(accounts).set({ growing: form.get("growing") !== "true" }).where(eq(accounts.accountId, id));
  refresh();
}

/** One goal: how much to put away to grow. Saving replaces it; an empty amount removes it. */
export async function saveGoal(form: FormData) {
  await requireSession();
  const amount = Number(form.get("amount"));
  const db = getDb();
  await db.delete(setAsides).where(eq(setAsides.kind, "goal"));
  if (Number.isFinite(amount) && amount >= 1 && amount <= 10_000_000) {
    await db.insert(setAsides).values({ kind: "goal", name: "Put away", amount });
  }
  refresh();
}

/** Mark charges as looked at. */
export async function reviewCharges(form: FormData) {
  await requireSession();
  const ids = form.getAll("txnId").map(String).filter((x) => x.length <= 100).slice(0, 200);
  if (ids.length) await getDb().update(transactions).set({ reviewed: true }).where(inArray(transactions.transactionId, ids));
  refresh();
}
