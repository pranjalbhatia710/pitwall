import { Suspense } from "react";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { balances } from "@/lib/analytics/digest";
import { goalStep, monthOfSpending, movable, nice } from "@/lib/analytics/nextMove";
import { usd } from "@/lib/money";
import { Empty, PageTitle, Section } from "@/components/charts";
import { prettyDate, todayIn } from "@/lib/dates";
import { ConnectBank, SubmitButton, TestDigestButton } from "@/components/client";
import { addBill, addSetAside, disconnectBank, logout, removeBill, removeSetAside, saveGoal, syncNow, toggleAccountGrowing, toggleAccountHidden } from "../actions";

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
  const { items, accounts, txns, today, held, heldTotal, extras, extraCash, goal, rent } = await loadOverview();
  const b = balances(accounts, heldTotal, extraCash);
  // The same sum the next move uses, shown line by line so the number on Home is never a mystery.
  const m = movable(accounts, heldTotal, monthOfSpending(txns, today));
  const step = goal ? goalStep(goal.amount, b.putAway, m.amount) : 0;
  const $ = (n: number) => usd(n, { cents: false });
  const used = items.length;

  const synced = (d: Date | null) => {
    if (!d) return "never synced";
    const tz = process.env.TZ_NAME || "America/Indiana/Indianapolis";
    const day = d.toLocaleDateString("en-CA", { timeZone: tz }) === todayIn() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
    return `synced ${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}`;
  };

  return (
    <div className="space-y-5">
      <PageTitle sub={goal ? "Counting the accounts you marked, plus balances you typed in." : "Pick a number to move into a high-yield savings account or investments."}>
        {goal ? `You've put away ${$(b.putAway)} of ${$(goal.amount)}.` : "How much do you want to put away?"}
      </PageTitle>

      <Section title="Put away">
        {goal ? (
          <>
            <div className="track">
              <div className="bg-bar grow-x" style={{ width: `${Math.min(100, Math.max(b.putAway > 0 ? 2 : 0, (b.putAway / goal.amount) * 100))}%` }} />
            </div>
            <p className="mt-2 text-sm">{b.putAway >= goal.amount ? "Goal reached." : `${$(goal.amount - b.putAway)} to go.`}</p>
          </>
        ) : null}
        <form action={saveGoal} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Goal</span>
          <input className="input w-32" name="amount" type="number" min="1" step="1" defaultValue={goal?.amount ?? 8000} aria-label="Goal amount" />
          <SubmitButton pendingText="Saving…">{goal ? "Update" : "Set goal"}</SubmitButton>
        </form>
        {extras.length ? (
          <ul className="mt-4 divide-y divide-[var(--hair)] border-t-2 border-dashed border-[var(--hair)]">
            {extras.map((x) => (
              <li key={x.id} className="flex items-center justify-between py-2 text-sm">
                <span className="font-semibold">{x.name}</span>
                <span className="flex items-center gap-2">
                  <span className="num">{$(x.amount)}</span>
                  <form action={removeSetAside}>
                    <input type="hidden" name="id" value={x.id} />
                    <SubmitButton className="btn press text-xs" pendingText="…">Remove</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <details className="mt-3">
          <summary className="press cursor-pointer list-none text-sm font-semibold underline">Add a balance your bank doesn&apos;t show</summary>
          <form action={addSetAside} className="mt-2 flex flex-wrap gap-2">
            <input type="hidden" name="kind" value="extra" />
            <input className="input w-full sm:w-auto sm:flex-1" name="name" placeholder="Savings vault, 4% APY" required maxLength={60} aria-label="Where it is" />
            <input className="input w-32" name="amount" type="number" min="1" step="0.01" placeholder="500" required aria-label="Amount" />
            <SubmitButton pendingText="Adding…">Add</SubmitButton>
          </form>
        </details>
        <p className="mt-3 text-xs text-ink-2">Tap &ldquo;Count as put away&rdquo; on an account under Banks. pitwall tracks progress; it never moves money or picks investments.</p>
      </Section>

      <Section title="Ready to move">
        <dl className="num space-y-1.5 text-sm">
          <div className="flex justify-between gap-3">
            <dt>Cash not yet put away</dt>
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
          {m.amount < 50
            ? "Nothing ready to move yet."
            : goal && step >= 50 && m.from
              ? `Your next move: move ${$(step)} from ${nice(m.from.name)} to ${m.to ? nice(m.to.name) : "a high-yield savings account"}.`
              : goal && b.putAway >= goal.amount
                ? "Your goal is reached, so nothing more to move for it."
                : "Set a goal above to see your next move."}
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

      <div id="rent" className="scroll-mt-4">
        <Section title="Rent and utilities">
          <p className="mb-3 text-sm text-ink-2">Everything paid to your landlord, plus bills from your email.</p>
          {rent.unpaid.map((b) => (
            <div key={b.id} className="mb-3 rounded-2xl border-2 border-ink bg-sun p-3 text-sm">
              <div className="font-bold">
                {b.name}: {usd(b.amount, { cents: true })}, due {prettyDate(b.dueOn)}.
              </div>
              <div>
                {b.daysLeft < 0 ? `Not paid yet, ${-b.daysLeft} day${b.daysLeft === -1 ? "" : "s"} late.` : b.daysLeft === 0 ? "Due today." : `Due in ${b.daysLeft} day${b.daysLeft === 1 ? "" : "s"}.`}
                {b.split > 1 ? ` Your share is ${usd(b.share, { cents: true })}.` : ""}
              </div>
            </div>
          ))}
          {rent.months.length ? (
            <ul className="divide-y divide-[var(--hair)]">
              {rent.months.map((m) => {
                const shared = m.payments.filter((p) => p.bill && p.bill.split > 1);
                const parts = [
                  m.rent ? `Rent ${usd(m.rent, { cents: true })}` : null,
                  m.utilities ? `Utilities ${usd(m.utilities, { cents: true })}${shared.length ? ` (your share ${usd(shared.reduce((a, p) => a + p.txn.amount / p.bill!.split, 0), { cents: true })})` : ""}` : null,
                  m.other ? `Other ${usd(m.other, { cents: true })}` : null,
                ].filter(Boolean);
                return (
                  <li key={m.month} className="py-2 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="font-semibold">{m.label}</span>
                      <span className="num font-semibold">{usd(m.total, { cents: true })}</span>
                    </div>
                    <div className="text-xs text-ink-2">{parts.join(" · ")}</div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm">No payments to your landlord found yet.</p>
          )}
          {rent.months.length ? (
            <p className="mt-2 border-t-2 border-ink pt-2 text-sm font-bold">
              Paid so far: <span className="num">{usd(rent.paidTotal, { cents: true })}</span>
            </p>
          ) : null}
          <details className="mt-3">
            <summary className="press cursor-pointer list-none text-sm font-semibold underline">Add a bill from your email</summary>
            <form action={addBill} className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <input className="input" name="name" defaultValue="Utility bill" maxLength={60} aria-label="What it is" />
              <input className="input" name="amount" type="number" min="0.01" step="0.01" placeholder="Amount" required aria-label="Amount" />
              <label className="flex items-center gap-2">
                <span className="w-16 shrink-0">Billed</span>
                <input className="input w-full" type="date" name="issuedOn" defaultValue={today} aria-label="Billed on" />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-16 shrink-0">Due</span>
                <input className="input w-full" type="date" name="dueOn" defaultValue={today} required aria-label="Due on" />
              </label>
              <select className="input" name="split" defaultValue="1" aria-label="Who pays">
                <option value="1">Just me</option>
                <option value="2">Split 2 ways</option>
                <option value="3">Split 3 ways</option>
                <option value="4">Split 4 ways</option>
              </select>
              <SubmitButton pendingText="Adding…">Add bill</SubmitButton>
            </form>
            {rent.bills.length ? (
              <ul className="mt-3 divide-y divide-[var(--hair)] border-t-2 border-dashed border-[var(--hair)]">
                {rent.bills.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0">
                      {b.name} <span className="num">{usd(b.amount, { cents: true })}</span>{" "}
                      <span className="text-xs text-ink-2">
                        due {prettyDate(b.dueOn)} · {b.paid ? `paid ${prettyDate(b.paid.date)}` : "not paid yet"}
                      </span>
                    </span>
                    <form action={removeBill}>
                      <input type="hidden" name="id" value={b.id} />
                      <SubmitButton className="btn press text-xs" pendingText="…">Remove</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
          </details>
        </Section>
      </div>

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
                              {a.growing ? "Put away ✓" : "Count as put away"}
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
