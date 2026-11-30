import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadOverview } from "@/lib/overview";
import { getItems, getTrips } from "@/lib/queries";
import { buildDigest } from "@/lib/analytics/digest";
import { dailySeries } from "@/lib/analytics/spending";
import { detectTrips } from "@/lib/analytics/trips";
import { aimStatus, runLength, weekDots } from "@/lib/analytics/accountability";
import { nextMove } from "@/lib/analytics/nextMove";
import { addDays, dateRange, hourIn, startOfWeek } from "@/lib/dates";
import { usd } from "@/lib/money";
import { CountUp } from "@/components/motion";
import { Recap } from "@/components/Recap";
import { crestFor, moodFor } from "@/components/Tally";
import { ConnectBank } from "@/components/client";

export default function Page() {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-40 w-40 rounded-full border-2 border-dashed border-[var(--hair)]" aria-label="Loading" />}>
      <Home />
    </Suspense>
  );
}

function greeting(h: number) {
  if (h >= 5 && h < 12) return "Morning!";
  if (h >= 12 && h < 18) return "Afternoon!";
  if (h >= 18) return "Evening!";
  return "Up late?";
}

async function Home() {
  await connection();
  await requirePageSession();
  const [o, items, saved] = await Promise.all([loadOverview(), getItems(), getTrips()]);
  if (!items.length) return <Onboarding />;

  const { today, txns, accounts, budgets, subscriptions, setAsideTotal, extraCash, aims, goal } = o;
  const thisWeek = startOfWeek(today);
  const previous = aims.find((a) => a.weekStart === addDays(thisWeek, -7)) ?? null;
  const lastStatus = previous ? aimStatus(txns, previous, today) : null;
  const current = aims.find((a) => a.weekStart === thisWeek) ?? null;
  const status = current ? aimStatus(txns, current, today) : null;
  const d = buildDigest({ today, txns, accounts, budgets, subscriptions, setAsideTotal, extraCash, aim: status, goal: goal?.amount ?? null, lowBalance: process.env.LOW_BALANCE ? Number(process.env.LOW_BALANCE) : 100 });
  const y = d.data.yesterday;
  const finished = dailySeries(txns, addDays(today, -7), addDays(today, -1));
  const marks = weekDots(finished, y.usualPerDay);
  const under = marks.filter((m) => m.under).length;
  const run = runLength(marks);
  const dotsLine = !marks.length
    ? "Still learning your usual. Give it two weeks."
    : run >= 2
      ? `${run} days in a row about your usual or under.`
      : under >= 1
        ? `${under} of the last 7 days about your usual or under.`
        : "A bigger week than usual.";
  const isMonday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  const cheer = isMonday && !!lastStatus && lastStatus.spent <= lastStatus.aim.amount;

  // The one thing worth a tap: a bank needing you, then the most urgent item, then an unsaved trip.
  const errors = items.filter((i) => i.status !== "ok");
  const trip = detectTrips(txns.filter((t) => t.tripId === null), process.env.HOME_REGION || "IN").find(
    (t) => t.endDate >= addDays(today, -21) && !saved.some((s) => t.startDate <= s.endDate && t.endDate >= s.startDate),
  );
  const move = nextMove({
    txns,
    today,
    accounts,
    setAsideTotal,
    goal: goal?.amount ?? null,
    putAway: d.data.balances.putAway,
    bankErrors: errors.map((e) => e.institutionName ?? "a bank"),
    toReview: txns.filter((t) => !t.reviewed && !t.internal && t.amount !== 0 && t.date >= addDays(today, -14)).length,
    aimSet: !!current,
    aimState: status?.state ?? null,
    plan: current ? { planIf: current.planIf, planThen: current.planThen } : null,
  });
  const headsUp = move
    ? move
    : d.data.worth[0]
      ? { text: d.data.worth[0].text, href: d.data.worth[0].href }
      : trip
        ? { text: `Looks like a trip: ${trip.regions[0] ?? ""}, ${dateRange(trip.startDate, trip.endDate)}. Save it?`, href: `/trips?start=${trip.startDate}&end=${trip.endDate}&name=${encodeURIComponent(trip.regions[0] ?? "Trip")}#add` }
        : null;

  const week = d.data.week;
  const flow = d.data.flow;
  const lines: React.ReactNode[] = [
    d.data.hero,
    status ? (
      <>
        This week: <CountUp id="week" value={status.spent} /> of your {usd(status.aim.amount, { cents: false })} aim.
      </>
    ) : (
      <>
        This week: <CountUp id="week" value={week.total} />
        {week.usual ? <>, usually about {usd(week.usual, { cents: false })}.</> : "."}
      </>
    ),
    <>
      {d.data.month.label}: {usd(flow.in, { cents: false })} came in, <CountUp id="month" value={flow.out} /> went out.
    </>,
    ...(goal
      ? [
          <>
            Put away so far: <CountUp id="putaway" value={d.data.balances.putAway} /> of your {usd(goal.amount, { cents: false })} goal.
          </>,
        ]
      : []),
  ];

  return (
    <Recap
      greeting={greeting(hourIn())}
      mood={moodFor(y.total, y.usualPerDay)}
      crest={crestFor(finished, y.usualPerDay)}
      cheer={cheer}
      lines={lines}
      marks={marks}
      dotsLine={dotsLine}
      headsUp={headsUp}
    />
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
      <p className="mt-2 text-sm text-ink-2">Free Plaid allows 10 connections, ever. Connect each bank once, in your browser rather than the installed app.</p>
      <div className="mt-4">
        <ConnectBank />
      </div>
      <p className="mt-4 text-xs text-ink-2">
        Already connected? <Link className="underline" href="/accounts">Check Money</Link>.
      </p>
    </div>
  );
}
