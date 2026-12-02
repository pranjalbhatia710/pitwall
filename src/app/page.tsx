import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { loadRecap } from "@/lib/overview";
import { dailySeries } from "@/lib/analytics/spending";
import { addDays, hourIn } from "@/lib/dates";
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
  const { o, move, digest, monthLine } = await loadRecap();
  if (!o.items.length) return <Onboarding />;

  const { today, txns } = o;
  const y = digest.data.yesterday;
  const week = digest.data.week;
  const finished = dailySeries(txns, addDays(today, -7), addDays(today, -1));
  // Monday: a little cheer if last week stayed under the line.
  const cheer = week.label === "Last week" && week.kind !== "none" && week.spent > 0 && week.over === 0;

  const lines: React.ReactNode[] = [digest.data.hero, week.sentence];
  lines.push(monthLine);
  const b = digest.data.balances;
  if (b.savings > 0) {
    lines.push(
      <>
        Savings: <CountUp id="savings" value={b.savings} />
        {b.idle > 0 ? <>, {usd(b.idle, { cents: false })} of it sitting idle.</> : ", all of it earning."}
      </>,
    );
  }

  return <Recap greeting={greeting(hourIn())} mood={moodFor(y.total, y.usualPerDay)} crest={crestFor(finished, y.usualPerDay)} cheer={cheer} lines={lines} move={move} />;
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
