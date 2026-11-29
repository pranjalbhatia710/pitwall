import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { getTrips } from "@/lib/queries";
import { loadOverview } from "@/lib/overview";
import { detectTrips, tripSummary } from "@/lib/analytics/trips";
import { prettyDate } from "@/lib/dates";
import { usd } from "@/lib/money";
import { Empty, Section } from "@/components/charts";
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
  const sp = await searchParams;
  const [{ today, txns }, trips] = await Promise.all([loadOverview(), getTrips()]);
  const summaries = trips.map((t) => tripSummary(t, txns, today));
  const covered = (d: string) => trips.some((t) => d >= t.startDate && d <= t.endDate);
  const detected = detectTrips(txns, process.env.HOME_REGION || "IN").filter((d) => !covered(d.startDate));

  return (
    <div className="grid gap-4 md:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <Section title="Your trips">
          {summaries.length ? (
            <ul className="divide-y divide-[var(--hair)]">
              {summaries.map((s) => (
                <li key={s.trip.id}>
                  <Link href={`/trips/${s.trip.id}`} className="flex items-center justify-between py-2.5 text-sm hover:opacity-80">
                    <span>
                      <span className="font-medium">{s.trip.name}</span>{" "}
                      <span className="text-ink-2">
                        · {prettyDate(s.trip.startDate)}–{prettyDate(s.trip.endDate)} · {s.days} days
                      </span>
                    </span>
                    <span className="num">
                      {usd(s.total)} <span className="text-ink-2">· {usd(s.perDay)}/day</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No trips yet. Add one to see what it really cost and how your spending changed before and after.</Empty>
          )}
        </Section>

        {detected.length ? (
          <Section title="Spending away from home (auto-detected)">
            <ul className="space-y-2 text-sm">
              {detected.slice(0, 6).map((d) => (
                <li key={d.startDate} className="flex items-center justify-between gap-2">
                  <span>
                    {d.regions.join(", ")} · {prettyDate(d.startDate)}–{prettyDate(d.endDate)} · {d.count} charges · <span className="num">{usd(d.total)}</span>
                  </span>
                  <Link className="btn text-xs" href={`/trips?start=${d.startDate}&end=${d.endDate}&name=${encodeURIComponent(`${d.regions.join(" ")} trip`)}`}>
                    Use these dates
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </div>

      <Section title="Add a trip">
        <form action={createTrip} className="space-y-2">
          <input className="input w-full" name="name" placeholder="Florida trip" defaultValue={sp.name} required />
          <label className="block text-xs text-ink-2">
            First day
            <input className="input mt-1 w-full" type="date" name="startDate" defaultValue={sp.start} required />
          </label>
          <label className="block text-xs text-ink-2">
            Last day
            <input className="input mt-1 w-full" type="date" name="endDate" defaultValue={sp.end} required />
          </label>
          <SubmitButton className="btn btn-primary w-full justify-center" pendingText="Saving…">
            Save trip
          </SubmitButton>
          <p className="text-xs text-ink-2">Everything dated inside the trip counts automatically. Flights and hotels booked earlier can be added from the trip page.</p>
        </form>
      </Section>
    </div>
  );
}
