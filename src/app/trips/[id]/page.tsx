import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTrip } from "@/lib/queries";
import { loadOverview } from "@/lib/overview";
import { tripSummary } from "@/lib/analytics/trips";
import { prettyDate } from "@/lib/dates";
import { displayName, effectiveCategory, label, usd } from "@/lib/money";
import { CategoryBars, Empty, Section, Stat } from "@/components/charts";
import { SubmitButton } from "@/components/client";
import { deleteTrip, tagToTrip } from "../../actions";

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
  const { today, txns } = await loadOverview();
  const s = tripSummary(trip, txns, today);
  const delta = s.after.perDay - s.before.perDay;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{trip.name}</h1>
          <p className="text-sm text-ink-2">
            {prettyDate(trip.startDate)}–{prettyDate(trip.endDate)} · {s.days} days
          </p>
        </div>
        <form action={deleteTrip}>
          <input type="hidden" name="tripId" value={trip.id} />
          <SubmitButton className="btn text-xs">Delete trip</SubmitButton>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Whole trip" value={usd(s.total)} sub={s.taggedTotal ? `${usd(s.duringTotal)} while away + ${usd(s.taggedTotal)} booked ahead` : "while away"} />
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
        <Section title="Booked before the trip?">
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
            <Empty>No travel-looking charges in the 45 days before. You can tag any charge from Transactions.</Empty>
          )}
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
