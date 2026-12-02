import { Suspense } from "react";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { balances, isSavingsAccount } from "@/lib/analytics/digest";
import { monthOfSpending, moveStep, movable, nice } from "@/lib/analytics/nextMove";
import { usd } from "@/lib/money";
import { Empty, PageTitle, Section } from "@/components/charts";
import { todayIn } from "@/lib/dates";
import Link from "next/link";
import { housingBetween } from "@/lib/analytics/housing";
import { termOf } from "@/lib/analytics/semester";
import { ConnectBank, SubmitButton, TestDigestButton } from "@/components/client";
import { addSetAside, disconnectBank, logout, removeSetAside, syncNow, toggleAccountGrowing, toggleAccountHidden } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Accounts />
    </Suspense>
  );
}

async function Accounts() {
  await connection();
  await requirePageSession();
  const { items, accounts, txns, today, held, heldTotal, extras, extraCash, rent } = await loadOverview();
  const b = balances(accounts, heldTotal, extraCash);
  // The same sum the next move uses, shown line by line so the number on Home is never a mystery.
  const m = movable(accounts, heldTotal, monthOfSpending(txns, today));
  const step = moveStep(m.amount);
  const shown = accounts.filter((a) => !a.hidden);
  const earningAccounts = shown.filter((a) => a.growing);
  const idleAccounts = shown.filter((a) => a.type === "depository" && !a.growing && isSavingsAccount(a));
  const bal = (a: (typeof accounts)[number]) => (a.type === "depository" ? (a.available ?? a.current) : a.current) ?? 0;
  const $ = (n: number) => usd(n, { cents: false });
  const used = items.length;
  const term = termOf(today);
  const rentThisTerm = housingBetween(rent, term.start, term.end).paidTotal;

  const synced = (d: Date | null) => {
    if (!d) return "never synced";
    const tz = process.env.TZ_NAME || "America/Indiana/Indianapolis";
    const day = d.toLocaleDateString("en-CA", { timeZone: tz }) === todayIn() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
    return `synced ${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}`;
  };

  return (
    <div className="space-y-5">
      <PageTitle sub={b.idle > 0 ? `${$(b.idle)} of it is sitting idle, not earning interest.` : "All of it is earning."}>{`${$(b.savings)} in savings.`}</PageTitle>

      <Section title="Savings">
        <div className="flex justify-between gap-3 text-sm font-bold">
          <span>Earning interest</span>
          <span className="num">{$(b.putAway)}</span>
        </div>
        <ul className="mt-1 mb-3 space-y-1 text-sm">
          {earningAccounts.map((a) => (
            <li key={a.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{nice(a.name)}</span>
              <span className="num shrink-0">{$(bal(a))}</span>
            </li>
          ))}
          {extras.map((x) => (
            <li key={`x${x.id}`} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate">
                {x.name} <span className="text-xs text-ink-2">typed in</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="num">{$(x.amount)}</span>
                <form action={removeSetAside}>
                  <input type="hidden" name="id" value={x.id} />
                  <SubmitButton className="btn press text-xs" pendingText="…">
                    Remove
                  </SubmitButton>
                </form>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex justify-between gap-3 border-t-2 border-dashed border-[var(--hair)] pt-3 text-sm font-bold">
          <span>Sitting idle</span>
          <span className="num">{$(b.idle)}</span>
        </div>
        <ul className="mt-1 space-y-1 text-sm">
          {idleAccounts.length ? (
            idleAccounts.map((a) => (
              <li key={a.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{nice(a.name)}</span>
                <span className="num shrink-0">{$(bal(a))}</span>
              </li>
            ))
          ) : (
            <li className="text-ink-2">Nothing idle.</li>
          )}
        </ul>
        <details className="mt-3">
          <summary className="press cursor-pointer list-none text-sm font-semibold underline">Add savings your bank doesn&apos;t show</summary>
          <form action={addSetAside} className="mt-2 flex flex-wrap gap-2">
            <input type="hidden" name="kind" value="extra" />
            <input className="input w-full sm:w-auto sm:flex-1" name="name" placeholder="Savings vault, 4% APY" required maxLength={60} aria-label="Where it is" />
            <input className="input w-32" name="amount" type="number" min="1" step="0.01" placeholder="500" required aria-label="Amount" />
            <SubmitButton pendingText="Adding…">Add</SubmitButton>
          </form>
        </details>
        <p className="mt-3 text-xs text-ink-2">Idle means a savings account not earning interest. Tap &ldquo;Mark as earning&rdquo; on an account under Banks. pitwall never moves money or picks investments.</p>
      </Section>

      <Section title="Ready to move">
        <dl className="num space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt>Cash not earning interest</dt>
            <dd>{$(m.notPutAway)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>− Held for rent and tuition</dt>
            <dd>{$(m.held)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>− On cards</dt>
            <dd>{$(m.owed)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>− A month of spending</dt>
            <dd>{$(m.buffer)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t-2 border-ink pt-1.5 font-bold">
            <dt>Ready to move</dt>
            <dd>{$(m.amount)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm">
          {step >= 100 && m.from
            ? `Your next move: move ${$(step)} from ${nice(m.from.name)} to ${m.to ? nice(m.to.name) : "a high-yield savings account"}.`
            : "Nothing ready to move yet."}
        </p>
        {b.creditOwed < 0 ? <p className="mt-1 text-xs text-ink-2">Card credit of {$(-b.creditOwed)} isn&apos;t counted as cash.</p> : null}
      </Section>

      <Section title="Held for rent and tuition">
        <p className="mb-3 text-sm text-ink-2">Never counted as spent, never counted as put away.</p>
        {held.length ? (
          <ul className="mb-4 divide-y divide-[var(--hair)]">
            {held.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-semibold">{x.name}</span>
                  {x.kind === "monthly" ? <span className="ml-2 text-xs text-ink-2">held every month</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">
                    {$(x.amount)}
                    {x.kind === "monthly" ? <span className="text-ink-2">/mo</span> : null}
                  </span>
                  <form action={removeSetAside}>
                    <input type="hidden" name="id" value={x.id} />
                    <SubmitButton className="btn press text-xs" pendingText="…">Remove</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <Link href="/semester#rent" className="press mb-3 flex min-h-11 items-center justify-between gap-3 border-y-2 border-dashed border-[var(--hair)] text-sm">
          <span className="font-semibold">Rent paid this semester</span>
          <span className="text-ink-2">
            {usd(rentThisTerm, { cents: false })} <span aria-hidden>›</span>
          </span>
        </Link>
        <form action={addSetAside} className="flex flex-wrap gap-2">
          <input className="input w-full sm:w-auto sm:flex-1" name="name" placeholder="Tuition" required maxLength={60} aria-label="What it's for" />
          <input className="input w-32" name="amount" type="number" min="1" step="0.01" placeholder="12000" required aria-label="Amount" />
          <select className="input" name="kind" defaultValue="set_aside" aria-label="How often">
            <option value="set_aside">One-time</option>
            <option value="monthly">Every month</option>
          </select>
          <SubmitButton pendingText="Adding…">Add</SubmitButton>
        </form>
      </Section>

      <Section title="Banks" action={<span className="text-xs text-ink-2">{used} of 10 free Plaid connections used</span>}>
        {items.length === 0 ? <Empty>No banks yet.</Empty> : null}
        <ul className="divide-y divide-[var(--hair)]">
          {items.map((i) => (
            <li key={i.itemId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-semibold">{i.institutionName ?? "Bank"}</span>
                  <span className="ml-2 text-xs text-ink-2">
                    {i.status === "ok" ? synced(i.lastSyncedAt) : i.status === "login_required" ? "needs you to log in again" : "sync error"}
                  </span>
                  {i.error && i.status !== "ok" ? <div className="text-xs text-ink-2">{i.error}</div> : null}
                </div>
                <div className="flex items-center gap-2">
                  {i.status !== "ok" ? <ConnectBank itemId={i.itemId} label="Reconnect" /> : null}
                  <details className="relative">
                    <summary className="btn press list-none text-xs">Disconnect…</summary>
                    <div className="card absolute right-0 z-20 mt-2 w-64 p-3 text-xs">
                      <p className="mb-2 text-ink-2">Removes this bank and its charges here. Free Plaid still counts it toward your 10 connections.</p>
                      <form action={disconnectBank}>
                        <input type="hidden" name="itemId" value={i.itemId} />
                        <SubmitButton className="btn press text-xs" pendingText="Removing…">Yes, disconnect</SubmitButton>
                      </form>
                    </div>
                  </details>
                </div>
              </div>
              <ul className="mt-2 space-y-1">
                {accounts
                  .filter((a) => a.institution === i.institutionName)
                  .map((a) => (
                    <li key={a.id} className={`py-1.5 text-sm ${a.hidden ? "opacity-50" : ""}`}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0">
                          {a.name} {a.mask ? <span className="text-ink-2">··{a.mask}</span> : null} <span className="text-xs text-ink-2">{a.subtype ?? a.type}</span>
                        </span>
                        <span className="num shrink-0">{usd((a.type === "depository" ? (a.available ?? a.current) : a.current) ?? 0)}</span>
                      </div>
                      <div className="mt-1.5 flex justify-end gap-2">
                        {a.type === "depository" || a.type === "investment" ? (
                          <form action={toggleAccountGrowing}>
                            <input type="hidden" name="accountId" value={a.id} />
                            <input type="hidden" name="growing" value={String(!!a.growing)} />
                            <SubmitButton className={`btn press whitespace-nowrap text-xs ${a.growing ? "bg-mint" : ""}`} pendingText="…">
                              {a.growing ? "Earning ✓" : "Mark as earning"}
                            </SubmitButton>
                          </form>
                        ) : null}
                        <form action={toggleAccountHidden}>
                          <input type="hidden" name="accountId" value={a.id} />
                          <input type="hidden" name="hidden" value={String(a.hidden)} />
                          <SubmitButton className="btn press text-xs">{a.hidden ? "Show" : "Hide"}</SubmitButton>
                        </form>
                      </div>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-hair pt-4">
          <ConnectBank />
          <p className="w-full text-xs text-ink-2">Connecting a bank? Do it in your browser, not the installed app, so the bank can send you back.</p>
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
