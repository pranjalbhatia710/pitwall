import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { getAllTripCosts, getTrips } from "@/lib/queries";
import { loadOverview } from "@/lib/overview";
import { detectTrips, tripSummary } from "@/lib/analytics/trips";
import { dateRange } from "@/lib/dates";
import { usd } from "@/lib/money";
import { Empty, PageTitle, Section } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { createTrip } from "../actions";

type SP = Promise<{ start?: string; end?: string; name?: string }>;

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <Trips searchParams={searchParams} />
    </Suspense>
  );
}

async function Trips({ searchParams }: { searchParams: SP }) {
  await connection();
  await requirePageSession();
  const raw = await searchParams;
  const one = (v: unknown) => (typeof v === "string" ? v.slice(0, 60) : undefined);
  const sp = { start: one(raw.start), end: one(raw.end), name: one(raw.name) };
  const [{ today, txns }, trips, costs] = await Promise.all([loadOverview(), getTrips(), getAllTripCosts()]);
  const summaries = trips.map((t) => tripSummary(t, txns, today, costs.filter((c) => c.tripId === t.id)));
  const detected = detectTrips(txns, process.env.HOME_REGION || "IN").filter((d) => !trips.some((t) => d.startDate <= t.endDate && d.endDate >= t.startDate));

  return (
    <div className="space-y-5">
      <PageTitle sub="What each trip cost." back={{ href: "/transactions", label: "Spending" }}>
        {summaries.length ? `${summaries.length} trip${summaries.length === 1 ? "" : "s"} cost ${usd(summaries.reduce((a, s) => a + s.total, 0), { cents: false })}.` : "No trips yet."}
      </PageTitle>

      <Section title="Saved">
        {summaries.length ? (
          <ul className="divide-y divide-[var(--hair)]">
            {summaries.map((s) => (
              <li key={s.trip.id}>
                <Link href={`/trips/${s.trip.id}`} className="press flex items-center justify-between gap-3 py-3 text-sm">
                  <span>
                    <span className="font-semibold">{s.trip.name}</span>{" "}
                    <span className="text-ink-2">
                      · {dateRange(s.trip.startDate, s.trip.endDate)} · {s.days} days
                    </span>
                  </span>
                  <span className="num font-semibold">{usd(s.total, { cents: false })}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No trips yet.</Empty>
        )}
      </Section>

      {detected.length ? (
        <Section title="Looks like a trip">
          <ul className="space-y-2.5 text-sm">
            {detected.slice(0, 6).map((d) => (
              <li key={d.startDate} className="flex items-center justify-between gap-2">
                <span>
                  {d.regions.join(", ")} · {dateRange(d.startDate, d.endDate)}
                </span>
                <Link className="btn press text-xs" href={`/trips?start=${d.startDate}&end=${d.endDate}&name=${encodeURIComponent(d.regions[0] ?? "Trip")}#add`}>
                  Save trip
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <details id="add" className="card p-5" open={Boolean(sp.start) || summaries.length === 0}>
        <summary className="press display cursor-pointer text-lg font-semibold">Add a trip</summary>
        <form action={createTrip} className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <input className="input w-full" name="name" placeholder="Florida" defaultValue={sp.name} required maxLength={60} aria-label="Trip name" />
          <label className="block text-xs text-ink-2">
            First day
            <input className="input mt-1 w-full" type="date" name="startDate" defaultValue={sp.start} required />
          </label>
          <label className="block text-xs text-ink-2">
            Last day
            <input className="input mt-1 w-full" type="date" name="endDate" defaultValue={sp.end} required />
          </label>
          <SubmitButton className="btn btn-primary press justify-center" pendingText="Saving…">
            Save trip
          </SubmitButton>
        </form>
        <p className="mt-2 text-xs text-ink-2">Charges inside the dates count automatically.</p>
      </details>
    </div>
  );
}
