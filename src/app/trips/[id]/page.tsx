import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requirePageSession } from "@/lib/auth";
import { getTrip, getTripCosts } from "@/lib/queries";
import { loadOverview } from "@/lib/overview";
import { tripSummary } from "@/lib/analytics/trips";
import { dateRange, prettyDate } from "@/lib/dates";
import { displayName, usd } from "@/lib/money";
import { CategoryBars, ChargeLine, Empty, PageTitle, Section } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { addTripCost, deleteTrip, removeTripCost, tagToTrip, updateTrip } from "../../actions";

type P = Promise<{ id: string }>;

export default function Page({ params }: { params: P }) {
  return (
    <Suspense fallback={<p className="text-sm text-ink-2">Loading…</p>}>
      <TripDetail params={params} />
    </Suspense>
  );
}

async function TripDetail({ params }: { params: P }) {
  await connection();
  await requirePageSession();
  const { id } = await params;
  const trip = await getTrip(Number(id));
  if (!trip) notFound();
  const [{ today, txns }, costs] = await Promise.all([loadOverview(), getTripCosts(trip.id)]);
  const s = tripSummary(trip, txns, today, costs);
  const parts = [
    s.duringTotal ? `${usd(s.duringTotal, { cents: false })} while away` : "",
    s.taggedTotal ? `${usd(s.taggedTotal, { cents: false })} booked ahead` : "",
    s.costsTotal ? `${usd(s.costsTotal, { cents: false })} paid another way` : "",
  ].filter(Boolean);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <PageTitle back={{ href: "/trips", label: "Trips" }} sub={`${dateRange(trip.startDate, trip.endDate)} · ${s.days} days${parts.length ? ` · ${parts.join(" + ")}` : ""}`}>
          {trip.name} cost {usd(s.total, { cents: false })}.
        </PageTitle>
        <form action={deleteTrip}>
          <input type="hidden" name="tripId" value={trip.id} />
          <SubmitButton className="btn press text-xs">Delete trip</SubmitButton>
        </form>
      </div>

      <details className="text-sm">
        <summary className="press inline-block cursor-pointer py-3 text-xs font-bold underline">Edit name or dates</summary>
        <form action={updateTrip} className="mt-2 flex flex-wrap items-center gap-2">
          <input type="hidden" name="tripId" value={trip.id} />
          <input className="input w-40" name="name" defaultValue={trip.name} maxLength={60} aria-label="Trip name" />
          <input className="input" type="date" name="startDate" defaultValue={trip.startDate} required aria-label="First day" />
          <input className="input" type="date" name="endDate" defaultValue={trip.endDate} required aria-label="Last day" />
          <SubmitButton pendingText="Saving…">Save</SubmitButton>
        </form>
      </details>

      <Section title="What it went on">
        <CategoryBars rows={s.categories} total={s.total} />
      </Section>

      <Section title="Missing something?">
        <p className="mb-3 text-sm text-ink-2">Flights booked ahead, or anything paid with cash or another card.</p>
        {s.suggestions.length ? (
          <ul className="mb-4 space-y-2 text-sm">
            {s.suggestions.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {t.note || displayName(t)} <span className="text-ink-2">· {prettyDate(t.date)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">{usd(t.amount)}</span>
                  <form action={tagToTrip}>
                    <input type="hidden" name="txnId" value={t.id} />
                    <input type="hidden" name="tripId" value={trip.id} />
                    <SubmitButton className="btn press text-xs">Add</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {s.costs.length ? (
          <ul className="mb-3 space-y-2 border-t-2 border-dashed border-[var(--hair)] pt-3 text-sm">
            {s.costs.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {c.name} <span className="text-ink-2">· {prettyDate(c.date)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="num">{usd(c.amount)}</span>
                  <form action={removeTripCost}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="tripId" value={trip.id} />
                    <SubmitButton className="btn press text-xs">Remove</SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form action={addTripCost} className="flex flex-wrap gap-2">
          <input type="hidden" name="tripId" value={trip.id} />
          <input className="input w-full sm:w-auto sm:flex-1" name="name" placeholder="Hotel, paid in cash" required maxLength={60} aria-label="What it was" />
          <input className="input w-28" name="amount" type="number" min="0.01" step="0.01" placeholder="40.00" required aria-label="Amount" />
          <input className="input" type="date" name="date" defaultValue={trip.startDate} required aria-label="Date" />
          <SubmitButton pendingText="Adding…">Add</SubmitButton>
        </form>
      </Section>

      <Section title="Every charge">
        {s.txns.length ? (
          <ul className="divide-y divide-[var(--hair)]">
            {s.txns.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <span className="w-12 shrink-0 text-xs text-ink-2">{prettyDate(t.date)}</span>
                <ChargeLine t={t} />
                {t.tripId === trip.id ? (
                  <form action={tagToTrip}>
                    <input type="hidden" name="txnId" value={t.id} />
                    <SubmitButton className="btn press text-xs">Remove</SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No charges yet.</Empty>
        )}
      </Section>
    </div>
  );
}
