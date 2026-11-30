import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import type { AccountBase, Transaction, RemovedTransaction } from "plaid/legacy";
import { getDb, schema } from "./db";
import { assertCanEncrypt, decrypt, encrypt } from "./crypto";
import { plaid, plaidErrorInfo } from "./plaid";

const { plaidItems, accounts, transactions } = schema;

function txnRow(t: Transaction, itemId: string) {
  return {
    transactionId: t.transaction_id,
    accountId: t.account_id,
    itemId,
    amount: t.amount,
    currency: t.iso_currency_code ?? t.unofficial_currency_code ?? null,
    date: t.date,
    authorizedDate: t.authorized_date ?? null,
    name: t.name,
    merchantName: t.merchant_name ?? t.counterparties?.[0]?.name ?? null,
    category: t.personal_finance_category?.primary ?? null,
    categoryDetailed: t.personal_finance_category?.detailed ?? null,
    pending: t.pending,
    city: t.location?.city ?? null,
    region: t.location?.region ?? null,
    country: t.location?.country ?? null,
    channel: t.payment_channel ?? null,
    logoUrl: t.logo_url ?? t.counterparties?.[0]?.logo_url ?? null,
  };
}

async function upsertAccounts(itemId: string, list: AccountBase[]) {
  const db = getDb();
  for (const a of list) {
    const row = {
      accountId: a.account_id,
      itemId,
      name: a.name,
      officialName: a.official_name ?? null,
      mask: a.mask ?? null,
      type: String(a.type),
      subtype: a.subtype ? String(a.subtype) : null,
      current: a.balances.current ?? null,
      available: a.balances.available ?? null,
      creditLimit: a.balances.limit ?? null,
      currency: a.balances.iso_currency_code ?? null,
      updatedAt: new Date(),
    };
    await db
      .insert(accounts)
      .values(row)
      .onConflictDoUpdate({
        target: accounts.accountId,
        set: { ...row, accountId: undefined, itemId: undefined },
      });
  }
}

async function upsertTxns(itemId: string, list: Transaction[]) {
  if (!list.length) return;
  const db = getDb();
  const rows = list.map((t) => txnRow(t, itemId));
  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(transactions)
      .values(rows.slice(i, i + 200))
      .onConflictDoUpdate({
        target: transactions.transactionId,
        // Keep the user's own edits (override/excluded/trip) on update.
        set: {
          amount: sql`excluded.amount`,
          date: sql`excluded.date`,
          authorizedDate: sql`excluded.authorized_date`,
          name: sql`excluded.name`,
          merchantName: sql`excluded.merchant_name`,
          category: sql`excluded.category`,
          categoryDetailed: sql`excluded.category_detailed`,
          pending: sql`excluded.pending`,
          city: sql`excluded.city`,
          region: sql`excluded.region`,
          country: sql`excluded.country`,
          channel: sql`excluded.channel`,
          logoUrl: sql`excluded.logo_url`,
        },
      });
  }
}

export type SyncResult = { itemId: string; added: number; modified: number; removed: number; error?: string };

export async function syncItem(itemId: string): Promise<SyncResult> {
  const db = getDb();
  const [item] = await db.select().from(plaidItems).where(eq(plaidItems.itemId, itemId));
  if (!item) throw new Error(`Unknown item ${itemId}`);
  let accessToken: string;
  try {
    accessToken = decrypt(item.accessTokenEnc);
  } catch {
    // One unreadable token (e.g. after a key change) must not stop the other banks from syncing.
    await db.update(plaidItems).set({ status: "error", error: "Can't read this bank's saved key. Reconnect it." }).where(eq(plaidItems.itemId, itemId));
    return { itemId, added: 0, modified: 0, removed: 0, error: "unreadable token" };
  }

  const startCursor = item.cursor ?? undefined;
  let attempt = 0;
  while (true) {
    let cursor = startCursor;
    const added: Transaction[] = [];
    const modified: Transaction[] = [];
    const removed: RemovedTransaction[] = [];
    let accountList: AccountBase[] = [];
    try {
      let hasMore = true;
      while (hasMore) {
        const res = await plaid().transactionsSync({ access_token: accessToken, cursor, count: 500 });
        added.push(...res.data.added);
        modified.push(...res.data.modified);
        removed.push(...res.data.removed);
        accountList = res.data.accounts?.length ? res.data.accounts : accountList;
        hasMore = res.data.has_more;
        cursor = res.data.next_cursor;
      }
      // Fresh balances (cached balances are free on the Trial plan).
      const acc = await plaid().accountsGet({ access_token: accessToken });
      await upsertAccounts(itemId, acc.data.accounts.length ? acc.data.accounts : accountList);
      await upsertTxns(itemId, [...added, ...modified]);
      // When a pending charge posts, Plaid gives it a new id. Carry your edits (category, note, trip, hidden) over.
      for (const t of added) {
        if (!t.pending_transaction_id) continue;
        await db.execute(sql`
          update transactions as n set
            category_override = coalesce(n.category_override, o.category_override),
            note = coalesce(n.note, o.note),
            trip_id = coalesce(n.trip_id, o.trip_id),
            excluded = n.excluded or o.excluded,
            reviewed = n.reviewed or o.reviewed
          from transactions as o
          where n.transaction_id = ${t.transaction_id} and o.transaction_id = ${t.pending_transaction_id}`);
      }
      const removedIds = removed.map((r) => r.transaction_id).filter(Boolean) as string[];
      if (removedIds.length) await db.delete(transactions).where(inArray(transactions.transactionId, removedIds));
      await db
        .update(plaidItems)
        .set({ cursor: cursor ?? null, lastSyncedAt: new Date(), status: "ok", error: null })
        .where(eq(plaidItems.itemId, itemId));
      return { itemId, added: added.length, modified: modified.length, removed: removedIds.length };
    } catch (e) {
      const info = plaidErrorInfo(e);
      // Plaid asks you to restart pagination from the original cursor if data changed mid-sync.
      if (info.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt++ < 3) continue;
      const status = info.code === "ITEM_LOGIN_REQUIRED" || info.code === "PENDING_EXPIRATION" ? "login_required" : "error";
      await db.update(plaidItems).set({ status, error: info.message }).where(eq(plaidItems.itemId, itemId));
      return { itemId, added: 0, modified: 0, removed: 0, error: info.message };
    }
  }
}

export async function syncAll(): Promise<SyncResult[]> {
  const db = getDb();
  const items = await db.select({ itemId: plaidItems.itemId }).from(plaidItems);
  const out: SyncResult[] = [];
  for (const i of items) out.push(await syncItem(i.itemId));
  return out;
}

export async function connectItem(publicToken: string, institution?: { id?: string; name?: string }) {
  const db = getDb();
  // Check everything we need BEFORE Plaid creates the connection: on the Trial plan every one counts.
  assertCanEncrypt();
  await db.select({ n: plaidItems.itemId }).from(plaidItems).limit(1);

  const ex = await plaid().itemPublicTokenExchange({ public_token: publicToken });
  const { access_token, item_id } = ex.data;
  try {
    const enc = encrypt(access_token);
    await db
      .insert(plaidItems)
      .values({
        itemId: item_id,
        accessTokenEnc: enc,
        institutionId: institution?.id ?? null,
        institutionName: institution?.name ?? null,
      })
      .onConflictDoUpdate({ target: plaidItems.itemId, set: { accessTokenEnc: enc, status: "ok", error: null } });
  } catch (e) {
    // Don't leave an orphaned connection at Plaid if we couldn't save it.
    await plaid()
      .itemRemove({ access_token })
      .catch((err) => console.error("[pitwall] cleanup itemRemove failed:", plaidErrorInfo(err).code));
    throw e;
  }
  return syncItem(item_id);
}

export async function removeItem(itemId: string) {
  const db = getDb();
  const [item] = await db.select().from(plaidItems).where(eq(plaidItems.itemId, itemId));
  if (!item) return;
  try {
    await plaid().itemRemove({ access_token: decrypt(item.accessTokenEnc) });
  } catch (e) {
    const code = plaidErrorInfo(e).code;
    // Only forget the bank here if Plaid already has. Otherwise the connection would stay live at Plaid with no way to remove it.
    if (code !== "ITEM_NOT_FOUND" && code !== "INVALID_ACCESS_TOKEN") {
      await db.update(plaidItems).set({ status: "error", error: `Couldn't disconnect at Plaid (${code}). Nothing was deleted; try again.` }).where(eq(plaidItems.itemId, itemId));
      return;
    }
  }
  await db.delete(plaidItems).where(eq(plaidItems.itemId, itemId));
}

export async function accessTokenFor(itemId: string) {
  const db = getDb();
  const [item] = await db.select().from(plaidItems).where(eq(plaidItems.itemId, itemId));
  return item ? decrypt(item.accessTokenEnc) : null;
}
