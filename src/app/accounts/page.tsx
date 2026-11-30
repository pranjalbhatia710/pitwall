import { Suspense } from "react";
import { connection } from "next/server";
import { getAccounts, getItems, getSetAsides } from "@/lib/queries";
import { balances } from "@/lib/analytics/digest";
import { usd } from "@/lib/money";
import { Empty, Section, Stat } from "@/components/charts";
import { ConnectBank, SubmitButton, TestDigestButton } from "@/components/client";
import { addSetAside, disconnectBank, logout, removeSetAside, setSetAsideKind, syncNow, toggleAccountHidden } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Accounts />
    </Suspense>
  );
}

async function Accounts() {
  await connection();
  const [items, accounts, lines] = await Promise.all([getItems(), getAccounts(), getSetAsides()]);
  const setAsides = lines.filter((l) => l.kind !== "extra");
  const extras = lines.filter((l) => l.kind === "extra");
  const reserved = setAsides.reduce((s, x) => s + x.amount, 0);
  const b = balances(accounts, reserved, extras.reduce((s, x) => s + x.amount, 0));
  const used = items.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Cash" value={usd(b.cash, { cents: false })} />
        <Stat label="Set aside" value={usd(b.setAside, { cents: false })} />
        <Stat label="Spending money" value={usd(b.spendable, { cents: false })} sub="cash − set aside − cards" />
        <Stat label="Net worth" value={usd(b.netWorth, { cents: false })} sub="everything, incl. investments" />
      </div>

      <Section title="Set aside">
        <p className="mb-3 text-sm text-ink-2">Money that&apos;s already spoken for, like tuition or next month&apos;s rent. It comes off your spending money, and rent and tuition payments never count as spending.</p>
        {setAsides.length ? (
          <ul className="mb-4 divide-y divide-[var(--hair)]">
            {setAsides.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-semibold">{x.name}</span>
                  <span className="ml-2 text-xs text-ink-2">{x.kind === "monthly" ? "kept aside every month" : "one-time"}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">
                    {usd(x.amount)}
                    {x.kind === "monthly" ? <span className="text-ink-2">/mo</span> : null}
                  </span>
                  <form action={setSetAsideKind}>
                    <input type="hidden" name="id" value={x.id} />
                    <input type="hidden" name="kind" value={x.kind === "monthly" ? "set_aside" : "monthly"} />
                    <SubmitButton className="btn text-xs" pendingText="…">{x.kind === "monthly" ? "Make one-time" : "Make monthly"}</SubmitButton>
                  </form>
                  <form action={removeSetAside}>
                    <input type="hidden" name="id" value={x.id} />
                    <SubmitButton className="btn text-xs" pendingText="…">{x.kind === "monthly" ? "Remove" : "Paid / remove"}</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form action={addSetAside} className="flex flex-wrap gap-2">
          <input className="input flex-1" name="name" placeholder="Tuition" required maxLength={60} />
          <input className="input w-36" name="amount" type="number" min="1" step="0.01" placeholder="12000" required />
          <select className="input" name="kind" defaultValue="set_aside">
            <option value="set_aside">One-time</option>
            <option value="monthly">Every month</option>
          </select>
          <SubmitButton pendingText="Adding…">Add</SubmitButton>
        </form>
      </Section>

      <Section title="Other money">
        <p className="mb-3 text-sm text-ink-2">Balances your banks don&apos;t report, like a savings vault. Added to your cash.</p>
        {extras.length ? (
          <ul className="mb-4 divide-y divide-[var(--hair)]">
            {extras.map((x) => (
              <li key={x.id} className="flex items-center justify-between py-2 text-sm">
                <span className="font-semibold">{x.name}</span>
                <span className="flex items-center gap-2">
                  <span className="num">{usd(x.amount)}</span>
                  <form action={removeSetAside}>
                    <input type="hidden" name="id" value={x.id} />
                    <SubmitButton className="btn text-xs" pendingText="…">Remove</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form action={addSetAside} className="flex flex-wrap gap-2">
          <input type="hidden" name="kind" value="extra" />
          <input className="input flex-1" name="name" placeholder="Revolut savings, 4% APY" required maxLength={60} />
          <input className="input w-36" name="amount" type="number" min="1" step="0.01" placeholder="550" required />
          <SubmitButton pendingText="Adding…">Add</SubmitButton>
        </form>
      </Section>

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
