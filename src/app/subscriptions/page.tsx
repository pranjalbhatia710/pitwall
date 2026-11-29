import { Suspense } from "react";
import { connection } from "next/server";
import { loadOverview } from "@/lib/overview";
import { prettyDate } from "@/lib/dates";
import { label, usd } from "@/lib/money";
import type { Subscription } from "@/lib/analytics/subscriptions";
import { Empty } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { setSubscriptionStatus } from "../actions";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Subscriptions />
    </Suspense>
  );
}

async function Subscriptions() {
  await connection();
  const { subscriptions } = await loadOverview();
  const active = subscriptions.filter((s) => s.status !== "cancelled");
  const cancelled = subscriptions.filter((s) => s.status === "cancelled");
  const monthly = active.filter((s) => s.active).reduce((a, s) => a + s.monthlyCost, 0);

  return (
    <div className="space-y-4">
      <h1 className="display text-3xl font-semibold leading-tight">
        Subscriptions cost you {usd(monthly * 12, { cents: false })} a year.
      </h1>
      <p className="text-sm text-ink-2">
        Found from repeating charges. Wrong one? Tap &quot;not a subscription&quot;. Cancelled one? Mark it, and pitwall flags it if it charges you again.
      </p>
      <div className="card divide-y divide-[var(--hair)]">
        {active.length === 0 ? <Empty>No recurring charges found yet. They show up after 2-3 charges.</Empty> : null}
        {active.map((s) => (
          <Row key={s.key} s={s} />
        ))}
      </div>
      {cancelled.length ? (
        <>
          <h2 className="pt-2 text-sm font-semibold">Cancelled</h2>
          <div className="card divide-y divide-[var(--hair)]">
            {cancelled.map((s) => (
              <Row key={s.key} s={s} />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function Row({ s }: { s: Subscription }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <div className="font-medium">
          {s.name} <span className="font-normal text-ink-2">· {s.cadence} · {label(s.category)}</span>
        </div>
        <div className="text-xs text-ink-2">
          {s.charges} charges · last {prettyDate(s.lastDate)}
          {s.status !== "cancelled" && s.active ? ` · next ~${prettyDate(s.nextDate)}` : ""}
          {s.priceChange ? (
            <span className="ml-1.5 rounded-full border-2 border-ink bg-sun px-1.5 font-bold text-ink">
              went up {usd(s.priceChange.from)} → {usd(s.priceChange.to)}
            </span>
          ) : null}
          {s.chargedAfterCancel ? <span className="ml-1 font-medium text-bad">· charged after you cancelled</span> : null}
        </div>
      </div>
      <div className="num text-right">
        <div>{usd(s.lastAmount)}</div>
        <div className="text-xs text-ink-2">{usd(s.yearlyCost, { cents: false })}/yr</div>
      </div>
      <div className="flex gap-1.5">
        {s.status === "cancelled" ? (
          <Action k={s.key} status="auto">Undo</Action>
        ) : (
          <>
            <Action k={s.key} status="cancelled">I cancelled it</Action>
            <Action k={s.key} status="ignored">Not a subscription</Action>
          </>
        )}
      </div>
    </div>
  );
}

function Action({ k, status, children }: { k: string; status: string; children: React.ReactNode }) {
  return (
    <form action={setSubscriptionStatus}>
      <input type="hidden" name="key" value={k} />
      <input type="hidden" name="status" value={status} />
      <SubmitButton className="btn text-xs">{children}</SubmitButton>
    </form>
  );
}
