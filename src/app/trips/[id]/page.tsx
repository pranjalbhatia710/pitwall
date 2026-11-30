import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTrip, getTripCosts } from "@/lib/queries";
import { loadOverview } from "@/lib/overview";
import { tripSummary } from "@/lib/analytics/trips";
import { prettyDate } from "@/lib/dates";
import { displayName, effectiveCategory, label, usd } from "@/lib/money";
import { CategoryBars, Empty, Section, Stat } from "@/components/charts";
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
  const { id } = await params;
  const trip = await getTrip(Number(id));
  if (!trip) notFound();
  const [{ today, txns }, costs] = await Promise.all([loadOverview(), getTripCosts(trip.id)]);
  const s = tripSummary(trip, txns, today, costs);
  const parts = [
    s.duringTotal ? `${usd(s.duringTotal)} while away` : "",
    s.taggedTotal ? `${usd(s.taggedTotal)} booked ahead` : "",
    s.costsTotal ? `${usd(s.costsTotal)} paid outside your banks` : "",
  ].filter(Boolean);
  const delta = s.after.perDay - s.before.perDay;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="display text-3xl font-semibold tracking-tight">{trip.name}</h1>
          <p className="text-sm text-ink-2">
            {prettyDate(trip.startDate)}–{prettyDate(trip.endDate)} · {s.days} days
          </p>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-xs font-bold underline">Edit name or dates</summary>
            <form action={updateTrip} className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="tripId" value={trip.id} />
              <input className="input w-40" name="name" defaultValue={trip.name} maxLength={60} />
              <input className="input" type="date" name="startDate" defaultValue={trip.startDate} required />
              <input className="input" type="date" name="endDate" defaultValue={trip.endDate} required />
              <SubmitButton pendingText="Saving…">Save</SubmitButton>
            </form>
          </details>
        </div>
        <form action={deleteTrip}>
          <input type="hidden" name="tripId" value={trip.id} />
          <SubmitButton className="btn text-xs">Delete trip</SubmitButton>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Whole trip" value={usd(s.total)} sub={parts.join(" + ") || "nothing yet"} />
        <Stat label="Per day" value={usd(s.perDay)} />
        <Stat label="2 weeks before" value={`${usd(s.before.perDay)}/day`} sub={`${usd(s.before.total)} total`} />
        <Stat
          label={s.after.complete ? "2 weeks after" : "Since you got back"}
          value={`${usd(s.after.perDay)}/day`}
          sub={s.before.perDay ? `${delta >= 0 ? "+" : ""}${usd(delta)}/day vs before` : `${usd(s.after.total)} total`}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Trip by category">
          <CategoryBars rows={s.categories} total={s.total} />
        </Section>
        <Section title="Flights, hotels, anything booked ahead">
          {s.suggestions.length ? (
            <ul className="space-y-2 text-sm">
              {s.suggestions.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    {displayName(t)} <span className="text-ink-2">· {prettyDate(t.date)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="num">{usd(t.amount)}</span>
                    <form action={tagToTrip}>
                      <input type="hidden" name="txnId" value={t.id} />
                      <input type="hidden" name="tripId" value={trip.id} />
                      <SubmitButton className="btn text-xs">Add</SubmitButton>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No travel-looking charges in the 60 days before. You can tag any charge from Spending.</Empty>
          )}
          <div className="mt-5 border-t-2 border-dashed border-[var(--hair)] pt-4">
            <h3 className="text-sm font-bold">Paid outside your banks?</h3>
            <p className="mb-2 text-xs text-ink-2">A flight on a card you didn&apos;t connect, cash, or a friend who paid.</p>
            {s.costs.length ? (
              <ul className="mb-3 space-y-2 text-sm">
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
                        <SubmitButton className="btn text-xs">Remove</SubmitButton>
                      </form>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <form action={addTripCost} className="flex flex-wrap gap-2">
              <input type="hidden" name="tripId" value={trip.id} />
              <input className="input min-w-0 flex-1" name="name" placeholder="Flight there" required maxLength={60} />
              <input className="input w-28" name="amount" type="number" min="0.01" step="0.01" placeholder="114.00" required />
              <input className="input" type="date" name="date" defaultValue={trip.startDate} required />
              <SubmitButton pendingText="Adding…">Add</SubmitButton>
            </form>
          </div>
        </Section>
      </div>

      <Section title="Everything on this trip">
        {s.txns.length ? (
          <ul className="divide-y divide-[var(--hair)] text-sm">
            {s.txns.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2">
                <span className="w-14 shrink-0 text-ink-2">{prettyDate(t.date)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {displayName(t)} <span className="text-ink-2">· {label(effectiveCategory(t))}{t.city ? ` · ${t.city}` : ""}</span>
                </span>
                <span className={`num ${t.amount < 0 ? "text-good-text" : ""}`}>{t.amount < 0 ? "+" : ""}{usd(Math.abs(t.amount))}</span>
                {t.tripId === trip.id ? (
                  <form action={tagToTrip}>
                    <input type="hidden" name="txnId" value={t.id} />
                    <SubmitButton className="btn text-xs">Remove</SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No transactions in these dates yet.</Empty>
        )}
      </Section>
    </div>
  );
}
