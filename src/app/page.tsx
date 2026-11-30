import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadOverview } from "@/lib/overview";
import { getItems } from "@/lib/queries";
import { buildDigest } from "@/lib/analytics/digest";
import { byCategory, budgetStatuses, dailySeries, spendingTxns } from "@/lib/analytics/spending";
import { detectTrips } from "@/lib/analytics/trips";
import { upcomingRenewals } from "@/lib/analytics/subscriptions";
import { addDays, prettyDate, startOfMonth } from "@/lib/dates";
import { spend, usd } from "@/lib/money";
import { BudgetMeter, CategoryBars, DailyBars, Empty, Section, Stat } from "@/components/charts";
import { ConnectBank } from "@/components/client";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await connection();
  const [o, items] = await Promise.all([loadOverview(), getItems()]);
  if (!items.length) return <Onboarding />;

  const { today, txns, accounts, budgets, subscriptions, setAsides, setAsideTotal, extraCash } = o;
  const d = buildDigest({ today, txns, accounts, budgets, subscriptions, setAsideTotal, extraCash });
  const y = d.data.yesterday;
  const monthTxns = spendingTxns(txns, startOfMonth(today), today);
  const cats = byCategory(monthTxns);
  const days = dailySeries(txns, addDays(today, -29), today);
  const budgetRows = budgetStatuses(txns, budgets, today);
  const renewals = upcomingRenewals(subscriptions, today, 7);
  const subsMonthly = subscriptions.filter((s) => s.active && s.status !== "cancelled").reduce((a, s) => a + s.monthlyCost, 0);
  const trips = detectTrips(txns.filter((t) => t.tripId === null), process.env.HOME_REGION || "IN").filter((t) => t.endDate >= addDays(today, -21)).slice(0, 1);
  const pace =
    d.data.month.paceHigh - d.data.month.paceLow < 10
      ? usd(d.data.month.paceHigh, { cents: false })
      : `${usd(d.data.month.paceLow, { cents: false })}–${usd(d.data.month.paceHigh, { cents: false })}`;
  const errors = items.filter((i) => i.status !== "ok");
  const ratio = y.usualPerDay ? y.total / y.usualPerDay : 1;
  const hero =
    y.total <= 0
      ? "No spending yesterday."
      : y.usualPerDay > 0
        ? `You spent ${usd(y.total)} yesterday, ${ratio > 1.25 ? "more than" : ratio < 0.75 ? "less than" : "about"} your usual ${usd(y.usualPerDay)}.`
        : `You spent ${usd(y.total)} yesterday.`;

  return (
    <div className="space-y-5">
      {errors.length ? (
        <div className="card bg-sun p-3 text-sm font-semibold">
          {errors.map((e) => e.institutionName).join(", ")}{" "}
          {errors.every((e) => e.status === "login_required") ? "needs you to log in again." : "couldn't sync last time."}{" "}
          <Link className="underline" href="/accounts">Fix it</Link>
        </div>
      ) : null}

      <h1 className="display max-w-2xl text-3xl font-semibold leading-tight md:text-4xl">{hero}</h1>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Last 7 days" value={usd(d.data.week.total, { cents: false })} sub={d.data.week.usual ? `your usual week: ${usd(d.data.week.usual, { cents: false })}` : undefined} />
        <Stat label={`${d.data.month.label} so far`} value={usd(d.data.month.spent, { cents: false })} sub={`on pace for ${pace}`} />
        <Stat
          label="Spending money"
          value={usd(d.data.balances.spendable, { cents: false })}
          sub={setAsides.length ? `after ${setAsides.map((x) => x.name.toLowerCase()).join(", ")} and cards` : <Link className="underline" href="/accounts">set aside tuition & rent</Link>}
        />
      </div>

      <Section title="Last 30 days">
        <DailyBars days={days} usual={y.usualPerDay} />
      </Section>

      <div className="grid items-start gap-5 md:grid-cols-2">
        <Section title={`Where it went in ${d.data.month.label}`}>
          <CategoryBars rows={cats.slice(0, 6)} total={spend(monthTxns)} />
        </Section>

        <Section title="Budgets" action={<Link href="/budgets" className="btn text-xs">{budgetRows.length ? "Edit" : "Add"}</Link>}>
          {budgetRows.length ? (
            <div className="space-y-4">
              {budgetRows.map((b) => (
                <BudgetMeter key={b.category} {...b} />
              ))}
            </div>
          ) : (
            <Empty>Pick one category to keep an eye on.</Empty>
          )}
        </Section>
      </div>

      {renewals.length || d.data.online.count ? (
        <Section title="Coming up" action={<Link href="/subscriptions" className="text-xs font-semibold text-ink-2 hover:text-ink">subscriptions: {usd(subsMonthly * 12, { cents: false })}/yr</Link>}>
          <ul className="space-y-1.5 text-sm">
            {renewals.map((s) => (
              <li key={s.key} className="flex justify-between">
                <span>
                  {s.name} renews <span className="text-ink-2">{prettyDate(s.nextDate)}</span>
                </span>
                <span className="num">{usd(s.lastAmount)}</span>
              </li>
            ))}
            {d.data.online.count ? (
              <li className="flex justify-between">
                <span>
                  {d.data.online.count} online order{d.data.online.count === 1 ? "" : "s"} this week
                  {d.data.online.topMerchant && d.data.online.topCount > 1 ? <span className="text-ink-2"> · {d.data.online.topCount} from {d.data.online.topMerchant}</span> : null}
                </span>
                <span className="num">{usd(d.data.online.total)}</span>
              </li>
            ) : null}
          </ul>
        </Section>
      ) : null}

      {trips.map((t) => (
        <div key={t.startDate} className="card flex flex-wrap items-center justify-between gap-3 bg-mint p-4 text-sm">
          <span>
            <span className="font-bold">Looks like a trip:</span> {t.regions.join(", ")}, {prettyDate(t.startDate)}–{prettyDate(t.endDate)}, <span className="num">{usd(t.total)}</span>
          </span>
          <Link className="btn" href={`/trips?start=${t.startDate}&end=${t.endDate}&name=${encodeURIComponent(t.regions.join(" ") + " trip")}`}>
            Save it
          </Link>
        </div>
      ))}
    </div>
  );
}

function Onboarding() {
  return (
    <div className="card mx-auto mt-6 max-w-xl p-6">
      <h1 className="display text-2xl font-semibold">Connect your first bank</h1>
      <p className="mt-2 text-sm text-ink-2">
        pitwall reads your transactions through Plaid (read-only). You log in to your bank inside Plaid&apos;s window; pitwall only gets a token, stored encrypted in
        your own database.
      </p>
      <p className="mt-2 text-sm text-ink-2">On the free Plaid Trial plan, every connection counts toward 10, even ones you delete later. Connect each bank once.</p>
      <div className="mt-4">
        <ConnectBank />
      </div>
    </div>
  );
}
