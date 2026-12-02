import {
  pgTable,
  text,
  numeric,
  boolean,
  timestamp,
  date,
  integer,
  serial,
  index,
} from "drizzle-orm/pg-core";

const money = (name: string) =>
  numeric(name, { precision: 14, scale: 2, mode: "number" });

/** One row per bank login connected through Plaid ("Item" in Plaid terms). */
export const plaidItems = pgTable("plaid_items", {
  itemId: text("item_id").primaryKey(),
  accessTokenEnc: text("access_token_enc").notNull(),
  institutionId: text("institution_id"),
  institutionName: text("institution_name"),
  cursor: text("cursor"),
  status: text("status").notNull().default("ok"), // ok | login_required | error
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
});

export const accounts = pgTable("accounts", {
  accountId: text("account_id").primaryKey(),
  itemId: text("item_id")
    .notNull()
    .references(() => plaidItems.itemId, { onDelete: "cascade" }),
  name: text("name").notNull(),
  officialName: text("official_name"),
  mask: text("mask"),
  type: text("type").notNull(), // depository | credit | loan | investment | other
  subtype: text("subtype"),
  current: money("current"),
  available: money("available"),
  creditLimit: money("credit_limit"),
  currency: text("currency"),
  hidden: boolean("hidden").notNull().default(false),
  /** Money you've put away to grow: a high-yield savings account or investments. */
  growing: boolean("growing").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const trips = pgTable("trips", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Plaid convention: amount > 0 is money leaving the account, < 0 is money coming in. */
export const transactions = pgTable(
  "transactions",
  {
    transactionId: text("transaction_id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.accountId, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => plaidItems.itemId, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    currency: text("currency"),
    date: date("date").notNull(),
    authorizedDate: date("authorized_date"),
    name: text("name").notNull(),
    merchantName: text("merchant_name"),
    category: text("category"),
    categoryDetailed: text("category_detailed"),
    pending: boolean("pending").notNull().default(false),
    city: text("city"),
    region: text("region"),
    country: text("country"),
    channel: text("channel"), // online | in store | other
    logoUrl: text("logo_url"),
    categoryOverride: text("category_override"),
    /** Your own words for a charge, e.g. "Flight to Denver (paid Sam back)". Never touched by sync. */
    note: text("note"),
    /** You've looked at this charge (the "To review" queue). */
    reviewed: boolean("reviewed").notNull().default(false),
    excluded: boolean("excluded").notNull().default(false),
    tripId: integer("trip_id").references(() => trips.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("transactions_date_idx").on(t.date)],
);

/**
 * Manual money lines.
 * kind "set_aside": already spoken for (tuition, rent), subtracted from spending money.
 * kind "extra": money your banks don't report (e.g. a savings vault), added to cash.
 */
export const setAsides = pgTable("set_asides", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull().default("set_aside"),
  name: text("name").notNull(),
  amount: money("amount").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Bills that arrive by email before they're paid (e.g. a utility invoice). A matching bank payment marks one paid. */
export const bills = pgTable("bills", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  amount: money("amount").notNull(),
  issuedOn: date("issued_on", { mode: "string" }).notNull(),
  dueOn: date("due_on", { mode: "string" }).notNull(),
  /** How many people share it (1 = all yours). */
  split: integer("split").notNull().default(1),
  /** Paid automatically (e.g. rent autopay): no reminder unless it's well past due. */
  autopay: boolean("autopay").notNull().default(false),
  /** How many months of usage the bill covers (a catch-up utility bill can cover two). */
  covers: integer("covers").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Money the bank doesn't show, for the Semester tab: rent paid through a roommate, pay received in cash,
 * a payback. kind is "rent", "school", "travel" or "earned". Negative amounts are money paid back to you.
 */
export const ledgerEntries = pgTable("ledger_entries", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  amount: money("amount").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const budgets = pgTable("budgets", {
  category: text("category").primaryKey(),
  monthlyLimit: money("monthly_limit").notNull(),
});

export const subscriptionOverrides = pgTable("subscription_overrides", {
  merchantKey: text("merchant_key").primaryKey(),
  status: text("status").notNull(), // ignored | cancelled | confirmed
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const digestLog = pgTable("digest_log", {
  day: date("day").primaryKey(),
  subject: text("subject").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Trip costs paid outside the connected banks (a friend's card, cash, a card you didn't connect). */
export const tripCosts = pgTable("trip_costs", {
  id: serial("id").primaryKey(),
  tripId: integer("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amount: money("amount").notNull(),
  date: date("date").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Failed password attempts, for a simple lockout (5 wrong tries in 15 minutes). */
export const loginAttempts = pgTable("login_attempts", {
  id: serial("id").primaryKey(),
  /** Keyed hash of the caller's IP, never the IP itself. */
  ipHash: text("ip_hash").notNull().default(""),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

/** One self-set aim per Mon–Sun week, with an optional if-then plan. */
export const weeklyAims = pgTable("weekly_aims", {
  weekStart: date("week_start").primaryKey(),
  category: text("category"),
  amount: money("amount").notNull(),
  planIf: text("plan_if"),
  planThen: text("plan_then"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
