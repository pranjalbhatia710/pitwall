import { Suspense } from "react";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { getAccounts, getItems, getSetAsides } from "@/lib/queries";
import { balances } from "@/lib/analytics/digest";
import { usd } from "@/lib/money";
import { Empty, PageTitle, Section, StatStrip } from "@/components/charts";
import { todayIn } from "@/lib/dates";
import { ConnectBank, SubmitButton, TestDigestButton } from "@/components/client";
import { addSetAside, disconnectBank, logout, removeSetAside, saveGoal, syncNow, toggleAccountGrowing, toggleAccountHidden } from "../actions";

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
  const [items, accounts, lines] = await Promise.all([getItems(), getAccounts(), getSetAsides()]);
  const setAsides = lines.filter((l) => l.kind === "set_aside" || l.kind === "monthly");
  const extras = lines.filter((l) => l.kind === "extra");
  const goal = lines.find((l) => l.kind === "goal") ?? null;
  const reserved = setAsides.reduce((s, x) => s + x.amount, 0);
  const b = balances(accounts, reserved, extras.reduce((s, x) => s + x.amount, 0));
  const used = items.length;

  const synced = (d: Date | null) => {
    if (!d) return "never synced";
    const tz = process.env.TZ_NAME || "America/Indiana/Indianapolis";
    const day = d.toLocaleDateString("en-CA", { timeZone: tz }) === todayIn() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz });
    return `synced ${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}`;
  };

  return (
    <div className="space-y-5">
      <PageTitle sub={goal ? "Counting accounts you mark as growing (a high-yield savings account or investments) and other money below." : "Pick a number to move into a high-yield savings account or investments."}>
        {goal ? `You've put away ${usd(b.putAway, { cents: false })} of ${usd(goal.amount, { cents: false })}.` : "How much do you want to put away?"}
      </PageTitle>

      <Section title="Put away">
        {goal ? (
          <>
            <div className="track">
              <div className="bg-bar grow-x" style={{ width: `${Math.min(100, Math.max(b.putAway > 0 ? 2 : 0, (b.putAway / goal.amount) * 100))}%` }} />
            </div>
            <p className="mt-2 text-sm">
              {b.putAway >= goal.amount ? "Goal reached." : `${usd(goal.amount - b.putAway, { cents: false })} to go.`}{" "}
              <span className="text-ink-2">Not set aside and not on cards right now: {usd(Math.max(0, b.spendable), { cents: false })}.</span>
            </p>
          </>
        ) : null}
        <form action={saveGoal} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Goal</span>
          <input className="input w-32" name="amount" type="number" min="1" step="1" defaultValue={goal?.amount ?? 8000} aria-label="Goal amount" />
          <SubmitButton pendingText="Saving…">{goal ? "Update" : "Set goal"}</SubmitButton>
        </form>
        <p className="mt-3 text-xs text-ink-2">Mark accounts as growing under Banks. pitwall tracks progress; it doesn&apos;t move money or pick investments.</p>
      </Section>

      <StatStrip
        items={[
          { label: "Cash", value: usd(b.cash, { cents: false }) },
          { label: "− Set aside", value: usd(b.setAside, { cents: false }) },
          { label: "− On cards", value: usd(Math.max(0, b.creditOwed), { cents: false }), sub: b.creditOwed < 0 ? `card credit ${usd(-b.creditOwed, { cents: false })} not counted` : undefined },
        ]}
      />

      <Section title="Set aside">
        <p className="mb-3 text-sm text-ink-2">Held for tuition and rent. Never counted as spent.</p>
        {setAsides.length ? (
          <ul className="mb-4 divide-y divide-[var(--hair)]">
            {setAsides.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-semibold">{x.name}</span>
                  {x.kind === "monthly" ? <span className="ml-2 text-xs text-ink-2">held every month</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">
                    {usd(x.amount, { cents: false })}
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

      <Section title="Other money">
        <p className="mb-3 text-sm text-ink-2">Balances your banks don&apos;t report, like a savings vault. Added to cash and counted as put away.</p>
        {extras.length ? (
          <ul className="mb-4 divide-y divide-[var(--hair)]">
            {extras.map((x) => (
              <li key={x.id} className="flex items-center justify-between py-2 text-sm">
                <span className="font-semibold">{x.name}</span>
                <span className="flex items-center gap-2">
                  <span className="num">{usd(x.amount, { cents: false })}</span>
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
          <input type="hidden" name="kind" value="extra" />
          <input className="input w-full sm:w-auto sm:flex-1" name="name" placeholder="Savings vault, 4% APY" required maxLength={60} aria-label="Where it is" />
          <input className="input w-32" name="amount" type="number" min="1" step="0.01" placeholder="500" required aria-label="Amount" />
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
                    <li key={a.id} className={`flex items-center justify-between gap-2 text-sm ${a.hidden ? "opacity-50" : ""}`}>
                      <span>
                        {a.name} {a.mask ? <span className="text-ink-2">··{a.mask}</span> : null} <span className="text-xs text-ink-2">{a.subtype ?? a.type}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        {a.type === "depository" || a.type === "investment" ? (
                          <form action={toggleAccountGrowing}>
                            <input type="hidden" name="accountId" value={a.id} />
                            <input type="hidden" name="growing" value={String(!!a.growing)} />
                            <SubmitButton className={`btn press text-xs ${a.growing ? "bg-mint" : ""}`} pendingText="…">
                              {a.growing ? "Growing ✓" : "Growing?"}
                            </SubmitButton>
                          </form>
                        ) : null}
                        <span className="num">{usd((a.type === "depository" ? (a.available ?? a.current) : a.current) ?? 0)}</span>
                        <form action={toggleAccountHidden}>
                          <input type="hidden" name="accountId" value={a.id} />
                          <input type="hidden" name="hidden" value={String(a.hidden)} />
                          <SubmitButton className="btn press text-xs">{a.hidden ? "Show" : "Hide"}</SubmitButton>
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
