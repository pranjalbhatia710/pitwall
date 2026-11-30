import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { getItems } from "@/lib/queries";
import { buildDigest } from "@/lib/analytics/digest";
import { byCategory, dailySeries, spendingTxns } from "@/lib/analytics/spending";
import { detectTrips } from "@/lib/analytics/trips";
import { aimStatus, runLength, suggestAim, weekDots } from "@/lib/analytics/accountability";
import { addDays, dateRange, hourIn, startOfWeek } from "@/lib/dates";
import { label, usd } from "@/lib/money";
import { AimCard, DailyBars, HomeSkeleton, NotCounted, Section, StatStrip, WorthALook } from "@/components/charts";
import { TallyRow, crestFor, moodFor } from "@/components/Tally";
import { CountUp } from "@/components/motion";
import { AimForm, ConnectBank } from "@/components/client";

export default function Page() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

function greeting(h: number) {
  if (h >= 5 && h < 12) return "Morning.";
  if (h >= 12 && h < 18) return "Afternoon.";
  if (h >= 18) return "Evening.";
  return "Up late.";
}

async function Home() {
  await connection();
  await requirePageSession();
  const [o, items] = await Promise.all([loadOverview(), getItems()]);
  if (!items.length) return <Onboarding />;

  const { today, txns, accounts, budgets, subscriptions, setAsides, setAsideTotal, extraCash, aims } = o;
  const thisWeek = startOfWeek(today);
  const current = aims.find((a) => a.weekStart === thisWeek) ?? null;
  const previous = aims.find((a) => a.weekStart === addDays(thisWeek, -7)) ?? null;
  const status = current ? aimStatus(txns, current, today) : null;
  const lastStatus = previous ? aimStatus(txns, previous, today) : null;

  const d = buildDigest({
    today,
    txns,
    accounts,
    budgets,
    subscriptions,
    setAsideTotal,
    extraCash,
    aim: status,
    lowBalance: process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100,
  });
  const y = d.data.yesterday;
  const days = dailySeries(txns, addDays(today, -29), today);
  const finished = days.slice(-8, -1); // the 7 days ending yesterday
  const marks = weekDots(finished, y.usualPerDay);
  const under = marks.filter((m) => m.under).length;
  const run = runLength(marks);
  const line = !marks.length
    ? "Still learning your usual. Give it two weeks."
    : run >= 2
      ? `${run} days in a row at or under your usual.`
      : under >= 1
        ? `${under} of the last 7 days at or under your usual.`
        : "A bigger week than usual.";
  const isMonday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const cheer = isMonday && !!lastStatus && lastStatus.spent <= lastStatus.aim.amount;

  const m = d.data.month;
  const monthDone = today.endsWith("-01");
  const paceSame = Math.abs(m.paceHigh - m.spent) < 10 && Math.abs(m.paceLow - m.spent) < 10;
  const paceText =
    monthDone || paceSame
      ? m.lastMonthSoFar > 0
        ? `last month by now: ${usd(m.lastMonthSoFar, { cents: false })}`
        : undefined
      : `on pace for ${m.paceHigh - m.paceLow < 10 ? usd(m.paceHigh, { cents: false }) : `${usd(m.paceLow, { cents: false })}–${usd(m.paceHigh, { cents: false })}`}`;

  const trips = detectTrips(txns.filter((t) => t.tripId === null), process.env.HOME_REGION || "IN")
    .filter((t) => t.endDate >= addDays(today, -21))
    .slice(0, 1);
  const errors = items.filter((i) => i.status !== "ok");

  const top = byCategory(spendingTxns(txns, addDays(today, -30), today)).slice(0, 3);
  const suggestions = [
    { category: null, label: "Everything", amount: suggestAim(txns, today, null) },
    ...top.map((c) => ({ category: c.category, label: label(c.category), amount: suggestAim(txns, today, c.category) })),
  ];
  const carry = current ?? previous;
  const form = (
    <AimForm
      suggestions={suggestions}
      defaults={carry ? { category: carry.category, amount: carry.amount, planIf: carry.planIf, planThen: carry.planThen } : undefined}
      label={current ? "Change" : "Set an aim"}
    />
  );
  const rise = (i: number) => ({ "--i": i }) as React.CSSProperties;

  return (
    <div className="space-y-5">
      {errors.length ? (
        <div className="card bg-sun p-3 text-sm font-semibold">
          {errors.map((e) => e.institutionName).join(", ")}{" "}
          {errors.every((e) => e.status === "login_required") ? "needs you to log in again." : "couldn't sync last time."}{" "}
          <Link className="underline" href="/accounts">
            Fix it
          </Link>
        </div>
      ) : null}

      <TallyRow greeting={greeting(hourIn())} mood={moodFor(y.total, y.usualPerDay)} crest={crestFor(finished, y.usualPerDay)} marks={marks} line={line} cheer={cheer} />

      <h1 className="rise display max-w-2xl text-3xl font-semibold leading-tight md:text-4xl" style={rise(1)}>
        {d.data.hero}
      </h1>

      <div className="rise space-y-2" style={rise(2)}>
        <StatStrip
          items={[
            { label: "Last 7 days", value: <CountUp id="week" value={d.data.week.total} />, sub: d.data.week.usual ? `usual: ${usd(d.data.week.usual, { cents: false })}` : undefined },
            { label: monthDone ? m.label : `${m.label} so far`, value: <CountUp id="month" value={m.spent} />, sub: paceText },
            {
              label: "Spending money",
              value: <CountUp id="spendable" value={d.data.balances.spendable} />,
              sub: d.data.lowCash ? (
                <b>Low: under {usd(process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100, { cents: false })}</b>
              ) : setAsides.length ? (
                "after rent, tuition & cards"
              ) : (
                <Link className="underline" href="/accounts">
                  set aside tuition & rent
                </Link>
              ),
            },
          ]}
        />
        <NotCounted />
      </div>

      {trips.map((t) => (
        <div key={t.startDate} className="rise card flex flex-wrap items-center justify-between gap-3 bg-mint p-4 text-sm" style={rise(3)}>
          <span>
            <span className="font-bold">Looks like a trip:</span> {t.regions.join(", ")}, {dateRange(t.startDate, t.endDate)}. Save it to see what it cost.
          </span>
          <Link className="btn press" href={`/trips?start=${t.startDate}&end=${t.endDate}&name=${encodeURIComponent(t.regions[0] ?? "Trip")}#add`}>
            Save trip
          </Link>
        </div>
      ))}

      <div className="rise grid grid-cols-1 items-start gap-5 md:grid-cols-5" style={rise(3)}>
        <div className="md:col-span-3">
          <Section title="Last 30 days">
            <DailyBars days={days} usual={y.usualPerDay} />
          </Section>
        </div>
        <div className="md:col-span-2">
          <AimCard status={status} last={lastStatus} showLast={isMonday || new Date(`${today}T12:00:00Z`).getUTCDay() === 2} form={form} />
        </div>
      </div>

      <div className="rise" style={rise(4)}>
        <WorthALook items={d.data.worth} />
      </div>
    </div>
  );
}

function Onboarding() {
  return (
    <div className="card mx-auto mt-6 max-w-xl p-6">
      <h1 className="display text-2xl font-semibold">Connect your first bank</h1>
      <p className="mt-2 text-sm text-ink-2">
        pitwall reads your transactions through Plaid (read-only). You log in to your bank inside Plaid&apos;s window; pitwall only gets a token, stored encrypted in your
        own database.
      </p>
      <p className="mt-2 text-sm text-ink-2">Free Plaid allows 10 connections, ever. Connect each bank once.</p>
      <div className="mt-4">
        <ConnectBank />
      </div>
    </div>
  );
}
