import { Suspense } from "react";
import { connection } from "next/server";
import { getAccounts, getItems } from "@/lib/queries";
import { balances } from "@/lib/analytics/digest";
import { usd } from "@/lib/money";
import { Empty, Section, Stat } from "@/components/charts";
import { ConnectBank, SubmitButton, TestDigestButton } from "@/components/client";
import { disconnectBank, logout, syncNow, toggleAccountHidden } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Accounts />
    </Suspense>
  );
}

async function Accounts() {
  await connection();
  const [items, accounts] = await Promise.all([getItems(), getAccounts()]);
  const b = balances(accounts);
  const used = items.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Cash" value={usd(b.cash, { cents: false })} />
        <Stat label="Cards owed" value={usd(b.creditOwed, { cents: false })} />
        <Stat label="Investments" value={usd(b.investments, { cents: false })} />
        <Stat label="Net worth" value={usd(b.netWorth, { cents: false })} sub="cash + investments − cards − loans" />
      </div>

      <Section title="Banks" action={<span className="text-xs text-ink-2">{used} of 10 free Plaid connections used</span>}>
        {items.length === 0 ? <Empty>No banks connected yet.</Empty> : null}
        <ul className="divide-y divide-[var(--hair)]">
          {items.map((i) => (
            <li key={i.itemId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-medium">{i.institutionName ?? "Bank"}</span>
                  <span className="ml-2 text-xs text-ink-2">
                    {i.status === "ok" ? `synced ${i.lastSyncedAt ? i.lastSyncedAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "never"}` : i.status === "login_required" ? "needs you to log in again" : "sync error"}
                  </span>
                  {i.error && i.status !== "ok" ? <div className="text-xs text-ink-2">{i.error}</div> : null}
                </div>
                <div className="flex items-center gap-2">
                  {i.status !== "ok" ? <ConnectBank itemId={i.itemId} label="Reconnect" /> : null}
                  <form action={disconnectBank}>
                    <input type="hidden" name="itemId" value={i.itemId} />
                    <SubmitButton className="btn text-xs" pendingText="Removing…">Disconnect</SubmitButton>
                  </form>
                </div>
              </div>
              <ul className="mt-2 space-y-1">
                {accounts
                  .filter((a) => a.institution === i.institutionName)
                  .map((a) => (
                    <li key={a.id} className={`flex items-center justify-between gap-2 text-sm ${a.hidden ? "opacity-50" : ""}`}>
                      <span>
                        {a.name} {a.mask ? <span className="text-ink-2">··{a.mask}</span> : null} <span className="text-xs text-ink-2">{a.subtype ?? a.type}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="num">{usd(a.current ?? 0)}</span>
                        <form action={toggleAccountHidden}>
                          <input type="hidden" name="accountId" value={a.id} />
                          <input type="hidden" name="hidden" value={String(a.hidden)} />
                          <SubmitButton className="btn text-xs">{a.hidden ? "Show" : "Hide"}</SubmitButton>
                        </form>
                      </span>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-hair pt-4">
          <ConnectBank />
          <form action={syncNow}>
            <SubmitButton pendingText="Syncing…">Sync now</SubmitButton>
          </form>
          <TestDigestButton />
        </div>
      </Section>
      <form action={logout}>
        <button className="text-sm font-semibold text-ink-2 underline hover:text-ink">Log out</button>
      </form>
    </div>
  );
}
